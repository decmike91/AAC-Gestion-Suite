/* Statistiques : sommes versées par mois (adhésions, sections, dons séparés), répartition par section, dons */
'use strict';
const optsMois = (sel, vide = 'Tous les mois') => `<option value="">${esc(vide)}</option>` + Data.mois().map(m => `<option value="${m}" ${m === sel ? 'selected' : ''}>${esc(Adh.libMois(m))}</option>`).join('');

App.route('stats', {
  title: 'Statistiques',
  async render(v, prm) {
    await Data.load();
    v.innerHTML = `<div class="wrap">
      <div class="filtres"><label class="muted">Période</label>
        <select id="st-deb">${optsMois(prm.debut, 'Début de saison')}</select><span class="muted">→</span>
        <select id="st-fin">${optsMois(prm.fin, 'Fin de saison')}</select>
        <select id="st-mode"><option value="inscrits" ${prm.mode !== 'montants' ? 'selected' : ''}>Sections : nombre d'inscrits</option><option value="montants" ${prm.mode === 'montants' ? 'selected' : ''}>Sections : montants</option></select>
        <span class="sp" style="flex:1"></span><button class="btn" id="st-pdf">PDF des statistiques</button></div>
      <div id="st-res"></div></div>`;
    const peindre = () => {
      const deb = $('#st-deb', v).value, fin = $('#st-fin', v).value, mode = $('#st-mode', v).value;
      App.setParams({ debut: deb, fin, mode });
      Charts.masquer();
      $('#st-res', v).innerHTML = rapportStats(deb, fin, mode);
    };
    v.addEventListener('change', e => { if (e.target.closest('.filtres')) peindre(); });
    $('#st-pdf', v).onclick = () => {
      const p = App.cur.params;
      UI.pdf(`<h1>Statistiques · saison ${esc(App.saison)}</h1><p class="meta">${esc(libPeriode(p.debut, p.fin))}</p>${rapportStats(p.debut, p.fin, p.mode, true)}`, `Statistiques_${App.saison}.pdf`);
    };
    Charts.activer(v);
    peindre();
  }
});

function libPeriode(deb, fin) { return !deb && !fin ? 'Toute la saison' : `${deb ? Adh.libMois(deb) : 'début de saison'} → ${fin ? Adh.libMois(fin) : 'fin de saison'}`; }

