/* Tests des règles métier (statut, catégorie, sections, reprise de l'ancien classeur, synthèse, export) et de la base locale */
'use strict';
const assert = require('assert'), fs = require('fs'), os = require('os'), path = require('path');
const A = require('../src/shared/adhesions');
const { Store } = require('../src/main/db');
let n = 0; const ok = (c, m) => { assert.ok(c, m); n++; };
const eq = (a, b, m) => { assert.deepStrictEqual(a, b, m); n++; };

(async () => {
  // ---- classement des tarifs et des options (libellés réels des formulaires de l'AAC)
  eq(A.statut('Adhésion Ouvrant-Droit CEA'), 'Ouvrant-droit');
  eq(A.statut('Adhésion Ayant-Droit CEA <18ans'), 'Ayant-droit');
  eq(A.statut('Adhésion Entreprise Extérieur au CEA'), 'Extérieur');
  eq(A.statut('Don, Soutient à l\'association'), 'Autre');
  eq(A.categorie('Adhésion Ayant-Droit CEA <18ans'), 'Moins de 18 ans');
  eq(A.categorie('Adhésion Ayant-Droit CEA >18ans et conjoint'), '18 ans et plus / conjoint');
  eq(A.categorie('Adhésion Ouvrant-Droit CEA'), 'Agent CEA');
  eq(['STL- Ayant droit >18ans', 'Geek & Maker- CEA', 'Biodividersité-CEA', 'Biodividersité - Extérieur', 'Echec-CEA', 'Ludothèque - CEA', 'Photo- CEA_Location', 'Piano', 'Ecriture - CEA', 'Forme et bien etre - CEA'].map(A.section),
    ['STL', 'Geek & Maker', 'Biodiversité', 'Biodiversité', 'Échecs', 'Ludothèque', 'Photo', 'Piano', 'Écriture', 'Forme et bien-être'], 'nom de section : avant le premier tiret, coquilles corrigées');
  eq(A.etatPaiement('AUTHORIZED'), 'Validé'); eq(A.etatPaiement('Refunded'), 'Remboursé');

  // ---- commande HelloAsso → personnes et inscriptions
  const order = { id: 555, date: '2026-09-10T08:00:00+02:00', formSlug: 'adh', formType: 'Membership', payer: { firstName: 'Ana', lastName: 'Lopez', email: 'ana@example.org' }, amount: { total: 3500 },
    payments: [{ id: 1, amount: 3500, state: 'Authorized', paymentMeans: 'Card', paymentReceiptUrl: 'https://www.helloasso.com/recu/1' }],
    items: [
      { id: 7, name: 'Adhésion Ayant-Droit CEA <18ans', type: 'Membership', amount: 500, user: { firstName: 'Noé', lastName: 'Lopez' }, options: [{ name: 'STL- Ayant droit <18ans', amount: 100 }] },
      { id: 6, name: 'Adhésion Ouvrant-Droit CEA', type: 'Membership', amount: 1000, user: { firstName: 'Ana', lastName: 'Lopez' }, customFields: [{ name: 'Téléphone', answer: '0102030405' }], options: [{ name: 'STL- CEA', amount: 500 }, { name: 'Piano- CEA', amount: 500 }] },
      { id: 8, name: 'Don', type: 'Donation', amount: 1400 }] };
  const r = A.depuisCommande(order, '2026-2027');
  ok(r.commande.id === 'C555' && r.commande.montant === 35 && r.commande.recu_url && r.commande.etat === 'Validé', 'commande : montant en euros, justificatif, état');
  ok(r.personnes.length === 2 && r.commande.nb_personnes === 2, 'le don n\'est pas une personne');
  const noe = r.personnes[0], ana = r.personnes[1];
  ok(noe.ouvrant === 'LOPEZ Ana' && ana.ouvrant === 'LOPEZ Ana', 'ouvrant-droit trouvé même s\'il n\'est pas le premier tarif');
  ok(ana.champs['Téléphone'] === '0102030405' && ana.montant_sections === 10 && ana.sections.join() === 'STL,Piano', 'coordonnées et sections de la personne');
  ok(r.inscriptions.length === 3 && r.inscriptions.every(i => i.saison === '2026-2027'), 'une inscription par option');
  ok(/Don - 14,00 €/.test(r.commande.detail), 'détail de la commande lisible');
  const sansUser = A.depuisCommande({ id: 1, payer: { firstName: 'X', lastName: 'Y' }, formType: 'Membership', items: [{ name: 'Adhésion Ouvrant-Droit CEA' }] }, 's');
  ok(sansUser.personnes[0].nom === 'Y' && sansUser.personnes[0].prenom === 'X', 'sans bénéficiaire : nom du payeur');

  // ---- reprise de l'ancien classeur (format de la colonne detail_commande de l'interface VBA, données fictives)
  const rows = [['order_id', 'order_date', 'payer_first_name', 'payer_last_name', 'payer_email', 'payment_date', 'detail_amount_eur', 'state', 'payment_means', 'detail_commande'],
    [100, '2025-12-18T23:09:15+01:00', 'Jean', 'Dupont', 'jean@example.org', '', 'Brut : 82,00 €', 'ValidÃ©', 'Card',
      '1x Adhésion Ouvrant-Droit CEA - 10,00 €\nAMI -CEA - 2,00 €\nSTL- CEA - 5,00 €\n1x Adhésion Ayant-Droit CEA <18ans - 5,00 €\nSTL- Ayant droit <18ans - 1,00 €\n1x Adhésion Ayant-Droit CEA >18ans et conjoint - 10,00 €\nSTL- Ayant droit >18ans - 5,00 €'],
    [101, '2026-04-02T17:50:20+02:00', 'Eva', 'Roux', 'eva@example.org', '', 'Brut : 25,00 €', 'Validé', 'Card', '1x Adhésion Ouvrant-Droit CEA - 10,00 €\nBiodividersité-CEA - 5,00 €\n1x  - 10,00 €'],
    [102, '2026-01-01', 'T', 'Test', '', '', '', '', '', '1x test - 0,00 €'],
    [null, null, null, null, null, null, null, null, null, null]];
  const O = A.objets(rows);
  ok(O.length === 3 && O[0].order_id === 100, 'lignes du classeur en objets (ligne vide ignorée)');
  const x = A.depuisLigneExcel(O[0], '2025-2026');
  ok(x.commande.montant === 82 && x.commande.etat === 'Validé', 'ancien classeur : montant et état (accent réparé)');
  ok(x.personnes.length === 3 && x.personnes[0].nom === 'Dupont' && x.personnes[0].sections.join() === 'AMI,STL', 'ancien classeur : ouvrant-droit et ses sections');
  ok(x.personnes[1].statut === 'Ayant-droit' && x.personnes[1].categorie === 'Moins de 18 ans' && x.personnes[1].ouvrant === 'DUPONT Jean' && x.personnes[1].sections.join() === 'STL', 'ancien classeur : ayant-droit rattaché');
  ok(x.inscriptions.length === 4, 'ancien classeur : inscriptions');
  const sn = A.depuisLigneExcel(O[1], 's');
  ok(sn.personnes.length === 2 && sn.personnes[1].statut === 'Autre' && /sans nom/.test(sn.personnes[1].tarif) && !sn.inscriptions.some(i => /^1x/.test(i.section)), 'tarif sans nom (« 1x  - 10,00 € ») : personne « Autre », pas une section');
  ok(A.depuisLigneExcel(O[2], 's').personnes.length === 0, 'tarif de test ignoré');

  // ---- synthèse et export
  const P = r.personnes.concat(x.personnes), I = r.inscriptions.concat(x.inscriptions);
  const sy = A.synthese(P, I);
  const stl = sy.sections.find(s => s.section === 'STL');
  ok(stl.inscrits === 5 && stl['Ouvrant-droit'] === 2 && stl['Ayant-droit'] === 3 && stl.montant === 17, 'synthèse par section et par statut');
  ok(sy.total === 5 && sy.statuts['Ayant-droit'] === 3, 'synthèse par statut');
  const F = A.feuillesExport({ saison: '2026-2027', commandes: [r.commande, x.commande], personnes: P, inscriptions: I });
  eq(F.map(f => f.name), ['Adhesions', 'Personnes', 'Sections', 'Synthese', 'Mois', 'Dons'], 'onglets de l\'export');
  const h = F[1].rows[0];
  ok(h.includes('Ouvrant-droit de rattachement') && h.includes('Téléphone') && h.includes('Section STL') && h.includes('Section Piano'), 'Personnes : coordonnées et une colonne par section');
  const lAna = F[1].rows.find(l => l[h.indexOf('Nom')] === 'Lopez' && l[h.indexOf('Prénom')] === 'Ana');
  ok(lAna[h.indexOf('Section Piano')] === 'X' && lAna[h.indexOf('Section AMI')] === '' && lAna[h.indexOf('Montant total personne (€)')] === 20, 'Personnes : sections cochées, montant total');
  const Fc = A.feuillesExport({ saison: 's', commandes: [r.commande], personnes: r.personnes, inscriptions: r.inscriptions, colonnes: ['prenom', 'nom', 'champs', 'suivi', 'inconnue'], annotations: { [ana.id]: { carte_remise: true } } });
  eq(Fc[1].rows[0], ['Prénom', 'Nom', 'Téléphone', 'Suivi (carte, certificat, remarque)'], 'Personnes : colonnes choisies, dans l\'ordre choisi, clé inconnue ignorée');
  ok(Fc[1].rows.some(l => l[0] === 'Ana' && l[3] === 'carte remise'), 'Personnes : suivi exporté');
  ok(A.COLONNES_DEFAUT.ecran.includes('email') && !A.COLONNES_DEFAUT.export.includes('suivi'), 'colonnes par défaut (écran et export)');

  // ---- dons distingués des adhésions, sommes par mois
  const v = A.ventilation(r.commande);
  ok(v.adhesions === 15 && v.sections === 11 && v.dons === 14 && v.total === 40 && v.dons_detail[0].libelle === 'Don', 'commande HelloAsso : adhésions, sections et dons séparés');
  ok(A.estDon('Don, Soutient à l\'association') && A.estDon('', 'Donation') && !A.estDon('Adhésion Ouvrant-Droit CEA'), 'reconnaissance des dons');
  const xd = A.depuisLigneExcel({ order_id: 9, order_date: '2026-02-03', payer_last_name: 'Z', detail_commande: '1x Adhésion Ouvrant-Droit CEA - 10,00 €\nSTL- CEA - 5,00 €\n1x Don, Soutient à l\'association - 3,00 €' }, 's');
  ok(xd.personnes.length === 1 && xd.commande.ventilation.dons === 3 && xd.commande.ventilation.adhesions === 10 && xd.commande.ventilation.sections === 5, 'ancien classeur : don séparé, pas compté comme adhérent');
  const ancien = { detail: '1x Adhésion Ouvrant-Droit CEA - 10,00 €\nPiano- CEA - 5,00 €\n1x Don - 2,00 €', date: '2026-01-05' };
  ok(A.ventilation(ancien).dons === 2 && A.ventilation(ancien).sections === 5 && A.moisDe(ancien) === '2026-01', 'ventilation recalculée pour les données importées avant la 1.1.0');
  const M = A.parMois([r.commande, x.commande, xd.commande], P);
  eq(M.map(m => m.mois), ['2025-12', '2026-02', '2026-09'], 'mois triés');
  ok(M[2].adhesions === 15 && M[2].dons === 14 && M[2].personnes === 2 && M[2].donateurs === 1, 'sommes du mois de septembre');
  const remb = Object.assign({}, r.commande, { id: 'CR', etat: 'Remboursé' });
  const Mr = A.parMois([r.commande, remb], P);
  ok(Mr[0].total === 40 && Mr[0].commandes === 1 && Mr[0].non_versees === 1 && A.nonVersee(remb) && !A.nonVersee(r.commande), 'commande remboursée exclue des sommes versées');
  ok(A.libMois('2026-09') === 'septembre 2026' && A.libMois('2026-02', true) === 'févr. 2026' && A.libMois('2026-10', true) === 'oct. 2026', 'libellés de mois');
  const fp = A.filtrerPeriode({ commandes: [r.commande, x.commande], personnes: P, inscriptions: I }, '2026-01', '2026-12');
  ok(fp.commandes.length === 1 && fp.personnes.length === 2 && fp.inscriptions.length === 3, 'filtre de période par mois');
  ok(F[4].rows.some(l => l[0] === 'Total') && F[5].rows.length === 2, 'onglets Mois (avec total) et Dons');
  ok(F[0].rows[1][0] === 555 && F[0].rows[1][1] === '10/09/2026 08:00', 'Adhesions : numéro et date lisibles');
  ok(F.every(f => f.rows.every(l => l.every(v => v === null || v === undefined || ['string', 'number'].includes(typeof v)))), 'export : uniquement des valeurs simples');

  // ---- saisons et noms de fichier
  eq(A.saisonDe(new Date(2026, 9, 26)), '2026-2027'); eq(A.saisonDe(new Date(2027, 5, 30)), '2026-2027'); eq(A.saisonDe(new Date(2026, 6, 1)), '2026-2027');
  eq(A.bornesSaison('2026-2027'), { debut: '2026-07-01', fin: '2027-06-30' });
  ok(A.nomJustificatif({ date: '2026-09-01T10:00', payeur_nom: 'de la Tour', payeur_prenom: 'A/B', order_id: '9' }, 2) === '2026-09-01_DE-LA-TOUR_A_B_9_2.pdf', 'nom de justificatif sans caractère interdit');

  // ---- base locale
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'aac-db-')), file = path.join(dir, 'b.sqlite');
  let s = await new Store({ file }).open();
  s.remplacer('commandes', '2026-2027', [Object.assign({}, r.commande, { source: 'helloasso' })], o => o.source !== 'excel');
  s.remplacer('commandes', '2025-2026', [Object.assign({}, x.commande, { source: 'excel' })], o => o.source === 'excel');
  s.remplacer('personnes', '2026-2027', r.personnes);
  s.save('annotations', { id: ana.id, saison: '2026-2027', carte_remise: true });
  s.flush();
  s = await new Store({ file }).open();
  eq(s.saisons(), ['2026-2027', '2025-2026'], 'saisons présentes, la plus récente d\'abord');
  ok(s.list('commandes', { saison: '2026-2027' })[0].paiements.length === 1, 'document JSON relu');
  s.remplacer('commandes', '2026-2027', [], o => o.source !== 'excel');
  ok(s.count('commandes', '2026-2027') === 0 && s.count('commandes', '2025-2026') === 1, 'remplacement limité à la saison et à la source');
  ok(s.get('annotations', ana.id).carte_remise === true, 'suivi conservé');
  s.supprimerSaison('2025-2026'); s.flush();
  ok(s.count('commandes') === 0, 'suppression d\'une saison');
  ok(fs.existsSync(file + '.bak'), 'copie de secours de la version précédente');
  fs.writeFileSync(file, 'abîmé');
  s = await new Store({ file, log: () => {} }).open();
  ok(s.count('personnes', '2026-2027') === 2, 'base abîmée : la copie de secours est utilisée');
  ok(fs.readdirSync(dir).some(f => /\.abime-/.test(f)) && (await new Store({ file: file + '.bak' }).open()).count('personnes', '2026-2027') === 2, 'base abîmée mise de côté, copie de secours intacte');
  assert.throws(() => s.list('inconnue'), /table inconnue/); n++;

  console.log(`✓ ${n} vérifications réussies (règles métier et base)`);
})().catch(e => { console.error(e); process.exit(1); });
