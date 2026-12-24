'use strict';
/* GestSP — Validation : documents à relire (Brouillon → En relecture → Validé / retour en Brouillon) */
const Validation = {
  mount(node) {
    this.node = node; this.mine = true;
    const seg = el('select', { on: { change: e => { this.mine = e.target.value === 'moi'; this.load(); } } }, el('option', { value: 'moi' }, 'À valider par moi'), el('option', { value: 'tous' }, 'Toutes les relectures en cours'));
    node.append(el('div.head', el('h1', 'Validation'), seg, el('span.grow'), el('button.btn', { on: { click: () => this.load() } }, '⟳ Actualiser')));
    node.append(el('div.body#va-body'));
    this.load();
  },
  show() { this.load(); },
  refresh() { this.load(); },
  async load() {
    const b = $('#va-body', this.node); b.innerHTML = ''; b.append(el('div.spin'));
    const rows = await call('pending', { mine: this.mine }).catch(() => []);
    App.compterValidation();
    b.innerHTML = '';
    if (!rows.length) { b.append(el('div.empty', this.mine ? 'Aucun document ne vous attend. 👍' : 'Aucune relecture en cours.')); return; }
    const today = new Date().toISOString().slice(0, 10);
    b.append(grid({ cols: [
      { key: 'name', label: 'Document', render: r => el('span.fname', fico(r.name), el('a', { href: '#', on: { click: e => { e.preventDefault(); tryDo(() => api.openSp(r.lib, r, 'local')); } } }, r.name)) },
      { key: 'libTitle', label: 'Bibliothèque', cls: 'q' }, { key: 'folder', label: 'Dossier', cls: 'q' },
      { key: 'modifiedBy', label: 'Demandé par / modifié par', cls: 'q' }, { key: 'reviewer', label: 'Relecteur' },
      { key: 'due', label: 'Échéance', render: r => el('span' + (r.due && String(r.due).slice(0, 10) < today ? '.err' : ''), fmt.day(r.due)) },
      { key: 'x', label: '', nosort: true, render: r => el('span.toolbar', el('button.btn.sm.ok', { disabled: !App.can('approve', r.lib), on: { click: () => this.decider(r, true) } }, '✔ Valider'), el('button.btn.sm.ko', { disabled: !App.can('approve', r.lib), on: { click: () => this.decider(r, false) } }, '✖ Refuser')) },
    ], rows, sortKey: 'due', onOpen: r => tryDo(() => api.openSp(r.lib, r, 'local')), onMenu: (e, r) => menu(e.clientX, e.clientY, [
      { label: '📄 Ouvrir', run: () => tryDo(() => api.openSp(r.lib, r, 'local')) },
      { label: '🌐 Ouvrir dans le navigateur', run: () => tryDo(() => api.openSp(r.lib, r, 'web')) },
      { label: '🗂 Afficher dans l\'explorateur', run: () => { App.lib = r.lib; App.folder = r.folder; App.go('explorateur'); } },
      '-',
      { label: '✔ Valider…', disabled: !App.can('approve', r.lib), run: () => this.decider(r, true) },
      { label: '✖ Refuser…', disabled: !App.can('approve', r.lib), run: () => this.decider(r, false) },
      { label: '🕘 Versions…', run: () => Dialogs.versions(r.lib, r, () => this.load()) },
    ]) }).el);
  },
  async decider(r, ok) {
    const c = await demander(ok ? 'Valider le document' : 'Refuser le document', ok ? 'Commentaire (facultatif)' : 'Motif du refus (le document repasse en Brouillon)', ok ? 'OK' : '');
    if (c === null) return;
    const res = await call('decide', r.lib, r, ok, c).catch(() => null);
    if (res) { toast(ok ? 'Document validé.' : 'Document renvoyé en brouillon.', 'ok'); this.load(); }
  },
};
App.register('validation', Validation);