function rapportStats(deb, fin, mode, impression) {
  const P = Adh.filtrerPeriode(Data, deb, fin);
  // commandes remboursées, refusées ou annulées : comptées à part, exclues des montants et des répartitions
  const nv = P.commandes.filter(Adh.nonVersee), exclues = new Set(nv.map(c => c.id));
  const D = { commandes: P.commandes.filter(c => !exclues.has(c.id)), personnes: P.personnes.filter(p => !exclues.has(p.commande_id)), inscriptions: P.inscriptions.filter(i => !exclues.has(i.commande_id)) };
  const M = Adh.parMois(D.commandes, D.personnes);
  const S = (k) => M.reduce((t, m) => t + m[k], 0);
  const sy = Adh.synthese(D.personnes, D.inscriptions);
  const eur = (x, axe) => axe ? Number(x).toLocaleString('fr-FR') + ' €' : UI.euro(x);
  const SERIES = [{ k: 'adhesions', l: 'Adhésions' }, { k: 'sections', l: 'Sections' }, { k: 'dons', l: 'Dons' }];
  if (S('autres')) SERIES.push({ k: 'autres', l: 'Autres' });
  const STAT = Adh.STATUTS.map(s => ({ k: s, l: s }));
  const secs = sy.sections.map(s => ({ lib: s.section, valeurs: mode === 'montants' ? { montant: s.montant } : s }));
  const dons = [];
  for (const c of D.commandes) for (const d of Adh.ventilation(c).dons_detail || []) dons.push({ c, d });
  dons.sort((a, b) => String(b.c.date).localeCompare(String(a.c.date)));
  const carte = (titre, corps) => `<div class="card"><h3>${titre}</h3>${corps}</div>`;
  return `
    <div class="stats">
      <div class="stat"><b>${UI.euro(S('total'))}</b><small>versés · ${S('commandes')} commande(s)${nv.length ? ` · ${nv.length} remboursée(s) ou refusée(s) exclue(s)` : ''}</small></div>
      <div class="stat"><b>${UI.euro(S('adhesions'))}</b><small>adhésions · ${S('personnes')} adhérent(s)</small></div>
      <div class="stat"><b>${UI.euro(S('sections'))}</b><small>sections · ${D.inscriptions.length} inscription(s)</small></div>
      <div class="stat"><b>${UI.euro(S('dons'))}</b><small>dons · ${dons.length} don(s)</small></div>
    </div>
    ${carte('Sommes versées par mois', Charts.colonnes(M.map(m => ({ lib: Adh.libMois(m.mois, true), valeurs: m, tip: `${Adh.libMois(m.mois)} : ${UI.euro(m.total)} (${m.commandes} commande(s))` })), SERIES, { fmt: eur }) +
      UI.table([{ l: 'Mois', f: m => esc(Adh.libMois(m.mois)) }, { l: 'Commandes', k: 'commandes', n: 1 }, { l: 'Adhérents', k: 'personnes', n: 1 },
        ...SERIES.map(s => ({ l: s.l, f: m => UI.euro(m[s.k]), n: 1 })), { l: 'Total', f: m => `<b>${UI.euro(m.total)}</b>`, n: 1 }],
      M.concat(M.length > 1 ? [{ mois: 'Total', commandes: S('commandes'), personnes: S('personnes'), adhesions: S('adhesions'), sections: S('sections'), dons: S('dons'), autres: S('autres'), total: S('total') }] : [])))}
    ${carte(`Répartition par section · ${mode === 'montants' ? 'montants versés' : 'inscrits par statut'}`,
      Charts.barres(secs, mode === 'montants' ? [{ k: 'montant', l: 'Montant' }] : STAT, { fmt: mode === 'montants' ? eur : x => String(x) }) +
      (impression ? '' : `<p class="muted small">Le tableau détaillé est dans l'écran Sections.</p>`))}
    ${carte('Adhérents par statut', Charts.barres(Adh.STATUTS.filter(s => sy.statuts[s]).map(s => ({ lib: s, valeurs: { n: sy.statuts[s] } })), [{ k: 'n', l: 'Adhérents' }], { fmt: x => String(x) }))}
    ${carte(`Dons (${dons.length})`, UI.table([{ l: 'Date', f: x => esc(UI.date(x.c.date)) }, { l: 'Donateur', f: x => `${esc(String(x.c.payeur_nom || '').toUpperCase())} ${esc(x.c.payeur_prenom)}` },
      { l: 'Email', f: x => esc(x.c.payeur_email) }, { l: 'Libellé', f: x => esc(x.d.libelle) }, { l: 'Montant', f: x => UI.euro(x.d.montant), n: 1 }], dons, { empty: 'Aucun don sur la période.' }))}`;
}

/* Choix de la période avant un export Excel */
function choixPeriode(titre) {
  return new Promise(res => {
    let fait = false;
    UI.modal({ title: titre, body: `<p class="muted" style="margin-top:0">Commandes passées pendant les mois choisis (bornes incluses). Les colonnes de l'onglet Personnes se règlent dans Configuration → Colonnes.</p>
      <div class="form"><div class="fld"><label for="ex-deb">Du mois</label><select id="ex-deb">${optsMois('', 'Début de saison')}</select></div>
      <div class="fld"><label for="ex-fin">Au mois</label><select id="ex-fin">${optsMois('', 'Fin de saison')}</select></div></div>`,
    onClose: () => { if (!fait) res(null); },
    buttons: ['|', { label: 'Annuler' }, { label: 'Exporter', cls: 'pri', onClick: m => {
      const debut = $('#ex-deb', m.body).value, fin = $('#ex-fin', m.body).value;
      if (debut && fin && debut > fin) { UI.toast('Le premier mois doit précéder le second.', 'bad'); return false; }
      fait = true; res({ debut, fin });
    } }] });
  });
}
