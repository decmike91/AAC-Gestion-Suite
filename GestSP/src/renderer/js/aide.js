'use strict';
/* GestSP — Aide intégrée (mêmes pages que GestSP.chm) */
const Aide = {
  toc: null,
  async charger() { if (!this.toc) this.toc = await (await fetch('app://aide/toc.json')).json().catch(() => ({ toc: [], vues: {} })); return this.toc; },
  async mount(node, p = {}) {
    this.node = node; const t = await this.charger();
    const nav = el('nav'); this.frame = el('iframe', { title: 'Aide' });
    for (const [chap, files] of t.toc) {
      if (files.length === 1 && files[0][1] === chap) { nav.append(this.lien(files[0][0], chap)); continue; }
      nav.append(this.lien(files[0][0], chap));
      for (const [f, titre] of files) if (f !== files[0][0]) nav.append(this.lien(f, titre, true));
    }
    node.append(el('div.head', el('h1', 'Aide'), el('span.grow'), el('button.btn', { on: { click: async () => { const r = await tryDo(() => api.aideChm()); if (r && !r.ok) toast(r.msg); } } }, '📘 Ouvrir l\'aide Windows (.chm)')),
      el('div.body', { style: { padding: 0 } }, el('div.aide', nav, this.frame)));
    this.page(p.page || 'index.html');
  },
  show(node, p = {}) { if (p.page) this.page(p.page); },
  lien(f, titre, sub = false) { return el('a' + (sub ? '.sub' : ''), { 'data-f': f, on: { click: () => this.page(f) } }, titre); },
  page(f) { if (!this.frame) return; this.frame.src = 'app://aide/' + f; $$('.aide nav a', this.node).forEach(a => a.classList.toggle('on', a.dataset.f === f)); },
  async ouvrir(vue) { const t = await this.charger(); App.go('aide', { page: (t.vues || {})[vue] || 'index.html' }); },
};
App.register('aide', Aide);
