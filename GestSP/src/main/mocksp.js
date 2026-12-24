'use strict';
/* SharePoint de démonstration, en mémoire (http://127.0.0.1:port).
   Sert au mode « Démonstration » de GestSP (sans réseau) et aux tests automatiques.
   Reproduit ce que GestSP utilise d'un SharePoint serveur avec connexion par formulaire (FBA) :
   page i2i/SignInFBA.aspx, Authentication.asmx, cookie FedAuth, API REST /_api (odata=verbose), droits
   (niveaux d'autorisation, groupes, héritage), versions, extraction, envoi par morceaux, recherche. */
const http = require('http');
const crypto = require('crypto');
const { BasePermissions, PK, ROLE_KINDS } = require('./core');

const ROLES = [
  { Id: 1073741829, Name: 'Contrôle total', Description: 'Dispose d\'un contrôle total.', Order: 1, kinds: [PK.FULL_MASK] },
  { Id: 1073741828, Name: 'Conception', Description: 'Peut afficher, ajouter, mettre à jour, supprimer, approuver et personnaliser.', Order: 32, kinds: ROLE_KINDS.design },
  { Id: 1073741830, Name: 'Modification', Description: 'Peut ajouter, modifier et supprimer des listes ; afficher, ajouter, mettre à jour et supprimer des éléments.', Order: 48, kinds: ROLE_KINDS.contribute.concat([PK.MANAGE_LISTS]) },
  { Id: 1073741827, Name: 'Collaboration', Description: 'Peut afficher, ajouter, mettre à jour et supprimer des éléments.', Order: 64, kinds: ROLE_KINDS.contribute },
  { Id: 1073741826, Name: 'Lecture', Description: 'Peut afficher des pages et des éléments de liste et télécharger des documents.', Order: 128, kinds: ROLE_KINDS.read },
  { Id: 1073741825, Name: 'Accès limité', Description: 'Peut afficher des listes, bibliothèques et pages spécifiques.', Order: 160, kinds: [PK.OPEN, PK.BROWSE_USER_INFO] },
];
const R = { full: 1073741829, edit: 1073741830, contribute: 1073741827, read: 1073741826 };
const FBA = 'i:0#.f|i2imembershipprovider|';

/* PDF d'une page avec quelques lignes de texte (aperçu des documents de démonstration) */
function miniPdf(lines) {
  const esc = s => String(s).replace(/[\\()]/g, '\\$&').replace(/[^\x20-\x7e]/g, c => ({ 'é': '\\351', 'è': '\\350', 'ê': '\\352', 'à': '\\340', 'â': '\\342', 'ç': '\\347', 'ô': '\\364', 'û': '\\373', 'ù': '\\371', 'î': '\\356', 'É': '\\311', '’': "'" }[c] || '?'));
  const content = 'BT /F1 13 Tf 60 780 Td 18 TL ' + lines.map(l => `(${esc(l)}) Tj T*`).join(' ') + ' ET';
  const objs = ['<< /Type /Catalog /Pages 2 0 R >>', '<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
    '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Resources << /Font << /F1 5 0 R >> >> /Contents 4 0 R >>',
    `<< /Length ${content.length} >>\nstream\n${content}\nendstream`, '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>'];
  let pdf = '%PDF-1.4\n'; const off = [];
  objs.forEach((o, i) => { off.push(pdf.length); pdf += `${i + 1} 0 obj\n${o}\nendobj\n`; });
  const x = pdf.length;
  pdf += `xref\n0 ${objs.length + 1}\n0000000000 65535 f \n` + off.map(o => String(o).padStart(10, '0') + ' 00000 n \n').join('') + `trailer\n<< /Size ${objs.length + 1} /Root 1 0 R >>\nstartxref\n${x}\n%%EOF\n`;
  return Buffer.from(pdf, 'latin1');
}

class MockSharePoint {
  constructor({ title = 'CEA Collab — AAC (démonstration)', seed = true, latency = 0 } = {}) {
    this.title = title; this.latency = latency;
    this.users = new Map(); this.groups = new Map(); this.lists = new Map(); this.sessions = new Map(); this.uploads = new Map();
    this.nextPrincipal = 1; this.webSec = { unique: true, ra: new Map() }; this.admins = new Set();
    this.stats = { requests: 0, logins: 0 };
    this.webs = new Map([['', { prefix: '', title, sec: this.webSec }]]);   // préfixe d'adresse -> site (racine et sous-sites)
    if (seed) this.seed();
  }

