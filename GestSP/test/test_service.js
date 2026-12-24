'use strict';
/* Opérations GestSP de bout en bout contre le SharePoint de démonstration */
const assert = require('assert'), fs = require('fs'), os = require('os'), path = require('path');
const { MockSharePoint } = require('../src/main/mocksp');
const { nodeTransport } = require('../src/main/sp');
const { Service, MANIFEST } = require('../src/main/service');
const C = require('../src/main/core');
const M = require('../src/main/updater');
let n = 0; const ok = (c, m) => { assert.ok(c, m); n++; };
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'gsp-svc-'));
function svc(user) {
  const dir = fs.mkdtempSync(path.join(tmp, user + '-')); const settings = C.mergeSettings({}); const events = [];
  const s = new Service({ dataDir: dir, settings, saveSettings: p => Object.assign(settings, p), transport: () => nodeTransport(), notify: (c, d) => events.push([c, d]), version: 'test' });
  s.events = events; return s;
}
(async () => {
  const m = new MockSharePoint(); const url = await m.start();
  const jd = svc('jdupont'), mm = svc('mmartin'), pl = svc('plecteur');
  let st = await jd.connect({ site: url, username: 'jdupont', password: 'demo' });
  await mm.connect({ site: url, username: 'mmartin', password: 'demo' }); await pl.connect({ site: url, username: 'plecteur', password: 'demo' });
  const D = st.libs.find(l => l.title === 'Documents partagés'), A = st.libs.find(l => l.title === 'Archives');
  ok(st.connected && st.profile === 'Contrôle total' && D.caps.rights_manage, 'connexion, profil Contrôle total');
  ok(pl.state().profile === 'Lecteur' && !pl.state().libs[0].caps.indicators && pl.state().libs[0].caps.diffusion, 'profil Lecteur : indicateurs non, diffusion oui');
  ok(mm.state().profile === 'Utilisateur' && mm.state().libs.find(l => l.id === D.id).caps.multi_deposit && !mm.state().libs[0].caps.rights_manage, 'profil Utilisateur');
  // navigation dans les sous-sites
  const wc = await mm.webContent(url); ok(wc.webs.length === 1 && wc.libs.length === 3, 'contenu du site : bibliothèques et sous-sites');
  const wa = await mm.webContent(wc.webs[0].url); const DA = wa.libs[0];
  ok(DA.title === 'Documents ATLAS' && DA.profile === 'Utilisateur' && wa.webs.length === 1, 'contenu d\'un sous-site (droits, sous-sous-site)');
  ok((await mm.list(DA.id, DA.rootUrl)).items.some(i => i.name === 'Essais') && (await mm.tree(DA.id, DA.rootUrl)).length === 2, 'explorer une bibliothèque de sous-site');
  ok((await mm.sitesAccessibles()).length === 2, 'autres sites accessibles');
  const diag = await jd.diagnostic(); ok(diag.length > 8 && diag.every(x => x.ok), 'diagnostic de connexion');
  const sbs = svc('sbernard'); const st2 = await sbs.connect({ site: url, username: 'sbernard', password: 'demo' });
  const dsb = st2.libs.find(l => l.title === 'Documents partagés');
  ok(dsb && (await sbs.list(dsb.id, dsb.rootUrl)).items.map(i => i.name).join() === 'Partenaires', 'partenaire : dossier autorisé visible à la racine');
  ok((await sbs.webContent(url + '/atlas')).libs[0].profile === 'Utilisateur', 'partenaire : sous-site ATLAS en profil Utilisateur');
  // explorateur
  let ls = await mm.list(D.id, D.rootUrl);
  ok(ls.items[0].isFolder && ls.columns.includes('GSP_Statut') && ls.items.find(i => i.name === 'Lisez-moi.txt').meta.GSP_Statut === 'Validé', 'liste du dossier avec indicateurs');
  ok((await mm.tree(D.id, D.rootUrl)).every(f => f.isFolder), 'arborescence');
  // dépôt multiple
  const loc = path.join(tmp, 'local'); fs.mkdirSync(loc); fs.writeFileSync(path.join(loc, 'Devis ACME.pdf'), '%PDF-1.4 devis'); fs.writeFileSync(path.join(loc, 'notes.txt'), 'notes');
  const r = await mm.upload(D.id, ['/Documents partages/Factures', '/Documents partages/Rapports'], [path.join(loc, 'Devis ACME.pdf'), path.join(loc, 'notes.txt')], { metadata: { GSP_Statut: 'Brouillon', GSP_Indicateurs: ['Devis'] } });
  ok(r.length === 4 && r.every(x => x.ok) && m.find('/Documents partages/Rapports/notes.txt').item.fields.GSP_Statut === 'Brouillon', 'dépôt dans plusieurs dossiers avec indicateurs');
  // dépôt d'un dossier du PC avec son arborescence (fichiers temporaires exclus)
  const arbo = path.join(tmp, 'Lot 2027'); fs.mkdirSync(path.join(arbo, 'Plans', 'Rev B'), { recursive: true });
  fs.writeFileSync(path.join(arbo, 'Sommaire.txt'), 's'); fs.writeFileSync(path.join(arbo, 'Plans', 'Rev B', 'P1.pdf'), 'p'); fs.writeFileSync(path.join(arbo, 'Plans', '~$verrou.docx'), 'x');
  const ra = await mm.upload(D.id, ['/Documents partages/Rapports'], [arbo, path.join(loc, 'notes.txt')], { overwrite: true });
  ok(ra.length === 3 && ra.every(x => x.ok) && m.find('/Documents partages/Rapports/Lot 2027/Plans/Rev B/P1.pdf') && !m.find('/Documents partages/Rapports/Lot 2027/Plans/~$verrou.docx'), 'dépôt d\'un dossier du PC avec son arborescence');
  const lot = (await mm.list(D.id, '/Documents partages/Rapports')).items.find(i => i.name === 'Lot 2027');
  const rs = await mm.moveCopy(D.id, [lot], D.id, '/Documents partages/Rapports', false);
  ok(rs[0].ok && rs[0].same, 'déplacement dans le même dossier : sans effet');
  const rx = await mm.moveCopy(D.id, [lot], D.id, '/Documents partages/Rapports/Lot 2027/Plans', false);
  ok(!rx[0].ok && /lui-même/.test(rx[0].error), 'déplacement d\'un dossier dans lui-même refusé');
  const mv = await mm.moveCopy(D.id, [lot], D.id, '/Documents partages/Factures', false);
  ok(mv[0].ok && mv[0].from === lot.url && m.find('/Documents partages/Factures/Lot 2027/Plans/Rev B/P1.pdf'), 'déplacement : adresse d\'origine fournie (annulation possible)');
  await mm.moveCopy(D.id, [{ name: 'Lot 2027', url: mv[0].url, isFolder: true }], D.id, '/Documents partages/Rapports', false);
  ok(!!m.find('/Documents partages/Rapports/Lot 2027/Sommaire.txt'), 'annulation du déplacement (retour au dossier d\'origine)');
  await assert.rejects(pl.upload(D.id, ['/Documents partages/Factures', '/Documents partages'], [path.join(loc, 'notes.txt')]), /droit d'ajouter/); n++;
  ok(jd.events.some(e => e[0] === 'journal') && (await mm.journal()).some(e => e.action === 'Dépôt'), 'journal local des opérations');
  // indicateurs + suggestions + apprentissage
  ls = await mm.list(D.id, '/Documents partages/Factures');
  const devis = ls.items.find(i => i.name === 'Devis ACME.pdf');
  ok(mm.suggest([devis])[0].tags.includes('Devis'), 'suggestion d\'indicateurs');
  let res = await mm.setIndicators(D.id, [devis], { GSP_Indicateurs: ['Travail'] }, { tagsMode: 'add' });
  ok(res[0].ok && m.find(devis.url).item.fields.GSP_Indicateurs.join() === 'Devis,Travail', 'indicateurs ajoutés (mode ajout)');
  devis.meta.GSP_Indicateurs = ['Devis', 'Travail'];
  await mm.setIndicators(D.id, [devis], { GSP_Indicateurs: ['Devis'] }, { tagsMode: 'remove' }); ok(m.find(devis.url).item.fields.GSP_Indicateurs.join() === 'Travail', 'indicateur retiré (mode retrait)');
  await assert.rejects(pl.setIndicators(D.id, [devis], { GSP_Statut: 'Validé' }), /non autorisée/); n++;
  await assert.rejects(mm.setIndicators(A.id, [devis], { GSP_Statut: 'Validé' }), /Colonnes absentes/); n++;
  for (let i = 0; i < 2; i++) await mm.setIndicators(D.id, [{ name: `Bon de commande ACME ${i}.pdf`, url: '/Documents partages/Achats/x', id: devis.id, meta: {} }], { GSP_Indicateurs: ['Facture'] });
  ok(mm.suggest([{ name: 'Commande ACME 9.pdf', url: '/Documents partages/Achats/y' }])[0].learned.includes('Facture') && fs.existsSync(path.join(mm.dataDir, 'apprentissage.json')), 'apprentissage mémorisé');
  ok((await jd.ensureColumns(A.id)).includes('GSP_Indicateurs'), 'création des colonnes (Contrôle total)');
  // archivage PC -> SharePoint
  const src = path.join(tmp, 'a_archiver'); fs.mkdirSync(path.join(src, 'Courriers'), { recursive: true });
  fs.writeFileSync(path.join(src, 'Courriers', 'Lettre ASN.pdf'), 'lettre'); fs.writeFileSync(path.join(src, 'Rapport.docx'), 'rapport'); fs.writeFileSync(path.join(src, '~$Rapport.docx'), 'verrou'); fs.writeFileSync(path.join(src, 'Thumbs.db'), 'x');
  let ops = await mm.archiveScan(src, { pattern: '{annee}/{arborescence}' });
  const yr = String(new Date().getFullYear());
  ok(ops.length === 2 && ops.every(o => o.rel.startsWith(yr)), 'analyse locale (exclusions, classement)');
  await mm.archivePlan(A.id, '/Archives', ops, 'skip_identical');
  ok(ops.every(o => o.action === 'envoyer' && o.dest.startsWith('/Archives/' + yr)), 'plan d\'archivage');
  let rep = await mm.archiveRun(A.id, '/Archives', src, ops, { metadata: { GSP_Statut: 'Archivé' }, after: 'move_local' });
  ok(rep.sent === 2 && rep.errors === 0 && fs.existsSync(rep.report) && m.find(`/Archives/${yr}/Courriers/Lettre ASN.pdf`).item.fields.GSP_Statut === 'Archivé', 'archivage avec indicateurs et rapport CSV');
  ok(fs.existsSync(path.join(src, '_Archivé vers SharePoint', 'Courriers', 'Lettre ASN.pdf')) && !fs.existsSync(path.join(src, 'Rapport.docx')), 'fichiers locaux déplacés après envoi');
  fs.writeFileSync(path.join(src, 'Rapport.docx'), 'rapport'); ops = await mm.archiveScan(src, { pattern: '{annee}/{arborescence}' }); await mm.archivePlan(A.id, '/Archives', ops, 'skip_identical');
  ok(ops.length === 1 && ops[0].action === 'ignorer (identique)', 'second passage : fichier identique ignoré');
  ok(mm.structurePreview(null, { annee: 2030 }).includes('Archives/2030/Courriers'), 'aperçu de structure');
  ok((await mm.structureCreate(A.id, '/Archives', ['S/2030/Courriers', 'S/2030/Rapports'])).length === 2, 'création de structure');
  await assert.rejects(pl.archiveRun(A.id, '/Archives', src, []), /non autorisée/); n++;
  // tout télécharger + réarchivage
  const dl = path.join(tmp, 'dl');
  const all = await mm.downloadAll(D.id, '/Documents partages/Comptes rendus', dl);
  const man = JSON.parse(fs.readFileSync(path.join(all.dest, MANIFEST), 'utf8'));
  ok(all.files.length === 2 && all.files.every(f => f.ok) && man['CR COPIL octobre.pdf'].GSP_Statut === 'En relecture', 'tout télécharger avec le fichier des indicateurs');
  mm.s.backup_root = path.join(tmp, 'sauvegardes');
  rep = await mm.rearchive(D.id, '/Documents partages/Comptes rendus');
  const cr = m.find('/Documents partages/Comptes rendus/CR COPIL octobre.pdf').item;
  ok(rep.sent === 2 && fs.existsSync(rep.backup) && cr.fields.GSP_Statut === 'En relecture' && cr.fields.GSP_Indicateurs.join() === 'Travail' && /Dupont/.test(cr.fields.GSP_Relecteur), 'effacer et réarchiver : indicateurs et relecteur restaurés');
  // suivi, export, recherche
  const tr = await jd.tracking(D.id, { refresh: true });
  ok(tr.rows.length > 10 && tr.rows.some(x => x._keep && x._keep < '2025'), 'table de suivi (dates de conservation calculées)');
  const xf = await jd.exportRows(path.join(tmp, 'suivi.xlsx'), 'Suivi', ['Nom', 'Statut'], tr.rows.map(x => [x.name, x.GSP_Statut]));
  ok(M.zipEntries(fs.readFileSync(xf)).length === 6, 'export Excel');
  ok((await jd.searchLocal([D.id], '#facture')).length >= 1 && (await jd.searchLocal([D.id, A.id], 'courrier')).length >= 1, 'recherche par indicateur et mots clés (plusieurs bibliothèques)');
  ok((await jd.searchLocal([D.id], '', { GSP_Statut: 'Validé' })).every(x => x.GSP_Statut === 'Validé'), 'filtre par indicateur');
  ok((await mm.searchLocal([D.id], 'budget')).every(x => !/Confidentiel/.test(x.url)), 'recherche selon les droits');
  await assert.rejects(pl.searchLocal([D.id], 'x'), /non autorisée/); n++;
  ok((await pl.searchServer('ATLAS')).length >= 2, 'recherche plein texte SharePoint');
  // droits
  let acc = await jd.access(D.id, null); ok(acc.assignments.length === 3 && acc.roles.length >= 5 && acc.canManage, 'droits de la bibliothèque');
  const conf = (await jd.list(D.id, D.rootUrl)).items.find(i => i.name === 'Confidentiel');
  const pid = (await jd.findPrincipals('paul'))[0].id; const read = acc.roles.find(x => x.name === 'Lecture').id;
  acc = await jd.rightsChange(D.id, conf.id, 'grant', { principalId: pid, roleId: read }); ok(acc.unique && acc.assignments.some(a => a.principal.id === pid), 'accorder un droit');
  acc = await jd.rightsChange(D.id, conf.id, 'revoke', { principalId: pid, roleId: read }); ok(!acc.assignments.some(a => a.principal.id === pid), 'retirer un droit');
  await assert.rejects(mm.rightsChange(D.id, conf.id, 'reset'), /non autorisée/); n++;
  const pp = await jd.people(); const paul = pp.people.find(p => /Paul/.test(p.title));
  ok(paul.groups.includes('Visiteurs AAC-CEA') && paul.levels.includes('Lecture') && pp.groups.length === 3, 'personnes du site et leurs accès');
  ok((await jd.userAccess(paul.login)).every(x => x.rights.label === 'Lecture'), 'accès d\'une personne par bibliothèque');
  ok((await jd.uniqueItems(D.id)).length >= 2, 'éléments à autorisations propres');
  // diffusion
  const rapport = (await jd.list(D.id, '/Documents partages/Rapports')).items.find(i => /activité/.test(i.name));
  const df = await jd.diffuse({ libId: D.id, items: [rapport], to: ['paul.lecteur@cea.fr', 'inconnu@x.fr'], mode: 'pieces_jointes', grantRead: true, setStatus: 'Diffusé' });
  const eml = fs.readFileSync(df.eml, 'utf8');
  ok(/X-Unsent: 1/.test(eml) && /attachment/.test(eml) && df.notes.some(x => /inconnu@x\.fr/.test(x)) && df.body.includes(url), 'diffusion : brouillon avec pièce jointe et liens');
  ok(m.find(rapport.url).item.sec.unique && m.find(rapport.url).item.fields.GSP_Statut === 'Diffusé', 'diffusion : droit de lecture et statut « Diffusé »');
  // validation
  const devis2 = (await mm.list(D.id, '/Documents partages/Factures')).items.find(i => i.name === 'Devis maintenance 2026.pdf');
  const jdP = (await mm.findPrincipals('dupont'))[0];
  await mm.requestReview(D.id, [devis2], jdP, '2026-12-31');
  const pend = await jd.pending({ mine: true }); ok(pend.some(p => p.name === 'Devis maintenance 2026.pdf' && p.due) && pend.some(p => p.name === 'CR COPIL octobre.pdf'), 'documents à valider (relecteur)');
  ok((await mm.pending({ mine: true })).length === 0, 'rien à valider pour une autre personne');
  await jd.decide(D.id, Object.assign({}, devis2, { checkedOutBy: '' }), true, 'OK');
  ok(m.find(devis2.url).item.fields.GSP_Statut === 'Validé', 'document validé');
  // conservation
  const nret = await jd.retentionApply(D.id); ok(nret >= 1 && m.find('/Documents partages/Factures/Facture_2014-031 Fournisseur.pdf').item.fields.GSP_ConserverJusquau.startsWith('2024-03-12'), 'dates de conservation posées');
  ok((await jd.expiredDocs(D.id)).some(x => /Facture_2014/.test(x.name)), 'documents échus');
  // alertes
  jd.s.watches = [{ lib_id: D.id, url: '/Documents partages/Factures', name: 'Factures', last: new Date(Date.now() - 3600e3).toISOString() }];
  await mm.setIndicators(D.id, [devis], { GSP_Statut: 'Validé' });
  const w = await jd.watchCheck(); ok(w.length === 1 && w[0].rows.some(x => x.name === 'Devis ACME.pdf'), 'alertes : modifications détectées (autres personnes)');
  ok((await jd.watchCheck()).length === 0, 'alertes : rien de nouveau au passage suivant');
  // tableau de bord
  const db = await jd.dashboard(D.id);
  ok(db.total > 10 && db.status.length && db.tags.length && db.months.length === 12 && db.expired >= 1, 'tableau de bord');
  // réglages partagés
  await assert.rejects(mm.sharedSetup(), /Contrôle total/); n++;
  st = await jd.sharedSetup(); ok(st.shared.enabled && st.shared.keys.includes('tags'), 'réglages partagés activés');
  await jd.sharedSave('profile_features', { search: ['Contrôle total'] });
  await mm.connect({ site: url, username: 'mmartin', password: 'demo' });
  ok(!mm.state().libs.find(l => l.id === D.id).caps.search, 'tableau des profils partagé appliqué aux autres postes');
  await assert.rejects(mm.sharedSave('tags', []), /Contrôle total/); n++;
  ok((await jd.journal({ shared: true })).some(e => e.action === 'Réglages partagés'), 'journal partagé sur le site');
  // déplacement / suppression
  const tr2 = (await mm.list(D.id, '/Documents partages/Rapports')).items.find(i => i.name === 'notes.txt');
  ok((await mm.moveCopy(D.id, [tr2], A.id, '/Archives/2024', false))[0].ok && m.find('/Archives/2024/notes.txt'), 'déplacement vers une autre bibliothèque');
  ok((await mm.recycle(A.id, [{ name: 'notes.txt', url: '/Archives/2024/notes.txt', isFolder: false }]))[0].ok, 'suppression');
  // aperçu
  const pv = await jd.preview(D.id, { name: 'Lisez-moi.txt', url: '/Documents partages/Lisez-moi.txt', size: 100 });
  const pdfv = await jd.preview(D.id, rapport); ok(/Bienvenue/.test(pv.text) && pdfv.kind === 'pdf' && Buffer.from(pdfv.base64, 'base64').toString('latin1').startsWith('%PDF'), 'aperçu texte et PDF');
  // annulation
  const p = jd.downloadAll(D.id, D.rootUrl, path.join(tmp, 'annule'));
  setTimeout(() => { for (const id of jd.tasks.keys()) jd.cancel(id); }, 5);
  await assert.rejects(p, /annulée/); n++;
  ok(jd.events.some(e => e[0] === 'progress' && e[1].total > 0), 'avancement signalé');
  await m.stop();
  console.log(`✓ ${n} vérifications réussies (opérations)`);
})().catch(e => { console.error(e); process.exit(1); });
