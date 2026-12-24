'use strict';
/* GestSP 3 — processus principal (Electron).
   Même principe que SPRE Terrain et CNC Studio : GestSP.exe est l'electron.exe OFFICIEL non modifié ;
   tout le code est dans resources\app.asar (seul fichier remplacé par les mises à jour, signé Ed25519) ;
   les données sont dans GestSP_donnees, à côté du programme (ou dans le profil si le dossier est protégé). */
const { app, BrowserWindow, ipcMain, protocol, net, dialog, shell, Menu, screen, session, safeStorage, Notification } = require('electron');
if (!app.requestSingleInstanceLock()) { app.exit(0); process.exit(0); }
const path = require('path');
const fs = require('fs');
const os = require('os');
const { pathToFileURL } = require('url');
const maj = require('./updater');
const C = require('./core');
const { Service } = require('./service');
const { electronTransport } = require('./transport');
const { MockSharePoint } = require('./mocksp');

const NOM = 'GestSP';
const ROOT = path.join(__dirname, '..');
const UI = path.join(ROOT, 'renderer');
const AIDE = path.join(ROOT, 'aide');
const PARTITION = 'persist:gestsp';

/* ---------- données : à côté du programme si possible, sinon profil utilisateur ---------- */
function pickDataDir() {
  if (process.env.GESTSP_DATA_DIR) return process.env.GESTSP_DATA_DIR;
  if (app.isPackaged) {
    const d = path.join(path.dirname(process.execPath), 'GestSP_donnees');
    try { fs.mkdirSync(d, { recursive: true }); const t = path.join(d, '.ecriture'); fs.writeFileSync(t, 'ok'); fs.unlinkSync(t); return d; } catch (e) { /* dossier protégé */ }
  }
  return path.join(app.getPath('userData'), 'donnees');
}
const DATA_DIR = pickDataDir();
fs.mkdirSync(DATA_DIR, { recursive: true });
app.setPath('userData', path.join(DATA_DIR, 'profil'));   // cookies et cache de la session SharePoint avec les données
const CONFIG_FILE = path.join(DATA_DIR, 'config.json');
const SECRET_FILE = path.join(DATA_DIR, 'secret.bin');
const LOG_FILE = path.join(DATA_DIR, 'journal.log');
let saved = {};
try { saved = JSON.parse(fs.readFileSync(CONFIG_FILE, 'utf8')); } catch (e) { /* première ouverture */ }
const SETTINGS = C.mergeSettings(saved);
function writeAtomic(f, data) { const tmp = f + '.tmp'; fs.writeFileSync(tmp, data); fs.renameSync(tmp, f); }
function saveSettings(patch) {
  if (patch) for (const [k, v] of Object.entries(patch)) if (k in C.DEFAULT_SETTINGS) SETTINGS[k] = v;
  try { if (fs.existsSync(CONFIG_FILE)) fs.copyFileSync(CONFIG_FILE, CONFIG_FILE + '.bak'); writeAtomic(CONFIG_FILE, JSON.stringify(SETTINGS, null, 2)); } catch (e) { log('Enregistrement des réglages impossible : ' + e.message); }
}

let win = null;
function send(ch, payload) { if (win && !win.isDestroyed()) win.webContents.send(ch, payload); }
function log(msg) {
  const line = new Date().toLocaleString('fr-FR') + ' · ' + msg;
  try { if (fs.existsSync(LOG_FILE) && fs.statSync(LOG_FILE).size > 2 * 1048576) fs.renameSync(LOG_FILE, LOG_FILE + '.1'); fs.appendFileSync(LOG_FILE, line + os.EOL); } catch (e) {}
  send('log', line);
}

/* ---------- mot de passe : chiffré par Windows (DPAPI, via safeStorage), jamais en clair ---------- */
function secretSave(user, password) {
  try {
    if (!password) { fs.rmSync(SECRET_FILE, { force: true }); return true; }
    if (!safeStorage.isEncryptionAvailable()) return false;
    fs.writeFileSync(SECRET_FILE, safeStorage.encryptString(JSON.stringify({ user, password, site: SETTINGS.site_url }))); return true;
  } catch (e) { return false; }
}
function secretLoad() { try { return JSON.parse(safeStorage.decryptString(fs.readFileSync(SECRET_FILE))); } catch (e) { return null; } }

