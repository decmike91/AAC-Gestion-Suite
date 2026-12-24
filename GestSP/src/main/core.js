'use strict';
/* GestSP — logique métier sans réseau ni Electron (testée par test/test_core.js) :
   droits et profils, réglages par défaut, classement d'archivage, recherche, suggestions d'indicateurs,
   conservation, validation, diffusion, exports CSV / Excel. */
const zlib = require('zlib');

/* =========================================================== droits SharePoint */
const PK = { VIEW_LIST_ITEMS: 1, ADD_LIST_ITEMS: 2, EDIT_LIST_ITEMS: 3, DELETE_LIST_ITEMS: 4, APPROVE_ITEMS: 5, OPEN_ITEMS: 6, VIEW_VERSIONS: 7,
  MANAGE_LISTS: 12, OPEN: 17, VIEW_PAGES: 18, BROWSE_USER_INFO: 28, MANAGE_PERMISSIONS: 26, MANAGE_WEB: 31, ENUMERATE_PERMISSIONS: 63, FULL_MASK: 65 };
class BasePermissions {
  constructor(high = 0, low = 0) { this.high = high >>> 0; this.low = low >>> 0; }
  static fromJson(d) { d = (d && d.EffectiveBasePermissions) || d || {}; return new BasePermissions(+d.High || 0, +d.Low || 0); }
  static full() { return new BasePermissions(0x7FFFFFFF, 0xFFFFFFFF); }
  static fromKinds(kinds) { const p = new BasePermissions(); for (const k of kinds) p.set(k); return p; }
  set(kind) {
    if (kind === PK.FULL_MASK) { this.high = 0x7FFFFFFF; this.low = 0xFFFFFFFF; return this; }
    const bit = kind - 1; if (bit < 32) this.low = (this.low | (1 << bit)) >>> 0; else this.high = (this.high | (1 << (bit - 32))) >>> 0; return this;
  }
  has(kind) {
    if (kind === PK.FULL_MASK) return this.high === 0x7FFFFFFF && this.low === 0xFFFFFFFF;
    const bit = kind - 1; return bit < 32 ? !!(this.low & (1 << bit)) : !!(this.high & (1 << (bit - 32)));
  }
  or(o) { return new BasePermissions(this.high | o.high, this.low | o.low); }
  toJson() { return { High: String(this.high), Low: String(this.low) }; }
}
class Rights {
  constructor(o = {}) { for (const k of Rights.KEYS) this[k] = !!o[k]; }
  static fromPerms(p) {
    return new Rights({ read: p.has(PK.VIEW_LIST_ITEMS), add: p.has(PK.ADD_LIST_ITEMS), edit: p.has(PK.EDIT_LIST_ITEMS), delete: p.has(PK.DELETE_LIST_ITEMS),
      manage_lists: p.has(PK.MANAGE_LISTS), approve: p.has(PK.APPROVE_ITEMS), view_permissions: p.has(PK.ENUMERATE_PERMISSIONS) || p.has(PK.MANAGE_PERMISSIONS), manage_permissions: p.has(PK.MANAGE_PERMISSIONS) });
  }
  label() {
    if (this.manage_permissions) return 'Contrôle total';
    if (this.manage_lists && this.approve) return 'Conception';
    if (this.manage_lists) return 'Modification';
    if (this.add || this.edit) return 'Collaboration';
    if (this.read) return 'Lecture';
    return 'Aucun accès';
  }
  details() {
    return [['Consulter les documents', this.read], ['Ajouter / archiver des documents, créer des dossiers', this.add], ['Déplacer, renommer, modifier les métadonnées', this.edit],
      ['Supprimer des documents', this.delete], ["Créer des colonnes d'indicateurs", this.manage_lists], ['Voir les droits', this.view_permissions], ['Gérer les droits', this.manage_permissions]];
  }
  toJSON() { return Object.assign(Object.fromEntries(Rights.KEYS.map(k => [k, this[k]])), { label: this.label() }); }
}
Rights.KEYS = ['read', 'add', 'edit', 'delete', 'manage_lists', 'approve', 'view_permissions', 'manage_permissions'];

