'use strict';
/* Test d'interface : Electron sous Xvfb (npm run test:ui), mode démonstration.
   Parcourt les vues, dépose, pose des indicateurs, archive un dossier du PC, recherche, valide, droits, mise à jour.
   Captures dans $SHOTS (facultatif) ; avec AIDE_IMAGES=1, les captures de l'aide sont écrites dans src/aide/images. */
const { _electron: electron } = require('playwright-core');
const path = require('path'), fs = require('fs'), os = require('os');
const SHOTS = process.env.SHOTS || null;
const AIDE = process.env.AIDE_IMAGES ? path.join(__dirname, '..', 'src', 'aide', 'images') : null;
let fail = 0, n = 0;
const ok = (c, m) => { n++; if (!c) { fail++; console.log('✗ ' + m); } else console.log('✓ ' + m); };

(async () => {
  const data = fs.mkdtempSync(path.join(os.tmpdir(), 'gestsp-ui-'));
  const app = await electron.launch({ args: ['--no-sandbox', path.join(__dirname, '..')], env: { ...process.env, GESTSP_DATA_DIR: data, GESTSP_TEST: '1' } });
  const win = await app.firstWindow();
  const errors = [];
  win.on('pageerror', e => { errors.push(e.message); console.log('pageerror', e.message); });
  win.on('console', m => { if (m.type() === 'error' && !/Failed to load resource/.test(m.text())) { errors.push(m.text()); console.log('console.error', m.text()); } });
  await app.evaluate(({ BrowserWindow }) => { const w = BrowserWindow.getAllWindows()[0]; w.setSize(1500, 920); });
  await win.waitForFunction(() => typeof App !== 'undefined' && App.info, null, { timeout: 30000 });
  const shot = async (nom, aide) => {
    await win.evaluate(() => { $('#toast').innerHTML = ''; }); await win.waitForTimeout(250);
    if (SHOTS) { fs.mkdirSync(SHOTS, { recursive: true }); await win.screenshot({ path: path.join(SHOTS, nom + '.png') }); }
    if (AIDE && aide) { fs.mkdirSync(AIDE, { recursive: true }); await win.screenshot({ path: path.join(AIDE, aide + '.png') }); }
  };
  const fermer = () => win.evaluate(() => $$('.modal-bg').forEach(m => m.remove()));
  const attendre = (fn, arg, t = 15000) => win.waitForFunction(fn, arg, { timeout: t });

  // connexion
  await win.waitForSelector('.login');
  await win.fill('.login input[type=text] >> nth=1', 'jdupont');
  await shot('01_connexion', 'connexion');
  await win.selectOption('.login select', 'jdupont');
  await win.click('text=▶ Mode démonstration');
  await attendre(() => App.state.connected && $('#ex-tbl table'));
  ok(await win.evaluate(() => App.state.profile === 'Contrôle total' && App.state.demo), 'mode démonstration : connecté en Contrôle total');
  await attendre(() => $$('#ex-tbl tbody tr').length > 3);
  const lignes = await win.evaluate(() => $$('#ex-tbl tbody tr').map(t => t.textContent));
  ok(lignes.some(l => /Comptes rendus/.test(l)) && lignes.some(l => /Lisez-moi/.test(l)), 'explorateur : contenu de « Documents partagés »');
  // ouvrir un dossier, sélectionner un PDF : aperçu
  await win.dblclick('#ex-tbl tbody tr:has-text("Comptes rendus")');
  await attendre(() => App.folder.endsWith('/Comptes rendus') && $$('#ex-tbl tbody tr').length === 2);
  await win.click('#ex-tbl tbody tr:has-text("COPIL")');
  await attendre(() => $('#ex-pv iframe.pv-frame'), null, 10000).catch(() => {});
  ok(await win.evaluate(() => !!$('#ex-pv iframe.pv-frame') && /En relecture/.test($('#ex-pv').textContent)), 'aperçu PDF et propriétés');
  await win.waitForTimeout(800);
  await shot('02_explorateur', 'explorateur');
  // sous-sites dans l'arborescence
  await win.click('#ex-tree .tree-node:has-text("Projet ATLAS")');
  await attendre(() => $$('#ex-tree .tree-node').some(t => /Documents ATLAS/.test(t.textContent)));
  await win.click('#ex-tree .tree-node:has-text("Documents ATLAS")');
  await attendre(() => App.folder === '/atlas/Documents' && $$('#ex-tbl tbody tr').some(t => /Essais/.test(t.textContent)));
  await win.dblclick('#ex-tbl tbody tr:has-text("Essais")'); await attendre(() => $$('#ex-tbl tbody tr').some(t => /Plan d'essais/.test(t.textContent)));
  ok(true, 'navigation : sous-site › bibliothèque › dossier');
  await shot('02b_sous_site', 'sous_sites');
  await win.click('#ex-tree .tree-node:has-text("Autres sites accessibles")');
  await attendre(() => $$('#ex-tree .tree-node').filter(t => /Lot 2/.test(t.textContent)).length >= 1);
  ok(true, 'autres sites accessibles');
  await win.click('#ex-tree .tree-node:has-text("Comptes rendus")');
  await attendre(() => App.folder.endsWith('/Comptes rendus'));
  // indicateurs
  await win.click('#ex-tbl tbody tr:has-text("CR réunion")');
  await win.click('#ex-bar >> text=🏷 Indicateurs');
  await win.waitForSelector('.modal .form');
  await win.evaluate(() => { const s = $$('.modal select').find(x => [...x.options].some(o => o.value === 'Obsolète')); s.value = 'Diffusé'; s.dispatchEvent(new Event('change')); });
  await win.click('.modal .chips button:has-text("Facture")');
  await shot('03_indicateurs', 'indicateurs');
  await win.click('.modal .btn.pri');
  await attendre(() => /Facture/.test(($$('#ex-tbl tbody tr').find(t => /CR réunion/.test(t.textContent)) || {}).textContent || ''));
  ok(true, 'indicateurs posés (Statut, Facture)');
  // dépôt par l'API de l'interface (fichiers locaux)
  const loc = path.join(data, 'local'); fs.mkdirSync(path.join(loc, 'Sous dossier'), { recursive: true });
  fs.writeFileSync(path.join(loc, 'Facture EDF mars.pdf'), '%PDF-1.4 test'); fs.writeFileSync(path.join(loc, 'Sous dossier', 'Note interne.txt'), 'note');
  const dep = await win.evaluate(f => api.svc('upload', App.lib, [App.folder], [f]), path.join(loc, 'Facture EDF mars.pdf'));
  ok(dep[0].ok, 'dépôt d\'un fichier du PC');
  await win.evaluate(() => Explorateur.refresh()); await attendre(() => $$('#ex-tbl tbody tr').some(t => /Facture EDF/.test(t.textContent)));
  // nouveau dossier + renommer via fenêtres
  await win.click('#ex-bar >> text=＋ Dossier'); await win.fill('.modal input', 'Dossier test UI'); await win.click('.modal .btn.pri');
  await attendre(() => $$('#ex-tbl tbody tr').some(t => /Dossier test UI/.test(t.textContent)));
  ok(true, 'création de dossier');
  // glisser-déposer interne : déplacer un document sur un dossier, puis « Annuler »
  await win.click('#ex-crumbs a >> nth=0'); await attendre(() => $$('#ex-tbl tbody tr').some(t => /Lisez-moi/.test(t.textContent)) && App.folder === '/Documents partages');
  await win.dragAndDrop('#ex-tbl tbody tr:has-text("Lisez-moi.txt")', '#ex-tbl tbody tr:has-text("Procédures")');
  await attendre(() => !$$('#ex-tbl tbody tr').some(t => /Lisez-moi/.test(t.textContent)));
  ok(await win.evaluate(() => /déplacé/.test($('#toast').textContent)), 'glisser-déposer : document déplacé dans un dossier');
  await win.click('#toast button:has-text("Annuler")');
  await attendre(() => $$('#ex-tbl tbody tr').some(t => /Lisez-moi/.test(t.textContent)));
  ok(true, 'déplacement annulé');
  // couper / coller au clavier
  await win.click('#ex-tbl tbody tr:has-text("Lisez-moi.txt") td:nth-child(2)');
  await win.keyboard.press('Control+x');
  await win.dblclick('#ex-tbl tbody tr:has-text("Procédures")'); await attendre(() => App.folder.endsWith('/Procédures'));
  await win.keyboard.press('Control+v');
  await attendre(() => $$('#ex-tbl tbody tr').some(t => /Lisez-moi/.test(t.textContent)));
  ok(true, 'couper / coller (Ctrl+X, Ctrl+V)');
  await win.keyboard.press('Alt+ArrowLeft'); await attendre(() => App.folder === '/Documents partages' && $$('#ex-tbl tbody tr').length > 3);
  ok(true, 'retour au dossier précédent (Alt+←)');
  // menu du clic droit dans le vide, puis sur une sélection multiple
  await win.dblclick('#ex-tbl tbody tr:has-text("Comptes rendus")'); await attendre(() => App.folder.endsWith('/Comptes rendus') && $$('#ex-tbl tbody tr').some(t => /Dossier test UI/.test(t.textContent)));
  await win.click('#ex-tbl', { button: 'right', position: { x: 300, y: 500 } });
  ok(await win.evaluate(() => /Nouveau dossier/.test($('.menu').textContent) && /Tout sélectionner/.test($('.menu').textContent)), 'menu du clic droit dans le dossier');
  await win.keyboard.press('Escape'); await win.evaluate(() => $$('.menu').forEach(m => m.remove()));
  await win.click('#ex-tbl tbody tr:has-text("Facture EDF") input[type=checkbox]');
  await win.click('#ex-tbl tbody tr:has-text("Dossier test UI") input[type=checkbox]');
  ok(await win.evaluate(() => /2 sélectionné/.test($('#ex-sel').textContent)), 'sélection multiple par cases à cocher');
  await win.click('#ex-tbl tbody tr:has-text("Facture EDF")', { button: 'right' });
  ok(await win.evaluate(() => /Supprimer \(2\)/.test($('.menu').textContent) && /Renommer en série/.test($('.menu').textContent)), 'menu du clic droit sur la sélection');
  await shot('03b_menu', 'menu_clic_droit');
  await win.evaluate(() => $$('.menu').forEach(m => m.remove()));
  await win.keyboard.press('Delete'); await win.click('.modal .btn.ko');
  await attendre(() => !$$('#ex-tbl tbody tr').some(t => /Facture EDF|Dossier test UI/.test(t.textContent)));
  ok(true, 'suppression de la sélection (touche Suppr)');
  // droits d'un dossier
  await win.click('#ex-tbl tbody tr:has-text("CR COPIL") td:nth-child(2)');
  await win.click('#ex-bar >> text=🔐 Droits'); await win.waitForSelector('.modal table.grid');
  ok(await win.evaluate(() => /héritées/.test($('.modal').textContent) && $$('.modal tbody tr').length === 3), 'droits d\'un document (hérités, 3 groupes)');
  await fermer();
  // recherche
  await win.click('#nav >> text=Recherche');
  await win.fill('#v-recherche .head input[type=search]', '#facture'); await win.click('#v-recherche >> text=Rechercher');
  await attendre(() => /\d+ document/.test($('#rc-n').textContent) && $$('#rc-res tbody tr').length >= 2);
  ok(await win.evaluate(() => $$('#rc-res tbody tr').every(t => /Facture/.test(t.textContent))), 'recherche par indicateur');
  await shot('04_recherche', 'recherche');
  await win.evaluate(() => { $('#v-recherche select').value = 'texte'; }); await win.fill('#v-recherche .head input[type=search]', 'ATLAS'); await win.click('#v-recherche >> text=Rechercher');
  await attendre(() => $$('#rc-res tbody tr').length >= 2 && /Extrait/.test($('#rc-res thead').textContent));
  ok(true, 'recherche dans le contenu (SharePoint)');
  // archivage PC -> SharePoint
  await win.click('#nav >> text=Archivage');
  const archLib = await win.evaluate(() => App.state.libs.find(l => l.title === 'Archives').id);
  await win.evaluate(([src, lib]) => { Archivage.st = { src, dest: { lib, url: '/Archives/2025', name: '2025' }, ops: null }; Archivage.show(null, { tab: 'pc' }); }, [loc, archLib]);
  await win.click('#v-archivage >> text=🔎 Analyser');
  await attendre(() => $$('#ar-res tbody tr').length === 2);
  ok(await win.evaluate(() => $$('#ar-res tbody tr').every(t => /envoyer/.test(t.textContent))), 'archivage : analyse (2 fichiers à envoyer)');
  await shot('05_archivage', 'archivage');
  await win.click('#v-archivage >> text=⤒ Archiver'); await win.click('.modal .btn.pri');
  await attendre(() => /Archivage terminé/.test($('#ar-res').textContent), null, 20000);
  ok(await win.evaluate(() => /2 envoyé/.test($('#ar-res').textContent)), 'archivage : 2 fichiers envoyés, rapport');
  // structure
  await win.click('#v-archivage .tabs >> text=Structure d\'archivage'); await attendre(() => $$('#ar-body .pick div').length >= 5);
  ok(true, 'structure d\'archivage : aperçu');
  // table de suivi
  await win.click('#nav >> text=Table de suivi'); await attendre(() => $$('#sv-body tbody tr').length > 8);
  ok(await win.evaluate(() => /Conserver jusqu/.test($('#sv-body thead').textContent)), 'table de suivi');
  await shot('06_suivi', 'suivi');
  // validation
  await win.click('#nav >> text=Validation'); await attendre(() => $$('#va-body tbody tr').length >= 1);
  ok(await win.evaluate(() => /COPIL/.test($('#va-body').textContent)), 'validation : document à relire');
  await shot('07_validation', 'validation');
  await win.click('#va-body >> text=✔ Valider'); await win.click('.modal .btn.pri');
  await attendre(() => /Aucun document/.test($('#va-body').textContent));
  ok(true, 'document validé');
  // droits
  await win.click('#nav >> text=Droits'); await attendre(() => $$('#dr-body tbody tr').length >= 4);
  ok(await win.evaluate(() => /Paul Lecteur/.test($('#dr-body').textContent) && /Visiteurs/.test($('#dr-body').textContent)), 'droits : personnes, groupes, niveaux');
  await shot('08_droits', 'droits');
  // tableau de bord
  await win.click('#nav >> text=Tableau de bord'); await attendre(() => $$('#tb-body .kpi').length === 8);
  await shot('09_tableau', 'tableau');
  ok(await win.evaluate(() => +$('#tb-body .kpi .v').textContent >= 9), 'tableau de bord');
  // journal
  await win.click('#nav >> text=Journal'); await attendre(() => $$('#jn-body tbody tr').length >= 3);
  ok(await win.evaluate(() => /Archivage/.test($('#jn-body').textContent)), 'journal des opérations');
  // paramètres
  await win.click('#nav >> text=Paramètres');
  for (const t of ['Indicateurs', 'Profils', 'Archivage', 'Diffusion et validation', 'Conservation', 'Alertes', 'Réglages partagés', 'Données']) { await win.click(`#v-parametres .tabs >> text=${t}`); await win.waitForTimeout(150); }
  await win.click('#v-parametres .tabs >> text=Mise à jour'); await win.waitForSelector('#mj-chk');
  ok(await win.evaluate(() => /Version installée/.test($('#pa-body').textContent)), 'paramètres : onglets et mise à jour');
  await shot('10_mise_a_jour', 'mise_a_jour');
  // aide
  await win.click('#nav >> text=Aide'); await attendre(() => $$('.aide nav a').length > 10);
  ok(true, 'aide intégrée');
  // connexion par la page du site (fenêtre de connexion, mêmes cookies que GestSP), sur un second SharePoint simulé
  const { MockSharePoint } = require('../src/main/mocksp');
  const sp2 = new MockSharePoint({ title: 'Site de test (page de connexion)' }); const url2 = await sp2.start();
  await win.evaluate(() => api.disconnect().then(st => App.setState(st)));
  const pLogin = win.evaluate(u => App.connecte(() => api.browserLogin(u)).then(st => !!(st && st.connected)), url2);
  const fen = await app.waitForEvent('window', { timeout: 15000 });
  await fen.waitForSelector('input[type=password]');
  await fen.fill('input[type=text]', 'mmartin'); await fen.fill('input[type=password]', 'demo'); await fen.check('input[type=checkbox]');
  await fen.click('input[type=submit]');
  ok(await pLogin, 'connexion par la page du site (fenêtre de connexion)');
  ok(await win.evaluate(() => App.state.user.title === 'Marie Martin' && App.state.authUsed === 'navigateur' && App.state.profile === 'Utilisateur'), 'session de la page reprise par GestSP (profil Utilisateur)');
  await attendre(() => $$('#ex-tbl tbody tr').length > 3);
  ok(await win.evaluate(() => !$$('#ex-tbl tbody tr').some(t => /Confidentiel/.test(t.textContent))), 'droits SharePoint respectés (dossier confidentiel invisible)');
  await sp2.stop();
  // profil Lecteur : fonctions grisées
  await win.evaluate(() => api.disconnect().then(st => App.setState(st)));
  await win.selectOption('.login select', 'plecteur'); await win.click('text=▶ Mode démonstration');
  await attendre(() => App.state.connected && App.state.profile === 'Lecteur' && $$('#ex-tbl tbody tr').length > 3);
  ok(await win.evaluate(() => $$('#ex-bar button').filter(b => /Indicateurs|Déposer|Supprimer/.test(b.textContent)).every(b => b.disabled) && !$$('#ex-bar button').find(b => /Diffuser/.test(b.textContent)).disabled === false), 'profil Lecteur : indicateurs, dépôt et suppression désactivés');
  await shot('11_lecteur');
  ok(!errors.length, 'aucune erreur JavaScript' + (errors.length ? ' : ' + errors.join(' | ') : ''));
  await app.close();
  console.log(fail ? `✗ ${fail} échec(s) sur ${n}` : `✓ ${n} vérifications d'interface réussies`);
  process.exit(fail ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });
