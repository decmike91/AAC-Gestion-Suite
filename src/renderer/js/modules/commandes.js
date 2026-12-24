/* Commandes HelloAsso : paiement, état, justificatif téléchargé ou en ligne */
'use strict';
App.route('commandes', {
  title: 'Commandes et justificatifs',
  async render(v, prm) {
    await Data.load();
    v.innerHTML = `<div class="wrap"><div class="filtres"><input type="search" id="c-q" placeholder="Rechercher un payeur, un numéro de commande…" value="${esc(prm.q || '')}">
      <select id="c-j"><option value="">Toutes</option><option value="sans" ${prm.j === 'sans' ? 'selected' : ''}>Sans justificatif téléchargé</option></select>
      <button class="btn" id="c-dir">Dossier des justificatifs</button></div><div id="c-res"></div></div>`;
    let L = [], cle = null;
    const peindre = () => {
      const q = UI.norm($('#c-q', v).value), j = $('#c-j', v).value;
      if (cle === q + '|' + j) return;
      cle = q + '|' + j; App.setParams({ q: $('#c-q', v).value, j });
      L = Data.commandes.filter(c => (!j || !(c.justificatifs || []).length) && (!q || UI.norm([c.order_id, c.payeur_nom, c.payeur_prenom, c.payeur_email, c.detail].join(' ')).includes(q)));
      $('#c-res', v).innerHTML = `<p class="muted">${L.length} commande(s) · ${UI.euro(L.reduce((s, c) => s + (+c.montant || 0), 0))}</p>` + UI.table([
        { l: 'Date', f: c => esc(UI.date(c.date)) }, { l: 'Commande', k: 'order_id' },
        { l: 'Payeur', f: c => `<b>${esc(String(c.payeur_nom || '').toUpperCase())} ${esc(c.payeur_prenom)}</b><div class="small muted">${esc(c.payeur_email)}</div>` },
        { l: 'Personnes', k: 'nb_personnes', n: 1 }, { l: 'Montant', f: c => UI.euro(c.montant), n: 1 }, { l: 'État', k: 'etat' },
        { l: 'Justificatif', f: c => (c.justificatifs || []).length ? `<button class="btn sm" data-f="${esc(c.justificatifs[0])}">PDF</button>` : c.recu_url ? `<button class="btn sm" data-lien="${esc(c.recu_url)}">En ligne</button>` : `<span class="muted">${c.source === 'excel' ? 'ancien classeur' : '—'}</span>` },
        { l: 'Détail', f: c => `<div class="small" style="white-space:pre-line;max-width:420px">${esc(c.detail)}</div>` }
      ], L, { empty: 'Aucune commande pour cette saison.' });
    };
    v.addEventListener('click', e => {
      const f = e.target.closest('[data-f]'); if (f) return api.ouvrirFichier(f.dataset.f).catch(x => UI.toast(UI.errMsg(x), 'bad'));
      const l = e.target.closest('[data-lien]'); if (l) return api.ouvrirLien(l.dataset.lien).catch(x => UI.toast(UI.errMsg(x), 'bad'));
    });
    ['input', 'change'].forEach(ev => v.addEventListener(ev, e => { if (e.target.closest('.filtres')) peindre(); }));
    $('#c-dir', v).onclick = () => api.dossierJustificatifs(App.saison);
    peindre();
  }
});