/* Masques des niveaux d'autorisation standard (mode démonstration) */
const ROLE_KINDS = {
  read: [PK.VIEW_LIST_ITEMS, PK.OPEN_ITEMS, PK.VIEW_VERSIONS, PK.OPEN, PK.VIEW_PAGES, PK.BROWSE_USER_INFO],
  contribute: [PK.VIEW_LIST_ITEMS, PK.OPEN_ITEMS, PK.VIEW_VERSIONS, PK.OPEN, PK.VIEW_PAGES, PK.BROWSE_USER_INFO, PK.ADD_LIST_ITEMS, PK.EDIT_LIST_ITEMS, PK.DELETE_LIST_ITEMS],
  design: [PK.VIEW_LIST_ITEMS, PK.OPEN_ITEMS, PK.VIEW_VERSIONS, PK.OPEN, PK.VIEW_PAGES, PK.BROWSE_USER_INFO, PK.ADD_LIST_ITEMS, PK.EDIT_LIST_ITEMS, PK.DELETE_LIST_ITEMS, PK.APPROVE_ITEMS, PK.MANAGE_LISTS],
};

/* ================================================================== profils */
const LECTEUR = 'Lecteur', UTILISATEUR = 'Utilisateur', CONTROLE_TOTAL = 'Contrôle total';
const PROFILES = [LECTEUR, UTILISATEUR, CONTROLE_TOTAL];
const profileOf = r => (r.manage_permissions ? CONTROLE_TOTAL : (r.add || r.edit) ? UTILISATEUR : LECTEUR);
/* Fonctions soumises au profil : clé -> [libellé, profils autorisés par défaut] */
const FEATURES = {
  indicators: ['Indicateurs : attribuer aux fichiers déjà dans SharePoint', [UTILISATEUR, CONTROLE_TOTAL]],
  search: ['Recherche par mots clés et par indicateurs', [UTILISATEUR, CONTROLE_TOTAL]],
  rights_view: ['Droits : voir les personnes et leurs accès', [UTILISATEUR, CONTROLE_TOTAL]],
  rights_manage: ['Droits : modifier (héritage, niveaux, groupes)', [CONTROLE_TOTAL]],
  multi_deposit: ['Déposer un fichier dans plusieurs dossiers', [UTILISATEUR, CONTROLE_TOTAL]],
  archive: ['Archivage PC → SharePoint', [UTILISATEUR, CONTROLE_TOTAL]],
  download_all: ['Tout télécharger (dossier / bibliothèque)', [UTILISATEUR, CONTROLE_TOTAL]],
  delete: ['Supprimer des documents / dossiers', [UTILISATEUR, CONTROLE_TOTAL]],
  rearchive: ["Effacer un dossier et recommencer l'archivage", [UTILISATEUR, CONTROLE_TOTAL]],
  diffusion: ['Diffuser des documents', [LECTEUR, UTILISATEUR, CONTROLE_TOTAL]],
  versions: ['Versions : extraire, archiver, restaurer', [UTILISATEUR, CONTROLE_TOTAL]],
  validation: ['Validation : demander une relecture', [UTILISATEUR, CONTROLE_TOTAL]],
  approve: ['Validation : valider ou refuser (relecteur désigné)', [UTILISATEUR, CONTROLE_TOTAL]],
  retention: ['Conservation : dates et documents échus', [CONTROLE_TOTAL]],
  alerts: ['Alertes : surveiller des dossiers', [LECTEUR, UTILISATEUR, CONTROLE_TOTAL]],
  dashboard: ['Tableau de bord', [UTILISATEUR, CONTROLE_TOTAL]],
};
/* Droits SharePoint minimaux en plus du profil (le serveur les exige de toute façon) */
const NEEDS = { indicators: ['edit'], rights_view: ['view_permissions'], rights_manage: ['manage_permissions'], multi_deposit: ['add'], archive: ['add'], delete: ['delete'],
  rearchive: ['add', 'delete'], search: ['read'], download_all: ['read'], diffusion: ['read'], versions: ['edit'], validation: ['edit'], approve: ['edit'], retention: ['edit', 'delete'], alerts: ['read'], dashboard: ['read'] };
function featureProfiles(key, profileFeatures) { const o = profileFeatures && profileFeatures[key]; return Array.isArray(o) ? o : FEATURES[key][1]; }
function allowed(key, rights, profileFeatures) {
  if (!FEATURES[key]) return true;
  const prof = profileOf(rights);
  return featureProfiles(key, profileFeatures).includes(prof) && (NEEDS[key] || []).every(n => rights[n]);
}
function capabilities(rights, profileFeatures) { return Object.fromEntries(Object.keys(FEATURES).map(k => [k, allowed(k, rights, profileFeatures)])); }