  /* ------------------------------------------------------------------ données */
  addUser(login, title, email, password = 'demo') { const u = { Id: this.nextPrincipal++, Title: title, LoginName: FBA + login, Email: email, PrincipalType: 1, password, short: login }; this.users.set(u.Id, u); return u; }
  addGroup(title) { const g = { Id: this.nextPrincipal++, Title: title, LoginName: title, PrincipalType: 8, members: new Set() }; this.groups.set(g.Id, g); return g; }
  addWeb(prefix, title, sec) { const w = { prefix, title, sec }; this.webs.set(prefix, w); return w; }
  webOf(list) { return this.webs.get((list && list.web) || '') || this.webs.get(''); }
  addList(title, root, { template = 101, hidden = false, web = '' } = {}) {
    const id = crypto.randomUUID();
    const ent = 'SP.Data.' + title.replace(/[^A-Za-z0-9]/g, c => (c === ' ' ? '_x0020_' : '')) + (template === 101 ? 'Item' : 'ListItem');
    const l = { Id: id, Title: title, BaseTemplate: template, BaseType: template === 100 ? 0 : 1, Hidden: hidden, root, web, entity: ent, fields: new Map(), items: new Map(), nextId: 1, sec: { unique: false, ra: new Map() }, created: new Date().toISOString() };
    for (const [n, t] of [['Title', 'Text'], ['FileLeafRef', 'File'], ['Modified', 'DateTime'], ['Created', 'DateTime'], ['Author', 'User'], ['Editor', 'User']]) this.addField(l, n, n === 'FileLeafRef' ? 'Nom' : n, t, [], n !== 'Title');
    this.lists.set(id, l); return l;
  }
  addField(l, internal, title, type, choices = [], readOnly = false) { const f = { Id: crypto.randomUUID(), InternalName: internal, Title: title, TypeAsString: type, Choices: choices.slice(), Hidden: false, ReadOnlyField: readOnly }; l.fields.set(internal, f); return f; }
  listByUrl(url) { const u = url.toLowerCase(); for (const l of this.lists.values()) { const r = l.root.toLowerCase(); if (u === r || u.startsWith(r + '/')) return l; } return null; }
  find(url) {
    url = this.norm(url); const l = this.listByUrl(url); if (!l) return null;
    if (url.toLowerCase() === l.root.toLowerCase()) return { list: l, item: null, root: true };
    for (const it of l.items.values()) if (it.url.toLowerCase() === url.toLowerCase()) return { list: l, item: it };
    return null;
  }
  norm(u) { u = String(u || ''); if (/^https?:/.test(u)) u = new URL(u).pathname; u = decodeURIComponent(u); return ('/' + u.replace(/^\/+/, '')).replace(/\/+$/, '') || '/'; }
  addItem(l, url, { folder = false, data = null, by = null, fields = {}, created = null, text = null } = {}) {
    const p = this.find(url.replace(/\/[^/]+$/, ''));
    if (!p) this.addItem(l, url.replace(/\/[^/]+$/, ''), { folder: true, by });
    const now = created || new Date().toISOString();
    const it = { Id: l.nextId++, fs: folder ? 1 : 0, url, name: url.split('/').pop(), dir: url.replace(/\/[^/]+$/, ''), data: folder ? null : (data || Buffer.alloc(0)), text,
      created: now, modified: now, authorId: by ?? 1, editorId: by ?? 1, fields: Object.assign({}, fields), versions: [], major: 1, minor: 0, comment: '', checkedOut: null, sec: { unique: false, ra: new Map() } };
    l.items.set(it.Id, it); return it;
  }
  seed() {
    const jd = this.addUser('jdupont', 'Jean Dupont', 'jean.dupont@cea.fr'), mm = this.addUser('mmartin', 'Marie Martin', 'marie.martin@cea.fr');
    const pl = this.addUser('plecteur', 'Paul Lecteur', 'paul.lecteur@cea.fr'), sb = this.addUser('sbernard', 'Sophie Bernard (I2I)', 'sophie.bernard@partenaire.fr');
    this.addUser('admin', 'Administrateur AAC', 'admin.aac@cea.fr');
    this.admins.add(5);
    const go = this.addGroup('Propriétaires AAC-CEA'), gm = this.addGroup('Membres AAC-CEA'), gv = this.addGroup('Visiteurs AAC-CEA');
    go.members.add(jd.Id); gm.members.add(mm.Id); gv.members.add(pl.Id);
    this.webSec.ra.set(go.Id, new Set([R.full])); this.webSec.ra.set(gm.Id, new Set([R.edit])); this.webSec.ra.set(gv.Id, new Set([R.read]));
    const docs = this.addList('Documents partagés', '/Documents partages'), arch = this.addList('Archives', '/Archives'), proj = this.addList('Projets', '/Projets');
    this.addItem(docs, '/Documents partages/Forms', { folder: true });
    for (const [n, t, k, c] of [['GSP_Statut', 'Statut', 'Choice', ['Brouillon', 'En relecture', 'Validé', 'Diffusé', 'Archivé', 'Obsolète']], ['GSP_Confidentialite', 'Confidentialité', 'Choice', ['Public', 'Interne', 'Restreint', 'Confidentiel']],
      ['GSP_TypeDoc', 'Type de document', 'Choice', ['Courrier', 'Rapport', 'Compte rendu', 'Note', 'Procédure', 'Présentation', 'Autre']], ['GSP_Projet', 'Projet', 'Text', []],
      ['GSP_MotsCles', 'Mots clés', 'MultiChoice', ['Qualité', 'Sécurité', 'Budget', 'Technique', 'RH']], ['GSP_DateRevue', 'Date de revue', 'DateTime', []],
      ['GSP_Indicateurs', 'Indicateurs', 'MultiChoice', ['Travail', 'AAC-CEA', 'Perso', 'Facture', 'Devis', 'RI', 'Bilans comptables', 'Bilans financiers', "Rapport d'activité", 'Note', 'Calcul', 'Impôts', '3D']],
      ['GSP_Relecteur', 'Relecteur', 'Text', []], ['GSP_Echeance', 'Échéance', 'DateTime', []], ['GSP_ConserverJusquau', "Conserver jusqu'au", 'DateTime', []]]) this.addField(docs, n, t, k, c);
    const D = '/Documents partages', d = (y, m, j) => new Date(Date.UTC(y, m - 1, j, 9, 30)).toISOString();
    const pdf = (t, ...l) => miniPdf([t, '', ...l, '', 'Document de démonstration GestSP.']);
    const files = [
      [`${D}/Lisez-moi.txt`, 'Bienvenue sur le site AAC-CEA (démonstration).\nCe site contient les comptes rendus, factures, rapports et procédures du projet ATLAS.\n', { GSP_Statut: 'Validé', GSP_TypeDoc: 'Note', GSP_Indicateurs: ['AAC-CEA'] }, jd, d(2026, 1, 5)],
      [`${D}/Comptes rendus/CR réunion projet 2026-11-04.docx`, null, { GSP_Statut: 'Validé', GSP_TypeDoc: 'Compte rendu', GSP_Projet: 'ATLAS', GSP_Indicateurs: ['Travail', 'AAC-CEA'], GSP_MotsCles: ['Technique'] }, mm, d(2026, 11, 4), 'compte rendu réunion projet ATLAS planning essais budget'],
      [`${D}/Comptes rendus/CR COPIL octobre.pdf`, pdf('Compte rendu du COPIL - octobre 2026', 'Participants : J. Dupont, M. Martin', 'Décision : lancement des essais de qualification.'), { GSP_Statut: 'En relecture', GSP_TypeDoc: 'Compte rendu', GSP_Projet: 'ATLAS', GSP_Indicateurs: ['Travail'], GSP_Relecteur: 'Jean Dupont <jean.dupont@cea.fr>', GSP_Echeance: d(2026, 11, 20) }, mm, d(2026, 10, 28)],
      [`${D}/Factures/Facture_2014-031 Fournisseur.pdf`, pdf('Facture n° 2014-031', 'Montant : 12 450,00 EUR HT', 'Maintenance annuelle des équipements.'), { GSP_Statut: 'Archivé', GSP_Indicateurs: ['Facture'], GSP_MotsCles: ['Budget'] }, jd, d(2014, 3, 12)],
      [`${D}/Factures/Devis maintenance 2026.pdf`, pdf('Devis de maintenance 2026', 'Proposition commerciale', 'Validité : 3 mois.'), { GSP_Statut: 'Brouillon', GSP_Indicateurs: ['Devis'], GSP_MotsCles: ['Budget'] }, mm, d(2026, 9, 2)],
      [`${D}/Rapports/Rapport d'activité 2025.pdf`, pdf("Rapport d'activité 2025", 'Synthèse des actions de l\'année.', 'Faits marquants, indicateurs qualité et sécurité.'), { GSP_Statut: 'Diffusé', GSP_TypeDoc: 'Rapport', GSP_Indicateurs: ["Rapport d'activité", 'AAC-CEA'], GSP_MotsCles: ['Qualité', 'Sécurité'] }, jd, d(2026, 2, 15)],
      [`${D}/Rapports/Note de calcul structure.xlsx`, null, { GSP_TypeDoc: 'Note', GSP_Indicateurs: ['Calcul'], GSP_Projet: 'ATLAS' }, mm, d(2026, 6, 10), 'note de calcul dimensionnement structure charges'],
      [`${D}/Procédures/Procédure archivage.txt`, 'Procédure d\'archivage des documents du projet ATLAS.\n1. Classer par année.\n2. Attribuer les indicateurs (Statut, Type).\n3. Conserver les factures 10 ans.\n', { GSP_Statut: 'Validé', GSP_TypeDoc: 'Procédure', GSP_Confidentialite: 'Interne' }, jd, d(2025, 11, 30)],
      [`${D}/Confidentiel/Budget 2027.xlsx`, null, { GSP_Confidentialite: 'Confidentiel', GSP_MotsCles: ['Budget'] }, jd, d(2026, 10, 1), 'budget prévisionnel 2027'],
      [`${D}/Partenaires/Cahier des charges partenaire.pdf`, pdf('Cahier des charges', 'Prestation de mesures pour le projet ATLAS.'), { GSP_Statut: 'Validé', GSP_Indicateurs: ['Travail'] }, jd, d(2026, 4, 3)],
      ['/Archives/2025/Courriers/Courrier ASN 2025-114.pdf', pdf('Courrier ASN 2025-114', 'Objet : suite de l\'inspection du 12 mai 2025.'), {}, jd, d(2025, 6, 2)],
      ['/Archives/2025/Comptes rendus/CR revue annuelle 2025.pdf', pdf('Revue annuelle 2025'), {}, mm, d(2025, 12, 12)],
      ['/Projets/ATLAS/Planning ATLAS.xlsx', null, {}, mm, d(2026, 9, 15), 'planning jalons essais'],
    ];
    for (const [url, data, fields, by, when, text] of files) {
      const l = this.listByUrl(url);
      const buf = Buffer.isBuffer(data) ? data : Buffer.from(data != null ? data : `Contenu de démonstration : ${url.split('/').pop()}\n${text || ''}\n`, 'utf8');
      this.addItem(l, url, { data: buf, by: by.Id, fields, created: when, text: (typeof data === 'string' ? data : '') + ' ' + (text || '') });
    }
    // dossiers à autorisations propres
    const conf = this.find(`${D}/Confidentiel`).item; conf.sec = { unique: true, ra: new Map([[go.Id, new Set([R.full])]]) };
    const part = this.find(`${D}/Partenaires`).item; part.sec = { unique: true, ra: new Map([[go.Id, new Set([R.full])], [gm.Id, new Set([R.edit])], [sb.Id, new Set([R.read])]]) };
    // historique de versions sur le compte rendu
    const cr = this.find(`${D}/Comptes rendus/CR réunion projet 2026-11-04.docx`).item;
    cr.versions.push({ id: 512, label: '1.0', data: Buffer.from('Première version du compte rendu.\n'), created: d(2026, 11, 4), by: mm.Id, comment: 'Création' });
    cr.major = 2; cr.comment = 'Relecture intégrée';
    this.addItem(proj, '/Projets/ATLAS/Essais', { folder: true, by: mm.Id });
    this.addItem(arch, '/Archives/2024', { folder: true, by: jd.Id });
    // sous-site « Projet ATLAS » (autorisations propres : le partenaire I2I n'a accès qu'à ce sous-site et au dossier Partenaires)
    const at = this.addWeb('/atlas', 'Projet ATLAS', { unique: true, ra: new Map([[go.Id, new Set([R.full])], [gm.Id, new Set([R.edit])], [sb.Id, new Set([R.contribute])]]) });
    this.addWeb('/atlas/lot2', 'ATLAS — Lot 2', at.sec);
    const da = this.addList('Documents ATLAS', '/atlas/Documents', { web: '/atlas' }), dl2 = this.addList('Livrables Lot 2', '/atlas/lot2/Livrables', { web: '/atlas/lot2' });
    this.addList('Pages du site', '/atlas/SitePages', { web: '/atlas', template: 119 });
    this.addItem(da, '/atlas/Documents/Essais/Plan d\'essais ATLAS.pdf', { data: pdf('Plan d\'essais ATLAS', 'Campagne de qualification 2027.'), by: mm.Id, created: d(2026, 9, 20), text: 'plan essais qualification ATLAS' });
    this.addItem(da, '/atlas/Documents/Livrables/Rapport intermédiaire.docx', { data: Buffer.from('rapport intermédiaire ATLAS'), by: sb.Id, created: d(2026, 11, 2), text: 'rapport intermédiaire ATLAS' });
    this.addItem(dl2, '/atlas/lot2/Livrables/Lot 2 - Spécification.pdf', { data: pdf('Spécification du lot 2'), by: mm.Id, created: d(2026, 10, 5) });
    this.addUser('externe', 'Compte sans accès', 'externe@partenaire.fr');
  }

