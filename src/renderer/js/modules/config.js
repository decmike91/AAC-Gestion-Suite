/* Configuration : HelloAsso, saison et justificatifs, mise à jour, poste et journal */
'use strict';
App.route('config', {
  title: 'Configuration', live: false,
  async render(v, p) {
    const tabs = [['ha', 'HelloAsso'], ['saison', 'Saison et justificatifs'], ['colonnes', 'Colonnes'], ['maj', 'Mise à jour'], ['poste', 'Poste & journal']];
    const tab = tabs.some(([k]) => k === p.tab) ? p.tab : tabs[0][0];
    if (tab !== p.tab) App.setParams({ tab });
    v.innerHTML = `<div class="wrap"><div class="tabs">${tabs.map(([k, l]) => `<button data-t="${k}" class="${k === tab ? 'on' : ''}">${l}</button>`).join('')}</div><div id="pane"></div></div>`;
    $$('.tabs button', v).forEach(b => b.onclick = () => { App.setParams({ tab: b.dataset.t }); App.render(); });
    const pane = $('#pane', v), cfg = await api.getConfig();
    ({ ha: cfgHa, saison: cfgSaison, colonnes: cfgColonnes, maj: cfgMaj, poste: cfgPoste })[tab](pane, cfg);
  }
});

const CH_HA = [
  { k: 'slug', l: 'Slug de l\'association (organization_slug)', wide: true },
  { k: 'clientId', l: 'client_id', ph: 'fourni par HelloAsso (Mon compte → Intégrations et API)' },
  { k: 'secret', t: 'password', l: 'client_secret' },
  { k: 'sandbox', t: 'seg', l: 'Environnement', opts: [{ v: 'non', l: 'Production' }, { v: 'oui', l: 'Sandbox (essais)' }] }
];
function cfgHa(pane, cfg) {
  const ch = CH_HA.map(f => f.k === 'secret' ? Object.assign({}, f, { ph: cfg.secretDefini ? '•••••••• enregistré (laisser vide pour le garder)' : 'à saisir' }) : f);
  pane.innerHTML = `<div class="card"><h3>Accès à l'API HelloAsso</h3>
    ${UI.form(ch, Object.assign({}, cfg, { sandbox: cfg.sandbox ? 'oui' : 'non' }))}
    <p class="muted small">Le client_secret est chiffré par Windows pour l'utilisateur de ce poste (il n'est jamais affiché ni écrit en clair). Il peut aussi être repris de l'ancien classeur Excel (Importer → Ancien classeur).</p>
    <div class="bar"><button class="btn" id="h-test">Tester la connexion</button><span class="sp"></span><button class="btn pri" id="h-save">Enregistrer</button></div><div id="h-res"></div></div>`;
  UI.bind(pane);
  const save = async () => { const o = UI.read(pane, CH_HA); o.sandbox = o.sandbox === 'oui'; App.config = await api.setConfig(o); $('[data-k=secret]', pane).value = ''; };
  $('#h-save', pane).onclick = async () => { await save(); UI.toast('Paramètres HelloAsso enregistrés.', 'ok'); App.render(); };
  $('#h-test', pane).onclick = async () => {
    const res = $('#h-res', pane); res.innerHTML = '<p class="muted">Connexion…</p>';
    try { await save(); const r = await api.haTest(); res.innerHTML = `<ul class="alerts"><li class="ok">Connexion réussie : ${r.formulaires} formulaire(s) d'adhésion trouvé(s).</li></ul>`; }
    catch (e) { res.innerHTML = `<ul class="alerts"><li class="bad">${esc(UI.errMsg(e))}</li></ul>`; }
  };
}

