'use strict';
/* GestSP — opérations (connexion, explorateur, indicateurs, archivage, droits, diffusion, suivi, recherche,
   validation, conservation, alertes, journal, réglages partagés). Sans Electron : testé par test/test_service.js.
   L'interface appelle ces fonctions par IPC ; les longues opérations signalent leur avancement par notify('progress'). */
const fs = require('fs');
const fsp = fs.promises;
const path = require('path');
const os = require('os');
const C = require('./core');
const { SharePointClient, SPError, sanitizeName, parentUrl } = require('./sp');

const CONFIG_LIST = 'GestSP_Configuration', JOURNAL_LIST = 'GestSP_Journal';
const CONFIG_FIELDS = [{ column: 'GSP_Valeur', kind: 'Note', name: 'Valeur' }];
const JOURNAL_FIELDS = [{ column: 'GSP_Utilisateur', kind: 'Text', name: 'Utilisateur' }, { column: 'GSP_Document', kind: 'Note', name: 'Document' }, { column: 'GSP_Details', kind: 'Note', name: 'Détails' }, { column: 'GSP_Etat', kind: 'Text', name: 'État' }];
const MANIFEST = '_gestsp_indicateurs.json';
const first = e => String((e && e.message) || e).split('\n')[0];
const stamp = () => { const d = new Date(), p = n => String(n).padStart(2, '0'); return `${d.getFullYear()}${p(d.getMonth() + 1)}${p(d.getDate())}_${p(d.getHours())}${p(d.getMinutes())}${p(d.getSeconds())}`; };
const safeLocal = n => String(n || 'fichier').replace(/[\\/:*?"<>|\x00-\x1f]+/g, '_').replace(/[. ]+$/, '') || 'fichier';

class Cancelled extends Error { constructor() { super('Opération annulée.'); this.cancelled = true; } }

class Service {
  /* opts : dataDir, settings (objet complet), saveSettings(patch), transport() -> transport réseau, notify(canal, données), version */
  constructor(opts) {
    this.o = opts; this.s = opts.settings; this.dataDir = opts.dataDir;
    this.client = null; this.web = null; this.libs = []; this.shared = { enabled: false, values: {}, ids: {}, config: null, journal: null, error: '' };
    this.index = new Map(); this.fieldsCache = new Map(); this.tasks = new Map(); this.taskSeq = 0; this.demo = false;
    this.journalFile = path.join(this.dataDir, 'journal_operations.jsonl');
    try { this.learner = new C.Learner(JSON.parse(fs.readFileSync(path.join(this.dataDir, 'apprentissage.json'), 'utf8'))); } catch (e) { this.learner = new C.Learner(); }
  }
  notify(ch, d) { try { this.o.notify && this.o.notify(ch, d); } catch (e) {} }

  /* ------------------------------------------------------------------ tâches */
  task(label) {
    const id = ++this.taskSeq; const t = { id, label, cancelled: false };
    this.tasks.set(id, t);
    t.progress = (done, total, detail = '') => { if (t.cancelled) throw new Cancelled(); this.notify('progress', { id, label, done, total, detail }); };
    t.check = () => { if (t.cancelled) throw new Cancelled(); };
    t.end = () => { this.tasks.delete(id); this.notify('progress', { id, label, end: true }); };
    this.notify('progress', { id, label, done: 0, total: 0, detail: '' });
    return t;
  }
  cancel(id) { const t = this.tasks.get(id); if (t) t.cancelled = true; return !!t; }
  async run(label, fn) { const t = this.task(label); try { return await fn(t); } finally { t.end(); } }

  /* ------------------------------------------------------------------ connexion */
  makeClient(site) {
    return new SharePointClient(site, { transport: this.o.transport(), timeout: (+this.s.timeout || 60) * 1000, authMethod: this.s.auth_method, loginPage: this.s.login_page, userAgent: 'GestSP/' + (this.o.version || '3') });
  }
  async connect({ site, username, password, existing = false, demo = false }) {
    const c = this.makeClient(site || this.s.site_url);
    if (existing) await c.useExistingSession(); else await c.login(username, password);
    this.client = c; this.demo = demo; this.index.clear(); this.fieldsCache.clear();
    this.web = c.siteUrl;
    await this.loadSite();
    this.log('Connexion', c.siteUrl, `${c.user.title} (${c.authUsed})`);
    return this.state();
  }
  async loadSite() {
    const c = this.client;
    this.webInfo = await c.webInfo(this.web).catch(() => ({ title: new URL(this.web).host, url: this.web }));
    if (/^https?:/.test(this.webInfo.url || '')) this.web = this.webInfo.url.replace(/\/+$/, '');   // adresse exacte du site
    await this.sharedLoad();
    this.libsError = '';
    let libs = [];
    try { libs = await c.libraries(this.web); } catch (e) { this.libsError = first(e); }   // accès limité à la racine : les sous-sites restent visibles
    await Promise.all(libs.map(async l => { try { l.rights = await c.rights(l); } catch (e) { l.rights = new C.Rights({ read: true }); } }));
    this.libs = libs;
    this.webRights = await c.webRights(this.web).catch(() => new C.Rights({ read: true }));
  }
  async disconnect() { if (this.client) { this.log('Déconnexion', this.web, ''); await this.client.logout().catch(() => {}); } this.client = null; this.libs = []; this.index.clear(); return this.state(); }
  pf() { return this.shared.values.profile_features || this.s.profile_features || {}; }
  libState(l) { return { id: l.id, title: l.title, rootUrl: l.rootUrl, webUrl: l.webUrl, itemCount: l.itemCount, rights: l.rights.toJSON(), profile: C.profileOf(l.rights), caps: C.capabilities(l.rights, this.pf()) }; }
  state() {
    if (!this.client) return { connected: false };
    const best = this.libs.reduce((b, l) => (C.PROFILES.indexOf(C.profileOf(l.rights)) > C.PROFILES.indexOf(b) ? C.profileOf(l.rights) : b), C.profileOf(this.webRights || new C.Rights()));
    return { connected: true, demo: this.demo, site: this.web, webTitle: this.webInfo ? this.webInfo.title : '', user: this.client.user, authUsed: this.client.authUsed,
      libs: this.libs.map(l => this.libState(l)), libsError: this.libsError || '', profile: best, webRights: (this.webRights || new C.Rights()).toJSON(), webCaps: C.capabilities(this.webRights || new C.Rights(), this.pf()),
      shared: { enabled: this.shared.enabled, error: this.shared.error, keys: Object.keys(this.shared.values) } };
  }
  need() { if (!this.client) throw new SPError('Non connecté : connectez-vous d\'abord au SharePoint.'); return this.client; }
  lib(id) { const l = this.libs.find(x => x.id === id); if (!l) throw new SPError('Bibliothèque introuvable : actualisez la liste.'); return l; }
  allow(l, feature) { if (!C.allowed(feature, l.rights, this.pf())) throw new SPError(`Fonction non autorisée pour votre profil (${C.profileOf(l.rights)}) dans « ${l.title} » : ${C.FEATURES[feature][0]}.`, 403); }
  absUrl(u) { return this.need().absUrl(u); }
  kinds() { return C.kindsOf(this.settingsView()); }
  settingsView() { const v = Object.assign({}, this.s); for (const k of C.SHARED_KEYS) if (this.shared.values[k] !== undefined) v[k] = this.shared.values[k]; return v; }
  indicatorColumns() { const s = this.settingsView(); return s.indicators.map(i => i.column).concat([s.tags_column]); }
  async existingColumns(l, refresh = false) {
    if (refresh || !this.fieldsCache.has(l.id)) {
      const f = await this.client.listFields(l); const s = this.settingsView();
      const want = this.indicatorColumns().concat([s.workflow_reviewer_column, s.workflow_due_column, s.retention_column]);
      this.fieldsCache.set(l.id, { cols: want.filter(c => f[c]), choices: Object.fromEntries(want.filter(c => f[c]).map(c => [c, f[c].choices || []])) });
    }
    return this.fieldsCache.get(l.id);
  }

  /* ------------------------------------------------------------------ journal */
  log(action, doc, details = '', etat = 'OK') {
    const e = { date: new Date().toISOString(), utilisateur: this.client && this.client.user ? this.client.user.title : '', action, document: doc, details, etat };
    try { fs.appendFileSync(this.journalFile, JSON.stringify(e) + '\n'); } catch (x) {}
    if (this.shared.journal && this.client) this.client.addItem(this.shared.journal, { Title: action, GSP_Utilisateur: e.utilisateur, GSP_Document: String(doc).slice(0, 4000), GSP_Details: String(details).slice(0, 4000), GSP_Etat: etat }).catch(() => {});
    this.notify('journal', e);
  }
  async journal({ shared = false, limit = 500 } = {}) {
    if (shared && this.shared.journal) {
      const rows = await this.client.listItems(this.shared.journal, ['GSP_Utilisateur', 'GSP_Document', 'GSP_Details', 'GSP_Etat'], limit);
      return rows.map(r => ({ date: r.created, utilisateur: r.GSP_Utilisateur || r.author, action: r.title, document: r.GSP_Document, details: r.GSP_Details, etat: r.GSP_Etat }));
    }
    try { return fs.readFileSync(this.journalFile, 'utf8').trim().split('\n').filter(Boolean).slice(-limit).reverse().map(l => JSON.parse(l)); } catch (e) { return []; }
  }

  /* ------------------------------------------------------- réglages partagés */
  async sharedLoad() {
    const c = this.client, sh = this.shared = { enabled: false, values: {}, ids: {}, config: null, journal: null, error: '' };
    try {
      sh.config = await c.getList(this.web, CONFIG_LIST); sh.journal = await c.getList(this.web, JOURNAL_LIST);
      if (sh.config) for (const it of await c.listItems(sh.config, ['GSP_Valeur'])) { try { sh.values[it.title] = JSON.parse(it.GSP_Valeur || 'null'); sh.ids[it.title] = it.id; } catch (e) {} }
      sh.enabled = !!sh.config;
    } catch (e) { sh.error = first(e); sh.config = sh.journal = null; }
    return sh.enabled;
  }
  async sharedSetup() {
    const c = this.need(); if (!this.webRights.manage_permissions && !this.webRights.manage_lists) throw new SPError('Réservé au profil Contrôle total.', 403);
    if (!(await c.getList(this.web, CONFIG_LIST))) await c.createList(this.web, CONFIG_LIST, CONFIG_FIELDS);
    if (!(await c.getList(this.web, JOURNAL_LIST))) await c.createList(this.web, JOURNAL_LIST, JOURNAL_FIELDS);
    await this.sharedLoad();
    for (const k of C.SHARED_KEYS) if (this.shared.values[k] === undefined) await this.sharedSave(k, this.s[k]);
    this.log('Réglages partagés', this.web, 'listes GestSP_Configuration et GestSP_Journal créées');
    return this.state();
  }
  async sharedSave(key, value) {
    if (!C.SHARED_KEYS.includes(key)) throw new SPError('Réglage non partageable : ' + key);
    if (!this.shared.config) { this.s[key] = value; this.o.saveSettings({ [key]: value }); return; }
    if (!this.webRights.manage_permissions) throw new SPError('Seul un profil Contrôle total peut modifier les réglages partagés.', 403);
    const v = JSON.stringify(value);
    if (this.shared.ids[key]) await this.client.updateItem(this.shared.config, this.shared.ids[key], { GSP_Valeur: v });
    else this.shared.ids[key] = await this.client.addItem(this.shared.config, { Title: key, GSP_Valeur: v });
    this.shared.values[key] = value; this.log('Réglages partagés', key, 'modifié');
  }

  /* ------------------------------------------------------------------ explorateur */
  async list(libId, folderUrl) {
    const l = this.lib(libId), c = this.need();
    const items = await c.listFolder(l, folderUrl || l.rootUrl);
    const cols = this.indicatorColumns().concat([this.s.workflow_reviewer_column, this.s.workflow_due_column, this.s.retention_column]);
    for (const it of items) { it.meta = {}; for (const k of cols) if (it.fields[k] !== undefined) it.meta[k] = it.fields[k]; it.unique = !!it.fields.HasUniqueRoleAssignments; delete it.fields; }
    items.sort((a, b) => (b.isFolder - a.isFolder) || a.name.localeCompare(b.name, 'fr', { sensitivity: 'base', numeric: true }));
    return { lib: this.libState(l), folder: folderUrl || l.rootUrl, items, columns: (await this.existingColumns(l)).cols };
  }
  /* contenu d'un site : bibliothèques (avec vos droits) et sous-sites — navigation dans tout le CEA Collab */
  async webContent(webUrl) {
    const c = this.need(); webUrl = String(webUrl || this.web).replace(/\/+$/, '');
    let libs = [], error = '';
    try { libs = await c.libraries(webUrl); } catch (e) { error = first(e); }
    await Promise.all(libs.map(async l => { try { l.rights = await c.rights(l); } catch (e) { l.rights = new C.Rights({ read: true }); } }));
    for (const l of libs) { const i = this.libs.findIndex(x => x.id === l.id); if (i >= 0) this.libs[i] = l; else this.libs.push(l); }
    const webs = await c.subwebs(webUrl);
    return { url: webUrl, libs: libs.map(l => this.libState(l)), webs, error };
  }
  async sitesAccessibles() { const c = this.need(); try { return (await c.searchSites(this.web)).filter(w => w.url.toLowerCase() !== this.web.toLowerCase()); } catch (e) { return []; } }
  /* diagnostic de la connexion et de la navigation (à copier pour l'assistance) */
  async diagnostic() {
    const c = this.need(); const out = [];
    const step = async (etape, fn) => { const t0 = Date.now(); try { const d = await fn(); out.push({ etape, ok: true, detail: d, ms: Date.now() - t0 }); return true; } catch (e) { out.push({ etape, ok: false, detail: String(e.message || e).replace(/\s+/g, ' ').slice(0, 400), ms: Date.now() - t0 }); return false; } };
    out.push({ etape: 'Version', ok: true, detail: `GestSP ${this.o.version} · site ${this.web} · méthode ${c.authUsed}` });
    await step('Utilisateur', async () => { const u = await c.currentUser(this.web); return `${u.title} (${u.login})${u.isSiteAdmin ? ' administrateur' : ''}`; });
    await step('Site', async () => { const w = await c.webInfo(this.web); return `${w.title} — ${w.url}`; });
    await step('Droits sur le site', async () => (await c.webRights(this.web)).label());
    await step('Listes du site (toutes)', async () => { const r = results0(await c.getJson('/_api/web/lists?$select=Title,BaseTemplate,BaseType,Hidden,ItemCount', this.web)); return `${r.length} liste(s) : ` + r.map(l => `${l.Title} [modèle ${l.BaseTemplate}${l.Hidden ? ', masquée' : ''}, ${l.ItemCount} él.]`).join(' · ').slice(0, 1500); });
    let libs = [];
    await step('Bibliothèques retenues par GestSP', async () => { libs = await c.libraries(this.web); return libs.map(l => `${l.title} (${l.rootUrl})`).join(' · ') || 'aucune'; });
    for (const l of libs.slice(0, 4)) {
      await step(`Droits « ${l.title} »`, async () => (await c.rights(l)).label());
      await step(`Contenu de « ${l.title} »`, async () => { const it = await c.listFolder(l, l.rootUrl); return `${it.filter(i => i.isFolder).length} dossier(s), ${it.filter(i => !i.isFolder).length} fichier(s) : ` + it.slice(0, 12).map(i => (i.isFolder ? '📁 ' : '') + i.name).join(', '); });
      await step(`Sous-dossiers de « ${l.title} » (arborescence)`, async () => { const f = await c.subfolders(l, l.rootUrl); return `${f.length} : ` + f.slice(0, 12).map(x => x.name).join(', '); });
    }
    await step('Sous-sites', async () => { const w = await c.subwebs(this.web); return `${w.length} : ` + w.map(x => `${x.title} (${x.url})`).join(' · ').slice(0, 1500); });
    await step('Sites accessibles (recherche)', async () => { const w = await c.searchSites(this.web); return `${w.length} : ` + w.slice(0, 30).map(x => x.url).join(' · ').slice(0, 1500); });
    this.log('Diagnostic', this.web, out.filter(x => !x.ok).length + ' étape(s) en erreur');
    return out;
  }
  async tree(libId, folderUrl) { const l = this.lib(libId); return this.need().subfolders(l, folderUrl || l.rootUrl); }
  async createFolder(libId, parent, name) {
    const l = this.lib(libId); if (!l.rights.add) throw new SPError("Vous n'avez pas le droit d'ajouter dans cette bibliothèque.", 403);
    const u = await this.need().createFolder(l, parent, name); this.index.delete(l.id); this.log('Nouveau dossier', u); return u;
  }
  async rename(libId, item, name) { const l = this.lib(libId); const u = await this.need().rename(l, item, name); this.index.delete(l.id); this.log('Renommage', item.url, '→ ' + u); return u; }
  async moveCopy(libId, items, destLibId, destFolder, copy = false) {
    const l = this.lib(libId), c = this.need(); const out = [];
    if (!copy) this.allow(l, 'delete');
    return this.run(copy ? 'Copie' : 'Déplacement', async t => {
      let i = 0;
      for (const it of items) {
        t.progress(i++, items.length, it.name);
        try {
          if (parentUrl(it.url).toLowerCase() === destFolder.replace(/\/$/, '').toLowerCase() && !copy) { out.push({ name: it.name, ok: true, url: it.url, from: it.url, same: true }); continue; }
          if (it.isFolder && (destFolder.toLowerCase() + '/').startsWith(it.url.toLowerCase() + '/')) throw new SPError(`Impossible de ${copy ? 'copier' : 'déplacer'} un dossier dans lui-même.`);
          const u = copy ? await c.copy(l, it, destFolder) : await c.move(l, it, destFolder); out.push({ name: it.name, ok: true, url: u, from: it.url, isFolder: !!it.isFolder }); this.log(copy ? 'Copie' : 'Déplacement', it.url, '→ ' + u); }
        catch (e) { out.push({ name: it.name, ok: false, error: first(e) }); this.log(copy ? 'Copie' : 'Déplacement', it.url, first(e), 'Erreur'); }
      }
      this.index.delete(l.id); if (destLibId) this.index.delete(destLibId);
      return out;
    });
  }
  async recycle(libId, items) {
    const l = this.lib(libId), c = this.need(); this.allow(l, 'delete');
    return this.run('Suppression', async t => {
      const out = []; let i = 0;
      for (const it of items) { t.progress(i++, items.length, it.name); try { await c.recycle(l, it); out.push({ name: it.name, ok: true }); this.log('Suppression (corbeille)', it.url); } catch (e) { out.push({ name: it.name, ok: false, error: first(e) }); this.log('Suppression', it.url, first(e), 'Erreur'); } }
      this.index.delete(l.id); return out;
    });
  }
  /* dépôt de fichiers locaux dans un ou plusieurs dossiers (dépôt multiple selon le profil) */
  async upload(libId, folders, files, { overwrite = false, metadata = null } = {}) {
    const l = this.lib(libId), c = this.need();
    if (!l.rights.add) throw new SPError("Vous n'avez pas le droit d'ajouter dans cette bibliothèque.", 403);
    if (folders.length > 1) this.allow(l, 'multi_deposit');
    const meta = Object.fromEntries(Object.entries(metadata || {}).filter(([, v]) => !(v === null || v === '' || (Array.isArray(v) && !v.length))));
    // dossiers du PC : déposés avec leur arborescence (fichiers temporaires exclus)
    const excl = (this.s.archive_exclude || []).concat([MANIFEST]); const list = [];
    const walk = async (dir, rel) => {
      for (const e of (await fsp.readdir(dir, { withFileTypes: true })).sort((a, b) => a.name.localeCompare(b.name, 'fr'))) {
        if (C.isExcluded(e.name, excl)) continue;
        if (e.isDirectory()) await walk(path.join(dir, e.name), rel + '/' + e.name); else if (e.isFile()) list.push({ f: path.join(dir, e.name), rel });
      }
    };
    for (const f of files) { const st = await fsp.stat(f).catch(() => null); if (st && st.isDirectory()) await walk(f, path.basename(f)); else list.push({ f, rel: '' }); }
    return this.run('Dépôt', async t => {
      const out = []; const total = folders.length * list.length; let n = 0; const cache = new Set();
      for (const folder of folders) for (const { f, rel } of list) {
        t.progress(n++, total, path.basename(f));
        try {
          const st = await fsp.stat(f); const src = await this.fileSource(f, st.size);
          const dest = rel ? await c.ensureFolderPath(l, folder, rel, cache) : folder;
          const item = await c.upload(l, dest, src, path.basename(f), { overwrite, progress: (d, tt) => this.notify('progress', { id: t.id, label: 'Dépôt', done: n - 1 + (tt ? d / tt : 0), total, detail: path.basename(f) }) });
          if (Object.keys(meta).length && item.id != null) await c.setFields(l, item.id, meta, this.kinds()).catch(e => { throw new SPError('fichier déposé, indicateurs non appliqués : ' + first(e)); });
          out.push({ name: (rel ? rel + '/' : '') + path.basename(f), folder, ok: true, url: item.url }); this.log('Dépôt', item.url, 'depuis ' + f);
        } catch (e) { if (e.cancelled) throw e; out.push({ name: (rel ? rel + '/' : '') + path.basename(f), folder, ok: false, error: first(e) }); this.log('Dépôt', f, first(e), 'Erreur'); }
      }
      this.index.delete(l.id); return out;
    });
  }
  async fileSource(f, size) {
    if (size <= SharePointClient.CHUNK_THRESHOLD) return fsp.readFile(f);
    return { size, read: async (off, len) => { const fh = await fsp.open(f, 'r'); try { const b = Buffer.alloc(len); const { bytesRead } = await fh.read(b, 0, len, off); return b.subarray(0, bytesRead); } finally { await fh.close(); } } };
  }
  async download(libId, items, destDir) {
    const l = this.lib(libId), c = this.need();
    return this.run('Téléchargement', async t => {
      const out = []; let i = 0;
      for (const it of items) {
        t.progress(i++, items.length, it.name);
        if (it.isFolder) { out.push(...(await this._downloadTree(l, it.url, path.join(destDir, safeLocal(it.name)), t))); continue; }
        try { const d = await c.download(l, it.url, path.join(destDir, safeLocal(it.name))); out.push({ name: it.name, ok: true, path: d }); }
        catch (e) { if (e.cancelled) throw e; out.push({ name: it.name, ok: false, error: first(e) }); }
      }
      this.log('Téléchargement', items.map(x => x.url).join(', '), '→ ' + destDir);
      return out;
    });
  }
  /* « Tout télécharger » : arborescence complète + fichier d'indicateurs (_gestsp_indicateurs.json) pour un réarchivage fidèle */
  async downloadAll(libId, folderUrl, destDir) {
    const l = this.lib(libId); this.allow(l, 'download_all');
    const name = folderUrl.replace(/\/$/, '').split('/').pop() || l.title;
    const dest = path.join(destDir, safeLocal(name));
    return this.run('Tout télécharger', async t => {
      const res = await this._downloadTree(l, folderUrl, dest, t, true);
      this.log('Tout télécharger', folderUrl, `${res.filter(r => r.ok).length} fichier(s) → ${dest}`);
      return { dest, files: res };
    });
  }
  async _downloadTree(l, folderUrl, dest, t, manifest = false) {
    const c = this.need(); const cols = (await this.existingColumns(l, true)).cols;   // indicateurs, relecteur, échéance, conservation
    const docs = await c.allDocuments(l, cols, { folderUrl });
    const base = folderUrl.replace(/\/$/, ''); const out = []; const man = {};
    await fsp.mkdir(dest, { recursive: true });
    let i = 0;
    for (const d of docs) {
      t.progress(i++, docs.length, d.name);
      const rel = d.url.slice(base.length + 1); const local = path.join(dest, ...rel.split('/').map(safeLocal));
      try { await c.download(l, d.url, local); out.push({ name: d.name, ok: true, path: local }); }
      catch (e) { if (e.cancelled) throw e; out.push({ name: d.name, ok: false, error: first(e) }); }
      const vals = {}; for (const k of cols) { const v = d[k]; if (!(v === null || v === undefined || v === '' || (Array.isArray(v) && !v.length))) vals[k] = v; }
      if (Object.keys(vals).length) man[rel] = vals;
    }
    if (manifest) await fsp.writeFile(path.join(dest, MANIFEST), JSON.stringify(man, null, 1));
    return out;
  }
  async openLocal(libId, item) {
    const l = this.lib(libId); const dir = path.join(os.tmpdir(), 'GestSP', String(Date.now()));
    return this.need().download(l, item.url, path.join(dir, safeLocal(item.name)));
  }
  async preview(libId, item) {
    const l = this.lib(libId); const ext = (item.name.split('.').pop() || '').toLowerCase();
    const kind = ['png', 'jpg', 'jpeg', 'gif', 'bmp', 'webp', 'svg'].includes(ext) ? 'image' : ext === 'pdf' ? 'pdf' : ['txt', 'md', 'csv', 'log', 'xml', 'json', 'ini', 'cfg', 'html', 'htm', 'js', 'py', 'bat', 'cmd'].includes(ext) ? 'text' : null;
    if (!kind) return { kind: null };
    const max = (+this.s.preview_max_mb || 20) * 1048576;
    if (item.size > max) return { kind: null, msg: 'Fichier trop volumineux pour l\'aperçu.' };
    const b = await this.need().readBytes(l, item.url, max);
    if (kind === 'text') return { kind, text: b.toString('utf8').slice(0, 200000) };
    return { kind, mime: kind === 'pdf' ? 'application/pdf' : ext === 'svg' ? 'image/svg+xml' : 'image/' + (ext === 'jpg' ? 'jpeg' : ext), base64: b.toString('base64') };
  }

  /* ------------------------------------------------------------------ indicateurs */
  async ensureColumns(libId) {
    const l = this.lib(libId); if (!l.rights.manage_lists) throw new SPError("Créer des colonnes demande le droit « Gérer les listes » (Modification ou Contrôle total).", 403);
    const s = this.settingsView();
    const tags = { name: s.tags_label, column: s.tags_column, kind: 'MultiChoice', choices: s.tags.map(t => t.name) };
    const extra = [{ name: 'Relecteur', column: s.workflow_reviewer_column, kind: 'Text' }, { name: 'Échéance', column: s.workflow_due_column, kind: 'DateTime' }, { name: "Conserver jusqu'au", column: s.retention_column, kind: 'DateTime' }];
    const created = await this.need().ensureIndicatorColumns(l, s.indicators.concat([tags], extra));
    await this.existingColumns(l, true); this.index.delete(l.id);
    if (created.length) this.log('Colonnes d\'indicateurs', l.title, created.join(', '));
    return created;
  }
  /* values : { colonne: valeur } ; tagsMode : 'replace' | 'add' | 'remove' pour la colonne des indicateurs de classement */
  async setIndicators(libId, items, values, { tagsMode = 'replace', learn = true } = {}) {
    const l = this.lib(libId), c = this.need(); this.allow(l, 'indicators');
    const s = this.settingsView(); const kinds = this.kinds(); let ex = await this.existingColumns(l);
    if (Object.keys(values).some(k => !ex.cols.includes(k))) ex = await this.existingColumns(l, true);   // colonnes créées depuis un autre poste
    const missing = Object.keys(values).filter(k => !ex.cols.includes(k));
    if (missing.length) throw new SPError(`Colonnes absentes de « ${l.title} » : ${missing.join(', ')}. Utilisez « Créer les colonnes ».`);
    return this.run('Indicateurs', async t => {
      const out = []; let i = 0;
      for (const it of items) {
        t.progress(i++, items.length, it.name);
        const v = Object.assign({}, values);
        if (s.tags_column in v && tagsMode !== 'replace') {
          const cur = C.asList((it.meta || {})[s.tags_column]); const chg = C.asList(v[s.tags_column]);
          v[s.tags_column] = tagsMode === 'add' ? [...new Set(cur.concat(chg))] : cur.filter(x => !chg.includes(x));
        }
        try {
          if (it.id == null) throw new SPError('identifiant inconnu');
          await c.setFields(l, it.id, v, kinds); out.push({ name: it.name, ok: true });
          if (learn && this.s.learning && C.asList(v[s.tags_column]).length) this.learner.learn(C.tokens(it.name, parentUrl(it.url)), C.asList(v[s.tags_column]));
          this.log('Indicateurs', it.url, Object.entries(v).map(([k, x]) => `${k}=${C.asList(x).join('; ')}`).join(' · '));
        } catch (e) { out.push({ name: it.name, ok: false, error: first(e) }); this.log('Indicateurs', it.url, first(e), 'Erreur'); }
      }
      this.saveLearner(); this.index.delete(l.id);
      return out;
    });
  }
  saveLearner() { try { fs.writeFileSync(path.join(this.dataDir, 'apprentissage.json'), JSON.stringify(this.learner)); } catch (e) {} }
  suggest(items) {
    const s = this.settingsView();
    return items.map(it => {
      const kw = C.suggestTags(it.name, parentUrl(it.url || ''), s.tags);
      const ap = this.s.learning ? this.learner.suggest(C.tokens(it.name, parentUrl(it.url || ''))) : [];
      return { url: it.url, name: it.name, tags: [...new Set(kw.concat(ap))].filter(x => s.tags.some(t => t.name === x)), learned: ap.filter(x => !kw.includes(x)) };
    });
  }

  /* ------------------------------------------------------------------ versions */
  async versions(libId, url) { return this.need().versions(this.lib(libId), url); }
  async versionDownload(libId, v, dest) { return this.need().downloadVersion(this.lib(libId), v, dest); }
  async versionRestore(libId, url, label) { const l = this.lib(libId); this.allow(l, 'versions'); await this.need().restoreVersion(l, url, label); this.log('Restauration de version', url, label); }
  async checkout(libId, url) { const l = this.lib(libId); this.allow(l, 'versions'); await this.need().checkout(l, url); this.log('Extraction', url); }
  async checkin(libId, url, comment, major = true) { const l = this.lib(libId); await this.need().checkin(l, url, comment, major); this.log('Archivage (version)', url, comment); }
  async undoCheckout(libId, url) { const l = this.lib(libId); await this.need().undoCheckout(l, url); this.log('Abandon de l\'extraction', url); }

  /* ------------------------------------------------------------------ archivage PC -> SharePoint */
  async archiveScan(root, { pattern, extra = {} } = {}) {
    const s = this.s; const excl = (s.archive_exclude || []).concat([MANIFEST]); const done = s.archive_local_done_folder;
    const maxB = (+s.archive_max_mb || 250) * 1048576; const ops = [];
    const vals0 = Object.assign({ utilisateur: this.client && this.client.user ? this.client.user.title : os.userInfo().username, projet: '' }, extra);
    const walk = async (dir, rel) => {
      let ents; try { ents = await fsp.readdir(dir, { withFileTypes: true }); } catch (e) { return; }
      ents.sort((a, b) => a.name.localeCompare(b.name, 'fr'));
      for (const e of ents) {
        if (C.isExcluded(e.name, excl)) continue;
        const p = path.join(dir, e.name);
        if (e.isDirectory()) { if (e.name !== done) await walk(p, rel ? rel + '/' + e.name : e.name); continue; }
        if (!e.isFile()) continue;
        let st; try { st = await fsp.stat(p); } catch (x) { continue; }
        const v = Object.assign({}, vals0, C.dateValues(st.mtime), { arborescence: rel, type: C.docType(path.extname(e.name), s.types), extension: path.extname(e.name).slice(1).toUpperCase() || 'Sans', dossier_source: path.basename(root) });
        const op = { src: p, relSrc: rel ? rel + '/' + e.name : e.name, rel: C.render(pattern || s.archive_pattern || '{arborescence}', v), name: sanitizeName(e.name), size: st.size, action: 'envoyer', detail: '', dest: '', done: false };
        if (st.size > maxB) { op.action = 'erreur'; op.detail = `trop volumineux (> ${s.archive_max_mb} Mo)`; }
        ops.push(op);
      }
    };
    await walk(root, '');
    return ops;
  }
  async archivePlan(libId, baseUrl, ops, mode) {
    const l = this.lib(libId), c = this.need();
    return this.run('Analyse avant archivage', async t => {
      const listing = {}; const folders = [...new Set(ops.map(o => o.rel))].sort(); let i = 0;
      for (const rel of folders) {
        t.progress(i++, folders.length, rel || '/');
        const url = baseUrl.replace(/\/$/, '') + (rel ? '/' + rel : '');
        try { listing[rel] = new Map((await c.listFolder(l, url)).filter(x => !x.isFolder).map(x => [x.name.toLowerCase(), x.size])); }
        catch (e) { if (e.status === 404) listing[rel] = null; else throw e; }
      }
      return C.planConflicts(ops, listing, mode || this.s.archive_conflict, baseUrl, +this.s.max_path_length || 400);
    });
  }
  async archiveRun(libId, baseUrl, root, ops, { metadata = null, manifest = null, after = null } = {}) {
    const l = this.lib(libId), c = this.need(); this.allow(l, 'archive');
    const kinds = this.kinds(); const s = this.s; after = after || s.archive_after;
    const meta = Object.fromEntries(Object.entries(metadata || {}).filter(([, v]) => !(v === null || v === '' || (Array.isArray(v) && !v.length))));
    if (!manifest) { try { manifest = JSON.parse(await fsp.readFile(path.join(root, MANIFEST), 'utf8')); } catch (e) { manifest = null; } }
    const cols = manifest || Object.keys(meta).length ? (await this.existingColumns(l, true)).cols : [];
    const rep = { ops, sent: 0, skipped: 0, errors: 0, bytes: 0, simulated: false };
    return this.run('Archivage', async t => {
      const cache = new Set(); const todo = ops.filter(o => ['envoyer', 'remplacer', 'renommer'].includes(o.action)); let i = 0, metaOk = true;
      try {
        for (const o of todo) {
          t.progress(i++, todo.length, o.name);
          try {
            const folder = await c.ensureFolderPath(l, baseUrl, o.rel, cache);
            const item = await c.upload(l, folder, await this.fileSource(o.src, o.size), o.name, { overwrite: o.action === 'remplacer' });
            o.dest = item.url || folder + '/' + o.name;
            const vals = Object.assign({}, (manifest && manifest[o.relSrc]) || {}, meta);
            for (const k of Object.keys(vals)) if (!cols.includes(k)) delete vals[k];
            if (Object.keys(vals).length && metaOk && item.id != null) {
              try { await c.setFields(l, item.id, vals, kinds); } catch (e) { metaOk = false; o.detail = (o.detail ? o.detail + ' ; ' : '') + 'indicateurs non appliqués : ' + first(e); }
            }
            o.done = true; rep.sent++; rep.bytes += o.size;
            this.log('Archivage', o.dest, 'depuis ' + o.src);
            if (after === 'move_local') { const tgt = path.join(root, s.archive_local_done_folder, ...o.relSrc.split('/')); await fsp.mkdir(path.dirname(tgt), { recursive: true }); await fsp.rename(o.src, tgt).catch(async () => { await fsp.copyFile(o.src, tgt); await fsp.unlink(o.src); }); }
            else if (after === 'recycle_local' && this.o.trash) { if (!(await this.o.trash(o.src).then(() => true, () => false))) o.detail = (o.detail ? o.detail + ' ; ' : '') + 'corbeille Windows indisponible : fichier conservé'; }
          } catch (e) { if (e.cancelled) throw e; o.action = 'erreur'; o.detail = first(e); this.log('Archivage', o.src, first(e), 'Erreur'); }
        }
      } catch (e) { if (!e.cancelled) throw e; rep.cancelled = true; }
      rep.skipped = ops.filter(o => o.action.startsWith('ignorer')).length; rep.errors = ops.filter(o => o.action === 'erreur').length;
      rep.report = await this.writeArchiveReport(rep);
      this.index.delete(l.id);
      return rep;
    });
  }
  async writeArchiveReport(rep, simulated = false) {
    const dir = path.join(this.dataDir, 'rapports'); await fsp.mkdir(dir, { recursive: true });
    const f = path.join(dir, `archivage_${stamp()}${simulated ? '_simulation' : ''}.csv`);
    await fsp.writeFile(f, C.toCsv(['Action', 'Fichier local', 'Taille (octets)', 'Destination SharePoint', 'Détail', 'Fait'], rep.ops.map(o => [o.action, o.src, o.size, o.dest, o.detail, o.done ? 'oui' : 'non'])));
    return f;
  }
  structurePreview(lines, values) { return C.structurePreview(lines || this.s.archive_structure, Object.assign(C.dateValues(new Date()), values || {})); }
  async structureCreate(libId, baseUrl, paths) {
    const l = this.lib(libId), c = this.need(); this.allow(l, 'archive');
    return this.run('Structure d\'archivage', async t => {
      const created = [], cache = new Set(); let i = 0;
      for (const p of paths) { t.progress(i++, paths.length, p); const target = baseUrl.replace(/\/$/, '') + '/' + p; const ex = await c.exists(l, target, true); await c.ensureFolderPath(l, baseUrl, p, cache); if (!ex) created.push(target); }
      if (created.length) this.log('Structure d\'archivage', baseUrl, `${created.length} dossier(s) créé(s)`);
      this.index.delete(l.id);
      return created;
    });
  }
  /* Effacer un dossier et recommencer l'archivage : sauvegarde locale complète (+ indicateurs), corbeille, réarchivage */
  async rearchive(libId, folderUrl, { source = null } = {}) {
    const l = this.lib(libId), c = this.need(); this.allow(l, 'rearchive');
    const root = this.s.backup_root || path.join(os.homedir(), 'Documents', 'GestSP - Sauvegardes');
    const name = folderUrl.split('/').pop();
    const backup = path.join(root, `${safeLocal(name)}_${stamp()}`);
    await this.run('Sauvegarde avant réarchivage', async t => { await this._downloadTree(l, folderUrl, backup, t, true); });
    const docs = await c.allDocuments(l, [], { folderUrl });
    const saved = await countFiles(backup);
    if (saved < docs.length) throw new SPError(`Sauvegarde incomplète (${saved}/${docs.length}) : le dossier n'a pas été effacé. Sauvegarde : ${backup}`);
    await c.recycle(l, { name, url: folderUrl, isFolder: true });
    this.log('Réarchivage', folderUrl, `dossier mis à la corbeille, sauvegarde : ${backup}`);
    await c.createFolder(l, parentUrl(folderUrl), name);
    const src = source || backup;
    const ops = await this.archiveScan(src, { pattern: '{arborescence}' });
    await this.archivePlan(libId, folderUrl, ops, 'overwrite');
    let manifest = null; try { manifest = JSON.parse(await fsp.readFile(path.join(backup, MANIFEST), 'utf8')); } catch (e) {}
    const rep = await this.archiveRun(libId, folderUrl, src, ops, { manifest, after: 'nothing' });
    return Object.assign(rep, { backup });
  }

  /* ------------------------------------------------------------------ suivi / recherche */
  async docs(libId, { refresh = false, folderUrl = null } = {}) {
    const l = this.lib(libId);
    if (refresh || !this.index.has(l.id)) {
      const extra = (await this.existingColumns(l, refresh)).cols;
      const rows = await this.run(`Lecture de « ${l.title} »`, t => this.need().allDocuments(l, extra, { progress: (d, n) => t.progress(d, n) }));
      for (const r of rows) { r.lib = l.id; r.libTitle = l.title; }
      this.index.set(l.id, { at: Date.now(), rows, cols: extra });
    }
    const ix = this.index.get(l.id);
    const p = folderUrl ? folderUrl.toLowerCase().replace(/\/$/, '') + '/' : null;
    return { rows: p ? ix.rows.filter(r => (r.url.toLowerCase()).startsWith(p)) : ix.rows, cols: ix.cols, at: ix.at };
  }
  async tracking(libId, opts = {}) { const d = await this.docs(libId, opts); const s = this.settingsView(); const kt = C.keepUntil; for (const r of d.rows) r._keep = r[s.retention_column] || kt(r, s.retention, s.retention_default_years, s.retention_base, (C.typeIndicator(s) || {}).column, s.tags_column); return d; }
  async searchLocal(libIds, query, filters = {}, { folderUrl = null, refresh = false } = {}) {
    const s = this.settingsView(); const out = []; const cols = this.indicatorColumns();
    for (const id of libIds) {
      const l = this.lib(id); this.allow(l, 'search');
      const d = await this.docs(id, { refresh, folderUrl: folderUrl && folderUrl.toLowerCase().startsWith(l.rootUrl.toLowerCase()) ? folderUrl : null });
      out.push(...C.filterRows(d.rows, query, cols, s.tags_column, filters));
    }
    return out;
  }
  async searchServer(text, folderUrl = null) { const r = await this.need().search(this.web, text, folderUrl); return r.map(x => Object.assign(x, { lib: (this.libs.find(l => x.url.toLowerCase().startsWith(l.rootUrl.toLowerCase() + '/')) || {}).id })); }
  async exportRows(file, title, headers, rows) {
    const data = file.toLowerCase().endsWith('.csv') ? C.toCsv(headers, rows) : C.toXlsx(title, headers, rows);
    await fsp.writeFile(file, data); this.log('Export', file, `${rows.length} ligne(s)`); return file;
  }

  /* ------------------------------------------------------------------ droits */
  async access(libId, itemId = null) {
    const l = this.lib(libId), c = this.need(); this.allow(l, 'rights_view');
    const [unique, assignments, roles] = await Promise.all([c.hasUniquePermissions(l, itemId), c.roleAssignments(l, itemId), c.roleDefinitions(l.webUrl)]);
    return { unique, assignments, roles, canManage: C.allowed('rights_manage', l.rights, this.pf()) };
  }
  async rightsChange(libId, itemId, op, a = {}) {
    const l = this.lib(libId), c = this.need(); this.allow(l, 'rights_manage');
    const what = itemId ? `élément ${itemId} de ${l.title}` : l.title;
    if (op === 'break') await c.breakInheritance(l, itemId, a.copy !== false);
    else if (op === 'reset') await c.resetInheritance(l, itemId);
    else if (op === 'grant') { let pid = a.principalId; if (!pid && a.login) pid = (await c.ensureUser(this.web, a.login)).id; if (!(await c.hasUniquePermissions(l, itemId))) await c.breakInheritance(l, itemId, true); await c.addRole(l, itemId, pid, a.roleId); }
    else if (op === 'revoke') await c.removeRole(l, itemId, a.principalId, a.roleId ?? null);
    else throw new SPError('opération inconnue');
    this.log('Droits', what, `${op} ${JSON.stringify(a)}`);
    return this.access(libId, itemId);
  }
  async people() {
    const c = this.need(); if (!C.allowed('rights_view', this.webRights, this.pf()) && !this.libs.some(l => C.allowed('rights_view', l.rights, this.pf()))) throw new SPError('Fonction non autorisée pour votre profil : voir les droits.', 403);
    const [users, groups, ra] = await Promise.all([c.siteUsers(this.web), c.siteGroups(this.web), c.webRoleAssignments(this.web).catch(() => [])]);
    const members = new Map(); await Promise.all(groups.map(async g => { try { members.set(g.id, await c.groupMembers(this.web, g.id)); } catch (e) { members.set(g.id, []); } }));
    const roleOf = new Map(ra.map(a => [a.principal.id, a.roles.map(r => r.name)]));
    const people = users.map(u => {
      const gs = groups.filter(g => (members.get(g.id) || []).some(m => m.id === u.id));
      const via = gs.filter(g => roleOf.has(g.id)).map(g => ({ group: g.title, roles: roleOf.get(g.id) }));
      const direct = roleOf.get(u.id) || [];
      return Object.assign({}, u, { groups: gs.map(g => g.title), direct, via, levels: [...new Set(direct.concat(...via.map(v => v.roles)))] });
    });
    return { people, groups: groups.map(g => Object.assign({}, g, { roles: roleOf.get(g.id) || [], members: (members.get(g.id) || []).length })) };
  }
  async userAccess(login) {
    const c = this.need(); const out = [];
    for (const l of this.libs) {
      try { const r = await c.userRights(this.web, login, l); out.push({ lib: l.title, rights: r.toJSON() }); } catch (e) { out.push({ lib: l.title, error: first(e) }); }
    }
    return out;
  }
  async uniqueItems(libId) { const l = this.lib(libId); this.allow(l, 'rights_view'); return this.run('Recherche des autorisations propres', t => this.need().uniqueItems(l, (d, n) => t.progress(d, n))); }
  async groupMembers(gid) { return this.need().groupMembers(this.web, gid); }
  async groupChange(op, gid, a) {
    const c = this.need(); if (!this.webRights.manage_permissions) throw new SPError('Réservé au profil Contrôle total.', 403);
    if (op === 'add') await c.addToGroup(this.web, gid, a.login); else await c.removeFromGroup(this.web, gid, a.userId);
    this.log('Groupe', String(gid), `${op} ${a.login || a.userId}`); return this.groupMembers(gid);
  }
  async findPrincipals(text) { return this.need().findPrincipals(this.web, text); }

  /* ------------------------------------------------------------------ diffusion */
  async diffuse({ libId, items, to = [], cc = [], subject, body, mode = 'liens', grantRead = false, setStatus = '' }) {
    const l = this.lib(libId), c = this.need(); this.allow(l, 'diffusion'); const s = this.settingsView(); const notes = [];
    const files = items.filter(i => !i.isFolder);
    if (grantRead) {
      try {
        const read = (await c.roleDefinitions(l.webUrl)).find(r => ['lecture', 'read'].includes(r.name.toLowerCase()));
        if (!read) throw new SPError('niveau « Lecture » introuvable');
        if (!C.allowed('rights_manage', l.rights, this.pf())) throw new SPError('votre profil ne permet pas de modifier les droits');
        for (const mail of to.concat(cc)) {
          const p = (await c.findPrincipals(l.webUrl, mail)).find(x => x.email.toLowerCase() === mail.toLowerCase());
          if (!p) { notes.push(`${mail} n'est pas un utilisateur du site : droits non attribués.`); continue; }
          for (const it of items) { if (it.id == null) continue; if (!(await c.hasUniquePermissions(l, it.id))) await c.breakInheritance(l, it.id, true); await c.addRole(l, it.id, p.id, read.id); }
          this.log('Droits', items.map(i => i.name).join(', '), `Lecture accordée à ${mail}`);
        }
      } catch (e) { notes.push('Attribution des droits impossible : ' + first(e)); }
    }
    const links = items.map(i => `${i.name} : ${c.absUrl(i.url)}`);
    const subj = C.diffusionText(subject || s.diffusion_subject, links, items), text = C.diffusionText(body || s.diffusion_body, links, items);
    const attachments = [];
    if (mode === 'pieces_jointes') {
      let size = 0;
      for (const it of files) { const b = await c.readBytes(l, it.url, 25 * 1048576); size += b.length; attachments.push({ name: it.name, data: b }); }
      if (size > 20 * 1048576) notes.push(`Pièces jointes volumineuses (${Math.round(size / 1048576)} Mo) : la messagerie peut refuser l'envoi, préférez les liens.`);
    }
    const dir = path.join(os.tmpdir(), 'GestSP'); await fsp.mkdir(dir, { recursive: true });
    const eml = path.join(dir, `Diffusion_${stamp()}.eml`);
    await fsp.writeFile(eml, C.emlDraft({ to, cc, subject: subj, body: text, attachments }));
    const status = setStatus && C.statusIndicator(s);
    if (status) { for (const it of files) { if (it.id == null) continue; try { await c.setFields(l, it.id, { [status.column]: setStatus }, { [status.column]: 'Choice' }); } catch (e) { notes.push(`Statut non modifié pour ${it.name} : ${first(e)}`); } } }
    this.log('Diffusion', items.map(i => i.url).join(', '), `à ${to.concat(cc).join(', ')} (${mode === 'pieces_jointes' ? 'pièces jointes' : 'liens'})`);
    this.index.delete(l.id);
    return { eml, mailto: C.mailtoUrl({ to, cc, subject: subj, body: text.length > 1500 ? text.slice(0, 1500) + '…' : text }), notes, subject: subj, body: text, links };
  }

  /* ------------------------------------------------------------------ validation */
  async requestReview(libId, items, reviewer, due) {
    const l = this.lib(libId), c = this.need(); this.allow(l, 'validation'); const s = this.settingsView(); const st = C.statusIndicator(s);
    if (!st) throw new SPError('Aucun indicateur « Statut » n\'est défini (Paramètres › Indicateurs).');
    const ex = (await this.existingColumns(l)).cols; for (const col of [st.column, s.workflow_reviewer_column]) if (!ex.includes(col)) throw new SPError(`Colonne ${col} absente : utilisez « Créer les colonnes » dans « ${l.title} ».`);
    const values = { [st.column]: s.workflow_status_review, [s.workflow_reviewer_column]: C.reviewerValue(reviewer) };
    if (due && ex.includes(s.workflow_due_column)) values[s.workflow_due_column] = due;
    for (const it of items) { await c.setFields(l, it.id, values, this.kinds()); this.log('Validation', it.url, `relecture demandée à ${reviewer.title}${due ? ', échéance ' + due : ''}`); }
    this.index.delete(l.id); return items.length;
  }
  async decide(libId, item, approved, comment = '') {
    const l = this.lib(libId), c = this.need(); this.allow(l, 'approve'); const s = this.settingsView(); const st = C.statusIndicator(s);
    const me = c.user ? c.user.title : '';
    if (approved && item.checkedOutBy) {
      if (item.checkedOutBy === me && s.workflow_checkin_major) await c.checkin(l, item.url, ('Validé : ' + comment).replace(/[ :]+$/, ''), true);
      else throw new SPError(`Le document est extrait par ${item.checkedOutBy} : il doit être archivé avant validation.`);
    }
    await c.setFields(l, item.id, { [st.column]: approved ? s.workflow_status_ok : s.workflow_status_rejected }, { [st.column]: 'Choice' });
    this.log('Validation', item.url, (approved ? 'validé' : 'refusé') + (comment ? ' : ' + comment : ''));
    this.index.delete(l.id); return true;
  }
  async pending({ mine = true, refresh = true } = {}) {
    const s = this.settingsView(); const st = C.statusIndicator(s); if (!st) return [];
    const out = [];
    for (const l of this.libs) {
      if (!l.rights.read) continue;
      const ex = (await this.existingColumns(l)).cols; if (!ex.includes(st.column)) continue;
      const d = await this.docs(l.id, { refresh });
      for (const r of d.rows) if (r[st.column] === s.workflow_status_review && (!mine || C.isReviewer(r[s.workflow_reviewer_column], this.client.user))) out.push(Object.assign({}, r, { reviewer: r[s.workflow_reviewer_column] || '', due: r[s.workflow_due_column] || null }));
    }
    return out;
  }

  /* ------------------------------------------------------------------ conservation */
  async retentionApply(libId, { onlyEmpty = true } = {}) {
    const l = this.lib(libId), c = this.need(); this.allow(l, 'retention'); const s = this.settingsView();
    const ex = (await this.existingColumns(l)).cols; if (!ex.includes(s.retention_column)) throw new SPError(`Colonne ${s.retention_column} absente : utilisez « Créer les colonnes ».`);
    const d = await this.docs(libId, { refresh: true }); const typeCol = (C.typeIndicator(s) || {}).column;
    return this.run('Dates de conservation', async t => {
      let n = 0, i = 0;
      for (const r of d.rows) {
        t.progress(i++, d.rows.length, r.name);
        if (onlyEmpty && r[s.retention_column]) continue;
        const k = C.keepUntil(r, s.retention, s.retention_default_years, s.retention_base, typeCol, s.tags_column);
        if (!k || String(r[s.retention_column] || '').slice(0, 10) === k) continue;
        await c.setFields(l, r.id, { [s.retention_column]: k }, { [s.retention_column]: 'DateTime' }); n++;
      }
      this.log('Conservation', l.title, `${n} date(s) posée(s)`); this.index.delete(l.id); return n;
    });
  }
  async expiredDocs(libId) {
    const d = await this.tracking(libId);
    const today = new Date().toISOString().slice(0, 10);
    return d.rows.filter(r => r._keep && String(r._keep).slice(0, 10) < today);
  }

  /* ------------------------------------------------------------------ alertes */
  async watchCheck() {
    if (!this.client) return [];
    const ws = this.s.watches || []; const out = []; let changed = false;
    for (const w of ws) {
      const l = this.libs.find(x => x.id === w.lib_id); if (!l) continue;
      const since = w.last || new Date(Date.now() - 864e5).toISOString();
      try {
        const rows = (await this.client.modifiedSince(l, since, [], w.url)).filter(r => r.modifiedBy !== (this.client.user || {}).title);
        if (rows.length) out.push({ watch: w, rows });
        w.last = new Date().toISOString(); changed = true;
      } catch (e) { /* hors connexion : on réessaiera */ }
    }
    if (changed) this.o.saveSettings({ watches: ws });
    return out;
  }

  /* ------------------------------------------------------------------ tableau de bord */
  async dashboard(libId) {
    const l = this.lib(libId); this.allow(l, 'dashboard'); const s = this.settingsView();
    const d = await this.tracking(libId); const rows = d.rows; const st = C.statusIndicator(s), ty = C.typeIndicator(s);
    const count = (key) => { const m = {}; for (const r of rows) for (const v of (C.asList(r[key]).length ? C.asList(r[key]) : ['(vide)'])) m[v] = (m[v] || 0) + 1; return Object.entries(m).sort((a, b) => b[1] - a[1]); };
    const months = {}; const now = new Date(); for (let i = 11; i >= 0; i--) { const x = new Date(now.getFullYear(), now.getMonth() - i, 1); months[`${x.getFullYear()}-${String(x.getMonth() + 1).padStart(2, '0')}`] = 0; }
    for (const r of rows) { const k = String(r.modified || '').slice(0, 7); if (k in months) months[k]++; }
    const today = now.toISOString().slice(0, 10);
    const authors = {}; for (const r of rows) authors[r.modifiedBy || '?'] = (authors[r.modifiedBy || '?'] || 0) + 1;
    return {
      lib: l.title, total: rows.length, size: rows.reduce((n, r) => n + (r.size || 0), 0),
      status: st && d.cols.includes(st.column) ? count(st.column) : [], types: ty && d.cols.includes(ty.column) ? count(ty.column) : [], tags: d.cols.includes(s.tags_column) ? count(s.tags_column) : [],
      months: Object.entries(months), authors: Object.entries(authors).sort((a, b) => b[1] - a[1]).slice(0, 8),
      checkedOut: rows.filter(r => r.checkedOutBy).map(r => ({ name: r.name, url: r.url, by: r.checkedOutBy })),
      review: st ? rows.filter(r => r[st.column] === s.workflow_status_review).length : 0,
      overdue: rows.filter(r => r[s.workflow_due_column] && String(r[s.workflow_due_column]).slice(0, 10) < today && st && r[st.column] === s.workflow_status_review).length,
      expired: rows.filter(r => r._keep && String(r._keep).slice(0, 10) < today).length,
      untagged: d.cols.includes(s.tags_column) ? rows.filter(r => !C.asList(r[s.tags_column]).length).length : null,
      unique: rows.filter(r => r.unique).length,
    };
  }
}
const results0 = d => { d = d && d.d !== undefined ? d.d : d; return d && d.results ? d.results : d; };
async function countFiles(dir) { let n = 0; for (const e of await fsp.readdir(dir, { withFileTypes: true })) { if (e.isDirectory()) n += await countFiles(path.join(dir, e.name)); else if (e.name !== MANIFEST) n++; } return n; }

module.exports = { Service, Cancelled, MANIFEST, CONFIG_LIST, JOURNAL_LIST };
