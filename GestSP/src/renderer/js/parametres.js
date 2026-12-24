'use strict';
/* GestSP — Paramètres : connexion, indicateurs, profils, archivage, diffusion et validation, conservation, alertes, mise à jour, données */
const Parametres = {
  TABS: [['connexion', 'Connexion'], ['indicateurs', 'Indicateurs'], ['profils', 'Profils'], ['archivage', 'Archivage'], ['diffusion', 'Diffusion et validation'], ['conservation', 'Conservation'], ['alertes', 'Alertes'], ['partage', 'Réglages partagés'], ['maj', 'Mise à jour'], ['donnees', 'Données']],
  mount(node, p = {}) {
    this.node = node; this.tab = p.tab || this.tab || 'connexion';
    node.append(el('div.head', el('h1', 'Paramètres')), el('div.tabs', this.TABS.map(([k, t]) => el('button', { 'data-t': k, on: { click: () => this.show(node, { tab: k }) } }, t))), el('div.body#pa-body', { style: { paddingTop: '12px' } }));
    this.show(node, {});
  },
  async show(node, p = {}) {
    if (p.tab) this.tab = p.tab;
    await App.reloadSettings();
    $$('.tabs button', this.node).forEach(b => b.classList.toggle('on', b.dataset.t === this.tab));
    const b = $('#pa-body', this.node); b.innerHTML = ''; this[this.tab](b, App.settings);
  },
  async save(patch, msg = 'Paramètres enregistrés.') { App.settings = await api.saveSettings(patch); toast(msg, 'ok'); },
  /* réglage partagé sur le site si le partage est activé (Contrôle total), sinon sur ce poste */
  async saveShared(key, value) {
    if (App.state.connected && App.state.shared && App.state.shared.enabled) { await call('sharedSave', key, value); await App.reloadSettings(); toast('Réglage partagé enregistré sur le site.', 'ok'); }
    else await this.save({ [key]: value });
  },
  row(label, input, hint) { return [el('label', label), hint ? el('div', input, el('div.hint', hint)) : input]; },

  connexion(b, s) {
    const site = el('input', { type: 'text', value: s.site_url, style: { width: '100%' } });
    const page = el('input', { type: 'text', value: s.login_page, style: { width: '100%' } });
    const meth = el('select', [['auto', 'automatique (service puis formulaire)'], ['asmx', 'service Authentication.asmx'], ['form', 'formulaire de la page de connexion']].map(([v, t]) => el('option', { value: v }, t))); meth.value = s.auth_method;
    const to = el('input', { type: 'number', value: s.timeout, min: 10, max: 600, style: { width: '90px' } });
    const auto = el('input', { type: 'checkbox', checked: s.auto_connect });
    b.append(el('div.card', el('div.form', ...this.row('Site SharePoint', site, 'Ex. https://aaccea.cea.fr ou l\'adresse d\'un sous-site'), ...this.row('Page de connexion', page, 'CEA Collab : /_layouts/15/i2i/SignInFBA.aspx'),
      ...this.row('Méthode', meth), ...this.row('Délai réseau (s)', to), el('label', ''), el('label.chk', auto, 'Se connecter automatiquement au démarrage'),
      el('label', 'Mot de passe'), el('div', s.has_password ? 'mémorisé (chiffré par Windows) ' : 'non mémorisé ', s.has_password ? el('button.btn.sm.ko', { on: { click: async () => { await api.forget(); toast('Mot de passe oublié.', 'ok'); this.show(this.node); } } }, 'Oublier') : '')),
      el('div.toolbar', { style: { marginTop: '12px' } }, el('button.btn.pri', { on: { click: () => this.save({ site_url: site.value.trim(), login_page: page.value.trim(), auth_method: meth.value, timeout: +to.value || 60, auto_connect: auto.checked }) } }, 'Enregistrer'))),
      el('div.card', el('h2', 'Connexion'), App.state.connected ? el('div', el('p', `Connecté à ${App.state.site} : ${App.state.user.title} (${App.state.authUsed}) — profil ${App.state.profile}.`),
        el('button.btn', { on: { click: () => this.diagnostic() } }, '🩺 Diagnostic de connexion et de navigation'), el('span.hint', { style: { marginLeft: '8px' } }, 'vérifie le site, les bibliothèques, les dossiers et les sous-sites visibles avec votre compte'))
        : el('p', 'Non connecté. ', el('button.btn.sm', { on: { click: () => App.go('connexion') } }, 'Se connecter'))));
  },

  async diagnostic() {
    const box = el('div', el('div.spin'));
    modal({ title: 'Diagnostic', xwide: true, body: box, buttons: [{ label: 'Copier le rapport', onClick: () => { api.clipboard((this.diag || []).map(x => `${x.ok ? 'OK ' : 'ERREUR '} ${x.etape} : ${typeof x.detail === 'string' ? x.detail : JSON.stringify(x.detail)}`).join('\n')); toast('Rapport copié : collez-le dans votre message.', 'ok'); return false; } }, { label: 'Fermer', kind: 'pri' }] });
    this.diag = await call('diagnostic').catch(() => null); box.innerHTML = ''; if (!this.diag) return;
    box.append(grid({ cols: [{ key: 'ok', label: '', nosort: true, render: x => el('b' + (x.ok ? '.okc' : '.err'), x.ok ? '✓' : '✗') }, { key: 'etape', label: 'Étape', nosort: true, render: x => el('b', x.etape) },
      { key: 'detail', label: 'Résultat', nosort: true, render: x => el('span', { style: { wordBreak: 'break-word' } }, String(x.detail)) }, { key: 'ms', label: 'ms', cls: 'num', nosort: true }], rows: this.diag, key: x => x.etape }).el);
  },
  indicateurs(b, s) {
    const inds = JSON.parse(JSON.stringify(s.indicators)); const tags = JSON.parse(JSON.stringify(s.tags));
    const ib = el('div'), tb = el('div');
    const drawI = () => {
      ib.innerHTML = '';
      ib.append(grid({ cols: [
        { key: 'name', label: 'Nom affiché', nosort: true, render: i => el('input', { type: 'text', value: i.name, on: { change: e => { i.name = e.target.value; } } }) },
        { key: 'column', label: 'Colonne SharePoint', nosort: true, render: i => el('input', { type: 'text', value: i.column, on: { change: e => { i.column = e.target.value.replace(/[^A-Za-z0-9_]/g, ''); } } }) },
        { key: 'kind', label: 'Type', nosort: true, render: i => { const x = el('select', { on: { change: e => { i.kind = e.target.value; } } }, [['Text', 'Texte'], ['Choice', 'Choix'], ['MultiChoice', 'Choix multiple'], ['DateTime', 'Date'], ['Number', 'Nombre'], ['Boolean', 'Oui/Non']].map(([v, t]) => el('option', { value: v }, t))); x.value = i.kind; return x; } },
        { key: 'choices', label: 'Valeurs (séparées par ;)', nosort: true, render: i => el('input', { type: 'text', value: (i.choices || []).join('; '), style: { width: '100%' }, on: { change: e => { i.choices = e.target.value.split(';').map(x => x.trim()).filter(Boolean); } } }) },
        { key: 'x', label: '', nosort: true, render: i => el('button.btn.sm.ko', { on: { click: () => { inds.splice(inds.indexOf(i), 1); drawI(); } } }, '✕') },
      ], rows: inds, key: i => String(inds.indexOf(i)) }).el, el('button.btn.sm', { style: { marginTop: '6px' }, on: { click: () => { inds.push({ name: 'Nouvel indicateur', column: 'GSP_Nouveau', kind: 'Text', choices: [] }); drawI(); } } }, '＋ Indicateur'));
    };
    const drawT = () => {
      tb.innerHTML = '';
      tb.append(grid({ cols: [
        { key: 'name', label: 'Indicateur', nosort: true, render: t => el('input', { type: 'text', value: t.name, on: { change: e => { t.name = e.target.value; } } }) },
        { key: 'color', label: 'Couleur', nosort: true, render: t => el('input', { type: 'color', value: t.color, on: { change: e => { t.color = e.target.value; } } }) },
        { key: 'keywords', label: 'Mots clés de suggestion (séparés par ;)', nosort: true, render: t => el('input', { type: 'text', value: (t.keywords || []).join('; '), style: { width: '100%' }, on: { change: e => { t.keywords = e.target.value.split(';').map(x => x.trim()).filter(Boolean); } } }) },
        { key: 'x', label: '', nosort: true, render: t => el('button.btn.sm.ko', { on: { click: () => { tags.splice(tags.indexOf(t), 1); drawT(); } } }, '✕') },
      ], rows: tags, key: t => String(tags.indexOf(t)) }).el, el('button.btn.sm', { style: { marginTop: '6px' }, on: { click: () => { tags.push({ name: 'Nouveau', color: '#607d8b', keywords: [] }); drawT(); } } }, '＋ Indicateur de classement'));
    };
    drawI(); drawT();
    const learn = el('input', { type: 'checkbox', checked: s.learning });
    b.append(el('div.card', el('h2', 'Indicateurs de métadonnées (colonnes SharePoint)'), el('p.hint', 'Après modification, utilisez « Indicateurs › Créer les colonnes » dans chaque bibliothèque (droit Modification ou Contrôle total). Les valeurs de choix ajoutées sont reportées dans les colonnes existantes.'), ib,
      el('div.toolbar', { style: { marginTop: '10px' } }, el('button.btn.pri', { on: { click: () => this.save({ indicators: inds }) } }, 'Enregistrer les indicateurs'),
        App.state.connected ? el('button.btn', { on: { click: async () => { for (const l of App.state.libs.filter(l => l.rights.manage_lists)) { const c = await call('ensureColumns', l.id).catch(() => null); if (c) toast(`${l.title} : ${c.length ? c.join(', ') : 'à jour'}`, 'ok'); } } } }, 'Créer / mettre à jour les colonnes dans les bibliothèques') : '')),
      el('div.card', el('h2', 'Indicateurs de classement (comme GestDoc) — ' + s.tags_label), el('p.hint', `Colonne « choix multiple » ${s.tags_column}. Les mots clés servent aux suggestions automatiques (nom du fichier, dossier, extension commençant par un point).`), tb,
        el('div', { style: { marginTop: '8px' } }, el('label.chk', learn, 'Apprendre de mes choix pour mieux suggérer')),
        el('div.toolbar', { style: { marginTop: '10px' } }, el('button.btn.pri', { on: { click: async () => { await this.saveShared('tags', tags); await this.save({ learning: learn.checked }); } } }, 'Enregistrer les indicateurs de classement'))));
  },

  profils(b, s) {
    const pf = JSON.parse(JSON.stringify(s.profile_features || {})); const F = App.meta.features, P = App.meta.profiles;
    const t = el('table.grid', el('thead', el('tr', el('th', 'Fonction'), P.map(p => el('th', p)))), el('tbody', Object.entries(F).map(([k, [label, def]]) => el('tr', el('td', label), P.map(p => el('td', { style: { textAlign: 'center' } }, el('input', { type: 'checkbox', checked: (pf[k] || def).includes(p), on: { change: e => { const cur = new Set(pf[k] || def); if (e.target.checked) cur.add(p); else cur.delete(p); pf[k] = P.filter(x => cur.has(x)); } } })))))));
    b.append(el('div.card', el('h2', 'Fonctions autorisées par profil'), el('p.hint', 'Le profil est déduit des droits SharePoint réels : Contrôle total (gère les droits), Utilisateur (peut ajouter ou modifier), Lecteur (lecture seule). SharePoint vérifie de toute façon les droits à chaque opération.'), t,
      el('div.toolbar', { style: { marginTop: '10px' } }, el('button.btn.pri', { on: { click: () => this.saveShared('profile_features', pf) } }, 'Enregistrer'), el('button.btn', { on: { click: () => this.saveShared('profile_features', {}).then(() => this.show(this.node)) } }, 'Valeurs par défaut'),
        el('span.hint', App.state.shared && App.state.shared.enabled ? 'Réglage partagé : s\'applique à tous les postes (Contrôle total).' : 'Réglage de ce poste (activez les réglages partagés pour l\'appliquer à tous).'))));
  },

  archivage(b, s) {
    const pat = el('input', { type: 'text', value: s.archive_pattern, style: { width: '100%' } });
    const excl = el('textarea', { rows: 4 }); excl.value = s.archive_exclude.join('\n');
    const max = el('input', { type: 'number', value: s.archive_max_mb, style: { width: '90px' } });
    const mp = el('input', { type: 'number', value: s.max_path_length, style: { width: '90px' } });
    const done = el('input', { type: 'text', value: s.archive_local_done_folder });
    const bk = el('input', { type: 'text', value: s.backup_root, style: { width: '100%' }, placeholder: 'Documents\\GestSP - Sauvegardes' });
    const types = el('textarea', { rows: 8 }); types.value = Object.entries(s.types).map(([k, v]) => `${k} = ${v.join(' ')}`).join('\n');
    b.append(el('div.card', el('div.form', ...this.row('Classement par défaut', pat, App.meta.patternHelp), ...this.row('Fichiers exclus', excl, 'Un motif par ligne (* et ? acceptés)'),
      ...this.row('Taille maximale (Mo)', max), ...this.row('Longueur max. des chemins', mp, '400 (SharePoint 2016+) ou 260 (SharePoint 2013)'), ...this.row('Dossier « archivé » local', done),
      ...this.row('Dossier des sauvegardes', el('div.toolbar', bk, el('button.btn.sm', { on: { click: async () => { const d = await api.pickFolder('Dossier des sauvegardes'); if (d) bk.value = d; } } }, 'Parcourir…')), 'Utilisé par « Effacer et réarchiver »'),
      ...this.row('Types de document', types, 'Une ligne par type : Nom = .ext1 .ext2 (variable {type})')),
    el('div.toolbar', { style: { marginTop: '10px' } }, el('button.btn.pri', { on: { click: () => this.save({ archive_pattern: pat.value, archive_exclude: excl.value.split('\n').map(x => x.trim()).filter(Boolean), archive_max_mb: +max.value || 250, max_path_length: +mp.value || 400, archive_local_done_folder: done.value || '_Archivé vers SharePoint', backup_root: bk.value.trim(),
      types: Object.fromEntries(types.value.split('\n').map(l => l.split('=')).filter(x => x.length === 2).map(([k, v]) => [k.trim(), v.split(/[\s,;]+/).filter(Boolean).map(e => (e.startsWith('.') ? e : '.' + e).toLowerCase())])) }) } }, 'Enregistrer'))));
  },

  diffusion(b, s) {
    const subj = el('input', { type: 'text', value: s.diffusion_subject, style: { width: '100%' } });
    const body = el('textarea', { rows: 7 }); body.value = s.diffusion_body;
    const stat = el('input', { type: 'text', value: s.diffusion_set_status });
    const f = k => el('input', { type: 'text', value: s[k] });
    const rv = f('workflow_status_review'), ok = f('workflow_status_ok'), ko = f('workflow_status_rejected'), rc = f('workflow_reviewer_column'), dc = f('workflow_due_column');
    const maj = el('input', { type: 'checkbox', checked: s.workflow_checkin_major });
    b.append(el('div.card', el('h2', 'Diffusion'), el('div.form', ...this.row('Objet', subj), ...this.row('Message', body, '{liens}, {documents}, {nb}'), ...this.row('Statut après diffusion', stat, 'Vide = ne pas modifier le statut'))),
      el('div.card', el('h2', 'Validation'), el('div.form', ...this.row('Statut « en relecture »', rv), ...this.row('Statut « validé »', ok), ...this.row('Statut après refus', ko), ...this.row('Colonne du relecteur', rc), ...this.row('Colonne de l\'échéance', dc),
        el('label', ''), el('label.chk', maj, 'À la validation, archiver une version majeure si le document est extrait par le relecteur'))),
      el('button.btn.pri', { on: { click: () => this.save({ diffusion_subject: subj.value, diffusion_body: body.value, diffusion_set_status: stat.value.trim(), workflow_status_review: rv.value, workflow_status_ok: ok.value, workflow_status_rejected: ko.value, workflow_reviewer_column: rc.value, workflow_due_column: dc.value, workflow_checkin_major: maj.checked }) } }, 'Enregistrer'));
  },

  conservation(b, s) {
    const rules = Object.entries(s.retention).map(([k, v]) => ({ k, v }));
    const box = el('div');
    const draw = () => { box.innerHTML = ''; box.append(grid({ cols: [{ key: 'k', label: 'Type de document ou indicateur', nosort: true, render: r => el('input', { type: 'text', value: r.k, on: { change: e => { r.k = e.target.value; } } }) },
      { key: 'v', label: 'Durée (années, 0 = illimitée)', nosort: true, render: r => el('input', { type: 'number', value: r.v, min: 0, style: { width: '90px' }, on: { change: e => { r.v = +e.target.value; } } }) },
      { key: 'x', label: '', nosort: true, render: r => el('button.btn.sm.ko', { on: { click: () => { rules.splice(rules.indexOf(r), 1); draw(); } } }, '✕') }], rows: rules, key: r => String(rules.indexOf(r)) }).el, el('button.btn.sm', { style: { marginTop: '6px' }, on: { click: () => { rules.push({ k: '', v: 5 }); draw(); } } }, '＋ Règle')); };
    draw();
    const def = el('input', { type: 'number', value: s.retention_default_years, style: { width: '90px' } });
    const base = el('select', el('option', { value: 'created' }, 'date de création'), el('option', { value: 'modified' }, 'date de modification')); base.value = s.retention_base;
    b.append(el('div.card', el('h2', 'Durées de conservation'), el('p.hint', 'La date « Conserver jusqu\'au » = date de référence + durée la plus longue des règles qui s\'appliquent (type de document ou indicateurs) ; une règle « 0 » (illimitée) l\'emporte.'), box,
      el('div.form', { style: { marginTop: '10px' } }, ...this.row('Durée par défaut (années)', def), ...this.row('Date de référence', base)),
      el('div.toolbar', { style: { marginTop: '10px' } }, el('button.btn.pri', { on: { click: async () => { await this.saveShared('retention', Object.fromEntries(rules.filter(r => r.k.trim()).map(r => [r.k.trim(), +r.v || 0]))); await this.save({ retention_default_years: +def.value || 0, retention_base: base.value }); } } }, 'Enregistrer'))));
  },

  alertes(b, s) {
    const w = s.watches || [];
    const iv = el('input', { type: 'number', value: s.watch_interval_min, min: 5, style: { width: '90px' } });
    b.append(el('div.card', el('h2', 'Dossiers surveillés'), el('p.hint', 'Une notification Windows signale les documents ajoutés ou modifiés par d\'autres personnes. Pour surveiller un dossier : clic droit dans l\'explorateur › « Surveiller ce dossier ».'),
      grid({ cols: [{ key: 'name', label: 'Dossier' }, { key: 'lib_title', label: 'Bibliothèque', cls: 'q' }, { key: 'last', label: 'Dernière vérification', render: x => fmt.date(x.last) },
        { key: 'x', label: '', nosort: true, render: x => el('button.btn.sm.ko', { on: { click: async () => { await this.save({ watches: w.filter(y => y !== x) }, 'Alerte supprimée.'); api.restartWatches(); this.show(this.node); } } }, 'Supprimer') }], rows: w, key: x => x.url, empty: 'Aucun dossier surveillé.' }).el,
      el('div.form', { style: { marginTop: '10px' } }, ...this.row('Vérifier toutes les (min)', iv)),
      el('button.btn.pri', { style: { marginTop: '8px' }, on: { click: async () => { await this.save({ watch_interval_min: Math.max(5, +iv.value || 15) }); api.restartWatches(); } } }, 'Enregistrer')));
  },

  partage(b) {
    const st = App.state;
    if (!st.connected) { b.append(el('div.warn', 'Connectez-vous pour gérer les réglages partagés.')); return; }
    b.append(el('div.card', el('h2', 'Réglages partagés sur le site'),
      el('p', 'Les réglages communs (tableau des profils, indicateurs de classement, durées de conservation) et le journal des opérations peuvent être enregistrés sur le site, dans deux listes masquées : ', el('code', 'GestSP_Configuration'), ' et ', el('code', 'GestSP_Journal'), '. Tous les postes GestSP les utilisent alors ; seuls les profils Contrôle total peuvent les modifier.'),
      st.shared.enabled ? el('p.okc', '✓ Activés sur ce site (' + (st.shared.keys.join(', ') || 'aucun réglage') + ').') : el('p', 'Non activés sur ce site.', st.shared.error ? el('span.err', ' ' + st.shared.error) : ''),
      !st.shared.enabled ? el('button.btn.pri', { disabled: !st.webRights.manage_permissions, on: { click: async () => { const r = await call('sharedSetup').catch(() => null); if (r) { App.state = r; toast('Réglages partagés activés.', 'ok'); this.show(this.node); } } } }, 'Activer les réglages partagés (Contrôle total)') : ''));
  },

  async maj(b) {
    const e = await api.majEtat();
    const src = el('select', el('option', { value: 'github' }, 'GitHub (releases du dépôt AAC-Gestion-Suite)'), el('option', { value: 'dossier' }, 'Dossier réseau / partagé')); src.value = e.source;
    const dir = el('span', e.dossier || '(aucun)'); const auto = el('input', { type: 'checkbox', checked: e.auto });
    const res = el('div#mj-res'); const prog = el('div.task.hidden#mj-prog', { style: { margin: '8px 0' } }, el('div.bar', el('div')), el('span.l'));
    if (!Parametres.ecouteMaj) { Parametres.ecouteMaj = true; api.on('maj-progress', p => { const g = $('#mj-prog'); if (!g) return; g.classList.remove('hidden'); $('.bar div', g).style.width = (p.t ? (p.d / p.t) * 100 : 0) + '%'; $('.l', g).textContent = fmt.size(p.d) + (p.t ? ' / ' + fmt.size(p.t) : ''); }); }
    const etat = r => {
      res.innerHTML = '';
      if (r.erreur) res.append(el('p.err', 'Recherche impossible : ' + r.erreur));
      else if (!r.dispo) res.append(el('p', 'Aucune version publiée trouvée.'));
      else if (r.nouvelle) res.append(el('p', el('b', `Version ${r.dispo.version} disponible`), ` (${fmt.size(r.dispo.taille)}${r.dispo.date ? ', ' + fmt.day(r.dispo.date) : ''}).`, ' ', el('button.btn.pri#mj-dl', { on: { click: () => this.telecharger(res, prog) } }, 'Télécharger et vérifier')));
      else res.append(el('p.okc', `GestSP est à jour (dernière version publiée : ${r.dispo.version}).`));
    };
    b.append(el('div.card', el('h2', 'Mise à jour de GestSP'),
      el('p', `Version installée : `, el('b', e.actuelle), ` · moteur Electron ${e.electron}`, e.precedente ? ` · version précédente conservée : ${e.precedente}` : ''),
      el('p.hint', "Même procédure que SPRE Terrain : seul resources\\app.asar est remplacé (le programme GestSP.exe ne change pas). Le fichier est contrôlé (empreinte SHA-256, signature, version du moteur) ; GestSP redémarre et revient automatiquement à l'ancienne version si la nouvelle ne démarre pas."),
      el('div.form', el('label', 'Source'), src, el('label', 'Dossier'), el('div', dir, ' ', el('button.btn.sm', { on: { click: async () => { const d = await api.majDossier(); if (d) dir.textContent = d; } } }, 'Choisir…')),
        el('label', ''), el('label.chk', auto, 'Rechercher automatiquement les mises à jour')),
      el('div.toolbar', { style: { marginTop: '10px' } },
        el('button.btn#mj-chk', { on: { click: async () => { await api.saveSettings({ maj_source: src.value, maj_auto: auto.checked }); res.innerHTML = ''; res.append(el('div.spin')); etat(await api.majCheck()); } } }, '🔎 Rechercher une mise à jour'),
        el('button.btn', { on: { click: async () => { const r = await tryDo(() => api.majFichier()); if (r) this.prete(res, r); } } }, 'Installer depuis un fichier zip…'),
        e.precedente ? el('button.btn.ko', { on: { click: async () => { if (!(await confirmer(`Revenir à la version ${e.precedente} ? GestSP va redémarrer.`, 'Revenir', 'ko'))) return; const r = await api.majRetour(); if (!r.ok) modal({ title: 'Retour impossible', body: el('p', r.msg) }); } } }, `↶ Revenir à la version ${e.precedente}`) : ''),
      prog, res));
    if (e.prete) res.append(el('p', `Version ${e.prete} prête à installer.`, ' ', el('button.btn.pri#mj-go', { on: { click: () => this.installer() } }, 'Installer et redémarrer')));
  },
  async telecharger(res, prog) { const r = await tryDo(() => api.majTelecharger()); if (r) this.prete(res, r); },
  prete(res, r) {
    res.innerHTML = '';
    res.append(el('p.okc', `✓ Version ${r.version} téléchargée et contrôlée${r.sha ? ' (empreinte SHA-256 vérifiée)' : ''}, signature valide.`), r.plusRecente ? '' : el('p.warn', `Attention : la version ${r.version} n'est pas plus récente que la version installée.`),
      el('button.btn.pri#mj-go', { on: { click: () => this.installer(!r.plusRecente) } }, 'Installer et redémarrer'));
  },
  async installer(ancienne = false) {
    if (!(await confirmer('GestSP va se fermer, installer la mise à jour puis redémarrer. Continuer ?', 'Installer'))) return;
    let r = await api.majInstaller(false);
    if (!r.ok && r.ancienne && ancienne) r = await api.majInstaller(true);
    if (!r.ok) modal({ title: 'Installation impossible', body: el('p', r.msg) });
  },

  async donnees(b) {
    const i = App.info;
    b.append(el('div.card', el('h2', 'Données de GestSP'), el('div.kv', el('b', 'Version'), el('span', `${i.version} (Electron ${i.electron})`), el('b', 'Dossier des données'), el('span', i.dataDir), el('b', 'Mot de passe'), el('span', i.chiffrement ? 'chiffré par Windows (DPAPI)' : 'chiffrement indisponible : non mémorisé')),
      el('div.toolbar', el('button.btn', { on: { click: () => api.openDataDir() } }, 'Ouvrir le dossier des données'), el('button.btn', { on: { click: async () => { const r = await api.createShortcut(); toast(r.ok ? 'Raccourci créé sur le Bureau.' : r.msg || 'Création impossible.', r.ok ? 'ok' : 'err'); } } }, 'Raccourci sur le Bureau'),
        el('button.btn', { on: { click: async () => { if (!(await confirmer('Rétablir tous les paramètres par défaut sur ce poste (connexion, indicateurs, archivage…) ?', 'Rétablir', 'ko'))) return; const d = await api.defaults(); const keep = { site_url: App.settings.site_url, username: App.settings.username }; await this.save(Object.assign({}, d, keep), 'Paramètres par défaut rétablis.'); this.show(this.node); } } }, 'Paramètres par défaut'))));
  },
};
App.register('parametres', Parametres);
