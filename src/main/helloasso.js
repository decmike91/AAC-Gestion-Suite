/* Client de l'API HelloAsso v5 (processus principal)
   - jeton OAuth2 « client_credentials », renouvelé avant expiration et après un refus 401 (le jeton dure ~30 min :
     un import long qui télécharge les justificatifs le dépasse, c'était l'erreur HTTP 401 de l'interface Excel)
   - nouvelles tentatives sur 429 (limite de débit) et 5xx, avec pause croissante
   - pagination par continuationToken (prioritaire) ou totalPages
   - téléchargement des justificatifs de paiement (PDF contrôlé par sa signature %PDF) */
'use strict';
const fs = require('fs');
const fsp = fs.promises;

const PROD = { api: 'https://api.helloasso.com/v5', oauth: 'https://api.helloasso.com/oauth2' };
const SANDBOX = { api: 'https://api.helloasso-sandbox.com/v5', oauth: 'https://api.helloasso-sandbox.com/oauth2' };
const UA = 'AAC-Gestion';
const pause = ms => new Promise(r => setTimeout(r, ms));

class HelloAsso {
  /* opts : { fetch, clientId, clientSecret, sandbox, base (tests), log, pauseMs } */
  constructor(o) {
    this.fetch = o.fetch; this.id = String(o.clientId || '').trim(); this.secret = String(o.clientSecret || '').trim();
    const b = o.base ? { api: o.base + '/v5', oauth: o.base + '/oauth2' } : o.sandbox ? SANDBOX : PROD;
    this.api = b.api; this.oauth = b.oauth;
    this.log = o.log || (() => {}); this.pauseMs = o.pauseMs === undefined ? 5000 : o.pauseMs;
    this.token = ''; this.expire = 0; this.nbJetons = 0;
    if (!this.id || !this.secret) throw new Error('client_id ou client_secret HelloAsso non renseigné (Configuration → HelloAsso)');
  }

