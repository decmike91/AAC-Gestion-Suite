'use strict';
/* Construit l'aide de GestSP :
   - src/aide/html : pages UTF-8 de l'aide intégrée (vue Aide), avec sommaire (toc.json) et captures ;
   - src/aide/GestSP.chm : aide Windows (touche F1 › « Aide Windows »), compilée avec chmcmd (Free Pascal,
     Linux : sudo apt-get install fp-utils) ou hhc.exe (Microsoft HTML Help Workshop).
   Usage : node tools/build_aide.js [--html]   (--html : sans compiler le .chm)
   Les captures (src/aide/images) sont produites par le test d'interface : AIDE_IMAGES=1 npm run test:ui */
const fs = require('fs'), path = require('path'), os = require('os');
const { spawnSync } = require('child_process');
const { VERSION, PAGES, TOC, VUES } = require('../src/aide/contenu');
const AIDE = path.join(__dirname, '..', 'src', 'aide');
const IMAGES = path.join(AIDE, 'images'), HTML = path.join(AIDE, 'html'), CHM = path.join(AIDE, 'GestSP.chm');
const TITRE = 'Aide de GestSP';
const CSS = `body { font-family: "Segoe UI", Tahoma, Arial, sans-serif; font-size: 10pt; color: #1d2733; margin: 0; }
.top { background: #1f4e79; margin: 0; border: none; }
.page { padding: 6px 22px 22px 22px; max-width: 980px; }
h1 { color: #1f4e79; font-size: 17pt; margin: 14px 0 8px 0; }
h2 { color: #1f4e79; font-size: 12.5pt; margin: 20px 0 6px 0; border-bottom: 1px solid #d5dbe5; padding-bottom: 3px; }
p.lead { font-size: 11pt; }
table { border-collapse: collapse; margin: 8px 0 12px 0; }
th { background: #eef2f7; text-align: left; }
th, td { border: 1px solid #d5dbe5; padding: 4px 8px; vertical-align: top; }
code, kbd { font-family: Consolas, "Courier New", monospace; background: #f1f4f8; padding: 0 3px; }
kbd { border: 1px solid #b8c4d6; border-radius: 3px; }
img { border: 1px solid #d5dbe5; margin: 8px 0; max-width: 100%; }
.note { background: #fff8e6; border-left: 4px solid #f0b429; padding: 6px 10px; }
dt { font-weight: bold; margin-top: 10px; color: #1f4e79; }
dd { margin: 3px 0 0 18px; }
.nav { margin-top: 26px; padding-top: 8px; border-top: 1px solid #d5dbe5; font-size: 9pt; color: #5b6778; }
a { color: #1f6fb5; }
`;
const esc = s => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
const escA = s => esc(s).replace(/"/g, '&quot;');
function ordre() {
  const vu = new Set(), out = [];
  for (const [, fs_] of TOC) for (const f of fs_) if (!vu.has(f)) { vu.add(f); out.push(f); }
  for (const [f] of PAGES) if (!vu.has(f)) out.push(f);
  return out;
}
const pages = Object.fromEntries(PAGES.map(p => [p[0], p]));
function pageHtml(f, charset, prec, suiv) {
  const [, titre, , corps] = pages[f];
  const nav = [prec ? `<a href="${prec}">&larr; ${esc(pages[prec][1])}</a>` : null, '<a href="index.html">Sommaire</a>', suiv ? `<a href="${suiv}">${esc(pages[suiv][1])} &rarr;</a>` : null].filter(Boolean);
  return `<!DOCTYPE html>\n<html lang="fr"><head><meta http-equiv="Content-Type" content="text/html; charset=${charset}"><meta http-equiv="X-UA-Compatible" content="IE=edge"><title>${esc(titre)}</title><link rel="stylesheet" href="aide.css"></head>` +
    `<body><table class="top" width="100%" cellpadding="8" cellspacing="0" bgcolor="#1f4e79"><tr><td style="border:none"><font color="#ffffff"><b>GestSP</b></font> &nbsp; <font color="#c9dcef">Gestion documentaire SharePoint &middot; version ${VERSION}</font></td></tr></table>` +
    `<div class="page"><h1>${esc(titre)}</h1>${corps}<div class="nav">${nav.join(' &nbsp;|&nbsp; ')}</div></div></body></html>`;
}
function verifier() {
  const noms = new Set(ordre()), bad = [];
  for (const [f, , , corps] of PAGES) {
    for (const m of corps.matchAll(/href="([^"#:]+)"/g)) if (!noms.has(m[1])) bad.push(`${f} → ${m[1]}`);
    for (const m of corps.matchAll(/src="images\/([^"]+)"/g)) if (!fs.existsSync(path.join(IMAGES, m[1]))) bad.push(`${f} → image ${m[1]}`);
  }
  for (const [v, f] of Object.entries(VUES)) if (!noms.has(f)) bad.push(`vue ${v} → ${f}`);
  return bad;
}
function images() { return fs.existsSync(IMAGES) ? fs.readdirSync(IMAGES).filter(f => /\.png$/i.test(f)).sort() : []; }
function construireHtml() {
  fs.rmSync(HTML, { recursive: true, force: true }); fs.mkdirSync(path.join(HTML, 'images'), { recursive: true });
  const o = ordre();
  o.forEach((f, i) => fs.writeFileSync(path.join(HTML, f), pageHtml(f, 'utf-8', o[i - 1], o[i + 1])));
  fs.writeFileSync(path.join(HTML, 'aide.css'), CSS);
  for (const im of images()) fs.copyFileSync(path.join(IMAGES, im), path.join(HTML, 'images', im));
  fs.writeFileSync(path.join(HTML, 'toc.json'), JSON.stringify({ version: VERSION, toc: TOC.map(([t, f]) => [t, f.map(x => [x, pages[x][1]])]), vues: VUES }));
  return o;
}
/* le compilateur et le lecteur CHM lisent du Windows-1252 : caractères hors de ce jeu → entités HTML */
const CP = { 0x20ac: 0x80, 0x201a: 0x82, 0x192: 0x83, 0x201e: 0x84, 0x2026: 0x85, 0x2020: 0x86, 0x2021: 0x87, 0x2c6: 0x88, 0x2030: 0x89, 0x160: 0x8a, 0x2039: 0x8b, 0x152: 0x8c, 0x17d: 0x8e, 0x2018: 0x91, 0x2019: 0x92, 0x201c: 0x93, 0x201d: 0x94, 0x2022: 0x95, 0x2013: 0x96, 0x2014: 0x97, 0x2dc: 0x98, 0x2122: 0x99, 0x161: 0x9a, 0x203a: 0x9b, 0x153: 0x9c, 0x17e: 0x9e, 0x178: 0x9f };
function cp1252(s) {
  const out = [];
  for (const ch of s) {
    const c = ch.codePointAt(0);
    if (c < 0x80 || (c >= 0xa0 && c <= 0xff)) out.push(c);
    else if (CP[c]) out.push(CP[c]);
    else for (const b of Buffer.from(`&#${c};`, 'ascii')) out.push(b);
  }
  return Buffer.from(out);
}
function construireChm(o) {
  const src = fs.mkdtempSync(path.join(os.tmpdir(), 'gestsp-chm-')); fs.mkdirSync(path.join(src, 'images'));
  o.forEach((f, i) => fs.writeFileSync(path.join(src, f), cp1252(pageHtml(f, 'windows-1252', o[i - 1], o[i + 1]))));
  fs.writeFileSync(path.join(src, 'aide.css'), cp1252(CSS));
  for (const im of images()) fs.copyFileSync(path.join(IMAGES, im), path.join(src, 'images', im));
  const obj = (n, l) => `<LI><OBJECT type="text/sitemap"><param name="Name" value="${escA(n)}"><param name="Local" value="${l}"></OBJECT>\n`;
  let hhc = '<!DOCTYPE HTML PUBLIC "-//IETF//DTD HTML//EN">\n<HTML><HEAD><meta http-equiv="Content-Type" content="text/html; charset=windows-1252"></HEAD><BODY>\n<OBJECT type="text/site properties"><param name="Window Styles" value="0x800025"></OBJECT>\n<UL>\n';
  for (const [chap, files] of TOC) {
    if (files.length === 1 && pages[files[0]][1] === chap) { hhc += obj(chap, files[0]); continue; }
    hhc += obj(chap, files[0]) + '<UL>\n' + files.map(f => obj(pages[f][1], f)).join('') + '</UL>\n';
  }
  hhc += '</UL>\n</BODY></HTML>\n';
  fs.writeFileSync(path.join(src, 'GestSP.hhc'), cp1252(hhc));
  const index = {};
  for (const [f, titre, mots] of PAGES) for (const k of [titre].concat(mots)) (index[k] = index[k] || []).push([titre, f]);
  let hhk = '<!DOCTYPE HTML PUBLIC "-//IETF//DTD HTML//EN">\n<HTML><HEAD><meta http-equiv="Content-Type" content="text/html; charset=windows-1252"></HEAD><BODY>\n<UL>\n';
  for (const k of Object.keys(index).sort((a, b) => a.localeCompare(b, 'fr', { sensitivity: 'base' })))
    hhk += `<LI><OBJECT type="text/sitemap"><param name="Name" value="${escA(k)}">${index[k].map(([t, f]) => `<param name="Name" value="${escA(t)}"><param name="Local" value="${f}">`).join('')}</OBJECT>\n`;
  hhk += '</UL>\n</BODY></HTML>\n';
  fs.writeFileSync(path.join(src, 'GestSP.hhk'), cp1252(hhk));
  const files = o.concat(['aide.css'], images().map(i => 'images\\' + i)).join('\r\n');
  const hhp = `[OPTIONS]\r\nCompatibility=1.1 or later\r\nCompiled file=GestSP.chm\r\nContents file=GestSP.hhc\r\nIndex file=GestSP.hhk\r\nDefault topic=index.html\r\nDefault Window=main\r\nDisplay compile progress=No\r\nFull-text search=Yes\r\nLanguage=0x40c Francais (France)\r\nTitle=${TITRE}\r\n\r\n[WINDOWS]\r\nmain="${TITRE}","GestSP.hhc","GestSP.hhk","index.html","index.html",,,,,0x63520,240,0x10384e,[60,40,1260,860],,,,,,,0\r\n\r\n[FILES]\r\n${files}\r\n`;
  fs.writeFileSync(path.join(src, 'GestSP.hhp'), cp1252(hhp));
  const hhcExe = 'C:\\Program Files (x86)\\HTML Help Workshop\\hhc.exe';
  const cmd = process.env.CHMCMD || (process.platform === 'win32' && fs.existsSync(hhcExe) ? hhcExe : 'chmcmd');
  const r = spawnSync(cmd, ['GestSP.hhp'], { cwd: src, encoding: 'utf8' });
  const out = path.join(src, 'GestSP.chm');
  if (r.error || !fs.existsSync(out)) {
    console.error(`Compilation du .chm impossible (${cmd}) : ${r.error ? r.error.message : (r.stdout || '') + (r.stderr || '')}`);
    console.error('Linux : sudo apt-get install fp-utils (chmcmd) ; Windows : Microsoft HTML Help Workshop (hhc.exe).');
    return null;
  }
  fs.copyFileSync(out, CHM); fs.rmSync(src, { recursive: true, force: true });
  return CHM;
}

if (require.main === module) {
  const bad = verifier();
  const imgs = bad.filter(b => / image /.test(b)), liens = bad.filter(b => !/ image /.test(b));
  if (liens.length) { console.error('Liens cassés :\n  ' + liens.join('\n  ')); process.exit(1); }
  if (imgs.length) { console.error('Captures manquantes (AIDE_IMAGES=1 npm run test:ui) :\n  ' + imgs.join('\n  ')); if (!process.argv.includes('--html')) process.exit(1); }
  const o = construireHtml();
  console.log(`aide HTML : ${path.relative(process.cwd(), HTML)} (${o.length} pages, ${images().length} captures)`);
  if (!process.argv.includes('--html')) {
    const c = construireChm(o);
    if (!c) process.exit(1);
    console.log(`aide Windows : ${path.relative(process.cwd(), c)} (${Math.round(fs.statSync(c).size / 1024)} Ko)`);
  }
}
module.exports = { verifier, ordre, construireHtml, cp1252 };
