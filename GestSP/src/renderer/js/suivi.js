'use strict';
/* GestSP — Table de suivi des documents (tous les fichiers d'une bibliothèque, indicateurs, extraction, conservation), export Excel */
const Suivi = {
  mount(node) {
    this.node = node; this.rows = []; this.cols = []; this.text = '';
    this.lib = el('select', { on: { change: () => this.load(false) } }, App.state.libs.filter(l => l.rights.read).map(l => el('option', { value: l.id }, l.title)));
    this.lib.value = App.lib || '';
    this.only = el('select', { on: { change: () => this.draw() } }, el('option', { value: '' }, 'Tous les documents'), el('option', { value: 'co' }, 'Extraits'), el('option', { value: 'echus' }, 'Conservation échue'), el('option', { value: 'review' }, 'En relecture'), el('option', { value: 'notag' }, 'Sans indicateur'), el('option', { value: 'unique' }, 'Autorisations propres'));
    node.append(el('div.head', el('h1', 'Table de suivi'), this.lib, el('input', { type: 'search', placeholder: 'filtrer…', on: { input: e => { this.text = fold(e.target.value); this.draw(); } } }), this.only,
      el('span.grow'), el('span#sv-n.hint'),
      el('button.btn', { on: { click: () => this.load(true) } }, '⟳ Actualiser'),
      el('button.btn', { on: { click: () => this.retention() } }, '📅 Poser les dates de conservation'),
      el('button.btn.pri', { on: { click: () => this.exporter() } }, '⤓ Exporter (Excel)')));
    node.append(el('div.body#sv-body'));
    this.load(false);
  },
  refresh() { this.load(true); },
  async load(refresh) {
    const b = $('#sv-body', this.node); b.innerHTML = ''; b.append(el('div.spin'));
    const d = await call('tracking', this.lib.value, { refresh }).catch(() => null);
    if (!d) { b.innerHTML = ''; return; }
    this.rows = d.rows; this.cols = d.cols; this.at = d.at; this.draw();
  },
  visibles() {
    const s = App.settings; const today = new Date().toISOString().slice(0, 10); const st = (s.indicators.find(i => i.name.toLowerCase() === 'statut') || {}).column;
    return this.rows.filter(r => {
      if (this.text && !fold([r.name, r.folder, r.modifiedBy, r.checkedOutBy, ...this.cols.map(c => fmt.list(r[c]).join(' '))].join(' ')).includes(this.text)) return false;
      switch (this.only.value) {
        case 'co': return !!r.checkedOutBy;
        case 'echus': return r._keep && String(r._keep).slice(0, 10) < today;
        case 'review': return st && r[st] === s.workflow_status_review;
        case 'notag': return !fmt.list(r[s.tags_column]).length;
        case 'unique': return r.unique;
        default: return true;
      }
    });
  },
  colonnes() {
    const s = App.settings; const libRoot = (App.libInfo(this.lib.value) || {}).rootUrl || '';
    const cols = [
      { key: 'name', label: 'Nom', render: r => el('span.fname', fico(r.name), r.name, r.unique ? ' 🔒' : '') },
      { key: 'folder', label: 'Dossier', render: r => el('span.q', r.folder.slice(libRoot.length) || '/') },
      { key: 'modified', label: 'Modifié', cls: 'nw', render: r => fmt.date(r.modified) }, { key: 'modifiedBy', label: 'Par', cls: 'q' },
      { key: 'size', label: 'Taille', cls: 'num', render: r => fmt.size(r.size) }, { key: 'version', label: 'Version', cls: 'num' },
      { key: 'checkedOutBy', label: 'Extrait par', render: r => (r.checkedOutBy ? el('span.lock', r.checkedOutBy) : '') },
    ];
    for (const ind of s.indicators) if (this.cols.includes(ind.column)) cols.push({ key: ind.column, label: ind.name, get: r => fmt.list(r[ind.column]).join(', '), render: r => (ind.kind === 'DateTime' ? fmt.day(r[ind.column]) : fmt.list(r[ind.column]).join(', ')) });
    if (this.cols.includes(s.tags_column)) cols.push({ key: s.tags_column, label: s.tags_label, get: r => fmt.list(r[s.tags_column]).join(), render: r => tagChips(r[s.tags_column]) });
    if (this.cols.includes(s.workflow_reviewer_column)) cols.push({ key: s.workflow_reviewer_column, label: 'Relecteur', cls: 'q' });
    cols.push({ key: '_keep', label: "Conserver jusqu'au", cls: 'nw', render: r => { const echu = r._keep && String(r._keep).slice(0, 10) < new Date().toISOString().slice(0, 10); return el('span' + (echu ? '.err' : ''), fmt.day(r._keep)); } });
    return cols;
  },
  draw() {
    const b = $('#sv-body', this.node); b.innerHTML = '';
    const rows = this.visibles();
    $('#sv-n', this.node).textContent = `${rows.length} / ${this.rows.length} document(s)${this.at ? ' · lu à ' + new Date(this.at).toLocaleTimeString('fr-FR') : ''}`;
    const libId = this.lib.value;
    const g = grid({ cols: this.colonnes(), rows, sortKey: 'modified', onOpen: r => tryDo(() => api.openSp(libId, r, 'local')), onMenu: (e, r) => menu(e.clientX, e.clientY, [
      { label: '📄 Ouvrir', run: () => tryDo(() => api.openSp(libId, r, 'local')) },
      { label: '🗂 Afficher dans l\'explorateur', run: () => { App.lib = libId; App.folder = r.folder; App.go('explorateur'); } },
      { label: '🏷 Indicateurs…', disabled: !App.can('indicators', libId), run: () => Dialogs.indicateurs(libId, g.selected().map(x => ({ name: x.name, url: x.url, id: x.id, meta: x })), () => this.load(true)) },
      { label: '🕘 Versions…', run: () => Dialogs.versions(libId, r, () => this.load(true)) },
    ]), empty: 'Aucun document.' });
    g.state.dir = -1; g.redraw(); b.append(g.el);
  },
  async exporter() {
    const rows = this.visibles(); if (!rows.length) { toast('Aucun document à exporter.'); return; }
    const lib = App.libInfo(this.lib.value); const f = await api.pickSave(`Suivi ${lib.title} ${new Date().toISOString().slice(0, 10)}.xlsx`); if (!f) return;
    const cols = this.colonnes(); const site = App.state.site.replace(/^(https?:\/\/[^/]+).*$/, '$1');
    const val = (c, r) => { if (c.key === 'modified') return fmt.date(r.modified); if (c.key === '_keep') return fmt.day(r._keep); if (c.key === 'size') return r.size; const v = c.get ? c.get(r) : r[c.key]; return Array.isArray(v) ? v.join('; ') : v ?? ''; };
    await tryDo(() => api.exportRows(f, 'Suivi', cols.map(c => c.label).concat(['Lien']), rows.map(r => cols.map(c => val(c, r)).concat([site + encodeURI(r.url)]))));
    toast('Table de suivi exportée.', 'ok'); api.showItem(f);
  },
  async retention() {
    const libId = this.lib.value; if (!App.can('retention', libId)) { toast('Conservation : profil Contrôle total.', 'err'); return; }
    if (!(await confirmer("Calculer et poser la date « Conserver jusqu'au » sur les documents qui n'en ont pas, d'après les règles de conservation (Paramètres › Conservation) ?"))) return;
    const n = await call('retentionApply', libId).catch(() => null); if (n !== null) { toast(`${n} date(s) posée(s).`, 'ok'); this.load(true); }
  },
};
App.register('suivi', Suivi);
