/* Test d'interface de bout en bout (Electron + Playwright, sous Xvfb) : xvfb-run -a node test/ui_smoke.js
   Faux serveur HelloAsso (jeton qui expire pendant l'import), ancien classeur Excel synthétique. */
'use strict';
const { _electron: electron } = require('playwright-core');
const path = require('path'), fs = require('fs'), os = require('os');
const XLSX = require('xlsx');
const F = require('./fake_helloasso');
const OUT = process.env.SHOTS || '/tmp/shots-aac'; fs.mkdirSync(OUT, { recursive: true });
const DATA = fs.mkdtempSync(path.join(os.tmpdir(), 'aac-ui-'));
const errors = [];
const verif = (c, m) => { if (!c) throw new Error('échec : ' + m); console.log('  ✓ ' + m); };

/* ancien classeur (données fictives, mêmes colonnes que HelloAsso_Interface_Excel.xlsm) */
function classeur() {
  const f = path.join(DATA, 'HelloAsso_Interface_Excel.xlsx');
  const wb = XLSX.utils.book_new();
  const H = ['order_id', 'order_date', 'payer_first_name', 'payer_last_name', 'payer_email', 'payment_date', 'detail_amount_eur', 'state', 'payment_means', 'detail_commande'];
  XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet([['Interface HelloAsso → Excel']]), 'Interface');
  XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet([H]), 'Adhesions');
  XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet([H,
    [500, '2025-12-18T23:09:15+01:00', 'Jean', 'Dupont', 'jean@example.org', '', 'Brut : 32,00 €', 'ValidÃ©', 'Card', '1x Adhésion Ouvrant-Droit CEA - 10,00 €\nBricolage-CEA - 2,00 €\nSTL- CEA - 5,00 €\n1x Adhésion Ayant-Droit CEA >18ans et conjoint - 10,00 €\nSTL- Ayant droit >18ans - 5,00 €'],
    [501, '2026-03-11T10:14:26+01:00', 'Karine', 'Robert', 'karine@example.org', '', 'Brut : 15,00 €', 'ValidÃ©', 'Card', '1x Adhésion Ouvrant-Droit CEA - 10,00 €\nBiodividersité-CEA - 5,00 €']]), 'Adhesions 2025-2026');
  XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet([['Paramètres HelloAsso'], [], ['Paramètre', 'Valeur'], ['organization_slug', 'asso-test'], ['client_id', 'id-test'], ['client_secret', 'secret-test']]), 'Parametres');
  XLSX.writeFile(wb, f);
  return f;
}