/* ================================================================== réglages */
const DEFAULT_SETTINGS = {
  /* connexion */
  site_url: 'https://aaccea.cea.fr', username: '', remember_password: true, auto_connect: true, auth_method: 'auto',
  login_page: '/_layouts/15/i2i/SignInFBA.aspx', timeout: 60, last_web: '', last_library: '', last_folder: '',
  /* archivage PC -> SharePoint */
  archive_pattern: '{arborescence}', archive_conflict: 'skip_identical', archive_after: 'nothing', archive_local_done_folder: '_Archivé vers SharePoint',
  archive_exclude: ['~$*', '*.tmp', 'Thumbs.db', 'desktop.ini', '.DS_Store', '_gestsp_indicateurs.json'], archive_max_mb: 250, max_path_length: 400,
  archive_structure: ['Archives/{annee}', 'Archives/{annee}/Courriers', 'Archives/{annee}/Rapports', 'Archives/{annee}/Comptes rendus', 'Archives/{annee}/Présentations', 'Archives/{annee}/Divers'],
  types: { PDF: ['.pdf'], Texte: ['.doc', '.docx', '.odt', '.rtf', '.txt', '.md'], Tableur: ['.xls', '.xlsx', '.xlsm', '.ods', '.csv'], 'Présentation': ['.ppt', '.pptx', '.odp'],
    Image: ['.jpg', '.jpeg', '.png', '.gif', '.bmp', '.tif', '.tiff', '.svg'], Courriel: ['.msg', '.eml'], Archive: ['.zip', '.7z', '.rar'], Plan: ['.dwg', '.dxf', '.step', '.stp'] },
  /* indicateurs de métadonnées : name = nom affiché, column = nom interne SharePoint, kind = Text | Choice | MultiChoice | DateTime | Number | Boolean */
  indicators: [
    { name: 'Statut', column: 'GSP_Statut', kind: 'Choice', choices: ['Brouillon', 'En relecture', 'Validé', 'Diffusé', 'Archivé', 'Obsolète'] },
    { name: 'Confidentialité', column: 'GSP_Confidentialite', kind: 'Choice', choices: ['Public', 'Interne', 'Restreint', 'Confidentiel'] },
    { name: 'Type de document', column: 'GSP_TypeDoc', kind: 'Choice', choices: ['Courrier', 'Rapport', 'Compte rendu', 'Note', 'Procédure', 'Présentation', 'Autre'] },
    { name: 'Projet', column: 'GSP_Projet', kind: 'Text', choices: [] },
    { name: 'Mots clés', column: 'GSP_MotsCles', kind: 'MultiChoice', choices: ['Qualité', 'Sécurité', 'Budget', 'Technique', 'RH'] },
    { name: 'Date de revue', column: 'GSP_DateRevue', kind: 'DateTime', choices: [] },
  ],
  /* indicateurs de classement (comme GestDoc) : colonne « choix multiple » */
  tags_column: 'GSP_Indicateurs', tags_label: 'Indicateurs',
  tags: [
    { name: 'Travail', color: '#1f6fb5', keywords: ['travail', 'projet', 'réunion', 'reunion', 'cr '] },
    { name: 'AAC-CEA', color: '#7a1fa2', keywords: ['aac', 'cea'] },
    { name: 'Perso', color: '#2e7d32', keywords: ['perso', 'personnel', 'famille'] },
    { name: 'Facture', color: '#c62828', keywords: ['facture', 'invoice', 'fact_'] },
    { name: 'Devis', color: '#ef6c00', keywords: ['devis', 'quote', 'offre'] },
    { name: 'RI', color: '#00838f', keywords: ['ri ', "rapport d'intervention", 'intervention'] },
    { name: 'Bilans comptables', color: '#5d4037', keywords: ['bilan comptable', 'comptab', 'grand livre'] },
    { name: 'Bilans financiers', color: '#6d4c41', keywords: ['bilan financier', 'financ', 'trésorerie', 'tresorerie'] },
    { name: "Rapport d'activité", color: '#283593', keywords: ["rapport d'activité", 'rapport activite', 'rapport annuel'] },
    { name: 'Note', color: '#9e9d24', keywords: ['note'] },
    { name: 'Calcul', color: '#455a64', keywords: ['calcul', 'dimensionnement', 'note de calcul'] },
    { name: 'Impôts', color: '#ad1457', keywords: ['impot', 'impôt', 'taxe', 'fiscal'] },
    { name: '3D', color: '#00695c', keywords: ['.stl', '.step', '.stp', '.3mf', '.obj', '.iges', '.igs', '3d'] },
  ],
  profile_features: {},
  backup_root: '',
  /* diffusion */
  diffusion_subject: 'Diffusion de documents - {nb} document(s)',
  diffusion_body: 'Bonjour,\n\nVeuillez trouver ci-dessous les liens vers les documents diffusés :\n\n{liens}\n\nCordialement,',
  diffusion_set_status: 'Diffusé',
  /* validation (Brouillon → En relecture → Validé) */
  workflow_reviewer_column: 'GSP_Relecteur', workflow_due_column: 'GSP_Echeance', workflow_status_review: 'En relecture', workflow_status_ok: 'Validé',
  workflow_status_rejected: 'Brouillon', workflow_checkin_major: true,
  /* conservation : durée (années) par type de document ou par indicateur ; 0 = illimitée */
  retention_column: 'GSP_ConserverJusquau',
  retention: { Facture: 10, Devis: 5, 'Bilans comptables': 10, 'Bilans financiers': 10, 'Impôts': 10, Courrier: 5, 'Compte rendu': 5, Note: 3, Perso: 0 },
  retention_default_years: 0, retention_base: 'created',
  /* alertes */
  watches: [], watch_interval_min: 15,
  /* interface */
  theme: 'clair', favorites: [], saved_searches: [], preview_visible: true, preview_max_mb: 20, learning: true,
  /* mise à jour (même procédure que SPRE Terrain / CNC Studio) */
  maj_source: 'github', maj_dossier: '', maj_auto: true,
};
const SHARED_KEYS = ['profile_features', 'retention', 'tags'];
function mergeSettings(saved) {
  const s = JSON.parse(JSON.stringify(DEFAULT_SETTINGS));
  for (const [k, v] of Object.entries(saved || {})) if (k in s && v !== undefined && v !== null) s[k] = v;
  return s;
}
function docType(ext, types) {
  ext = String(ext || '').toLowerCase();
  for (const [name, exts] of Object.entries(types || {})) if (exts.map(e => e.toLowerCase()).includes(ext)) return name;
  return 'Autres';
}
const statusIndicator = s => (s.indicators || []).find(i => i.name.toLowerCase() === 'statut' || i.column.endsWith('Statut')) || null;
const typeIndicator = s => (s.indicators || []).find(i => /type/i.test(i.name) || /TypeDoc$/.test(i.column)) || null;
const kindsOf = s => Object.fromEntries((s.indicators || []).map(i => [i.column, i.kind]).concat([[s.tags_column, 'MultiChoice'], [s.workflow_reviewer_column, 'Text'], [s.workflow_due_column, 'DateTime'], [s.retention_column, 'DateTime']]));