const CH_SAISON = [
  { k: 'saison', l: 'Saison importée', ph: '2026-2027', hint: 'format AAAA-AAAA ; période par défaut du 1er juillet au 30 juin' },
  { k: 'formSlug', l: 'Formulaire d\'adhésion (form_slug)', ph: 'vide = tous les formulaires d\'adhésion de la période', hint: 'liste des formulaires : Importer → Formulaires' },
  { k: 'dateDebut', t: 'date', l: 'Début (facultatif)' }, { k: 'dateFin', t: 'date', l: 'Fin (facultatif)' },
  { k: 'etatsPaiement', l: 'États de paiement retenus', ph: 'vide = tous ; ex. Authorized', hint: 'Authorized, Refused, Refunded… séparés par des virgules' },
  { k: 'justificatifs', t: 'check', l: 'Télécharger les justificatifs de paiement (PDF)' },
  { k: 'dossierJustificatifs', t: 'dir', l: 'Dossier des justificatifs', wide: true, ph: 'vide = AAC_Gestion_donnees\\justificatifs', hint: 'un sous-dossier par saison y est créé' }
];
async function cfgSaison(pane, cfg) {
  const L = await api.saisons();
  pane.innerHTML = `<div class="card"><h3>Saison à importer depuis HelloAsso</h3>${UI.form(CH_SAISON, cfg)}
    <div class="bar"><span class="sp"></span><button class="btn pri" id="s-save">Enregistrer</button></div></div>
    <div class="card"><h3>Saisons dans la base</h3><p class="muted" style="margin-top:0">Toutes les saisons restent consultables (sélecteur en haut de l'écran) : il n'y a plus d'onglets à archiver.</p>
    ${UI.table([{ l: 'Saison', f: s => `<b>${esc(s.saison)}</b>` }, { l: 'Commandes', k: 'commandes', n: 1 }, { l: 'Personnes', k: 'personnes', n: 1 },
      { l: '', f: s => s.commandes ? `<button class="btn sm danger" data-del="${esc(s.saison)}">Supprimer…</button>` : '' }], L)}</div>`;
  UI.bind(pane);
  $('#s-save', pane).onclick = async () => {
    try {
      App.config = await api.setConfig(UI.read(pane, CH_SAISON));
      UI.toast('Réglages de saison enregistrés.', 'ok');
      if (App.saison !== App.config.saison && await UI.confirm(`Afficher la saison ${esc(App.config.saison)} ?`, { ok: 'Afficher' })) { App.saison = App.config.saison; await App.remplirSaisons(); await Data.load(true); }
      App.render();
    } catch (e) { UI.toast(UI.errMsg(e), 'bad', 6000); }
  };
  pane.addEventListener('click', async e => {
    const b = e.target.closest('[data-del]'); if (!b) return;
    const s = b.dataset.del;
    if (!await UI.confirm(`Supprimer de la base toutes les données de la saison ${esc(s)} (commandes, personnes, sections, suivi) ? Les justificatifs PDF restent sur le disque. Faites d'abord une sauvegarde (Poste & journal) si nécessaire.`, { ok: 'Supprimer la saison', danger: true })) return;
    await api.supprimerSaison(s); UI.toast('Saison supprimée.'); App.render();
  });
}