  async jeton(force) {
    if (!force && this.token && Date.now() < this.expire) return this.token;
    const body = new URLSearchParams({ grant_type: 'client_credentials', client_id: this.id, client_secret: this.secret }).toString();
    const r = await this.fetch(this.oauth + '/token', { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded', 'User-Agent': UA }, body });
    if (!r.ok) {
      const t = await r.text().catch(() => '');
      throw new Error(`authentification HelloAsso refusée (HTTP ${r.status})${r.status === 400 || r.status === 401 ? ' : vérifier client_id et client_secret' : ''} ${t.slice(0, 200)}`.trim());
    }
    const j = await r.json();
    if (!j.access_token) throw new Error('jeton HelloAsso absent de la réponse');
    const duree = Math.max(300, +j.expires_in || 1800);
    this.token = j.access_token; this.expire = Date.now() + (duree - 180) * 1000; this.nbJetons++;
    this.log(`Jeton HelloAsso obtenu (valable ${Math.round(duree / 60)} min).`);
    return this.token;
  }

  /* GET JSON avec renouvellement du jeton et nouvelles tentatives */
  async get(chemin) {
    const url = /^https?:/.test(chemin) ? chemin : this.api + chemin;
    let r;
    for (let essai = 1; essai <= 4; essai++) {
      const tok = await this.jeton();
      r = await this.fetch(url, { headers: { Authorization: 'Bearer ' + tok, Accept: 'application/json', 'User-Agent': UA } });
      if (r.status === 401 && essai < 4) { this.log('HTTP 401 : jeton renouvelé, nouvel essai.'); this.token = ''; continue; }
      if ((r.status === 429 || r.status >= 500) && essai < 4) { this.log(`HTTP ${r.status} : pause puis nouvel essai (${essai}/3).`); await pause(this.pauseMs * essai); continue; }
      break;
    }
    if (!r.ok) {
      const t = await r.text().catch(() => '');
      throw new Error(`HelloAsso a répondu HTTP ${r.status} pour ${url.replace(this.api, '')} ${t.slice(0, 200)}`.trim());
    }
    return r.json();
  }

  /* Parcours de toutes les pages ; onPage(data, n) appelé pour chaque page */
  async pages(chemin, onPage, pageSize = 100) {
    let jeton = '', n = 0, total = 0;
    for (;;) {
      if (++n > 1000) throw new Error('arrêt de sécurité : trop de pages');
      const sep = chemin.includes('?') ? '&' : '?';
      const r = await this.get(`${chemin}${sep}pageSize=${pageSize}${jeton ? '&continuationToken=' + encodeURIComponent(jeton) : '&pageIndex=' + n}`);
      const data = Array.isArray(r.data) ? r.data : [];
      total += data.length;
      await onPage(data, n);
      const pg = r.pagination || {}, suivant = String(pg.continuationToken || '');
      if (!data.length) break;
      if (suivant) { if (suivant === jeton) break; jeton = suivant; continue; }
      if (pg.totalPages !== undefined ? n >= +pg.totalPages : data.length < pageSize) break;
    }
    return total;
  }

  formulaires(slug) {
    const L = [];
    return this.pages(`/organizations/${encodeURIComponent(slug)}/forms?formTypes=Membership`, d => { L.push(...d); }).then(() => L);
  }

  /* Commandes d'adhésion : d'un formulaire précis, sinon de tous les formulaires d'adhésion, entre deux dates */
  commandes(slug, { formSlug, debut, fin } = {}, onPage) {
    const base = formSlug
      ? `/organizations/${encodeURIComponent(slug)}/forms/Membership/${encodeURIComponent(formSlug)}/orders?withDetails=true&sortOrder=Desc`
      : `/organizations/${encodeURIComponent(slug)}/orders?formTypes=Membership&withDetails=true&sortOrder=Desc`;
    const q = (debut ? '&from=' + encodeURIComponent(debut + 'T00:00:00') : '') + (fin ? '&to=' + encodeURIComponent(fin + 'T23:59:59') : '');
    return this.pages(base + q, onPage);
  }

  async item(id) { try { return await this.get('/items/' + encodeURIComponent(id) + '?withDetails=true'); } catch (e) { this.log(`Détail du tarif ${id} indisponible : ${e.message}`); return null; } }
  async commande(id) { try { return await this.get('/orders/' + encodeURIComponent(id) + '?withFormData=true'); } catch (e) { this.log(`Détail de la commande ${id} indisponible : ${e.message}`); return null; } }

  /* Complète un tarif de la liste avec son détail (bénéficiaire, champs personnalisés, options) si ces données manquent */
  async completer(it) {
    const manque = k => it[k] === undefined || it[k] === null || (Array.isArray(it[k]) && !it[k].length);
    // seuls les tarifs d'adhésion ont un bénéficiaire, des champs et des options (pas les dons)
    const type = String(it.type || '').toUpperCase();
    if (!it.id || (type && type !== 'MEMBERSHIP') || !['user', 'customFields', 'options'].some(manque)) return it;
    const d = await this.item(it.id);
    if (d) for (const k of ['user', 'customFields', 'options', 'membershipCardUrl', 'ticketUrl', 'state', 'type']) if (manque(k) && d[k] !== undefined) it[k] = d[k];
    return it;
  }

  /* Téléchargement d'un justificatif : sans jeton (lien public), puis avec ; refusé si ce n'est pas un PDF */
  async justificatif(url, dest) {
    if (!/^https:\/\/([a-z0-9-]+\.)*helloasso(-sandbox)?\.com\//i.test(url) && !this.api.startsWith('http://127.0.0.1')) throw new Error('adresse de justificatif inattendue : ' + url);
    for (const auth of [false, true]) {
      const headers = { 'User-Agent': UA, Accept: 'application/pdf,*/*' };
      if (auth) headers.Authorization = 'Bearer ' + await this.jeton();
      const r = await this.fetch(url, { headers });
      if (r.status !== 200) continue;
      const buf = Buffer.from(await r.arrayBuffer());
      if (buf.length < 5 || buf.toString('latin1', 0, 4) !== '%PDF') continue;
      await fsp.writeFile(dest + '.part', buf); await fsp.rename(dest + '.part', dest);
      return dest;
    }
    throw new Error('justificatif non téléchargé (pas de PDF reçu)');
  }
}

module.exports = { HelloAsso, PROD, SANDBOX };
