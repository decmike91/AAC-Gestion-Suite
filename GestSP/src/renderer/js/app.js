'use strict';
/* GestSP — interface : socle (état, navigation, connexion, outils d'affichage, fenêtres, avancement) */

/* ------------------------------------------------------------------ outils */
const $ = (s, r = document) => r.querySelector(s);
const $$ = (s, r = document) => [...r.querySelectorAll(s)];
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
/* el('div.cls#id', { attrs, on: {click}, style }, enfants…) */
function el(sel, props, ...kids) {
  if (props !== null && props !== undefined && (typeof props !== 'object' || props instanceof Node || Array.isArray(props))) { kids.unshift(props); props = null; }
  const m = /^([a-z0-9]+)?((?:[.#][\w-]+)*)$/i.exec(sel) || [];
  const e = document.createElement(m[1] || 'div');
  for (const p of (m[2] || '').match(/[.#][\w-]+/g) || []) { if (p[0] === '.') e.classList.add(p.slice(1)); else e.id = p.slice(1); }
  for (const [k, v] of Object.entries(props || {})) {
    if (v === undefined || v === null || v === false) continue;
    if (k === 'on') for (const [ev, fn] of Object.entries(v)) e.addEventListener(ev, fn);
    else if (k === 'style' && typeof v === 'object') Object.assign(e.style, v);
    else if (k === 'html') e.innerHTML = v;
    else if (k in e && !['list', 'type', 'form'].includes(k) && typeof v !== 'string') e[k] = v;
    else e.setAttribute(k, v === true ? '' : v);
  }
  for (const k of kids.flat(Infinity)) if (k !== null && k !== undefined && k !== false) e.append(k instanceof Node ? k : document.createTextNode(String(k)));
  return e;
}
const fmt = {
  size(n) { if (n === null || n === undefined || n === '') return ''; n = +n; if (n < 1024) return n + ' o'; const u = ['Ko', 'Mo', 'Go', 'To']; let f = n / 1024, i = 0; while (f >= 1024 && i < 3) { f /= 1024; i++; } return f.toFixed(f < 10 ? 1 : 0).replace('.', ',') + ' ' + u[i]; },
  date(s) { if (!s) return ''; const d = new Date(s); return isNaN(d) ? '' : d.toLocaleDateString('fr-FR') + ' ' + d.toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' }); },
  day(s) { if (!s) return ''; const d = new Date(s); return isNaN(d) ? String(s) : d.toLocaleDateString('fr-FR', { timeZone: /T00:00:00/.test(s) ? 'UTC' : undefined }); },
  list: v => (v === null || v === undefined || v === '' ? [] : Array.isArray(v) ? v : [v]),
};
const fold = s => String(s ?? '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
const EXT_COL = { PDF: '#c62828', DOC: '#1f5fbf', DOCX: '#1f5fbf', XLS: '#1e7a3c', XLSX: '#1e7a3c', XLSM: '#1e7a3c', CSV: '#1e7a3c', PPT: '#c4501e', PPTX: '#c4501e', TXT: '#607d8b', MSG: '#00838f', EML: '#00838f', ZIP: '#6d4c41', PNG: '#8e24aa', JPG: '#8e24aa', JPEG: '#8e24aa', DWG: '#455a64' };
function fico(name, isFolder) {
  if (isFolder) return el('span.fico.dir', '📁');
  const e = (String(name).split('.').pop() || '').toUpperCase().slice(0, 4);
  return el('span.fico', { style: { background: EXT_COL[e] || '#78909c' } }, e || '?');
}
function tagChips(vals) {
  const tags = (App.settings && App.settings.tags) || [];
  return el('span.chips', fmt.list(vals).map(v => { const t = tags.find(x => x.name === v); return t ? el('span.chip.c', { style: { background: t.color } }, v) : el('span.chip', v); }));
}
/* action : { label, run } — bouton dans le message (ex. « Annuler » un déplacement) */
function toast(msg, kind = '', action = null) {
  const d = el('div' + (kind === 'err' ? '.e' : kind === 'ok' ? '.o' : ''), String(msg));
  if (action) d.append(' ', el('button.btn.sm', { style: { marginLeft: '8px' }, on: { click: () => { d.remove(); action.run(); } } }, action.label));
  $('#toast').append(d); setTimeout(() => d.remove(), action ? 12000 : kind === 'err' ? 9000 : 4000);
}
function status(msg) { $('#msg').textContent = msg; }
const errMsg = e => String((e && e.message) || e).replace(/^Error invoking remote method '[^']+': (Error: )?/, '');
/* appel au service ; les erreurs sont affichées (sauf annulation) puis relancées */
async function call(name, ...args) {
  try { return await api.svc(name, ...args); }
  catch (e) { const m = errMsg(e); if (!/annulée/.test(m)) toast(m, 'err'); throw e; }
}
async function tryDo(fn) { try { return await fn(); } catch (e) { const m = errMsg(e); if (!/annulée/.test(m)) toast(m, 'err'); return undefined; } }

/* ------------------------------------------------------------------ fenêtres */
function modal({ title, body, buttons = [{ label: 'Fermer' }], wide = false, xwide = false, onOpen = null }) {
  return new Promise(resolve => {
    const content = typeof body === 'function' ? body() : body;
    const bg = el('div.modal-bg'); const m = el('div.modal' + (wide ? '.wide' : '') + (xwide ? '.xwide' : ''));
    const close = v => { bg.remove(); document.removeEventListener('keydown', key); resolve(v); };
    const foot = el('div.mf', buttons.map(b => el('button.btn' + (b.kind ? '.' + b.kind : ''), { on: { click: async () => { if (b.onClick) { const r = await b.onClick(m); if (r === false) return; close(r === undefined ? b.value ?? b.label : r); } else close(b.value ?? b.label); } } }, b.label)));
    const key = e => { if (e.key === 'Escape') close(null); };
    document.addEventListener('keydown', key);
    m.append(el('div.mh', title), el('div.mb', content), foot); bg.append(m); document.body.append(bg);
    m.close = close;
    const f = m.querySelector('input:not([type=checkbox]):not([type=radio]), textarea, select'); if (f) setTimeout(() => f.focus(), 30);
    if (onOpen) onOpen(m);
  });
}
const confirmer = (msg, label = 'Confirmer', kind = 'pri') => modal({ title: 'Confirmation', body: el('div', { style: { whiteSpace: 'pre-wrap' } }, msg), buttons: [{ label: 'Annuler', value: false }, { label, kind, value: true }] }).then(v => v === true);
function demander(title, label, value = '') {
  const i = el('input', { type: 'text', value, style: { width: '100%' } });
  i.addEventListener('keydown', e => { if (e.key === 'Enter') i.closest('.modal').querySelector('.btn.pri').click(); });
  return modal({ title, body: el('div', el('div.hint', label), i), buttons: [{ label: 'Annuler', value: null }, { label: 'OK', kind: 'pri', onClick: () => i.value.trim() || false }] });
}
function resultats(titre, res) {
  const ko = res.filter(r => !r.ok);
  if (!ko.length) { toast(`${titre} : ${res.length} élément(s) traité(s).`, 'ok'); return; }
  modal({ title: titre, body: el('div', el('p', `${res.length - ko.length} réussi(s), ${ko.length} en erreur :`), el('ul', ko.map(r => el('li', el('b', r.name), ' — ', r.error)))) });
}
function menu(x, y, items) {
  $$('.menu').forEach(m => m.remove());
  const m = el('div.menu', items.map(it => { if (it === '-') return el('hr'); const [lab, rac] = it.label.split(/ {3,}/); return el('button', { disabled: !!it.disabled, on: { click: () => { m.remove(); it.run(); } } }, el('span', lab), rac ? el('kbd.rac', rac) : ''); }));
  document.body.append(m);
  const r = m.getBoundingClientRect(); m.style.left = Math.min(x, innerWidth - r.width - 8) + 'px'; m.style.top = Math.min(y, innerHeight - r.height - 8) + 'px';
  setTimeout(() => document.addEventListener('click', () => m.remove(), { once: true }), 0);
}

/* ------------------------------------------------------------------ tableau triable */
/* cols : [{ key, label, get(row) → valeur triable, render(row) → contenu, cls }] */
/* drag : { start(lignes, e), canDrop(ligne) → bool, drop(ligne, e) } pour le glisser-déposer */
function grid({ cols, rows, key = r => r.url, sel = null, onOpen = null, onSel = null, onMenu = null, sortKey = null, check = false, empty = 'Aucun élément.', drag = null }) {
  const state = { sortKey: sortKey || cols[0].key, dir: 1, sel: sel || new Set(), last: null };
  const table = el('table.grid'); const thead = el('thead'), tbody = el('tbody'); table.append(thead, tbody);
  const sorted = () => { const c = cols.find(x => x.key === state.sortKey); if (!c) return rows; const g = c.get || (r => r[c.key]); return rows.slice().sort((a, b) => ((b.isFolder ? 1 : 0) - (a.isFolder ? 1 : 0)) || cmp(g(a), g(b)) * state.dir); };
  const cmp = (a, b) => (a === b ? 0 : a === undefined || a === null || a === '' ? 1 : b === undefined || b === null || b === '' ? -1 : typeof a === 'number' && typeof b === 'number' ? a - b : String(Array.isArray(a) ? a.join() : a).localeCompare(String(Array.isArray(b) ? b.join() : b), 'fr', { numeric: true, sensitivity: 'base' }));
  function draw() {
    thead.innerHTML = '';
    const tr = el('tr');
    if (check) { const all = el('input', { type: 'checkbox', checked: rows.length && rows.every(r => state.sel.has(key(r))), on: { change: () => { state.sel.clear(); if (all.checked) rows.forEach(r => state.sel.add(key(r))); paint(); onSel && onSel(state.sel); } } }); tr.append(el('th', { style: { width: '26px' } }, all)); }
    for (const c of cols) tr.append(el('th' + (c.nosort ? '' : '.sort'), { on: { click: () => { if (c.nosort) return; if (state.sortKey === c.key) state.dir = -state.dir; else { state.sortKey = c.key; state.dir = 1; } draw(); } } }, c.label, state.sortKey === c.key ? (state.dir > 0 ? ' ▲' : ' ▼') : ''));
    thead.append(tr); tbody.innerHTML = '';
    const list = sorted();
    if (!list.length) tbody.append(el('tr', el('td.empty', { colSpan: cols.length + (check ? 1 : 0) }, empty)));
    for (const r of list) {
      const k = key(r), t = el('tr', { 'data-k': k });
      if (check) t.append(el('td', el('input', { type: 'checkbox', checked: state.sel.has(k), on: { click: e => e.stopPropagation(), change: e => { if (e.target.checked) state.sel.add(k); else state.sel.delete(k); paint(); onSel && onSel(state.sel); } } })));
      for (const c of cols) { const v = c.render ? c.render(r) : r[c.key]; t.append(el('td' + (c.cls ? '.' + c.cls : ''), v === undefined || v === null ? '' : v)); }
      t.addEventListener('click', e => {
        if (e.ctrlKey) { if (state.sel.has(k)) state.sel.delete(k); else state.sel.add(k); }
        else if (e.shiftKey && state.last) { const ks = list.map(key); const a = ks.indexOf(state.last), b = ks.indexOf(k); state.sel.clear(); ks.slice(Math.min(a, b), Math.max(a, b) + 1).forEach(x => state.sel.add(x)); }
        else { state.sel.clear(); state.sel.add(k); }
        state.last = k; paint(); onSel && onSel(state.sel);
      });
      if (onOpen) t.addEventListener('dblclick', () => onOpen(r));
      if (drag) {
        t.draggable = true;
        t.addEventListener('dragstart', e => { if (!state.sel.has(k)) { state.sel.clear(); state.sel.add(k); paint(); onSel && onSel(state.sel); } drag.start(rows.filter(x => state.sel.has(key(x))), e); });
        if (drag.canDrop && drag.canDrop(r)) {
          t.addEventListener('dragover', e => { if (drag.accept(e, r)) { e.preventDefault(); e.stopPropagation(); t.classList.add('dropin'); } });
          t.addEventListener('dragleave', () => t.classList.remove('dropin'));
          t.addEventListener('drop', e => { e.preventDefault(); e.stopPropagation(); t.classList.remove('dropin'); drag.drop(r, e); });
        }
      }
      if (onMenu) t.addEventListener('contextmenu', e => { e.preventDefault(); if (!state.sel.has(k)) { state.sel.clear(); state.sel.add(k); paint(); onSel && onSel(state.sel); } onMenu(e, r); });
      tbody.append(t);
    }
    paint();
  }
  function paint() { for (const t of tbody.children) { const k = t.getAttribute('data-k'); t.classList.toggle('sel', state.sel.has(k)); const cb = check && t.querySelector('input[type=checkbox]'); if (cb) cb.checked = state.sel.has(k); } }
  draw();
  return { el: table, state, selected: () => rows.filter(r => state.sel.has(key(r))), redraw: draw, setRows: r => { rows = r; for (const k of [...state.sel]) if (!rows.some(x => key(x) === k)) state.sel.delete(k); draw(); } };
}

/* ------------------------------------------------------------------ application */
const App = {
  state: { connected: false }, settings: null, meta: null, info: null, view: null, views: {}, mounted: {}, lib: null, folder: null,
  register(name, v) { this.views[name] = v; },
  can(feature, libId) {
    if (!this.state.connected) return false;
    const l = (this.state.libs || []).find(x => x.id === (libId || this.lib));
    return l ? !!l.caps[feature] : (this.state.libs || []).some(x => x.caps[feature]) || !!(this.state.webCaps || {})[feature];
  },
  libInfo(id) { return (this.state.libs || []).find(l => l.id === (id || this.lib)); },
  async start() {
    this.info = await api.info(); this.meta = await api.meta(); this.settings = await api.settings();
    $('#ver').textContent = 'v' + this.info.version;
    for (const b of $$('#nav button')) b.addEventListener('click', () => this.go(b.dataset.v));
    $('#b-refresh').addEventListener('click', () => this.refresh());
    $('#b-help').addEventListener('click', () => Aide.ouvrir(this.view));
    document.addEventListener('keydown', e => { if (e.key === 'F5') { e.preventDefault(); this.refresh(); } });
    api.on('progress', p => Taches.maj(p));
    api.on('log', l => status(l.replace(/^[^·]*· /, '')));
    api.on('aide', () => Aide.ouvrir(this.view));
    api.on('aller', p => { this.lib = p.lib; this.folder = p.folder; this.go(p.vue); });
    api.on('alerte', a => toast(`Alerte « ${a.watch.name || a.watch.url} » : ${a.rows.length} document(s) modifié(s).`));
    api.on('maj-dispo', r => toast(`Mise à jour disponible : GestSP ${r.dispo.version} (Paramètres › Mise à jour).`));
    api.on('quitter-demande', async n => { if (await confirmer(`${n} opération(s) en cours. Quitter quand même ?`, 'Quitter', 'ko')) api.quitter(); });
    const pret = await api.pret();
    this.render(); this.go('connexion');
    if (pret.demo) { await this.connecte(() => api.demo('jdupont')); return; }
    if (this.settings.auto_connect) {
      status('Connexion automatique…');
      const st = await api.autoConnect().catch(e => { toast('Connexion automatique impossible : ' + errMsg(e), 'err'); return null; });
      if (st) { this.setState(st); return; }
      status('Prêt.');
    }
  },
  async connecte(fn) {
    try { const st = await fn(); if (st) this.setState(st); return st; }
    catch (e) { toast(errMsg(e), 'err'); return null; }
  },
  setState(st) {
    this.state = st; this.mounted = {};
    if (st.connected) {
      const libs = st.libs || [];
      if (!this.lib || !libs.some(l => l.id === this.lib)) { const last = libs.find(l => l.title === this.settings.last_library); this.lib = (last || libs.find(l => /document/i.test(l.title)) || libs[0] || {}).id || null; this.folder = null; }
      status(`Connecté : ${st.user.title} — ${st.profile}`);
      this.compterValidation();
    }
    this.render();
    this.go(st.connected ? (this.view && this.view !== 'connexion' ? this.view : 'explorateur') : 'connexion');
  },
  render() {
    const st = this.state;
    $('#site').innerHTML = st.connected ? `${esc(st.webTitle || st.site)}<small>${esc(st.site)}</small>` : 'Non connecté';
    const who = $('#who'); who.innerHTML = '';
    if (st.connected) {
      const cls = st.profile === 'Contrôle total' ? 'ct' : st.profile === 'Utilisateur' ? 'ut' : 'le';
      who.append(st.demo ? el('span.badge.demo', 'Démonstration') : '', el('span.badge.' + cls, { title: 'Profil GestSP déduit de vos droits SharePoint' }, st.profile), el('span', st.user.title),
        el('button.tb', { title: 'Se déconnecter', on: { click: async () => { if (await confirmer('Se déconnecter du SharePoint ?', 'Se déconnecter')) { this.setState(await api.disconnect()); } } } }, '⏻'));
    }
    for (const b of $$('#nav button')) b.disabled = !st.connected && !['parametres', 'aide'].includes(b.dataset.v);
  },
  go(name, params) {
    if (!this.state.connected && !['parametres', 'aide', 'connexion'].includes(name)) name = 'connexion';
    this.view = name;
    for (const b of $$('#nav button')) b.classList.toggle('on', b.dataset.v === name);
    const main = $('#main');
    for (const v of $$('.view', main)) v.classList.add('hidden');
    let node = $('#v-' + name, main);
    if (!node || !this.mounted[name]) {
      if (node) node.remove();
      node = el('section.view#v-' + name); main.append(node);
      const V = name === 'connexion' ? Connexion : this.views[name];
      V.mount(node, params); this.mounted[name] = true;
    } else if (this.views[name] && this.views[name].show) this.views[name].show(node, params);
    node.classList.remove('hidden');
  },
  refresh() { if (this.view && this.views[this.view] && this.views[this.view].refresh) this.views[this.view].refresh(); },
  async reloadSettings() { this.settings = await api.settings(); },
  async compterValidation() {
    try { const n = (await api.svc('pending', { mine: true, refresh: false })).length; const b = $('#n-valid'); b.textContent = n; b.classList.toggle('hidden', !n); } catch (e) {}
  },
};

/* ------------------------------------------------------------------ connexion */
const Connexion = {
  mount(node) {
    const s = App.settings;
    const site = el('input', { type: 'text', value: s.site_url, placeholder: 'https://aaccea.cea.fr' });
    const user = el('input', { type: 'text', value: s.username, placeholder: 'identifiant I2I / adresse e-mail', autocomplete: 'username' });
    const pwd = el('input', { type: 'password', autocomplete: 'current-password' });
    const rem = el('input', { type: 'checkbox', checked: s.remember_password });
    const go = el('button.btn.pri', { style: { width: '100%', justifyContent: 'center', padding: '8px' } }, 'Se connecter');
    const doLogin = async () => {
      if (!user.value.trim() || !pwd.value) { toast('Identifiant et mot de passe obligatoires.', 'err'); return; }
      go.disabled = true; go.textContent = 'Connexion…';
      await App.connecte(() => api.connect({ site: site.value.trim(), username: user.value.trim(), password: pwd.value, remember: rem.checked }));
      go.disabled = false; go.textContent = 'Se connecter';
    };
    go.addEventListener('click', doLogin);
    pwd.addEventListener('keydown', e => { if (e.key === 'Enter') doLogin(); });
    const demoSel = el('select', [['jdupont', 'Jean Dupont — Contrôle total'], ['mmartin', 'Marie Martin — Utilisateur'], ['plecteur', 'Paul Lecteur — Lecteur']].map(([v, t]) => el('option', { value: v }, t)));
    node.append(el('div.login', el('div.box',
      el('h1', el('img', { src: 'img/icon.png', width: 34, height: 34 }), 'GestSP'),
      el('div.hint', 'Gestion documentaire du SharePoint CEA Collab — connexion « I2I Partenaires »'),
      el('div.f', el('label', 'Adresse du site SharePoint'), site),
      el('div.f', el('label', 'Identifiant'), user),
      el('div.f', el('label', 'Mot de passe'), pwd),
      el('div.f', el('label.chk', rem, 'Mémoriser le mot de passe (chiffré par Windows) et me connecter automatiquement')),
      go,
      el('div.alt',
        el('button.btn', { on: { click: () => App.connecte(() => api.browserLogin(site.value.trim())) } }, '🌐 Se connecter par la page du site…'),
        el('div.hint', 'Ouvre la page de connexion du CEA Collab dans une fenêtre GestSP (utile si la connexion directe est refusée). Cochez « Rester connecté » pour ne plus avoir à le refaire.'),
        el('div', { style: { display: 'flex', gap: '6px', marginTop: '6px' } }, el('button.btn', { on: { click: () => App.connecte(() => api.demo(demoSel.value)) } }, '▶ Mode démonstration'), demoSel),
        el('div.hint', 'Site SharePoint simulé sur ce poste (aucune connexion réseau) pour découvrir GestSP.')))));
    setTimeout(() => (s.username ? pwd : user).focus(), 50);
  },
};

/* ------------------------------------------------------------------ avancement des tâches */
const Taches = {
  items: new Map(),
  maj(p) {
    const box = $('#tasks');
    if (p.end) { const t = this.items.get(p.id); if (t) t.remove(); this.items.delete(p.id); return; }
    let t = this.items.get(p.id);
    if (!t) { t = el('div.task', el('span.l'), el('div.bar', el('div')), el('button', { title: 'Annuler', on: { click: () => api.svc('cancel', p.id) } }, '✕')); this.items.set(p.id, t); box.append(t); }
    const pct = p.total ? Math.min(100, (p.done / p.total) * 100) : 0;
    $('.l', t).textContent = `${p.label}${p.total ? ` ${Math.floor(p.done)}/${p.total}` : '…'} ${p.detail ? '· ' + String(p.detail).slice(0, 40) : ''}`;
    $('.bar', t).classList.toggle('indet', !p.total); $('.bar div', t).style.width = pct + '%';
  },
};