/* ---------- service GestSP ---------- */
let ses = null, demo = null;
const svc = new Service({
  dataDir: DATA_DIR, settings: SETTINGS, saveSettings, version: app.getVersion(),
  transport: () => electronTransport(ses), notify: (ch, d) => send(ch, d), trash: f => shell.trashItem(f),
});
const SVC = ['state', 'disconnect', 'list', 'tree', 'webContent', 'sitesAccessibles', 'diagnostic', 'createFolder', 'rename', 'moveCopy', 'recycle', 'upload', 'download', 'downloadAll', 'preview', 'ensureColumns', 'setIndicators', 'suggest',
  'versions', 'versionDownload', 'versionRestore', 'checkout', 'checkin', 'undoCheckout', 'archiveScan', 'archivePlan', 'archiveRun', 'structurePreview', 'structureCreate', 'rearchive',
  'docs', 'tracking', 'searchLocal', 'searchServer', 'access', 'rightsChange', 'people', 'userAccess', 'uniqueItems', 'groupMembers', 'groupChange', 'findPrincipals',
  'requestReview', 'decide', 'pending', 'retentionApply', 'expiredDocs', 'dashboard', 'journal', 'sharedSetup', 'sharedSave', 'cancel', 'settingsView'];

/* ---------- protocole app:// (interface et aide) ---------- */
protocol.registerSchemesAsPrivileged([{ scheme: 'app', privileges: { standard: true, secure: true, supportFetchAPI: true, corsEnabled: true, stream: true } }]);
const inside = (base, p) => { const r = path.relative(base, p); return r && !r.startsWith('..') && !path.isAbsolute(r); };
function registerProtocol() {
  protocol.handle('app', async (req) => {
    const u = new URL(req.url), rel = decodeURIComponent(u.pathname).replace(/^\/+/, '');
    const base = u.host === 'ui' ? UI : u.host === 'aide' ? path.join(AIDE, 'html') : null;
    if (!base) return new Response('', { status: 404 });
    const f = path.join(base, rel || 'index.html');
    if (!inside(base, f) || !fs.existsSync(f)) return new Response('Introuvable', { status: 404 });
    return net.fetch(pathToFileURL(f).toString());
  });
}

/* ---------- fenêtre ---------- */
function createWindow() {
  const { width, height } = screen.getPrimaryDisplay().workAreaSize;
  win = new BrowserWindow({
    width: Math.min(1500, width), height: Math.min(950, height), minWidth: 1050, minHeight: 640,
    title: NOM, backgroundColor: '#f4f6fa', show: false, autoHideMenuBar: true, icon: path.join(UI, 'img', 'icon.png'),
    webPreferences: { preload: path.join(__dirname, 'preload.js'), contextIsolation: true, sandbox: true, spellcheck: true, plugins: true },   // plugins : lecteur PDF intégré (aperçu)
  });
  Menu.setApplicationMenu(null);
  win.once('ready-to-show', () => { if (!process.env.GESTSP_TEST) win.maximize(); win.show(); });
  win.webContents.setWindowOpenHandler(({ url }) => { if (/^https?:/.test(url)) shell.openExternal(url); return { action: 'deny' }; });
  win.webContents.on('will-navigate', (e, url) => { if (!url.startsWith('app://')) e.preventDefault(); });
  win.webContents.on('before-input-event', (e, i) => { if (i.type === 'keyDown' && i.key === 'F1') { e.preventDefault(); send('aide', null); } });
  win.on('close', e => { if (!quitOk && svc.tasks.size) { e.preventDefault(); send('quitter-demande', svc.tasks.size); } });
  win.loadURL('app://ui/index.html');
}
let quitOk = false;

/* ---------- IPC ---------- */
function h(ch, fn) { ipcMain.handle(ch, async (e, ...a) => { try { return await fn(...a); } catch (err) { if (!err.cancelled) log('Erreur ' + ch + ' : ' + String(err.message).split('\n')[0]); throw err; } }); }
h('info', () => ({ version: app.getVersion(), electron: process.versions.electron, dataDir: DATA_DIR, packaged: app.isPackaged, plateforme: process.platform, chiffrement: safeStorage.isEncryptionAvailable(), demo: !!demo }));
h('svc', (name, ...args) => { if (!SVC.includes(name)) throw new Error('opération inconnue : ' + name); return svc[name](...args); });
h('settings:get', () => Object.assign({}, svc.settingsView(), { has_password: fs.existsSync(SECRET_FILE) }));
h('settings:set', patch => { const p = Object.assign({}, patch); delete p.has_password; saveSettings(p); svc.fieldsCache.clear(); svc.index.clear(); return Object.assign({}, svc.settingsView(), { has_password: fs.existsSync(SECRET_FILE) }); });
h('settings:defaults', () => C.DEFAULT_SETTINGS);
h('meta', () => ({ features: C.FEATURES, profiles: C.PROFILES, patternHelp: C.PATTERN_HELP, sharedKeys: C.SHARED_KEYS }));

