/* Faux serveur HelloAsso pour les tests (données entièrement synthétiques)
   - jeton OAuth2 de courte durée : un jeton « périmé » est refusé en 401 (cas de l'erreur de l'interface Excel)
   - commandes sur plusieurs pages (continuationToken), une réponse 429 pour tester la reprise
   - détail des tarifs (/items/{id}) : bénéficiaire, champs personnalisés, options
   - justificatifs PDF (/recu/{id}.pdf) */
'use strict';
const http = require('http');

const PDF = Buffer.from('%PDF-1.4\n1 0 obj<<>>endobj\ntrailer<<>>\n%%EOF\n');
const cf = (email, tel) => [{ name: 'Email', type: 'Email', answer: email }, { name: 'Téléphone', type: 'Phone', answer: tel }];
const opt = (name, amount) => ({ name, amount });

function commandes(base) {
  const L = [];
  const recu = id => `${base}/recu/${id}.pdf`;
  const pay = (id, amount, state = 'Authorized') => [{ id: 9000 + id, amount, state, paymentMeans: 'Card', date: '2026-09-0' + (id % 9 + 1) + 'T10:00:00+02:00', paymentReceiptUrl: recu(id) }];
  // 1 : famille (ouvrant-droit + conjoint + enfant), détails à récupérer par /items
  L.push({ id: 1001, date: '2026-09-02T10:00:00+02:00', formSlug: 'adhesion-2026-2027', formType: 'Membership', payer: { firstName: 'Camille', lastName: 'Martin', email: 'camille.martin@example.org', address: '1 rue des Arts', zipCode: '91190', city: 'Gif' },
    amount: { total: 5100 }, payments: pay(1, 5100),
    items: [{ id: 11, name: 'Adhésion Ouvrant-Droit CEA', type: 'Membership', amount: 1000, quantity: 1 },
      { id: 12, name: 'Adhésion Ayant-Droit CEA >18ans et conjoint', type: 'Membership', amount: 1000, quantity: 1 },
      { id: 13, name: 'Adhésion Ayant-Droit CEA <18ans', type: 'Membership', amount: 500, quantity: 1 }] });
  // 2 : agent seul avec deux sections, détails déjà présents dans la liste
  L.push({ id: 1002, date: '2026-09-05T12:00:00+02:00', formSlug: 'adhesion-2026-2027', formType: 'Membership', payer: { firstName: 'Paul', lastName: 'Durand', email: 'paul.durand@example.org' },
    amount: { total: 2500 }, payments: pay(2, 2500),
    items: [{ id: 21, name: 'Adhésion Ouvrant-Droit CEA', type: 'Membership', amount: 1000, user: { firstName: 'Paul', lastName: 'Durand' }, customFields: cf('paul.durand@example.org', '0601020304'),
      options: [opt('Piano- CEA', 500), opt('Ludothèque - CEA', 500)] },
      { id: 22, name: 'Don à l\'association', type: 'Donation', amount: 500 }] });
  // 3 à 7 : extérieurs et agents (pages suivantes), un paiement remboursé
  for (let k = 3; k <= 7; k++) {
    const ext = k % 2 === 1;
    L.push({ id: 1000 + k, date: `2026-10-0${k}T09:00:00+02:00`, formSlug: 'adhesion-2026-2027', formType: 'Membership', payer: { firstName: 'Prénom' + k, lastName: 'Nom' + k, email: `p${k}@example.org` },
      amount: { total: 3000 }, payments: pay(k, 3000, k === 7 ? 'Refunded' : 'Authorized'),
      items: [{ id: 100 + k, name: ext ? 'Adhésion Entreprise Extérieur au CEA' : 'Adhésion Ouvrant-Droit CEA', type: 'Membership', amount: ext ? 2000 : 1000,
        user: { firstName: 'Prénom' + k, lastName: 'Nom' + k }, customFields: cf(`p${k}@example.org`, '06000000' + k + k),
        options: [opt(ext ? 'Biodividersité - Extérieur' : 'Biodividersité-CEA', ext ? 1000 : 500)] }] });
  }
  return L;
}
const ITEMS = {
  11: { id: 11, user: { firstName: 'Camille', lastName: 'Martin' }, customFields: cf('camille.martin@example.org', '0611223344'), options: [opt('STL- CEA', 500), opt('Astronomie - CEA', 1000)] },
  12: { id: 12, user: { firstName: 'Alex', lastName: 'Martin' }, customFields: cf('alex.martin@example.org', '0655667788'), options: [opt('STL- Ayant droit >18ans', 500)] },
  13: { id: 13, user: { firstName: 'Léa', lastName: 'Martin' }, customFields: [], options: [opt('STL- Ayant droit <18ans', 100)] }
};