  /* ------------------------------------------------------------------ droits */
  principalsOf(u) { const s = new Set([u.Id]); for (const g of this.groups.values()) if (g.members.has(u.Id)) s.add(g.Id); return s; }
  secOf(list, item) {
    if (item) {
      if (item.sec.unique) return item.sec;
      const p = this.find(item.dir); if (p && p.item) return this.secOf(list, p.item);
    }
    if (list && list.sec.unique) return list.sec;
    return this.webOf(list).sec;
  }
  permsFor(u, sec) {
    if (!u) return new BasePermissions();
    if (this.admins.has(u.Id)) return BasePermissions.full();
    const mine = this.principalsOf(u); let p = new BasePermissions();
    for (const [pid, roles] of sec.ra) if (mine.has(pid)) for (const rid of roles) { const r = ROLES.find(x => x.Id === rid); if (r) p = p.or(BasePermissions.fromKinds(r.kinds)); }
    return p;
  }
  can(u, list, item, kind) { return this.permsFor(u, this.secOf(list, item)).has(kind); }
  /* visible : droit de lecture, ou accès à un élément plus bas (SharePoint montre alors le chemin jusqu'à lui) */
  visible(u, list, item) {
    if (this.can(u, list, item, PK.VIEW_LIST_ITEMS)) return true;
    const p = item ? item.url.toLowerCase() + '/' : list.root.toLowerCase() + '/';
    for (const it of list.items.values()) if (it.sec.unique && it.url.toLowerCase().startsWith(p) && this.permsFor(u, it.sec).has(PK.VIEW_LIST_ITEMS)) return true;
    return false;
  }

  /* ------------------------------------------------------------------ JSON */
  userJson(u) { return { __metadata: { type: 'SP.User' }, Id: u.Id, Title: u.Title, LoginName: u.LoginName, Email: u.Email, PrincipalType: 1, IsSiteAdmin: this.admins.has(u.Id) }; }
  groupJson(g) { return { __metadata: { type: 'SP.Group' }, Id: g.Id, Title: g.Title, LoginName: g.LoginName, PrincipalType: 8 }; }
  principalJson(id) { return this.users.has(id) ? this.userJson(this.users.get(id)) : this.groupJson(this.groups.get(id)); }
  listJson(l) { return { __metadata: { type: 'SP.List' }, Id: l.Id, Title: l.Title, BaseTemplate: l.BaseTemplate, BaseType: l.BaseType, Hidden: l.Hidden, ItemCount: l.items.size, ListItemEntityTypeFullName: l.entity, RootFolder: { ServerRelativeUrl: l.root }, HasUniqueRoleAssignments: l.sec.unique, Created: l.created }; }
  who(id) { const u = this.users.get(id); return { Title: u ? u.Title : 'Compte système' }; }
  label(it) { return `${it.major}.${it.minor}`; }
  fieldsJson(l, it) {
    const o = { __metadata: { type: l.entity }, Id: it.Id, ID: it.Id, FSObjType: it.fs, FileLeafRef: it.name, FileRef: it.url, FileDirRef: it.dir, Title: it.fields.Title || (it.fs ? it.name : ''),
      Modified: it.modified, Created: it.created, AuthorId: it.authorId, EditorId: it.editorId, HasUniqueRoleAssignments: it.sec.unique };
    for (const [k, v] of Object.entries(it.fields)) { const f = l.fields.get(k); o[k] = f && f.TypeAsString === 'MultiChoice' ? { __metadata: { type: 'Collection(Edm.String)' }, results: [].concat(v || []) } : v; }
    for (const f of l.fields.values()) if (f.InternalName.startsWith('GSP_') && !(f.InternalName in o)) o[f.InternalName] = f.TypeAsString === 'MultiChoice' ? { __metadata: { type: 'Collection(Edm.String)' }, results: [] } : null;
    return o;
  }
  itemJson(l, it) {
    return Object.assign(this.fieldsJson(l, it), { Editor: this.who(it.editorId), Author: this.who(it.authorId),
      File: it.fs ? { __deferred: {} } : { Length: String(it.data.length), UIVersionLabel: this.label(it), CheckedOutByUser: it.checkedOut ? this.who(it.checkedOut) : { __deferred: {} } } });
  }
  fileJson(l, it) {
    return { __metadata: { type: 'SP.File' }, Name: it.name, ServerRelativeUrl: it.url, Length: String(it.data.length), TimeLastModified: it.modified, TimeCreated: it.created, UIVersionLabel: this.label(it), UIVersion: it.major * 512 + it.minor,
      CheckInComment: it.comment, Exists: true, CheckOutType: it.checkedOut ? 0 : 2, ListItemAllFields: this.fieldsJson(l, it), ModifiedBy: this.who(it.editorId), Author: this.who(it.authorId), CheckedOutByUser: it.checkedOut ? this.who(it.checkedOut) : { __deferred: {} } };
  }
  folderJson(l, it, root = false) {
    const url = root ? l.root : it.url;
    const n = [...l.items.values()].filter(x => x.dir.toLowerCase() === url.toLowerCase()).length;
    return { __metadata: { type: 'SP.Folder' }, Name: root ? l.root.split('/').pop() : it.name, ServerRelativeUrl: url, ItemCount: n, Exists: true, TimeLastModified: it ? it.modified : l.created, ListItemAllFields: it ? this.fieldsJson(l, it) : {} };
  }

