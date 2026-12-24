/* Sections : synthèse (inscrits par statut, montants) et liste des inscrits d'une section */
'use strict';
App.route('sections', {
  title: p => p.section ? 'Section ' + p.section : 'Sections',
  async render(v, prm) {
    await Data.load();
    if (prm.section) return listeSection(v, prm.section);
    const sy = Adh.synthese(Data.personnes, Data.inscriptions);
    v.innerHTML = `<div class="wrap">
      <div class="bar"><span class="muted">${sy.sections.length} section(s) · ${Data.inscriptions.length} inscription(s)</span><span class="sp"></span><button class="btn" id="s-pdf">PDF de la synthèse</button></div>
      ${UI.table([{ l: 'Section', f: s => `<b>${esc(s.section)}</b>` }, { l: 'Inscrits', k: 'inscrits', n: 1 }, { l: 'Ouvrants-droit', k: 'Ouvrant-droit', n: 1 }, { l: 'Ayants-droit', k: 'Ayant-droit', n: 1 },
        { l: 'Extérieurs', k: 'Extérieur', n: 1 }, { l: 'Autres', k: 'Autre', n: 1 }, { l: 'Montant', f: s => UI.euro(s.montant), n: 1 }], sy.sections,
      { click: true, empty: 'Aucune section pour cette saison.' })}</div>`;
    $('tbody', v) && ($('tbody', v).onclick = e => { const tr = e.target.closest('tr[data-i]'); if (tr) App.go('sections', { section: sy.sections[+tr.dataset.i].section }); });
    $('#s-pdf', v).onclick = () => UI.pdf(`<h1>Synthèse des sections · saison ${esc(App.saison)}</h1>
      <table><thead><tr><th>Section</th><th>Inscrits</th><th>Ouvrants-droit</th><th>Ayants-droit</th><th>Extérieurs</th><th>Autres</th><th>Montant</th></tr></thead><tbody>
      ${sy.sections.map(s => `<tr><td>${esc(s.section)}</td><td class="n">${s.inscrits}</td><td class="n">${s['Ouvrant-droit']}</td><td class="n">${s['Ayant-droit']}</td><td class="n">${s['Extérieur']}</td><td class="n">${s['Autre']}</td><td class="n">${UI.euro(s.montant)}</td></tr>`).join('')}</tbody></table>
      <p class="meta">Adhérents : ${sy.total} · ${Adh.STATUTS.map(s => `${s} : ${sy.statuts[s]}`).join(' · ')}</p>`, `Synthese_sections_${App.saison}.pdf`);
  }
});
function listeSection(v, section) {
  const L = Data.inscriptions.filter(i => i.section === section).map(i => Object.assign({}, Data.personnes.find(p => p.id === i.personne_id) || {}, { option: i.option, montant: i.montant }))
    .sort((a, b) => Data.nom(a).localeCompare(Data.nom(b), 'fr'));
  v.innerHTML = `<div class="wrap"><div class="bar"><span class="muted">${L.length} inscrit(s)</span><span class="sp"></span><button class="btn" id="l-pdf">PDF / liste d'émargement</button></div>
    ${UI.table([{ l: 'Nom', f: p => `<b>${esc(Data.nom(p))}</b>` }, { l: 'Statut', k: 'statut' }, { l: 'Rattaché à', k: 'ouvrant' }, { l: 'Email', f: p => esc(Data.email(p)) },
      { l: 'Téléphone', f: p => esc(Data.telephone(p)) }, { l: 'Option HelloAsso', k: 'option' }, { l: 'Montant', f: p => UI.euro(p.montant), n: 1 }], L, { click: true })}</div>`;
  $('tbody', v) && ($('tbody', v).onclick = e => { const tr = e.target.closest('tr[data-i]'); if (tr) fichePersonne(L[+tr.dataset.i]); });
  $('#l-pdf', v).onclick = () => UI.pdf(`<h1>Section ${esc(section)} · saison ${esc(App.saison)}</h1><p class="meta">${L.length} inscrit(s)</p>
    <table><thead><tr><th>Nom</th><th>Statut</th><th>Email</th><th>Téléphone</th><th style="width:30%">Émargement</th></tr></thead><tbody>
    ${L.map(p => `<tr><td>${esc(Data.nom(p))}</td><td>${esc(p.statut)}</td><td>${esc(Data.email(p))}</td><td>${esc(Data.telephone(p))}</td><td></td></tr>`).join('')}</tbody></table>`, `Section_${section}_${App.saison}.pdf`);
}
