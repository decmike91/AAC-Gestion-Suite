'use strict';
/* GestSP — Journal des opérations (ce poste, ou journal partagé sur le site) */
const Journal = {
  mount(node) {
    this.node = node; this.rows = [];
    this.src = el('select', { on: { change: () => this.load() } }, el('option', { value: 'local' }, 'Ce poste'), el('option', { value: 'site', disabled: !App.state.shared.enabled }, 'Journal partagé du site' + (App.state.shared.enabled ? '' : ' (non activé)')));
    this.q = el('input', { type: 'search', placeholder: 'filtrer…', on: { input: () => this.draw() } });
    node.append(el('div.head', el('h1', 'Journal'), this.src, this.q, el('span.grow'), el('button.btn', { on: { click: () => this.load() } }, '⟳'), el('button.btn', { on: { click: () => this.exporter() } }, '⤓ Exporter'),
      el('button.btn', { on: { click: async () => modal({ title: 'Journal technique', xwide: true, body: el('pre.pv-text', { style: { maxHeight: '60vh' } }, await api.appLog()) }) } }, 'Journal technique')));
    node.append(el('div.body#jn-body'));
    if (!Journal.ecoute) Journal.ecoute = api.on('journal', e => { if (Journal.src.value === 'local') { Journal.rows.unshift(e); if (App.view === 'journal') Journal.draw(); } }) || true;
    this.load();
  },
  show() { this.load(); },
  refresh() { this.load(); },
  async load() { this.rows = await call('journal', { shared: this.src.value === 'site', limit: 1000 }).catch(() => []); this.draw(); },
  visibles() { const t = fold(this.q.value); return t ? this.rows.filter(r => fold(Object.values(r).join(' ')).includes(t)) : this.rows; },
  draw() {
    const b = $('#jn-body', this.node); b.innerHTML = '';
    const g = grid({ cols: [{ key: 'date', label: 'Date', cls: 'nw', render: r => fmt.date(r.date) }, { key: 'utilisateur', label: 'Utilisateur', cls: 'q' }, { key: 'action', label: 'Opération', render: r => el('b', r.action) },
      { key: 'document', label: 'Document', render: r => el('span', { style: { wordBreak: 'break-all' } }, r.document) }, { key: 'details', label: 'Détails', cls: 'q' }, { key: 'etat', label: 'État', render: r => el('span' + (r.etat === 'OK' ? '.okc' : '.err'), r.etat) }],
    rows: this.visibles(), key: r => r.date + r.document + r.action, sortKey: 'date', empty: 'Journal vide.', onMenu: (e, r) => {
      const lib = (App.state.libs || []).find(l => String(r.document || '').toLowerCase().startsWith(l.rootUrl.toLowerCase() + '/'));
      menu(e.clientX, e.clientY, [
        { label: '📋 Copier la ligne', run: () => { api.clipboard([fmt.date(r.date), r.utilisateur, r.action, r.document, r.details, r.etat].join('\t')); toast('Ligne copiée.', 'ok'); } },
        { label: '🗂 Afficher dans l\'explorateur', disabled: !lib, run: () => { App.lib = lib.id; App.folder = r.document.replace(/\/[^/]+$/, ''); App.go('explorateur'); } },
      ]);
    } });
    g.state.dir = -1; g.redraw(); b.append(g.el);
  },
  async exporter() {
    const f = await api.pickSave('Journal GestSP.xlsx'); if (!f) return;
    await tryDo(() => api.exportRows(f, 'Journal', ['Date', 'Utilisateur', 'Opération', 'Document', 'Détails', 'État'], this.visibles().map(r => [fmt.date(r.date), r.utilisateur, r.action, r.document, r.details, r.etat])));
    toast('Journal exporté.', 'ok'); api.showItem(f);
  },
};
App.register('journal', Journal);