/* connexion */
async function connect({ site, username, password, remember }) {
  if (demo && !/127\.0\.0\.1/.test(site || '')) { await demo.stop(); demo = null; }
  const st = await svc.connect({ site, username, password });
  saveSettings({ site_url: svc.web, username });
  if (remember) { if (!secretSave(username, password)) log('Mot de passe non mémorisé : chiffrement Windows indisponible.'); } else secretSave(null, null);
  saveSettings({ remember_password: !!remember });
  log(`Connecté à ${svc.web} : ${st.user.title} (${st.profile})`);
  startWatches();
  return st;
}
h('auth:connect', o => connect(o));
h('auth:auto', async () => {
  if (!SETTINGS.auto_connect) return null;
  const s = secretLoad();
  if (s && s.password) return connect({ site: s.site || SETTINGS.site_url, username: s.user, password: s.password, remember: true });
  // session persistante ouverte par la fenêtre de connexion du site (« Rester connecté »)
  try {
    const ck = await ses.cookies.get({ url: SETTINGS.site_url });
    if (!ck.some(c => c.name === 'FedAuth' || c.name.startsWith('.ASPX'))) return null;
    return await svc.connect({ site: SETTINGS.site_url, existing: true });
  } catch (e) { return null; }
});
h('auth:forget', () => { secretSave(null, null); return true; });
h('auth:disconnect', async () => { stopWatches(); const r = await svc.disconnect(); if (demo) { await demo.stop(); demo = null; } return r; });
/* connexion par la page du site (fenêtre intégrée, mêmes cookies que GestSP) : utile si le formulaire change ou demande une vérification */
h('auth:browser', async site => {
  site = String(site || SETTINGS.site_url).trim().replace(/\/+$/, ''); if (!/^https?:\/\//i.test(site)) site = 'https://' + site;
  site = site.split(/\/(?:_layouts|SitePages|Pages|_api|Forms)\//i)[0];
  const w = new BrowserWindow({ parent: win, modal: true, width: 900, height: 760, title: 'Connexion au SharePoint', autoHideMenuBar: true, webPreferences: { partition: PARTITION, contextIsolation: true, sandbox: true } });
  const ok = await new Promise(resolve => {
    let fini = false;
    const verifier = async url => {
      if (fini) return;
      if (/signinfba|authenticate\.aspx|_login|_forms/i.test(url)) return;
      if (!url.toLowerCase().startsWith(new URL(site).origin.toLowerCase())) return;
      const ck = await ses.cookies.get({ url: site });
      if (ck.some(c => c.name === 'FedAuth' || c.name.startsWith('.ASPX') || c.name === 'rtFa')) { fini = true; resolve(true); w.close(); }
    };
    w.webContents.on('did-navigate', (e, url) => verifier(url));
    w.webContents.on('did-redirect-navigation', (e, url) => verifier(url));
    w.on('closed', () => { if (!fini) resolve(false); });
    w.loadURL(site + '/');
  });
  if (!ok) return null;
  const st = await svc.connect({ site, existing: true });
  saveSettings({ site_url: svc.web, username: st.user.login.replace(/^.*\|/, '') });
  log(`Connecté (page du site) à ${svc.web} : ${st.user.title}`);
  startWatches();
  return st;
});
/* mode démonstration : SharePoint simulé en mémoire, sans réseau */
h('auth:demo', async user => {
  if (!demo) { demo = new MockSharePoint(); await demo.start(); }
  const st = await svc.connect({ site: demo.url, username: user || 'jdupont', password: 'demo', demo: true });
  log(`Mode démonstration : ${st.user.title} (${st.profile})`);
  return st;
});

/* fichiers et dossiers du PC */
h('dlg:files', async (title = 'Fichiers à déposer') => { const r = await dialog.showOpenDialog(win, { title, properties: ['openFile', 'multiSelections'] }); return r.canceled ? [] : r.filePaths; });
h('dlg:folder', async (title = 'Choisir un dossier', def) => { const r = await dialog.showOpenDialog(win, { title, defaultPath: def || app.getPath('documents'), properties: ['openDirectory', 'createDirectory'] }); return r.canceled ? null : r.filePaths[0]; });
h('dlg:save', async (name, filters) => { const r = await dialog.showSaveDialog(win, { defaultPath: path.join(app.getPath('documents'), name), filters: filters || [{ name: 'Classeur Excel', extensions: ['xlsx'] }, { name: 'CSV (Excel)', extensions: ['csv'] }] }); return r.canceled ? null : r.filePath; });
h('export', (file, title, headers, rows) => svc.exportRows(file, title, headers, rows));
h('shell:openPath', async f => { const r = await shell.openPath(String(f)); if (r) throw new Error(r); return true; });
h('shell:showItem', f => { shell.showItemInFolder(String(f)); return true; });
h('shell:openUrl', u => {   // uniquement le site SharePoint connecté, GitHub ou un brouillon de courriel
  u = String(u);
  const site = svc.web ? new URL(svc.web).origin : null;
  if ((site && u.startsWith(site + '/')) || /^https:\/\/github\.com\//.test(u) || /^mailto:/.test(u)) { shell.openExternal(u); return true; }
  throw new Error('adresse non autorisée');
});
h('open:sp', async (libId, item, mode) => {
  if (mode === 'local') { const f = await svc.openLocal(libId, item); const r = await shell.openPath(f); if (r) throw new Error(r); return f; }
  const u = svc.absUrl(item.url) + (/\.(docx?|xlsx?|pptx?)$/i.test(item.name) && mode === 'web' ? '?web=1' : '');
  shell.openExternal(u); return u;
});
h('diffuse', async o => { const r = await svc.diffuse(o); if (o.open !== false) { const e = await shell.openPath(r.eml); if (e) { log('Ouverture du brouillon impossible (' + e + ') : lien mailto.'); shell.openExternal(r.mailto); } } return r; });
h('clipboard', t => { require('electron').clipboard.writeText(String(t)); return true; });
h('dropPaths', paths => paths.filter(p => { try { const s = fs.statSync(p); return s.isFile() || s.isDirectory(); } catch (e) { return false; } }).map(p => ({ path: p, dir: fs.statSync(p).isDirectory() })));
h('dlg:folders', async (title = 'Dossiers à déposer') => { const r = await dialog.showOpenDialog(win, { title, properties: ['openDirectory', 'multiSelections'] }); return r.canceled ? [] : r.filePaths; });
h('app:quitter', () => { quitOk = true; app.quit(); });
h('app:shortcut', () => {
  if (process.platform !== 'win32') return { ok: false, msg: 'Disponible uniquement sous Windows.' };
  const dir = path.dirname(process.execPath), ico = path.join(dir, 'GestSP.ico'), lnk = path.join(app.getPath('desktop'), 'GestSP.lnk');
  const ok = shell.writeShortcutLink(lnk, 'create', { target: process.execPath, cwd: dir, description: 'GestSP — gestion documentaire SharePoint', icon: fs.existsSync(ico) ? ico : process.execPath, iconIndex: 0, appUserModelId: 'fr.decmike91.gestsp' });
  log(ok ? 'Raccourci créé : ' + lnk : 'Création du raccourci impossible.');
  return { ok, path: lnk };
});
h('app:openDataDir', () => shell.openPath(DATA_DIR));
h('app:log', () => { try { return fs.readFileSync(LOG_FILE, 'utf8').split(/\r?\n/).slice(-300).join('\n'); } catch (e) { return ''; } });
/* aide Windows (.chm) : copiée hors de app.asar (le lecteur d'aide de Windows ne lit pas dans l'archive) */
h('aide:chm', async () => {
  const src = path.join(AIDE, 'GestSP.chm'); if (!fs.existsSync(src)) throw new Error('fichier d\'aide absent');
  const dir = path.join(DATA_DIR, 'aide'); fs.mkdirSync(dir, { recursive: true });
  const dest = path.join(dir, 'GestSP.chm');
  if (!fs.existsSync(dest) || fs.statSync(dest).size !== fs.statSync(src).size || fs.readFileSync(dest).compare(fs.readFileSync(src)) !== 0) fs.writeFileSync(dest, fs.readFileSync(src));
  if (process.platform !== 'win32') return { ok: false, path: dest, msg: "L'aide .chm s'ouvre sous Windows ; l'aide intégrée reste disponible." };
  const r = await shell.openPath(dest); if (r) throw new Error(r); return { ok: true, path: dest };
});

/* ---------- alertes : surveillance de dossiers ---------- */
let watchTimer = null;
function stopWatches() { if (watchTimer) clearInterval(watchTimer); watchTimer = null; }
function startWatches() {
  stopWatches();
  if (!(SETTINGS.watches || []).length) return;
  const tick = async () => {
    try {
      const res = await svc.watchCheck();
      for (const r of res) {
        const n = r.rows.length, titre = `GestSP — ${r.watch.name || r.watch.url}`, corps = `${n} document(s) modifié(s) : ${r.rows.slice(0, 3).map(x => x.name).join(', ')}${n > 3 ? '…' : ''}`;
        if (Notification.isSupported()) { const no = new Notification({ title: titre, body: corps }); no.on('click', () => { if (win) { win.show(); send('aller', { vue: 'explorateur', lib: r.watch.lib_id, folder: r.watch.url }); } }); no.show(); }
        send('alerte', { watch: r.watch, rows: r.rows }); log(titre + ' : ' + corps);
      }
    } catch (e) { /* réseau indisponible */ }
  };
  watchTimer = setInterval(tick, Math.max(5, +SETTINGS.watch_interval_min || 15) * 60000);
  setTimeout(tick, 15000);
}
h('watches:restart', () => { startWatches(); return true; });

/* ---------- mise à jour (même procédure que SPRE Terrain / CNC Studio) ---------- */
const MAJ_DIR = path.join(DATA_DIR, 'maj');
const MARQUEUR = path.join(DATA_DIR, 'demarrage_ok.txt');
const ELECTRON_V = process.versions.electron;
let majPrete = null, majDispo = null; const majCache = {};
function majInfoBase() {
  const res = process.resourcesPath, bak = path.join(res, 'app.asar.bak'); let precedente = null;
  try { if (fs.existsSync(bak)) precedente = maj.asarPackage(fs.readFileSync(bak)).version; } catch (e) {}
  return { actuelle: app.getVersion(), electron: ELECTRON_V, installable: app.isPackaged && process.platform === 'win32', ecriture: app.isPackaged ? maj.canWrite(res) : false, dossierProgramme: path.dirname(process.execPath), precedente, prete: majPrete ? majPrete.version : null, source: SETTINGS.maj_source, dossier: SETTINGS.maj_dossier, auto: SETTINGS.maj_auto };
}
async function majCheck() {
  const base = majInfoBase();
  try {
    let dispo;
    if (SETTINGS.maj_source === 'dossier') {
      if (!SETTINGS.maj_dossier) throw new Error('aucun dossier de mise à jour configuré');
      dispo = await Promise.race([maj.checkDir(SETTINGS.maj_dossier), new Promise((_, r) => setTimeout(() => r(new Error('dossier inaccessible')), 8000))]);
    } else dispo = await maj.checkGithub(net.fetch, majCache);
    majDispo = dispo;
    return Object.assign(base, { dispo, nouvelle: !!dispo && maj.cmpVer(dispo.version, base.actuelle) > 0 });
  } catch (e) { return Object.assign(base, { erreur: e.message }); }
}
h('maj:etat', () => majInfoBase());
h('maj:check', () => majCheck());
h('maj:dossier', async () => { const r = await dialog.showOpenDialog(win, { title: 'Dossier des mises à jour', properties: ['openDirectory'] }); if (r.canceled) return null; saveSettings({ maj_dossier: r.filePaths[0] }); return r.filePaths[0]; });
h('maj:telecharger', async () => {
  const info = majDispo; if (!info) throw new Error("rechercher d'abord une mise à jour");
  await fs.promises.mkdir(MAJ_DIR, { recursive: true });
  const zip = path.join(MAJ_DIR, path.basename(info.nom));
  if (info.source === 'github') await maj.fetchTo(net.fetch, info.url, zip, (d, t) => send('maj-progress', { d, t }));
  else { send('maj-progress', { d: 0, t: info.taille }); await fs.promises.copyFile(info.chemin, zip); send('maj-progress', { d: info.taille, t: info.taille }); }
  const sha = await maj.shaOf(net.fetch, info);
  const r = await maj.prepare(zip, { current: app.getVersion(), electron: ELECTRON_V, expectedSha: sha, outDir: MAJ_DIR, signature: () => maj.sigOf(net.fetch, info) });
  fs.promises.unlink(zip).catch(() => {});
  majPrete = r; log(`Mise à jour ${r.version} téléchargée et contrôlée${sha ? ' (SHA-256 vérifié)' : ''}.`);
  return Object.assign({ sha: !!sha }, r);
});
h('maj:fichier', async () => {
  const d = await dialog.showOpenDialog(win, { title: 'Zip de mise à jour GestSP', properties: ['openFile'], filters: [{ name: 'Zip', extensions: ['zip'] }] });
  if (d.canceled) return null;
  const f = d.filePaths[0];
  let sha = null; try { const m = /([0-9a-f]{64})/i.exec(fs.readFileSync(f + '.sha256', 'utf8')); sha = m ? m[1] : null; } catch (e) {}
  const sigFichier = v => { for (const c of [path.join(path.dirname(f), maj.nomSig(v)), f + '.sig']) { try { return fs.readFileSync(c, 'utf8'); } catch (e) {} } return null; };
  const r = await maj.prepare(f, { current: app.getVersion(), electron: ELECTRON_V, expectedSha: sha, outDir: MAJ_DIR, signature: sigFichier });
  majPrete = r; log(`Mise à jour ${r.version} préparée depuis ${f}.`);
  return Object.assign({ sha: !!sha }, r);
});
function lancerScript(opts) {
  const base = majInfoBase();
  if (!base.installable) return { ok: false, msg: "Installation possible uniquement depuis l'application Windows (GestSP.exe)." };
  if (!base.ecriture) return { ok: false, msg: `Le dossier du programme (${base.dossierProgramme}) n'est pas modifiable par cet utilisateur.` };
  if (svc.tasks.size) return { ok: false, msg: 'Une opération est en cours (archivage, téléchargement…) : attendre la fin avant de mettre à jour.' };
  const script = path.join(app.getPath('temp'), 'gestsp_maj_' + Date.now() + '.cmd');
  fs.writeFileSync(script, maj.installScript(Object.assign({ pid: process.pid, exe: process.execPath, resources: process.resourcesPath, marqueur: MARQUEUR }, opts)));
  const l = maj.lanceur(script);
  require('child_process').spawn(l.cmd, l.args, l.opts).unref();
  quitOk = true; setTimeout(() => app.quit(), 300);
  return { ok: true };
}
h('maj:installer', confirme => {
  if (!majPrete || !fs.existsSync(majPrete.file)) return { ok: false, msg: "Aucune mise à jour prête : la télécharger d'abord." };
  if (!majPrete.plusRecente && confirme !== true) return { ok: false, ancienne: true, msg: `La version ${majPrete.version} n'est pas plus récente que la version installée (${app.getVersion()}).` };
  log(`Installation de la version ${majPrete.version} (redémarrage).`);
  return lancerScript({ newAsar: majPrete.file });
});
h('maj:retour', () => {
  if (!fs.existsSync(path.join(process.resourcesPath, 'app.asar.bak'))) return { ok: false, msg: 'Aucune version précédente conservée.' };
  log('Retour à la version précédente (redémarrage).');
  return lancerScript({ restore: true });
});
h('app:pret', () => { try { fs.writeFileSync(MARQUEUR, app.getVersion() + ' ' + new Date().toISOString()); } catch (e) {} return { demo: process.argv.includes('--demo') }; });
async function majAuto() { if (!SETTINGS.maj_auto) return; const r = await majCheck(); if (r.nouvelle) { log(`Mise à jour disponible : version ${r.dispo.version}.`); send('maj-dispo', r); } }

/* ---------- démarrage ---------- */
app.commandLine.appendSwitch('lang', 'fr-FR');
app.on('second-instance', () => { if (win) { if (win.isMinimized()) win.restore(); win.focus(); } });
if (process.platform === 'win32') app.setAppUserModelId('fr.decmike91.gestsp');
app.whenReady().then(() => {
  ses = session.fromPartition(PARTITION);
  ses.setUserAgent(ses.getUserAgent() + ' GestSP/' + app.getVersion());
  registerProtocol();
  log(`Démarrage ${NOM} ${app.getVersion()} · données : ${DATA_DIR}`);
  createWindow();
  if (!process.env.GESTSP_TEST) { setTimeout(majAuto, 20000); setInterval(majAuto, 6 * 3600 * 1000); }
});
app.on('before-quit', () => { stopWatches(); if (demo) demo.stop(); });
app.on('window-all-closed', () => app.quit());