function demarrer({ dureeJeton = 1, pageSize429 = true } = {}) {
  const stats = { jetons: 0, refus401: 0, refus429: 0, pages: 0, items: 0, recus: 0 };
  let tokens = {}, n = 0, a429 = pageSize429;
  const srv = http.createServer((req, res) => {
    const u = new URL(req.url, 'http://x');
    const json = (code, o) => { res.writeHead(code, { 'content-type': 'application/json' }); res.end(JSON.stringify(o)); };
    if (req.method === 'POST' && u.pathname === '/oauth2/token') {
      let b = ''; req.on('data', c => b += c); req.on('end', () => {
        const p = new URLSearchParams(b);
        if (p.get('client_id') !== 'id-test' || p.get('client_secret') !== 'secret-test') return json(401, { error: 'invalid_client' });
        const t = 'tok' + (++n); tokens[t] = Date.now() + dureeJeton * 1000; stats.jetons++;
        json(200, { access_token: t, expires_in: 1800, token_type: 'bearer' });
      }); return;
    }
    if (u.pathname.startsWith('/recu/')) { stats.recus++; res.writeHead(200, { 'content-type': 'application/pdf' }); res.end(PDF); return; }
    const t = String(req.headers.authorization || '').replace('Bearer ', '');
    // jeton expiré : refusé (le client ne le sait pas, car expires_in annonce 30 min)
    if (!tokens[t] || Date.now() > tokens[t]) { stats.refus401++; return json(401, { message: 'token expired' }); }
    const base = `http://127.0.0.1:${srv.address().port}`;
    let m;
    if ((m = /^\/v5\/organizations\/([^/]+)\/forms$/.exec(u.pathname))) return json(200, { data: [{ formSlug: 'adhesion-2025-2026', title: 'Adhésion 2025-2026', state: 'Disabled', startDate: '2025-07-01' }, { formSlug: 'adhesion-2026-2027', title: 'Adhésion 2026-2027', state: 'Public', startDate: '2026-07-01' }], pagination: { totalPages: 1 } });
    if ((m = /^\/v5\/organizations\/([^/]+)(\/forms\/Membership\/([^/]+))?\/orders$/.exec(u.pathname))) {
      if (a429 && u.searchParams.get('continuationToken')) { a429 = false; stats.refus429++; return json(429, { message: 'too many' }); }
      stats.pages++;
      const L = commandes(base), size = 3, tk = u.searchParams.get('continuationToken');
      const start = tk ? +tk.split('_')[1] : 0, page = L.slice(start, start + size);
      // la vraie API renvoie un continuationToken même sur la dernière page (page suivante vide)
      return json(200, { data: page, pagination: { pageSize: size, continuationToken: 'ct_' + (start + page.length) } });
    }
    if ((m = /^\/v5\/items\/(\d+)$/.exec(u.pathname))) { stats.items++; return ITEMS[m[1]] ? json(200, ITEMS[m[1]]) : json(404, {}); }
    if ((m = /^\/v5\/orders\/(\d+)$/.exec(u.pathname))) { const o = commandes(base).find(x => String(x.id) === m[1]); return o ? json(200, o) : json(404, {}); }
    json(404, { message: 'inconnu ' + u.pathname });
  });
  return new Promise(r => srv.listen(0, '127.0.0.1', () => r({ srv, stats, base: `http://127.0.0.1:${srv.address().port}`, fermer: () => srv.close() })));
}
module.exports = { demarrer, commandes, ITEMS, PDF };
if (require.main === module) demarrer({ dureeJeton: 3600 }).then(s => console.log('Faux HelloAsso : ' + s.base));
