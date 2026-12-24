'use strict';
/* GestSP — Recherche par mots clés et par indicateurs (selon les droits d'accès), plein texte SharePoint, favoris, recherches enregistrées */
const Recherche = {
  mount(node) {
    this.node = node; this.rows = [];
    const s = App.settings;
    this.q = el('input', { type: 'search', placeholder: 'mots clés…  "expression"  #indicateur  -exclure  .pdf', style: { width: '420px' }, on: { keydown: e => { if (e.key === 'Enter') this.chercher(); } } });
    this.mode = el('select', el('option', { value: 'index' }, 'Noms, dossiers et indicateurs'), el('option', { value: 'texte' }, 'Contenu des documents (recherche SharePoint)'));
    this.libsBox = el('div.chips', App.state.libs.filter(l => l.rights.read).map(l => el('label.chk', { style: { marginRight: '10px' } }, el('input', { type: 'checkbox', value: l.id, checked: true }), l.title)));
    this.filters = el('div.toolbar');
    for (const ind of s.indicators.filter(i => ['Choice', 'MultiChoice'].includes(i.kind))) {
      const sel = el('select', { 'data-col': ind.column, title: ind.name }, el('option', { value: '' }, ind.name + ' : tous'), ind.choices.map(c => el('option', { value: c }, c)), el('option', { value: '__vide__' }, '(non renseigné)'));
      this.filters.append(sel);
    }
    const tagSel = el('select', { 'data-col': s.tags_column }, el('option', { value: '' }, s.tags_label + ' : tous'), s.tags.map(t => el('option', { value: t.name }, t.name)), el('option', { value: '__vide__' }, '(aucun)'));
    this.filters.append(tagSel);
    this.refreshIx = el('input', { type: 'checkbox' });
    this.saved = el('select', { on: { change: () => this.charger() } });
    this.favs = el('div.chips');
    node.append(el('div.head', el('h1', 'Recherche'), this.q, el('button.btn.pri', { on: { click: () => this.chercher() } }, 'Rechercher'), this.mode,
      el('label.chk', { title: 'Relire les bibliothèques (sinon : résultats en mémoire, plus rapides)' }, this.refreshIx, 'actualiser'),
      el('span.grow'), this.saved, el('button.btn.sm', { on: { click: () => this.enregistrer() } }, '★ Enregistrer cette recherche')));
    node.append(el('div.body',
      el('div.card', el('div.toolbar', el('b', 'Bibliothèques : '), this.libsBox), el('div', { style: { marginTop: '8px' } }, this.filters), el('div.toolbar', { style: { marginTop: '8px' } }, el('b', 'Favoris : '), this.favs)),
      el('div.toolbar', { style: { margin: '6px 0' } }, el('span#rc-n.hint'), el('span.grow'), el('button.btn.sm', { on: { click: () => this.exporter() } }, '⤓ Exporter les résultats')),
      el('div#rc-res', el('div.empty', 'Saisissez des mots clés ou choisissez des indicateurs, puis « Rechercher ».\nLes résultats ne contiennent que les documents auxquels vous avez accès.'))));
    this.drawSaved(); this.drawFavs();
  },
  show() { this.drawFavs(); },
  refresh() { this.refreshIx.checked = true; this.chercher(); },
  criteres() {
    const f = {}; for (const s of $$('select[data-col]', this.filters)) if (s.value) f[s.dataset.col] = s.value;
    return { query: this.q.value.trim(), mode: this.mode.value, libs: $$('input:checked', this.libsBox).map(x => x.value), filters: f };
  },
  async chercher() {
    const c = this.criteres(); const res = $('#rc-res', this.node);
    if (!c.libs.length) { toast('Cochez au moins une bibliothèque.', 'err'); return; }
    const autorisees = c.libs.filter(id => App.can('search', id));
    if (!autorisees.length) { res.innerHTML = ''; res.append(el('div.empty.err', 'La recherche par mots clés et indicateurs est réservée aux profils autorisés (Utilisateur, Contrôle total).')); return; }
    res.innerHTML = ''; res.append(el('div.spin'));
    let rows;
    if (c.mode === 'texte') {
      if (!c.query) { res.innerHTML = ''; toast('Saisissez au moins un mot pour la recherche dans le contenu.', 'err'); return; }
      rows = await api.svc('searchServer', c.query.replace(/[#"]/g, '')).catch(e => { toast(errMsg(e), 'err'); return []; });
      rows = rows.filter(r => !r.lib || autorisees.includes(r.lib));
    } else rows = await call('searchLocal', autorisees, c.query, c.filters, { refresh: this.refreshIx.checked }).catch(() => []);
    this.refreshIx.checked = false; this.rows = rows; this.draw(c.mode);
  },
  draw(mode) {
    const s = App.settings; const res = $('#rc-res', this.node); res.innerHTML = '';
    $('#rc-n', this.node).textContent = `${this.rows.length} document(s)`;
    const libT = id => (App.libInfo(id) || {}).title || '';
    const cols = [
      { key: 'name', label: 'Nom', render: r => el('span.fname', fico(r.name), el('span', r.name)) },
      { key: 'folder', label: 'Dossier', get: r => r.folder || r.url.replace(/\/[^/]*$/, ''), render: r => el('span.q', r.folder || r.url.replace(/\/[^/]*$/, '')) },
      { key: 'modified', label: 'Modifié', cls: 'nw', render: r => fmt.date(r.modified) },
      { key: 'author', label: 'Auteur', cls: 'q', get: r => r.modifiedBy || r.author, render: r => r.modifiedBy || r.author },
    ];
    if (mode === 'texte') cols.push({ key: 'summary', label: 'Extrait', render: r => el('span.q', r.summary) });
    else cols.push({ key: 'tags', label: s.tags_label, get: r => fmt.list(r[s.tags_column]).join(), render: r => tagChips(r[s.tags_column]) },
      ...s.indicators.filter(i => i.kind === 'Choice').slice(0, 2).map(i => ({ key: i.column, label: i.name })));
    cols.push({ key: 'lib', label: 'Bibliothèque', get: r => libT(r.lib), render: r => el('span.q', libT(r.lib)) });
    const g = grid({ cols, rows: this.rows, onOpen: r => this.ouvrir(r), onMenu: (e, r) => menu(e.clientX, e.clientY, [
      { label: '📄 Ouvrir sur le PC', run: () => this.ouvrir(r) },
      { label: '🌐 Ouvrir dans le navigateur', run: () => tryDo(() => api.openSp(r.lib, { name: r.name, url: r.url }, 'web')) },
      { label: '🗂 Afficher dans l\'explorateur', run: () => { App.lib = r.lib; App.folder = r.url.replace(/\/[^/]*$/, ''); App.go('explorateur'); } },
      { label: '🏷 Indicateurs…', disabled: !App.can('indicators', r.lib) || r.id == null, run: () => { const sel = g.selected().filter(x => x.lib === r.lib).map(x => ({ name: x.name, url: x.url, id: x.id, meta: x })); Dialogs.indicateurs(r.lib, sel, () => this.chercher()); } },
      { label: '✉ Diffuser…', disabled: !App.can('diffusion', r.lib), run: () => Dialogs.diffuser(r.lib, g.selected().filter(x => x.lib === r.lib).map(x => ({ name: x.name, url: x.url, id: x.id }))) },
    ]), empty: 'Aucun document trouvé.' });
    res.append(g.el);
  },
  ouvrir(r) { if (r.lib) tryDo(() => api.openSp(r.lib, { name: r.name, url: r.url }, 'local')); },
  async exporter() {
    if (!this.rows.length) { toast('Aucun résultat à exporter.'); return; }
    const s = App.settings; const f = await api.pickSave('Recherche GestSP.xlsx'); if (!f) return;
    const cols = s.indicators.map(i => i.column);
    await tryDo(() => api.exportRows(f, 'Recherche', ['Nom', 'Dossier', 'Modifié', 'Par', s.tags_label, ...s.indicators.map(i => i.name), 'Lien'],
      this.rows.map(r => [r.name, r.folder || '', fmt.date(r.modified), r.modifiedBy || r.author || '', fmt.list(r[s.tags_column]).join('; '), ...cols.map(c => fmt.list(r[c]).join('; ')), App.state.site.replace(/^(https?:\/\/[^/]+).*$/, '$1') + encodeURI(r.url)])));
    toast('Export enregistré.', 'ok'); api.showItem(f);
  },
  /* ---------- recherches enregistrées ---------- */
  drawSaved() {
    const L = App.settings.saved_searches || []; this.saved.innerHTML = '';
    this.saved.append(el('option', { value: '' }, L.length ? `Recherches enregistrées (${L.length})` : 'Aucune recherche enregistrée'), L.map((x, i) => el('option', { value: i }, x.name)));
  },
  async enregistrer() {
    const n = await demander('Enregistrer la recherche', 'Nom de la recherche'); if (!n) return;
    const L = (App.settings.saved_searches || []).filter(x => x.name !== n); L.push(Object.assign({ name: n }, this.criteres()));
    App.settings = await api.saveSettings({ saved_searches: L }); this.drawSaved(); toast('Recherche enregistrée.', 'ok');
  },
  charger() {
    const x = (App.settings.saved_searches || [])[+this.saved.value]; if (!x) return;
    this.q.value = x.query || ''; this.mode.value = x.mode || 'index';
    for (const c of $$('input', this.libsBox)) c.checked = !x.libs || x.libs.includes(c.value);
    for (const s of $$('select[data-col]', this.filters)) s.value = (x.filters || {})[s.dataset.col] || '';
    this.chercher();
  },
  drawFavs() {
    const F = App.settings.favorites || []; this.favs.innerHTML = '';
    if (!F.length) this.favs.append(el('span.hint', 'clic droit sur un dossier de l\'explorateur › « Ajouter aux favoris »'));
    for (const f of F) this.favs.append(el('span.chip', { style: { cursor: 'pointer' }, title: f.url, on: { click: () => { App.lib = f.lib_id; App.folder = f.url; App.go('explorateur'); } } }, '★ ' + f.name,
      el('a', { style: { marginLeft: '6px' }, title: 'Retirer', on: { click: async e => { e.stopPropagation(); App.settings = await api.saveSettings({ favorites: F.filter(x => x.url !== f.url) }); this.drawFavs(); } } }, '✕')));
  },
};
App.register('recherche', Recherche);