  /* ------------------------------------------------------------------ serveur HTTP */
  start(port = 0) {
    this.server = http.createServer((req, res) => this.handle(req, res).catch(e => { if (!res.headersSent) this.err(res, e.status || 500, e.message); else res.end(); }));
    return new Promise(r => this.server.listen(port, '127.0.0.1', () => { this.port = this.server.address().port; this.url = `http://127.0.0.1:${this.port}`; r(this.url); }));
  }
  stop() { return new Promise(r => (this.server ? this.server.close(() => r()) : r())); }
  json(res, obj, status = 200, headers = {}) { const b = Buffer.from(JSON.stringify(obj)); res.writeHead(status, Object.assign({ 'Content-Type': 'application/json;odata=verbose;charset=utf-8', 'Content-Length': b.length }, headers)); res.end(b); }
  err(res, status, msg) { this.json(res, { error: { code: `-2147024809, ${status === 404 ? 'System.IO.FileNotFoundException' : status === 403 ? 'System.UnauthorizedAccessException' : 'Microsoft.SharePoint.SPException'}`, message: { lang: 'fr-FR', value: msg } } }, status); }
  cookies(req) { return Object.fromEntries(String(req.headers.cookie || '').split(';').map(c => c.trim().split('=')).filter(x => x[0]).map(([k, ...v]) => [k, v.join('=')])); }
  me(req) { const t = this.cookies(req).FedAuth; return t && this.sessions.has(t) ? this.users.get(this.sessions.get(t)) : null; }
  openSession(u, persist) { const t = crypto.randomBytes(24).toString('base64url'); this.sessions.set(t, u.Id); this.stats.logins++; return `FedAuth=${t}; path=/; HttpOnly${persist ? '; expires=' + new Date(Date.now() + 864e5 * 5).toUTCString() : ''}`; }
  checkUser(login, password) { login = String(login || '').trim().toLowerCase().replace(/^.*[|\\]/, ''); for (const u of this.users.values()) if ((u.short === login || u.Email.toLowerCase() === login) && u.password === password) return u; return null; }
  loginPage(ret, erreur = '') {
    return `<!DOCTYPE html><html lang="fr"><head><meta charset="utf-8"><title>Connexion - CEA Collab</title><style>body{font-family:Segoe UI,Arial;background:#eef2f7;display:flex;justify-content:center;padding-top:80px}form{background:#fff;padding:28px 34px;border-radius:8px;box-shadow:0 2px 10px #0002;width:340px}h1{font-size:20px;color:#1f4e79}label{display:block;margin:12px 0 4px;font-size:13px}input[type=text],input[type=password]{width:100%;padding:8px;box-sizing:border-box}.e{color:#b3261e;font-size:13px}button,input[type=submit]{margin-top:16px;background:#1f6fb5;color:#fff;border:0;padding:9px 18px;border-radius:4px}</style></head><body>
<form method="post" action="./SignInFBA.aspx?ReturnUrl=${encodeURIComponent(ret)}" id="aspnetForm"><h1>CEA Collab — I2I Partenaires</h1><p style="font-size:13px">Site de démonstration GestSP (comptes : jdupont, mmartin, plecteur, sbernard — mot de passe : demo)</p>
<input type="hidden" name="__VIEWSTATE" value="dDwtMTA4NzI4MDM7Oz4="><input type="hidden" name="__EVENTVALIDATION" value="ZXZ0">
${erreur ? `<p class="e">${erreur}</p>` : ''}<label for="u">Identifiant</label><input type="text" id="u" name="ctl00$PlaceHolderMain$signInControl$UserName">
<label for="p">Mot de passe</label><input type="password" id="p" name="ctl00$PlaceHolderMain$signInControl$password">
<label><input type="checkbox" name="ctl00$PlaceHolderMain$signInControl$RememberMe"> Rester connecté</label>
<input type="submit" name="ctl00$PlaceHolderMain$signInControl$login" value="Se connecter"></form></body></html>`;
  }
  async body(req) { const c = []; for await (const x of req) c.push(x); return Buffer.concat(c); }

  async handle(req, res) {
    this.stats.requests++;
    if (this.latency) await new Promise(r => setTimeout(r, this.latency));
    const u = new URL(req.url, 'http://x'); const path = decodeURIComponent(u.pathname); const low = path.toLowerCase();
    const body = await this.body(req);
    const html = (s, status = 200, h = {}) => { res.writeHead(status, Object.assign({ 'Content-Type': 'text/html; charset=utf-8' }, h)); res.end(s); };
    const redirect = (to, h = {}) => { res.writeHead(302, Object.assign({ Location: to }, h)); res.end(); };
    /* --- authentification --- */
    if (low === '/_vti_bin/authentication.asmx') {
      const x = body.toString('utf8'); const g = t => ((new RegExp(`<${t}>([\\s\\S]*?)</${t}>`).exec(x) || [])[1] || '').replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>');
      const usr = this.checkUser(g('username'), g('password'));
      const xml = c => `<?xml version="1.0" encoding="utf-8"?><soap:Envelope xmlns:soap="http://schemas.xmlsoap.org/soap/envelope/"><soap:Body><LoginResponse xmlns="http://schemas.microsoft.com/sharepoint/soap/"><LoginResult><CookieName>FedAuth</CookieName><ErrorCode>${c}</ErrorCode><TimeoutSeconds>1800</TimeoutSeconds></LoginResult></LoginResponse></soap:Body></soap:Envelope>`;
      res.writeHead(200, Object.assign({ 'Content-Type': 'text/xml; charset=utf-8' }, usr ? { 'Set-Cookie': this.openSession(usr, false) } : {}));
      return res.end(xml(usr ? 'NoError' : 'PasswordNotMatch'));
    }
    if (low.endsWith('/_layouts/15/i2i/signinfba.aspx')) {
      const ret = u.searchParams.get('ReturnUrl') || '/';
      if (req.method === 'POST') {
        const f = new URLSearchParams(body.toString('utf8'));
        const usr = this.checkUser(f.get('ctl00$PlaceHolderMain$signInControl$UserName'), f.get('ctl00$PlaceHolderMain$signInControl$password'));
        if (!usr) return html(this.loginPage(ret, 'Identifiant ou mot de passe incorrect.'));
        let dest = ret; try { const s = new URL(ret, 'http://x').searchParams.get('Source'); if (/authenticate\.aspx/i.test(ret)) dest = s || '/'; } catch (e) {}
        return redirect(dest.startsWith('/') ? dest : '/', { 'Set-Cookie': this.openSession(usr, !!f.get('ctl00$PlaceHolderMain$signInControl$RememberMe')) });
      }
      return html(this.loginPage(ret));
    }
    if (low === '/_layouts/15/authenticate.aspx') return redirect('/_layouts/15/i2i/SignInFBA.aspx?ReturnUrl=' + encodeURIComponent(u.pathname + u.search));
    if (low === '/_layouts/15/signout.aspx') { const t = this.cookies(req).FedAuth; if (t) this.sessions.delete(t); return redirect('/', { 'Set-Cookie': 'FedAuth=; path=/; expires=Thu, 01 Jan 1970 00:00:00 GMT' }); }
    const me = this.me(req);
    if (!me) return redirect('/_layouts/15/Authenticate.aspx?Source=' + encodeURIComponent(u.pathname + u.search));
    if (low === '/' || low === '/default.aspx' || low === '/sitepages/accueil.aspx') return html(`<!DOCTYPE html><html lang="fr"><head><meta charset="utf-8"><title>${this.title}</title></head><body style="font-family:Segoe UI,Arial"><h1>${this.title}</h1><p>Connecté : ${me.Title}</p></body></html>`);
    const ai = low.indexOf('/_api/');
    if (ai >= 0) { const W = this.webs.get(path.slice(0, ai)); if (!W) return this.err(res, 404, 'Site introuvable.'); return this.api(req, res, u, path.slice(ai + 6), body, me, W); }
    /* téléchargement direct (navigateur) et versions (/_vti_history/512/...) */
    const hv = /^\/_vti_history\/(\d+)(\/.*)$/.exec(path);
    const target = this.find(hv ? hv[2] : path);
    if (target && target.item && !target.item.fs) {
      if (!this.can(me, target.list, target.item, PK.OPEN_ITEMS)) return this.err(res, 403, 'Accès refusé.');
      let data = target.item.data;
      if (hv) { const v = target.item.versions.find(x => x.id === +hv[1]); if (!v) return this.err(res, 404, 'Version introuvable.'); data = v.data; }
      res.writeHead(200, { 'Content-Type': 'application/octet-stream', 'Content-Length': data.length }); return res.end(data);
    }
    return this.err(res, 404, 'Page introuvable.');
  }

