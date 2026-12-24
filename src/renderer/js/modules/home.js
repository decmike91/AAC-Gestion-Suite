/* Accueil : chiffres de la saison et tuiles d'accès */
'use strict';
App.route('home', {
  title: 'AAC Gestion',
  async render(v) {
    await Data.load();
    const sy = Adh.synthese(Data.personnes, Data.inscriptions);
    const total = Data.commandes.reduce((s, c) => s + (+c.montant || 0), 0);
    const dons = Data.commandes.reduce((s, c) => s + (Adh.ventilation(c).dons || 0), 0);
    const justif = Data.commandes.filter(c => (c.justificatifs || []).length).length;
    const T = (route, ic, tt, st, c, bdg, params) => `<button class="tile" style="--tc:var(${c})" data-go="${route}" ${params ? `data-p='${esc(JSON.stringify(params))}'` : ''}>
        ${bdg ? `<span class="bdg">${esc(bdg)}</span>` : ''}<div><div class="ic">${ic}</div><div class="tt">${tt}</div></div><div class="st">${st}</div></button>`;
    const cfg = App.config;
    v.innerHTML = `<div class="wrap">
      ${!cfg.clientId || !cfg.secretDefini ? `<ul class="alerts"><li>Identifiants HelloAsso non renseignés sur ce poste. <a href="#" data-go="config" data-p='{"tab":"ha"}'>Configurer</a> ou reprendre ceux de l'ancien classeur Excel (<a href="#" data-go="importer">Importer</a>).</li></ul>` : ''}
      <div class="stats">
        <div class="stat"><b>${sy.total}</b><small>adhérents · saison ${esc(App.saison)}</small></div>
        <div class="stat"><b>${sy.statuts['Ouvrant-droit']}</b><small>ouvrants-droit</small></div>
        <div class="stat"><b>${sy.statuts['Ayant-droit']}</b><small>ayants-droit</small></div>
        <div class="stat"><b>${sy.statuts['Extérieur'] + sy.statuts['Autre']}</b><small>extérieurs et autres</small></div>
        <div class="stat"><b>${sy.sections.length}</b><small>sections choisies</small></div>
        <div class="stat"><b>${UI.euro(total)}</b><small>${Data.commandes.length} commande(s)${dons ? ' · dont ' + UI.euro(dons) + ' de dons' : ''}</small></div>
      </div>
      <h2 class="sec">Saison ${esc(App.saison)}</h2>
      <div class="tiles big">
        ${T('adherents', '👥', 'Adhérents', 'Ouvrants-droit, ayants-droit, coordonnées, sections choisies, suivi (carte, certificat)', '--c1', sy.total + ' personne(s)')}
        ${T('sections', '🎭', 'Sections', 'Inscrits par section, listes et PDF par section, montants', '--c4', sy.sections.length + ' section(s)')}
        ${T('commandes', '🧾', 'Commandes et justificatifs', 'Paiements HelloAsso, justificatifs PDF téléchargés, liens en ligne', '--c5', justif + ' justificatif(s)')}
        ${T('stats', '📈', 'Statistiques', 'Sommes versées par mois, graphiques par section, dons distingués des adhésions', '--c2', '')}
      </div>
      <h2 class="sec">Données</h2>
      <div class="tiles">
        ${T('importer', '⬇️', 'Importer', 'Actualiser depuis HelloAsso · reprendre l\'ancien classeur Excel · formulaires', '--c3', '')}
        <button class="tile" style="--tc:var(--c2)" id="t-export"><div><div class="ic">📊</div><div class="tt">Exporter en Excel</div></div><div class="st">Saison ou période choisie : Adhesions, Personnes, Sections, Synthese, Mois, Dons</div></button>
      </div>
      <h2 class="sec">Système</h2>
      <div class="tiles">
        ${T('config', '⚙️', 'Configuration', 'HelloAsso, saison, justificatifs, colonnes affichées et exportées, poste et journal', '--c6', '')}
        ${T('config', '⬆️', 'Mise à jour', App.majDispo ? 'Version ' + App.majDispo + ' disponible' : 'Version installée : ' + App.version, App.majDispo ? '--c1' : '--c6', App.majDispo ? 'Nouvelle version' : '', { tab: 'maj' })}
        ${T('aide', '❓', 'Aide', 'Mode d\'emploi (touche F1 ou bouton ? sur chaque écran)', '--c6', '')}
      </div></div>`;
    $('#t-export', v).onclick = () => exporterSaison();
    v.onclick = e => {
      const t = e.target.closest('[data-go]'); if (!t) return;
      e.preventDefault();
      if (t.dataset.go === 'aide') return App.aide('index');
      App.go(t.dataset.go, t.dataset.p ? JSON.parse(t.dataset.p) : {});
    };
  }
});
async function exporterSaison() {
  if (!Data.personnes.length && !Data.commandes.length) return UI.toast('Aucune donnée pour la saison ' + App.saison + '.', 'bad');
  const per = await choixPeriode('Exporter la saison ' + App.saison + ' en Excel');
  if (!per) return;
  try { const f = await api.exporterExcel(App.saison, per); if (f) { UI.toast('Export enregistré.', 'ok'); api.ouvrirFichier(f).catch(() => {}); } }
  catch (e) { UI.toast('Export impossible : ' + UI.errMsg(e), 'bad', 6000); }
}
