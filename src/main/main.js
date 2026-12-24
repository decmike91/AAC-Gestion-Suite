'use strict';
const { app, BrowserWindow, ipcMain, protocol, net, dialog, shell, Menu, screen, utilityProcess, safeStorage } = require('electron');
// une seule instance : la seconde s'arrête avant de toucher aux fichiers de données
if (!app.requestSingleInstanceLock()) { app.exit(0); process.exit(0); }
const path = require('path');
const fs = require('fs');
const os = require('os');
const { pathToFileURL } = require('url');
const { Store } = require('./db');
const { HelloAsso } = require('./helloasso');
const Adh = require('../shared/adhesions');
const maj = require('./updater');

const ROOT = path.join(__dirname, '..');           // src/
const UI = path.join(ROOT, 'renderer');
const AIDE = path.join(ROOT, 'aide');
const SHARED = path.join(ROOT, 'shared');

/* ---------- Dossier de données : à côté du programme (AAC_Gestion.exe) s'il est modifiable, sinon profil utilisateur ---------- */
function pickDataDir() {
  if (process.env.AAC_DATA_DIR) return process.env.AAC_DATA_DIR;
  if (app.isPackaged) {
    const d = path.join(path.dirname(process.execPath), 'AAC_Gestion_donnees');
    try { fs.mkdirSync(d, { recursive: true }); const t = path.join(d, '.ecriture'); fs.writeFileSync(t, 'ok'); fs.unlinkSync(t); return d; } catch (e) { /* dossier protégé */ }
  }
  return path.join(app.getPath('userData'), 'donnees');
}
const DATA_DIR = pickDataDir();
fs.mkdirSync(DATA_DIR, { recursive: true });
const CONFIG_FILE = path.join(DATA_DIR, 'config.json');
const LOG_FILE = path.join(DATA_DIR, 'journal.log');

