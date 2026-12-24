'use strict';
/* GestSP — Explorateur : bibliothèques et dossiers, documents avec indicateurs, aperçu, actions */
const Explorateur = {
  mount(node) {
    this.node = node; this.items = []; this.columns = []; this.filter = '';
    node.append(el('div.head', el('h1', 'Explorateur'), el('div.crumbs#ex-crumbs')));
    const tree = el('div.ex-tree#ex-tree');
    const filt = el('input', { type: 'search', placeholder: 'Filtrer ce dossier…', style: { width: '220px' }, on: { input: e => { this.filter = fold(e.target.value); this.draw(); } } });
    this.bar = el('div.toolbar#ex-bar');
    const list = el('div.ex-list', el('div.bar', this.bar, el('div.toolbar', filt, el('span.grow'), el('label.chk', el('input', { type: 'checkbox', checked: App.settings.preview_visible, on: { change: e => { App.settings.preview_visible = e.target.checked; api.saveSettings({ preview_visible: e.target.checked }); $('.explorer', node).classList.toggle('nopv', !e.target.checked); } } }), 'Aperçu'))), el('div.tbl#ex-tbl'));
    const pv = el('div.ex-pv#ex-pv', el('div.empty', 'Sélectionnez un document.'));
    node.append(el('div.explorer' + (App.settings.preview_visible ? '' : '.nopv'), tree, list, pv));
    this.dnd($('#ex-tbl', node));
    this.drawTree(); this.open(App.lib, App.folder);
  },
  show(node, p) { if (App.folder !== this.folder || App.lib !== this.libId) this.open(App.lib, App.folder); },
  refresh() { this.open(this.libId, this.folder); },
  lib() { return App.libInfo(this.libId); },

  /* ---------- arborescence ---------- */
  drawTree() {
    const box = $('#ex-tree', this.node); box.innerHTML = '';
    const node = (lib, f, depth) => {
      const wrap = el('div'); let kids = null, open = false;
      const tw = el('span.tw', '▸');
      const row = el('div.tree-node', { 'data-url': f.url, style: { paddingLeft: 4 + depth * 14 + 'px' } }, tw, depth ? '📁 ' : '📚 ', el('span' + (depth ? '' : '.tree-lib'), f.name));
      const toggle = async (force) => {
        open = force === undefined ? !open : force; tw.textContent = open ? '▾' : '▸';
        if (open && !kids) { kids = el('div'); wrap.append(kids); const sub = await api.svc('tree', lib.id, f.url).catch(() => []); if (!sub.length) tw.textContent = ' '; for (const s of sub) kids.append(node(lib, s, depth + 1)); }
        else if (kids) kids.classList.toggle('hidden', !open);
      };
      tw.addEventListener('click', e => { e.stopPropagation(); toggle(); });
      row.addEventListener('click', () => { this.open(lib.id, f.url); if (!open) toggle(true); });
      row.addEventListener('contextmenu', e => { e.preventDefault(); this.open(lib.id, f.url); this.menuDossier(e, lib.id, f); });
      if (!depth && lib.id === App.lib) setTimeout(() => toggle(true), 0);
      wrap.append(row); return wrap;
    };
    for (const l of App.state.libs) box.append(node(l, { name: l.title, url: l.rootUrl }, 0));
    if (!App.state.libs.length) box.append(el('div.empty', 'Aucune bibliothèque accessible.'));
  },
  markTree() { for (const r of $$('.tree-node', $('#ex-tree', this.node))) r.classList.toggle('on', r.dataset.url === this.folder); },

  /* ---------- contenu d'un dossier ---------- */
  async open(libId, folder) {
    if (!libId) return;
    const lib = App.libInfo(libId); if (!lib) return;
    this.libId = libId; this.folder = folder || lib.rootUrl; App.lib = libId; App.folder = this.folder;
    api.saveSettings({ last_library: lib.title });
    this.markTree(); this.crumbs(); this.toolbar();
    const tbl = $('#ex-tbl', this.node); tbl.innerHTML = ''; tbl.append(el('div.spin'));
    const r = await api.svc('list', libId, this.folder).catch(e => { tbl.innerHTML = ''; tbl.append(el('div.empty.err', errMsg(e))); return null; });
    if (!r || this.folder !== r.folder) return;
    this.items = r.items; this.columns = r.columns; this.sel = new Set();
    this.draw(); this.toolbar(); this.preview();
  },
  crumbs() {
    const lib = this.lib(); const c = $('#ex-crumbs', this.node); c.innerHTML = '';
    const rel = this.folder.slice(lib.rootUrl.length).split('/').filter(Boolean);
    c.append(el('a', { on: { click: () => this.open(lib.id, lib.rootUrl) } }, lib.title));
    let u = lib.rootUrl; for (const p of rel) { u += '/' + p; const uu = u; c.append(' › ', el('a', { on: { click: () => this.open(lib.id, uu) } }, p)); }
    c.append(el('span.badge', { style: { marginLeft: '10px', background: '#e3effa', color: '#1f4e79' }, title: 'Votre profil GestSP et vos droits SharePoint dans cette bibliothèque' }, lib.profile === lib.rights.label ? lib.profile : `${lib.profile} · droits ${lib.rights.label}`));
  },
  draw() {
    const s = App.settings; const st = (s.indicators.find(i => i.name.toLowerCase() === 'statut') || {}).column;
    const rows = this.filter ? this.items.filter(i => fold([i.name, ...Object.values(i.meta || {}).flat()].join(' ')).includes(this.filter)) : this.items;
    const cols = [
      { key: 'name', label: 'Nom', render: i => el('span.fname', fico(i.name, i.isFolder), el('span', i.name), i.unique ? el('span', { title: 'Autorisations propres' }, '🔒') : '', i.checkedOutBy ? el('span.lock', { title: 'Extrait par ' + i.checkedOutBy }, ' ✎ ' + i.checkedOutBy) : '') },
      { key: 'modified', label: 'Modifié', cls: 'nw', render: i => fmt.date(i.modified) },
      { key: 'modifiedBy', label: 'Par', cls: 'q' },
      { key: 'size', label: 'Taille', cls: 'num', render: i => (i.isFolder ? (i.itemCount ? i.itemCount + ' él.' : '') : fmt.size(i.size)) },
    ];
    if (this.columns.includes(s.tags_column)) cols.push({ key: 'tags', label: s.tags_label, get: i => fmt.list(i.meta[s.tags_column]).join(), render: i => tagChips(i.meta[s.tags_column]) });
    if (st && this.columns.includes(st)) cols.push({ key: 'statut', label: 'Statut', get: i => i.meta[st], render: i => i.meta[st] || '' });
    this.g = grid({ cols, rows, sel: this.sel, onSel: () => { this.toolbar(); this.preview(); }, onOpen: i => (i.isFolder ? this.open(this.libId, i.url) : this.ouvrir(i, 'local')), onMenu: (e, i) => this.menu(e, i), empty: this.filter ? 'Aucun élément ne correspond au filtre.' : 'Dossier vide — glissez des fichiers ici pour les déposer.' });
    const t = $('#ex-tbl', this.node); t.innerHTML = ''; t.append(this.g.el);
  },
  selection() { return this.g ? this.g.selected() : []; },

  /* ---------- barre d'actions (selon le profil et les droits) ---------- */
  toolbar() {
    const b = this.bar; if (!b) return; b.innerHTML = '';
    const lib = this.lib(); if (!lib) return;
    const sel = this.selection(), one = sel.length === 1 ? sel[0] : null, files = sel.filter(i => !i.isFolder);
    const B = (label, fn, ok = true, title = '') => el('button.btn', { disabled: !ok, title, on: { click: fn } }, label);
    b.append(
      B('＋ Dossier', () => this.nouveauDossier(), lib.rights.add),
      B('⤒ Déposer', () => Dialogs.depot(this.libId, this.folder, null, () => this.refresh()), lib.rights.add, 'Déposer des fichiers du PC (ou glissez-les dans la liste)'),
      B('⤓ Télécharger', () => this.telecharger(sel), sel.length > 0),
      B('🏷 Indicateurs', () => Dialogs.indicateurs(this.libId, sel, () => this.refresh()), sel.length > 0 && lib.caps.indicators, lib.caps.indicators ? '' : 'Profil Utilisateur ou Contrôle total'),
      B('✉ Diffuser', () => Dialogs.diffuser(this.libId, files), files.length > 0 && lib.caps.diffusion),
      B('✎ Renommer', () => this.renommer(one), !!one && lib.rights.edit),
      B('➜ Déplacer', () => Dialogs.deplacer(this.libId, sel, false, () => this.refresh()), sel.length > 0 && lib.caps.delete),
      B('⧉ Copier', () => Dialogs.deplacer(this.libId, sel, true, () => this.refresh()), sel.length > 0),
      B('🗑 Supprimer', () => this.supprimer(sel), sel.length > 0 && lib.caps.delete),
      B('🕘 Versions', () => Dialogs.versions(this.libId, one, () => this.refresh()), !!one && !one.isFolder),
      B('🔐 Droits', () => Dialogs.droits(this.libId, one || null), lib.caps.rights_view, 'Droits de la sélection (ou de la bibliothèque)'),
      el('span.grow'),
      B('⤓ Tout télécharger', () => this.toutTelecharger(), lib.caps.download_all, 'Télécharge ce dossier et ses sous-dossiers, avec les indicateurs'),
    );
  },
  menu(e, i) {
    const lib = this.lib(); const sel = this.selection();
    menu(e.clientX, e.clientY, [
      i.isFolder ? { label: '📂 Ouvrir', run: () => this.open(this.libId, i.url) } : { label: '📄 Ouvrir sur le PC', run: () => this.ouvrir(i, 'local') },
      !i.isFolder ? { label: '🌐 Ouvrir dans le navigateur', run: () => this.ouvrir(i, 'web') } : null,
      { label: '🔗 Copier le lien', run: () => this.lien(i) },
      '-',
      { label: '🏷 Indicateurs…', disabled: !lib.caps.indicators, run: () => Dialogs.indicateurs(this.libId, sel, () => this.refresh()) },
      { label: '✉ Diffuser…', disabled: !sel.some(x => !x.isFolder) || !lib.caps.diffusion, run: () => Dialogs.diffuser(this.libId, sel.filter(x => !x.isFolder)) },
      { label: '✔ Demander une relecture…', disabled: !lib.caps.validation || i.isFolder, run: () => Dialogs.relecture(this.libId, sel.filter(x => !x.isFolder), () => this.refresh()) },
      { label: '🕘 Versions / extraction…', disabled: i.isFolder, run: () => Dialogs.versions(this.libId, i, () => this.refresh()) },
      '-',
      { label: '✎ Renommer…', disabled: sel.length !== 1 || !lib.rights.edit, run: () => this.renommer(i) },
      { label: '➜ Déplacer…', disabled: !lib.caps.delete, run: () => Dialogs.deplacer(this.libId, sel, false, () => this.refresh()) },
      { label: '⧉ Copier…', run: () => Dialogs.deplacer(this.libId, sel, true, () => this.refresh()) },
      { label: '⤓ Télécharger…', run: () => this.telecharger(sel) },
      { label: '🗑 Supprimer…', disabled: !lib.caps.delete, run: () => this.supprimer(sel) },
      '-',
      { label: '🔐 Droits…', disabled: !lib.caps.rights_view, run: () => Dialogs.droits(this.libId, i) },
      i.isFolder ? { label: '🔔 Surveiller ce dossier', disabled: !lib.caps.alerts, run: () => this.surveiller(i) } : null,
      i.isFolder ? { label: '♻ Effacer et réarchiver…', disabled: !lib.caps.rearchive, run: () => Archivage.reArchiver(this.libId, i.url) } : null,
    ].filter(Boolean));
  },
  menuDossier(e, libId, f) {
    const lib = App.libInfo(libId);
    menu(e.clientX, e.clientY, [
      { label: '＋ Nouveau dossier…', disabled: !lib.rights.add, run: () => this.nouveauDossier() },
      { label: '⤒ Déposer des fichiers…', disabled: !lib.rights.add, run: () => Dialogs.depot(libId, f.url, null, () => this.refresh()) },
      { label: '⤓ Tout télécharger…', disabled: !lib.caps.download_all, run: () => this.toutTelecharger() },
      { label: '🔔 Surveiller ce dossier', disabled: !lib.caps.alerts, run: () => this.surveiller(f) },
      { label: '★ Ajouter aux favoris', run: () => this.favori(f) },
      { label: '🔐 Droits…', disabled: !lib.caps.rights_view, run: () => Dialogs.droits(libId, f.url === lib.rootUrl ? null : this.items.find(x => x.url === f.url) || null) },
    ]);
  },

  /* ---------- aperçu et propriétés ---------- */
  async preview() {
    const pv = $('#ex-pv', this.node); if (!pv) return;
    const sel = this.selection(); pv.innerHTML = '';
    if (sel.length !== 1) { pv.append(el('div.empty', sel.length ? `${sel.length} éléments sélectionnés` : 'Sélectionnez un document.')); return; }
    const i = sel[0]; const s = App.settings;
    pv.append(el('div.fname', fico(i.name, i.isFolder), el('b', { style: { wordBreak: 'break-word' } }, i.name)));
    const kv = el('div.kv', el('b', 'Modifié'), el('span', fmt.date(i.modified), ' par ', i.modifiedBy || '—'), el('b', 'Créé'), el('span', fmt.date(i.created), i.author ? ' par ' + i.author : ''));
    if (!i.isFolder) kv.append(el('b', 'Taille'), el('span', fmt.size(i.size)), el('b', 'Version'), el('span', i.version || '—'));
    if (i.checkedOutBy) kv.append(el('b', 'Extrait par'), el('span.lock', i.checkedOutBy));
    for (const ind of s.indicators) { const v = (i.meta || {})[ind.column]; if (v !== undefined && v !== null && v !== '' && !(Array.isArray(v) && !v.length)) kv.append(el('b', ind.name), el('span', ind.kind === 'DateTime' ? fmt.day(v) : fmt.list(v).join(', '))); }
    if (fmt.list((i.meta || {})[s.tags_column]).length) kv.append(el('b', s.tags_label), tagChips(i.meta[s.tags_column]));
    if ((i.meta || {})[s.workflow_reviewer_column]) kv.append(el('b', 'Relecteur'), el('span', i.meta[s.workflow_reviewer_column]));
    if ((i.meta || {})[s.retention_column]) kv.append(el('b', 'Conserver jusqu\'au'), el('span', fmt.day(i.meta[s.retention_column])));
    pv.append(kv, el('div.toolbar', !i.isFolder ? el('button.btn.sm', { on: { click: () => this.ouvrir(i, 'local') } }, 'Ouvrir') : '', !i.isFolder ? el('button.btn.sm', { on: { click: () => this.ouvrir(i, 'web') } }, 'Navigateur') : '', el('button.btn.sm', { on: { click: () => this.lien(i) } }, 'Copier le lien')));
    if (i.isFolder) return;
    const box = el('div', { style: { marginTop: '10px' } }, el('div.spin')); pv.append(box);
    const p = await api.svc('preview', this.libId, i).catch(() => ({ kind: null }));
    if (this.selection()[0] !== i) return;
    box.innerHTML = '';
    if (p.kind === 'image') box.append(el('img.pv-img', { src: `data:${p.mime};base64,${p.base64}` }));
    else if (p.kind === 'pdf') { const u = URL.createObjectURL(new Blob([Uint8Array.from(atob(p.base64), c => c.charCodeAt(0))], { type: 'application/pdf' })); box.append(el('iframe.pv-frame', { src: u })); }
    else if (p.kind === 'text') box.append(el('div.pv-text', p.text));
    else box.append(el('div.hint', p.msg || 'Pas d\'aperçu pour ce type de fichier.'));
  },

  /* ---------- actions ---------- */
  async ouvrir(i, mode) { await tryDo(() => api.openSp(this.libId, i, mode)); },
  async lien(i) { await api.clipboard(App.state.site.replace(/^(https?:\/\/[^/]+).*$/, '$1') + encodeURI(i.url)); toast('Lien copié.', 'ok'); },
  async nouveauDossier() { const n = await demander('Nouveau dossier', `Nom du dossier à créer dans ${this.folder}`); if (!n) return; await call('createFolder', this.libId, this.folder, n); this.refresh(); this.drawTree(); },
  async renommer(i) { const n = await demander('Renommer', 'Nouveau nom', i.name); if (!n || n === i.name) return; await call('rename', this.libId, i, n); this.refresh(); },
  async supprimer(sel) {
    const nd = sel.filter(i => i.isFolder).length;
    if (!(await confirmer(`Mettre à la corbeille du site ${sel.length} élément(s)${nd ? ` dont ${nd} dossier(s) et tout leur contenu` : ''} ?\nIls restent récupérables depuis la corbeille SharePoint.`, 'Supprimer', 'ko'))) return;
    resultats('Suppression', await call('recycle', this.libId, sel)); this.refresh();
  },
  async telecharger(sel) { const d = await api.pickFolder('Télécharger dans…'); if (!d) return; const r = await call('download', this.libId, sel, d); resultats('Téléchargement', r); if (r.some(x => x.ok)) api.openPath(d); },
  async toutTelecharger() { const d = await api.pickFolder(`Tout télécharger « ${this.folder} » dans…`); if (!d) return; const r = await call('downloadAll', this.libId, this.folder, d); resultats('Tout télécharger', r.files); api.openPath(r.dest); },
  async surveiller(f) {
    const w = App.settings.watches || []; if (w.some(x => x.url === f.url)) { toast('Ce dossier est déjà surveillé.'); return; }
    w.push({ lib_id: this.libId, lib_title: this.lib().title, url: f.url, name: f.name, last: new Date().toISOString() });
    App.settings = await api.saveSettings({ watches: w }); api.restartWatches(); toast(`Alerte activée : vous serez prévenu des modifications dans « ${f.name} ».`, 'ok');
  },
  async favori(f) { const fv = App.settings.favorites || []; if (!fv.some(x => x.url === f.url)) fv.push({ lib_id: this.libId, lib_title: this.lib().title, url: f.url, name: f.name }); App.settings = await api.saveSettings({ favorites: fv }); toast('Ajouté aux favoris (Recherche › Favoris).', 'ok'); },
  /* glisser-déposer depuis l'Explorateur Windows */
  dnd(zone) {
    zone.addEventListener('dragover', e => { if (e.dataTransfer.types.includes('Files')) { e.preventDefault(); zone.classList.add('drop'); } });
    zone.addEventListener('dragleave', () => zone.classList.remove('drop'));
    zone.addEventListener('drop', async e => {
      e.preventDefault(); zone.classList.remove('drop');
      const paths = await api.dropPaths([...e.dataTransfer.files].map(f => api.pathForFile(f)).filter(Boolean));
      if (!paths.length) { toast('Seuls des fichiers peuvent être déposés (pour un dossier complet : Archivage).', 'err'); return; }
      Dialogs.depot(this.libId, this.folder, paths, () => this.refresh());
    });
  },
};
App.register('explorateur', Explorateur);