/* Colonnes : choix et ordre des colonnes de la liste des adhérents (écran et PDF) et de l'onglet Personnes de l'export Excel */
function cfgColonnes(pane, cfg) {
  const liste = (id, titre, aide, choix, defaut) => {
    const sel = (choix && choix.length ? choix : defaut).filter(k => Adh.COLONNES.some(c => c.k === k));
    const ordre = sel.concat(Adh.COLONNES.map(c => c.k).filter(k => !sel.includes(k)));
    return `<div class="card"><h3>${titre}</h3><p class="muted small" style="margin-top:0">${aide}</p>
      <div class="bar" style="margin:0 0 8px"><button class="btn sm" data-tout="${id}">Tout cocher</button><button class="btn sm" data-rien="${id}">Tout décocher</button><button class="btn sm" data-defaut="${id}">Par défaut</button></div>
      <div class="col-list" id="${id}">${ordre.map(k => { const c = Adh.COLONNES.find(x => x.k === k); return `<div class="col-item ${sel.includes(k) ? '' : 'off'}" data-col="${k}">
        <label><input type="checkbox" ${sel.includes(k) ? 'checked' : ''}> ${esc(c.l)}${c.groupe ? ' <span class="badge b-mut">plusieurs colonnes</span>' : ''}</label>
        <button class="btn sm" data-up title="Monter">↑</button><button class="btn sm" data-down title="Descendre">↓</button></div>`; }).join('')}</div></div>`;
  };
  const dessiner = (c) => {
    pane.innerHTML = `<div class="cols2">
      ${liste('co-ecran', 'Liste des adhérents (écran et PDF)', 'Colonnes affichées dans l\'écran Adhérents et dans son PDF. Nom et prénom sont réunis à l\'écran.', c.colonnesEcran, Adh.COLONNES_DEFAUT.ecran)}
      ${liste('co-export', 'Export Excel · onglet Personnes', 'Colonnes de l\'onglet Personnes, dans cet ordre. « Tous les champs du formulaire » ajoute une colonne par champ HelloAsso (email, téléphone, adresse…) ; « Une colonne par section » ajoute une colonne cochée X par section.', c.colonnesExport, Adh.COLONNES_DEFAUT.export)}
      </div><div class="bar"><span class="muted small">Les onglets Adhesions, Sections, Synthese, Mois et Dons de l'export gardent toutes leurs colonnes.</span><span class="sp"></span><button class="btn pri" id="co-save">Enregistrer</button></div>`;
  };
  dessiner(cfg);
  const lire = id => $$(`#${id} .col-item`, pane).filter(x => $('input', x).checked).map(x => x.dataset.col);
  pane.addEventListener('click', e => {
    const it = e.target.closest('.col-item');
    if (it && e.target.closest('[data-up]') && it.previousElementSibling) it.parentElement.insertBefore(it, it.previousElementSibling);
    if (it && e.target.closest('[data-down]') && it.nextElementSibling) it.parentElement.insertBefore(it.nextElementSibling, it);
    const b = e.target.closest('[data-tout],[data-rien],[data-defaut]');
    if (b) {
      const id = b.dataset.tout || b.dataset.rien || b.dataset.defaut;
      if (b.dataset.defaut) {
        const k = id === 'co-ecran' ? 'colonnesEcran' : 'colonnesExport', autre = id === 'co-ecran' ? 'colonnesExport' : 'colonnesEcran';
        const c = { [k]: [], [autre]: lire(autre === 'colonnesEcran' ? 'co-ecran' : 'co-export') };
        return dessiner(c);
      }
      $$(`#${id} input`, pane).forEach(i => { i.checked = !!b.dataset.tout; i.closest('.col-item').classList.toggle('off', !i.checked); });
    }
  });
  pane.addEventListener('change', e => { const it = e.target.closest('.col-item'); if (it) it.classList.toggle('off', !e.target.checked); });
  pane.addEventListener('click', async e => {
    if (!e.target.closest('#co-save')) return;
    const ecran = lire('co-ecran'), exp = lire('co-export');
    if (!ecran.length || !exp.length) return UI.toast('Gardez au moins une colonne dans chaque liste.', 'bad');
    App.config = await api.setConfig({ colonnesEcran: ecran, colonnesExport: exp });
    UI.toast('Colonnes enregistrées.', 'ok');
  });
}

function cfgPoste(pane, cfg) {
  pane.innerHTML = `<div class="card"><h3>Poste</h3>${UI.form([{ k: 'deviceName', l: 'Nom du poste' },
    { k: 'zoom', t: 'select', l: 'Taille de l\'affichage', opts: [{ v: 'auto', l: 'Automatique' }, { v: '0.9', l: '90 %' }, { v: '1', l: '100 %' }, { v: '1.15', l: '115 %' }, { v: '1.3', l: '130 %' }] },
    { k: 'fullscreen', t: 'check', l: 'Plein écran' }], cfg)}
    <div class="bar"><button class="btn" id="p-lnk">Créer un raccourci sur le Bureau</button><button class="btn" id="p-dir">Ouvrir le dossier des données</button><button class="btn" id="p-bak">Sauvegarder la base…</button><span class="sp"></span><button class="btn pri" id="p-save">Enregistrer</button></div>
    <p class="muted small">Données : ${esc(App.dataDir)} · AAC Gestion ${esc(App.version)} · Electron ${esc(App.electron)}</p></div>
    <div class="card"><h3>Journal</h3><div class="journal" id="p-log"></div></div>`;
  UI.bind(pane);
  $('#p-save', pane).onclick = async () => { App.config = await api.setConfig(UI.read(pane, [{ k: 'deviceName' }, { k: 'zoom' }, { k: 'fullscreen', t: 'check' }])); UI.toast('Enregistré.', 'ok'); };
  $('#p-lnk', pane).onclick = async () => { const r = await api.createShortcut(); UI.toast(r.ok ? 'Raccourci créé sur le Bureau.' : (r.msg || 'Raccourci impossible.'), r.ok ? 'ok' : 'bad'); };
  $('#p-dir', pane).onclick = () => api.openDataDir();
  $('#p-bak', pane).onclick = async () => { const f = await api.exportDb(); if (f) UI.toast('Sauvegarde enregistrée.', 'ok'); };
  api.status().then(s => { const j = $('#p-log', pane); if (j) { j.textContent = s.log.join('\n'); j.scrollTop = j.scrollHeight; } });
}

