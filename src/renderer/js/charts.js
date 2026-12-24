/* Graphiques SVG (sans bibliothèque) : barres verticales empilées par mois, barres horizontales par section.
   Couleurs : palette catégorielle validée (ordre fixe, jamais recyclé) ; libellés en encre de texte ;
   info-bulle au survol de chaque barre ; un tableau accompagne toujours le graphique. */
'use strict';
const Charts = {
  /* ordre fixe des couleurs de séries (--s1 … --s4 dans app.css) */
  couleur: i => `var(--s${i + 1})`,
  legende(series) {
    return `<div class="ch-leg">${series.map((s, i) => `<span><i style="background:${Charts.couleur(i)}"></i>${esc(s.l)}</span>`).join('')}</div>`;
  },
  echelle(max) {
    if (!(max > 0)) return { max: 1, pas: [0, 1] };
    const p = Math.pow(10, Math.floor(Math.log10(max))), n = max / p;
    const u = (n <= 1.2 ? 0.2 : n <= 2.5 ? 0.5 : n <= 5 ? 1 : 2) * p;
    const m = Math.ceil(max / u) * u, pas = [];
    for (let v = 0; v <= m + 1e-9; v += u) pas.push(Math.round(v * 100) / 100);
    return { max: m, pas };
  },

  /* Barres verticales empilées. lignes : [{ lib, valeurs: {k: n}, tip }], series : [{ k, l }] */
  colonnes(lignes, series, { fmt = x => x, h = 260 } = {}) {
    if (!lignes.length) return '<div class="empty">Aucune donnée sur la période.</div>';
    const W = Math.max(760, lignes.length * 64 + 70), G = 58, B = 34, T = 16, ph = h - B - T;
    const tot = l => series.reduce((t, s) => t + (+l.valeurs[s.k] || 0), 0);
    const e = Charts.echelle(Math.max(...lignes.map(tot)));
    const y = v => T + ph - (v / e.max) * ph;
    const bw = Math.min(42, ((W - G - 10) / lignes.length) * 0.62), pasX = (W - G - 10) / lignes.length;
    let svg = e.pas.map(v => `<line x1="${G}" x2="${W - 6}" y1="${y(v)}" y2="${y(v)}" class="ch-grid"/><text x="${G - 8}" y="${y(v) + 4}" class="ch-ax" text-anchor="end">${esc(fmt(v, true))}</text>`).join('');
    lignes.forEach((l, i) => {
      const x = G + i * pasX + (pasX - bw) / 2;
      // zone de survol plus large que la barre (dessinée dessous : un segment survolé garde sa propre info-bulle)
      svg += `<rect x="${G + i * pasX}" y="${T}" width="${pasX}" height="${ph}" fill="transparent" class="ch-hit" data-tip="${esc(l.tip || l.lib + ' : ' + fmt(tot(l)))}"/>`;
      let cum = 0;
      const segs = series.map((s, j) => ({ s, j, v: +l.valeurs[s.k] || 0 })).filter(z => z.v > 0);
      segs.forEach((z, n) => {
        const y0 = y(cum), y1 = y(cum + z.v); cum += z.v;
        const haut = n === segs.length - 1, hgt = Math.max(0, y0 - y1 - (haut ? 0 : 2));   // 2 px d'écart entre segments
        svg += haut ? `<path d="M${x},${y0}V${y1 + 4}a4,4 0 0 1 4,-4H${x + bw - 4}a4,4 0 0 1 4,4V${y0}Z" fill="${Charts.couleur(z.j)}" data-tip="${esc(l.lib + ' · ' + z.s.l + ' : ' + fmt(z.v))}"/>`
          : `<rect x="${x}" y="${y0 - hgt}" width="${bw}" height="${hgt}" fill="${Charts.couleur(z.j)}" data-tip="${esc(l.lib + ' · ' + z.s.l + ' : ' + fmt(z.v))}"/>`;
      });
      svg += `<text x="${x + bw / 2}" y="${h - 12}" class="ch-ax" text-anchor="middle">${esc(l.lib)}</text>`;
    });
    svg += `<line x1="${G}" x2="${W - 6}" y1="${T + ph}" y2="${T + ph}" class="ch-base"/>`;
    return `${series.length > 1 ? Charts.legende(series) : ''}<div class="ch-scroll"><svg class="chart" viewBox="0 0 ${W} ${h}" ${W > 760 ? `width="${W}" height="${h}"` : 'width="100%" style="max-width:1100px"'} role="img">${svg}</svg></div>`;
  },

  /* Barres horizontales (empilées si plusieurs séries), triées par total décroissant. lignes : [{ lib, valeurs }] */
  barres(lignes, series, { fmt = x => x } = {}) {
    if (!lignes.length) return '<div class="empty">Aucune donnée sur la période.</div>';
    const tot = l => series.reduce((t, s) => t + (+l.valeurs[s.k] || 0), 0);
    const L = lignes.slice().sort((a, b) => tot(b) - tot(a) || a.lib.localeCompare(b.lib, 'fr'));
    const lab = 150, W = 760, hb = 22, gap = 10, T = 6, plot = W - lab - 70;
    const e = Charts.echelle(Math.max(...L.map(tot)));
    const h = T + L.length * (hb + gap) + 4;
    let svg = '';
    L.forEach((l, i) => {
      const yb = T + i * (hb + gap);
      svg += `<text x="${lab - 10}" y="${yb + hb / 2 + 5}" class="ch-lab" text-anchor="end">${esc(l.lib)}</text>`;
      let cum = 0;
      const segs = series.map((s, j) => ({ s, j, v: +l.valeurs[s.k] || 0 })).filter(z => z.v > 0);
      segs.forEach((z, n) => {
        const x0 = lab + (cum / e.max) * plot; cum += z.v;
        const fin = n === segs.length - 1, w = Math.max(1, (z.v / e.max) * plot - (fin ? 0 : 2));
        svg += fin && w > 6 ? `<path d="M${x0},${yb}H${x0 + w - 4}a4,4 0 0 1 4,4V${yb + hb - 4}a4,4 0 0 1 -4,4H${x0}Z" fill="${Charts.couleur(z.j)}" data-tip="${esc(l.lib + (series.length > 1 ? ' · ' + z.s.l : '') + ' : ' + fmt(z.v))}"/>`
          : `<rect x="${x0}" y="${yb}" width="${w}" height="${hb}" fill="${Charts.couleur(z.j)}" data-tip="${esc(l.lib + (series.length > 1 ? ' · ' + z.s.l : '') + ' : ' + fmt(z.v))}"/>`;
      });
      svg += `<text x="${lab + (tot(l) / e.max) * plot + 8}" y="${yb + hb / 2 + 5}" class="ch-val">${esc(fmt(tot(l)))}</text>`;
    });
    svg += `<line x1="${lab}" x2="${lab}" y1="${T - 2}" y2="${h - 4}" class="ch-base"/>`;
    return `${series.length > 1 ? Charts.legende(series) : ''}<svg class="chart" viewBox="0 0 ${W} ${h}" width="100%" style="max-width:${W}px" role="img">${svg}</svg>`;
  },

  masquer() { const t = $('#ch-tip'); if (t) t.style.display = 'none'; },
  /* info-bulle commune : survol des éléments [data-tip] */
  activer(root) {
    let tip = $('#ch-tip');
    if (!tip) { tip = document.createElement('div'); tip.id = 'ch-tip'; tip.className = 'ch-tip'; document.body.appendChild(tip); }
    root.addEventListener('pointermove', e => {
      const t = e.target.closest('[data-tip]');
      if (!t || !root.contains(t)) { tip.style.display = 'none'; return; }
      tip.textContent = t.dataset.tip; tip.style.display = 'block';
      const r = tip.getBoundingClientRect();
      tip.style.left = Math.min(innerWidth - r.width - 8, e.clientX + 14) + 'px';
      tip.style.top = Math.max(8, e.clientY - r.height - 10) + 'px';
    });
    root.addEventListener('pointerleave', () => { tip.style.display = 'none'; });
  }
};
