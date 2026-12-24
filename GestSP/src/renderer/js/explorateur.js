'use strict';
/* GestSP — Explorateur : bibliothèques et dossiers, documents avec indicateurs, aperçu, actions.
   Glisser-déposer (dans GestSP et depuis Windows, fichiers et dossiers), sélection multiple (cases, Ctrl, Maj, Ctrl+A),
   couper / copier / coller, annulation d'un déplacement, raccourcis clavier, menus du clic droit. */
const Explorateur = {
  clip: null,          // { mode: 'cut' | 'copy', libId, items }
  hist: [], pos: -1,   // historique de navigation (Précédent / Suivant)
  dragging: null,      // éléments en cours de glisser-déposer interne

  mount(node) {
    this.node = node; this.items = []; this.columns = []; this.filter = '';
    this.bNav = { back: el('button.navb', { title: 'Précédent (Alt+←)', on: { click: () => this.histo(-1) } }, '←'), fwd: el('button.navb', { title: 'Suivant (Alt+→)', on: { click: () => this.histo(1) } }, '→'), up: el('button.navb', { title: 'Dossier parent (Alt+↑)', on: { click: () => this.parent() } }, '↑') };
    node.append(el('div.head', el('h1', 'Explorateur'), this.bNav.back, this.bNav.fwd, this.bNav.up, el('div.crumbs#ex-crumbs')));
    const tree = el('div.ex-tree#ex-tree');
    this.filt = el('input', { type: 'search', placeholder: 'Filtrer ce dossier… (Ctrl+F)', style: { width: '240px' }, on: { input: e => { this.filter = fold(e.target.value); this.draw(); } } });
    this.bar = el('div.toolbar#ex-bar');
    const list = el('div.ex-list', el('div.bar', this.bar, el('div.toolbar', this.filt, el('span#ex-sel'), el('span.grow'), el('label.chk', el('input', { type: 'checkbox', checked: App.settings.preview_visible, on: { change: e => { App.settings.preview_visible = e.target.checked; api.saveSettings({ preview_visible: e.target.checked }); $('.explorer', node).classList.toggle('nopv', !e.target.checked); } } }), 'Aperçu'))), el('div.tbl#ex-tbl'));
    const pv = el('div.ex-pv#ex-pv', el('div.empty', 'Sélectionnez un document.'));
    node.append(el('div.explorer' + (App.settings.preview_visible ? '' : '.nopv'), tree, list, pv));
    this.zone($('#ex-tbl', node));
    if (!Explorateur.clavierPose) { Explorateur.clavierPose = true; document.addEventListener('keydown', e => Explorateur.clavier(e)); }
    this.drawTree(); this.open(App.lib, App.folder);
  },
  show() { if (App.folder !== this.folder || App.lib !== this.libId) this.open(App.lib, App.folder); },
  refresh() { this.open(this.libId, this.folder, { keepSel: true, noHist: true }); },
  lib(id) { return App.libInfo(id || this.libId); },

  /* ---------- arborescence : sites › sous-sites › bibliothèques › dossiers ---------- */
  drawTree() {
    const box = $('#ex-tree', this.node); box.innerHTML = '';
    const ligne = (depth, icone, titre, cls = '') => { const tw = el('span.tw', '▸'); const row = el('div.tree-node', { style: { paddingLeft: 4 + depth * 14 + 'px' } }, tw, icone + ' ', el('span' + cls, titre)); return { row, tw }; };
    /* nœud repliable : charge ses enfants à la première ouverture */
    const repliable = (row, tw, charger, wrap) => {
      let kids = null, open = false;
      const toggle = async (force) => {
        open = force === undefined ? !open : force; tw.textContent = open ? '▾' : '▸';
        if (open && !kids) { kids = el('div'); wrap.append(kids); kids.append(el('div.hint', { style: { paddingLeft: '30px' } }, 'chargement…')); const n = await charger(kids).catch(e => { kids.innerHTML = ''; kids.append(el('div.hint.err', { style: { paddingLeft: '30px' } }, errMsg(e))); return 1; }); if (!n) tw.textContent = ' '; }
        else if (kids) kids.classList.toggle('hidden', !open);
      };
      tw.addEventListener('click', e => { e.stopPropagation(); toggle(); });
      return toggle;
    };
    const dossier = (lib, f, depth) => {
      const racine = f.url === lib.rootUrl;
      const wrap = el('div'); const { row, tw } = ligne(depth, racine ? '📚' : '📁', f.name, racine ? '.tree-lib' : '');
      row.dataset.url = f.url; if (racine) row.title = `${lib.title} — ${lib.profile} (${lib.rights.label})`;
      const toggle = repliable(row, tw, async kids => { const sub = await api.svc('tree', lib.id, f.url); kids.innerHTML = ''; for (const x of sub) kids.append(dossier(lib, x, depth + 1)); return sub.length; }, wrap);
      row.addEventListener('click', () => { this.open(lib.id, f.url); toggle(true); });
      row.addEventListener('contextmenu', e => { e.preventDefault(); this.menuDossier(e, lib.id, f); });
      this.cible(row, lib.id, f.url);
      if (lib.id === App.lib) setTimeout(() => toggle(true), 0);
      wrap.append(row); return wrap;
    };
    const site = (w, depth, ouvert = false) => {
      const wrap = el('div'); const { row, tw } = ligne(depth, depth ? '🌐' : '🏢', w.title || w.url, '.tree-lib');
      row.title = w.url;
      const toggle = repliable(row, tw, async kids => {
        const c = await api.svc('webContent', w.url); kids.innerHTML = '';
        for (const l of c.libs) { const i = App.state.libs.findIndex(x => x.id === l.id); if (i >= 0) App.state.libs[i] = l; else App.state.libs.push(l); kids.append(dossier(l, { name: l.title, url: l.rootUrl }, depth + 1)); }
        for (const sw of c.webs) kids.append(site(sw, depth + 1));
        if (c.error && !c.libs.length) kids.append(el('div.hint', { style: { paddingLeft: 20 + depth * 14 + 'px' } }, 'Bibliothèques non lisibles : ' + c.error));
        if (!c.libs.length && !c.webs.length && !c.error) kids.append(el('div.hint', { style: { paddingLeft: 20 + depth * 14 + 'px' } }, 'Aucune bibliothèque accessible.'));
        if (!App.lib && c.libs.length) this.open(c.libs[0].id, c.libs[0].rootUrl);
        return 1;
      }, wrap);
      row.addEventListener('click', () => toggle(true));
      row.addEventListener('contextmenu', e => { e.preventDefault(); menu(e.clientX, e.clientY, [{ label: '🌐 Ouvrir dans le navigateur', run: () => tryDo(() => api.openUrl(w.url + '/')) }, { label: '🔗 Copier l\'adresse du site', run: () => { api.clipboard(w.url); toast('Adresse copiée.', 'ok'); } }, { label: '★ Utiliser comme site de connexion', run: async () => { App.settings = await api.saveSettings({ site_url: w.url }); toast('Ce site sera utilisé à la prochaine connexion.', 'ok'); } }]); });
      if (ouvert) setTimeout(() => toggle(true), 0);
      wrap.append(row); return wrap;
    };
    box.append(site({ title: App.state.webTitle || App.state.site, url: App.state.site }, 0, true));
    /* autres sites et sous-sites du CEA Collab auxquels vous avez accès (recherche SharePoint) */
    const wrap = el('div'); const { row, tw } = ligne(0, '🗺', 'Autres sites accessibles', '.tree-lib');
    const toggle = repliable(row, tw, async kids => {
      const L = await api.svc('sitesAccessibles'); kids.innerHTML = '';
      for (const w of L) kids.append(site(w, 1));
      if (!L.length) kids.append(el('div.hint', { style: { paddingLeft: '30px' } }, 'Aucun autre site trouvé par la recherche SharePoint.'));
      return 1;
    }, wrap);
    row.addEventListener('click', () => toggle(true));
    wrap.append(row); box.append(wrap);
  },
  markTree() { for (const r of $$('.tree-node', $('#ex-tree', this.node))) r.classList.toggle('on', r.dataset.url === this.folder); },

  /* ---------- contenu d'un dossier ---------- */
  async open(libId, folder, { keepSel = false, noHist = false } = {}) {
    if (!libId) { const t = $('#ex-tbl', this.node); t.innerHTML = ''; t.append(el('div.empty', App.state.libsError ? `Les bibliothèques de ce site ne sont pas lisibles avec votre compte (${App.state.libsError}).\nOuvrez un sous-site ou « Autres sites accessibles » dans l'arborescence à gauche.` : 'Choisissez une bibliothèque ou un sous-site dans l\'arborescence à gauche.')); return; }
    const lib = App.libInfo(libId); if (!lib) return;
    folder = folder || lib.rootUrl;
    const keep = keepSel && this.g ? new Set(this.g.state.sel) : null;
    if (!noHist && (this.libId !== libId || this.folder !== folder)) { this.hist = this.hist.slice(0, this.pos + 1); this.hist.push({ libId, folder }); this.pos = this.hist.length - 1; }
    this.libId = libId; this.folder = folder; App.lib = libId; App.folder = folder;
    api.saveSettings({ last_library: lib.title });
    this.markTree(); this.crumbs(); this.toolbar(); this.navState();
    const tbl = $('#ex-tbl', this.node); if (!keep) { tbl.innerHTML = ''; tbl.append(el('div.spin')); }
    const r = await api.svc('list', libId, folder).catch(e => { tbl.innerHTML = ''; tbl.append(el('div.empty.err', errMsg(e))); return null; });
    if (!r || this.folder !== r.folder) return;
    this.items = r.items; this.columns = r.columns; this.sel = keep ? new Set([...keep].filter(k => r.items.some(i => i.url === k))) : new Set();
    this.draw(); this.toolbar(); this.preview();
  },
  histo(d) { const p = this.pos + d; if (p < 0 || p >= this.hist.length) return; this.pos = p; const h = this.hist[p]; this.open(h.libId, h.folder, { noHist: true }); },
  parent() { const lib = this.lib(); if (!lib || this.folder === lib.rootUrl) return; this.open(this.libId, this.folder.replace(/\/[^/]+$/, '')); },
  navState() { if (!this.bNav) return; this.bNav.back.disabled = this.pos <= 0; this.bNav.fwd.disabled = this.pos >= this.hist.length - 1; this.bNav.up.disabled = !this.lib() || this.folder === this.lib().rootUrl; },
  crumbs() {
    const lib = this.lib(); const c = $('#ex-crumbs', this.node); c.innerHTML = '';
    const rel = this.folder.slice(lib.rootUrl.length).split('/').filter(Boolean);
    const lien = (txt, u) => { const a = el('a', { on: { click: () => this.open(lib.id, u) } }, txt); this.cible(a, lib.id, u); return a; };
    c.append(lien(lib.title, lib.rootUrl));
    let u = lib.rootUrl; for (const p of rel) { u += '/' + p; c.append(' › ', lien(p, u)); }
    c.append(el('span.badge', { style: { marginLeft: '10px', background: '#e3effa', color: '#1f4e79' }, title: 'Votre profil GestSP et vos droits SharePoint dans cette bibliothèque' }, lib.profile === lib.rights.label ? lib.profile : `${lib.profile} · droits ${lib.rights.label}`));
  },
  draw() {
    const s = App.settings; const st = (s.indicators.find(i => i.name.toLowerCase() === 'statut') || {}).column;
    const rows = this.filter ? this.items.filter(i => fold([i.name, ...Object.values(i.meta || {}).flat()].join(' ')).includes(this.filter)) : this.items;
    const cut = this.clip && this.clip.mode === 'cut' && this.clip.libId === this.libId ? new Set(this.clip.items.map(i => i.url)) : new Set();
    const cols = [
      { key: 'name', label: 'Nom', render: i => el('span.fname', fico(i.name, i.isFolder), el('span', i.name), i.unique ? el('span', { title: 'Autorisations propres' }, '🔒') : '', i.checkedOutBy ? el('span.lock', { title: 'Extrait par ' + i.checkedOutBy }, ' ✎ ' + i.checkedOutBy) : '') },
      { key: 'modified', label: 'Modifié', cls: 'nw', render: i => fmt.date(i.modified) },
      { key: 'modifiedBy', label: 'Par', cls: 'q' },
      { key: 'size', label: 'Taille', cls: 'num', render: i => (i.isFolder ? (i.itemCount ? i.itemCount + ' él.' : '') : fmt.size(i.size)) },
    ];
    if (this.columns.includes(s.tags_column)) cols.push({ key: 'tags', label: s.tags_label, get: i => fmt.list(i.meta[s.tags_column]).join(), render: i => tagChips(i.meta[s.tags_column]) });
    if (st && this.columns.includes(st)) cols.push({ key: 'statut', label: 'Statut', get: i => i.meta[st], render: i => i.meta[st] || '' });
    this.g = grid({ cols, rows, sel: this.sel, check: true, onSel: () => { this.toolbar(); this.preview(); this.infoSel(); }, onOpen: i => (i.isFolder ? this.open(this.libId, i.url) : this.ouvrir(i, 'local')), onMenu: (e, i) => this.menu(e, i),
      empty: this.filter ? 'Aucun élément ne correspond au filtre.' : 'Dossier vide — glissez des fichiers ou des dossiers ici pour les déposer.',
      drag: { start: (sel, e) => this.debutGlisser(sel, e), canDrop: r => r.isFolder, accept: (e, r) => this.accepte(e, this.libId, r.url), drop: (r, e) => this.deposerIci(e, this.libId, r.url) } });
    for (const t of $$('tbody tr', this.g.el)) t.classList.toggle('cut', cut.has(t.dataset.k));
    const t = $('#ex-tbl', this.node); t.innerHTML = ''; t.append(this.g.el);
    this.infoSel();
  },
  selection() { return this.g ? this.g.selected() : []; },
  infoSel() {
    const sel = this.selection(), b = $('#ex-sel', this.node); if (!b) return;
    const files = sel.filter(i => !i.isFolder);
    b.textContent = sel.length ? `${sel.length} sélectionné(s)${files.length ? ' · ' + fmt.size(files.reduce((n, i) => n + (i.size || 0), 0)) : ''}` : `${this.items.length} élément(s)`;
  },

  /* ---------- barre d'actions (selon le profil et les droits) ---------- */
  toolbar() {
    const b = this.bar; if (!b) return; b.innerHTML = '';
    const lib = this.lib(); if (!lib) return;
    const sel = this.selection(), one = sel.length === 1 ? sel[0] : null, files = sel.filter(i => !i.isFolder);
    const B = (label, fn, ok = true, title = '') => el('button.btn', { disabled: !ok, title, on: { click: fn } }, label);
    b.append(
      B('＋ Dossier', () => this.nouveauDossier(), lib.rights.add),
      B('⤒ Déposer', () => this.menuDepot(b), lib.rights.add, 'Déposer des fichiers ou des dossiers du PC (ou glissez-les dans la liste)'),
      B('⤓ Télécharger', () => this.telecharger(sel), sel.length > 0),
      B('🏷 Indicateurs', () => Dialogs.indicateurs(this.libId, sel, () => this.refresh()), sel.length > 0 && lib.caps.indicators, lib.caps.indicators ? '' : 'Profil Utilisateur ou Contrôle total'),
      B('✉ Diffuser', () => Dialogs.diffuser(this.libId, files), files.length > 0 && lib.caps.diffusion),
      B('✎ Renommer', () => (sel.length > 1 ? this.renommerSerie(sel) : this.renommer(one)), sel.length > 0 && lib.rights.edit, 'F2 ; plusieurs éléments : renommage en série'),
      B('➜ Déplacer', () => Dialogs.deplacer(this.libId, sel, false, (r, d) => this.apres(r, this.libId, false, d.lib, d.url)), sel.length > 0 && lib.caps.delete, 'ou glissez la sélection sur un dossier'),
      B('⧉ Copier', () => Dialogs.deplacer(this.libId, sel, true, () => this.refresh()), sel.length > 0, 'ou glissez la sélection avec Ctrl'),
      this.clip ? B(`📋 Coller (${this.clip.items.length})`, () => this.coller(this.libId, this.folder), lib.rights.add, `${this.clip.mode === 'cut' ? 'Déplacer' : 'Copier'} ici (Ctrl+V)`) : '',
      B('🗑 Supprimer', () => this.supprimer(sel), sel.length > 0 && lib.caps.delete, 'Suppr'),
      B('🕘 Versions', () => Dialogs.versions(this.libId, one, () => this.refresh()), !!one && !one.isFolder),
      B('🔐 Droits', () => Dialogs.droits(this.libId, one || null), lib.caps.rights_view, 'Droits de la sélection (ou de la bibliothèque)'),
      el('span.grow'),
      B('⤓ Tout télécharger', () => this.toutTelecharger(), lib.caps.download_all, 'Télécharge ce dossier et ses sous-dossiers, avec les indicateurs'),
    );
  },
  menuDepot(anchor) {
    const r = anchor.getBoundingClientRect();
    menu(r.left + 90, r.top + 30, [
      { label: '📄 Fichiers du PC…', run: () => Dialogs.depot(this.libId, this.folder, null, () => this.refresh()) },
      { label: '📁 Dossiers du PC (avec leur contenu)…', run: async () => { const p = await api.pickFolders('Dossiers à déposer'); if (p.length) Dialogs.depot(this.libId, this.folder, p, () => this.refresh()); } },
    ]);
  },

  /* ---------- menus du clic droit ---------- */
  menu(e, i) {
    const lib = this.lib(); const sel = this.selection(); const n = sel.length, plus = n > 1 ? ` (${n})` : '';
    const files = sel.filter(x => !x.isFolder);
    menu(e.clientX, e.clientY, [
      i.isFolder ? { label: '📂 Ouvrir', run: () => this.open(this.libId, i.url) } : { label: '📄 Ouvrir sur le PC', run: () => this.ouvrir(i, 'local') },
      !i.isFolder && /\.(docx?|xlsx?|pptx?)$/i.test(i.name) ? { label: '🌐 Ouvrir dans Office en ligne', run: () => this.ouvrir(i, 'web') } : { label: '🌐 Ouvrir dans le navigateur', run: () => this.ouvrir(i, 'web') },
      '-',
      { label: '✂ Couper' + plus + '   Ctrl+X', disabled: !lib.caps.delete, run: () => this.presse('cut') },
      { label: '⧉ Copier' + plus + '   Ctrl+C', run: () => this.presse('copy') },
      i.isFolder && this.clip ? { label: `📋 Coller dans « ${i.name} » (${this.clip.items.length})`, disabled: !lib.rights.add, run: () => this.coller(this.libId, i.url) } : null,
      { label: '➜ Déplacer vers…', disabled: !lib.caps.delete, run: () => Dialogs.deplacer(this.libId, sel, false, (r, d) => this.apres(r, this.libId, false, d.lib, d.url)) },
      { label: '⧉ Copier vers…', run: () => Dialogs.deplacer(this.libId, sel, true, () => this.refresh()) },
      { label: n > 1 ? '✎ Renommer en série…' : '✎ Renommer…   F2', disabled: !lib.rights.edit, run: () => (n > 1 ? this.renommerSerie(sel) : this.renommer(i)) },
      { label: '🗑 Supprimer' + plus + '   Suppr', disabled: !lib.caps.delete, run: () => this.supprimer(sel) },
      '-',
      { label: '🏷 Indicateurs…' + plus, disabled: !lib.caps.indicators, run: () => Dialogs.indicateurs(this.libId, sel, () => this.refresh()) },
      { label: '✉ Diffuser…', disabled: !files.length || !lib.caps.diffusion, run: () => Dialogs.diffuser(this.libId, files) },
      { label: '✔ Demander une relecture…', disabled: !lib.caps.validation || !files.length, run: () => Dialogs.relecture(this.libId, files, () => this.refresh()) },
      !i.isFolder ? { label: '🕘 Versions…', run: () => Dialogs.versions(this.libId, i, () => this.refresh()) } : null,
      !i.isFolder && !i.checkedOutBy ? { label: '🔒 Extraire (réserver)', disabled: !lib.caps.versions, run: () => this.extraire(i) } : null,
      !i.isFolder && i.checkedOutBy === App.state.user.title ? { label: '🔓 Archiver la version…', run: () => this.archiverVersion(i) } : null,
      '-',
      { label: '⤓ Télécharger…' + plus, run: () => this.telecharger(sel) },
      { label: '🔗 Copier le lien' + plus, run: () => this.lien(sel) },
      { label: '📋 Copier le chemin', run: () => { api.clipboard(sel.map(x => x.url).join('\n')); toast('Chemin copié.', 'ok'); } },
      { label: 'ℹ Propriétés', run: () => this.proprietes(i) },
      { label: '🔐 Droits…', disabled: !lib.caps.rights_view, run: () => Dialogs.droits(this.libId, i) },
      i.isFolder ? '-' : null,
      i.isFolder ? { label: '🔔 Surveiller ce dossier', disabled: !lib.caps.alerts, run: () => this.surveiller(i) } : null,
      i.isFolder ? { label: '★ Ajouter aux favoris', run: () => this.favori(i) } : null,
      i.isFolder ? { label: '♻ Effacer et réarchiver…', disabled: !lib.caps.rearchive, run: () => Archivage.reArchiver(this.libId, i.url) } : null,
    ].filter(Boolean));
  },
  /* clic droit dans le vide de la liste, ou sur un dossier de l'arborescence */
  menuDossier(e, libId, f) {
    const lib = App.libInfo(libId); const ici = f.url === this.folder && libId === this.libId;
    menu(e.clientX, e.clientY, [
      ici ? null : { label: '📂 Ouvrir', run: () => this.open(libId, f.url) },
      { label: '＋ Nouveau dossier…', disabled: !lib.rights.add, run: () => this.nouveauDossier(libId, f.url) },
      { label: '⤒ Déposer des fichiers…', disabled: !lib.rights.add, run: () => Dialogs.depot(libId, f.url, null, () => this.refresh()) },
      { label: '⤒ Déposer des dossiers du PC…', disabled: !lib.rights.add, run: async () => { const p = await api.pickFolders(); if (p.length) Dialogs.depot(libId, f.url, p, () => this.refresh()); } },
      this.clip ? { label: `📋 Coller ici (${this.clip.items.length})   Ctrl+V`, disabled: !lib.rights.add, run: () => this.coller(libId, f.url) } : null,
      '-',
      ici ? { label: '☑ Tout sélectionner   Ctrl+A', run: () => this.toutSelectionner() } : null,
      ici ? { label: '⟳ Actualiser   F5', run: () => this.refresh() } : null,
      { label: '🌐 Ouvrir dans le navigateur', run: () => tryDo(() => api.openUrl(App.state.site.replace(/^(https?:\/\/[^/]+).*$/, '$1') + encodeURI(f.url))) },
      { label: '🔗 Copier le lien du dossier', run: () => this.lien([f]) },
      { label: '⤓ Tout télécharger…', disabled: !lib.caps.download_all, run: () => this.toutTelecharger(libId, f.url) },
      '-',
      { label: '🔔 Surveiller ce dossier', disabled: !lib.caps.alerts, run: () => this.surveiller(f, libId) },
      { label: '★ Ajouter aux favoris', run: () => this.favori(f, libId) },
      { label: '🔐 Droits…', disabled: !lib.caps.rights_view, run: () => Dialogs.droits(libId, f.url === lib.rootUrl ? null : this.items.find(x => x.url === f.url) || null) },
    ].filter(Boolean));
  },

  /* ---------- glisser-déposer ---------- */
  debutGlisser(sel, e) {
    this.dragging = { libId: this.libId, items: sel };
    e.dataTransfer.effectAllowed = 'copyMove';
    e.dataTransfer.setData('application/x-gestsp', JSON.stringify({ n: sel.length }));
    e.dataTransfer.setData('text/plain', sel.map(i => i.name).join('\n'));
    const g = el('div', { style: { position: 'fixed', top: '-100px', padding: '4px 10px', background: '#1f6fb5', color: '#fff', borderRadius: '6px', font: '13px Segoe UI' } }, sel.length > 1 ? `${sel.length} éléments` : sel[0].name);
    document.body.append(g); e.dataTransfer.setDragImage(g, 10, 10); setTimeout(() => g.remove(), 0);
    document.addEventListener('dragend', () => { setTimeout(() => { this.dragging = null; }, 0); }, { once: true });
  },
  accepte(e, libId, url) {
    const t = e.dataTransfer.types;
    if (t.includes('Files') && !this.dragging) { e.dataTransfer.dropEffect = 'copy'; return App.libInfo(libId).rights.add; }
    if (!this.dragging) return false;
    const u = url.toLowerCase();
    if (this.dragging.items.some(i => (u + '/').startsWith(i.url.toLowerCase() + '/') || (u === i.url.toLowerCase().replace(/\/[^/]+$/, '') && !e.ctrlKey))) return false;
    e.dataTransfer.dropEffect = e.ctrlKey ? 'copy' : 'move';
    return true;
  },
  /* une zone de dépôt : ligne de dossier, nœud de l'arborescence, fil d'Ariane */
  cible(elt, libId, url) {
    elt.addEventListener('dragover', e => { if (this.accepte(e, libId, url)) { e.preventDefault(); e.stopPropagation(); elt.classList.add('dropin'); } });
    elt.addEventListener('dragleave', () => elt.classList.remove('dropin'));
    elt.addEventListener('drop', e => { e.preventDefault(); e.stopPropagation(); elt.classList.remove('dropin'); this.deposerIci(e, libId, url); });
  },
  async deposerIci(e, libId, url) {
    if (this.dragging) {
      const d = this.dragging; this.dragging = null;
      return this.transferer(d.libId, d.items, libId, url, e.ctrlKey);
    }
    const paths = await api.dropPaths([...e.dataTransfer.files].map(f => api.pathForFile(f)).filter(Boolean));
    if (!paths.length) { toast('Rien à déposer.', 'err'); return; }
    Dialogs.depot(libId, url, paths.map(p => p.path), () => this.refresh());
  },
  /* liste entière (vide compris) : dépôt depuis Windows dans le dossier ouvert */
  zone(z) {
    z.addEventListener('dragover', e => { if (e.dataTransfer.types.includes('Files') && !this.dragging && this.lib().rights.add) { e.preventDefault(); z.classList.add('drop'); } });
    z.addEventListener('dragleave', e => { if (!z.contains(e.relatedTarget)) z.classList.remove('drop'); });
    z.addEventListener('drop', e => { z.classList.remove('drop'); if (this.dragging) return; e.preventDefault(); this.deposerIci(e, this.libId, this.folder); });
    z.addEventListener('contextmenu', e => { if (e.target.closest('tbody tr[data-k]')) return; e.preventDefault(); const lib = this.lib(); this.menuDossier(e, lib.id, { name: this.folder.split('/').pop(), url: this.folder }); });
  },
  async transferer(srcLib, items, destLib, destFolder, copy) {
    const src = App.libInfo(srcLib), dst = App.libInfo(destLib);
    if (!dst.rights.add) { toast(`Vous ne pouvez pas ajouter de documents dans « ${dst.title} ».`, 'err'); return; }
    if (!copy && !src.caps.delete) { toast('Déplacer demande le droit de supprimer dans la bibliothèque d\'origine : utilisez Ctrl pour copier.', 'err'); return; }
    const res = await call('moveCopy', srcLib, items, destLib, destFolder, copy).catch(() => null);
    if (res) this.apres(res, srcLib, copy, destLib, destFolder);
  },
  /* après un déplacement / une copie : bilan, actualisation et « Annuler » pour un déplacement */
  apres(res, srcLib, copy, destLib, destFolder) {
    this.refresh(); this.drawTree();
    const faits = res.filter(r => r.ok && !r.same), ko = res.filter(r => !r.ok);
    if (ko.length) { resultats(copy ? 'Copie' : 'Déplacement', res); return; }
    if (!faits.length) { toast('Rien à déplacer : les éléments sont déjà dans ce dossier.'); return; }
    const dest = destFolder ? ` vers « ${destFolder.split('/').pop()} »` : '';
    if (copy) { toast(`${faits.length} élément(s) copié(s)${dest}.`, 'ok'); return; }
    const libDest = destLib || App.state.libs.find(l => faits[0].url.toLowerCase().startsWith(l.rootUrl.toLowerCase() + '/'))?.id || srcLib;
    toast(`${faits.length} élément(s) déplacé(s)${dest}.`, 'ok', { label: 'Annuler', run: () => this.annuler(faits, libDest, srcLib) });
  },
  async annuler(faits, libActuel, libOrigine) {
    const parDossier = new Map();
    for (const f of faits) { const p = f.from.replace(/\/[^/]+$/, ''); if (!parDossier.has(p)) parDossier.set(p, []); parDossier.get(p).push({ name: f.url.split('/').pop(), url: f.url, isFolder: f.isFolder }); }
    let ok = 0;
    for (const [dossier, items] of parDossier) { const r = await call('moveCopy', libActuel, items, libOrigine, dossier, false).catch(() => []); ok += r.filter(x => x.ok).length; }
    toast(`Déplacement annulé (${ok} élément(s) remis en place).`, 'ok'); this.refresh(); this.drawTree();
  },

  /* ---------- presse-papiers de GestSP (couper / copier / coller) ---------- */
  presse(mode) {
    const sel = this.selection(); if (!sel.length) return;
    if (mode === 'cut' && !this.lib().caps.delete) { toast('Couper demande le droit de supprimer : utilisez Copier.', 'err'); return; }
    this.clip = { mode, libId: this.libId, items: sel };
    toast(`${sel.length} élément(s) ${mode === 'cut' ? 'coupé(s)' : 'copié(s)'} : ouvrez le dossier de destination puis « Coller » (Ctrl+V).`);
    this.draw(); this.toolbar();
  },
  async coller(libId, folder) {
    const c = this.clip; if (!c) return;
    const copy = c.mode === 'copy';
    if (c.mode === 'cut') this.clip = null;
    await this.transferer(c.libId, c.items, libId, folder, copy);
    this.toolbar();
  },

  /* ---------- clavier ---------- */
  clavier(e) {
    if (App.view !== 'explorateur' || !this.g || $('.modal-bg')) return;
    const ae = document.activeElement;
    const champ = ae && /^(INPUT|TEXTAREA|SELECT)$/.test(ae.tagName) && ae.type !== 'checkbox';
    const ctrl = e.ctrlKey || e.metaKey, k = e.key;
    if (ctrl && k.toLowerCase() === 'f') { e.preventDefault(); this.filt.focus(); this.filt.select(); return; }
    if (champ) { if (k === 'Escape' && ae === this.filt) { this.filt.value = ''; this.filter = ''; this.draw(); ae.blur(); } return; }
    const sel = this.selection(), lib = this.lib();
    const go = fn => { e.preventDefault(); fn(); };
    if (ctrl && k.toLowerCase() === 'a') return go(() => this.toutSelectionner());
    if (ctrl && k.toLowerCase() === 'x') return go(() => this.presse('cut'));
    if (ctrl && k.toLowerCase() === 'c') return go(() => this.presse('copy'));
    if (ctrl && k.toLowerCase() === 'v') return go(() => this.coller(this.libId, this.folder));
    if (e.altKey && k === 'ArrowLeft') return go(() => this.histo(-1));
    if (e.altKey && k === 'ArrowRight') return go(() => this.histo(1));
    if ((e.altKey && k === 'ArrowUp') || k === 'Backspace') return go(() => this.parent());
    if (k === 'Delete' && sel.length && lib.caps.delete) return go(() => this.supprimer(sel));
    if (k === 'F2' && sel.length && lib.rights.edit) return go(() => (sel.length > 1 ? this.renommerSerie(sel) : this.renommer(sel[0])));
    if (k === 'Enter' && sel.length === 1) return go(() => (sel[0].isFolder ? this.open(this.libId, sel[0].url) : this.ouvrir(sel[0], 'local')));
    if (k === 'Escape') return go(() => { this.g.state.sel.clear(); this.g.redraw(); this.toolbar(); this.preview(); this.infoSel(); });
    if (k === 'ArrowDown' || k === 'ArrowUp') return go(() => this.deplacerSel(k === 'ArrowDown' ? 1 : -1, e.shiftKey));
  },
  toutSelectionner() { const ks = $$('tbody tr[data-k]', this.g.el).map(t => t.dataset.k); this.g.state.sel.clear(); ks.forEach(k => this.g.state.sel.add(k)); this.g.redraw(); this.toolbar(); this.preview(); this.infoSel(); },
  deplacerSel(d, ajout) {
    const ks = $$('tbody tr[data-k]', this.g.el).map(t => t.dataset.k); if (!ks.length) return;
    const cur = this.g.state.last && ks.includes(this.g.state.last) ? ks.indexOf(this.g.state.last) : -1;
    const k = ks[Math.max(0, Math.min(ks.length - 1, cur + d))];
    if (!ajout) this.g.state.sel.clear();
    this.g.state.sel.add(k); this.g.state.last = k;
    this.g.redraw(); const tr = $(`tbody tr[data-k="${CSS.escape(k)}"]`, this.g.el); if (tr) tr.scrollIntoView({ block: 'nearest' });
    this.toolbar(); this.preview(); this.infoSel();
  },

  /* ---------- aperçu et propriétés ---------- */
  kv(i) {
    const s = App.settings;
    const kv = el('div.kv', el('b', 'Modifié'), el('span', fmt.date(i.modified), ' par ', i.modifiedBy || '—'), el('b', 'Créé'), el('span', fmt.date(i.created), i.author ? ' par ' + i.author : ''));
    if (!i.isFolder) kv.append(el('b', 'Taille'), el('span', fmt.size(i.size)), el('b', 'Version'), el('span', i.version || '—'));
    else if (i.itemCount) kv.append(el('b', 'Contenu'), el('span', i.itemCount + ' élément(s)'));
    if (i.checkedOutBy) kv.append(el('b', 'Extrait par'), el('span.lock', i.checkedOutBy));
    for (const ind of s.indicators) { const v = (i.meta || {})[ind.column]; if (v !== undefined && v !== null && v !== '' && !(Array.isArray(v) && !v.length)) kv.append(el('b', ind.name), el('span', ind.kind === 'DateTime' ? fmt.day(v) : fmt.list(v).join(', '))); }
    if (fmt.list((i.meta || {})[s.tags_column]).length) kv.append(el('b', s.tags_label), tagChips(i.meta[s.tags_column]));
    if ((i.meta || {})[s.workflow_reviewer_column]) kv.append(el('b', 'Relecteur'), el('span', i.meta[s.workflow_reviewer_column]));
    if ((i.meta || {})[s.retention_column]) kv.append(el('b', 'Conserver jusqu\'au'), el('span', fmt.day(i.meta[s.retention_column])));
    kv.append(el('b', 'Chemin'), el('span', { style: { wordBreak: 'break-all' } }, i.url), el('b', 'Droits'), el('span', i.unique ? '🔒 autorisations propres' : 'hérités'));
    return kv;
  },
  proprietes(i) { modal({ title: `Propriétés — ${i.name}`, body: el('div', this.kv(i)), buttons: [{ label: 'Indicateurs…', onClick: () => { Dialogs.indicateurs(this.libId, [i], () => this.refresh()); } }, { label: 'Fermer', kind: 'pri' }] }); },
  async preview() {
    const pv = $('#ex-pv', this.node); if (!pv) return;
    const sel = this.selection(); pv.innerHTML = '';
    if (sel.length !== 1) {
      pv.append(el('div.empty', sel.length ? `${sel.length} éléments sélectionnés` : 'Sélectionnez un document.'));
      if (sel.length > 1) pv.append(el('p.hint', 'Glissez la sélection sur un dossier pour la déplacer (Ctrl : copier), ou utilisez le clic droit.'));
      return;
    }
    const i = sel[0];
    pv.append(el('div.fname', fico(i.name, i.isFolder), el('b', { style: { wordBreak: 'break-word' } }, i.name)), this.kv(i),
      el('div.toolbar', !i.isFolder ? el('button.btn.sm', { on: { click: () => this.ouvrir(i, 'local') } }, 'Ouvrir') : el('button.btn.sm', { on: { click: () => this.open(this.libId, i.url) } }, 'Ouvrir'), !i.isFolder ? el('button.btn.sm', { on: { click: () => this.ouvrir(i, 'web') } }, 'Navigateur') : '', el('button.btn.sm', { on: { click: () => this.lien([i]) } }, 'Copier le lien')));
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
  async lien(items) { const base = App.state.site.replace(/^(https?:\/\/[^/]+).*$/, '$1'); await api.clipboard(items.map(i => base + encodeURI(i.url)).join('\n')); toast(items.length > 1 ? `${items.length} liens copiés.` : 'Lien copié.', 'ok'); },
  async nouveauDossier(libId = this.libId, parent = this.folder) { const n = await demander('Nouveau dossier', `Nom du dossier à créer dans ${parent}`); if (!n) return; await call('createFolder', libId, parent, n); if (libId === this.libId && parent === this.folder) this.refresh(); this.drawTree(); },
  async renommer(i) { const n = await demander('Renommer', 'Nouveau nom', i.name); if (!n || n === i.name) return; await call('rename', this.libId, i, n); this.refresh(); if (i.isFolder) this.drawTree(); },
  /* renommage en série : modèle avec {nom}, {n}, {date} ; rechercher / remplacer ; l'extension est conservée */
  async renommerSerie(items) {
    const modele = el('input', { type: 'text', value: '{nom}', style: { width: '100%' } });
    const debut = el('input', { type: 'number', value: 1, style: { width: '80px' } });
    const cherche = el('input', { type: 'text', placeholder: 'texte à remplacer (facultatif)' }), remplace = el('input', { type: 'text', placeholder: 'remplacer par' });
    const prev = el('div.pick', { style: { padding: '6px', maxHeight: '220px' } });
    const largeur = String(+debut.value + items.length).length;
    const nouveaux = () => items.map((it, k) => {
      const dot = it.isFolder ? -1 : it.name.lastIndexOf('.');
      const nom = dot > 0 ? it.name.slice(0, dot) : it.name, ext = dot > 0 ? it.name.slice(dot) : '';
      let n = modele.value.replace(/\{nom\}/g, nom).replace(/\{n\}/g, String(+debut.value + k).padStart(largeur, '0')).replace(/\{date\}/g, String(it.modified || '').slice(0, 10));
      if (cherche.value) n = n.split(cherche.value).join(remplace.value);
      return n.trim() + ext;
    });
    const maj = () => { prev.innerHTML = ''; nouveaux().forEach((n, k) => prev.append(el('div', el('span.q', items[k].name), ' → ', el('b', n)))); };
    for (const x of [modele, debut, cherche, remplace]) x.addEventListener('input', maj);
    maj();
    const r = await modal({ title: `Renommer ${items.length} éléments`, wide: true, body: el('div', el('div.form', el('label', 'Nouveau nom'), el('div', modele, el('div.hint', '{nom} nom actuel · {n} numéro · {date} date de modification · l\'extension est conservée')), el('label', 'Numéroter à partir de'), debut, el('label', 'Rechercher'), cherche, el('label', 'Remplacer par'), remplace), el('h3', { style: { fontSize: '14px' } }, 'Aperçu'), prev),
      buttons: [{ label: 'Annuler', value: null }, { label: 'Renommer', kind: 'pri', onClick: () => { const ns = nouveaux(); if (new Set(ns.map(x => x.toLowerCase())).size !== ns.length) { toast('Deux éléments auraient le même nom.', 'err'); return false; } return ns; } }] });
    if (!r) return;
    const res = [];
    for (const [k, it] of items.entries()) { if (r[k] === it.name) continue; try { await api.svc('rename', this.libId, it, r[k]); res.push({ name: it.name, ok: true }); } catch (e) { res.push({ name: it.name, ok: false, error: errMsg(e) }); } }
    resultats('Renommage', res); this.refresh(); if (items.some(i => i.isFolder)) this.drawTree();
  },
  async supprimer(sel) {
    const nd = sel.filter(i => i.isFolder).length;
    if (!(await confirmer(`Mettre à la corbeille du site ${sel.length} élément(s)${nd ? ` dont ${nd} dossier(s) et tout leur contenu` : ''} ?\nIls restent récupérables depuis la corbeille SharePoint.`, 'Supprimer', 'ko'))) return;
    resultats('Suppression', await call('recycle', this.libId, sel)); this.refresh(); if (nd) this.drawTree();
  },
  async extraire(i) { await call('checkout', this.libId, i.url); toast('Document extrait : vous seul pouvez le modifier jusqu\'à son archivage.', 'ok'); this.refresh(); },
  async archiverVersion(i) { const c = await demander('Archiver la version', 'Commentaire de version', ''); if (c === null) return; await call('checkin', this.libId, i.url, c, true); toast('Version archivée.', 'ok'); this.refresh(); },
  async telecharger(sel) { const d = await api.pickFolder('Télécharger dans…'); if (!d) return; const r = await call('download', this.libId, sel, d); resultats('Téléchargement', r); if (r.some(x => x.ok)) api.openPath(d); },
  async toutTelecharger(libId = this.libId, folder = this.folder) { const d = await api.pickFolder(`Tout télécharger « ${folder} » dans…`); if (!d) return; const r = await call('downloadAll', libId, folder, d); resultats('Tout télécharger', r.files); api.openPath(r.dest); },
  async surveiller(f, libId = this.libId) {
    const w = App.settings.watches || []; if (w.some(x => x.url === f.url)) { toast('Ce dossier est déjà surveillé.'); return; }
    w.push({ lib_id: libId, lib_title: App.libInfo(libId).title, url: f.url, name: f.name, last: new Date().toISOString() });
    App.settings = await api.saveSettings({ watches: w }); api.restartWatches(); toast(`Alerte activée : vous serez prévenu des modifications dans « ${f.name} ».`, 'ok');
  },
  async favori(f, libId = this.libId) { const fv = App.settings.favorites || []; if (!fv.some(x => x.url === f.url)) fv.push({ lib_id: libId, lib_title: App.libInfo(libId).title, url: f.url, name: f.name }); App.settings = await api.saveSettings({ favorites: fv }); toast('Ajouté aux favoris (Recherche › Favoris).', 'ok'); },
};
App.register('explorateur', Explorateur);
