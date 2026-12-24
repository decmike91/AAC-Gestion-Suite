'use strict';
/* Client REST SharePoint serveur (2013 / 2016 / 2019 / SE) avec authentification par formulaire (FBA).
   Portage JavaScript de sp_client.py (GestSP 2.0).

   Le CEA Collab (aaccea.cea.fr) utilise une page de connexion personnalisée « i2i/SignInFBA.aspx ».
   Connexion : 1) service /_vti_bin/Authentication.asmx (Login) ; 2) soumission du formulaire de la page de connexion ;
   3) (dans l'application) fenêtre de connexion du site, cookies partagés avec GestSP.
   SharePoint renvoie un cookie « FedAuth » utilisé ensuite pour les appels /_api ; s'il expire, la connexion est refaite.

   Le transport réseau est fourni de l'extérieur :
   - dans l'application : pile réseau d'Electron/Chromium (proxy et certificats Windows, cookies de la session) ;
   - pour les tests : nodeTransport() ci-dessous (http/https de Node, cookies en mémoire). */
const http = require('http');
const https = require('https');
const crypto = require('crypto');
const { Rights, BasePermissions } = require('./core');

const JSON_T = 'application/json;odata=verbose';
const HIDDEN_ROOT_FOLDERS = new Set(['Forms']);

class SPError extends Error {
  constructor(msg, status = 0) { super(msg); this.status = status; }
  get accessDenied() { return this.status === 401 || this.status === 403; }
}
class AuthError extends SPError {}

