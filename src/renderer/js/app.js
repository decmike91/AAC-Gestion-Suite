/* Coquille de l'application : navigation, saison affichée, cache des données de la saison */
'use strict';
const App = {
  routes: {}, stack: [], cur: null, config: {}, modalOpen: 0, version: '', saison: '',
  route(name, def) { this.routes[name] = def; },

  async start() {
    const s = await api.status();
    this.config = s.config; this.version = s.version; this.dataDir = s.dataDir; this.electron = s.electron;
    this.saison = this.config.saison;
    await this.remplirSaisons();
    $('#s-saison').onchange = async e => { this.saison = e.target.value; await Data.load(true); this.render(); };
    $('#b-home').onclick = () => this.home();
    $('#b-back').onclick = () => this.back();
    $('#b-quit').onclick = async () => { if (await UI.confirm("Quitter l'application ?", { ok: 'Quitter', title: 'Quitter AAC Gestion' })) api.quit(); };
    $('#b-aide').onclick = () => this.aide();
    document.addEventListener('keydown', e => { if (e.key === 'F1') { e.preventDefault(); this.aide(); } });
    window.addEventListener('unhandledrejection', e => { const m = UI.errMsg(e.reason); if (m) { e.preventDefault(); UI.toast('Erreur : ' + m, 'bad', 6000); } });
    api.on('data-changed', async () => { await this.remplirSaisons(); await Data.load(true); if (!this.modalOpen && this.cur && this.routes[this.cur.name].live !== false) this.render(); });
    api.on('maj-progress', p => { if (this._majProgress) this._majProgress(p); });
    api.on('maj-dispo', r => { this.majDispo = r.dispo.version; UI.toast(`Mise à jour ${r.dispo.version} disponible : Configuration → Mise à jour.`, '', 8000); });
    api.on('import-progress', p => { if (this._importProgress) this._importProgress(p); });
    api.on('log', l => { if (this._log) this._log(l); });
    await Data.load(true);
    this.go('home');
    api.pret();   // marqueur « démarrage réussi » (contrôle après une mise à jour)
  },
  async remplirSaisons() {
    const L = await api.saisons();
    if (!L.some(x => x.saison === this.saison)) L.unshift({ saison: this.saison, commandes: 0 });
    $('#s-saison').innerHTML = L.map(x => `<option value="${esc(x.saison)}" ${x.saison === this.saison ? 'selected' : ''}>Saison ${esc(x.saison)}${x.commandes ? '' : ' (vide)'}</option>`).join('');
  },

  aide(page) {
    const P = { home: 'index', adherents: 'adherents', sections: 'sections', commandes: 'commandes', stats: 'statistiques', importer: 'import', config: 'configuration' };
    page = page || P[(this.cur || {}).name] || 'index';
    const m = UI.modal({ title: 'Aide d\'AAC Gestion', wide: true, body: `<iframe src="app://aide/${page}.html" style="width:100%;height:72vh;border:0;background:#fff"></iframe>`,
      buttons: [{ label: 'Sommaire', onClick: () => { m.el.querySelector('iframe').src = 'app://aide/index.html'; return false; } }, '|', { label: 'Fermer', cls: 'pri' }] });
  },

  go(name, params = {}) {
    if (!this.routes[name]) { UI.toast('Module introuvable : ' + name, 'bad'); return; }
    if (this.cur) this.stack.push(this.cur);
    this.cur = { name, params }; this.render();
  },
  back() { if (!this.stack.length) return this.home(); this.cur = this.stack.pop(); this.render(); },
  home() { this.stack = []; this.cur = null; this.go('home'); },
  setParams(p) { if (this.cur) Object.assign(this.cur.params, p); },
  async render() {
    const r = this.routes[this.cur.name], main = $('#view');
    if (window.Charts) Charts.masquer();
    main.scrollTop = 0; main.innerHTML = '';
    const v = document.createElement('div'); v.className = 'view-in'; main.appendChild(v);
    const title = typeof r.title === 'function' ? r.title(this.cur.params) : r.title;
    $('#t-title').innerHTML = `<span class="logo-dot"></span>${esc(title || 'AAC Gestion')}`;
    $('#t-sub').textContent = this.cur.name === 'home' ? `Association artistique et culturelle · v${this.version}` : `Saison ${this.saison}`;
    $('#b-back').hidden = this.cur.name === 'home';
    try { await r.render(v, this.cur.params || {}); }
    catch (e) { console.error(e); v.innerHTML = `<div class="wrap"><ul class="alerts"><li class="bad">Erreur d'affichage : ${esc(e.message)}</li></ul></div>`; }
  }
};

/* Données de la saison affichée (chargées une fois, rechargées après un import) */
const Data = {
  saison: null, commandes: [], personnes: [], inscriptions: [], annotations: {},
  async load(force) {
    if (!force && this.saison === App.saison) return this;
    const s = App.saison;
    const [c, p, i, a] = await Promise.all(['commandes', 'personnes', 'inscriptions', 'annotations'].map(t => api.list(t, { saison: s })));
    this.saison = s; this.commandes = c; this.personnes = p; this.inscriptions = i;
    this.annotations = Object.fromEntries(a.map(x => [x.id, x]));
    const ordre = { 'Ouvrant-droit': 0, 'Ayant-droit': 1, 'Extérieur': 2, 'Autre': 3 };
    this.personnes.sort((x, y) => String(x.ouvrant).localeCompare(String(y.ouvrant), 'fr') || (ordre[x.statut] - ordre[y.statut]) || String(x.nom).localeCompare(String(y.nom), 'fr'));
    this.commandes.sort((x, y) => String(y.date).localeCompare(String(x.date)));
    return this;
  },
  commande(id) { return this.commandes.find(c => c.id === id); },
  nom(p) { return `${String(p.nom || '').toUpperCase()} ${p.prenom || ''}`.trim() || '(sans nom)'; },
  sections() { return [...new Set(this.inscriptions.map(i => i.section))].sort((a, b) => a.localeCompare(b, 'fr')); },
  mois() { return [...new Set(this.commandes.map(Adh.moisDe).filter(Boolean))].sort(); },
  moisDe(p) { return Adh.moisDe(this.commande(p.commande_id) || p); },
  /* coordonnées d'une personne : champs du formulaire, sinon celles du payeur pour l'ouvrant-droit */
  email(p) {
    const k = Object.keys(p.champs || {}).find(x => /e-?mail|courriel/i.test(x));
    const c = this.commande(p.commande_id) || {};
    return (k && p.champs[k]) || (p.statut !== 'Ayant-droit' ? c.payeur_email : '') || '';
  },
  telephone(p) { const k = Object.keys(p.champs || {}).find(x => /t[ée]l[ée]phone|portable|mobile/i.test(x)); return k ? p.champs[k] : ''; }
};
