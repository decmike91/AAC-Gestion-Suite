/* Adhérents : une ligne par personne (ouvrant-droit, ayant-droit, extérieur), filtres, fiche détaillée */
'use strict';
App.route('adherents', {
  title: 'Adhérents',
  async render(v, prm) {
    await Data.load();
    const secs = Data.sections();
    v.innerHTML = `<div class="wrap">
      <div class="filtres">
        <input type="search" id="a-q" placeholder="Rechercher un nom, un email, un ouvrant-droit…" value="${esc(prm.q || '')}">
        <select id="a-st"><option value="">Tous les statuts</option>${Adh.STATUTS.map(s => `<option ${prm.st === s ? 'selected' : ''}>${esc(s)}</option>`).join('')}</select>
        <select id="a-sec"><option value="">Toutes les sections</option><option value="-" ${prm.sec === '-' ? 'selected' : ''}>Sans section</option>${secs.map(s => `<option ${prm.sec === s ? 'selected' : ''}>${esc(s)}</option>`).join('')}</select>
        <select id="a-mois">${optsMois(prm.mois)}</select>
        <select id="a-suivi"><option value="">Tout suivi</option><option value="carte" ${prm.suivi === 'carte' ? 'selected' : ''}>Carte non remise</option><option value="certif" ${prm.suivi === 'certif' ? 'selected' : ''}>Certificat manquant</option></select>
        <button class="btn" id="a-pdf">PDF de la liste</button>
      </div>
      <div id="a-res"></div></div>`;
    const lire = () => ({ q: $('#a-q', v).value, st: $('#a-st', v).value, sec: $('#a-sec', v).value, mois: $('#a-mois', v).value, suivi: $('#a-suivi', v).value });
    // colonnes choisies dans Configuration → Colonnes (nom et prénom réunis à l'écran)
    const choix = (App.config.colonnesEcran || []).length ? App.config.colonnesEcran : Adh.COLONNES_DEFAUT.ecran;
    const COLS = Adh.colonnes(choix.filter(k => !(k === 'prenom' && choix.includes('nom'))), Data.personnes, Data.inscriptions).map(c => {
      if (c.k === 'nom') return { l: 'Nom', f: p => `<b>${esc(Data.nom(p))}</b>`, txt: p => Data.nom(p) };
      if (c.k === 'sections') return { l: c.l.replace(' (liste)', ''), f: p => UI.sections(p.sections), txt: p => (p.sections || []).join(', ') };
      const val = p => { const x = c.f(p, Data.commande(p.commande_id) || {}, Data.annotations[p.id] || {}); return x === null || x === undefined ? '' : x; };
      return { l: c.l, f: p => esc(typeof val(p) === 'number' && /€/.test(c.l) ? UI.euro(val(p)) : val(p)), txt: val, n: /€/.test(c.l) };
    });
    let L = [], cle = null;
    // le tableau n'est redessiné que si un filtre a changé (un « change » au moment du clic ne doit pas effacer la ligne touchée)
    const peindre = (force) => {
      const f = lire(), k = JSON.stringify(f);
      if (k === cle && force !== true) return;
      cle = k; App.setParams(f);
      const q = UI.norm(f.q);
      L = Data.personnes.filter(p => {
        if (f.st && p.statut !== f.st) return false;
        if (f.sec === '-' && (p.sections || []).length) return false;
        if (f.sec && f.sec !== '-' && !(p.sections || []).includes(f.sec)) return false;
        if (f.mois && Data.moisDe(p) !== f.mois) return false;
        const a = Data.annotations[p.id] || {};
        if (f.suivi === 'carte' && a.carte_remise) return false;
        if (f.suivi === 'certif' && a.certificat) return false;
        if (q && !UI.norm([p.nom, p.prenom, p.ouvrant, Data.email(p), Data.telephone(p), p.tarif].join(' ')).includes(q)) return false;
        return true;
      });
      $('#a-res', v).innerHTML = `<p class="muted">${L.length} personne(s)</p>` + UI.table(COLS, L, { click: true, empty: Data.personnes.length ? 'Aucune personne ne correspond.' : `Aucun adhérent pour la saison ${esc(App.saison)} : lancer un import (Importer).` });
    };
    $('#a-res', v).onclick = e => { const tr = e.target.closest('tr[data-i]'); if (tr) fichePersonne(L[+tr.dataset.i], () => peindre(true)); };
    ['input', 'change'].forEach(ev => v.addEventListener(ev, e => { if (e.target.closest('.filtres')) peindre(); }));
    $('#a-pdf', v).onclick = () => UI.pdf(`<h1>Adhérents · saison ${esc(App.saison)}</h1><p class="meta">${L.length} personne(s)${lire().mois ? ' · ' + esc(Adh.libMois(lire().mois)) : ''} · ${esc(UI.dateTime(new Date().toISOString()))}</p>
      <table><thead><tr>${COLS.map(c => `<th>${esc(c.l)}</th>`).join('')}</tr></thead><tbody>${L.map(p => `<tr>${COLS.map(c => `<td>${esc(c.txt(p))}</td>`).join('')}</tr>`).join('')}</tbody></table>`,
    `Adherents_${App.saison}.pdf`, { landscape: true });
    peindre();
  }
});