  /* ================================================================== API REST */
  segments(p) {   // découpe sur « / » hors parenthèses et apostrophes
    const out = []; let cur = '', depth = 0, quote = false;
    for (let i = 0; i < p.length; i++) {
      const c = p[i];
      if (c === "'") { if (quote && p[i + 1] === "'") { cur += "''"; i++; continue; } quote = !quote; }
      if (!quote) { if (c === '(') depth++; if (c === ')') depth--; if (c === '/' && depth === 0) { if (cur) out.push(cur); cur = ''; continue; } }
      cur += c;
    }
    if (cur) out.push(cur);
    return out.map(s => { const m = /^([^(]+)(?:\((.*)\))?$/s.exec(s); return { name: m[1], lname: m[1].toLowerCase(), args: m[2] }; });
  }
  args(a) {   // url='x',overwrite=true  ->  { url: 'x', overwrite: 'true' } ; 'x' -> { _: 'x' } ; guid'..' -> { _: '..' }
    const o = {}; if (a == null) return o;
    const re = /(?:(\w+)\s*=\s*)?(?:guid'([^']*)'|'((?:[^']|'')*)'|([^,]+))/g; let m;
    while ((m = re.exec(a))) { const v = m[2] ?? (m[3] !== undefined ? m[3].replace(/''/g, "'") : m[4].trim()); o[m[1] || '_'] = v; if (re.lastIndex === m.index) re.lastIndex++; }
    return o;
  }
  async api(req, res, u, p, body, me, W = this.webs.get('')) {
    const method = (req.headers['x-http-method'] || req.method).toUpperCase();
    const segs = this.segments(p);
    const J = () => { try { return JSON.parse(body.toString('utf8') || '{}'); } catch (e) { return {}; } };
    const ok = obj => this.json(res, obj === undefined ? { 'odata.null': true } : { d: obj });
    const list = arr => ok({ results: arr });
    const deny = () => this.err(res, 403, "Accès refusé. Vous n'avez pas l'autorisation d'effectuer cette action ou d'accéder à cette ressource.");
    const nf = (m = 'Fichier introuvable.') => this.err(res, 404, m);
    const need = (l, it, k) => this.can(me, l, it, k);
    const top = +(u.searchParams.get('$top') || 100), skip = +((/p_ID=(\d+)/.exec(u.searchParams.get('$skiptoken') || '') || [])[1] || 0);

    if (segs[0].lname === 'contextinfo') return ok({ GetContextWebInformation: { FormDigestValue: '0x' + crypto.randomBytes(16).toString('hex') + ',' + new Date().toUTCString(), FormDigestTimeoutSeconds: 1800, WebFullUrl: this.url, SiteFullUrl: this.url } });
    if (segs[0].lname === 'search') return this.search(u, me, ok, W);
    if (segs[0].lname === 'sp.movecopyutil.movefolder') { const a = J(); const f = this.find(a.srcUrl); if (!f || !f.item) return nf(); if (!need(f.list, f.item, PK.DELETE_LIST_ITEMS)) return deny(); this.relocate(f.list, f.item, this.norm(a.destUrl), me); return ok({}); }
    if (segs[0].lname !== 'web') return nf('Point d\'entrée inconnu.');

    let ctx = { t: 'web' };
    for (let i = 1; i < segs.length; i++) {
      const s = segs[i], A = this.args(s.args), last = i === segs.length - 1;
      const sec = () => (ctx.t === 'web' ? W.sec : ctx.t === 'list' ? this.secOf(ctx.list, null) : this.secOf(ctx.list, ctx.item));
      switch (s.lname) {
        case 'currentuser':
          if (!this.permsFor(me, W.sec).has(PK.OPEN) && !this.accesQuelconque(me, W)) return deny();
          ctx = { t: 'user', u: me }; break;
        case 'webs': case 'getsubwebsfilteredforcurrentuser': {
          const kids = [...this.webs.values()].filter(w => w.prefix && w.prefix.startsWith(W.prefix + '/') && !w.prefix.slice(W.prefix.length + 1).includes('/') && (this.permsFor(me, w.sec).has(PK.OPEN) || this.accesQuelconque(me, w)));
          return list(kids.map(w => ({ __metadata: { type: s.lname === 'webs' ? 'SP.Web' : 'SP.WebInformation' }, Title: w.title, ServerRelativeUrl: w.prefix, Url: this.url + w.prefix })));
        }
        case 'effectivebasepermissions': return ok(Object.assign({ __metadata: { type: 'SP.BasePermissions' } }, this.permsFor(me, sec()).toJson()));
        case 'getusereffectivepermissions': {
          if (!this.permsFor(me, sec()).has(PK.ENUMERATE_PERMISSIONS)) return deny();
          const login = String(u.searchParams.get('@u') || '').replace(/^'|'$/g, '').replace(/''/g, "'").toLowerCase();
          const who = [...this.users.values()].find(x => x.LoginName.toLowerCase() === login || x.short === login);
          return ok({ GetUserEffectivePermissions: this.permsFor(who, sec()).toJson() });
        }
        case 'lists':
          if (s.args !== undefined) { ctx = { t: 'list', list: this.lists.get(A._) }; if (!ctx.list) return nf('Liste introuvable.'); break; }
          if (method === 'POST') { const a = J(); if (!this.permsFor(me, W.sec).has(PK.MANAGE_LISTS)) return deny(); const l = this.addList(a.Title, W.prefix + '/Lists/' + a.Title.replace(/[^A-Za-z0-9]/g, ''), { template: a.BaseTemplate || 100, web: W.prefix }); return ok(this.listJson(l)); }
          if (last) {
            let ls = [...this.lists.values()].filter(l => (l.web || '') === W.prefix && (this.visible(me, l, null) || this.can(me, l, null, PK.OPEN)));
            const f = u.searchParams.get('$filter') || '';
            if (/BaseTemplate eq 101/.test(f)) ls = ls.filter(l => l.BaseTemplate === 101);
            if (/BaseType eq 1/.test(f)) ls = ls.filter(l => l.BaseType === 1);
            if (/Hidden eq false/.test(f)) ls = ls.filter(l => !l.Hidden);
            return list(ls.map(l => this.listJson(l)));
          }
          ctx = { t: 'lists' }; break;
        case 'getbytitle': { const l = [...this.lists.values()].find(x => (x.web || '') === W.prefix && x.Title.toLowerCase() === String(A._).toLowerCase()); if (!l) return nf('Liste introuvable.'); ctx = { t: 'list', list: l }; break; }
        case 'items': {
          const l = ctx.list;
          if (s.args !== undefined) { const it = l.items.get(+A._); if (!it || !need(l, it, PK.VIEW_LIST_ITEMS)) return nf('Élément introuvable.'); ctx = { t: 'item', list: l, item: it }; break; }
          if (method === 'POST') { if (!need(l, null, PK.ADD_LIST_ITEMS)) return deny(); const a = J(); delete a.__metadata; const it = this.addItem(l, `${l.root}/${l.nextId}_.000`, { by: me.Id, fields: a }); it.name = `${it.Id}_.000`; it.url = `${l.root}/${it.name}`; return ok(this.itemJson(l, it)); }
          if (!need(l, null, PK.VIEW_LIST_ITEMS)) return deny();
          let rows = [...l.items.values()].filter(it => it.name !== 'Forms' && need(l, it, PK.VIEW_LIST_ITEMS));
          const f = u.searchParams.get('$filter') || '';
          const mf = /Modified gt datetime'([^']+)'/.exec(f); if (mf) rows = rows.filter(it => it.modified > mf[1]);
          if (/Id desc/i.test(u.searchParams.get('$orderby') || '')) rows.sort((a, b) => b.Id - a.Id); else rows.sort((a, b) => a.Id - b.Id);
          if (skip) rows = rows.filter(it => (/Id desc/i.test(u.searchParams.get('$orderby') || '') ? it.Id < skip : it.Id > skip));
          const page = rows.slice(0, top), more = rows.length > top;
          const next = more ? `${this.url}/_api/web/lists(guid'${l.Id}')/items?${new URLSearchParams(Object.assign(Object.fromEntries(u.searchParams), { $skiptoken: `Paged=TRUE&p_ID=${page[page.length - 1].Id}` })).toString()}` : undefined;
          return ok(Object.assign({ results: page.map(it => this.itemJson(l, it)) }, next ? { __next: next } : {}));
        }
        case 'fields': {
          const l = ctx.list;
          if (s.args !== undefined) { const f = [...l.fields.values()].find(x => x.Id === A._); if (!f) return nf(); ctx = { t: 'field', list: l, field: f }; break; }
          if (last) return list([...l.fields.values()].map(f => ({ __metadata: { type: f.TypeAsString === 'MultiChoice' ? 'SP.FieldMultiChoice' : f.TypeAsString === 'Choice' ? 'SP.FieldChoice' : 'SP.Field' }, Id: f.Id, InternalName: f.InternalName, Title: f.Title, TypeAsString: f.TypeAsString, Hidden: f.Hidden, ReadOnlyField: f.ReadOnlyField, Choices: { results: f.Choices } })));
          ctx = { t: 'fields', list: l }; break;
        }
        case 'getbyinternalnameortitle': { const f = ctx.list.fields.get(A._) || [...ctx.list.fields.values()].find(x => x.Title === A._); if (!f) return nf('Colonne introuvable.'); ctx = { t: 'field', list: ctx.list, field: f }; break; }
        case 'createfieldasxml': {
          const l = ctx.list; if (!need(l, null, PK.MANAGE_LISTS)) return deny();
          const x = J().parameters.SchemaXml; const g = a => ((new RegExp(`${a}="([^"]*)"`).exec(x) || [])[1] || '');
          const ch = [...x.matchAll(/<CHOICE>([^<]*)<\/CHOICE>/g)].map(m => m[1].replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"'));
          const f = this.addField(l, g('Name'), g('DisplayName'), g('Type'), ch); return ok({ Id: f.Id, InternalName: f.InternalName, Title: f.Title, TypeAsString: f.TypeAsString });
        }
        case 'roledefinitions': return list(ROLES.map(r => ({ __metadata: { type: 'SP.RoleDefinition' }, Id: r.Id, Name: r.Name, Description: r.Description, Order: r.Order, Hidden: false })));
        case 'roleassignments': {
          const sc = sec();
          if (s.args === undefined && last) {
            if (!this.permsFor(me, sc).has(PK.ENUMERATE_PERMISSIONS)) return deny();
            return list([...sc.ra].map(([pid, roles]) => ({ PrincipalId: pid, Member: this.principalJson(pid), RoleDefinitionBindings: { results: [...roles].map(id => { const r = ROLES.find(x => x.Id === id); return { Id: r.Id, Name: r.Name, Description: r.Description, Order: r.Order }; }) } })));
          }
          ctx = Object.assign({}, ctx, { t: 'ra', on: ctx }); break;
        }
        case 'addroleassignment': case 'removeroleassignment': case 'getbyprincipalid': {
          const on = ctx.on; const tgt = on.t === 'web' ? W.sec : on.t === 'list' ? on.list.sec : on.item.sec;
          if (!this.permsFor(me, on.t === 'web' ? W.sec : this.secOf(on.list, on.item)).has(PK.MANAGE_PERMISSIONS)) return deny();
          if (!tgt.unique && on.t !== 'web') return this.err(res, 400, "Les autorisations sont héritées : arrêter l'héritage d'abord.");
          const pid = +(A.principalid ?? A._);
          if (s.lname === 'addroleassignment') { if (!tgt.ra.has(pid)) tgt.ra.set(pid, new Set()); tgt.ra.get(pid).add(+A.roledefid); }
          else if (s.lname === 'removeroleassignment') { const st = tgt.ra.get(pid); if (st) { st.delete(+A.roledefid); if (!st.size) tgt.ra.delete(pid); } }
          else if (method === 'DELETE') tgt.ra.delete(pid);
          return ok({});
        }
        case 'breakroleinheritance': case 'resetroleinheritance': {
          if (!this.permsFor(me, sec()).has(PK.MANAGE_PERMISSIONS)) return deny();
          const obj = ctx.t === 'list' ? ctx.list : ctx.item;
          if (s.lname === 'breakroleinheritance') { if (!obj.sec.unique) { const from = sec(); obj.sec = { unique: true, ra: A.copyRoleAssignments === 'false' ? new Map([[me.Id, new Set([R.full])]]) : new Map([...from.ra].map(([k, v]) => [k, new Set(v)])) }; } }
          else obj.sec = { unique: false, ra: new Map() };
          return ok({});
        }
        case 'siteusers': if (last) return list([...this.users.values()].map(x => this.userJson(x))); break;
        case 'sitegroups':
          if (s.args !== undefined) { const g = this.groups.get(+A._); if (!g) return nf('Groupe introuvable.'); ctx = { t: 'group', g }; break; }
          if (last) return list([...this.groups.values()].map(g => this.groupJson(g)));
          break;
        case 'users':
          if (ctx.t === 'group') {
            if (method === 'POST' && last) { if (!this.permsFor(me, W.sec).has(PK.MANAGE_PERMISSIONS)) return deny(); const a = J(); const who = [...this.users.values()].find(x => x.LoginName.toLowerCase() === String(a.LoginName).toLowerCase() || x.short === String(a.LoginName).toLowerCase()); if (!who) return nf('Utilisateur introuvable.'); ctx.g.members.add(who.Id); return ok(this.userJson(who)); }
            if (last) return list([...ctx.g.members].map(id => this.userJson(this.users.get(id))));
          }
          break;
        case 'removebyid': if (!this.permsFor(me, W.sec).has(PK.MANAGE_PERMISSIONS)) return deny(); ctx.g.members.delete(+A._); return ok({});
        case 'getuserbyid': { const x = this.users.get(+A._); if (!x) return nf('Utilisateur introuvable.'); ctx = { t: 'user', u: x }; break; }
        case 'groups': if (ctx.t === 'user') return list([...this.groups.values()].filter(g => g.members.has(ctx.u.Id)).map(g => this.groupJson(g))); break;
        case 'ensureuser': { const a = J(); const lg = String(a.logonName || '').toLowerCase(); const who = [...this.users.values()].find(x => x.LoginName.toLowerCase() === lg || x.short === lg || x.Email.toLowerCase() === lg); if (!who) return nf("L'utilisateur spécifié est introuvable."); return ok(this.userJson(who)); }
        case 'folders': {
          if (ctx.t === 'web' && method === 'POST') {
            const url = this.norm(J().ServerRelativeUrl); const l = this.listByUrl(url); if (!l) return nf('Bibliothèque introuvable.');
            const par = this.find(url.replace(/\/[^/]+$/, '')); if (!par) return nf('Dossier parent introuvable.');
            if (!need(l, par.item, PK.ADD_LIST_ITEMS)) return deny();
            const ex = this.find(url); if (ex) return ok(this.folderJson(l, ex.item));
            return ok(this.folderJson(l, this.addItem(l, url, { folder: true, by: me.Id })));
          }
          if (ctx.t === 'folder') {
            const url = ctx.root ? ctx.list.root : ctx.item.url;
            if (!this.visible(me, ctx.list, ctx.item)) return deny();
            return list([...ctx.list.items.values()].filter(x => x.fs && x.dir.toLowerCase() === url.toLowerCase() && this.visible(me, ctx.list, x)).map(x => this.folderJson(ctx.list, x)));
          }
          break;
        }
        case 'files': {
          if (ctx.t !== 'folder') break;
          const url = ctx.root ? ctx.list.root : ctx.item.url;
          if (last) { if (!this.visible(me, ctx.list, ctx.item)) return deny(); return list([...ctx.list.items.values()].filter(x => !x.fs && x.dir.toLowerCase() === url.toLowerCase() && need(ctx.list, x, PK.VIEW_LIST_ITEMS)).map(x => this.fileJson(ctx.list, x))); }
          ctx = Object.assign({}, ctx, { t: 'files' }); break;
        }
        case 'add': {
          if (ctx.t !== 'files') break;
          const url = (ctx.root ? ctx.list.root : ctx.item.url) + '/' + A.url;
          if (!need(ctx.list, ctx.item, PK.ADD_LIST_ITEMS)) return deny();
          const ex = this.find(url);
          if (ex && ex.item) {
            if (A.overwrite !== 'true') return this.err(res, 400, `Un fichier portant le nom « ${url} » existe déjà.`);
            if (ex.item.checkedOut && ex.item.checkedOut !== me.Id) return this.err(res, 423, `Le fichier est extrait par ${this.users.get(ex.item.checkedOut).Title}.`);
            this.newVersion(ex.item, body, me); return ok(this.fileJson(ctx.list, ex.item));
          }
          return ok(this.fileJson(ctx.list, this.addItem(ctx.list, url, { data: body, by: me.Id, text: body.toString('utf8').slice(0, 20000) })));
        }
        case 'getfolderbyserverrelativeurl': case 'getfilebyserverrelativeurl': {
          const f = this.find(A._); const isFolder = s.lname === 'getfolderbyserverrelativeurl';
          if (!f || (f.item && (!!f.item.fs) !== isFolder) || (f.root && !isFolder)) {
            if (last && /Exists/.test(u.searchParams.get('$select') || '')) return ok({ Exists: false });
            return nf(isFolder ? 'Dossier introuvable.' : 'Fichier introuvable.');
          }
          if (f.item && !this.visible(me, f.list, f.item)) return nf();
          ctx = { t: isFolder ? 'folder' : 'file', list: f.list, item: f.item, root: !!f.root };
          if (last) return ok(isFolder ? this.folderJson(f.list, f.item, f.root) : this.fileJson(f.list, f.item));
          break;
        }
        case 'listitemallfields': if (last) return ok(this.fieldsJson(ctx.list, ctx.item)); ctx = { t: 'item', list: ctx.list, item: ctx.item }; break;
        case '$value': { if (!need(ctx.list, ctx.item, PK.OPEN_ITEMS)) return deny(); const d = ctx.item.data; res.writeHead(200, { 'Content-Type': 'application/octet-stream', 'Content-Length': d.length }); return res.end(d); }
        case 'recycle': { if (!need(ctx.list, ctx.item, PK.DELETE_LIST_ITEMS)) return deny(); this.remove(ctx.list, ctx.item); return ok({ Recycle: crypto.randomUUID() }); }
        case 'moveto': case 'copyto': {
          const dest = this.norm(A.newurl || A.strnewurl); const dl = this.listByUrl(dest); if (!dl) return nf('Destination introuvable.');
          const par = this.find(dest.replace(/\/[^/]+$/, '')); if (!par) return nf('Dossier de destination introuvable.');
          if (!need(dl, par.item, PK.ADD_LIST_ITEMS) || (s.lname === 'moveto' && !need(ctx.list, ctx.item, PK.DELETE_LIST_ITEMS))) return deny();
          const ex = this.find(dest); const over = s.lname === 'moveto' ? A.flags === '1' : A.boverwrite === 'true';
          if (ex && ex.item && ex.item !== ctx.item) { if (!over) return this.err(res, 400, `Un fichier portant le nom « ${dest} » existe déjà.`); this.remove(ex.list, ex.item); }
          if (s.lname === 'moveto') this.relocate(ctx.list, ctx.item, dest, me);
          else this.addItem(dl, dest, { data: Buffer.from(ctx.item.data), by: me.Id, fields: JSON.parse(JSON.stringify(ctx.item.fields)), text: ctx.item.text });
          return ok({});
        }
        case 'checkout': { if (!need(ctx.list, ctx.item, PK.EDIT_LIST_ITEMS)) return deny(); if (ctx.item.checkedOut) return this.err(res, 423, `Le fichier est déjà extrait par ${this.users.get(ctx.item.checkedOut).Title}.`); ctx.item.checkedOut = me.Id; return ok({}); }
        case 'undocheckout': { if (ctx.item.checkedOut !== me.Id && !this.admins.has(me.Id)) return deny(); ctx.item.checkedOut = null; return ok({}); }
        case 'checkin': { if (ctx.item.checkedOut !== me.Id) return this.err(res, 400, "Le fichier n'est pas extrait par vous."); ctx.item.checkedOut = null; this.newVersion(ctx.item, null, me, A.comment || ''); return ok({}); }
        case 'publish': return ok({});
        case 'versions':
          if (last) return list(ctx.item.versions.map(v => ({ ID: v.id, VersionLabel: v.label, Created: v.created, CreatedBy: this.who(v.by), CheckInComment: v.comment, Size: v.data.length, Url: `_vti_history/${v.id}${ctx.item.url}` })));
          ctx = Object.assign({}, ctx, { t: 'versions' }); break;
        case 'restorebylabel': { const v = ctx.item.versions.find(x => x.label === A.versionlabel); if (!v) return nf('Version introuvable.'); if (!need(ctx.list, ctx.item, PK.EDIT_LIST_ITEMS)) return deny(); this.newVersion(ctx.item, Buffer.from(v.data), me, `Restauration de la version ${v.label}`); return ok({}); }
        case 'startupload': case 'continueupload': case 'finishupload': case 'cancelupload': {
          const id = A.uploadId; if (!need(ctx.list, ctx.item, PK.EDIT_LIST_ITEMS)) return deny();
          if (s.lname === 'startupload') { this.uploads.set(id, [body]); return ok({ StartUpload: String(body.length) }); }
          const parts = this.uploads.get(id); if (!parts) return this.err(res, 400, 'Session d\'envoi inconnue.');
          if (s.lname === 'cancelupload') { this.uploads.delete(id); return ok({}); }
          const have = parts.reduce((n, b) => n + b.length, 0); if (+A.fileOffset !== have) return this.err(res, 400, `Décalage incorrect (${A.fileOffset} au lieu de ${have}).`);
          parts.push(body);
          if (s.lname === 'continueupload') return ok({ ContinueUpload: String(have + body.length) });
          this.uploads.delete(id); const data = Buffer.concat(parts); ctx.item.data = data; ctx.item.modified = new Date().toISOString(); ctx.item.editorId = me.Id;
          return ok(this.fileJson(ctx.list, ctx.item));
        }
        default: return nf(`Ressource inconnue : ${s.name}`);
      }
      if (last) {
        if (ctx.t === 'user') return ok(this.userJson(ctx.u));
        if (ctx.t === 'group') return ok(this.groupJson(ctx.g));
        if (ctx.t === 'list') {
          if (method === 'MERGE') { if (!need(ctx.list, null, PK.MANAGE_LISTS)) return deny(); const a = J(); if ('Hidden' in a) ctx.list.Hidden = !!a.Hidden; if (a.Title) ctx.list.Title = a.Title; return this.json(res, {}, 204); }
          return ok(this.listJson(ctx.list));
        }
        if (ctx.t === 'field') {
          if (method === 'MERGE') { if (!need(ctx.list, null, PK.MANAGE_LISTS)) return deny(); const a = J(); if (a.Title) ctx.field.Title = a.Title; if (a.Choices) ctx.field.Choices = a.Choices.results.slice(); return this.json(res, {}, 204); }
          const f = ctx.field; return ok({ __metadata: { type: f.TypeAsString === 'MultiChoice' ? 'SP.FieldMultiChoice' : 'SP.FieldChoice' }, Id: f.Id, InternalName: f.InternalName, Title: f.Title, TypeAsString: f.TypeAsString, Choices: { results: f.Choices } });
        }
        if (ctx.t === 'item') {
          if (method === 'MERGE') {
            if (!need(ctx.list, ctx.item, PK.EDIT_LIST_ITEMS)) return deny();
            if (ctx.item.checkedOut && ctx.item.checkedOut !== me.Id) return this.err(res, 423, `Le fichier est extrait par ${this.users.get(ctx.item.checkedOut).Title}.`);
            const a = J(); delete a.__metadata;
            for (const [k, v] of Object.entries(a)) {
              if (k === 'FileLeafRef') { if (v !== ctx.item.name) this.relocate(ctx.list, ctx.item, ctx.item.dir + '/' + v, me); continue; }
              if (k !== 'Title' && !ctx.list.fields.has(k)) return this.err(res, 400, `La propriété « ${k} » n'existe pas sur le type « ${ctx.list.entity} ».`);
              ctx.item.fields[k] = v && typeof v === 'object' && Array.isArray(v.results) ? v.results.slice() : v;
            }
            ctx.item.modified = new Date().toISOString(); ctx.item.editorId = me.Id;
            return this.json(res, {}, 204);
          }
          if (/HasUniqueRoleAssignments/.test(u.searchParams.get('$select') || '')) return ok({ HasUniqueRoleAssignments: ctx.item.sec.unique });
          return ok(this.itemJson(ctx.list, ctx.item));
        }
        if (ctx.t === 'web') return ok({ __metadata: { type: 'SP.Web' }, Title: W.title, Url: this.url + W.prefix, ServerRelativeUrl: W.prefix || '/', HasUniqueRoleAssignments: true });
        return nf();
      }
    }
    if (method === 'GET' && segs.length === 1) return ok({ __metadata: { type: 'SP.Web' }, Title: W.title, Url: this.url + W.prefix, ServerRelativeUrl: W.prefix || '/' });
    return nf();
  }
  newVersion(it, data, me, comment = '') {
    it.versions.push({ id: it.major * 512 + it.minor, label: this.label(it), data: it.data, created: it.modified, by: it.editorId, comment: it.comment });
    if (data) { it.data = data; it.text = data.toString('utf8').slice(0, 20000); }
    it.major++; it.minor = 0; it.comment = comment; it.modified = new Date().toISOString(); it.editorId = me.Id;
  }
  remove(l, it) {
    const p = it.url.toLowerCase() + '/';
    for (const [id, x] of [...l.items]) if (x === it || x.url.toLowerCase().startsWith(p)) l.items.delete(id);
  }
  relocate(l, it, dest, me) {
    const dl = this.listByUrl(dest); const old = it.url, p = old.toLowerCase() + '/';
    const moved = [...l.items.values()].filter(x => x === it || x.url.toLowerCase().startsWith(p));
    for (const x of moved) {
      x.url = dest + x.url.slice(old.length); x.dir = x.url.replace(/\/[^/]+$/, ''); x.name = x.url.split('/').pop();
      if (dl !== l) { l.items.delete(x.Id); x.Id = dl.nextId++; dl.items.set(x.Id, x); }
    }
    it.modified = new Date().toISOString(); it.editorId = me.Id;
  }
  /* accès à au moins un élément du site (autorisations propres) : SharePoint donne alors un « accès limité » au site */
  accesQuelconque(me, W) {
    for (const l of this.lists.values()) { if ((l.web || '') !== W.prefix) continue; if (l.sec.unique && this.permsFor(me, l.sec).has(PK.VIEW_LIST_ITEMS)) return true; for (const it of l.items.values()) if (it.sec.unique && this.permsFor(me, it.sec).has(PK.VIEW_LIST_ITEMS)) return true; }
    return false;
  }
  search(u, me, ok, W) {
    let qt = String(u.searchParams.get('querytext') || '').replace(/^'|'$/g, '').replace(/''/g, "'");
    if (/contentclass:STS_(Site|Web)/i.test(qt)) {
      const cell = o => ({ Cells: { results: Object.entries(o).map(([Key, Value]) => ({ Key, Value, ValueType: 'Edm.String' })) } });
      const rows = [...this.webs.values()].filter(w => this.permsFor(me, w.sec).has(PK.OPEN) || this.accesQuelconque(me, w)).map(w => cell({ Title: w.title, Path: this.url + w.prefix, SPWebUrl: this.url + w.prefix, contentclass: w.prefix ? 'STS_Web' : 'STS_Site' }));
      return ok({ query: { PrimaryQueryResult: { RelevantResults: { RowCount: rows.length, TotalRows: rows.length, Table: { Rows: { results: rows } } } } } });
    }
    let path = null; qt = qt.replace(/path:"([^"]+)"/i, (m, p) => { path = this.norm(p).toLowerCase(); return ''; }).replace(/IsDocument:1/i, '');
    const fold = s => String(s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
    const words = fold(qt).split(/\s+/).filter(Boolean);
    const rows = [];
    for (const l of this.lists.values()) for (const it of l.items.values()) {
      if (it.fs || l.BaseTemplate !== 101 || !this.can(me, l, it, PK.VIEW_LIST_ITEMS)) continue;
      if (path && !(it.url.toLowerCase() + '/').startsWith(path + '/')) continue;
      const txt = fold([it.name, it.text || '', ...Object.values(it.fields).flat()].join(' '));
      if (!words.every(w => txt.includes(w))) continue;
      const i = txt.indexOf(words[0] || ''); const extrait = (it.text || '').replace(/\s+/g, ' ').slice(Math.max(0, i - 30), Math.max(0, i - 30) + 160);
      const cells = { Title: it.name.replace(/\.[^.]+$/, ''), Path: this.url + encodeURI(it.url), FileName: it.name, Size: String(it.data.length), LastModifiedTime: it.modified, Author: this.who(it.authorId).Title, FileExtension: it.name.split('.').pop(), HitHighlightedSummary: extrait, ListItemID: String(it.Id) };
      rows.push({ Cells: { results: Object.entries(cells).map(([Key, Value]) => ({ Key, Value, ValueType: 'Edm.String' })) } });
    }
    return ok({ query: { __metadata: { type: 'Microsoft.Office.Server.Search.REST.SearchResult' }, PrimaryQueryResult: { RelevantResults: { RowCount: rows.length, TotalRows: rows.length, Table: { Rows: { results: rows } } } } } });
  }
}

module.exports = { MockSharePoint, miniPdf, ROLES, FBA };

/* lancement autonome : node src/main/mocksp.js [port] */
if (require.main === module) { const m = new MockSharePoint(); m.start(+process.argv[2] || 8765).then(u => console.log('SharePoint de démonstration : ' + u + '  (jdupont / demo)')); }
