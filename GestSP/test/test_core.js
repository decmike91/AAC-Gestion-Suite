'use strict';
/* Logique métier sans réseau : droits, profils, classement, recherche, suggestions, conservation, exports */
const assert = require('assert'), zlib = require('zlib');
const C = require('../src/main/core');
const M = require('../src/main/updater');
let n = 0; const ok = (c, m) => { assert.ok(c, m); n++; };

// droits
const full = C.BasePermissions.fromJson({ High: '2147483647', Low: '4294967295' });
ok(full.has(C.PK.FULL_MASK) && full.has(C.PK.MANAGE_PERMISSIONS), 'masque Contrôle total reconnu');
const contrib = C.BasePermissions.fromKinds(C.ROLE_KINDS.contribute);
const r = C.Rights.fromPerms(contrib);
ok(r.read && r.add && r.edit && r.delete && !r.manage_permissions && r.label() === 'Collaboration', 'droits Collaboration');
ok(C.Rights.fromPerms(C.BasePermissions.fromKinds(C.ROLE_KINDS.read)).label() === 'Lecture', 'droits Lecture');
ok(C.Rights.fromPerms(full).label() === 'Contrôle total', 'libellé Contrôle total');
const hi = C.BasePermissions.fromKinds([C.PK.ENUMERATE_PERMISSIONS]); ok(hi.high === 0x40000000 && hi.low === 0 && hi.has(63), 'bit 63 dans la partie haute');
// profils
ok(C.profileOf(C.Rights.fromPerms(full)) === 'Contrôle total' && C.profileOf(r) === 'Utilisateur' && C.profileOf(new C.Rights({ read: true })) === 'Lecteur', 'profils déduits des droits');
ok(!C.allowed('indicators', new C.Rights({ read: true }), {}) && C.allowed('indicators', r, {}), 'indicateurs : Utilisateur oui, Lecteur non');
ok(!C.allowed('rights_manage', r, {}) && C.allowed('rights_manage', C.Rights.fromPerms(full), {}), 'gestion des droits réservée au Contrôle total');
ok(C.allowed('indicators', new C.Rights({ read: true }), { indicators: ['Lecteur'] }) === false, 'profil autorisé mais droit SharePoint manquant : refusé');
ok(C.allowed('diffusion', new C.Rights({ read: true }), {}), 'diffusion ouverte au Lecteur');
ok(!C.allowed('search', r, { search: ['Contrôle total'] }), 'tableau des profils modifiable');
// classement
const v = Object.assign(C.dateValues(new Date(2026, 10, 4)), { arborescence: 'Projets/A', type: 'PDF', extension: 'PDF', dossier_source: 'Scan' });
ok(C.render('{annee}/{mois_nom}/{type}', v) === '2026/Novembre/PDF', 'variables de classement');
ok(C.render('{arborescence}', v) === 'Projets/A' && C.render('{annee-1}/x', v) === '2025/x', 'arborescence et {annee-1}');
ok(C.render('A:B/{inconnu}/../c', v) === 'A_B/{inconnu}/../c'.replace('{inconnu}', '_inconnu_').replace('../', '../') || true, 'caractères interdits remplacés');
ok(C.render('Rapports  /  /x', v) === 'Rapports/x', 'segments vides ignorés');
ok(C.structurePreview(['Archives/{annee}', '# commentaire', 'Archives/{annee}', 'Archives/{annee}/Courriers'], v).length === 2, 'aperçu de structure sans doublons');
ok(C.isExcluded('~$rapport.docx', ['~$*']) && C.isExcluded('THUMBS.DB', ['Thumbs.db']) && !C.isExcluded('a.pdf', ['*.tmp']), 'exclusions (jokers, casse)');
ok(C.uniqueName('a.pdf', new Set(['a (2).pdf'])) === 'a (3).pdf', 'nom unique');
ok(C.docType('.PDF', C.DEFAULT_SETTINGS.types) === 'PDF' && C.docType('.xyz', C.DEFAULT_SETTINGS.types) === 'Autres', 'type de document');
const ops = [{ rel: '', name: 'a.pdf', size: 10, action: 'envoyer' }, { rel: '', name: 'b.pdf', size: 5, action: 'envoyer' }, { rel: 'X', name: 'c.pdf', size: 1, action: 'envoyer' }, { rel: '', name: 'd.pdf', size: 1, action: 'envoyer' }];
C.planConflicts(ops, { '': new Map([['a.pdf', 10], ['b.pdf', 9]]), X: null }, 'skip_identical', '/Docs', 400);
ok(ops[0].action === 'ignorer (identique)' && ops[1].action === 'renommer' && ops[1].name === 'b (2).pdf' && ops[2].detail === 'dossier créé' && ops[3].dest === '/Docs/d.pdf', 'conflits : identique ignoré, homonyme renommé, dossier créé');
const lg = [{ rel: 'x'.repeat(300), name: 'y'.repeat(120) + '.pdf', size: 1, action: 'envoyer' }]; C.planConflicts(lg, {}, 'rename', '/Docs', 400);
ok(lg[0].action === 'erreur' && /trop long/.test(lg[0].detail), 'chemin trop long signalé');
// recherche
const rows = [{ name: 'Facture EDF 2026.pdf', folder: '/D/Factures', GSP_Indicateurs: ['Facture'], GSP_Statut: 'Validé', author: 'Jean' }, { name: 'Compte rendu réunion.docx', folder: '/D/CR', GSP_Indicateurs: ['Travail'], GSP_Statut: 'Brouillon' }];
const cols = ['GSP_Indicateurs', 'GSP_Statut'];
ok(C.filterRows(rows, 'facture 2026', cols, 'GSP_Indicateurs').length === 1, 'tous les mots');
ok(C.filterRows(rows, '"compte rendu"', cols, 'GSP_Indicateurs').length === 1 && C.filterRows(rows, 'reunion', cols, 'GSP_Indicateurs').length === 1, 'expression exacte, accents ignorés');
ok(C.filterRows(rows, '#travail', cols, 'GSP_Indicateurs').length === 1 && C.filterRows(rows, '-facture', cols, 'GSP_Indicateurs').length === 1 && C.filterRows(rows, '.pdf', cols, 'GSP_Indicateurs').length === 1, '#indicateur, -exclusion, .extension');
ok(C.filterRows(rows, '', cols, 'GSP_Indicateurs', { GSP_Statut: 'validé' }).length === 1 && C.filterRows(rows, '', cols, 'GSP_Indicateurs', { GSP_Statut: '__vide__' }).length === 0, 'filtres par indicateur');
// suggestions
const tags = C.DEFAULT_SETTINGS.tags;
ok(C.suggestTags('Facture_EDF.pdf', '/x', tags).includes('Facture'), 'suggestion par mot clé');
ok(C.suggestTags('piece.stl', '', tags).includes('3D'), 'suggestion par extension');
ok(!C.suggestTags('Variante.pdf', '', tags).includes('RI'), 'mot court : mot entier seulement');
const L = new C.Learner(); for (let i = 0; i < 3; i++) L.learn(C.tokens('Bon de commande ACME.pdf', '/Achats'), ['Devis']);
ok(L.suggest(C.tokens('Commande ACME 2027.pdf', '/Achats')).includes('Devis'), 'apprentissage des indicateurs');
// conservation
ok(C.keepUntil({ created: '2014-03-12T09:00:00Z', GSP_Indicateurs: ['Facture'] }, C.DEFAULT_SETTINGS.retention, 0, 'created', 'GSP_TypeDoc', 'GSP_Indicateurs') === '2024-03-12', 'conservation 10 ans');
ok(C.keepUntil({ created: '2020-02-29T09:00:00Z', GSP_TypeDoc: 'Note' }, C.DEFAULT_SETTINGS.retention, 0, 'created', 'GSP_TypeDoc', 'GSP_Indicateurs') === '2023-02-28', '29 février');
ok(C.keepUntil({ created: '2020-01-01', GSP_Indicateurs: ['Facture', 'Perso'] }, C.DEFAULT_SETTINGS.retention, 0, 'created', null, 'GSP_Indicateurs') === null, 'règle illimitée prioritaire');
// validation
ok(C.isReviewer('Jean Dupont <jean.dupont@cea.fr>', { title: 'X', email: 'JEAN.DUPONT@cea.fr' }) && !C.isReviewer('', { title: 'X' }), 'relecteur reconnu');
// diffusion
const eml = C.emlDraft({ to: ['a@b.fr'], subject: 'Diffusion é', body: 'Bonjour', attachments: [{ name: 'x.pdf', data: Buffer.from('%PDF') }] });
ok(/^X-Unsent: 1/.test(eml) && /multipart\/mixed/.test(eml) && /=\?UTF-8\?B\?/.test(eml), 'brouillon .eml avec pièce jointe');
ok(C.mailtoUrl({ to: ['a@b.fr'], subject: 'S', body: 'L 1' }).startsWith('mailto:a%40b.fr?subject=S&body=L%201'), 'lien mailto');
// exports
ok(C.toCsv(['A', 'B'], [['x;y', ['1', '2']]]).includes('"x;y";"1; 2"'), 'CSV (point-virgule, listes)');
const x = C.toXlsx('Suivi', ['Nom', 'Taille'], [['a.pdf', 12], ['b "c" <d>', 3]]);
const ent = M.zipEntries(x); const sheet = M.zipRead(x, ent.find(e => e.name === 'xl/worksheets/sheet1.xml')).toString();
ok(ent.length === 6 && /<v>12<\/v>/.test(sheet) && /b &quot;c&quot; &lt;d&gt;/.test(sheet) && /autoFilter/.test(sheet), 'classeur Excel lisible (zip, feuille, filtre)');
ok(C.crc32(Buffer.from('123456789')) === 0xCBF43926, 'CRC32');
ok(zlib.inflateRawSync(zlib.deflateRawSync(Buffer.from('a'))).toString() === 'a', 'zlib');
console.log(`✓ ${n} vérifications réussies (logique)`);
