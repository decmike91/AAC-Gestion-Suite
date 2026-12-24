/* Tests du client HelloAsso contre un faux serveur : jeton renouvelé après expiration (HTTP 401),
   reprise après HTTP 429, pagination par continuationToken, détail des tarifs, justificatifs PDF */
'use strict';
const assert = require('assert'), fs = require('fs'), os = require('os'), path = require('path');
const { HelloAsso } = require('../src/main/helloasso');
const Adh = require('../src/shared/adhesions');
const F = require('./fake_helloasso');
let n = 0; const ok = (c, m) => { assert.ok(c, m); n++; };

(async () => {
  const S = await F.demarrer({ dureeJeton: 0.25 });
  const journal = [];
  try {
    assert.throws(() => new HelloAsso({ fetch, clientId: '', clientSecret: 'x' }), /client_id/); n++;
    const mauvais = new HelloAsso({ fetch, clientId: 'id-test', clientSecret: 'faux', base: S.base, pauseMs: 5 });
    await assert.rejects(mauvais.jeton(), /authentification HelloAsso refusée \(HTTP 401\)/); n++;

    const c = new HelloAsso({ fetch, clientId: 'id-test', clientSecret: 'secret-test', base: S.base, pauseMs: 5, log: m => journal.push(m) });
    const forms = await c.formulaires('asso');
    ok(forms.length === 2 && forms[1].formSlug === 'adhesion-2026-2027', 'liste des formulaires d\'adhésion');

    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'aac-ha-'));
    const docs = { commandes: [], personnes: [], inscriptions: [] };
    let pages = 0;
    const total = await c.commandes('asso', { formSlug: 'adhesion-2026-2027', debut: '2026-07-01', fin: '2027-06-30' }, async (data) => {
      pages++;
      await new Promise(r => setTimeout(r, 300));   // traitement long : le jeton expire entre deux pages
      for (const o of data) {
        for (const it of o.items) await c.completer(it);
        const r = Adh.depuisCommande(o, '2026-2027');
        const f = path.join(tmp, Adh.nomJustificatif(r.commande));
        await c.justificatif(r.commande.recu_url, f);
        r.commande.justificatifs.push(f);
        docs.commandes.push(r.commande); docs.personnes.push(...r.personnes); docs.inscriptions.push(...r.inscriptions);
      }
    });
    ok(total === 7 && docs.commandes.length === 7 && pages >= 3, `pagination complète par continuationToken (${total} commandes, ${pages} pages)`);
    ok(S.stats.refus401 >= 1 && S.stats.jetons >= 2, `jeton expiré : refus 401 puis nouveau jeton (${S.stats.refus401} refus, ${S.stats.jetons} jetons)`);
    ok(journal.some(l => /HTTP 401 : jeton renouvelé/.test(l)), 'renouvellement du jeton noté dans le journal');
    ok(S.stats.refus429 === 1 && journal.some(l => /HTTP 429/.test(l)), 'HTTP 429 : pause puis nouvel essai');
    ok(S.stats.items === 3, 'détail /items demandé seulement pour les tarifs incomplets');
    const camille = docs.personnes.find(p => p.prenom === 'Camille'), lea = docs.personnes.find(p => p.prenom === 'Léa');
    ok(camille && camille.statut === 'Ouvrant-droit' && camille.champs['Téléphone'] === '0611223344' && camille.sections.join() === 'STL,Astronomie', 'ouvrant-droit : coordonnées et sections issues du détail du tarif');
    ok(lea && lea.statut === 'Ayant-droit' && lea.categorie === 'Moins de 18 ans' && lea.ouvrant === 'MARTIN Camille', 'ayant-droit rattaché à son ouvrant-droit');
    const fichiers = fs.readdirSync(tmp);
    ok(fichiers.length === 7 && fichiers.every(f => fs.readFileSync(path.join(tmp, f)).toString('latin1', 0, 4) === '%PDF'), 'justificatifs PDF enregistrés');
    ok(fichiers.includes('2026-09-02_MARTIN_Camille_1001.pdf'), 'nom du justificatif : date_NOM_Prénom_commande.pdf');
    await assert.rejects(c.justificatif(S.base + '/v5/inconnu', path.join(tmp, 'x.pdf')), /pas de PDF/); n++;
    const prod = new HelloAsso({ fetch, clientId: 'a', clientSecret: 'b' });
    await assert.rejects(prod.justificatif('https://exemple.com/recu.pdf', path.join(tmp, 'y.pdf')), /adresse de justificatif inattendue/); n++;
    const rembourse = docs.commandes.find(x => x.order_id === '1007');
    ok(rembourse.etat === 'Remboursé', 'état de paiement traduit (Refunded → Remboursé)');
    const avecDon = docs.commandes.find(x => x.order_id === '1002');
    ok(avecDon.ventilation.dons === 5 && avecDon.ventilation.adhesions === 10 && avecDon.ventilation.sections === 10 && avecDon.nb_personnes === 1, 'don HelloAsso (Donation) séparé de l\'adhésion');
  } finally { S.fermer(); }
  console.log(`✓ ${n} vérifications réussies (client HelloAsso)`);
})().catch(e => { console.error(e); process.exit(1); });
