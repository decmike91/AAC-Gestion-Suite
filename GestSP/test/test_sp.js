'use strict';
/* Client REST contre le SharePoint de démonstration : connexion FBA (asmx, formulaire), lecture, écriture, droits, versions */
const assert = require('assert'), fs = require('fs'), os = require('os'), path = require('path');
const { MockSharePoint } = require('../src/main/mocksp');
const { SharePointClient, SPError, AuthError, q, sanitizeName, parseForms } = require('../src/main/sp');
let n = 0; const ok = (c, m) => { assert.ok(c, m); n++; };
(async () => {
  const m = new MockSharePoint(); const url = await m.start();
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'gsp-sp-'));
  ok(q("/a/Rapport d'activité (2).pdf") === "/a/Rapport%20d%27%27activit%C3%A9%20%282%29.pdf", 'échappement des URL REST');
  ok(sanitizeName(' a:b?.pdf ') === 'a_b_.pdf' && sanitizeName('..') === '_', 'noms compatibles SharePoint');
  ok(parseForms('<form action="x.aspx?a=1&amp;b=2"><input type=hidden name=__VIEWSTATE value="v"><input type="password" name="p"></form>')[0].action === 'x.aspx?a=1&b=2', 'lecture du formulaire ASP.NET');
  for (const meth of ['asmx', 'form']) { const c = new SharePointClient(url + '/_layouts/15/start.aspx', { authMethod: meth }); const u = await c.login('jdupont', 'demo'); ok(u.title === 'Jean Dupont' && c.authUsed === meth && c.siteUrl === url, `connexion ${meth}`); }
  await assert.rejects(new SharePointClient(url).login('jdupont', 'faux'), AuthError); n++;
  const c = new SharePointClient(url); await c.login('mmartin', 'demo');
  const libs = await c.libraries(url); const lib = libs.find(l => l.title === 'Documents partagés');
  ok(libs.length === 3 && lib.rootUrl === '/Documents partages', 'bibliothèques');
  ok((await c.rights(lib)).label() === 'Modification', 'droits effectifs (Modification)');
  let items = await c.listFolder(lib, lib.rootUrl);
  ok(!items.some(i => i.name === 'Forms' || i.name === 'Confidentiel') && items.some(i => i.name === 'Partenaires'), 'dossier Forms masqué, dossier confidentiel invisible');
  // dossiers, envoi, métadonnées
  const f = await c.ensureFolderPath(lib, lib.rootUrl, 'Essais/2026/Lot A', new Set());
  ok(f === '/Documents partages/Essais/2026/Lot A' && await c.exists(lib, f, true), 'création d\'arborescence');
  const it = await c.upload(lib, f, Buffer.from('bonjour'), 'Note: essai?.txt');
  ok(it.name === 'Note_ essai_.txt' && it.id > 0, 'envoi d\'un fichier (nom corrigé)');
  await assert.rejects(c.upload(lib, f, Buffer.from('x'), 'Note_ essai_.txt'), e => e.status === 400); n++;
  await c.setFields(lib, it.id, { GSP_Statut: 'Brouillon', GSP_Indicateurs: ['Travail', 'Note'], GSP_DateRevue: '2027-01-15' }, { GSP_Statut: 'Choice', GSP_Indicateurs: 'MultiChoice', GSP_DateRevue: 'DateTime' });
  const info = await c.fileInfo(lib, it.url);
  ok(info.fields.GSP_Statut === 'Brouillon' && info.fields.GSP_Indicateurs.join() === 'Travail,Note' && /^2027-01-15/.test(info.fields.GSP_DateRevue), 'métadonnées (choix, choix multiple, date)');
  // gros fichier : envoi par morceaux
  const big = Buffer.alloc(23 * 1024 * 1024, 7); const old = [SharePointClient.CHUNK, SharePointClient.CHUNK_THRESHOLD];
  SharePointClient.CHUNK = 10 * 1048576; SharePointClient.CHUNK_THRESHOLD = 5 * 1048576; let last = 0;
  const bi = await c.upload(lib, f, { size: big.length, read: async (o, l) => big.subarray(o, o + l) }, 'gros.bin', { progress: d => { last = d; } });
  [SharePointClient.CHUNK, SharePointClient.CHUNK_THRESHOLD] = old;
  ok(bi.size === big.length && last === big.length && m.find(bi.url).item.data.equals(big), 'envoi par morceaux (3 × 10 Mo max)');
  // téléchargement
  const dest = await c.download(lib, it.url, path.join(tmp, 'sous', 'n.txt'));
  ok(fs.readFileSync(dest, 'utf8') === 'bonjour', 'téléchargement en flux');
  // renommer, déplacer, copier, corbeille
  const r1 = await c.rename(lib, info, 'Note renommée.txt'); ok(r1.endsWith('/Note renommée.txt') && await c.exists(lib, r1, false), 'renommer un fichier');
  const fo = (await c.listFolder(lib, '/Documents partages/Essais/2026')).find(x => x.isFolder);
  ok((await c.rename(lib, fo, 'Lot B')).endsWith('/Lot B') && await c.exists(lib, '/Documents partages/Essais/2026/Lot B/Note renommée.txt', false), 'renommer un dossier (contenu suivi)');
  const cp = await c.copy(lib, { name: 'Note renommée.txt', url: '/Documents partages/Essais/2026/Lot B/Note renommée.txt', isFolder: false }, '/Documents partages/Essais/2026/Lot B');
  ok(/ - copie\.txt$/.test(cp), 'copie dans le même dossier : « - copie »');
  const mv = await c.move(lib, { name: 'Lot B', url: '/Documents partages/Essais/2026/Lot B', isFolder: true }, '/Documents partages/Essais');
  ok(await c.exists(lib, mv + '/gros.bin', false), 'déplacement de dossier');
  await assert.rejects(c.move(lib, { name: 'Essais', url: '/Documents partages/Essais', isFolder: true }, '/Documents partages/Essais/Lot B'), /lui-même/); n++;
  const arch = libs.find(l => l.title === 'Archives');
  await c.move(lib, { name: 'gros.bin', url: mv + '/gros.bin', isFolder: false }, '/Archives/2024');
  ok(await c.exists(arch, '/Archives/2024/gros.bin', false), 'déplacement vers une autre bibliothèque');
  await c.recycle(lib, { name: 'Essais', url: '/Documents partages/Essais', isFolder: true }); ok(!(await c.exists(lib, '/Documents partages/Essais', true)), 'mise à la corbeille');
  // suivi : lecture paginée
  for (let i = 0; i < 30; i++) await c.upload(lib, lib.rootUrl, Buffer.from('x' + i), `lot_${i}.txt`);
  const docs = await c.allDocuments(lib, ['GSP_Statut']);
  ok(docs.length >= 38 && docs.every(d => !d.isFolder) && !docs.some(d => /Confidentiel/.test(d.url)), 'tous les documents (pages, droits respectés)');
  const page = await c.getJson(`/_api/web/lists(guid'${lib.id}')/items?$top=10`); ok(page.d.__next && page.d.results.length === 10, 'pagination __next');
  // versions et extraction
  const cr = '/Documents partages/Comptes rendus/CR réunion projet 2026-11-04.docx';
  let vs = await c.versions(lib, cr); ok(vs.length === 2 && vs[0].current && vs[0].label === '2.0' && vs[1].label === '1.0', 'historique des versions');
  const vf = await c.downloadVersion(lib, vs[1], path.join(tmp, 'v1.docx')); ok(/Première version/.test(fs.readFileSync(vf, 'utf8')), 'téléchargement d\'une ancienne version');
  await c.checkout(lib, cr); ok((await c.fileInfo(lib, cr)).checkedOutBy === 'Marie Martin', 'extraction');
  await c.checkin(lib, cr, 'relu', true); vs = await c.versions(lib, cr); ok(vs[0].label === '3.0' && !(await c.fileInfo(lib, cr)).checkedOutBy, 'archivage d\'une version majeure');
  await c.restoreVersion(lib, cr, '1.0'); ok((await c.readBytes(lib, cr)).toString().startsWith('Première'), 'restauration d\'une version');
  // droits
  await assert.rejects(c.roleAssignments(lib, null), e => e.accessDenied); n++;
  const a = new SharePointClient(url); await a.login('jdupont', 'demo');
  const ra = await a.roleAssignments(lib, null);
  ok(ra.length === 3 && ra[0].principal.kind === 'Groupe SharePoint' && ra.some(x => x.roles[0].name === 'Contrôle total'), 'affectations de rôles (groupes)');
  const part = (await a.listFolder(lib, lib.rootUrl)).find(x => x.name === 'Partenaires');
  ok(await a.hasUniquePermissions(lib, part.id) && (await a.roleAssignments(lib, part.id)).some(x => /Sophie/.test(x.principal.title)), 'autorisations propres d\'un dossier');
  const rd = await a.roleDefinitions(url); const read = rd.find(r => r.name === 'Lecture');
  const lec = (await a.findPrincipals(url, 'paul'))[0];
  const conf = (await a.listFolder(lib, lib.rootUrl)).find(x => x.name === 'Confidentiel');
  await a.addRole(lib, conf.id, lec.id, read.id);
  const pc = new SharePointClient(url); await pc.login('plecteur', 'demo');
  ok((await pc.listFolder(lib, lib.rootUrl)).some(x => x.name === 'Confidentiel'), 'droit de lecture accordé : dossier visible');
  ok((await a.userRights(url, lec.login, lib, conf.id)).label() === 'Lecture', 'droits effectifs d\'une personne');
  await a.removeRole(lib, conf.id, lec.id, read.id); ok(!(await pc.listFolder(lib, lib.rootUrl)).some(x => x.name === 'Confidentiel'), 'droit retiré');
  await a.breakInheritance(lib, (await a.fileInfo(lib, '/Documents partages/Lisez-moi.txt')).id, true); await a.resetInheritance(lib, 2); ok(!(await a.hasUniquePermissions(lib, 2)), 'arrêt puis rétablissement de l\'héritage');
  const groups = await a.siteGroups(url); const gv = groups.find(g => /Visiteurs/.test(g.title));
  await a.addToGroup(url, gv.id, 'i:0#.f|i2imembershipprovider|sbernard'); ok((await a.groupMembers(url, gv.id)).length === 2, 'ajout à un groupe');
  ok((await a.userGroups(url, (await a.ensureUser(url, 'sbernard')).id)).some(g => g.id === gv.id), 'groupes d\'une personne');
  await a.removeFromGroup(url, gv.id, (await a.ensureUser(url, 'sbernard')).id); ok((await a.groupMembers(url, gv.id)).length === 1, 'retrait d\'un groupe');
  ok((await a.uniqueItems(lib)).length >= 2, 'éléments à autorisations propres');
  // colonnes d'indicateurs
  const created = await a.ensureIndicatorColumns(arch, [{ name: 'Statut', column: 'GSP_Statut', kind: 'Choice', choices: ['A', 'B'] }, { name: 'Indicateurs', column: 'GSP_Indicateurs', kind: 'MultiChoice', choices: ['X'] }]);
  ok(created.join() === 'GSP_Statut,GSP_Indicateurs' && (await a.listFields(arch)).GSP_Statut.title === 'Statut', 'création des colonnes');
  ok((await a.ensureIndicatorColumns(arch, [{ name: 'Statut', column: 'GSP_Statut', kind: 'Choice', choices: ['A', 'B', 'C'] }]))[0] === 'GSP_Statut (valeurs ajoutées)', 'valeurs de choix ajoutées');
  // listes cachées, recherche, alertes
  const lst = await a.createList(url, 'GestSP_Configuration', [{ column: 'GSP_Valeur', kind: 'Note' }]);
  const id = await a.addItem(lst, { Title: 'tags', GSP_Valeur: '[1]' }); await a.updateItem(lst, id, { GSP_Valeur: '[2]' });
  ok((await a.listItems(lst, ['GSP_Valeur']))[0].GSP_Valeur === '[2]' && !(await a.libraries(url)).some(l => l.title === 'GestSP_Configuration'), 'liste cachée de configuration');
  const sr = await pc.search(url, 'atlas'); ok(sr.length >= 3 && sr.every(x => x.url.startsWith('/')) && !sr.some(x => /Confidentiel|Partenaires/.test(x.url)), 'recherche plein texte filtrée par les droits');
  ok((await a.search(url, 'ATLAS', '/Documents partages/Procédures')).length === 1, 'recherche limitée à un dossier');
  ok((await a.modifiedSince(lib, new Date(Date.now() - 60000).toISOString())).length >= 30, 'documents modifiés depuis une date');
  // session expirée : reconnexion automatique
  m.sessions.clear(); ok((await a.currentUser()).title === 'Jean Dupont', 'session expirée : reconnexion automatique');
  const sansMdp = new SharePointClient(url); await sansMdp.login('jdupont', 'demo'); sansMdp._creds = null; m.sessions.clear();
  await assert.rejects(sansMdp.currentUser(), e => e instanceof AuthError || e instanceof SPError); n++;
  // sites et sous-sites
  const sw = await a.subwebs(url); ok(sw.length === 1 && sw[0].title === 'Projet ATLAS' && sw[0].url === url + '/atlas', 'sous-sites du site');
  ok((await a.subwebs(url + '/atlas'))[0].url === url + '/atlas/lot2', 'sous-sites d\'un sous-site');
  const la = await a.libraries(url + '/atlas'); ok(la.length === 1 && la[0].title === 'Documents ATLAS' && la[0].webUrl === url + '/atlas', 'bibliothèques d\'un sous-site (pages du site écartées)');
  ok((await a.listFolder(la[0], la[0].rootUrl)).map(i => i.name).join() === 'Essais,Livrables', 'dossiers d\'une bibliothèque de sous-site');
  ok((await a.searchSites(url)).length === 3, 'sites accessibles (recherche)');
  const sbc = new SharePointClient(url); await sbc.login('sbernard', 'demo');
  ok((await sbc.searchSites(url)).map(w => w.url).join() === [url, url + '/atlas', url + '/atlas/lot2'].join(), 'partenaire : sites accessibles');
  const dsb = (await sbc.libraries(url)).find(l => l.title === 'Documents partagés');
  ok(dsb && (await sbc.listFolder(dsb, dsb.rootUrl)).map(i => i.name).join() === 'Partenaires', 'partenaire : seul le dossier autorisé apparaît');
  const fsb = (await sbc.listFolder(dsb, '/Documents partages/Partenaires')); ok(fsb.length === 1 && /Cahier/.test(fsb[0].name), 'partenaire : contenu du dossier autorisé');
  await assert.rejects(new SharePointClient(url).login('externe', 'demo'), e => e.status === 403 && /pas accès/.test(e.message)); n++;
  ok(new SharePointClient(url + '/atlas/Documents/Forms/AllItems.aspx').siteUrl === url + '/atlas', 'adresse collée d\'une bibliothèque : site retrouvé');
  await m.stop();
  console.log(`✓ ${n} vérifications réussies (client REST)`);
})().catch(e => { console.error(e); process.exit(1); });
