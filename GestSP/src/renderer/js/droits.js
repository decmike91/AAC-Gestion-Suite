'use strict';
/* GestSP — Droits : personnes ayant accès au site et leurs accès, groupes, droits des bibliothèques, autorisations propres */
const Droits = {
  mount(node) {
    this.node = node; this.tab = 'personnes';
    node.append(el('div.head', el('h1', 'Droits'), el('span.hint', 'Lecture : profils Utilisateur et Contrôle total · modification : Contrôle total')));
    node.append(el('div.tabs', [['personnes', 'Personnes et accès'], ['groupes', 'Groupes'], ['biblio', 'Bibliothèques'], ['propres', 'Autorisations propres']].map(([k, t]) => el('button', { 'data-t': k, on: { click: () => { this.tab = k; this.show(); } } }, t))));
    node.append(el('div.body#dr-body', { style: { paddingTop: '12px' } }));
    this.show();
  },
  show() { $$('.tabs button', this.node).forEach(b => b.classList.toggle('on', b.dataset.t === this.tab)); const b = $('#dr-body', this.node); b.innerHTML = ''; if (!App.can('rights_view')) { b.append(el('div.warn', 'Votre profil ne permet pas de voir les droits (profil Utilisateur ou Contrôle total, et droit SharePoint « Énumérer les autorisations »).')); return; } this[this.tab](b); },
  refresh() { this.data = null; this.show(); },
  async donnees() { if (!this.data) this.data = await call('people'); return this.data; },
  manage() { return !!App.state.webRights.manage_permissions; },

  async personnes(b) {
    b.append(el('div.spin')); const d = await this.donnees().catch(() => null); b.innerHTML = ''; if (!d) return;
    const q = el('input', { type: 'search', placeholder: 'rechercher une personne…', style: { width: '260px' } });
    const box = el('div');
    const draw = () => {
      const t = fold(q.value); box.innerHTML = '';
      const rows = d.people.filter(p => !t || fold(p.title + ' ' + p.email + ' ' + p.login).includes(t));
      box.append(grid({ cols: [
        { key: 'title', label: 'Personne', render: p => el('span', '👤 ', el('b', p.title)) }, { key: 'email', label: 'E-mail', cls: 'q' },
        { key: 'groups', label: 'Groupes', get: p => p.groups.join(), render: p => el('span.chips', p.groups.map(g => el('span.chip', g))) },
        { key: 'levels', label: 'Niveau sur le site', get: p => p.levels.join(), render: p => (p.levels.length ? el('b', p.levels.join(', ')) : el('span.q', 'aucun accès direct au site')) },
        { key: 'x', label: '', nosort: true, render: p => el('button.btn.sm', { on: { click: () => this.acces(p) } }, 'Voir ses accès') },
      ], rows, key: p => String(p.id), empty: 'Personne.', onOpen: p => this.acces(p), onMenu: (e, p) => menu(e.clientX, e.clientY, [
        { label: '🔎 Voir ses accès', run: () => this.acces(p) },
        { label: '✉ Copier l\'adresse e-mail', disabled: !p.email, run: () => { api.clipboard(p.email); toast('Adresse copiée.', 'ok'); } },
        { label: '📋 Copier l\'identifiant', run: () => { api.clipboard(p.login); toast('Identifiant copié.', 'ok'); } },
      ]) }).el);
    };
    q.addEventListener('input', draw);
    b.append(el('div.toolbar', { style: { marginBottom: '8px' } }, q, el('span.hint', `${d.people.length} personne(s) inscrite(s) sur le site`), el('span.grow'),
      el('button.btn.sm', { on: { click: () => this.exporter(d) } }, '⤓ Exporter la liste des accès')), box);
    draw();
  },
  async acces(p) {
    const r = await call('userAccess', p.login).catch(() => null); if (!r) return;
    modal({ title: `Accès de ${p.title}`, wide: true, body: el('div',
      el('p', 'Groupes : ', p.groups.join(', ') || 'aucun'),
      grid({ cols: [{ key: 'lib', label: 'Bibliothèque' }, { key: 'n', label: 'Niveau effectif', get: x => (x.rights ? x.rights.label : ''), render: x => (x.error ? el('span.err', x.error) : el('b', x.rights.label)) },
        { key: 'd', label: 'Détail', nosort: true, render: x => (x.rights ? el('span.q', Object.entries({ read: 'lire', add: 'ajouter', edit: 'modifier', delete: 'supprimer', manage_permissions: 'gérer les droits' }).filter(([k]) => x.rights[k]).map(([, v]) => v).join(', ')) : '') }], rows: r, key: x => x.lib }).el,
      el('p.hint', 'Niveau effectif = droits directs + droits reçus par les groupes. Des dossiers à autorisations propres peuvent donner plus ou moins d\'accès (onglet « Autorisations propres »).')) });
  },
  async exporter(d) {
    const f = await api.pickSave('Accès au site.xlsx'); if (!f) return;
    await tryDo(() => api.exportRows(f, 'Accès', ['Personne', 'E-mail', 'Identifiant', 'Groupes', 'Niveaux sur le site'], d.people.map(p => [p.title, p.email, p.login, p.groups.join('; '), p.levels.join('; ')])));
    toast('Liste exportée.', 'ok'); api.showItem(f);
  },

  async groupes(b) {
    b.append(el('div.spin')); const d = await this.donnees().catch(() => null); b.innerHTML = ''; if (!d) return;
    const detail = el('div', { style: { marginTop: '12px' } });
    const voir = async g => {
      detail.innerHTML = ''; const m = await call('groupMembers', g.id).catch(() => null); if (!m) return;
      detail.append(el('div.card', el('h2', `Membres de « ${g.title} »`), grid({ cols: [{ key: 'title', label: 'Nom' }, { key: 'email', label: 'E-mail', cls: 'q' }, { key: 'login', label: 'Identifiant', cls: 'q' },
        { key: 'x', label: '', nosort: true, render: u => (this.manage() ? el('button.btn.sm.ko', { on: { click: async () => { if (!(await confirmer(`Retirer ${u.title} du groupe « ${g.title} » ?`, 'Retirer', 'ko'))) return; await call('groupChange', 'remove', g.id, { userId: u.id }); this.data = null; voir(g); } } }, 'Retirer') : '') }], rows: m, key: u => String(u.id), empty: 'Groupe vide.' }).el,
        this.manage() ? el('button.btn.pri', { style: { marginTop: '8px' }, on: { click: async () => { const p = await Dialogs.personne(`Ajouter au groupe « ${g.title} »`); if (!p) return; await call('groupChange', 'add', g.id, { login: p.login }); this.data = null; toast(`${p.title} ajouté(e).`, 'ok'); voir(g); } } }, '＋ Ajouter une personne') : ''));
    };
    b.append(grid({ cols: [{ key: 'title', label: 'Groupe', render: g => el('span', '👥 ', el('b', g.title)) }, { key: 'roles', label: 'Niveau sur le site', get: g => g.roles.join(), render: g => g.roles.join(', ') }, { key: 'members', label: 'Membres', cls: 'num' },
      { key: 'x', label: '', nosort: true, render: g => el('button.btn.sm', { on: { click: () => voir(g) } }, 'Membres') }], rows: d.groups, key: g => String(g.id) }).el, detail);
  },

  biblio(b) {
    b.append(grid({ cols: [{ key: 'title', label: 'Bibliothèque', render: l => el('span', '📚 ', el('b', l.title)) }, { key: 'p', label: 'Votre profil', get: l => l.profile, render: l => l.profile }, { key: 'r', label: 'Vos droits', get: l => l.rights.label, render: l => l.rights.label },
      { key: 'x', label: '', nosort: true, render: l => el('button.btn.sm', { disabled: !l.caps.rights_view, on: { click: () => Dialogs.droits(l.id, null) } }, 'Droits de la bibliothèque') }], rows: App.state.libs, key: l => l.id }).el);
  },

  propres(b) {
    const lib = el('select', App.state.libs.filter(l => l.caps.rights_view).map(l => el('option', { value: l.id }, l.title)));
    const box = el('div', { style: { marginTop: '10px' } });
    const go = async () => {
      box.innerHTML = ''; box.append(el('div.spin'));
      const r = await call('uniqueItems', lib.value).catch(() => null); box.innerHTML = ''; if (!r) return;
      box.append(el('p.hint', `${r.length} élément(s) avec des autorisations propres (différentes de la bibliothèque).`), grid({ cols: [{ key: 'url', label: 'Élément', render: x => el('span', x.isFolder ? '📁 ' : '📄 ', x.url) },
        { key: 'x', label: '', nosort: true, render: x => el('button.btn.sm', { on: { click: () => Dialogs.droits(lib.value, { id: x.id, name: x.url.split('/').pop(), url: x.url }) } }, 'Droits…') }], rows: r, key: x => String(x.id), empty: 'Aucun : tous les éléments héritent des droits de la bibliothèque.' }).el);
    };
    b.append(el('div.toolbar', 'Bibliothèque : ', lib, el('button.btn.pri', { on: { click: go } }, 'Rechercher')), box);
  },
};
App.register('droits', Droits);