function fichePersonne(p, apres) {
  const c = Data.commande(p.commande_id) || {};
  const a = Data.annotations[p.id] || {};
  const famille = Data.personnes.filter(x => x.commande_id === p.commande_id && x.id !== p.id);
  const kv = (k, val) => val ? `<span>${esc(k)}</span><span>${val}</span>` : '';
  const champs = Object.entries(p.champs || {}).map(([k, x]) => kv(k, esc(x))).join('');
  const m = UI.modal({ title: Data.nom(p) + ' · ' + p.statut, wide: true, body: `
    <div class="kv">${kv('Tarif', esc(p.tarif))}${kv('Catégorie', esc(p.categorie))}${kv('Ouvrant-droit', esc(p.ouvrant))}${kv('Date d\'adhésion', esc(UI.date(p.date)))}
      ${kv('Adhésion', UI.euro(p.montant_adhesion))}${kv('Sections', UI.sections(p.sections) + (p.montant_sections ? ' · ' + UI.euro(p.montant_sections) : ''))}${kv('Paiement', esc(p.etat_paiement || c.etat))}
      ${p.carte ? kv('Carte d\'adhérent', `<button class="lien" data-lien="${esc(p.carte)}">ouvrir sur HelloAsso</button>`) : ''}</div>
    <h2 class="sec">Coordonnées saisies dans le formulaire</h2>
    <div class="kv">${champs || '<span class="muted">Aucun champ</span><span></span>'}</div>
    <h2 class="sec">Payeur</h2>
    <div class="kv">${kv('Nom', esc(`${String(c.payeur_nom || '').toUpperCase()} ${c.payeur_prenom || ''}`))}${kv('Email', esc(c.payeur_email))}${kv('Adresse', esc([c.payeur_adresse, c.payeur_cp, c.payeur_ville, c.payeur_pays].filter(Boolean).join(' ')))}
      ${kv('Date de naissance', esc(UI.date(c.payeur_naissance)))}${kv('Société', esc(c.payeur_societe))}${kv('Commande', esc(c.order_id) + ((c.justificatifs || []).length ? ` · <button class="lien" data-f="${esc(c.justificatifs[0])}">justificatif PDF</button>` : c.recu_url ? ` · <button class="lien" data-lien="${esc(c.recu_url)}">justificatif en ligne</button>` : ''))}</div>
    ${famille.length ? `<h2 class="sec">Même commande</h2><div class="kv">${famille.map(x => kv(x.statut, esc(Data.nom(x)) + ' ' + UI.sections(x.sections))).join('')}</div>` : ''}
    <h2 class="sec">Suivi par l'association</h2>
    ${UI.form([{ k: 'carte_remise', t: 'check', l: 'Carte remise' }, { k: 'certificat', t: 'check', l: 'Certificat / pièce reçue' }, { k: 'note', l: 'Remarque', wide: true }], a)}`,
  buttons: ['|', { label: 'Fermer' }, { label: 'Enregistrer le suivi', cls: 'pri', onClick: async mm => {
    const o = UI.read(mm.body, [{ k: 'carte_remise', t: 'check' }, { k: 'certificat', t: 'check' }, { k: 'note' }]);
    Data.annotations[p.id] = await api.annoter(Object.assign({ id: p.id }, o));
    UI.toast('Suivi enregistré.', 'ok'); if (apres) apres();
  } }] });
  m.body.addEventListener('click', e => {
    const l = e.target.closest('[data-lien]'); if (l) api.ouvrirLien(l.dataset.lien).catch(x => UI.toast(UI.errMsg(x), 'bad'));
    const f = e.target.closest('[data-f]'); if (f) api.ouvrirFichier(f.dataset.f).catch(x => UI.toast(UI.errMsg(x), 'bad'));
  });
}