/* Échappe une valeur placée entre apostrophes dans une URL REST (équivalent de quote(safe="/:")) */
function enc(s, safe) {
  let e = encodeURIComponent(s).replace(/[!'()*]/g, c => '%' + c.charCodeAt(0).toString(16).toUpperCase());
  for (const c of safe) e = e.split('%' + c.charCodeAt(0).toString(16).toUpperCase().padStart(2, '0')).join(c);
  return e;
}
const q = p => enc(String(p).replace(/'/g, "''"), '/:');
const results = d => { if (d && typeof d === 'object') { d = d.d !== undefined ? d.d : d; if (d && d.results !== undefined) return d.results; } return d; };
function normalizeValue(v) {
  if (v && typeof v === 'object') {
    if (Array.isArray(v.results)) return v.results.slice();
    if (v.__deferred) return null;
    if ('Label' in v) return v.Label;   // métadonnées gérées
  }
  return v;
}
const parseDate = s => { if (!s) return null; const d = new Date(s); return isNaN(d) ? null : d.toISOString(); };
const FORBIDDEN = /[~"#%&*:<>?/\\{|}]/g;
function sanitizeName(name) {
  let n = String(name || '').trim().replace(FORBIDDEN, '_');
  n = n.replace(/\.{2,}/g, '.').replace(/^[. ]+|[. ]+$/g, '');
  return n || '_';
}
function toSpValue(v, kind) {
  if (kind === 'MultiChoice') {
    const vals = Array.isArray(v) ? v : String(v ?? '').split(';').map(x => x.trim()).filter(Boolean);
    return { __metadata: { type: 'Collection(Edm.String)' }, results: vals };
  }
  if (v === null || v === undefined || v === '') return null;
  if (kind === 'DateTime') { const s = String(v); return /^\d{4}-\d{2}-\d{2}$/.test(s) ? s + 'T00:00:00Z' : s; }
  if (kind === 'Number') return parseFloat(String(v).replace(',', '.'));
  if (kind === 'Boolean') return typeof v === 'boolean' ? v : ['1', 'oui', 'true', 'vrai', 'yes'].includes(String(v).toLowerCase());
  return String(v);
}
const xmlEsc = s => String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
function fieldSchemaXml(ind) {
  const col = xmlEsc(ind.column);
  const spType = { Text: 'Text', Choice: 'Choice', MultiChoice: 'MultiChoice', DateTime: 'DateTime', Number: 'Number', Boolean: 'Boolean', Note: 'Note' }[ind.kind || 'Text'] || 'Text';
  let extra = spType === 'DateTime' ? ' Format="DateOnly"' : '', inner = '';
  if (spType === 'Note') extra = ' NumLines="6" RichText="FALSE" UnlimitedLengthInDocumentLibrary="TRUE"';
  if (spType === 'Choice' || spType === 'MultiChoice') {
    inner = '<CHOICES>' + (ind.choices || []).map(c => `<CHOICE>${xmlEsc(c)}</CHOICE>`).join('') + '</CHOICES>';
    if (spType === 'Choice') extra += ' FillInChoice="FALSE"';
  }
  if (spType === 'Boolean') inner = '<Default>0</Default>';
  return `<Field Type="${spType}" DisplayName="${col}" Name="${col}" StaticName="${col}" Group="GestSP"${extra}>${inner}</Field>`;
}
const parentUrl = u => u.replace(/\/[^/]*$/, '');

/* ---------- lecture des formulaires HTML (page de connexion ASP.NET) ---------- */
function parseForms(html) {
  const forms = [];
  const attrs = s => { const a = {}; const re = /([\w:$.-]+)\s*(?:=\s*("([^"]*)"|'([^']*)'|([^\s>]+)))?/g; let m; while ((m = re.exec(s))) a[m[1].toLowerCase()] = decodeHtml(m[3] ?? m[4] ?? m[5] ?? ''); return a; };
  const re = /<form\b([^>]*)>([\s\S]*?)<\/form>/gi; let m;
  while ((m = re.exec(html))) {
    const f = { action: attrs(m[1]).action || '', inputs: [] };
    const ri = /<(input|button)\b([^>]*)>/gi; let i;
    while ((i = ri.exec(m[2]))) { const a = attrs(i[2]); a._tag = i[1].toLowerCase(); if (a._tag === 'button' && !a.type) a.type = 'submit'; f.inputs.push(a); }
    forms.push(f);
  }
  return forms;
}
function decodeHtml(s) { return String(s).replace(/&(#x?[0-9a-f]+|amp|lt|gt|quot|apos);/gi, (x, e) => { e = e.toLowerCase(); if (e[0] === '#') return String.fromCodePoint(e[1] === 'x' ? parseInt(e.slice(2), 16) : +e.slice(1)); return { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" }[e]; }); }
const formEncode = o => Object.entries(o).map(([k, v]) => encodeURIComponent(k) + '=' + encodeURIComponent(v)).join('&').replace(/%20/g, '+');

/* ---------- transport Node (tests, outils) : cookies en mémoire, redirections suivies à la main ---------- */
function nodeTransport({ rejectUnauthorized = true } = {}) {
  const jar = new Map();   // hôte -> Map(nom -> valeur)
  const store = (u, sc) => {
    const h = new URL(u).host; if (!jar.has(h)) jar.set(h, new Map());
    for (const c of [].concat(sc || [])) {
      const [kv, ...opts] = c.split(';'); const i = kv.indexOf('='); const k = kv.slice(0, i).trim(), v = kv.slice(i + 1).trim();
      const exp = opts.find(o => /^\s*expires=/i.test(o)); const ma = opts.find(o => /^\s*max-age=/i.test(o));
      if ((exp && new Date(exp.split('=')[1]) < new Date()) || (ma && +ma.split('=')[1] <= 0) || v === '') jar.get(h).delete(k); else jar.get(h).set(k, v);
    }
  };
  const cookieHeader = u => { const m = jar.get(new URL(u).host); return m && m.size ? [...m].map(([k, v]) => `${k}=${v}`).join('; ') : null; };
  function once(url, method, headers, body, timeout) {
    return new Promise((resolve, reject) => {
      const u = new URL(url), lib = u.protocol === 'https:' ? https : http;
      const h = Object.assign({}, headers); const ck = cookieHeader(url); if (ck) h.Cookie = ck;
      if (body != null) h['Content-Length'] = Buffer.byteLength(body);
      const req = lib.request(u, { method, headers: h, rejectUnauthorized }, res => resolve(res));
      req.setTimeout(timeout || 60000, () => req.destroy(Object.assign(new Error('délai dépassé'), { code: 'ETIMEDOUT' })));
      req.on('error', reject);
      if (body != null) req.write(body);
      req.end();
    });
  }
  async function request({ method = 'GET', url, headers = {}, body = null, stream = false, timeout }) {
    let u = url, m = method, b = body;
    for (let hops = 0; ; hops++) {
      const res = await once(u, m, headers, b, timeout);
      store(u, res.headers['set-cookie']);
      if ([301, 302, 303, 307, 308].includes(res.statusCode) && res.headers.location && hops < 10) {
        res.resume(); u = new URL(res.headers.location, u).href;
        if (res.statusCode === 303 || ((res.statusCode === 301 || res.statusCode === 302) && m === 'POST')) { m = 'GET'; b = null; }
        continue;
      }
      if (stream) return { status: res.statusCode, headers: res.headers, url: u, stream: res };
      const chunks = []; for await (const c of res) chunks.push(c);
      return { status: res.statusCode, headers: res.headers, url: u, body: Buffer.concat(chunks) };
    }
  }
  return { request, cookieNames: async u => [...(jar.get(new URL(u).host) || new Map()).keys()], clear: async () => jar.clear(), _jar: jar };
}

/* ======================================================================== client */
class SharePointClient {
  constructor(siteUrl, { transport, timeout = 60000, authMethod = 'auto', loginPage = '/_layouts/15/i2i/SignInFBA.aspx', userAgent = 'GestSP/3' } = {}) {
    siteUrl = String(siteUrl || '').trim().replace(/\/+$/, '');
    if (!/^https?:\/\//i.test(siteUrl)) siteUrl = 'https://' + siteUrl;
    siteUrl = SharePointClient.siteFromUrl(siteUrl);   // adresse complète d'une page collée
    this.siteUrl = siteUrl;
    const p = new URL(siteUrl); this.host = `${p.protocol}//${p.host}`;
    this.t = transport || nodeTransport();
    this.timeout = timeout; this.authMethod = authMethod; this.loginPage = loginPage; this.ua = userAgent;
    this._digest = new Map(); this._creds = null; this._relogging = false; this.user = null; this.authUsed = '';
  }

  /* adresse d'un site d'après n'importe quelle adresse collée (page, bibliothèque, vue, dossier) */
  static siteFromUrl(u) {
    u = String(u || '').trim().replace(/[?#].*$/, '').replace(/\/+$/, '');
    const m = /^(.*?)\/(?:_layouts|_api|_vti_bin|SitePages|Pages|Lists)\//i.exec(u + '/'); if (m) return m[1];
    const f = /^(.*?)\/[^/]+\/Forms\//i.exec(u + '/'); if (f) return f[1];   // …/Bibliothèque/Forms/AllItems.aspx : le site est avant la bibliothèque
    return u.replace(/\/[^/]+\.aspx$/i, '');
  }

  /* ------------------------------------------------------------------ outils */
  absUrl(serverRelative) { return /^https?:/.test(serverRelative) ? serverRelative : this.host + enc(serverRelative, "/:()'!,;=&"); }
  _isLoginUrl(u) { u = String(u || '').toLowerCase(); return (u.includes('signinfba') || u.includes('/_login/') || u.includes('authenticate.aspx') || u.includes('/_forms/')) && !u.includes('/_api'); }
  static errorText(r) {
    const t = r.body ? r.body.toString('utf8') : '';
    try { const e = JSON.parse(t).error || {}; const m = e.message || {}; return typeof m === 'object' ? m.value || '' : String(m); }
    catch (x) { return t.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 300); }
  }
  async _raw(method, url, { headers = {}, body = null, stream = false } = {}) {
    const h = Object.assign({ Accept: JSON_T, 'User-Agent': this.ua }, headers);
    try { return await this.t.request({ method, url, headers: h, body, stream, timeout: this.timeout }); }
    catch (e) {
      const m = String(e.message || e);
      if (/CERT|certificat|SSL|ERR_CERT/i.test(m + (e.code || ''))) throw new SPError("Certificat du serveur non reconnu : contactez l'administrateur.\n" + m);
      if (/délai|TIMED_OUT|ETIMEDOUT/i.test(m + (e.code || ''))) throw new SPError('Le serveur ne répond pas (délai dépassé).');
      throw new SPError(`Serveur injoignable : ${new URL(url).host}\n${m}`);
    }
  }
  async request(method, url, { web = null, digest = false, headers = {}, body = null, stream = false, retryAuth = true } = {}) {
    if (!/^https?:/.test(url)) url = (web || this.siteUrl) + url;
    const h = Object.assign({}, headers);
    if (digest) { h['X-RequestDigest'] = await this.formDigest(web || this.siteUrl); if (!h['Content-Type']) h['Content-Type'] = JSON_T; }
    let r = await this._raw(method, url, { headers: h, body, stream });
    if ((r.status === 401 || r.status === 403 || this._isLoginUrl(r.url)) && retryAuth && this._creds && !this._relogging && await this._sessionExpired(r)) {
      if (stream && r.stream) r.stream.resume();
      await this._relogin();
      if (digest) { this._digest.delete(web || this.siteUrl); h['X-RequestDigest'] = await this.formDigest(web || this.siteUrl); }
      r = await this._raw(method, url, { headers: h, body, stream });
    }
    if (this._isLoginUrl(r.url) && r.status < 400) { if (r.stream) r.stream.resume(); throw new AuthError('Session expirée : reconnectez-vous.', 401); }
    if (r.status >= 400) {
      if (stream && r.stream) { const c = []; for await (const x of r.stream) c.push(x); r.body = Buffer.concat(c); }
      const txt = SharePointClient.errorText(r);
      if (r.status === 401 || r.status === 403) throw new SPError("Accès refusé : vous n'avez pas les droits pour cette opération.\n" + txt, r.status);
      if (r.status === 404) throw new SPError('Élément introuvable sur le serveur.\n' + txt, 404);
      throw new SPError(`Erreur SharePoint (${r.status}) : ${txt}`, r.status);
    }
    return r;
  }
  async _sessionExpired(r) {
    if (r.status === 401 || this._isLoginUrl(r.url)) return true;
    try { const t = await this._raw('GET', this.siteUrl + '/_api/web/currentuser?$select=Id'); return t.status !== 200 || this._isLoginUrl(t.url); } catch (e) { return false; }
  }
  async getJson(url, web = null) {
    const r = await this.request('GET', url, { web });
    try { return JSON.parse(r.body.toString('utf8')); }
    catch (e) {
      if (/<form/i.test(r.body.toString('utf8', 0, 5000))) throw new AuthError('Session expirée ou connexion refusée.', 401);
      throw new SPError('Réponse inattendue du serveur (pas du JSON).');
    }
  }
  async postJson(url, body = null, web = null, headers = {}) {
    const r = await this.request('POST', url, { web, digest: true, headers, body: body != null ? JSON.stringify(body) : null });
    if (r.body && r.body.length) { try { return JSON.parse(r.body.toString('utf8')); } catch (e) { return null; } }
    return null;
  }
  async formDigest(web) {
    const tok = this._digest.get(web);
    if (tok && tok[1] > Date.now()) return tok[0];
    const r = await this.request('POST', '/_api/contextinfo', { web, headers: { 'Content-Type': JSON_T } });
    const d = JSON.parse(r.body.toString('utf8')).d.GetContextWebInformation;
    this._digest.set(web, [d.FormDigestValue, Date.now() + ((+d.FormDigestTimeoutSeconds || 1800) - 60) * 1000]);
    return d.FormDigestValue;
  }

  /* ---------------------------------------------------------- authentification */
  async login(username, password) {
    if (!username || !password) throw new AuthError('Identifiant et mot de passe obligatoires.');
    this._creds = [username, password];
    const errors = [];
    const methods = { auto: ['asmx', 'form'], asmx: ['asmx'], form: ['form'] }[this.authMethod] || ['asmx', 'form'];
    for (const m of methods) {
      try {
        await this.t.clear(); this._digest.clear();
        const ok = m === 'asmx' ? await this._loginAsmx(username, password) : await this._loginForm(username, password);
        if (ok) {
          try { this.user = await this.currentUser(); } catch (e) {
            if (e.accessDenied) { this._creds = null; throw new AuthError(`Identifiant et mot de passe acceptés, mais votre compte n'a pas accès à ${this.siteUrl}.\nIndiquez l'adresse du site ou du sous-site auquel vous avez accès (copiez-la depuis le navigateur, par exemple https://aaccea.cea.fr/sites/… ).`, 403); }
            throw e;
          }
          this.authUsed = m; return this.user;
        }
      } catch (e) {
        if (e instanceof AuthError) { if (e.status === 403) throw e; errors.push(e.message); if (/incorrect/i.test(e.message)) break; }
        else errors.push(`${m} : ${e.message}`);
      }
    }
    this._creds = null;
    throw new AuthError('Connexion impossible.\n' + (errors.length ? errors.join('\n') : 'Identifiant ou mot de passe incorrect.'));
  }
  /* Session déjà ouverte (fenêtre de connexion du site, cookies persistants) */
  async useExistingSession() {
    this.user = await this.currentUser(); this.authUsed = 'navigateur'; return this.user;
  }
  async _relogin() {
    if (!this._creds) return;
    this._relogging = true;
    try {
      await this.t.clear(); this._digest.clear();
      const [u, p] = this._creds;
      if (this.authUsed === 'form') await this._loginForm(u, p);
      else if (!(await this._loginAsmx(u, p).catch(() => false))) await this._loginForm(u, p);
    } finally { this._relogging = false; }
  }
  async hasAuthCookie() { const n = await this.t.cookieNames(this.siteUrl); return n.some(c => ['FedAuth', '.ASPXAUTH', 'rtFa'].includes(c) || c.startsWith('.ASPX')); }
  async _loginAsmx(username, password) {
    const body = '<?xml version="1.0" encoding="utf-8"?><soap:Envelope xmlns:soap="http://schemas.xmlsoap.org/soap/envelope/"><soap:Body>' +
      `<Login xmlns="http://schemas.microsoft.com/sharepoint/soap/"><username>${xmlEsc(username)}</username><password>${xmlEsc(password)}</password></Login></soap:Body></soap:Envelope>`;
    const r = await this._raw('POST', this.siteUrl + '/_vti_bin/Authentication.asmx', { headers: { 'Content-Type': 'text/xml; charset=utf-8', SOAPAction: 'http://schemas.microsoft.com/sharepoint/soap/Login', Accept: 'text/xml' }, body });
    if (r.status >= 400) throw new SPError(`Authentication.asmx indisponible (${r.status})`, r.status);
    const m = /<ErrorCode>(\w+)<\/ErrorCode>/.exec(r.body.toString('utf8')); const code = m ? m[1] : '';
    if (code === 'NoError' && await this.hasAuthCookie()) return true;
    if (code === 'PasswordNotMatch') throw new AuthError('Identifiant ou mot de passe incorrect.');
    if (code === 'NotInFormsAuthenticationMode') throw new SPError("le site n'accepte pas cette méthode");
    throw new SPError(`réponse « ${code || 'inconnue'} »`);
  }
  async _loginForm(username, password) {
    const src = '/_layouts/15/Authenticate.aspx?Source=%2F';
    let r = await this._raw('GET', this.host + this.loginPage + '?ReturnUrl=' + encodeURIComponent(src) + '&Source=%2F', { headers: { Accept: 'text/html' } });
    if (r.status >= 400) r = await this._raw('GET', this.siteUrl + '/_layouts/15/Authenticate.aspx?Source=%2F', { headers: { Accept: 'text/html' } });
    const form = parseForms(r.body.toString('utf8')).find(f => f.inputs.some(i => (i.type || '').toLowerCase() === 'password'));
    if (!form) throw new SPError('formulaire de connexion introuvable sur la page');
    const data = {}; let userField = null, pwdField = null, submit = null;
    for (const i of form.inputs) {
      const name = i.name || '', typ = (i.type || 'text').toLowerCase();
      if (!name) continue;
      if (typ === 'password' && !pwdField) pwdField = name;
      else if ((typ === 'text' || typ === 'email') && !userField) userField = name;
      else if (typ === 'hidden') data[name] = i.value || '';
      else if ((typ === 'submit' || typ === 'image') && !submit) submit = i;
      else if (typ === 'checkbox' && /remember|auto|persist|inscrire/i.test(name)) data[name] = 'on';
    }
    const precis = form.inputs.find(i => ['text', 'email'].includes((i.type || 'text').toLowerCase()) && /user|login|ident|name/i.test(i.name || ''));
    if (precis) userField = precis.name;
    if (!userField || !pwdField) throw new SPError('champs identifiant / mot de passe introuvables');
    data[userField] = username; data[pwdField] = password;
    if (submit) { if (submit.type === 'image') { data[submit.name + '.x'] = '10'; data[submit.name + '.y'] = '10'; } else data[submit.name] = submit.value || ''; }
    const action = new URL(decodeHtml(form.action) || r.url, r.url).href;
    const r2 = await this._raw('POST', action, { headers: { Accept: 'text/html', 'Content-Type': 'application/x-www-form-urlencoded', Referer: r.url }, body: formEncode(data) });
    if (await this.hasAuthCookie()) return true;
    if (/password|mot de passe/i.test(r2.body.toString('utf8'))) throw new AuthError('Identifiant ou mot de passe incorrect (connexion par formulaire).');
    throw new SPError('aucun cookie de session reçu après le formulaire');
  }
  async logout() {
    try { await this._raw('GET', this.siteUrl + '/_layouts/15/SignOut.aspx'); } catch (e) {}
    await this.t.clear(); this._creds = null; this.user = null;
  }

  /* -------------------------------------------------------------- site / listes */
  async currentUser(web) { const d = (await this.getJson('/_api/web/currentuser', web)).d; return { id: d.Id, title: d.Title || '', login: d.LoginName || '', email: d.Email || '', isSiteAdmin: !!d.IsSiteAdmin }; }
  async webInfo(web) { const d = (await this.getJson('/_api/web?$select=Title,Url,ServerRelativeUrl', web)).d; return { title: d.Title || '', url: d.Url || web || this.siteUrl, serverRelativeUrl: d.ServerRelativeUrl || '/' }; }
  /* sous-sites accessibles à l'utilisateur (méthode « filtrée » de SharePoint, sinon liste des sous-sites) */
  async subwebs(web) {
    const conv = w => ({ title: w.Title || '', url: w.Url || this.host + enc(w.ServerRelativeUrl, "/:()'!,;=&"), serverRelativeUrl: w.ServerRelativeUrl || '' });
    try { return results(await this.getJson('/_api/web/getsubwebsfilteredforcurrentuser(nwebtemplatefilter=-1,nconfigurationfilter=0)?$select=Title,ServerRelativeUrl', web)).map(conv).sort((a, b) => a.title.localeCompare(b.title, 'fr')); }
    catch (e) { try { return results(await this.getJson('/_api/web/webs?$select=Title,Url,ServerRelativeUrl', web)).map(conv).sort((a, b) => a.title.localeCompare(b.title, 'fr')); } catch (x) { return []; } }
  }
  /* sites et sous-sites auxquels l'utilisateur a accès sur tout le serveur (recherche SharePoint, filtrée par les droits) */
  async searchSites(web) {
    const d = (await this.getJson(`/_api/search/query?querytext='${encodeURIComponent('contentclass:STS_Site OR contentclass:STS_Web')}'&selectproperties='Title,Path,SPWebUrl'&rowlimit=500&trimduplicates=false`, web)).d;
    const rows = (((d.query || {}).PrimaryQueryResult || {}).RelevantResults || {}).Table || {};
    const out = new Map();
    for (const row of results(rows.Rows || {}) || []) {
      const c = Object.fromEntries((results(row.Cells || {}) || []).map(x => [x.Key, x.Value]));
      const url = String(c.SPWebUrl || c.Path || '').replace(/\/+$/, ''); if (!/^https?:/.test(url) || !url.startsWith(this.host)) continue;
      if (!out.has(url.toLowerCase())) out.set(url.toLowerCase(), { title: c.Title || url.split('/').pop() || url, url, serverRelativeUrl: new URL(url).pathname });
    }
    return [...out.values()].sort((a, b) => a.url.localeCompare(b.url, 'fr'));
  }
  static lib(l, web) { return { id: l.Id, title: l.Title, rootUrl: l.RootFolder.ServerRelativeUrl, webUrl: web, entityType: l.ListItemEntityTypeFullName || '', itemCount: l.ItemCount || 0 }; }
  async libraries(web) {
    // toutes les bibliothèques de documents visibles (BaseType 1 : documents, images, ressources…), sauf pages et formulaires du site
    const res = results(await this.getJson('/_api/web/lists?$filter=BaseType eq 1 and Hidden eq false&$select=Id,Title,ItemCount,BaseTemplate,ListItemEntityTypeFullName,RootFolder/ServerRelativeUrl&$expand=RootFolder', web));
    return res.filter(l => ![119, 850, 113, 114, 115, 116, 122, 123, 175].includes(+l.BaseTemplate)).map(l => SharePointClient.lib(l, web)).sort((a, b) => a.title.localeCompare(b.title, 'fr', { sensitivity: 'base' }));
  }
  async rights(lib) { return Rights.fromPerms(BasePermissions.fromJson((await this.getJson(`/_api/web/lists(guid'${lib.id}')/EffectiveBasePermissions`, lib.webUrl)).d)); }
  async itemRights(lib, id) { return Rights.fromPerms(BasePermissions.fromJson((await this.getJson(`/_api/web/lists(guid'${lib.id}')/items(${id})/EffectiveBasePermissions`, lib.webUrl)).d)); }
  async webRights(web) { return Rights.fromPerms(BasePermissions.fromJson((await this.getJson('/_api/web/EffectiveBasePermissions', web)).d)); }
  async listFields(lib) {
    const res = results(await this.getJson(`/_api/web/lists(guid'${lib.id}')/fields?$select=InternalName,Title,TypeAsString,Hidden,ReadOnlyField,Choices`, lib.webUrl));
    return Object.fromEntries(res.map(f => [f.InternalName, { name: f.InternalName, title: f.Title, type: f.TypeAsString, hidden: !!f.Hidden, readOnly: !!f.ReadOnlyField, choices: results(f.Choices || {}) || [] }]));
  }

  /* ----------------------------------------------------------------- contenus */
  static item(d, isFolder) {
    const li = d.ListItemAllFields || {};
    const fields = {}; if (li && typeof li === 'object') for (const [k, v] of Object.entries(li)) if (!k.startsWith('__')) fields[k] = normalizeValue(v);
    const t = o => (o && typeof o === 'object' ? o.Title || '' : '');
    return { name: d.Name || '', url: d.ServerRelativeUrl || '', isFolder, size: +(d.Length || 0), modified: parseDate(d.TimeLastModified || fields.Modified), modifiedBy: t(d.ModifiedBy),
      created: parseDate(d.TimeCreated || fields.Created), author: t(d.Author), id: fields.Id ?? fields.ID ?? null, version: d.UIVersionLabel || '', itemCount: +(d.ItemCount || 0), checkedOutBy: t(d.CheckedOutByUser), fields };
  }
  async listFolder(lib, folderUrl) {
    const base = `/_api/web/GetFolderByServerRelativeUrl('${q(folderUrl)}')`;
    const [folders, files] = await Promise.all([results(await this.getJson(base + '/Folders?$expand=ListItemAllFields', lib.webUrl)), results(await this.getJson(base + '/Files?$expand=ListItemAllFields,ModifiedBy,Author,CheckedOutByUser', lib.webUrl))]);
    const atRoot = folderUrl.replace(/\/$/, '').toLowerCase() === lib.rootUrl.replace(/\/$/, '').toLowerCase();
    const out = [];
    for (const f of folders) {
      if (atRoot && HIDDEN_ROOT_FOLDERS.has(f.Name)) continue;
      if (!f.ListItemAllFields && String(f.Name || '').startsWith('_')) continue;
      out.push(SharePointClient.item(f, true));
    }
    for (const f of files) out.push(SharePointClient.item(f, false));
    return out;
  }
  async subfolders(lib, folderUrl) {
    const res = results(await this.getJson(`/_api/web/GetFolderByServerRelativeUrl('${q(folderUrl)}')/Folders?$select=Name,ServerRelativeUrl,ItemCount`, lib.webUrl));
    const atRoot = folderUrl.replace(/\/$/, '').toLowerCase() === lib.rootUrl.replace(/\/$/, '').toLowerCase();
    return res.filter(f => !(atRoot && HIDDEN_ROOT_FOLDERS.has(f.Name)) && !String(f.Name).startsWith('_'))
      .map(f => ({ name: f.Name, url: f.ServerRelativeUrl, isFolder: true, itemCount: f.ItemCount || 0 }))
      .sort((a, b) => a.name.localeCompare(b.name, 'fr', { sensitivity: 'base' }));
  }
  async fileInfo(lib, fileUrl) {
    try { return SharePointClient.item((await this.getJson(`/_api/web/GetFileByServerRelativeUrl('${q(fileUrl)}')?$expand=ListItemAllFields,ModifiedBy,Author,CheckedOutByUser`, lib.webUrl)).d, false); }
    catch (e) { if (e.status === 404) return null; throw e; }
  }
  async exists(lib, url, folder) {
    const kind = folder ? 'GetFolderByServerRelativeUrl' : 'GetFileByServerRelativeUrl';
    try { const d = (await this.getJson(`/_api/web/${kind}('${q(url)}')?$select=Exists,Name`, lib.webUrl)).d; return d.Exists !== false; }
    catch (e) { if (e.status === 404 || e.status === 500) return false; throw e; }
  }

  /* ----------------------------------------------------------------- dossiers */
  async createFolder(lib, parent, name) {
    const url = parent.replace(/\/$/, '') + '/' + sanitizeName(name);
    await this.postJson('/_api/web/folders', { __metadata: { type: 'SP.Folder' }, ServerRelativeUrl: url }, lib.webUrl);
    return url;
  }
  async ensureFolderPath(lib, baseUrl, relPath, cache = null) {
    let cur = baseUrl.replace(/\/$/, '');
    for (const part of String(relPath || '').split(/[\\/]+/).filter(p => p.trim())) {
      const nxt = cur + '/' + sanitizeName(part);
      if (!cache || !cache.has(nxt.toLowerCase())) {
        if (!(await this.exists(lib, nxt, true))) await this.createFolder(lib, cur, part);
        if (cache) cache.add(nxt.toLowerCase());
      }
      cur = nxt;
    }
    return cur;
  }

  /* ----------------------------------------------------------------- fichiers */
  /* data : Buffer, ou objet { size, read(offset, length) → Promise<Buffer> } pour l'envoi par morceaux */
  async upload(lib, folderUrl, data, name, { overwrite = false, progress = null } = {}) {
    name = sanitizeName(name);
    const size = Buffer.isBuffer(data) ? data.length : data.size;
    if (size > SharePointClient.CHUNK_THRESHOLD && !Buffer.isBuffer(data)) {
      try { return await this._uploadChunked(lib, folderUrl, data, name, overwrite, progress); }
      catch (e) { if (!e.noChunks) throw e; }   // SharePoint 2013 : envoi en un bloc
    }
    const buf = Buffer.isBuffer(data) ? data : await data.read(0, size);
    const r = await this.request('POST', `/_api/web/GetFolderByServerRelativeUrl('${q(folderUrl)}')/Files/add(url='${q(name)}',overwrite=${overwrite ? 'true' : 'false'})?$expand=ListItemAllFields`,
      { web: lib.webUrl, digest: true, headers: { 'Content-Type': 'application/octet-stream' }, body: buf });
    progress && progress(size, size);
    let item = SharePointClient.item(JSON.parse(r.body.toString('utf8')).d, false);
    if (item.id == null) item = (await this.fileInfo(lib, item.url || folderUrl.replace(/\/$/, '') + '/' + name)) || item;   // SharePoint 2013 ignore parfois $expand
    return item;
  }
  async _uploadChunked(lib, folderUrl, src, name, overwrite, progress) {
    const target = folderUrl.replace(/\/$/, '') + '/' + name;
    if (!overwrite && await this.exists(lib, target, false)) throw new SPError('Un fichier portant ce nom existe déjà.', 400);
    await this.request('POST', `/_api/web/GetFolderByServerRelativeUrl('${q(folderUrl)}')/Files/add(url='${q(name)}',overwrite=true)`, { web: lib.webUrl, digest: true, body: Buffer.alloc(0) });
    const uid = crypto.randomUUID(), f = this._file(target), total = src.size, C = SharePointClient.CHUNK;
    let offset = 0, first = true;
    while (true) {
      const chunk = await src.read(offset, Math.min(C, total - offset));
      const last = offset + chunk.length >= total;
      const op = first ? `/startupload(uploadId=guid'${uid}')` : last ? `/finishupload(uploadId=guid'${uid}',fileOffset=${offset})` : `/continueupload(uploadId=guid'${uid}',fileOffset=${offset})`;
      for (let attempt = 0; ; attempt++) {
        try { await this.request('POST', f + op, { web: lib.webUrl, digest: true, headers: { 'Content-Type': 'application/octet-stream' }, body: chunk }); break; }
        catch (e) {
          if (first && attempt === 0 && [400, 404, 500].includes(e.status)) { await this.recycle(lib, { name, url: target, isFolder: false }).catch(() => {}); throw Object.assign(e, { noChunks: true }); }
          if (attempt === 2) { await this.postJson(f + `/cancelupload(uploadId=guid'${uid}')`, null, lib.webUrl).catch(() => {}); throw e; }
          await new Promise(r => setTimeout(r, 2000 * (attempt + 1)));
        }
      }
      offset += chunk.length; progress && progress(offset, total);
      if (first && last) { await this.request('POST', f + `/finishupload(uploadId=guid'${uid}',fileOffset=${offset})`, { web: lib.webUrl, digest: true, headers: { 'Content-Type': 'application/octet-stream' }, body: Buffer.alloc(0) }); break; }
      first = false; if (last) break;
    }
    return (await this.fileInfo(lib, target)) || { name, url: target, isFolder: false, size: total };
  }
  /* téléchargement en flux vers un fichier (écrit dans .part puis renommé) */
  async download(lib, fileUrl, dest, progress = null) {
    const fs = require('fs'), path = require('path');
    await fs.promises.mkdir(path.dirname(dest), { recursive: true });
    const r = await this.request('GET', this._file(fileUrl) + '/$value', { web: lib.webUrl, stream: true });
    return this._streamTo(r, dest, progress);
  }
  async _streamTo(r, dest, progress) {
    const fs = require('fs');
    const total = +(r.headers['content-length'] || 0); let done = 0;
    const tmp = dest + '.part', out = fs.createWriteStream(tmp);
    try {
      for await (const c of r.stream) { done += c.length; if (!out.write(c)) await new Promise(res => out.once('drain', res)); progress && progress(done, total); }
    } finally { await new Promise(res => out.end(res)); }
    await fs.promises.rename(tmp, dest);
    return dest;
  }
  async readBytes(lib, url, maxBytes = 30 * 1048576) {
    const r = await this.request('GET', this._file(url) + '/$value', { web: lib.webUrl, stream: true });
    const c = []; let n = 0;
    for await (const x of r.stream) { n += x.length; if (n > maxBytes) { r.stream.destroy(); throw new SPError("Fichier trop volumineux pour l'aperçu."); } c.push(x); }
    return Buffer.concat(c);
  }
  async recycle(lib, item) { await this.postJson(`/_api/web/${item.isFolder ? 'GetFolderByServerRelativeUrl' : 'GetFileByServerRelativeUrl'}('${q(item.url)}')/recycle()`, null, lib.webUrl); }
  async rename(lib, item, newName) {
    newName = sanitizeName(newName);
    const newUrl = parentUrl(item.url) + '/' + newName;
    if (item.isFolder) {
      if (item.id == null) throw new SPError('Impossible de renommer ce dossier (identifiant inconnu).');
      await this.setFields(lib, item.id, { FileLeafRef: newName, Title: newName }, null, true);
    } else await this.postJson(this._file(item.url) + `/moveto(newurl='${q(newUrl)}',flags=0)`, null, lib.webUrl);
    return newUrl;
  }
  async move(lib, item, destFolder, overwrite = false) {
    const newUrl = destFolder.replace(/\/$/, '') + '/' + item.name;
    if (newUrl.toLowerCase() === item.url.toLowerCase()) return newUrl;
    if (!item.isFolder) { await this.postJson(this._file(item.url) + `/moveto(newurl='${q(newUrl)}',flags=${overwrite ? 1 : 0})`, null, lib.webUrl); return newUrl; }
    if ((newUrl.toLowerCase() + '/').startsWith(item.url.toLowerCase() + '/')) throw new SPError('Impossible de déplacer un dossier dans lui-même.');
    for (const attempt of [
      () => this.postJson(`/_api/web/GetFolderByServerRelativeUrl('${q(item.url)}')/moveto(newurl='${q(newUrl)}')`, null, lib.webUrl),
      () => this.postJson('/_api/SP.MoveCopyUtil.MoveFolder()', { srcUrl: this.absUrl(item.url), destUrl: this.absUrl(newUrl) }, lib.webUrl)]) {
      try { await attempt(); return newUrl; } catch (e) { if (e.accessDenied) throw e; }
    }
    await this._copyTree(lib, item.url, destFolder, true);
    await this.postJson(`/_api/web/GetFolderByServerRelativeUrl('${q(item.url)}')/recycle()`, null, lib.webUrl);
    return newUrl;
  }
  async copy(lib, item, destFolder, overwrite = false) {
    let newUrl = destFolder.replace(/\/$/, '') + '/' + item.name;
    if (!item.isFolder) {
      if (newUrl.toLowerCase() === item.url.toLowerCase()) { const i = item.name.lastIndexOf('.'); newUrl = destFolder.replace(/\/$/, '') + '/' + (i > 0 ? `${item.name.slice(0, i)} - copie${item.name.slice(i)}` : item.name + ' - copie'); }
      await this.postJson(this._file(item.url) + `/copyto(strnewurl='${q(newUrl)}',boverwrite=${overwrite ? 'true' : 'false'})`, null, lib.webUrl);
      return newUrl;
    }
    if ((newUrl.toLowerCase() + '/').startsWith(item.url.toLowerCase() + '/')) throw new SPError('Impossible de copier un dossier dans lui-même.');
    await this._copyTree(lib, item.url, destFolder, false);
    return newUrl;
  }
  async _copyTree(lib, src, destParent, move) {
    const name = src.replace(/\/$/, '').split('/').pop(), dest = destParent.replace(/\/$/, '') + '/' + name;
    if (!(await this.exists(lib, dest, true))) await this.createFolder(lib, destParent, name);
    for (const it of await this.listFolder(lib, src)) {
      if (it.isFolder) await this._copyTree(lib, it.url, dest, move);
      else {
        const t = dest + '/' + it.name;
        await this.postJson(this._file(it.url) + (move ? `/moveto(newurl='${q(t)}',flags=1)` : `/copyto(strnewurl='${q(t)}',boverwrite=true)`), null, lib.webUrl);
      }
    }
  }

  /* --------------------------------------------------------------- métadonnées */
  async setFields(lib, itemId, values, kinds = null, raw = false) {
    const body = { __metadata: { type: lib.entityType || await this._entityType(lib) } };
    for (const [k, v] of Object.entries(values)) body[k] = raw ? v : toSpValue(v, (kinds || {})[k] || '');
    await this.postJson(`/_api/web/lists(guid'${lib.id}')/items(${itemId})`, body, lib.webUrl, { 'IF-MATCH': '*', 'X-HTTP-Method': 'MERGE' });
  }
  async _entityType(lib) { lib.entityType = (await this.getJson(`/_api/web/lists(guid'${lib.id}')?$select=ListItemEntityTypeFullName`, lib.webUrl)).d.ListItemEntityTypeFullName; return lib.entityType; }
  async ensureIndicatorColumns(lib, indicators) {
    const existing = await this.listFields(lib), created = [];
    for (const ind of indicators) {
      const col = ind.column;
      if (existing[col]) {
        if ((ind.kind === 'Choice' || ind.kind === 'MultiChoice') && (ind.choices || []).length) { try { if (await this.updateChoices(lib, col, ind.choices)) created.push(`${col} (valeurs ajoutées)`); } catch (e) {} }
        continue;
      }
      const d = await this.postJson(`/_api/web/lists(guid'${lib.id}')/fields/createfieldasxml`, { parameters: { __metadata: { type: 'SP.XmlSchemaFieldCreationInformation' }, SchemaXml: fieldSchemaXml(ind), Options: 8 } }, lib.webUrl);
      const fid = d && d.d && d.d.Id;
      if (fid && ind.name && ind.name !== col) await this.postJson(`/_api/web/lists(guid'${lib.id}')/fields(guid'${fid}')`, { __metadata: { type: 'SP.Field' }, Title: ind.name }, lib.webUrl, { 'IF-MATCH': '*', 'X-HTTP-Method': 'MERGE' });
      created.push(col);
    }
    return created;
  }
  async updateChoices(lib, column, choices) {
    const base = `/_api/web/lists(guid'${lib.id}')/fields/getbyinternalnameortitle('${q(column)}')`;
    const f = (await this.getJson(base, lib.webUrl)).d;
    const cur = results(f.Choices || {}) || [];
    const missing = choices.filter(c => !cur.includes(c));
    if (!missing.length) return false;
    const typ = (f.__metadata && f.__metadata.type) || (f.TypeAsString === 'MultiChoice' ? 'SP.FieldMultiChoice' : 'SP.FieldChoice');
    await this.postJson(base, { __metadata: { type: typ }, Choices: { __metadata: { type: 'Collection(Edm.String)' }, results: cur.concat(missing) } }, lib.webUrl, { 'IF-MATCH': '*', 'X-HTTP-Method': 'MERGE' });
    return true;
  }
  /* Tous les fichiers de la bibliothèque. Pas de $filter : au-delà de 5 000 éléments SharePoint refuse toute requête filtrée sur une
     colonne non indexée (seuil d'affichage de liste) ; on lit donc par pages et on trie ici. */
  async allDocuments(lib, extraFields = [], { folderUrl = null, progress = null, folders = false } = {}) {
    const sel = ['Id', 'FSObjType', 'FileLeafRef', 'FileRef', 'FileDirRef', 'Modified', 'Created', 'Editor/Title', 'Author/Title', 'File/Length', 'File/UIVersionLabel', 'File/CheckedOutByUser/Title', 'HasUniqueRoleAssignments'].concat(extraFields);
    let url = `/_api/web/lists(guid'${lib.id}')/items?$select=${sel.join(',')}&$expand=Editor,Author,File,File/CheckedOutByUser&$top=2000`;
    const simple = url.replace(',File/CheckedOutByUser/Title', '').replace(',File/CheckedOutByUser', '');
    const out = []; let first = true;
    const prefix = folderUrl ? folderUrl.toLowerCase().replace(/\/$/, '') + '/' : null;
    while (url) {
      let d;
      try { d = (await this.getJson(url, lib.webUrl)).d; }
      catch (e) { if (!first || e.status !== 400) throw e; url = simple; d = (await this.getJson(url, lib.webUrl)).d; }   // SharePoint sans « extrait par »
      first = false;
      for (const it of d.results || []) {
        const isFolder = +(it.FSObjType || 0) === 1;
        if (isFolder && !folders) continue;
        const f = it.File || {};
        const row = { id: it.Id, name: it.FileLeafRef || '', url: it.FileRef || '', folder: it.FileDirRef || '', isFolder, modified: parseDate(it.Modified), created: parseDate(it.Created),
          modifiedBy: (it.Editor || {}).Title || '', author: (it.Author || {}).Title || '', size: +(f.Length || 0), version: f.UIVersionLabel || '',
          checkedOutBy: f.CheckedOutByUser && typeof f.CheckedOutByUser === 'object' ? f.CheckedOutByUser.Title || '' : '', unique: !!it.HasUniqueRoleAssignments };
        for (const c of extraFields) row[c] = normalizeValue(it[c]);
        if (prefix && !(row.url.toLowerCase() + '/').startsWith(prefix)) continue;
        out.push(row);
      }
      progress && progress(out.length, lib.itemCount || out.length);
      url = d.__next || null;
    }
    return out;
  }
  async modifiedSince(lib, sinceIso, extraFields = [], folderUrl = null) {
    const stamp = new Date(sinceIso).toISOString().replace(/\.\d+Z$/, 'Z');
    const sel = ['Id', 'FSObjType', 'FileLeafRef', 'FileRef', 'FileDirRef', 'Modified', 'Editor/Title'].concat(extraFields);
    let url = `/_api/web/lists(guid'${lib.id}')/items?$select=${sel.join(',')}&$expand=Editor&$filter=Modified gt datetime'${stamp}'&$top=500`;
    let out = [];
    try {
      while (url) {
        const d = (await this.getJson(url, lib.webUrl)).d;
        for (const it of d.results || []) {
          if (+(it.FSObjType || 0) === 1) continue;
          const row = { id: it.Id, name: it.FileLeafRef || '', url: it.FileRef || '', folder: it.FileDirRef || '', modified: parseDate(it.Modified), modifiedBy: (it.Editor || {}).Title || '' };
          for (const c of extraFields) row[c] = normalizeValue(it[c]);
          out.push(row);
        }
        url = d.__next || null;
      }
    } catch (e) {
      if (![400, 500].includes(e.status) && !/threshold|seuil/i.test(e.message)) throw e;
      out = (await this.allDocuments(lib, extraFields)).filter(r => r.modified && r.modified > stamp);
    }
    if (folderUrl) { const p = folderUrl.toLowerCase().replace(/\/$/, '') + '/'; out = out.filter(r => r.url.toLowerCase().startsWith(p)); }
    return out;
  }

  /* ---------------------------------------------------------- versions / extraction */
  _file(url) { return `/_api/web/GetFileByServerRelativeUrl('${q(url)}')`; }
  async checkout(lib, url) { await this.postJson(this._file(url) + '/checkout()', null, lib.webUrl); }
  async checkin(lib, url, comment = '', major = true) { await this.postJson(this._file(url) + `/checkin(comment='${q(comment)}',checkintype=${major ? 1 : 0})`, null, lib.webUrl); }
  async undoCheckout(lib, url) { await this.postJson(this._file(url) + '/undocheckout()', null, lib.webUrl); }
  async publish(lib, url, comment = '') { await this.postJson(this._file(url) + `/publish(comment='${q(comment)}')`, null, lib.webUrl); }
  async versions(lib, url) {
    const cur = (await this.getJson(this._file(url) + '?$select=UIVersionLabel,TimeLastModified,Length,CheckInComment&$expand=ModifiedBy', lib.webUrl)).d;
    const out = [{ id: null, label: cur.UIVersionLabel || '', created: parseDate(cur.TimeLastModified), by: (cur.ModifiedBy || {}).Title || '', comment: cur.CheckInComment || '', size: +(cur.Length || 0), url, current: true }];
    let res = [];
    try { res = results(await this.getJson(this._file(url) + '/versions?$expand=CreatedBy', lib.webUrl)); } catch (e) { if (e.status === 404) return out; throw e; }
    for (const v of res) out.push({ id: v.ID ?? v.Id, label: v.VersionLabel || '', created: parseDate(v.Created), by: (v.CreatedBy || {}).Title || '', comment: v.CheckInComment || '', size: +(v.Size || 0), url: v.Url || '', current: false });
    const key = v => (String(v.label || '0').match(/\d+/g) || ['0']).map(Number);
    out.sort((a, b) => { const A = key(a), B = key(b); for (let i = 0; i < Math.max(A.length, B.length); i++) { const d = (B[i] || 0) - (A[i] || 0); if (d) return d; } return 0; });
    return out;
  }
  async downloadVersion(lib, version, dest) {
    if (version.current) return this.download(lib, version.url, dest);
    const webPath = new URL(lib.webUrl).pathname.replace(/\/$/, '');
    const r = await this.request('GET', this.host + enc(`${webPath}/${version.url}`, '/:'), { stream: true });   // ex. _vti_history/512/Documents/a.docx
    await require('fs').promises.mkdir(require('path').dirname(dest), { recursive: true });
    return this._streamTo(r, dest, null);
  }
  async restoreVersion(lib, url, label) { await this.postJson(this._file(url) + `/versions/restoreByLabel(versionlabel='${q(label)}')`, null, lib.webUrl); }

  /* ------------------------------------------------------ listes cachées GestSP */
  async getList(web, title) {
    try { return SharePointClient.lib((await this.getJson(`/_api/web/lists/getbytitle('${q(title)}')?$select=Id,Title,ItemCount,ListItemEntityTypeFullName,RootFolder/ServerRelativeUrl&$expand=RootFolder`, web)).d, web); }
    catch (e) { if (e.status === 404) return null; throw e; }
  }
  async createList(web, title, fields, hidden = true) {
    await this.postJson('/_api/web/lists', { __metadata: { type: 'SP.List' }, BaseTemplate: 100, Title: title, Description: 'GestSP', AllowContentTypes: false }, web);
    const lst = await this.getList(web, title);
    await this.ensureIndicatorColumns(lst, fields);
    if (hidden) { try { await this.postJson(`/_api/web/lists(guid'${lst.id}')`, { __metadata: { type: 'SP.List' }, Hidden: true }, web, { 'IF-MATCH': '*', 'X-HTTP-Method': 'MERGE' }); } catch (e) {} }
    return this.getList(web, title);
  }
  async listItems(lst, fields, top = 5000) {
    let url = `/_api/web/lists(guid'${lst.id}')/items?$select=Id,Title,Created,Author/Title,${fields.join(',')}&$expand=Author&$top=${Math.min(top, 5000)}&$orderby=Id desc`;
    const out = [];
    while (url && out.length < top) {
      const d = (await this.getJson(url, lst.webUrl)).d;
      for (const it of d.results || []) { const row = { id: it.Id, title: it.Title || '', created: parseDate(it.Created), author: (it.Author || {}).Title || '' }; for (const f of fields) row[f] = normalizeValue(it[f]); out.push(row); }
      url = d.__next || null;
    }
    return out.slice(0, top);
  }
  async updateItem(lst, id, values) { await this.setFields(lst, id, values, null, true); }
  async addItem(lst, values) {
    const body = Object.assign({ __metadata: { type: lst.entityType || await this._entityType(lst) } }, values);
    const d = await this.postJson(`/_api/web/lists(guid'${lst.id}')/items`, body, lst.webUrl);
    return (d && d.d && d.d.Id) || 0;
  }

  /* --------------------------------------------------------------------- droits */
  _sec(lib, id) { return `/_api/web/lists(guid'${lib.id}')` + (id ? `/items(${id})` : ''); }
  static principal(m) { const kind = { 1: 'Utilisateur', 4: 'Groupe de sécurité', 8: 'Groupe SharePoint' }[m.PrincipalType || 1] || 'Utilisateur'; return { id: m.Id, title: m.Title || '', login: m.LoginName || '', kind, email: m.Email || '' }; }
  static roles(ra) { return (results(ra.RoleDefinitionBindings || {}) || []).filter(r => !['Accès limité', 'Limited Access'].includes(r.Name)).map(r => ({ id: r.Id, name: r.Name, description: r.Description || '', order: r.Order || 0 })); }
  async roleDefinitions(web) { return results(await this.getJson('/_api/web/roledefinitions?$select=Id,Name,Description,Hidden,Order', web)).filter(r => !r.Hidden).map(r => ({ id: r.Id, name: r.Name, description: r.Description || '', order: r.Order || 0 })).sort((a, b) => a.order - b.order); }
  async hasUniquePermissions(lib, id) { return !!(await this.getJson(this._sec(lib, id) + '?$select=HasUniqueRoleAssignments', lib.webUrl)).d.HasUniqueRoleAssignments; }
  async roleAssignments(lib, id) {
    const res = results(await this.getJson(this._sec(lib, id) + '/roleassignments?$expand=Member,RoleDefinitionBindings', lib.webUrl));
    return res.map(ra => ({ principal: SharePointClient.principal(ra.Member), roles: SharePointClient.roles(ra) })).filter(a => a.roles.length)
      .sort((a, b) => (a.principal.kind !== 'Groupe SharePoint') - (b.principal.kind !== 'Groupe SharePoint') || a.principal.title.localeCompare(b.principal.title, 'fr'));
  }
  async webRoleAssignments(web) { return results(await this.getJson('/_api/web/roleassignments?$expand=Member,RoleDefinitionBindings', web)).map(ra => ({ principal: SharePointClient.principal(ra.Member), roles: SharePointClient.roles(ra) })).filter(a => a.roles.length); }
  async breakInheritance(lib, id, copy = true) { await this.postJson(this._sec(lib, id) + `/breakroleinheritance(copyRoleAssignments=${copy ? 'true' : 'false'},clearSubscopes=true)`, null, lib.webUrl); }
  async resetInheritance(lib, id) { await this.postJson(this._sec(lib, id) + '/resetroleinheritance', null, lib.webUrl); }
  async addRole(lib, id, principalId, roleId) { await this.postJson(this._sec(lib, id) + `/roleassignments/addroleassignment(principalid=${principalId},roledefid=${roleId})`, null, lib.webUrl); }
  async removeRole(lib, id, principalId, roleId = null) {
    if (roleId == null) await this.postJson(this._sec(lib, id) + `/roleassignments/getbyprincipalid(${principalId})`, null, lib.webUrl, { 'X-HTTP-Method': 'DELETE', 'IF-MATCH': '*' });
    else await this.postJson(this._sec(lib, id) + `/roleassignments/removeroleassignment(principalid=${principalId},roledefid=${roleId})`, null, lib.webUrl);
  }
  async findPrincipals(web, text = '') {
    text = String(text || '').trim().toLowerCase();
    const users = results(await this.getJson('/_api/web/siteusers?$select=Id,Title,LoginName,Email,PrincipalType', web));
    const groups = results(await this.getJson('/_api/web/sitegroups?$select=Id,Title,LoginName,PrincipalType', web));
    return groups.concat(users).map(SharePointClient.principal).filter(p => {
      const l = p.login.toLowerCase();
      if (l.startsWith('sharepoint\\system') || l.startsWith('nt authority') || l.startsWith('c:0(.s|true') || l.includes('app@sharepoint')) return false;
      return !text || p.title.toLowerCase().includes(text) || l.includes(text) || p.email.toLowerCase().includes(text);
    });
  }
  async ensureUser(web, logon) { return SharePointClient.principal((await this.postJson('/_api/web/ensureuser', { logonName: logon }, web)).d); }
  async siteUsers(web) { return (await this.findPrincipals(web, '')).filter(p => p.kind !== 'Groupe SharePoint'); }
  async siteGroups(web) { return results(await this.getJson('/_api/web/sitegroups?$select=Id,Title,LoginName,PrincipalType', web)).map(SharePointClient.principal); }
  async groupMembers(web, gid) { return results(await this.getJson(`/_api/web/sitegroups(${gid})/users?$select=Id,Title,LoginName,Email,PrincipalType`, web)).map(SharePointClient.principal); }
  async userGroups(web, uid) { return results(await this.getJson(`/_api/web/getuserbyid(${uid})/groups?$select=Id,Title,LoginName,PrincipalType`, web)).map(SharePointClient.principal); }
  async addToGroup(web, gid, login) { await this.postJson(`/_api/web/sitegroups(${gid})/users`, { __metadata: { type: 'SP.User' }, LoginName: login }, web); }
  async removeFromGroup(web, gid, uid) { await this.postJson(`/_api/web/sitegroups(${gid})/users/removebyid(${uid})`, null, web); }
  async userRights(web, login, lib = null, id = null) {
    let base = '/_api/web'; if (lib) base += `/lists(guid'${lib.id}')` + (id ? `/items(${id})` : '');
    const d = (await this.getJson(`${base}/getusereffectivepermissions(@u)?@u='${encodeURIComponent(String(login).replace(/'/g, "''"))}'`, lib ? lib.webUrl : web)).d;
    return Rights.fromPerms(BasePermissions.fromJson(d.GetUserEffectivePermissions || d));
  }
  async uniqueItems(lib, progress = null) {
    let url = `/_api/web/lists(guid'${lib.id}')/items?$select=Id,FileRef,FSObjType,HasUniqueRoleAssignments&$top=2000`;
    const out = []; let n = 0;
    while (url) {
      const d = (await this.getJson(url, lib.webUrl)).d;
      for (const it of d.results || []) { n++; if (it.HasUniqueRoleAssignments) out.push({ id: it.Id, url: it.FileRef || '', isFolder: +(it.FSObjType || 0) === 1 }); }
      progress && progress(n, lib.itemCount || n); url = d.__next || null;
    }
    return out;
  }

  /* ------------------------------------------------------------------ recherche */
  /* Recherche plein texte SharePoint (contenu des documents) : résultats déjà filtrés selon les droits de l'utilisateur */
  async search(web, text, path = null, rowlimit = 200) {
    let qt = String(text).trim(); if (path) qt += ` path:"${this.absUrl(path)}"`; qt += ' IsDocument:1';
    const props = 'Title,Path,FileName,Size,LastModifiedTime,Author,FileExtension,HitHighlightedSummary,ListItemID';
    const d = (await this.getJson(`/_api/search/query?querytext='${encodeURIComponent(qt.replace(/'/g, "''"))}'&selectproperties='${props}'&rowlimit=${rowlimit}&trimduplicates=false`, web)).d;
    const rows = (((d.query || {}).PrimaryQueryResult || {}).RelevantResults || {}).Table || {};
    return (results(rows.Rows || {}) || []).map(row => {
      const c = Object.fromEntries((results(row.Cells || {}) || []).map(x => [x.Key, x.Value]));
      const full = c.Path || ''; const rel = /^https?:/.test(full) ? new URL(full).pathname : full;
      return { name: c.FileName || c.Title || rel.split('/').pop(), url: decodeURIComponent(rel), size: +(c.Size || 0), modified: parseDate(c.LastModifiedTime), author: c.Author || '', summary: String(c.HitHighlightedSummary || '').replace(/<\/?c0>|<ddd\/>/g, '').trim() };
    });
  }
}
SharePointClient.CHUNK = 10 * 1048576;            // envoi par morceaux de 10 Mo au-delà de CHUNK_THRESHOLD
SharePointClient.CHUNK_THRESHOLD = 50 * 1048576;

module.exports = { SharePointClient, SPError, AuthError, nodeTransport, sanitizeName, toSpValue, fieldSchemaXml, parseForms, normalizeValue, q, enc, results, parentUrl };