(async () => {
  const S = await F.demarrer({ dureeJeton: 2 });
  fs.writeFileSync(path.join(DATA, 'config.json'), JSON.stringify({ fullscreen: false, deviceName: 'TEST', saison: '2026-2027', majAuto: false, zoom: '1' }));
  const app = await electron.launch({ executablePath: require('electron'), args: [process.env.APP_PATH || path.join(__dirname, '..'), '--no-sandbox'],
    env: Object.assign({}, process.env, { AAC_DATA_DIR: DATA, AAC_HELLOASSO_BASE: S.base }) });
  try {
    const win = await app.firstWindow();
    win.on('console', m => { if (m.type() === 'error') errors.push(m.text().slice(0, 120)); });
    win.on('pageerror', e => errors.push('pageerror: ' + e.message));
    await app.evaluate(({ BrowserWindow }) => { const w = BrowserWindow.getAllWindows()[0]; w.unmaximize(); w.setSize(1366, 860); });
    const shot = async n => { await win.waitForTimeout(350); await win.screenshot({ path: path.join(OUT, n + '.png') }); };
    const mockOpen = f => app.evaluate(({ dialog }, f) => { dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [f] }); }, f);
    await app.evaluate(({ dialog, shell }, out) => { dialog.showSaveDialog = async (w, o) => ({ canceled: false, filePath: out + '/' + String((o && o.defaultPath) || 'x').split(/[\\/]/).pop() }); shell.openPath = async () => ''; shell.openExternal = async () => {}; }, OUT);
    await win.waitForSelector('.tile');
    verif(/Identifiants HelloAsso non renseignés/.test(await win.textContent('#view')), 'accueil : identifiants manquants signalés');
    await shot('01_accueil_vide');

    // 1) reprise de l'ancien classeur : saison 2025-2026 et identifiants
    await win.click('[data-go=importer] >> nth=0'); await win.waitForSelector('#x-go');
    await mockOpen(classeur()); await win.click('#x-go');
    await win.waitForSelector('.modal [data-sa]');
    verif(await win.inputValue('.modal [data-sa="Adhesions 2025-2026"]') === '2025-2026', 'classeur : saison déduite du nom de l\'onglet');
    verif(await win.$('.modal [data-on="Adhesions"]') === null, 'classeur : onglet Adhesions vide non proposé');
    await shot('02_reprise_classeur');
    await win.click('.modal .btn.pri'); await win.waitForSelector('.modal', { state: 'detached' });
    const cfg = JSON.parse(fs.readFileSync(path.join(DATA, 'config.json'), 'utf8'));
    verif(cfg.slug === 'asso-test' && cfg.clientId === 'id-test' && cfg.secret && !cfg.secret.includes('secret-test'), 'identifiants repris, client_secret non écrit en clair');

    // 2) import HelloAsso de la saison 2026-2027 (le jeton expire pendant l'import)
    await win.waitForSelector('#i-go');
    await win.click('#i-go');
    await win.waitForSelector('#i-res .alerts li', { timeout: 60000 });
    const res = await win.textContent('#i-res');
    await shot('03_import_termine');
    verif(/7 commande\(s\), 9 personne\(s\)/.test(res), 'import : 7 commandes, 9 personnes (' + res.slice(0, 120) + ')');
    verif(/7 nouveau\(x\) justificatif/.test(res), 'import : 7 justificatifs téléchargés');
    verif(S.stats.refus429 === 1, 'import : reprise après HTTP 429');
    const pdfs = fs.readdirSync(path.join(DATA, 'justificatifs', '2026-2027'));
    verif(pdfs.length === 7, 'justificatifs dans AAC_Gestion_donnees/justificatifs/2026-2027');
    const journal = await win.textContent('#i-log');
    verif(/Import terminé/.test(journal), 'journal de l\'import affiché');

    // 3) adhérents : filtre par section, fiche, suivi
    await win.click('#b-home'); await win.waitForSelector('.stat');
    await shot('04_accueil');
    verif(/9\s*adhérents/.test(await win.textContent('.stats')), 'accueil : 9 adhérents pour la saison');
    await win.click('[data-go=adherents]'); await win.waitForSelector('#a-res table');
    await win.selectOption('#a-sec', 'STL');
    verif(/3 personne\(s\)/.test(await win.textContent('#a-res')), 'filtre section STL : 3 personnes');
    await shot('05_adherents_stl');
    await win.fill('#a-q', 'léa'); await win.waitForTimeout(100);
    await win.click('#a-res tbody tr'); await win.waitForSelector('.modal');
    const fiche = await win.textContent('.modal');
    verif(/MARTIN Camille/.test(fiche) && /Moins de 18 ans/.test(fiche) && /camille\.martin@example\.org/.test(fiche), 'fiche : ayant-droit, ouvrant-droit et payeur');
    await win.check('.modal [data-k=carte_remise]'); await win.fill('.modal [data-k=note]', 'Carte donnée le 24/12');
    await shot('06_fiche');
    await win.click('.modal .btn.pri'); await win.waitForSelector('.modal', { state: 'detached' });
    await win.fill('#a-q', ''); await win.selectOption('#a-sec', ''); await win.selectOption('#a-suivi', 'carte');
    verif(/8 personne\(s\)/.test(await win.textContent('#a-res')), 'filtre « carte non remise » : 8 personnes');

    // 4) sections
    await win.click('#b-home'); await win.click('[data-go=sections]'); await win.waitForSelector('table.t');
    const txt = await win.textContent('table.t');
    verif(/Biodiversité/.test(txt) && /Astronomie/.test(txt) && !/Biodividersité/.test(txt), 'sections : noms normalisés');
    await shot('07_sections');
    await win.click('table.t tbody tr >> text=STL'); await win.waitForSelector('#l-pdf');
    await shot('08_section_stl');
    await win.click('#l-pdf'); await win.waitForTimeout(1200);
    verif(fs.existsSync(path.join(OUT, 'Section_STL_2026-2027.pdf')), 'PDF de la liste d\'émargement');

    // 5) commandes et justificatifs ; export Excel
    await win.click('#b-home'); await win.click('[data-go=commandes]'); await win.waitForSelector('#c-res table');
    verif((await win.$$('#c-res [data-f]')).length === 7, 'commandes : 7 justificatifs PDF');
    verif(/Remboursé/.test(await win.textContent('#c-res')), 'commande remboursée signalée');
    await shot('09_commandes');
    verif(/dons 5,00/.test((await win.textContent('#c-res')).replace(/\u202f|\u00a0/g, ' ')), 'commandes : dons séparés des adhésions');
    await win.selectOption('#c-mois', '2026-10');
    verif(/5 commande\(s\)/.test(await win.textContent('#c-res')), 'commandes : filtre par mois (octobre : 5)');
    await win.click('#b-home'); await win.click('#t-export'); await win.waitForSelector('.modal #ex-deb');
    await win.click('.modal .btn.pri'); await win.waitForTimeout(2500);
    const xl = path.join(OUT, 'AAC_adhesions_2026-2027.xlsx');
    verif(fs.existsSync(xl), 'export Excel enregistré');
    const wb = XLSX.readFile(xl);
    verif(wb.SheetNames.join() === 'Adhesions,Personnes,Sections,Synthese,Mois,Dons', 'export : onglets Adhesions, Personnes, Sections, Synthese, Mois, Dons');
    const P = XLSX.utils.sheet_to_json(wb.Sheets.Personnes);
    verif(P.length === 9 && P.some(r => r['Prénom'] === 'Alex' && r['Téléphone'] === '0655667788' && r['Section STL'] === 'X'), 'export Personnes : coordonnées et sections cochées');
    verif(XLSX.utils.sheet_to_json(wb.Sheets.Dons).length === 1, 'export : le don figure dans l\'onglet Dons');

    // statistiques : graphiques, période
    await win.click('#b-home'); await win.click('[data-go=stats]'); await win.waitForSelector('svg.chart');
    verif((await win.$$('svg.chart')).length === 3, 'statistiques : 3 graphiques');
    const st = (await win.textContent('.stats')).replace(/\u202f|\u00a0/g, ' ');
    verif(/5,00 €\s*dons · 1 don/.test(st) && /161,00 €\s*versés · 6 commande\(s\) · 1 remboursée/.test(st), 'statistiques : dons distingués, commande remboursée exclue (' + st.replace(/\s+/g, ' ').slice(0, 160) + ')');
    await win.hover('svg.chart path[data-tip]'); await win.waitForTimeout(200);
    const tipTxt = await win.textContent('#ch-tip');
    verif(/sept\. 2026 · \S+ : .*€/.test(tipTxt), 'info-bulle au survol d\'une barre (' + tipTxt + ')');
    await shot('09b_statistiques');
    await win.selectOption('#st-mode', 'montants'); await win.selectOption('#st-deb', '2026-10'); await win.waitForTimeout(300);
    verif(/4 commande\(s\)/.test(await win.textContent('.stats')), 'statistiques : période d\'octobre');
    verif(/Biodiversité\s*30,00/.test((await win.textContent('#st-res')).replace(/\u202f|\u00a0/g, ' ')), 'statistiques : répartition par section sans la commande remboursée');
    await shot('09c_statistiques_octobre');
    await win.click('#st-pdf'); await win.waitForTimeout(1500);
    verif(fs.existsSync(path.join(OUT, 'Statistiques_2026-2027.pdf')), 'PDF des statistiques');

    // colonnes choisies : liste des adhérents et export par période
    await win.click('#b-home'); await win.click('[data-go=config] >> nth=0'); await win.click('.tabs button[data-t=colonnes]'); await win.waitForSelector('#co-export');
    await win.click('[data-rien=co-export]');
    for (const k of ['email', 'prenom', 'nom']) await win.check(`#co-export [data-col=${k}] input`);
    await win.click('#co-export [data-col=nom] [data-up]');
    await win.uncheck('#co-ecran [data-col=telephone] input');
    await shot('12_config_colonnes');
    await win.click('#co-save'); await win.waitForTimeout(300);
    await win.click('#b-home'); await win.click('[data-go=adherents]'); await win.waitForSelector('#a-res table');
    verif(!/Téléphone/.test(await win.textContent('#a-res thead')), 'liste des adhérents : colonne Téléphone retirée');
    await win.selectOption('#a-mois', '2026-09');
    verif(/4 personne\(s\)/.test(await win.textContent('#a-res')), 'adhérents : filtre par mois (septembre : 4)');
    await win.click('#b-home'); await win.click('#t-export'); await win.waitForSelector('.modal #ex-deb');
    await win.selectOption('.modal #ex-deb', '2026-10'); await win.click('.modal .btn.pri'); await win.waitForTimeout(2500);
    const xl2 = path.join(OUT, 'AAC_adhesions_2026-2027_2026-10_fin.xlsx');
    verif(fs.existsSync(xl2), 'export d\'une période (nom de fichier avec les mois)');
    const P2 = XLSX.utils.sheet_to_json(XLSX.readFile(xl2).Sheets.Personnes, { header: 1 });
    verif(JSON.stringify(P2[0]) === JSON.stringify(['Nom', 'Prénom', 'Email']) && P2.length === 6, 'export Personnes : colonnes choisies et période (' + JSON.stringify(P2[0]) + ', ' + (P2.length - 1) + ' lignes)');

    // 6) saison précédente (ancien classeur) via le sélecteur
    await win.selectOption('#s-saison', '2025-2026'); await win.waitForTimeout(400);
    verif(/3\s*adhérents/.test(await win.textContent('.stats')), 'saison 2025-2026 : 3 adhérents repris du classeur');
    await shot('10_saison_precedente');

    // 7) configuration et aide
    await win.click('#b-home'); await win.click('[data-go=config] >> nth=0'); await win.click('.tabs button[data-t=ha]'); await win.waitForSelector('#h-test');
    await win.click('#h-test'); await win.waitForSelector('#h-res .alerts');
    verif(/Connexion réussie : 2 formulaire/.test(await win.textContent('#h-res')), 'test de connexion HelloAsso');
    verif(await win.inputValue('[data-k=secret]') === '', 'client_secret jamais affiché');
    await shot('11_config_helloasso');
    for (const t of ['saison', 'maj', 'poste']) { await win.click(`.tabs button[data-t=${t}]`); await win.waitForTimeout(300); await shot('12_config_' + t); }
    await win.click('.tabs button[data-t=saison]'); await win.waitForSelector('[data-del]');
    await win.keyboard.press('F1'); await win.waitForSelector('.modal iframe'); await win.waitForTimeout(500);
    const aide = await win.frameLocator('.modal iframe').locator('h1').textContent();
    verif(/Configuration/.test(aide), 'aide contextuelle (F1)');
    await shot('13_aide');
    await win.click('.modal [data-x]');
    verif(!errors.length, 'aucune erreur dans la page' + (errors.length ? ' : ' + errors.join(' | ') : ''));
    console.log(`✓ test d'interface réussi (captures : ${OUT})`);
  } finally { await app.close().catch(() => {}); S.fermer(); }
})().catch(e => { console.error(e); console.error(errors.join('\n')); process.exit(1); });