/* ---------- Mise à jour de l'application ---------- */
const mo = n => n ? (n / 1048576).toLocaleString('fr-FR', { maximumFractionDigits: 1 }) + ' Mo' : '—';
async function cfgMaj(pane, cfg) {
  const e = await api.majEtat();
  pane.innerHTML = `
    <div class="card"><h3>Version installée</h3><div class="kv">
      <span>AAC Gestion</span><span>${esc(e.actuelle)}</span><span>Moteur Electron</span><span>${esc(e.electron)}</span>
      <span>Dossier du programme</span><span>${esc(e.dossierProgramme)}</span>
      <span>Installation automatique</span><span>${e.installable ? (e.ecriture ? '<span class="badge b-ok">possible</span>' : '<span class="badge b-bad">dossier du programme en lecture seule</span>') : '<span class="badge b-mut">uniquement dans l\'application Windows</span>'}</span>
      <span>Version précédente conservée</span><span>${e.precedente ? esc(e.precedente) : '—'}</span></div></div>
    <div class="card"><h3>Où chercher les mises à jour</h3><div class="form">
      <div class="fld"><label>Source</label><div class="seg" id="mj-src"><button data-v="github" class="${cfg.majSource !== 'dossier' ? 'on' : ''}">GitHub (Internet)</button><button data-v="dossier" class="${cfg.majSource === 'dossier' ? 'on' : ''}">Dossier réseau</button></div></div>
      <div class="fld wide" id="mj-dir-f"><label for="mj-dir">Dossier contenant les fichiers AAC_Gestion-x.y.z-mise-a-jour.zip (et .sha256)</label><div class="inrow"><input id="mj-dir" type="text" value="${esc(cfg.majDossier || '')}" placeholder="\\\\serveur\\partage\\AAC\\mises_a_jour"><button class="btn" id="mj-dir-b">Parcourir…</button></div></div>
      <div class="fld"><span class="lbl">&nbsp;</span><label class="chk"><input type="checkbox" id="mj-auto" ${cfg.majAuto !== false ? 'checked' : ''}> Rechercher automatiquement au démarrage</label></div></div>
      <div class="bar" style="margin-top:12px"><span class="muted small">GitHub : releases « AAC Gestion » du dépôt decmike91/AAC-Gestion-Suite. Dossier réseau : utile pour un poste sans accès à Internet.</span><span class="sp"></span><button class="btn" id="mj-save">Enregistrer</button></div></div>
    <div class="card"><h3>Rechercher et installer</h3>
      <div class="bar"><button class="btn pri" id="mj-chk">Rechercher une mise à jour</button><button class="btn" id="mj-file">Installer depuis un fichier zip…</button><span class="sp"></span>${e.precedente ? `<button class="btn danger" id="mj-back">Revenir à la version ${esc(e.precedente)}</button>` : ''}</div>
      <div id="mj-res"></div></div>`;
  const src = () => $('#mj-src .on', pane).dataset.v;
  const showDir = () => { $('#mj-dir-f', pane).style.display = src() === 'dossier' ? '' : 'none'; };
  $$('#mj-src button', pane).forEach(b => b.onclick = () => { $$('#mj-src button', pane).forEach(x => x.classList.toggle('on', x === b)); showDir(); });
  showDir();
  $('#mj-dir-b', pane).onclick = async () => { const d = await api.openDir({ title: 'Dossier des mises à jour' }); if (d) $('#mj-dir', pane).value = d; };
  const save = async () => { App.config = await api.setConfig({ majSource: src(), majDossier: $('#mj-dir', pane).value.trim(), majAuto: $('#mj-auto', pane).checked }); };
  $('#mj-save', pane).onclick = async () => { await save(); UI.toast('Réglages de mise à jour enregistrés.', 'ok'); };
  const res = $('#mj-res', pane);
  const pret = (r) => {
    res.innerHTML = `<ul class="alerts"><li class="ok">Version ${esc(r.version)} téléchargée et contrôlée${r.sha ? ' (empreinte SHA-256 vérifiée)' : ''}${r.plusRecente ? '' : ' — attention : elle n\'est pas plus récente que la version installée'}.</li></ul>
      <div class="bar"><span class="muted">L'application va se fermer, remplacer son code (app.asar ; le programme .exe et vos données ne changent pas) puis redémarrer.</span><span class="sp"></span><button class="btn pri" id="mj-go">Installer et redémarrer</button></div>`;
    $('#mj-go', res).onclick = async () => {
      if (!await UI.confirm(`Installer la version ${esc(r.version)} et redémarrer AAC Gestion ?`, { ok: 'Installer et redémarrer' })) return;
      let x = await api.majInstaller();
      if (!x.ok && x.ancienne) { if (!await UI.confirm(`${esc(x.msg)}<br>Installer quand même cette version plus ancienne ? (retour en arrière volontaire)`, { ok: 'Installer la version ancienne', title: 'Version plus ancienne' })) return; x = await api.majInstaller(true); }
      if (!x.ok) UI.info('Installation impossible', `<p>${esc(x.msg)}</p>`); else res.innerHTML = '<ul class="alerts"><li>Installation en cours : l\'application redémarre…</li></ul>';
    };
  };
  const telecharger = async (info) => {
    res.innerHTML = `<div class="subcard"><b>Téléchargement de la version ${esc(info.version)}…</b><div style="height:14px;background:var(--line);border-radius:8px;margin-top:10px;overflow:hidden"><div id="mj-bar" style="height:100%;width:0;background:var(--accent)"></div></div><div class="small muted" id="mj-txt"></div></div>`;
    try { pret(await api.majTelecharger(info)); } catch (err) { res.innerHTML = `<ul class="alerts"><li class="bad">Échec : ${esc(String(err.message || err).replace(/^Error invoking remote method '[^']+': (Error: )?/, ''))}</li></ul>`; }
  };
  App._majProgress = p => { const b = $('#mj-bar', pane); if (!b) return; const pc = p.t ? Math.round(100 * p.d / p.t) : 0; b.style.width = pc + '%'; $('#mj-txt', pane).textContent = `${mo(p.d)} / ${mo(p.t)}`; };
  $('#mj-chk', pane).onclick = async () => {
    await save();
    res.innerHTML = '<div class="muted">Recherche…</div>';
    const r = await api.majCheck();
    if (r.erreur) { res.innerHTML = `<ul class="alerts"><li class="bad">Recherche impossible (${r.source === 'dossier' ? 'dossier réseau' : 'GitHub'}) : ${esc(r.erreur)}</li></ul>`; return; }
    if (!r.dispo) { res.innerHTML = '<ul class="alerts"><li>Aucun fichier de mise à jour trouvé.</li></ul>'; return; }
    if (!r.nouvelle) { res.innerHTML = `<ul class="alerts"><li class="ok">AAC Gestion est à jour (version ${esc(r.actuelle)} ; dernière publiée : ${esc(r.dispo.version)}).</li></ul>`; return; }
    res.innerHTML = `<div class="subcard"><b style="font-size:17px">Version ${esc(r.dispo.version)} disponible</b> <span class="muted">(installée : ${esc(r.actuelle)}) · ${esc(r.dispo.nom)} · ${mo(r.dispo.taille)}${r.dispo.date ? ' · ' + UI.dateTime(r.dispo.date) : ''}</span>
      ${r.dispo.notes ? `<div class="small" style="white-space:pre-wrap;max-height:180px;overflow:auto;margin-top:8px">${esc(r.dispo.notes.replace(/[*#`]/g, '').trim())}</div>` : ''}
      <div class="bar" style="margin:10px 0 0"><span class="sp"></span><button class="btn pri" id="mj-dl">Télécharger et vérifier</button></div></div>`;
    $('#mj-dl', res).onclick = () => telecharger(r.dispo);
  };
  $('#mj-file', pane).onclick = async () => { try { const r = await api.majFichier(); if (r) pret(r); } catch (err) { res.innerHTML = `<ul class="alerts"><li class="bad">${esc(String(err.message || err).replace(/^Error invoking remote method '[^']+': (Error: )?/, ''))}</li></ul>`; } };
  const back = $('#mj-back', pane);
  if (back) back.onclick = async () => { if (!await UI.confirm(`Revenir à la version ${esc(e.precedente)} et redémarrer ?`, { ok: 'Revenir et redémarrer', danger: true })) return; const x = await api.majRetour(); if (!x.ok) UI.info('Retour impossible', `<p>${esc(x.msg)}</p>`); };

}

