/* Règles métier des adhésions AAC (reprises du module VBA HelloAsso_Importer de l'interface Excel) :
   - une commande HelloAsso contient un ou plusieurs tarifs d'adhésion (un par personne : ouvrant-droit, ayant-droit, extérieur)
   - les options choisies sur un tarif sont les sections de la personne (« STL- CEA », « Piano- CEA »…)
   - les champs personnalisés du formulaire portent les coordonnées saisies (email, téléphone, adresse…)
   Ce fichier est chargé par le processus principal (require) et par l'interface (balise <script>). */
'use strict';
(function (root) {
  const euros = c => (c === null || c === undefined || c === '' || !isFinite(+c)) ? null : Math.round(+c) / 100;
  const txt = v => (v === null || v === undefined) ? '' : String(v).trim();
  const low = s => txt(s).toLowerCase();
  const sansAccent = s => txt(s).normalize('NFD').replace(/[\u0300-\u036f]/g, '');

  const STATUTS = ['Ouvrant-droit', 'Ayant-droit', 'Extérieur', 'Autre'];

  function statut(tarif) {
    const n = sansAccent(low(tarif));
    if (n.includes('ouvrant')) return 'Ouvrant-droit';
    if (n.includes('ayant')) return 'Ayant-droit';
    if (n.includes('exterieur')) return 'Extérieur';
    return 'Autre';
  }
  function categorie(tarif) {
    const n = sansAccent(low(tarif)).replace(/\s+/g, '');
    if (/<18|moinsde18/.test(n)) return 'Moins de 18 ans';
    if (/>18|conjoint/.test(n)) return '18 ans et plus / conjoint';
    if (n.includes('ouvrant')) return 'Agent CEA';
    if (n.includes('entreprise')) return 'Entreprise extérieure';
    return '';
  }
  /* « STL- Ayant droit >18ans » → « STL » ; « Geek & Maker- CEA » → « Geek & Maker » ; coquilles connues corrigées */
  const CORRECTIONS = { 'biodividersite': 'Biodiversité', 'biodiversite': 'Biodiversité', 'ludotheque': 'Ludothèque', 'mediatheque': 'Médiathèque', 'echec': 'Échecs', 'echecs': 'Échecs', 'oenophilie': 'Œnophilie', 'ecriture': 'Écriture', 'forme et bien etre': 'Forme et bien-être' };
  function section(option) {
    let s = txt(option);
    const p = s.indexOf('-');
    if (p > 0) s = s.slice(0, p).trim();
    const k = sansAccent(s).toLowerCase();
    return CORRECTIONS[k] || s;
  }
  const nomComplet = (nom, prenom) => `${txt(nom).toUpperCase()} ${txt(prenom)}`.trim();
  const estAdhesion = (item, order) => { const t = txt(item && item.type).toUpperCase(); return t ? t === 'MEMBERSHIP' : txt(order && order.formType).toUpperCase() === 'MEMBERSHIP'; };

  const ETATS = { AUTHORIZED: 'Validé', REGISTERED: 'Validé', PENDING: 'En attente', REFUSED: 'Refusé', REFUNDED: 'Remboursé', REFUNDING: 'Remboursement en cours',
    CONTESTED: 'Contesté', WAITINGBANKVALIDATION: 'Validation bancaire', WAITINGBANKWITHDRAW: 'Prélèvement en attente', CANCELED: 'Annulé' };
  const etatPaiement = s => ETATS[txt(s).toUpperCase()] || txt(s);

  /* Une commande HelloAsso (déjà complétée du détail de ses tarifs) → commande, personnes, inscriptions aux sections */
  function depuisCommande(order, saison) {
    const id = txt(order.id);
    const payer = order.payer || {};
    const payments = Array.isArray(order.payments) ? order.payments : [];
    const items = Array.isArray(order.items) ? order.items : [];
    const commande = {
      id: 'C' + id, saison, order_id: id, date: txt(order.date), formulaire: txt(order.formSlug),
      payeur_nom: txt(payer.lastName), payeur_prenom: txt(payer.firstName), payeur_email: txt(payer.email),
      payeur_adresse: txt(payer.address), payeur_cp: txt(payer.zipCode), payeur_ville: txt(payer.city), payeur_pays: txt(payer.country),
      payeur_naissance: txt(payer.dateOfBirth).slice(0, 10), payeur_societe: txt(payer.company),
      montant: euros(order.amount && order.amount.total),
      paiements: payments.map(p => ({ id: txt(p.id), date: txt(p.date), montant: euros(p.amount), etat: txt(p.state), moyen: txt(p.paymentMeans), recu: txt(p.paymentReceiptUrl) })),
      etat: [...new Set(payments.map(p => etatPaiement(p.state)).filter(Boolean))].join(', '),
      recu_url: (payments.find(p => p.paymentReceiptUrl) || {}).paymentReceiptUrl || '',
      justificatifs: [], detail: '', nb_personnes: 0, source: 'helloasso'
    };
    const lignes = [];
    const ouvrant = items.find(i => estAdhesion(i, order) && statut(i.name) === 'Ouvrant-droit');
    const nomOuvrant = ouvrant && ouvrant.user && (ouvrant.user.lastName || ouvrant.user.firstName)
      ? nomComplet(ouvrant.user.lastName, ouvrant.user.firstName) : nomComplet(payer.lastName, payer.firstName);
    const personnes = [], inscriptions = [];
    items.forEach((it, idx) => {
      const opts = (Array.isArray(it.options) ? it.options : []).filter(o => txt(o.name || o.label));
      lignes.push(`${it.quantity || 1}x ${txt(it.name)}${it.amount !== undefined ? ' - ' + fmtEuro(euros(it.amount)) : ''}`);
      opts.forEach(o => lignes.push(`${txt(o.name || o.label)}${o.amount !== undefined ? ' - ' + fmtEuro(euros(o.amount)) : ''}`));
      if (!estAdhesion(it, order)) return;
      const u = it.user || {};
      const nom = txt(u.lastName) || (u.firstName ? '' : txt(payer.lastName));
      const prenom = txt(u.firstName) || (u.lastName ? '' : txt(payer.firstName));
      const st = statut(it.name);
      const champs = {};
      for (const cf of (Array.isArray(it.customFields) ? it.customFields : [])) if (txt(cf.name)) champs[txt(cf.name)] = txt(cf.answer);
      const pid = 'P' + id + '-' + (txt(it.id) || idx);
      const sections = [];
      let totalSections = 0;
      for (const o of opts) {
        const sec = section(o.name || o.label), m = euros(o.amount);
        sections.push(sec); if (m) totalSections += m;
        inscriptions.push({ id: 'I' + pid.slice(1) + '-' + inscriptions.length, saison, personne_id: pid, commande_id: commande.id, section: sec, option: txt(o.name || o.label), montant: m, statut: st, nom, prenom });
      }
      personnes.push({
        id: pid, saison, commande_id: commande.id, item_id: txt(it.id), date: commande.date, formulaire: commande.formulaire,
        statut: st, categorie: categorie(it.name), tarif: txt(it.name), nom, prenom,
        ouvrant: st === 'Ouvrant-droit' ? nomComplet(nom, prenom) : nomOuvrant,
        champs, sections, montant_adhesion: euros(it.amount), montant_sections: Math.round(totalSections * 100) / 100,
        etat_inscription: txt(it.state), etat_paiement: commande.etat, carte: txt(it.membershipCardUrl || it.ticketUrl)
      });
    });
    commande.detail = lignes.join('\n');
    commande.nb_personnes = personnes.length;
    const v = { adhesions: 0, sections: 0, dons: 0, autres: 0, dons_detail: [] };
    for (const it of items) {
      const m = euros(it.amount) || 0, opts = (Array.isArray(it.options) ? it.options : []).reduce((t, o) => t + (euros(o.amount) || 0), 0);
      if (estAdhesion(it, order) && !estDon(it.name, it.type)) { v.adhesions += m; v.sections += opts; }
      else if (estDon(it.name, it.type)) { v.dons += m + opts; v.dons_detail.push({ libelle: txt(it.name) || 'Don', montant: arrondi(m + opts) }); }
      else v.autres += m + opts;
    }
    commande.ventilation = arrondirV(v);
    commande.mois = txt(order.date).slice(0, 7);
    return { commande, personnes, inscriptions };
  }

  /* Don : type HelloAsso « Donation », ou libellé « Don… », « Soutien… » */
  function estDon(nom, type) { return txt(type).toUpperCase() === 'DONATION' || /^(don\b|dons\b|soutien)/i.test(sansAccent(txt(nom)).trim()); }
  const arrondi = x => Math.round((+x || 0) * 100) / 100;
  function arrondirV(v) { for (const k of ['adhesions', 'sections', 'dons', 'autres']) v[k] = arrondi(v[k]); v.total = arrondi(v.adhesions + v.sections + v.dons + v.autres); return v; }

  /* Ventilation d'une commande : enregistrée à l'import, sinon recalculée depuis le détail
     (« 1x Tarif - 10,00 € » puis les options du tarif) — utile pour les données importées avant la 1.1.0 */
  function ventilation(c) {
    if (c.ventilation) return c.ventilation;
    const v = { adhesions: 0, sections: 0, dons: 0, autres: 0, dons_detail: [] };
    let cur = null;
    for (const l of txt(c.detail).split(/\r?\n/).map(x => x.trim()).filter(Boolean)) {
      const m = /^(.*?)\s+-\s+([\d\s.,]+)\s*€\s*$/.exec(l);
      const lib = (m ? m[1] : l).trim(), val = m ? +m[2].replace(/\s/g, '').replace(',', '.') : 0;
      const q = /^(\d+)x(?:\s+(.*))?$/.exec(lib);
      if (q) {
        const nom = (q[2] || '').trim();
        cur = estDon(nom) ? 'dons' : /^test$/i.test(nom) ? 'autres' : 'adhesions';
        v[cur] += val; if (cur === 'dons') v.dons_detail.push({ libelle: nom, montant: val });
      } else v[cur === 'dons' ? 'dons' : 'sections'] += val;
    }
    return arrondirV(v);
  }
  const moisDe = c => c.mois || txt(c.date).slice(0, 7);
  const MOIS = ['janvier', 'février', 'mars', 'avril', 'mai', 'juin', 'juillet', 'août', 'septembre', 'octobre', 'novembre', 'décembre'];
  const MOIS_COURT = ['janv.', 'févr.', 'mars', 'avr.', 'mai', 'juin', 'juil.', 'août', 'sept.', 'oct.', 'nov.', 'déc.'];
  function libMois(m, court) { const x = /^(\d{4})-(\d{2})$/.exec(txt(m)); if (!x) return txt(m); return (court ? MOIS_COURT : MOIS)[+x[2] - 1] + ' ' + x[1]; }
  /* Commande remboursée, refusée ou annulée : rien n'a été versé */
  const nonVersee = c => /rembours|refus|annul|contest/i.test(txt(c.etat)) && !/valid/i.test(txt(c.etat));
  /* Sommes versées par mois (mois de la commande), adhésions / sections / dons séparés ; commandes non versées à part */
  function parMois(commandes, personnes = []) {
    const M = {};
    for (const c of commandes) {
      const k = moisDe(c); if (!k) continue;
      const o = M[k] || (M[k] = { mois: k, commandes: 0, personnes: 0, adhesions: 0, sections: 0, dons: 0, autres: 0, total: 0, donateurs: 0, non_versees: 0 });
      if (nonVersee(c)) { o.non_versees++; continue; }
      const v = ventilation(c);
      o.commandes++; o.adhesions += v.adhesions; o.sections += v.sections; o.dons += v.dons; o.autres += v.autres; if (v.dons > 0) o.donateurs++;
    }
    for (const p of personnes) { const c = commandes.find(x => x.id === p.commande_id); if (c && !nonVersee(c) && M[moisDe(c)]) M[moisDe(c)].personnes++; }
    return Object.values(M).map(arrondirV).sort((a, b) => a.mois.localeCompare(b.mois));
  }
  /* Filtre de période sur les mois (AAAA-MM, bornes incluses, vides = sans limite) */
  const dansPeriode = (mois, debut, fin) => (!debut || mois >= debut) && (!fin || mois <= fin);
  function filtrerPeriode({ commandes, personnes, inscriptions }, debut, fin) {
    const C = commandes.filter(c => dansPeriode(moisDe(c), debut, fin)), ids = new Set(C.map(c => c.id));
    return { commandes: C, personnes: personnes.filter(p => ids.has(p.commande_id)), inscriptions: inscriptions.filter(i => ids.has(i.commande_id)) };
  }

  /* Ancien classeur Excel (onglet Adhesions de l'interface VBA) : la colonne detail_commande est relue
     « 1x Adhésion … - 10,00 € » = une personne, lignes suivantes = ses sections. Les ayants-droit n'y ont pas de nom. */
  function depuisLigneExcel(r, saison) {
    const id = txt(r.order_id);
    const montant = /([\d\s.,]+)\s*€/.exec(txt(r.detail_amount_eur));
    const commande = {
      id: 'C' + id, saison, order_id: id, date: txt(r.order_date), formulaire: txt(r.form_slug),
      payeur_nom: txt(r.payer_last_name), payeur_prenom: txt(r.payer_first_name), payeur_email: txt(r.payer_email),
      montant: montant ? +montant[1].replace(/\s/g, '').replace(',', '.') : null,
      paiements: [], etat: txt(r.state).replace('ValidÃ©', 'Validé'), recu_url: '', justificatifs: [], detail: txt(r.detail_commande), nb_personnes: 0, source: 'excel'
    };
    const personnes = [], inscriptions = [];
    let cur = null;
    const lignes = txt(r.detail_commande).split(/\r?\n/).map(s => s.trim()).filter(Boolean);
    for (const l of lignes) {
      const m = /^(.*?)\s+-\s+([\d\s.,]+)\s*€\s*$/.exec(l);
      const lib = (m ? m[1] : l).trim(), val = m ? +m[2].replace(/\s/g, '').replace(',', '.') : null;
      const q = /^(\d+)x(?:\s+(.*))?$/.exec(lib);
      if (q) {
        // tarif dont HelloAsso n'a pas renvoyé le nom (« 1x  - 10,00 € ») : adhésion payée, gardée comme personne « Autre »
        const tarif = (q[2] || '').trim() || '(tarif sans nom sur HelloAsso)';
        if (estDon(tarif) || /^test$/i.test(tarif)) { cur = null; continue; }
        const st = statut(tarif), n = personnes.length;
        const premier = st === 'Ouvrant-droit' || (n === 0 && st !== 'Ayant-droit');
        cur = {
          id: 'P' + id + '-' + n, saison, commande_id: commande.id, item_id: '', date: commande.date, formulaire: commande.formulaire,
          statut: st, categorie: categorie(tarif), tarif, nom: premier ? commande.payeur_nom : '', prenom: premier ? commande.payeur_prenom : (st === 'Ayant-droit' ? `(ayant-droit ${n})` : ''),
          ouvrant: nomComplet(commande.payeur_nom, commande.payeur_prenom), champs: premier && commande.payeur_email ? { Email: commande.payeur_email } : {},
          sections: [], montant_adhesion: val, montant_sections: 0, etat_inscription: '', etat_paiement: commande.etat, carte: ''
        };
        personnes.push(cur);
      } else if (cur) {
        const sec = section(lib);
        cur.sections.push(sec); cur.montant_sections = Math.round((cur.montant_sections + (val || 0)) * 100) / 100;
        inscriptions.push({ id: 'I' + cur.id.slice(1) + '-' + inscriptions.length, saison, personne_id: cur.id, commande_id: commande.id, section: sec, option: lib, montant: val, statut: cur.statut, nom: cur.nom, prenom: cur.prenom });
      }
    }
    commande.nb_personnes = personnes.length;
    commande.ventilation = ventilation(commande);
    commande.mois = moisDe(commande);
    return { commande, personnes, inscriptions };
  }
  /* Tableau [en-têtes, lignes…] → objets (clés = en-têtes en minuscules) */
  function objets(rows) {
    const h = (rows[0] || []).map(x => low(x));
    return rows.slice(1).filter(r => r.some(v => v !== null && v !== '')).map(r => Object.fromEntries(h.map((k, i) => [k, r[i] === null || r[i] === undefined ? '' : r[i]])));
  }

  /* Synthèse par section et par statut */
  function synthese(personnes, inscriptions) {
    const S = {};
    for (const i of inscriptions) {
      const s = S[i.section] || (S[i.section] = { section: i.section, inscrits: 0, montant: 0, 'Ouvrant-droit': 0, 'Ayant-droit': 0, 'Extérieur': 0, 'Autre': 0 });
      s.inscrits++; s[STATUTS.includes(i.statut) ? i.statut : 'Autre']++; s.montant = Math.round((s.montant + (+i.montant || 0)) * 100) / 100;
    }
    const sections = Object.values(S).sort((a, b) => a.section.localeCompare(b.section, 'fr'));
    const statuts = Object.fromEntries(STATUTS.map(s => [s, personnes.filter(p => p.statut === s).length]));
    return { sections, statuts, total: personnes.length };
  }

  /* Colonnes des coordonnées : union des champs personnalisés rencontrés, dans l'ordre d'apparition */
  function champsConnus(personnes) {
    const L = [];
    for (const p of personnes) for (const k of Object.keys(p.champs || {})) if (!L.includes(k)) L.push(k);
    return L;
  }

  /* Colonnes disponibles pour une personne. g : groupe ; « champs » et « sections » s'étendent en plusieurs colonnes.
     ecran : colonne proposée par défaut dans la liste des adhérents. */
  const total = p => arrondi((+p.montant_adhesion || 0) + (+p.montant_sections || 0));
  const COLONNES = [
    { k: 'order_id', l: 'N° de commande', f: (p, c) => num(c.order_id) },
    { k: 'date', l: 'Date de commande', f: p => dateFr(p.date, true) },
    { k: 'mois', l: 'Mois', f: (p, c) => libMois(moisDe(c)) },
    { k: 'saison', l: 'Saison', f: p => p.saison },
    { k: 'nom', l: 'Nom', f: p => p.nom, ecran: 1 },
    { k: 'prenom', l: 'Prénom', f: p => p.prenom, ecran: 1 },
    { k: 'statut', l: 'Statut', f: p => p.statut, ecran: 1 },
    { k: 'categorie', l: 'Catégorie', f: p => p.categorie, ecran: 1 },
    { k: 'tarif', l: 'Tarif HelloAsso', f: p => p.tarif },
    { k: 'ouvrant', l: 'Ouvrant-droit de rattachement', f: p => p.ouvrant, ecran: 1 },
    { k: 'email', l: 'Email', f: (p, c) => emailDe(p, c), ecran: 1 },
    { k: 'telephone', l: 'Téléphone', f: p => champ(p, /t[ée]l[ée]phone|portable|mobile/i), ecran: 1 },
    { k: 'champs', l: 'Tous les champs du formulaire (une colonne par champ)', groupe: 1 },
    { k: 'payeur_nom', l: 'Payeur : nom', f: (p, c) => c.payeur_nom },
    { k: 'payeur_prenom', l: 'Payeur : prénom', f: (p, c) => c.payeur_prenom },
    { k: 'payeur_email', l: 'Payeur : email', f: (p, c) => c.payeur_email },
    { k: 'payeur_adresse', l: 'Payeur : adresse', f: (p, c) => [c.payeur_adresse, c.payeur_cp, c.payeur_ville].filter(Boolean).join(' ') },
    { k: 'payeur_societe', l: 'Payeur : société', f: (p, c) => c.payeur_societe },
    { k: 'sections', l: 'Sections (liste)', f: p => (p.sections || []).join(' ; '), ecran: 1 },
    { k: 'nb_sections', l: 'Nombre de sections', f: p => (p.sections || []).length },
    { k: 'montant_adhesion', l: 'Montant adhésion (€)', f: p => p.montant_adhesion },
    { k: 'montant_sections', l: 'Montant sections (€)', f: p => p.montant_sections },
    { k: 'montant_total', l: 'Montant total personne (€)', f: p => total(p) },
    { k: 'dons_commande', l: 'Dons de la commande (€)', f: (p, c) => ventilation(c).dons || '' },
    { k: 'etat_paiement', l: 'État du paiement', f: p => p.etat_paiement },
    { k: 'suivi', l: 'Suivi (carte, certificat, remarque)', f: (p, c, a) => [a.carte_remise ? 'carte remise' : '', a.certificat ? 'certificat reçu' : '', a.note || ''].filter(Boolean).join(' · '), ecran: 1 },
    { k: 'colonnes_sections', l: 'Une colonne par section (X)', groupe: 1 }
  ];
  const COLONNES_DEFAUT = { export: COLONNES.filter(c => c.k !== 'mois' && c.k !== 'suivi' && c.k !== 'dons_commande').map(c => c.k), ecran: COLONNES.filter(c => c.ecran).map(c => c.k) };
  function champ(p, re) { const k = Object.keys(p.champs || {}).find(x => re.test(x)); return k ? p.champs[k] : ''; }
  function emailDe(p, c) { return champ(p, /e-?mail|courriel/i) || (p.statut !== 'Ayant-droit' ? (c || {}).payeur_email || '' : ''); }
  /* Colonnes effectives (en-tête + fonction de valeur) d'après une sélection de clés, dans l'ordre choisi */
  function colonnes(choix, personnes, inscriptions) {
    const sel = (Array.isArray(choix) && choix.length ? choix : COLONNES_DEFAUT.export).filter(k => COLONNES.some(c => c.k === k));
    const out = [];
    for (const k of sel) {
      const d = COLONNES.find(c => c.k === k);
      if (k === 'champs') for (const ch of champsConnus(personnes)) out.push({ k: 'champ:' + ch, l: ch, f: p => (p.champs || {})[ch] || '' });
      else if (k === 'colonnes_sections') for (const s of [...new Set(inscriptions.map(i => i.section))].sort((a, b) => a.localeCompare(b, 'fr'))) out.push({ k: 'sec:' + s, l: 'Section ' + s, f: p => (p.sections || []).includes(s) ? 'X' : '' });
      else out.push(d);
    }
    return out;
  }

  /* Feuilles de l'export Excel (mêmes onglets que l'ancienne interface : Adhesions, Personnes, Sections, Synthese) */
  function feuillesExport({ saison, commandes, personnes, inscriptions, colonnes: choix, annotations = {}, periode = '' }) {
    const cmdOf = id => commandes.find(c => c.id === id) || {};
    const adh = [['order_id', 'date', 'mois', 'payeur_prenom', 'payeur_nom', 'payeur_email', 'montant_eur', 'dont_adhesions', 'dont_sections', 'dont_dons', 'etat', 'moyen', 'formulaire', 'nb_personnes', 'detail_commande', 'justificatif_en_ligne', 'justificatif_fichier']]
      .concat(commandes.map(c => { const v = ventilation(c); return [num(c.order_id), dateFr(c.date, true), moisDe(c), c.payeur_prenom, c.payeur_nom, c.payeur_email, c.montant, v.adhesions, v.sections, v.dons, c.etat, [...new Set((c.paiements || []).map(p => p.moyen))].join(', '),
        c.formulaire, c.nb_personnes, c.detail, c.recu_url, (c.justificatifs || [])[0] || '']; }));
    const cols = colonnes(choix, personnes, inscriptions);
    const pers = [cols.map(c => c.l)].concat(personnes.map(p => cols.map(c => { const v = c.f(p, cmdOf(p.commande_id), annotations[p.id] || {}); return v === undefined || v === null ? '' : v; })));
    const ins = [['section', 'nom', 'prenom', 'statut', 'ouvrant_droit_rattachement', 'option_helloasso', 'montant_eur', 'order_id']]
      .concat(inscriptions.slice().sort((a, b) => a.section.localeCompare(b.section, 'fr') || txt(a.nom).localeCompare(txt(b.nom), 'fr'))
        .map(i => { const p = personnes.find(x => x.id === i.personne_id) || {}; return [i.section, i.nom, i.prenom, i.statut, p.ouvrant || '', i.option, i.montant, num(cmdOf(i.commande_id).order_id)]; }));
    const sy = synthese(personnes, inscriptions);
    const syn = [['section', 'inscrits', 'dont ouvrants-droit', 'dont ayants-droit', 'dont extérieurs', 'dont autres', 'montant_eur']]
      .concat(sy.sections.map(s => [s.section, s.inscrits, s['Ouvrant-droit'], s['Ayant-droit'], s['Extérieur'], s['Autre'], s.montant]))
      .concat([[], ['Adhérents par statut'], ...STATUTS.map(s => [s, sy.statuts[s]]), ['Total', sy.total]]);
    const M = parMois(commandes, personnes);
    const tot = k => arrondi(M.reduce((t, m) => t + m[k], 0));
    syn.push([], ['Sommes versées', 'montant_eur'], ['Adhésions', tot('adhesions')], ['Sections', tot('sections')], ['Dons', tot('dons')], ...(tot('autres') ? [['Autres', tot('autres')]] : []), ['Total', tot('total')], [], ['Saison ' + saison + (periode ? ' · ' + periode : '')]);
    const mois = [['mois', 'libelle', 'commandes', 'personnes', 'adhesions_eur', 'sections_eur', 'dons_eur', 'autres_eur', 'total_eur', 'donateurs', 'commandes_non_versees']]
      .concat(M.map(m => [m.mois, libMois(m.mois), m.commandes, m.personnes, m.adhesions, m.sections, m.dons, m.autres, m.total, m.donateurs, m.non_versees]))
      .concat([['Total', '', tot('commandes'), tot('personnes'), tot('adhesions'), tot('sections'), tot('dons'), tot('autres'), tot('total'), tot('donateurs'), tot('non_versees')],
        [], ['Commandes remboursées, refusées ou annulées : comptées dans commandes_non_versees, exclues des montants.']]);
    const dons = [['date', 'order_id', 'donateur', 'email', 'libelle', 'montant_eur']];
    for (const c of commandes.filter(x => !nonVersee(x))) for (const d of ventilation(c).dons_detail || []) dons.push([dateFr(c.date, true), num(c.order_id), `${txt(c.payeur_nom).toUpperCase()} ${txt(c.payeur_prenom)}`.trim(), c.payeur_email, d.libelle, d.montant]);
    return [
      { name: 'Adhesions', rows: adh, cols: [12, 16, 14, 16, 28, 10, 10, 10, 24, 8, 50, 30, 30] },
      { name: 'Personnes', rows: pers, cols: pers[0].map(h => Math.min(32, Math.max(10, String(h).length + 2))) },
      { name: 'Sections', rows: ins, cols: [18, 18, 16, 14, 26, 30, 10, 12] },
      { name: 'Synthese', rows: syn, cols: [24, 10, 18, 18, 16, 12, 12] },
      { name: 'Mois', rows: mois, cols: [10, 18, 11, 11, 13, 13, 11, 11, 11, 11] },
      { name: 'Dons', rows: dons, cols: [16, 12, 26, 28, 30, 12] }
    ];
  }

  function num(s) { return /^\d+$/.test(txt(s)) ? +s : txt(s); }
  function dateFr(iso, heure) {
    const m = /^(\d{4})-(\d{2})-(\d{2})(?:T(\d{2}):(\d{2}))?/.exec(txt(iso));
    return m ? `${m[3]}/${m[2]}/${m[1]}${heure && m[4] ? ` ${m[4]}:${m[5]}` : ''}` : txt(iso);
  }
  function fmtEuro(v) { return v === null || v === undefined ? '' : v.toFixed(2).replace('.', ',') + ' €'; }

  /* Saison par défaut d'après une date : du 1er juillet au 30 juin */
  function saisonDe(d = new Date()) { const y = d.getFullYear(), m = d.getMonth() + 1; return m >= 7 ? `${y}-${y + 1}` : `${y - 1}-${y}`; }
  function bornesSaison(s) { const m = /^(\d{4})-(\d{4})$/.exec(txt(s)); return m ? { debut: `${m[1]}-07-01`, fin: `${m[2]}-06-30` } : null; }

  /* Nom de fichier du justificatif : date_NOM_Prénom_commande[_n].pdf, sans caractère interdit */
  function nomJustificatif(c, n = 1) {
    const base = [txt(c.date).slice(0, 10) || 'date', txt(c.payeur_nom).toUpperCase(), txt(c.payeur_prenom), c.order_id].filter(Boolean).join('_') + (n > 1 ? '_' + n : '');
    return base.replace(/[\\/:*?"<>|\x00-\x1f]+/g, '_').replace(/\s+/g, '-').slice(0, 120) + '.pdf';
  }

  const A = { STATUTS, statut, categorie, section, etatPaiement, depuisCommande, depuisLigneExcel, objets, synthese, champsConnus, feuillesExport, dateFr, fmtEuro, saisonDe, bornesSaison, nomJustificatif, euros,
    estDon, nonVersee, ventilation, parMois, moisDe, libMois, filtrerPeriode, dansPeriode, COLONNES, COLONNES_DEFAUT, colonnes, emailDe };
  if (typeof module !== 'undefined' && module.exports) module.exports = A; else root.Adh = A;
})(typeof window !== 'undefined' ? window : globalThis);