/* ======================================================= classement d'archivage */
const MOIS = ['Janvier', 'Février', 'Mars', 'Avril', 'Mai', 'Juin', 'Juillet', 'Août', 'Septembre', 'Octobre', 'Novembre', 'Décembre'];
const PATTERN_HELP = '{arborescence} = sous-dossiers d\'origine · {annee} · {mois} (01-12) · {mois_nom} · {annee_mois} (2026-11) · {type} (PDF, Texte, Tableur…) · {extension} · {dossier_source} · {projet} · {utilisateur}';
const { sanitizeName } = (() => { const FORB = /[~"#%&*:<>?/\\{|}]/g; return { sanitizeName: n => (String(n || '').trim().replace(FORB, '_').replace(/\.{2,}/g, '.').replace(/^[. ]+|[. ]+$/g, '') || '_') }; })();
function render(template, values) {
  const out = String(template || '').replace(/\{([a-z_]+(?:[+-]\d+)?)\}/g, (m, key) => {
    const mm = /^annee([+-]\d+)$/.exec(key);
    if (mm) return String(+(values.annee ?? new Date().getFullYear()) + +mm[1]);
    return values[key] !== undefined ? String(values[key]) : m;
  });
  return out.split(/[\\/]+/).filter(p => p.trim() && p.trim() !== '.').map(sanitizeName).join('/');
}
function dateValues(d) {
  d = new Date(d); const m = String(d.getMonth() + 1).padStart(2, '0');
  return { annee: d.getFullYear(), mois: m, mois_nom: MOIS[d.getMonth()], annee_mois: `${d.getFullYear()}-${m}`, jour: String(d.getDate()).padStart(2, '0') };
}
function structurePreview(lines, values) {
  const seen = new Set(), out = [];
  for (let line of lines || []) {
    line = String(line).trim(); if (!line || line.startsWith('#')) continue;
    const p = render(line, values); if (p && !seen.has(p.toLowerCase())) { seen.add(p.toLowerCase()); out.push(p); }
  }
  return out;
}
const globRe = p => new RegExp('^' + String(p).toLowerCase().replace(/[.+^${}()|[\]\\]/g, '\\$&').replace(/\*/g, '.*').replace(/\?/g, '.') + '$');
const isExcluded = (name, patterns) => (patterns || []).some(p => globRe(p).test(String(name).toLowerCase()));
function uniqueName(name, taken) {
  const i = name.lastIndexOf('.'); const stem = i > 0 ? name.slice(0, i) : name, ext = i > 0 ? name.slice(i) : '';
  for (let n = 2; ; n++) { const c = `${stem} (${n})${ext}`; if (!taken.has(c.toLowerCase())) return c; }
}
/* Décide de l'action de chaque fichier à archiver d'après le contenu SharePoint.
   listing : { dossierRelatif: Map(nomMinuscule -> taille) | null (dossier à créer) } */
function planConflicts(ops, listing, mode, baseUrl, maxPath = 400) {
  for (const o of ops) {
    if (o.action === 'erreur') continue;
    const existing = listing[o.rel] || new Map();
    const taken = new Set(existing.keys()), key = o.name.toLowerCase();
    if (existing.has(key)) {
      if (mode === 'skip_identical' && existing.get(key) === o.size) { o.action = 'ignorer (identique)'; o.detail = 'même nom et même taille sur SharePoint'; }
      else if (mode === 'skip_identical' || mode === 'rename') { o.name = uniqueName(o.name, taken); o.action = 'renommer'; o.detail = `existe déjà → ${o.name}`; }
      else if (mode === 'overwrite') { o.action = 'remplacer'; o.detail = 'nouvelle version sur SharePoint'; }
      else { o.action = 'ignorer (existe)'; o.detail = 'un fichier de ce nom existe déjà'; }
    } else { o.action = 'envoyer'; if (listing[o.rel] == null) o.detail = 'dossier créé'; }
    if (!existing.has(o.name.toLowerCase())) existing.set(o.name.toLowerCase(), o.size);
    listing[o.rel] = existing;
    o.dest = baseUrl.replace(/\/$/, '') + (o.rel ? '/' + o.rel : '') + '/' + o.name;
    if (maxPath && o.dest.length > maxPath) { o.action = 'erreur'; o.detail = `chemin trop long pour SharePoint (${o.dest.length} caractères, maximum ${maxPath}) : raccourcissez le nom ou le classement`; }
  }
  return ops;
}

/* ================================================================ recherche */
const fold = s => String(s ?? '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
const asList = v => (v === null || v === undefined || v === '' ? [] : Array.isArray(v) ? v : [v]);
/* Syntaxe : mots (tous requis) · "expression exacte" · #indicateur · -exclure · .pdf (extension) */
function parseQuery(qs) {
  const toks = []; const re = /"([^"]*)"|(\S+)/g; let m;
  while ((m = re.exec(String(qs || '')))) toks.push(m[1] !== undefined ? { t: m[1], quoted: true } : { t: m[2] });
  const out = { include: [], exclude: [], tags: [], exts: [] };
  for (const { t, quoted } of toks) {
    if (!t) continue;
    if (!quoted && t.startsWith('#') && t.length > 1) out.tags.push(fold(t.slice(1)));
    else if (!quoted && t.startsWith('-') && t.length > 1) out.exclude.push(fold(t.slice(1)));
    else if (!quoted && /^\.[A-Za-z0-9]{1,6}$/.test(t)) out.exts.push(t.toLowerCase());
    else out.include.push(fold(t));
  }
  return out;
}
const rowText = (row, cols) => fold([row.name, row.folder, row.author, row.modifiedBy].concat(...cols.map(c => asList(row[c]).map(String))).join(' '));
function matchRow(row, q, cols, tagsCol, filters) {
  const text = rowText(row, cols);
  if (q.include.some(w => !text.includes(w)) || q.exclude.some(w => text.includes(w))) return false;
  if (q.exts.length && !q.exts.some(e => String(row.name || '').toLowerCase().endsWith(e))) return false;
  if (q.tags.length) { const tags = asList(row[tagsCol]).map(fold); if (!q.tags.every(w => tags.some(t => t.startsWith(w)))) return false; }
  for (const [col, want] of Object.entries(filters || {})) {
    if (want === null || want === undefined || want === '' || (Array.isArray(want) && !want.length)) continue;
    const have = asList(row[col]).map(fold);
    if (want === '__vide__') { if (have.length) return false; continue; }
    if (!asList(want).map(fold).every(w => have.includes(w))) return false;
  }
  return true;
}
const filterRows = (rows, qs, cols, tagsCol, filters) => { const q = parseQuery(qs); return rows.filter(r => matchRow(r, q, cols, tagsCol, filters)); };

/* ====================================================== suggestion d'indicateurs */
function suggestTags(name, folder, tags) {
  const hay = ' ' + fold(`${folder || ''} ${name}`).replace(/[_-]/g, ' ') + ' ';
  const i = name.lastIndexOf('.'); const ext = i > 0 ? name.slice(i).toLowerCase() : '';
  const out = [];
  for (const t of tags || []) {
    for (const k of (t.keywords || []).map(fold).concat([fold(t.name)])) {
      if (!k.trim()) continue;
      if (k.startsWith('.')) { if (k === ext) { out.push(t.name); break; } continue; }
      if (hay.includes(k)) {
        const ks = k.trim();
        if (ks.length <= 3 && !new RegExp(`(?<![a-z0-9])${ks.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(?![a-z0-9])`).test(hay)) continue;
        out.push(t.name); break;
      }
    }
  }
  return out;
}
/* Apprentissage : GestSP retient quels mots mènent à quels indicateurs (données { pair: {token: {tag: n}}, tok: {token: n} }) */
const STOP = new Set(['les', 'des', 'pour', 'avec', 'dans', 'une', 'sur', 'par', 'the', 'and', 'pdf', 'docx', 'xlsx', 'doc', 'copie', 'version', 'final', 'v1', 'v2', 'v3']);
function tokens(name, folder = '', words = []) {
  const i = name.lastIndexOf('.'); const base = fold(`${folder} ${i > 0 ? name.slice(0, i) : name}`);
  const out = new Set((base.match(/[a-z][a-z0-9]{2,}/g) || []).filter(t => !STOP.has(t)));
  if (i > 0) out.add('ext:' + name.slice(i + 1).toLowerCase());
  for (let w of words || []) { w = fold(w); if (w.length > 3 && !STOP.has(w)) out.add('mot:' + w); }
  return out;
}
class Learner {
  constructor(data) { this.d = data && data.pair ? data : { pair: {}, tok: {} }; }
  learn(toks, tags) {
    if (!toks || !tags || !tags.length) return;
    for (const t of toks) { this.d.tok[t] = (this.d.tok[t] || 0) + 1; const p = this.d.pair[t] || (this.d.pair[t] = {}); for (const g of tags) p[g] = (p[g] || 0) + 1; }
  }
  suggest(toks, minScore = 0.6) {
    const score = {};
    for (const t of toks || []) { const n = this.d.tok[t]; if (!n || n < 2) continue; for (const [g, k] of Object.entries(this.d.pair[t] || {})) { const s = k / n; if (s >= minScore) score[g] = Math.max(score[g] || 0, s); } }
    return Object.entries(score).sort((a, b) => b[1] - a[1]).map(([g]) => g);
  }
  toJSON() { return this.d; }
}

/* ================================================================ conservation */
function yearsFor(row, rules, def, typeCol, tagsCol) {
  const keys = []; if (typeCol && row[typeCol]) keys.push(String(row[typeCol]));
  keys.push(...asList(row[tagsCol]).map(String));
  const found = keys.filter(k => k in (rules || {})).map(k => +rules[k]);
  if (!found.length) return +def || 0;
  if (found.includes(0)) return 0;   // une règle « illimitée » l'emporte
  return Math.max(...found);
}
function keepUntil(row, rules, def, base, typeCol, tagsCol) {
  const n = yearsFor(row, rules, def, typeCol, tagsCol); const ref = row[base] || row.created;
  if (!n || !ref) return null;
  const d = new Date(ref); const y = d.getUTCFullYear() + n, m = d.getUTCMonth(); let day = d.getUTCDate();
  if (m === 1 && day === 29 && !((y % 4 === 0 && y % 100 !== 0) || y % 400 === 0)) day = 28;
  return `${y}-${String(m + 1).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
}
const expired = (rows, col, today = new Date().toISOString().slice(0, 10)) => rows.filter(r => r[col] && String(r[col]).slice(0, 10) < today);

/* ================================================================ validation */
const reviewerValue = p => (p.email ? `${p.title} <${p.email}>` : p.title);
function isReviewer(value, user) {
  if (!value || !user) return false; const v = String(value).toLowerCase();
  return !!((user.email && v.includes(user.email.toLowerCase())) || (user.title && v.includes(user.title.toLowerCase())));
}

/* ================================================================== diffusion */
function diffusionText(template, links, items) {
  return String(template).replace(/\{nb\}/g, String(items.length)).replace(/\{liens\}/g, links.map(l => '• ' + l).join('\n')).replace(/\{documents\}/g, items.map(i => i.name).join(', '));
}
function mailtoUrl({ to = [], cc = [], subject = '', body = '' }) {
  const p = []; if (cc.length) p.push('cc=' + encodeURIComponent(cc.join(';'))); p.push('subject=' + encodeURIComponent(subject)); p.push('body=' + encodeURIComponent(body));
  return `mailto:${to.map(encodeURIComponent).join(';')}?${p.join('&')}`;
}
/* Brouillon de courriel (.eml, « X-Unsent: 1 » : Outlook l'ouvre comme un nouveau message, pièces jointes comprises) */
function emlDraft({ to = [], cc = [], subject = '', body = '', attachments = [] }) {
  const b64 = s => Buffer.from(s, 'utf8').toString('base64');
  const hdr = s => `=?UTF-8?B?${b64(s)}?=`;
  const wrap = s => s.replace(/.{1,76}/g, '$&\r\n');
  const bound = '----=_GestSP_' + Date.now().toString(36);
  const out = ['X-Unsent: 1', `To: ${to.join(', ')}`].concat(cc.length ? [`Cc: ${cc.join(', ')}`] : [], [`Subject: ${hdr(subject)}`, 'MIME-Version: 1.0']);
  if (!attachments.length) return out.concat(['Content-Type: text/plain; charset="utf-8"', 'Content-Transfer-Encoding: base64', '', wrap(b64(body))]).join('\r\n');
  const parts = [`--${bound}`, 'Content-Type: text/plain; charset="utf-8"', 'Content-Transfer-Encoding: base64', '', wrap(b64(body))];
  for (const a of attachments) parts.push(`--${bound}`, `Content-Type: application/octet-stream; name="${hdr(a.name)}"`, 'Content-Transfer-Encoding: base64', `Content-Disposition: attachment; filename="${hdr(a.name)}"`, '', wrap(a.data.toString('base64')));
  parts.push(`--${bound}--`, '');
  return out.concat([`Content-Type: multipart/mixed; boundary="${bound}"`, '']).concat(parts).join('\r\n');
}

/* ===================================================================== exports */
const cell = v => (v === null || v === undefined ? '' : Array.isArray(v) ? v.join('; ') : String(v));
function toCsv(headers, rows) {
  const e = v => { const s = cell(v); return /[;"\r\n]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s; };
  return '\ufeff' + [headers.map(e).join(';')].concat(rows.map(r => r.map(e).join(';'))).join('\r\n') + '\r\n';
}
/* --- zip minimal (méthode deflate) --- */
const CRC = (() => { const t = new Int32Array(256); for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xEDB88320 ^ (c >>> 1) : c >>> 1; t[n] = c; } return t; })();
const crc32 = b => { let c = -1; for (let i = 0; i < b.length; i++) c = CRC[(c ^ b[i]) & 255] ^ (c >>> 8); return (c ^ -1) >>> 0; };
function zipBuild(files) {
  const locals = [], centrals = []; let off = 0;
  for (const f of files) {
    const data = Buffer.isBuffer(f.data) ? f.data : Buffer.from(f.data, 'utf8'), comp = zlib.deflateRawSync(data), name = Buffer.from(f.name, 'utf8'), crc = crc32(data);
    const lh = Buffer.alloc(30); lh.writeUInt32LE(0x04034b50, 0); lh.writeUInt16LE(20, 4); lh.writeUInt16LE(0x0800, 6); lh.writeUInt16LE(8, 8); lh.writeUInt32LE(0x21, 10);
    lh.writeUInt32LE(crc, 14); lh.writeUInt32LE(comp.length, 18); lh.writeUInt32LE(data.length, 22); lh.writeUInt16LE(name.length, 26);
    const ch = Buffer.alloc(46); ch.writeUInt32LE(0x02014b50, 0); ch.writeUInt16LE(20, 4); ch.writeUInt16LE(20, 6); ch.writeUInt16LE(0x0800, 8); ch.writeUInt16LE(8, 10); ch.writeUInt32LE(0x21, 12);
    ch.writeUInt32LE(crc, 16); ch.writeUInt32LE(comp.length, 20); ch.writeUInt32LE(data.length, 24); ch.writeUInt16LE(name.length, 28); ch.writeUInt32LE(off, 42);
    locals.push(lh, name, comp); centrals.push(ch, name); off += 30 + name.length + comp.length;
  }
  const cd = Buffer.concat(centrals), end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0); end.writeUInt16LE(files.length, 8); end.writeUInt16LE(files.length, 10); end.writeUInt32LE(cd.length, 12); end.writeUInt32LE(off, 16);
  return Buffer.concat(locals.concat([cd, end]));
}
/* --- classeur Excel (.xlsx) d'une feuille : en-tête en gras, filtre automatique, volet figé --- */
function toXlsx(sheetName, headers, rows, widths = []) {
  const x = s => String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c])).replace(/[\x00-\x08\x0b\x0c\x0e-\x1f]/g, '');
  const col = i => { let s = ''; i++; while (i) { const m = (i - 1) % 26; s = String.fromCharCode(65 + m) + s; i = Math.floor((i - 1) / 26); } return s; };
  const cellXml = (v, r, c, bold) => {
    const ref = col(c) + r;
    if (typeof v === 'number' && isFinite(v)) return `<c r="${ref}"${bold ? ' s="1"' : ''}><v>${v}</v></c>`;
    const s = cell(v); if (s === '') return '';
    return `<c r="${ref}" t="inlineStr"${bold ? ' s="1"' : ''}><is><t xml:space="preserve">${x(s)}</t></is></c>`;
  };
  const all = [headers].concat(rows);
  const data = all.map((r, i) => `<row r="${i + 1}">${r.map((v, c) => cellXml(v, i + 1, c, i === 0)).join('')}</row>`).join('');
  const cols = headers.map((h, i) => `<col min="${i + 1}" max="${i + 1}" width="${widths[i] || Math.min(60, Math.max(10, String(h).length + 4))}" customWidth="1"/>`).join('');
  const last = col(headers.length - 1) + Math.max(1, all.length);
  const sheet = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetViews><sheetView workbookViewId="0"><pane ySplit="1" topLeftCell="A2" activePane="bottomLeft" state="frozen"/></sheetView></sheetViews><cols>${cols}</cols><sheetData>${data}</sheetData><autoFilter ref="A1:${last}"/></worksheet>`;
  const name = x(String(sheetName).replace(/[\\/?*[\]:]/g, ' ').slice(0, 31) || 'Feuille1');
  return zipBuild([
    { name: '[Content_Types].xml', data: '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/><Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/></Types>' },
    { name: '_rels/.rels', data: '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/></Relationships>' },
    { name: 'xl/workbook.xml', data: `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets><sheet name="${name}" sheetId="1" r:id="rId1"/></sheets><definedNames><definedName name="_xlnm._FilterDatabase" localSheetId="0" hidden="1">'${name}'!$A$1:$${last.replace(/(\d+)$/, '$$$1')}</definedName></definedNames></workbook>` },
    { name: 'xl/_rels/workbook.xml.rels', data: '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/><Relationship Id="rId2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/></Relationships>' },
    { name: 'xl/styles.xml', data: '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><fonts count="2"><font><sz val="11"/><name val="Calibri"/></font><font><b/><sz val="11"/><name val="Calibri"/></font></fonts><fills count="2"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill></fills><borders count="1"><border/></borders><cellStyleXfs count="1"><xf/></cellStyleXfs><cellXfs count="2"><xf/><xf fontId="1" applyFont="1"/></cellXfs></styleSheet>' },
    { name: 'xl/worksheets/sheet1.xml', data: sheet },
  ]);
}

module.exports = {
  PK, BasePermissions, Rights, ROLE_KINDS, PROFILES, LECTEUR, UTILISATEUR, CONTROLE_TOTAL, profileOf, FEATURES, NEEDS, featureProfiles, allowed, capabilities,
  DEFAULT_SETTINGS, SHARED_KEYS, mergeSettings, docType, statusIndicator, typeIndicator, kindsOf,
  MOIS, PATTERN_HELP, render, dateValues, structurePreview, isExcluded, uniqueName, planConflicts,
  fold, asList, parseQuery, matchRow, filterRows, suggestTags, tokens, Learner,
  yearsFor, keepUntil, expired, reviewerValue, isReviewer, diffusionText, mailtoUrl, emlDraft,
  toCsv, toXlsx, zipBuild, crc32,
};
