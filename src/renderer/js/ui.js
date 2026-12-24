/* Outils d'interface communs : formatage, fenêtres, formulaires, tableaux (repris de SPRE Terrain) */
'use strict';
const $ = (s, r = document) => r.querySelector(s);
const $$ = (s, r = document) => Array.from(r.querySelectorAll(s));
const esc = s => s === null || s === undefined ? '' : String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

const UI = {
  euro(x) { return x === null || x === undefined || x === '' || !isFinite(x) ? '—' : Number(x).toLocaleString('fr-FR', { style: 'currency', currency: 'EUR' }); },
  date(iso) { return Adh.dateFr(iso); },
  dateTime(iso) { if (!iso) return '—'; const d = new Date(iso); return isNaN(d) ? iso : d.toLocaleString('fr-FR', { dateStyle: 'short', timeStyle: 'short' }); },
  norm(s) { return String(s ?? '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase(); },
  errMsg(e) { return String((e && e.message) || e || '').replace(/^Error invoking remote method '[^']+': (Error: )?/, ''); },

  toast(msg, cls = '', ms = 2800) {
    const t = document.createElement('div'); t.className = 'toast ' + cls; t.textContent = msg;
    const box = $('#toasts'); box.appendChild(t); setTimeout(() => t.remove(), ms);
    while (box.children.length > 3) box.firstChild.remove();
  },

  modal({ title, body = '', wide = false, buttons = [], onClose }) {
    const bg = document.createElement('div'); bg.className = 'modal-bg';
    bg.innerHTML = `<div class="modal ${wide ? 'wide' : ''}"><div class="mh"><b>${esc(title)}</b><button class="btn sm" data-x>Fermer ✕</button></div><div class="mb">${body}</div><div class="mf"></div></div>`;
    const mf = $('.mf', bg);
    const m = { el: bg, body: $('.mb', bg), close() { bg.remove(); App.modalOpen--; if (onClose) onClose(); } };
    buttons.forEach(b => {
      if (b === '|') { const s = document.createElement('span'); s.className = 'sp'; mf.appendChild(s); return; }
      const e = document.createElement('button'); e.className = 'btn ' + (b.cls || ''); e.textContent = b.label;
      e.onclick = async () => {
        if (e.disabled) return;
        if (b.onClick) {
          e.disabled = true; let r;
          try { r = await b.onClick(m); } catch (err) { UI.toast(UI.errMsg(err), 'bad', 6000); r = false; } finally { e.disabled = false; }
          if (r === false) return;
        }
        m.close();
      };
      mf.appendChild(e);
    });
    if (!buttons.length) mf.remove();
    $('[data-x]', bg).onclick = () => m.close();
    document.body.appendChild(bg); App.modalOpen++;
    return m;
  },
  confirm(msg, { ok = 'Confirmer', danger = false, title = 'Confirmation' } = {}) {
    return new Promise(res => {
      let done = false;
      UI.modal({ title, body: `<p style="font-size:17px;margin:4px 0 8px">${msg}</p>`, onClose: () => { if (!done) res(false); },
        buttons: [{ label: 'Annuler', onClick: () => { done = true; res(false); } }, { label: ok, cls: danger ? 'danger' : 'pri', onClick: () => { done = true; res(true); } }] });
    });
  },
  info(title, html) { UI.modal({ title, body: html, buttons: [{ label: 'OK', cls: 'pri' }] }); },

  /* champ : { k, l, t: text|password|date|select|check|seg|dir|ro, opts, wide, hint, ph } */
  opts(o) { return (o || []).map(x => typeof x === 'object' ? x : { v: x, l: x }); },
  field(f, v) {
    const id = 'f_' + f.k;
    const lab = f.l && f.t !== 'check' ? `<label for="${id}">${esc(f.l)}</label>` : '';
    const hint = f.hint ? `<span class="hint">${f.hint}</span>` : '';
    const cls = 'fld' + (f.wide ? ' wide' : '');
    const val = v === null || v === undefined ? '' : v;
    let inp;
    switch (f.t || 'text') {
      case 'date': inp = `<input id="${id}" type="date" data-k="${f.k}" value="${esc(val)}">`; break;
      case 'password': inp = `<input id="${id}" type="password" autocomplete="off" data-k="${f.k}" value="" placeholder="${esc(f.ph || '')}">`; break;
      case 'select': inp = `<select id="${id}" data-k="${f.k}">${f.empty ? '<option value=""></option>' : ''}${UI.opts(f.opts).map(o => `<option value="${esc(o.v)}" ${String(o.v) === String(val) ? 'selected' : ''}>${esc(o.l)}</option>`).join('')}</select>`; break;
      case 'seg': inp = `<div class="seg" data-k="${f.k}" data-t="seg" data-req="1" data-v="${esc(val)}">${UI.opts(f.opts).map(x => `<button type="button" data-v="${esc(x.v)}" class="${String(x.v) === String(val) ? 'on' : ''}">${esc(x.l)}</button>`).join('')}</div>`; break;
      case 'check': return `<div class="${cls}"><span class="lbl">&nbsp;</span><label class="chk"><input id="${id}" type="checkbox" data-k="${f.k}" ${v ? 'checked' : ''}> ${esc(f.l)}</label>${hint}</div>`;
      case 'dir': inp = `<div class="inrow"><input id="${id}" type="text" data-k="${f.k}" value="${esc(val)}" placeholder="${esc(f.ph || '')}"><button type="button" class="btn" data-dir="${f.k}">Parcourir…</button></div>`; break;
      case 'ro': inp = `<input id="${id}" type="text" readonly value="${esc(val)}">`; break;
      default: inp = `<input id="${id}" type="text" data-k="${f.k}" value="${esc(val)}" placeholder="${esc(f.ph || '')}">`;
    }
    return `<div class="${cls}" data-fld="${f.k}">${lab}${inp}${hint}</div>`;
  },
  form(fields, values = {}) { return `<div class="form">${fields.map(f => UI.field(f, values[f.k])).join('')}</div>`; },
  bind(root) {
    root.addEventListener('click', async e => {
      const s = e.target.closest('.seg[data-t=seg] button');
      if (s) { $$('button', s.parentElement).forEach(b => b.classList.remove('on')); s.classList.add('on'); s.parentElement.dataset.v = s.dataset.v; return; }
      const d = e.target.closest('[data-dir]');
      if (d) { const inp = $(`[data-k="${d.dataset.dir}"]`, root); const p = await api.openDir({ defaultPath: inp.value || undefined }); if (p) inp.value = p; }
    });
  },
  read(root, fields) {
    const o = {};
    for (const f of fields) {
      const el = $(`[data-k="${f.k}"]`, root); if (!el) continue;
      const t = f.t || 'text';
      if (t === 'seg') o[f.k] = el.dataset.v || '';
      else if (t === 'check') o[f.k] = el.checked;
      else if (t === 'ro') continue;
      else o[f.k] = el.value.trim();
    }
    return o;
  },

  /* tableau ; cols : { l, k, f(r), n (numérique), tri } */
  table(cols, rows, { click, empty = 'Aucune donnée.', max = 2000 } = {}) {
    if (!rows.length) return `<div class="empty">${empty}</div>`;
    const R = rows.slice(0, max);
    return `<div class="tbl-wrap"><table class="t"><thead><tr>${cols.map(c => `<th class="${c.n ? 'n' : ''}">${c.l}</th>`).join('')}</tr></thead><tbody>${R.map((r, i) =>
      `<tr class="${click ? 'click' : ''}" data-i="${i}">${cols.map(c => `<td class="${c.n ? 'n' : ''}">${c.f ? c.f(r) : esc(r[c.k])}</td>`).join('')}</tr>`).join('')}</tbody></table></div>${rows.length > max ? `<p class="muted small">${rows.length - max} ligne(s) de plus : affiner la recherche.</p>` : ''}`;
  },
  sections(L) { return `<span class="sec-chips">${(L || []).map(s => `<span>${esc(s)}</span>`).join('')}</span>`; },

  /* impression / PDF : contenu placé dans #print-root puis rendu par Electron */
  async pdf(html, name, opts = {}) {
    const pr = $('#print-root'); pr.innerHTML = `<div class="pr">${html}</div>`;
    await new Promise(r => setTimeout(r, 150));
    try { const f = await api.savePdf(name, opts); if (f) UI.toast('PDF enregistré.', 'ok'); }
    catch (e) { UI.toast('PDF impossible : ' + UI.errMsg(e), 'bad'); }
    finally { pr.innerHTML = ''; }
  }
};
