/* Import : actualisation depuis HelloAsso, formulaires d'adhésion, reprise de l'ancien classeur Excel */
'use strict';
App.route('importer', {
  title: 'Importer', live: false,
  async render(v) {
    const cfg = App.config = await api.getConfig();
    const b = Adh.bornesSaison(cfg.saison) || {};
    const imports = await api.list('imports');
    const dernier = imports.find(x => x.id === 'HA-' + cfg.saison);
    v.innerHTML = `<div class="wrap">
      <div class="card"><h3>Actualiser depuis HelloAsso</h3>
        <div class="kv"><span>Saison</span><span><b>${esc(cfg.saison)}</b> <button class="lien" data-go-cfg="saison">modifier</button></span>
          <span>Formulaire</span><span>${esc(cfg.formSlug || 'tous les formulaires d\'adhésion de la période')}</span>
          <span>Période</span><span>du ${esc(UI.date(cfg.dateDebut || b.debut))} au ${esc(UI.date(cfg.dateFin || b.fin))}</span>
          <span>Justificatifs</span><span>${cfg.justificatifs ? 'téléchargés en PDF' : 'liens seulement'}</span>
          <span>Dernier import</span><span>${dernier ? `${esc(UI.dateTime(dernier.date))} · ${dernier.commandes} commande(s), ${dernier.personnes} personne(s), ${dernier.justificatifs} nouveau(x) justificatif(s)` : '—'}</span></div>
        ${!cfg.clientId || !cfg.secretDefini ? '<ul class="alerts"><li class="bad">Identifiants HelloAsso manquants : Configuration → HelloAsso, ou reprise de l\'ancien classeur ci-dessous.</li></ul>' : ''}
        <p class="muted small">Les commandes HelloAsso de la saison sont remplacées par celles de l'import (une commande remboursée ou supprimée disparaît). Le suivi saisi dans AAC Gestion (carte remise, certificat, remarque) est conservé. Les justificatifs déjà téléchargés ne le sont pas à nouveau.</p>
        <div class="bar"><button class="btn pri" id="i-go">⬇️ Actualiser la saison ${esc(cfg.saison)}</button><button class="btn" id="i-stop" hidden>Annuler</button><span class="sp"></span><button class="btn" id="i-dir">Dossier des justificatifs</button></div>
        <div id="i-prog" hidden><div class="prog indet"><i></i></div><p class="small" id="i-etape"></p></div>
        <div id="i-res"></div>
        <div class="journal" id="i-log" hidden></div></div>
      <div class="card"><h3>Formulaires d'adhésion</h3><p class="muted" style="margin-top:0">Liste des formulaires de l'association sur HelloAsso, pour choisir celui de la saison.</p>
        <div class="bar"><button class="btn" id="f-go">Lister les formulaires</button></div><div id="f-res"></div></div>
      <div class="card"><h3>Ancien classeur Excel (HelloAsso_Interface_Excel.xlsm)</h3>
        <p class="muted" style="margin-top:0">Reprend les onglets « Adhesions » et « Adhesions 2025-2026 » (une saison par onglet) et, si vous le souhaitez, l'organisation et les identifiants HelloAsso de l'onglet Parametres. Les ayants-droit n'ont pas de nom dans ces onglets : un import HelloAsso de la saison les complète.</p>
        <div class="bar"><button class="btn" id="x-go">Choisir le classeur…</button></div></div></div>`;
    v.addEventListener('click', e => { const c = e.target.closest('[data-go-cfg]'); if (c) App.go('config', { tab: c.dataset.goCfg }); });
    $('#i-dir', v).onclick = () => api.dossierJustificatifs(cfg.saison);
    const log = $('#i-log', v);
    App._log = l => { if (!log.hidden) { log.textContent += l + '\n'; log.scrollTop = log.scrollHeight; } };
    App._importProgress = p => { if (p.etape) $('#i-etape', v).textContent = p.etape; };
    $('#i-go', v).onclick = async () => {
      const go = $('#i-go', v); go.disabled = true; $('#i-stop', v).hidden = false; $('#i-prog', v).hidden = false; log.hidden = false; log.textContent = ''; $('#i-res', v).innerHTML = '';
      try {
        const r = await api.haImporter();
        $('#i-res', v).innerHTML = `<ul class="alerts"><li class="ok">Import terminé en ${r.duree} s : ${r.commandes} commande(s), ${r.personnes} personne(s), ${r.inscriptions} inscription(s) aux sections, ${r.justificatifs} nouveau(x) justificatif(s)${r.echecsJustif ? `, <b>${r.echecsJustif} justificatif(s) non téléchargé(s)</b> (voir le journal)` : ''}${r.ignorees ? `, ${r.ignorees} commande(s) écartée(s) par le filtre d'état` : ''}.</li></ul>
          <div class="bar"><button class="btn" data-nav="adherents">Voir les adhérents</button><button class="btn" data-nav="sections">Voir les sections</button></div>`;
        if (App.saison !== r.saison) { App.saison = r.saison; await App.remplirSaisons(); }
        await Data.load(true);
      } catch (e) { $('#i-res', v).innerHTML = `<ul class="alerts"><li class="bad">${esc(UI.errMsg(e))}</li></ul>`; }
      finally { go.disabled = false; $('#i-stop', v).hidden = true; $('#i-prog', v).hidden = true; }
    };
    $('#i-res', v).addEventListener('click', e => { const n = e.target.closest('[data-nav]'); if (n) App.go(n.dataset.nav); });
    $('#i-stop', v).onclick = () => api.haAnnuler();
    $('#f-go', v).onclick = async () => {
      const res = $('#f-res', v); res.innerHTML = '<p class="muted">Recherche…</p>';
      try {
        const F = await api.haFormulaires();
        res.innerHTML = UI.table([{ l: 'Formulaire', f: f => `<b>${esc(f.titre)}</b><div class="small muted">${esc(f.formSlug)}</div>` }, { l: 'État', k: 'etat' },
          { l: 'Début', f: f => esc(UI.date(f.debut)) }, { l: 'Fin', f: f => esc(UI.date(f.fin)) },
          { l: '', f: f => f.formSlug === App.config.formSlug ? '<span class="badge b-ok">utilisé</span>' : `<button class="btn sm" data-use="${esc(f.formSlug)}">Utiliser pour la saison</button>` }], F, { empty: 'Aucun formulaire d\'adhésion.' });
        res.onclick = async e => { const u = e.target.closest('[data-use]'); if (!u) return; App.config = await api.setConfig({ formSlug: u.dataset.use }); UI.toast('Formulaire retenu pour la saison ' + App.config.saison + '.', 'ok'); App.render(); };
      } catch (e) { res.innerHTML = `<ul class="alerts"><li class="bad">${esc(UI.errMsg(e))}</li></ul>`; }
    };
    $('#x-go', v).onclick = repriseClasseur;
  }
});

async function repriseClasseur() {
  let x;
  try { x = await api.lireClasseur(); } catch (e) { return UI.toast('Lecture impossible : ' + UI.errMsg(e), 'bad', 6000); }
  if (!x) return;
  if (!x.onglets.length && !x.params.client_id) return UI.info('Rien à reprendre', `<p>Le classeur ${esc(x.fichier)} ne contient ni onglet « Adhesions » avec une colonne order_id, ni paramètres HelloAsso.</p>`);
  UI.modal({ title: 'Reprise de ' + x.fichier, wide: true, body: `
    ${x.onglets.length ? UI.table([{ l: 'Onglet', f: o => `<label class="chk"><input type="checkbox" data-on="${esc(o.nom)}" ${o.lignes ? 'checked' : ''}> ${esc(o.nom)}</label>` }, { l: 'Lignes', k: 'lignes', n: 1 },
      { l: 'Période', f: o => esc(`${UI.date(o.debut)} → ${UI.date(o.fin)}`) }, { l: 'Saison', f: o => `<input type="text" data-sa="${esc(o.nom)}" value="${esc(o.saison)}" style="width:130px">` }], x.onglets) : '<p class="muted">Aucun onglet d\'adhésions.</p>'}
    ${x.params.client_id ? `<label class="chk" style="margin-top:12px"><input type="checkbox" id="x-par" checked> Reprendre l'organisation (${esc(x.params.organization_slug)}) et les identifiants HelloAsso${x.params.client_secret ? ' (client_secret chiffré sur ce poste)' : ''}</label>` : ''}`,
  buttons: ['|', { label: 'Annuler' }, { label: 'Importer', cls: 'pri', onClick: async m => {
    const onglets = $$('[data-on]', m.body).filter(c => c.checked).map(c => ({ nom: c.dataset.on, saison: $(`[data-sa="${CSS.escape(c.dataset.on)}"]`, m.body).value.trim() }));
    const par = $('#x-par', m.body);
    const r = await api.importerClasseur({ onglets, reprendreParams: !!(par && par.checked) });
    App.config = await api.getConfig();
    UI.toast(r.length ? r.map(b => `${b.saison} : ${b.personnes} personne(s)`).join(' · ') : 'Paramètres repris.', 'ok', 6000);
    await App.remplirSaisons(); await Data.load(true); App.render();
  } }] });
}
