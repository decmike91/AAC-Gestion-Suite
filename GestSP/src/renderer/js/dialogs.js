'use strict';
/* GestSP — fenêtres communes : choix de dossiers SharePoint, indicateurs, dépôt, déplacer/copier, diffusion,
   versions, droits d'un élément, demande de relecture, choix d'une personne */
const Dialogs = {
  /* ---------- arborescence SharePoint (choix d'un ou plusieurs dossiers) ---------- */
  arbre({ multi = false, libs = null, selected = [], onPick = null } = {}) {
    const box = el('div.pick'); const chosen = new Map(selected.map(s => [s.url, s]));
    const libList = (libs || App.state.libs).filter(l => l.rights.read);
    const node = (lib, f, depth) => {
      const wrap = el('div'); let open = false, kids = null;
      const tw = el('span.tw', '▸');
      const cb = multi ? el('input', { type: 'checkbox', checked: chosen.has(f.url), on: { click: e => e.stopPropagation(), change: () => { if (cb.checked) chosen.set(f.url, { lib: lib.id, url: f.url, name: f.name }); else chosen.delete(f.url); onPick && onPick([...chosen.values()]); } } }) : null;
      const row = el('div.tree-node', { style: { paddingLeft: 6 + depth * 16 + 'px' } }, tw, cb, depth ? '📁 ' : '', el('span' + (depth ? '' : '.tree-lib'), f.name));
      row.addEventListener('click', async () => {
        if (!multi) { $$('.tree-node.on', box).forEach(x => x.classList.remove('on')); row.classList.add('on'); chosen.clear(); chosen.set(f.url, { lib: lib.id, url: f.url, name: f.name }); onPick && onPick([...chosen.values()]); }
        open = !open; tw.textContent = open ? '▾' : '▸';
        if (open && !kids) { kids = el('div'); wrap.append(kids); try { const sub = await api.svc('tree', lib.id, f.url); if (!sub.length) tw.textContent = ' '; for (const s of sub) kids.append(node(lib, s, depth + 1)); } catch (e) { kids.append(el('div.hint.err', errMsg(e))); } }
        else if (kids) kids.classList.toggle('hidden', !open);
      });
      wrap.append(row); return wrap;
    };
    for (const l of libList) box.append(node(l, { name: l.title, url: l.rootUrl }, 0));
    box.chosen = () => [...chosen.values()];
    return box;
  },
  async choisirDossier(title, { multi = false, libs = null, info = '' } = {}) {
    const lab = el('div.hint', multi ? 'Cochez un ou plusieurs dossiers.' : 'Cliquez sur le dossier de destination.');
    const tree = this.arbre({ multi, libs, onPick: c => { lab.textContent = c.length ? (multi ? `${c.length} dossier(s) : ` : 'Destination : ') + c.map(x => x.url).join(' · ') : 'Aucun dossier choisi.'; } });
    return modal({ title, wide: true, body: el('div', info ? el('p', info) : '', tree, lab), buttons: [{ label: 'Annuler', value: null }, { label: 'Choisir', kind: 'pri', onClick: () => { const c = tree.chosen(); if (!c.length) { toast('Choisissez un dossier.', 'err'); return false; } return multi ? c : c[0]; } }] });
  },

  /* ---------- formulaire des indicateurs (métadonnées + indicateurs de classement) ---------- */
  champsIndicateurs(columns, current = {}, { multiItems = false } = {}) {
    const s = App.settings; const fields = {}; const box = el('div.form');
    for (const ind of s.indicators) {
      if (!columns.includes(ind.column)) continue;
      const cur = current[ind.column]; let input;
      if (ind.kind === 'Choice') { input = el('select', el('option', { value: '' }, multiItems ? '(ne pas modifier)' : '—'), ind.choices.map(c => el('option', { value: c }, c))); input.value = cur || ''; }
      else if (ind.kind === 'MultiChoice') { input = el('div.chips', ind.choices.map(c => el('label.chk', { style: { marginRight: '8px' } }, el('input', { type: 'checkbox', value: c, checked: fmt.list(cur).includes(c) }), c))); input.multi = true; }
      else if (ind.kind === 'DateTime') input = el('input', { type: 'date', value: cur ? String(cur).slice(0, 10) : '' });
      else if (ind.kind === 'Number') input = el('input', { type: 'number', value: cur ?? '' });
      else if (ind.kind === 'Boolean') { input = el('select', el('option', { value: '' }, '—'), el('option', { value: 'oui' }, 'Oui'), el('option', { value: 'non' }, 'Non')); input.value = cur === true ? 'oui' : cur === false ? 'non' : ''; }
      else input = el('input', { type: 'text', value: cur || '', placeholder: multiItems ? '(ne pas modifier)' : '' });
      fields[ind.column] = { ind, input, touched: false }; input.addEventListener('change', () => { fields[ind.column].touched = true; }); input.addEventListener('input', () => { fields[ind.column].touched = true; });
      box.append(el('label', ind.name), input);
    }
    let tags = null;
    if (columns.includes(s.tags_column)) {
      tags = { on: new Set(fmt.list(current[s.tags_column])), mode: 'replace', touched: false };
      const pick = el('div.chips', { style: { gap: '6px' } });
      const draw = () => { pick.innerHTML = ''; for (const t of s.tags) { const on = tags.on.has(t.name); pick.append(el('button.btn.sm', { style: on ? { background: t.color, color: '#fff', borderColor: t.color } : { borderColor: t.color, color: t.color }, on: { click: () => { tags.touched = true; if (on) tags.on.delete(t.name); else tags.on.add(t.name); draw(); } } }, (on ? '✓ ' : '') + t.name)); } };
      draw(); tags.draw = draw;
      const mode = el('select', el('option', { value: 'replace' }, 'remplacer par la sélection'), el('option', { value: 'add' }, 'ajouter la sélection'), el('option', { value: 'remove' }, 'retirer la sélection'));
      mode.addEventListener('change', () => { tags.mode = mode.value; tags.touched = true; });
      box.append(el('label', s.tags_label), el('div', pick, multiItems ? el('div', { style: { marginTop: '6px' } }, 'Mode : ', mode) : ''));
    }
    return { el: box, tags, values() {
      const v = {};
      for (const [col, f] of Object.entries(fields)) {
        if (multiItems && !f.touched) continue;
        if (f.input.multi) v[col] = $$('input:checked', f.input).map(x => x.value);
        else if (f.ind.kind === 'Boolean') v[col] = f.input.value === '' ? null : f.input.value === 'oui';
        else v[col] = f.input.value === '' ? null : f.input.value;
      }
      if (tags && (!multiItems || tags.touched)) v[s.tags_column] = [...tags.on];
      return v;
    } };
  },
  async indicateurs(libId, items, onDone) {
    const ls = await call('list', libId, App.folder).catch(() => null); const cols = ls ? ls.columns : [];
    const lib = App.libInfo(libId);
    if (!cols.length) {
      const can = lib.rights.manage_lists;
      const r = await modal({ title: 'Indicateurs', body: el('p', `La bibliothèque « ${lib.title} » n'a pas encore les colonnes d'indicateurs GestSP.` + (can ? ' Les créer maintenant ?' : " Demandez à une personne ayant le droit « Modification » ou « Contrôle total » de les créer.")), buttons: can ? [{ label: 'Annuler', value: false }, { label: 'Créer les colonnes', kind: 'pri', value: true }] : [{ label: 'Fermer' }] });
      if (r === true) { const c = await call('ensureColumns', libId); toast(`Colonnes créées : ${c.join(', ') || 'aucune'}`, 'ok'); return this.indicateurs(libId, items, onDone); }
      return;
    }
    const files = items.filter(i => !i.isFolder || i.id != null);
    const multi = files.length > 1;
    const form = this.champsIndicateurs(cols, multi ? {} : (files[0].meta || {}), { multiItems: multi });
    const sug = await api.svc('suggest', files.map(f => ({ name: f.name, url: f.url }))).catch(() => []);
    const all = [...new Set(sug.flatMap(x => x.tags))];
    const sugBox = all.length && form.tags ? el('div.warn', { style: { marginBottom: '10px' } }, '💡 Suggestions : ', tagChips(all), ' ', el('button.btn.sm', { on: { click: () => { all.forEach(t => form.tags.on.add(t)); form.tags.touched = true; form.tags.draw(); } } }, 'Appliquer')) : '';
    const r = await modal({ title: `Indicateurs — ${multi ? files.length + ' documents' : files[0].name}`, wide: true, body: el('div', sugBox, form.el, multi ? el('p.hint', 'Seuls les champs modifiés sont appliqués à tous les documents sélectionnés.') : ''),
      buttons: [{ label: 'Annuler', value: null }, { label: 'Enregistrer', kind: 'pri', onClick: () => form.values() }] });
    if (!r) return;
    if (!Object.keys(r).length) { toast('Aucune modification.'); return; }
    const res = await call('setIndicators', libId, files, r, { tagsMode: form.tags ? form.tags.mode : 'replace' });
    resultats('Indicateurs', res); onDone && onDone();
  },

  /* ---------- dépôt de fichiers (un ou plusieurs dossiers) ---------- */
  async depot(libId, folder, paths = null, onDone) {
    const lib = App.libInfo(libId);
    if (!lib.rights.add) { toast("Vous n'avez pas le droit d'ajouter des documents dans cette bibliothèque.", 'err'); return; }
    paths = paths && paths.length ? paths : await api.pickFiles('Fichiers à déposer dans SharePoint');
    if (!paths.length) return;
    const multiOk = lib.caps.multi_deposit;
    let dests = [{ lib: libId, url: folder, name: folder.split('/').pop() }];
    const destLab = el('div', folder);
    const over = el('input', { type: 'checkbox' });
    const ls = await call('list', libId, folder).catch(() => ({ columns: [] }));
    const form = ls.columns.length && lib.caps.indicators ? this.champsIndicateurs(ls.columns, {}, { multiItems: true }) : null;
    const r = await modal({ title: `Déposer ${paths.length} élément(s)`, wide: true, body: el('div',
      el('ul', { style: { maxHeight: '120px', overflow: 'auto' } }, paths.map(p => el('li', p))),
      el('p.hint', 'Les dossiers sont déposés avec tout leur contenu (sous-dossiers recréés, fichiers temporaires exclus).'),
      el('div.form', el('label', 'Dossier(s) de destination'), el('div', destLab, multiOk ? el('button.btn.sm', { style: { marginTop: '4px' }, on: { click: async () => {
        const c = await this.choisirDossier('Dossiers de destination', { multi: true, libs: [lib] }); if (c && c.length) { dests = c; destLab.textContent = c.map(x => x.url).join('\n'); destLab.style.whiteSpace = 'pre-wrap'; }
      } } }, 'Choisir plusieurs dossiers…') : el('div.hint', 'Dépôt dans plusieurs dossiers : profil Utilisateur ou Contrôle total.')),
      el('label', 'Fichier existant'), el('label.chk', over, 'remplacer (nouvelle version)')),
      form ? el('div', el('h3', { style: { fontSize: '14px', color: '#1f4e79' } }, 'Indicateurs à poser (facultatif)'), form.el) : ''),
      buttons: [{ label: 'Annuler', value: null }, { label: 'Déposer', kind: 'pri', value: true }] });
    if (!r) return;
    const res = await call('upload', libId, dests.map(d => d.url), paths, { overwrite: over.checked, metadata: form ? form.values() : null });
    resultats('Dépôt', res); onDone && onDone();
  },

  /* ---------- déplacer / copier ---------- */
  async deplacer(libId, items, copy, onDone) {
    const d = await this.choisirDossier(`${copy ? 'Copier' : 'Déplacer'} ${items.length} élément(s) vers…`);
    if (!d) return;
    const res = await call('moveCopy', libId, items, d.lib, d.url, copy).catch(() => null); if (!res) return;
    if (onDone && onDone.length) onDone(res, d); else { resultats(copy ? 'Copie' : 'Déplacement', res); onDone && onDone(); }
  },

  /* ---------- diffusion ---------- */
  async diffuser(libId, items) {
    const s = App.settings; const lib = App.libInfo(libId);
    const to = el('input', { type: 'text', style: { width: '100%' }, placeholder: 'adresses séparées par ; ou ,' });
    const cc = el('input', { type: 'text', style: { width: '100%' } });
    const subject = el('input', { type: 'text', style: { width: '100%' }, value: s.diffusion_subject });
    const body = el('textarea', { rows: 8 }); body.value = s.diffusion_body;
    const mode = el('select', el('option', { value: 'liens' }, 'liens vers SharePoint'), el('option', { value: 'pieces_jointes' }, 'pièces jointes'));
    const grant = el('input', { type: 'checkbox', disabled: !lib.caps.rights_manage });
    const statut = el('input', { type: 'checkbox', checked: !!s.diffusion_set_status && lib.caps.indicators, disabled: !lib.caps.indicators });
    const annu = el('button.btn.sm', { on: { click: async () => { const p = await this.personne('Choisir un destinataire'); if (p && p.email) to.value = (to.value ? to.value.replace(/[;, ]+$/, '') + '; ' : '') + p.email; } } }, 'Annuaire du site…');
    const r = await modal({ title: `Diffuser ${items.length} document(s)`, wide: true, body: el('div.form',
      el('label', 'À'), el('div', to, annu), el('label', 'Cc'), cc, el('label', 'Objet'), subject, el('label', 'Message'), body,
      el('div.hint.full', 'Variables : {liens} (liens vers les documents), {documents} (noms), {nb} (nombre).'),
      el('label', 'Envoyer'), mode,
      el('label', ''), el('label.chk', grant, 'Donner le droit de lecture aux destinataires inscrits sur le site' + (lib.caps.rights_manage ? '' : ' (profil Contrôle total)')),
      el('label', ''), el('label.chk', statut, `Passer le statut à « ${s.diffusion_set_status} »`)),
      buttons: [{ label: 'Annuler', value: null }, { label: 'Préparer le courriel', kind: 'pri', onClick: () => { const t = to.value.split(/[;,\s]+/).filter(Boolean); if (!t.length) { toast('Indiquez au moins un destinataire.', 'err'); return false; } return true; } }] });
    if (!r) return;
    const split = v => v.split(/[;,\s]+/).filter(Boolean);
    const res = await tryDo(() => api.diffuse({ libId, items, to: split(to.value), cc: split(cc.value), subject: subject.value, body: body.value, mode: mode.value, grantRead: grant.checked, setStatus: statut.checked ? s.diffusion_set_status : '' }));
    if (!res) return;
    toast('Brouillon de courriel ouvert dans votre messagerie.', 'ok');
    if (res.notes.length) modal({ title: 'Diffusion — remarques', body: el('ul', res.notes.map(n => el('li', n))) });
  },

  /* ---------- versions ---------- */
  async versions(libId, item, onDone) {
    const lib = App.libInfo(libId);
    const vs = await call('versions', libId, item.url);
    const g = grid({ cols: [
      { key: 'label', label: 'Version', render: v => el('b', v.label + (v.current ? ' (actuelle)' : '')) }, { key: 'created', label: 'Date', render: v => fmt.date(v.created) },
      { key: 'by', label: 'Par' }, { key: 'size', label: 'Taille', cls: 'num', render: v => fmt.size(v.size) }, { key: 'comment', label: 'Commentaire' },
      { key: 'x', label: '', nosort: true, render: v => el('span.toolbar',
        el('button.btn.sm', { on: { click: async () => { const d = await api.pickFolder('Enregistrer la version dans…'); if (!d) return; const f = await call('versionDownload', libId, v, d + '/' + item.name.replace(/(\.[^.]+)?$/, ` (v${v.label})$1`)).catch(() => null); if (f) { toast('Version enregistrée.', 'ok'); api.showItem(f); } } } }, 'Télécharger'),
        !v.current && lib.caps.versions ? el('button.btn.sm', { on: { click: async () => { if (!(await confirmer(`Restaurer la version ${v.label} ? Elle devient la version actuelle (l'historique est conservé).`))) return; await call('versionRestore', libId, item.url, v.label); toast('Version restaurée.', 'ok'); m.close(); onDone && onDone(); } } }, 'Restaurer') : '') },
    ], rows: vs, key: v => v.label, sortKey: 'created' });
    g.state.dir = -1; g.redraw();
    let m;
    const co = item.checkedOutBy, me = App.state.user.title;
    const acts = el('div.toolbar', { style: { marginTop: '10px' } },
      !co && lib.caps.versions ? el('button.btn', { on: { click: async () => { await call('checkout', libId, item.url); toast('Document extrait : vous seul pouvez le modifier.', 'ok'); m.close(); onDone && onDone(); } } }, '🔒 Extraire') : '',
      co === me ? el('button.btn', { on: { click: async () => { const c = await demander('Archiver (nouvelle version)', 'Commentaire de version', ''); if (c === null) return; await call('checkin', libId, item.url, c, true); toast('Version archivée.', 'ok'); m.close(); onDone && onDone(); } } }, '🔓 Archiver la version') : '',
      co === me ? el('button.btn.ko', { on: { click: async () => { if (!(await confirmer("Abandonner l'extraction ? Les modifications non archivées seront perdues."))) return; await call('undoCheckout', libId, item.url); m.close(); onDone && onDone(); } } }, "Abandonner l'extraction") : '',
      co && co !== me ? el('span.lock', `Extrait par ${co}`) : '');
    await modal({ title: `Versions — ${item.name}`, wide: true, body: el('div', g.el, acts), onOpen: x => { m = x; } });
  },

  /* ---------- droits d'un élément ou d'une bibliothèque ---------- */
  async droits(libId, item) {
    const lib = App.libInfo(libId); const itemId = item ? item.id : null;
    let a = await call('access', libId, itemId);
    const body = el('div');
    const draw = () => {
      body.innerHTML = '';
      body.append(el('p', a.unique ? el('b', '🔒 Autorisations propres') : '↳ Autorisations héritées du parent', a.canManage ? el('span', ' — ',
        a.unique ? el('button.btn.sm', { on: { click: async () => { if (!(await confirmer("Rétablir l'héritage ? Les autorisations propres seront supprimées."))) return; a = await call('rightsChange', libId, itemId, 'reset'); draw(); } } }, "Rétablir l'héritage")
          : el('button.btn.sm', { on: { click: async () => { a = await call('rightsChange', libId, itemId, 'break', { copy: true }); draw(); } } }, "Arrêter l'héritage (copier les droits)")) : ''));
      body.append(grid({ cols: [
        { key: 'p', label: 'Personne / groupe', get: x => x.principal.title, render: x => el('span', x.principal.kind === 'Utilisateur' ? '👤 ' : '👥 ', x.principal.title) },
        { key: 'k', label: 'Type', get: x => x.principal.kind, render: x => el('span.q', x.principal.kind) },
        { key: 'r', label: 'Niveaux', get: x => x.roles.map(r => r.name).join(), render: x => x.roles.map(r => el('span.chip', { style: { marginRight: '4px' } }, r.name, a.canManage && a.unique ? el('a', { title: 'Retirer', style: { marginLeft: '4px', cursor: 'pointer' }, on: { click: async () => { if (!(await confirmer(`Retirer « ${r.name} » à ${x.principal.title} ?`))) return; a = await call('rightsChange', libId, itemId, 'revoke', { principalId: x.principal.id, roleId: r.id }); draw(); } } }, '✕') : '')) },
      ], rows: a.assignments, key: x => String(x.principal.id) }).el);
      if (a.canManage) {
        const role = el('select', a.roles.filter(r => r.name !== 'Accès limité').map(r => el('option', { value: r.id }, r.name)));
        role.value = String((a.roles.find(r => r.name === 'Lecture') || a.roles[0]).id);
        body.append(el('div.toolbar', { style: { marginTop: '10px' } }, el('button.btn.pri', { on: { click: async () => {
          const p = await this.personne('Accorder un accès à…', true); if (!p) return;
          a = await call('rightsChange', libId, itemId, 'grant', { principalId: p.id, roleId: +role.value }); draw(); toast(`Accès « ${role.selectedOptions[0].textContent} » accordé à ${p.title}.`, 'ok');
        } } }, '＋ Accorder un accès'), 'niveau :', role));
      } else body.append(el('p.hint', 'Modification des droits : profil Contrôle total.'));
    };
    draw();
    await modal({ title: `Droits — ${item ? item.name : lib.title}`, wide: true, body });
  },

  /* ---------- choix d'une personne ou d'un groupe du site ---------- */
  async personne(title, groupes = false) {
    const q = el('input', { type: 'search', placeholder: 'nom, identifiant ou e-mail', style: { width: '100%' } });
    const list = el('div.pick', { style: { marginTop: '8px', minHeight: '200px' } }); let choix = null;
    const load = async () => {
      const r = await api.svc('findPrincipals', q.value).catch(e => { list.textContent = errMsg(e); return []; });
      list.innerHTML = '';
      for (const p of r.filter(p => groupes || p.kind !== 'Groupe SharePoint').slice(0, 200)) {
        const row = el('div.tree-node', { style: { paddingLeft: '8px' } }, p.kind === 'Utilisateur' ? '👤 ' : '👥 ', el('b', p.title), el('span.hint', { style: { marginLeft: '8px' } }, p.email || p.login));
        row.addEventListener('click', () => { $$('.tree-node.on', list).forEach(x => x.classList.remove('on')); row.classList.add('on'); choix = p; });
        row.addEventListener('dblclick', () => { choix = p; list.closest('.modal').querySelector('.btn.pri').click(); });
        list.append(row);
      }
      if (!list.children.length) list.append(el('div.empty', 'Aucun résultat.'));
    };
    let t; q.addEventListener('input', () => { clearTimeout(t); t = setTimeout(load, 250); });
    load();
    return modal({ title, body: el('div', q, list), buttons: [{ label: 'Annuler', value: null }, { label: 'Choisir', kind: 'pri', onClick: () => choix || false }] });
  },

  /* ---------- demande de relecture ---------- */
  async relecture(libId, items, onDone) {
    const lab = el('b', '(personne)'); let who = null;
    const due = el('input', { type: 'date', value: new Date(Date.now() + 7 * 864e5).toISOString().slice(0, 10) });
    const r = await modal({ title: `Demander une relecture — ${items.length} document(s)`, body: el('div.form',
      el('label', 'Relecteur'), el('div', lab, ' ', el('button.btn.sm', { on: { click: async () => { const p = await this.personne('Relecteur'); if (p) { who = p; lab.textContent = p.title + (p.email ? ` <${p.email}>` : ''); } } } }, 'Choisir…')),
      el('label', 'Échéance'), due,
      el('div.hint.full', `Le statut passe à « ${App.settings.workflow_status_review} » ; le relecteur voit le document dans « Validation ».`)),
      buttons: [{ label: 'Annuler', value: null }, { label: 'Demander', kind: 'pri', onClick: () => who || (toast('Choisissez le relecteur.', 'err'), false) }] });
    if (!r) return;
    await call('requestReview', libId, items, who, due.value || null);
    toast('Relecture demandée.', 'ok'); onDone && onDone();
  },
};
