'use strict';
/* GestSP — Tableau de bord d'une bibliothèque */
const Tableau = {
  mount(node) {
    this.node = node;
    this.lib = el('select', { on: { change: () => this.load() } }, App.state.libs.filter(l => l.caps.dashboard).map(l => el('option', { value: l.id }, l.title)));
    if (App.libInfo() && App.libInfo().caps.dashboard) this.lib.value = App.lib;
    node.append(el('div.head', el('h1', 'Tableau de bord'), this.lib, el('span.grow'), el('button.btn', { on: { click: () => this.load() } }, '⟳ Actualiser')));
    node.append(el('div.body#tb-body'));
    if (!this.lib.options.length) { $('#tb-body', node).append(el('div.warn', 'Tableau de bord : profil Utilisateur ou Contrôle total.')); return; }
    this.load();
  },
  refresh() { this.load(); },
  async load() {
    const b = $('#tb-body', this.node); b.innerHTML = ''; b.append(el('div.spin'));
    const d = await call('dashboard', this.lib.value).catch(() => null); b.innerHTML = ''; if (!d) return;
    const kpi = (v, l, alert, go) => el('div.kpi' + (alert && v ? '.alert' : ''), { style: go ? { cursor: 'pointer' } : {}, on: go ? { click: go } : {} }, el('div.v', v ?? '—'), el('div.l', l));
    const suivi = only => () => { App.lib = this.lib.value; App.go('suivi'); setTimeout(() => { Suivi.lib.value = this.lib.value; Suivi.only.value = only; Suivi.load(false); }, 50); };
    b.append(el('div.kpis', kpi(d.total, 'documents'), kpi(fmt.size(d.size), 'volume'), kpi(d.review, 'en relecture', false, () => App.go('validation')), kpi(d.overdue, 'relectures en retard', true),
      kpi(d.checkedOut.length, 'documents extraits', true, suivi('co')), kpi(d.expired, 'conservation échue', true, suivi('echus')), kpi(d.untagged, 'sans indicateur', false, suivi('notag')), kpi(d.unique, 'autorisations propres', false, suivi('unique'))));
    const bars = (title, data) => { const max = Math.max(1, ...data.map(x => x[1])); return el('div.card', el('h2', title), data.length ? el('div.bars', data.slice(0, 12).map(([k, v]) => [el('span', k), el('div', el('div.b', { style: { width: (v / max) * 100 + '%' } })), el('span.q', v)])) : el('div.hint', 'Colonne absente ou vide.')); };
    const mx = Math.max(1, ...d.months.map(x => x[1]));
    b.append(el('div.cols',
      el('div.card', el('h2', 'Documents modifiés par mois (12 derniers mois)'), el('div.months', d.months.map(([m, v]) => el('div', { title: `${v} document(s)` }, el('span.q', v || ''), el('span.b', { style: { height: Math.round((v / mx) * 95) + 'px' } }), m.slice(5) + '/' + m.slice(2, 4))))),
      bars('Statut', d.status), bars('Type de document', d.types), bars(App.settings.tags_label, d.tags), bars('Contributeurs les plus actifs', d.authors),
      el('div.card', el('h2', 'Documents extraits'), d.checkedOut.length ? el('ul', d.checkedOut.slice(0, 20).map(x => el('li', x.name, el('span.q', ' — ' + x.by)))) : el('div.hint', 'Aucun.'))));
  },
};
App.register('tableau', Tableau);