const DEFAULT_CONFIG = {
  deviceName: os.hostname(),
  fullscreen: false,
  zoom: 'auto',
  // HelloAsso
  slug: 'association-artistique-et-culturel-du-cea-saclay',
  clientId: '',
  secret: '',                    // chiffré par Windows (safeStorage / DPAPI) : préfixe « enc: »
  sandbox: false,
  saison: Adh.saisonDe(),
  formSlug: '',                  // vide = tous les formulaires d'adhésion de la période
  dateDebut: '',                 // vide = 1er juillet de la saison
  dateFin: '',                   // vide = 30 juin de la saison
  etatsPaiement: '',             // ex. « Authorized » ; vide = tous
  justificatifs: true,           // téléchargement des justificatifs PDF
  dossierJustificatifs: '',      // vide = AAC_Gestion_donnees\justificatifs\<saison>
  // colonnes choisies (Configuration → Colonnes) ; vides = colonnes par défaut
  colonnesEcran: [], colonnesExport: [],
  // mise à jour
  majSource: 'github', majDossier: '', majAuto: true,
  pdfDir: ''
};
let CONFIG = Object.assign({}, DEFAULT_CONFIG);
try { Object.assign(CONFIG, JSON.parse(fs.readFileSync(CONFIG_FILE, 'utf8'))); } catch (e) { /* première ouverture */ }
/* écriture atomique : une coupure pendant l'enregistrement ne laisse pas un config.json vide */
function saveConfig() {
  try { const tmp = CONFIG_FILE + '.tmp'; fs.writeFileSync(tmp, JSON.stringify(CONFIG, null, 2)); fs.renameSync(tmp, CONFIG_FILE); }
  catch (e) { try { fs.writeFileSync(CONFIG_FILE, JSON.stringify(CONFIG, null, 2)); } catch (e2) {} }
}
const nomFichier = n => String(n || 'fichier').replace(/[\\/:*?"<>|\x00-\x1f]+/g, '_').replace(/[. ]+$/, '').slice(0, 150) || 'fichier';

/* client_secret : jamais en clair dans config.json quand Windows sait le chiffrer ; jamais renvoyé à l'interface */
function chiffrer(s) {
  if (!s) return '';
  try { if (safeStorage.isEncryptionAvailable()) return 'enc:' + safeStorage.encryptString(s).toString('base64'); } catch (e) {}
  return 'b64:' + Buffer.from(s, 'utf8').toString('base64');
}
function dechiffrer(s) {
  s = String(s || '');
  try {
    if (s.startsWith('enc:')) return safeStorage.decryptString(Buffer.from(s.slice(4), 'base64'));
    if (s.startsWith('b64:')) return Buffer.from(s.slice(4), 'base64').toString('utf8');
  } catch (e) { log('client_secret illisible sur ce poste : le saisir à nouveau (Configuration → HelloAsso).'); return ''; }
  return s;
}
const configPublique = () => Object.assign({}, CONFIG, { secret: undefined, secretDefini: !!CONFIG.secret });

/* ---------- Journal ---------- */
const LOG = [];
let win = null;
function send(ch, payload) { if (win && !win.isDestroyed()) win.webContents.send(ch, payload); }
function log(msg) {
  const line = new Date().toLocaleString('fr-FR') + ' · ' + msg;
  LOG.push(line); if (LOG.length > 400) LOG.shift();
  try {
    if (fs.existsSync(LOG_FILE) && fs.statSync(LOG_FILE).size > 2 * 1048576) fs.renameSync(LOG_FILE, LOG_FILE + '.1');
    fs.appendFileSync(LOG_FILE, line + os.EOL);
  } catch (e) {}
  send('log', line);
}

/* ---------- Protocole app:// ---------- */
protocol.registerSchemesAsPrivileged([{ scheme: 'app', privileges: { standard: true, secure: true, supportFetchAPI: true, corsEnabled: true, stream: true } }]);
function inside(base, p) { const r = path.relative(base, p); return r && !r.startsWith('..') && !path.isAbsolute(r); }
function registerProtocol() {
  protocol.handle('app', async (req) => {
    const u = new URL(req.url);
    const rel = decodeURIComponent(u.pathname).replace(/^\/+/, '');
    const servir = (base, f, filtre) => (!inside(base, f) || (filtre && !filtre.test(f)) || !fs.existsSync(f)) ? new Response('Introuvable', { status: 404 }) : net.fetch(pathToFileURL(f).toString());
    if (u.host === 'ui') return servir(UI, path.join(UI, rel || 'index.html'));
    if (u.host === 'shared') return servir(SHARED, path.join(SHARED, rel), /\.js$/);
    if (u.host === 'aide') return servir(AIDE, path.join(AIDE, rel || 'index.html'), /\.(html|css|png)$/);
    return new Response('', { status: 404 });
  });
}

/* ---------- Base ---------- */
const store = new Store({ file: path.join(DATA_DIR, 'aac_gestion.sqlite'), log });

/* ---------- Fenêtre ---------- */
function facteurZoom() {
  const z = CONFIG.zoom;
  if (z !== 'auto' && z !== undefined && z !== null && +z > 0) return +z;
  if (!win || win.isDestroyed()) return 1;
  const [w, h] = win.getContentSize();
  return Math.round(Math.max(0.8, Math.min(1.6, Math.min(w / 1280, h / 800))) * 100) / 100;
}
function appliquerZoom() { if (win && !win.isDestroyed()) win.webContents.setZoomFactor(facteurZoom()); }
function createWindow() {
  const { width, height } = screen.getPrimaryDisplay().workAreaSize;
  win = new BrowserWindow({
    width: Math.min(1400, width), height: Math.min(900, height), minWidth: 900, minHeight: 600,
    title: 'AAC Gestion', backgroundColor: '#f4f2ee', show: false, autoHideMenuBar: true, fullscreen: !!CONFIG.fullscreen,
    icon: path.join(UI, 'img', 'icon.png'),
    webPreferences: { preload: path.join(__dirname, 'preload.js'), contextIsolation: true, sandbox: true, spellcheck: false }
  });
  Menu.setApplicationMenu(null);
  win.once('ready-to-show', () => { win.show(); if (!CONFIG.fullscreen) win.maximize(); });
  win.webContents.on('did-finish-load', appliquerZoom);
  let tz = null; const rezoom = () => { clearTimeout(tz); tz = setTimeout(appliquerZoom, 150); };
  ['resize', 'maximize', 'unmaximize', 'enter-full-screen', 'leave-full-screen', 'restore'].forEach(ev => win.on(ev, rezoom));
  win.webContents.setWindowOpenHandler(({ url }) => { if (/^https:/.test(url)) shell.openExternal(url); return { action: 'deny' }; });
  win.webContents.on('will-navigate', (e, url) => { if (!url.startsWith('app://')) e.preventDefault(); });
  win.loadURL('app://ui/index.html');
}

/* ---------- IPC ---------- */
function h(ch, fn) { ipcMain.handle(ch, async (e, ...a) => { try { return await fn(...a); } catch (err) { log('Erreur ' + ch + ' : ' + err.message); throw err; } }); }
const LECTURE = ['commandes', 'personnes', 'inscriptions', 'formulaires', 'annotations', 'imports'];

h('status:get', () => ({ config: configPublique(), dataDir: DATA_DIR, version: app.getVersion(), electron: process.versions.electron, log: LOG.slice(-150), saisons: store.saisons() }));
h('saisons', () => {
  const L = new Set(store.saisons()); L.add(CONFIG.saison);
  return [...L].sort().reverse().map(s => ({ saison: s, commandes: store.count('commandes', s), personnes: store.count('personnes', s) }));
});
h('db:list', (t, o) => { if (!LECTURE.includes(t)) throw new Error('table non lisible : ' + t); return store.list(t, o); });
/* annotations de suivi (carte remise, certificat, remarque) : conservées d'un import à l'autre */
h('annotation:save', (o) => {
  if (!o || !o.id) throw new Error('personne inconnue');
  const p = store.get('personnes', o.id); if (!p) throw new Error('personne inconnue');
  const a = { id: o.id, saison: p.saison };
  for (const k of ['carte_remise', 'certificat', 'note']) if (o[k] !== undefined) a[k] = k === 'note' ? String(o[k]).slice(0, 2000) : !!o[k];
  return store.save('annotations', a);
});

const CONFIG_MODIFIABLE = ['colonnesEcran', 'colonnesExport', 'deviceName', 'fullscreen', 'zoom', 'slug', 'clientId', 'secret', 'sandbox', 'saison', 'formSlug', 'dateDebut', 'dateFin', 'etatsPaiement', 'justificatifs', 'dossierJustificatifs', 'majSource', 'majDossier', 'majAuto'];
function appliquerConfig(patch) {
  patch = Object.fromEntries(Object.entries(patch || {}).filter(([k]) => CONFIG_MODIFIABLE.includes(k)));
  if (patch.saison !== undefined && !/^\d{4}-\d{4}$/.test(String(patch.saison))) throw new Error('saison attendue au format AAAA-AAAA (ex. 2026-2027)');
  for (const k of ['dateDebut', 'dateFin']) if (patch[k] && !/^\d{4}-\d{2}-\d{2}$/.test(patch[k])) throw new Error('date attendue au format AAAA-MM-JJ');
  for (const k of ['colonnesEcran', 'colonnesExport']) if (patch[k] !== undefined) patch[k] = (Array.isArray(patch[k]) ? patch[k] : []).filter(c => Adh.COLONNES.some(d => d.k === c));
  if (patch.secret !== undefined) { if (patch.secret === '') delete patch.secret; else patch.secret = chiffrer(String(patch.secret).trim()); }
  if (patch.clientId !== undefined) patch.clientId = String(patch.clientId).trim();
  Object.assign(CONFIG, patch); saveConfig();
  if (patch.fullscreen !== undefined && win) win.setFullScreen(!!CONFIG.fullscreen);
  if (patch.zoom !== undefined) appliquerZoom();
  return configPublique();
}
h('config:get', () => configPublique());
h('config:set', (patch) => appliquerConfig(patch));

/* ---------- HelloAsso ---------- */
function client() {
  return new HelloAsso({ fetch: (u, o) => net.fetch(u, o), clientId: CONFIG.clientId, clientSecret: dechiffrer(CONFIG.secret), sandbox: CONFIG.sandbox,
    base: process.env.AAC_HELLOASSO_BASE || undefined, pauseMs: process.env.AAC_HELLOASSO_BASE ? 10 : 5000, log });
}
function periode() {
  const b = Adh.bornesSaison(CONFIG.saison) || {};
  return { debut: CONFIG.dateDebut || b.debut || '', fin: CONFIG.dateFin || b.fin || '' };
}
const dossierJustif = (saison) => path.resolve(CONFIG.dossierJustificatifs || path.join(DATA_DIR, 'justificatifs'), saison);
h('ha:test', async () => {
  const c = client(); await c.jeton(true);
  const F = await c.formulaires(CONFIG.slug);
  log(`Connexion HelloAsso réussie : ${F.length} formulaire(s) d'adhésion.`);
  return { ok: true, formulaires: F.length };
});
h('ha:formulaires', async () => {
  const c = client();
  const F = (await c.formulaires(CONFIG.slug)).map(f => ({ id: 'F' + f.formSlug, formSlug: f.formSlug, titre: f.title || '', titreInterne: f.privateTitle || '', etat: f.state || '', debut: f.startDate || '', fin: f.endDate || '', url: f.url || '' }));
  store.remplacer('formulaires', null, F);
  log(`Formulaires d'adhésion listés : ${F.length}.`);
  return F;
});

let importEnCours = null;
h('ha:annuler', () => { if (importEnCours) { importEnCours.annule = true; log('Import : annulation demandée.'); } return true; });
h('ha:importer', async () => {
  if (importEnCours) throw new Error('un import est déjà en cours');
  const etat = importEnCours = { annule: false };
  const saison = CONFIG.saison, { debut, fin } = periode();
  const prog = (o) => send('import-progress', Object.assign({ saison }, o));
  const t0 = Date.now();
  try {
    const c = client();
    const filtre = String(CONFIG.etatsPaiement || '').split(/[,;\s]+/).filter(Boolean).map(s => s.toUpperCase());
    const docs = { commandes: [], personnes: [], inscriptions: [] };
    const dir = dossierJustif(saison);
    let nbJustif = 0, echecsJustif = 0, ignorees = 0, n = 0;
    log(`Import HelloAsso — saison ${saison}, formulaire ${CONFIG.formSlug || '(tous les formulaires d\'adhésion)'}, du ${debut || '…'} au ${fin || '…'}.`);
    prog({ etape: 'Connexion à HelloAsso…' });
    await c.commandes(CONFIG.slug, { formSlug: CONFIG.formSlug, debut, fin }, async (page, np) => {
      for (const order of page) {
        if (etat.annule) throw new Error('import annulé');
        n++;
        prog({ etape: `Page ${np} · commande ${n}`, n });
        if (!Array.isArray(order.payments) || !order.payments.length) {
          const d = await c.commande(order.id);
          if (d && Array.isArray(d.payments)) order.payments = d.payments;
        }
        if (filtre.length && !(order.payments || []).some(p => filtre.includes(String(p.state || '').toUpperCase()))) { ignorees++; continue; }
        for (const it of order.items || []) await c.completer(it);
        const r = Adh.depuisCommande(order, saison);
        if (CONFIG.justificatifs) {
          let k = 0;
          for (const p of r.commande.paiements.filter(x => x.recu)) {
            const f = path.join(dir, Adh.nomJustificatif(r.commande, ++k));
            try {
              if (!fs.existsSync(f)) { fs.mkdirSync(dir, { recursive: true }); await c.justificatif(p.recu, f); nbJustif++; }
              r.commande.justificatifs.push(f);
            } catch (e) { echecsJustif++; log(`Justificatif de la commande ${r.commande.order_id} : ${e.message}`); }
          }
        }
        docs.commandes.push(r.commande); docs.personnes.push(...r.personnes); docs.inscriptions.push(...r.inscriptions);
      }
    });
    const hello = o => o.source !== 'excel';
    for (const t of ['commandes', 'personnes', 'inscriptions']) store.remplacer(t, saison, docs[t].map(o => Object.assign(o, { source: 'helloasso' })), hello);
    const bilan = { saison, commandes: docs.commandes.length, personnes: docs.personnes.length, inscriptions: docs.inscriptions.length, justificatifs: nbJustif,
      echecsJustif, ignorees, dossier: dir, duree: Math.round((Date.now() - t0) / 1000), date: new Date().toISOString(), jetons: c.nbJetons };
    store.save('imports', Object.assign({ id: 'HA-' + saison, type: 'helloasso' }, bilan));
    store.flush();
    log(`Import terminé : ${bilan.commandes} commande(s), ${bilan.personnes} personne(s), ${bilan.inscriptions} inscription(s) aux sections, ${nbJustif} justificatif(s) téléchargé(s)${echecsJustif ? `, ${echecsJustif} échec(s)` : ''} (${bilan.duree} s).`);
    send('data-changed', {});
    return bilan;
  } finally { importEnCours = null; prog({ fin: true }); }
});

/* ---------- Excel ---------- */
function excelIsole(msg, delai = 60000) {
  return new Promise((resolve, reject) => {
    const child = utilityProcess.fork(path.join(__dirname, 'excel_worker.js'), [], { serviceName: 'AAC Gestion - Excel' });
    const t = setTimeout(() => { child.kill(); reject(new Error('traitement du fichier Excel trop long (arrêté après ' + delai / 1000 + ' s)')); }, delai);
    child.once('message', m => { clearTimeout(t); child.kill(); m.ok ? resolve(m.data) : reject(new Error(m.error)); });
    child.once('exit', code => { clearTimeout(t); reject(new Error('le traitement du fichier Excel s\'est arrêté (code ' + code + ')')); });
    child.postMessage(msg);
  });
}
/* Ancien classeur HelloAsso_Interface_Excel.xlsm : lecture (onglets Adhesions* et Parametres), aperçu, puis import */
let classeurLu = null;
h('excel:lireClasseur', async () => {
  const r = await dialog.showOpenDialog(win, { title: 'Ancien classeur HelloAsso (interface Excel)', properties: ['openFile'], filters: [{ name: 'Excel', extensions: ['xlsm', 'xlsx', 'xls'] }] });
  if (r.canceled) return null;
  const x = await excelIsole({ op: 'read', file: r.filePaths[0] });
  const onglets = x.sheets.filter(s => /^adh[eé]sions/i.test(s.name) && s.rows.length > 1 && (s.rows[0] || []).map(v => String(v || '').toLowerCase()).includes('order_id'))
    .map(s => {
      const L = Adh.objets(s.rows);
      const m = /(\d{4}-\d{4})/.exec(s.name);
      const dates = L.map(o => String(o.order_date || '')).filter(Boolean).sort();
      const proposee = m ? m[1] : dates.length ? Adh.saisonDe(new Date(dates[Math.floor(dates.length / 2)])) : CONFIG.saison;
      return { nom: s.name, lignes: L.length, debut: dates[0] || '', fin: dates[dates.length - 1] || '', saison: proposee };
    });
  const P = x.sheets.find(s => /^param/i.test(s.name));
  const params = {};
  if (P) for (const row of P.rows) { const k = String(row[0] || '').trim(), v = row[1]; if (['organization_slug', 'client_id', 'client_secret'].includes(k) && v) params[k] = String(v).trim(); }
  classeurLu = { fichier: x.name, sheets: x.sheets, params };
  return { fichier: x.name, onglets, params: { organization_slug: params.organization_slug || '', client_id: params.client_id || '', client_secret: !!params.client_secret } };
});
h('excel:importerClasseur', ({ onglets = [], reprendreParams = false } = {}) => {
  if (!classeurLu) throw new Error('lire d\'abord le classeur');
  const bilan = [];
  for (const { nom, saison } of onglets) {
    if (!/^\d{4}-\d{4}$/.test(String(saison))) throw new Error(`saison invalide pour l'onglet ${nom}`);
    const s = classeurLu.sheets.find(x => x.name === nom); if (!s) continue;
    const docs = { commandes: [], personnes: [], inscriptions: [] };
    for (const o of Adh.objets(s.rows)) {
      if (!o.order_id) continue;
      const r = Adh.depuisLigneExcel(o, saison);
      docs.commandes.push(r.commande); docs.personnes.push(...r.personnes); docs.inscriptions.push(...r.inscriptions);
    }
    // les commandes déjà importées de HelloAsso pour cette saison sont conservées ; seules les lignes Excel sont remplacées
    const dejaHA = new Set(store.list('commandes', { saison }).filter(c => c.source !== 'excel').map(c => c.id));
    const garde = o => !dejaHA.has(o.commande_id || o.id);
    for (const t of ['commandes', 'personnes', 'inscriptions']) store.remplacer(t, saison, docs[t].filter(garde).map(o => Object.assign(o, { source: 'excel' })), o => o.source === 'excel');
    bilan.push({ onglet: nom, saison, commandes: docs.commandes.filter(garde).length, personnes: docs.personnes.filter(garde).length });
    log(`Classeur ${classeurLu.fichier}, onglet ${nom} → saison ${saison} : ${docs.commandes.length} commande(s), ${docs.personnes.length} personne(s).`);
  }
  if (reprendreParams) {
    const p = classeurLu.params, patch = {};
    if (p.organization_slug) patch.slug = p.organization_slug;
    if (p.client_id) patch.clientId = p.client_id;
    if (p.client_secret) patch.secret = p.client_secret;
    appliquerConfig(patch); log('Paramètres HelloAsso repris de l\'ancien classeur (client_secret chiffré sur ce poste).');
  }
  classeurLu = null; store.flush(); send('data-changed', {});
  return bilan;
});
h('excel:exporter', async (saison, opts = {}) => {
  const mois = m => /^\d{4}-\d{2}$/.test(String(m || '')) ? m : '';
  const debut = mois(opts.debut), fin = mois(opts.fin);
  const base = { commandes: store.list('commandes', { saison }), personnes: store.list('personnes', { saison }), inscriptions: store.list('inscriptions', { saison }) };
  const docs = Object.assign({ saison }, debut || fin ? Adh.filtrerPeriode(base, debut, fin) : base);
  docs.annotations = Object.fromEntries(store.list('annotations', { saison }).map(a => [a.id, a]));
  docs.colonnes = CONFIG.colonnesExport;
  docs.periode = debut || fin ? `${debut ? Adh.libMois(debut) : 'début'} → ${fin ? Adh.libMois(fin) : 'fin'}` : '';
  docs.commandes.sort((a, b) => String(b.date).localeCompare(String(a.date)));
  docs.personnes.sort((a, b) => String(a.ouvrant).localeCompare(String(b.ouvrant), 'fr') || (a.statut === 'Ouvrant-droit' ? -1 : b.statut === 'Ouvrant-droit' ? 1 : 0));
  const suffixe = debut || fin ? `_${debut || 'debut'}_${fin || 'fin'}` : '';
  const r = await dialog.showSaveDialog(win, { title: 'Exporter en Excel', defaultPath: path.join(app.getPath('documents'), nomFichier(`AAC_adhesions_${saison}${suffixe}.xlsx`)), filters: [{ name: 'Excel', extensions: ['xlsx'] }] });
  if (r.canceled) return null;
  await excelIsole({ op: 'write', file: r.filePath, sheets: Adh.feuillesExport(docs) });
  PRODUITS.add(path.resolve(r.filePath));
  log('Export Excel : ' + r.filePath + (docs.periode ? ' (' + docs.periode + ')' : ''));
  return r.filePath;
});

/* ---------- Ouverture de fichiers et de liens ---------- */
const PRODUITS = new Set();   // fichiers produits pendant la session (exports, PDF)
h('fichier:ouvrir', (p) => {
  // justificatifs (dans le dossier des justificatifs), dossier des données, fichiers produits ; jamais un programme
  const f = path.resolve(String(p || ''));
  const base = path.resolve(CONFIG.dossierJustificatifs || path.join(DATA_DIR, 'justificatifs'));
  const dossier = fs.existsSync(f) && fs.statSync(f).isDirectory();
  const justif = inside(base, f) && (/\.pdf$/i.test(f) || dossier);
  const ok = justif || f === base || f === path.resolve(DATA_DIR) || PRODUITS.has(f);
  if (!ok) throw new Error('ouverture non autorisée : ' + f);
  if (!fs.existsSync(f)) throw new Error('fichier introuvable : ' + f);
  return shell.openPath(f);
});
h('justif:dossier', (saison) => { const d = dossierJustif(saison || CONFIG.saison); fs.mkdirSync(d, { recursive: true }); return shell.openPath(d); });
h('lien:ouvrir', (u) => {
  if (!/^https:\/\/([a-z0-9-]+\.)*helloasso(-sandbox)?\.com\//i.test(String(u || ''))) throw new Error('lien non autorisé');
  return shell.openExternal(u);
});
h('dialog:openDir', async (opts = {}) => {
  const r = await dialog.showOpenDialog(win, { title: opts.title || 'Choisir un dossier', defaultPath: opts.defaultPath, properties: ['openDirectory', 'createDirectory'] });
  return r.canceled ? null : r.filePaths[0];
});
h('pdf:save', async (name, opts = {}) => {
  const r = await dialog.showSaveDialog(win, { title: 'Enregistrer en PDF', defaultPath: path.join(CONFIG.pdfDir || app.getPath('documents'), nomFichier(name)), filters: [{ name: 'PDF', extensions: ['pdf'] }] });
  if (r.canceled) return null;
  const buf = await win.webContents.printToPDF({ pageSize: 'A4', landscape: !!opts.landscape, printBackground: true, margins: { marginType: 'custom', top: 0.4, bottom: 0.4, left: 0.4, right: 0.4 } });
  fs.writeFileSync(r.filePath, buf); PRODUITS.add(path.resolve(r.filePath));
  CONFIG.pdfDir = path.dirname(r.filePath); saveConfig();
  log('PDF enregistré : ' + r.filePath); shell.openPath(r.filePath);
  return r.filePath;
});
h('db:exportCopy', async () => {
  const r = await dialog.showSaveDialog(win, { title: 'Copie de sauvegarde de la base', defaultPath: path.join(app.getPath('documents'), 'aac_gestion_' + new Date().toISOString().slice(0, 10) + '.sqlite'), filters: [{ name: 'SQLite', extensions: ['sqlite'] }] });
  if (r.canceled) return null;
  fs.writeFileSync(r.filePath, store.exportBuffer()); log('Sauvegarde de la base : ' + r.filePath);
  return r.filePath;
});
h('saison:supprimer', (s) => { store.supprimerSaison(String(s)); log('Saison supprimée de la base : ' + s); send('data-changed', {}); return true; });
h('app:quit', () => app.quit());
const MARQUEUR = path.join(DATA_DIR, 'demarrage_ok.txt');
h('app:pret', () => { try { fs.writeFileSync(MARQUEUR, app.getVersion() + ' ' + new Date().toISOString()); } catch (e) {} return true; });
h('app:shortcut', () => {
  if (process.platform !== 'win32') return { ok: false, msg: 'Disponible uniquement sous Windows.' };
  const dir = path.dirname(process.execPath), ico = path.join(dir, 'AAC_Gestion.ico');
  const lnk = path.join(app.getPath('desktop'), 'AAC Gestion.lnk');
  const ok = shell.writeShortcutLink(lnk, 'create', { target: process.execPath, cwd: dir, description: 'AAC Gestion', icon: fs.existsSync(ico) ? ico : process.execPath, iconIndex: 0, appUserModelId: 'fr.aac.gestion' });
  log(ok ? 'Raccourci créé : ' + lnk : 'Création du raccourci impossible.');
  return { ok, path: lnk };
});
h('app:openDataDir', () => shell.openPath(DATA_DIR));

/* ---------- Mise à jour de l'application (remplacement de resources\app.asar, programme jamais modifié) ---------- */
const MAJ_DIR = path.join(DATA_DIR, 'maj');
const ELECTRON_V = process.versions.electron;
let majPrete = null, majDispo = null;
const majCache = {};
function majInfoBase() {
  const res = process.resourcesPath, bak = path.join(res, 'app.asar.bak');
  let bakVersion = null;
  try { if (fs.existsSync(bak)) bakVersion = maj.asarPackage(fs.readFileSync(bak)).version; } catch (e) {}
  return { actuelle: app.getVersion(), electron: ELECTRON_V, installable: app.isPackaged && process.platform === 'win32',
    ecriture: app.isPackaged ? maj.canWrite(res) : false, dossierProgramme: path.dirname(process.execPath), precedente: bakVersion, prete: majPrete ? majPrete.version : null };
}
async function majCheck() {
  const base = majInfoBase();
  try {
    let dispo = null;
    if (CONFIG.majSource === 'dossier') {
      if (!CONFIG.majDossier) throw new Error('aucun dossier de mise à jour configuré');
      dispo = await Promise.race([maj.checkDir(CONFIG.majDossier), new Promise((_, r) => setTimeout(() => r(new Error('dossier inaccessible')), 8000))]);
    } else dispo = await maj.checkGithub(net.fetch, majCache);
    majDispo = dispo;
    return Object.assign(base, { dispo, nouvelle: !!dispo && maj.cmpVer(dispo.version, base.actuelle) > 0, source: CONFIG.majSource });
  } catch (e) { return Object.assign(base, { erreur: e.message, source: CONFIG.majSource }); }
}
h('maj:etat', () => majInfoBase());
h('maj:check', () => majCheck());
h('maj:telecharger', async () => {
  const info = majDispo;
  if (!info) throw new Error("rechercher d'abord une mise à jour");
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
  const d = await dialog.showOpenDialog(win, { title: 'Zip de mise à jour AAC Gestion', properties: ['openFile'], filters: [{ name: 'Zip', extensions: ['zip'] }] });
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
  if (!base.installable) return { ok: false, msg: "Installation possible uniquement depuis l'application Windows (AAC_Gestion.exe)." };
  if (!base.ecriture) return { ok: false, msg: `Le dossier du programme (${base.dossierProgramme}) n'est pas modifiable par cet utilisateur : copier app.asar à la main.` };
  const script = path.join(app.getPath('temp'), 'aac_gestion_maj_' + Date.now() + '.cmd');
  fs.writeFileSync(script, maj.installScript(Object.assign({ pid: process.pid, exe: process.execPath, resources: process.resourcesPath, marqueur: MARQUEUR }, opts)));
  const l = maj.lanceur(script);
  require('child_process').spawn(l.cmd, l.args, l.opts).unref();
  setTimeout(() => app.quit(), 300);
  return { ok: true };
}
h('maj:installer', (confirmeAncienne) => {
  if (importEnCours) return { ok: false, msg: 'Un import HelloAsso est en cours : attendre sa fin.' };
  if (!majPrete || !fs.existsSync(majPrete.file)) return { ok: false, msg: "Aucune mise à jour prête : la télécharger d'abord." };
  if (!majPrete.plusRecente && confirmeAncienne !== true) return { ok: false, ancienne: true, msg: `La version ${majPrete.version} n'est pas plus récente que la version installée (${app.getVersion()}).` };
  log(`Installation de la version ${majPrete.version} (redémarrage).`);
  return lancerScript({ newAsar: majPrete.file });
});
h('maj:retour', () => {
  if (!fs.existsSync(path.join(process.resourcesPath, 'app.asar.bak'))) return { ok: false, msg: 'Aucune version précédente conservée.' };
  log('Retour à la version précédente (redémarrage).');
  return lancerScript({ restore: true });
});
async function majAuto() {
  if (!CONFIG.majAuto || !app.isPackaged) return;
  const r = await majCheck();
  if (r.nouvelle) { log(`Mise à jour disponible : version ${r.dispo.version}.`); send('maj-dispo', r); }
}

/* ---------- Démarrage ---------- */
app.commandLine.appendSwitch('lang', 'fr-FR');
app.on('second-instance', () => { if (win) { if (win.isMinimized()) win.restore(); win.focus(); } });
if (process.platform === 'win32') app.setAppUserModelId('fr.aac.gestion');
app.whenReady().then(async () => {
  registerProtocol();
  await store.open();
  saveConfig();
  log(`Démarrage AAC Gestion ${app.getVersion()} · poste ${CONFIG.deviceName} · données : ${DATA_DIR}`);
  createWindow();
  setTimeout(majAuto, 20000); setInterval(majAuto, 6 * 3600 * 1000);
});
let quitting = false;
app.on('before-quit', (e) => {
  if (quitting) return;
  e.preventDefault(); quitting = true;
  if (importEnCours) importEnCours.annule = true;
  try { store.flush(); } catch (err) {}
  app.exit(0);
});
app.on('window-all-closed', () => app.quit());
