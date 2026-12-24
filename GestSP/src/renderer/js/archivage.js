'use strict';
/* GestSP — Archivage : PC → SharePoint (analyse, simulation, envoi, rapport), structure de dossiers, effacer et réarchiver */
const Archivage = {
  mount(node) {
    this.node = node; this.tab = 'pc';
    node.append(el('div.head', el('h1', 'Archivage')));
    const tabs = el('div.tabs', [['pc', 'Archiver un dossier du PC'], ['structure', "Structure d'archivage"], ['re', 'Effacer et réarchiver']].map(([k, t]) => el('button', { 'data-t': k, on: { click: () => this.show(node, { tab: k }) } }, t)));
    node.append(tabs, el('div.body#ar-body', { style: { paddingTop: '12px' } }));
    this.show(node, {});
  },
  show(node, p = {}) { if (p.tab) this.tab = p.tab; $$('.tabs button', this.node).forEach(b => b.classList.toggle('on', b.dataset.t === this.tab)); const b = $('#ar-body', this.node); b.innerHTML = ''; this[this.tab](b, p); },
  libsArchivables() { return App.state.libs.filter(l => l.caps.archive); },
  destChooser(onChange, init) {
    let dest = init || null; const lab = el('b', dest ? dest.url : '(choisir)');
    const btn = el('button.btn.sm', { on: { click: async () => { const d = await Dialogs.choisirDossier('Dossier SharePoint de destination', { libs: this.libsArchivables() }); if (d) { dest = d; lab.textContent = d.url; onChange(d); } } } }, 'Choisir…');
    return el('div', lab, ' ', btn);
  },

  /* ---------- PC -> SharePoint ---------- */
  pc(b) {
    const s = App.settings;
    if (!this.libsArchivables().length) { b.append(el('div.warn', 'L\'archivage PC → SharePoint demande le profil Utilisateur ou Contrôle total et le droit d\'ajouter des documents.')); return; }
    const st = this.st = this.st || { src: '', dest: null, ops: null };
    const src = el('input', { type: 'text', value: st.src, style: { width: '100%' }, readOnly: true, placeholder: 'dossier du PC à archiver' });
    const pattern = el('input', { type: 'text', value: s.archive_pattern, style: { width: '100%' } });
    const conflict = el('select', [['skip_identical', 'ignorer les fichiers identiques, renommer les autres'], ['rename', 'toujours renommer (« nom (2) »)'], ['overwrite', 'remplacer (nouvelle version)'], ['skip', 'ignorer si le nom existe']].map(([v, t]) => el('option', { value: v }, t)));
    conflict.value = s.archive_conflict;
    const after = el('select', [['nothing', 'ne rien faire'], ['move_local', `déplacer dans « ${s.archive_local_done_folder} »`], ['recycle_local', 'mettre à la corbeille Windows']].map(([v, t]) => el('option', { value: v }, t)));
    after.value = s.archive_after;
    const projet = el('input', { type: 'text', placeholder: 'valeur de {projet}' });
    let metaForm = null; const metaBox = el('div');
    const loadMeta = async () => {
      metaBox.innerHTML = ''; metaForm = null; if (!st.dest) return;
      const ls = await api.svc('list', st.dest.lib, st.dest.url).catch(() => null);
      if (ls && ls.columns.length && App.can('indicators', st.dest.lib)) { metaForm = Dialogs.champsIndicateurs(ls.columns, {}, { multiItems: true }); metaBox.append(el('h3', { style: { fontSize: '14px', color: '#1f4e79', margin: '12px 0 6px' } }, 'Indicateurs à poser sur les fichiers envoyés (facultatif)'), metaForm.el); }
      else if (ls) metaBox.append(el('p.hint', 'Pas de colonnes d\'indicateurs dans cette bibliothèque (Explorateur › Indicateurs pour les créer).'));
    };
    const res = el('div#ar-res');
    b.append(el('div.card', el('div.form',
      el('label', 'Dossier du PC'), el('div.toolbar', src, el('button.btn.sm', { on: { click: async () => { const d = await api.pickFolder('Dossier à archiver', st.src || undefined); if (d) { st.src = src.value = d; st.ops = null; res.innerHTML = ''; } } } }, 'Parcourir…')),
      el('label', 'Destination SharePoint'), this.destChooser(d => { st.dest = d; st.ops = null; res.innerHTML = ''; loadMeta(); }, st.dest),
      el('label', 'Classement'), el('div', pattern, el('div.hint', App.meta.patternHelp)),
      el('label', 'Projet'), projet,
      el('label', 'Si le fichier existe'), conflict,
      el('label', 'Après envoi'), after), metaBox,
      el('div.toolbar', { style: { marginTop: '12px' } },
        el('button.btn', { on: { click: () => this.analyser(pattern.value, conflict.value, projet.value, res) } }, '🔎 Analyser (simulation)'),
        el('button.btn.pri', { on: { click: () => this.envoyer(after.value, metaForm, res) } }, '⤒ Archiver'),
        el('span.hint', 'L\'analyse ne modifie rien : elle montre ce qui sera envoyé, ignoré ou renommé.'))), res);
    if (st.dest) loadMeta();
    if (st.ops) this.drawPlan(res);
  },
  async analyser(pattern, mode, projet, res) {
    const st = this.st;
    if (!st.src || !st.dest) { toast('Choisissez le dossier du PC et la destination SharePoint.', 'err'); return; }
    res.innerHTML = ''; res.append(el('div.spin'));
    st.ops = await call('archiveScan', st.src, { pattern, extra: { projet } }).catch(() => null);
    if (!st.ops) { res.innerHTML = ''; return; }
    if (!st.ops.length) { res.innerHTML = ''; res.append(el('div.empty', 'Aucun fichier à archiver dans ce dossier.')); return; }
    st.ops = await call('archivePlan', st.dest.lib, st.dest.url, st.ops, mode).catch(() => null);
    this.drawPlan(res);
  },
  drawPlan(res) {
    const ops = this.st.ops; res.innerHTML = ''; if (!ops) return;
    const n = k => ops.filter(o => o.action.startsWith(k)).length;
    const bytes = ops.filter(o => ['envoyer', 'remplacer', 'renommer'].includes(o.action)).reduce((a, o) => a + o.size, 0);
    res.append(el('div.toolbar', { style: { margin: '8px 0' } }, el('b', `${ops.length} fichier(s)`), ` · à envoyer : ${n('envoyer') + n('renommer')} (${fmt.size(bytes)}) · à remplacer : ${n('remplacer')} · ignorés : ${n('ignorer')} · erreurs : ${n('erreur')}`));
    const color = a => (a === 'erreur' ? 'err' : a.startsWith('ignorer') ? 'q' : a === 'envoyer' ? 'okc' : '');
    res.append(grid({ cols: [
      { key: 'action', label: 'Action', render: o => el('span.' + (color(o.action) || 'x'), o.done ? '✓ ' + o.action : o.action) },
      { key: 'relSrc', label: 'Fichier local' }, { key: 'size', label: 'Taille', cls: 'num', render: o => fmt.size(o.size) },
      { key: 'dest', label: 'Destination SharePoint', render: o => el('span.q', o.dest) }, { key: 'detail', label: 'Détail', render: o => el('span.q', o.detail) },
    ], rows: ops, key: o => o.src }).el);
  },
  async envoyer(after, metaForm, res) {
    const st = this.st;
    if (!st.ops) { toast("Lancez d'abord l'analyse.", 'err'); return; }
    const todo = st.ops.filter(o => ['envoyer', 'remplacer', 'renommer'].includes(o.action));
    if (!todo.length) { toast('Rien à envoyer.'); return; }
    if (!(await confirmer(`Envoyer ${todo.length} fichier(s) vers ${st.dest.url} ?` + (after !== 'nothing' ? `\nAprès envoi, les fichiers locaux seront ${after === 'move_local' ? 'déplacés' : 'mis à la corbeille'}.` : ''), 'Archiver'))) return;
    const rep = await call('archiveRun', st.dest.lib, st.dest.url, st.src, st.ops, { metadata: metaForm ? metaForm.values() : null, after }).catch(() => null);
    if (!rep) return;
    st.ops = rep.ops; this.drawPlan(res);
    res.prepend(el('div.card', el('b', rep.cancelled ? 'Archivage interrompu' : 'Archivage terminé'), ` : ${rep.sent} envoyé(s) (${fmt.size(rep.bytes)}), ${rep.skipped} ignoré(s), ${rep.errors} erreur(s). `,
      el('button.btn.sm', { on: { click: () => api.openPath(rep.report) } }, 'Ouvrir le rapport'), ' ', el('button.btn.sm', { on: { click: () => { App.lib = st.dest.lib; App.folder = st.dest.url; App.go('explorateur'); } } }, 'Voir dans l\'explorateur')));
    toast(`Archivage : ${rep.sent} fichier(s) envoyé(s).`, rep.errors ? 'err' : 'ok');
  },

  /* ---------- structure d'archivage ---------- */
  structure(b) {
    const s = App.settings; let dest = null;
    const lines = el('textarea', { rows: 9 }); lines.value = (s.archive_structure || []).join('\n');
    const annee = el('input', { type: 'number', value: new Date().getFullYear(), style: { width: '90px' } });
    const prev = el('div.pick', { style: { padding: '8px', minHeight: '120px' } });
    const apercu = async () => { const p = await api.svc('structurePreview', lines.value.split('\n'), { annee: +annee.value }); prev.innerHTML = ''; prev.append(...p.map(x => el('div', '📁 ' + x))); return p; };
    lines.addEventListener('input', apercu); annee.addEventListener('input', apercu);
    b.append(el('div.card', el('p.hint', 'Une ligne par dossier ; variables {annee}, {annee+1}, {mois}, {mois_nom}… Les dossiers existants sont conservés.'),
      el('div.form', el('label', 'Dossiers'), lines, el('label', 'Année'), annee, el('label', 'Créer dans'), this.destChooser(d => { dest = d; }), el('label', 'Aperçu'), prev),
      el('div.toolbar', { style: { marginTop: '10px' } },
        el('button.btn', { on: { click: async () => { App.settings = await api.saveSettings({ archive_structure: lines.value.split('\n').filter(x => x.trim()) }); toast('Modèle enregistré.', 'ok'); } } }, 'Enregistrer comme modèle'),
        el('button.btn.pri', { on: { click: async () => {
          if (!dest) { toast('Choisissez le dossier SharePoint où créer la structure.', 'err'); return; }
          const p = await apercu(); if (!(await confirmer(`Créer ${p.length} dossier(s) dans ${dest.url} ?`))) return;
          const c = await call('structureCreate', dest.lib, dest.url, p).catch(() => null); if (c) toast(`${c.length} dossier(s) créé(s).`, 'ok');
        } } }, 'Créer la structure'))));
    apercu();
  },

  /* ---------- effacer et réarchiver ---------- */
  re(b, p = {}) {
    let dest = p.dest || null; let source = null;
    const srcLab = el('span.hint', 'la sauvegarde faite juste avant (par défaut)');
    b.append(el('div.card', el('h2', 'Effacer un dossier et recommencer l\'archivage'),
      el('ol', el('li', 'GestSP télécharge tout le dossier (avec les indicateurs) dans un dossier de sauvegarde sur le PC ;'), el('li', 'il vérifie que la sauvegarde est complète, puis met le dossier SharePoint à la corbeille du site ;'), el('li', 'il recrée le dossier et réarchive les fichiers en réappliquant les indicateurs.')),
      el('div.form', el('label', 'Dossier SharePoint'), this.destChooser(d => { dest = d; }, dest),
        el('label', 'Fichiers à réarchiver'), el('div', srcLab, ' ', el('button.btn.sm', { on: { click: async () => { const d = await api.pickFolder('Dossier du PC à réarchiver à la place'); if (d) { source = d; srcLab.textContent = d; } } } }, 'Autre dossier du PC…')),
        el('label', 'Sauvegarde'), el('span.hint', App.settings.backup_root || 'Documents\\GestSP - Sauvegardes (Paramètres › Archivage)')),
      el('div.toolbar', { style: { marginTop: '10px' } }, el('button.btn.ko', { on: { click: () => this.reArchiver(dest && dest.lib, dest && dest.url, source) } }, '♻ Effacer et réarchiver…'))));
  },
  async reArchiver(libId, url, source = null) {
    if (!libId || !url) { toast('Choisissez le dossier SharePoint.', 'err'); return; }
    const lib = App.libInfo(libId);
    if (url === lib.rootUrl) { toast('Impossible sur la racine d\'une bibliothèque : choisissez un dossier.', 'err'); return; }
    if (!lib.caps.rearchive) { toast('Fonction réservée aux profils Utilisateur et Contrôle total (avec droit de suppression).', 'err'); return; }
    if (!(await confirmer(`Effacer « ${url} » puis le réarchiver ?\n\nUne sauvegarde complète est faite d'abord ; le dossier n'est effacé que si elle est complète. Il reste récupérable dans la corbeille du site.`, 'Effacer et réarchiver', 'ko'))) return;
    const rep = await call('rearchive', libId, url, { source }).catch(() => null);
    if (!rep) return;
    await modal({ title: 'Réarchivage terminé', body: el('div', el('p', `${rep.sent} fichier(s) réarchivé(s), ${rep.errors} erreur(s).`), el('p', 'Sauvegarde : ', el('a', { href: '#', on: { click: e => { e.preventDefault(); api.openPath(rep.backup); } } }, rep.backup)), el('p', el('a', { href: '#', on: { click: e => { e.preventDefault(); api.openPath(rep.report); } } }, 'Rapport détaillé'))) });
    if (App.view === 'explorateur') Explorateur.refresh();
  },
};
App.register('archivage', Archivage);
