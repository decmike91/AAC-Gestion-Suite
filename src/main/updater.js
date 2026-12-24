/* Mise à jour intégrée d'AAC Gestion (même principe que SPRE Terrain)
   - recherche : releases GitHub « aac-vX.Y.Z » (fichier AAC_Gestion-X.Y.Z-mise-a-jour.zip)
                 ou dossier (réseau) contenant ces fichiers, ou fichier zip choisi à la main
   - contrôle : empreinte SHA-256 (.sha256), app.asar présent, nom de l'appli, version, même moteur Electron
   - installation : après fermeture de l'appli, un petit script remplace resources\app.asar
     (copie de l'ancien en app.asar.bak) puis relance AAC_Gestion.exe. Le programme .exe n'est jamais remplacé. */
'use strict';
const fs = require('fs');
const fsp = fs.promises;
const path = require('path');
const zlib = require('zlib');
const crypto = require('crypto');

const REPO = 'decmike91/AAC-Gestion-Suite';   // dépôt des releases
/* Clé publique de signature des mises à jour (Ed25519). La clé privée correspondante n'est jamais dans le dépôt :
   elle est conservée hors du dépôt et fournie à GitHub Actions par le secret AAC_SIGN_KEY. */
const CLE_PUBLIQUE = `-----BEGIN PUBLIC KEY-----
MCowBQYDK2VwAyEA8OAnljEZoyPQyUJWtmY7RiKonxMHuRFmQuvlH/fueG4=
-----END PUBLIC KEY-----`;
/* Contenu signé : nom de l'appli, version et empreinte SHA-256 de app.asar */
const signee = (version, asar) => Buffer.from(`aac-gestion\n${version}\n${crypto.createHash('sha256').update(asar).digest('hex')}`);
function verifier(version, asar, sigB64, cle = CLE_PUBLIQUE) {
  if (!sigB64) return false;
  try { return crypto.verify(null, signee(version, asar), cle, Buffer.from(String(sigB64).trim(), 'base64')); } catch (e) { return false; }
}
function signer(version, asar, clePrivee) { return crypto.sign(null, signee(version, asar), clePrivee).toString('base64'); }
const nomSig = v => `AAC_Gestion-${v}-app.asar.sig`;
const APP_NAME = 'aac-gestion';
const RE_ZIP = /^AAC_Gestion-(\d+\.\d+\.\d+)-mise-a-jour\.zip$/i;

function cmpVer(a, b) {
  const A = String(a).split('.').map(Number), B = String(b).split('.').map(Number);
  for (let i = 0; i < 3; i++) { const d = (A[i] || 0) - (B[i] || 0); if (d) return d > 0 ? 1 : -1; }
  return 0;
}

/* ---------- lecture minimale d'un zip (méthodes « stocké » et « deflate ») ---------- */
function zipEntries(buf) {
  let eocd = -1;
  for (let i = buf.length - 22; i >= Math.max(0, buf.length - 66000); i--) if (buf.readUInt32LE(i) === 0x06054b50) { eocd = i; break; }
  if (eocd < 0) throw new Error('fichier zip illisible');
  const n = buf.readUInt16LE(eocd + 10); let p = buf.readUInt32LE(eocd + 16);
  if (p === 0xffffffff) throw new Error('zip64 non pris en charge');
  const out = [];
  for (let k = 0; k < n; k++) {
    if (buf.readUInt32LE(p) !== 0x02014b50) throw new Error('répertoire du zip corrompu');
    const method = buf.readUInt16LE(p + 10), csize = buf.readUInt32LE(p + 20), usize = buf.readUInt32LE(p + 24);
    const fl = buf.readUInt16LE(p + 28), el = buf.readUInt16LE(p + 30), cl = buf.readUInt16LE(p + 32), lho = buf.readUInt32LE(p + 42);
    const name = buf.toString('utf8', p + 46, p + 46 + fl).replace(/\\/g, '/');
    out.push({ name, method, csize, usize, lho });
    p += 46 + fl + el + cl;
  }
  return out;
}
function zipRead(buf, e) {
  if (buf.readUInt32LE(e.lho) !== 0x04034b50) throw new Error('entrée du zip corrompue');
  const start = e.lho + 30 + buf.readUInt16LE(e.lho + 26) + buf.readUInt16LE(e.lho + 28);
  const data = buf.subarray(start, start + e.csize);
  if (e.method === 0) return Buffer.from(data);
  if (e.method === 8) return zlib.inflateRawSync(data);
  throw new Error('méthode de compression non prise en charge (' + e.method + ')');
}

/* ---------- lecture du package.json contenu dans un app.asar (format asar, sans Electron) ---------- */
function asarPackage(buf) {
  const headerSize = buf.readUInt32LE(4);
  const strLen = buf.readUInt32LE(12);
  const header = JSON.parse(buf.toString('utf8', 16, 16 + strLen));
  const f = header.files && header.files['package.json'];
  if (!f || f.unpacked) throw new Error('package.json absent de app.asar');
  const off = 8 + headerSize + Number(f.offset);
  return JSON.parse(buf.toString('utf8', off, off + f.size));
}

/* Extrait et contrôle app.asar d'un zip (zip de mise à jour ou zip complet) */
async function prepare(zipPath, { current, electron, expectedSha, outDir, signature, clePublique }) {
  const zbuf = await fsp.readFile(zipPath);
  if (expectedSha) {
    const h = crypto.createHash('sha256').update(zbuf).digest('hex');
    if (h.toLowerCase() !== expectedSha.toLowerCase()) throw new Error('empreinte SHA-256 différente de celle publiée : fichier incomplet ou modifié');
  }
  const e = zipEntries(zbuf).find(x => /(^|\/)resources\/app\.asar$/i.test(x.name));
  if (!e) throw new Error('ce zip ne contient pas resources/app.asar');
  const asar = zipRead(zbuf, e);
  if (asar.length !== e.usize) throw new Error('app.asar tronqué');
  const pkg = asarPackage(asar);
  if (pkg.name !== APP_NAME) throw new Error(`ce fichier n'est pas une mise à jour d'AAC Gestion (${pkg.name})`);
  // signature : dans le zip (resources/app.asar.sig) ou fournie à part (fichier / release AAC_Gestion-x.y.z-app.asar.sig)
  const es = zipEntries(zbuf).find(x => /(^|\/)resources\/app\.asar\.sig$/i.test(x.name));
  const sig = es ? zipRead(zbuf, es).toString('utf8') : (typeof signature === 'function' ? await signature(pkg.version) : signature);
  if (!verifier(pkg.version, asar, sig, clePublique)) throw new Error(sig ? 'signature invalide : ce fichier ne provient pas de la publication officielle ou a été modifié' : 'mise à jour non signée : installation refusée');
  const need = pkg.aac && pkg.aac.electron;
  if (need && electron && need !== electron) throw new Error(`la version ${pkg.version} utilise le moteur Electron ${need} (installé : ${electron}) : télécharger le zip complet et remplacer tout le dossier`);
  await fsp.mkdir(outDir, { recursive: true });
  const dest = path.join(outDir, 'app-' + pkg.version + '.asar.new');   // extension .new : Electron ne l'ouvre pas comme archive
  await fsp.writeFile(dest, asar);
  return { version: pkg.version, file: dest, plusRecente: cmpVer(pkg.version, current) > 0, taille: asar.length };
}

/* ---------- recherche des versions disponibles ---------- */
async function checkGithub(fetchFn, cache = {}) {
  const headers = { 'User-Agent': 'AAC-Gestion', Accept: 'application/vnd.github+json' };
  if (cache.etag) headers['If-None-Match'] = cache.etag;
  const r = await fetchFn(`https://api.github.com/repos/${REPO}/releases?per_page=40`, { headers });
  let L;
  if (r.status === 304 && cache.data) L = cache.data;   // inchangé : ne compte pas dans la limite de GitHub
  else {
    if (r.status === 403 || r.status === 429) throw new Error('limite de requêtes GitHub atteinte (60 par heure depuis cette adresse) : réessayer plus tard ou utiliser un dossier réseau');
    if (!r.ok) throw new Error('GitHub a répondu ' + r.status);
    L = await r.json();
    const et = r.headers && r.headers.get && r.headers.get('etag'); if (et) { cache.etag = et; cache.data = L; }
  }
  let best = null;
  for (const rel of L) {
    const m = /^aac-v(\d+\.\d+\.\d+)$/.exec(rel.tag_name || ''); if (!m || rel.draft || rel.prerelease) continue;
    const z = (rel.assets || []).find(a => RE_ZIP.test(a.name)); if (!z) continue;
    const sha = (rel.assets || []).find(a => a.name === z.name + '.sha256');
    const sg = (rel.assets || []).find(a => a.name === nomSig(m[1]));
    if (!best || cmpVer(m[1], best.version) > 0) best = { version: m[1], source: 'github', nom: z.name, url: z.browser_download_url, shaUrl: sha ? sha.browser_download_url : null, sigUrl: sg ? sg.browser_download_url : null, taille: z.size, notes: rel.body || '', page: rel.html_url, date: rel.published_at };
  }
  return best;
}
async function checkDir(dir) {
  const files = await fsp.readdir(dir);
  let best = null;
  for (const f of files) {
    const m = RE_ZIP.exec(f); if (!m) continue;
    if (!best || cmpVer(m[1], best.version) > 0) best = { version: m[1], source: 'dossier', nom: f, chemin: path.join(dir, f), shaChemin: files.includes(f + '.sha256') ? path.join(dir, f + '.sha256') : null, sigChemin: files.includes(nomSig(m[1])) ? path.join(dir, nomSig(m[1])) : null };
  }
  if (best) { const st = await fsp.stat(best.chemin); best.taille = st.size; best.date = st.mtime.toISOString(); }
  return best;
}

/* ---------- téléchargement / copie ---------- */
async function fetchTo(fetchFn, url, dest, onProgress) {
  const r = await fetchFn(url, { headers: { 'User-Agent': 'AAC-Gestion' } });
  if (!r.ok) throw new Error('téléchargement refusé (' + r.status + ')');
  const total = +r.headers.get('content-length') || 0;
  const out = fs.createWriteStream(dest);
  let done = 0;
  const reader = r.body.getReader();
  try {
    for (;;) {
      const { value, done: fin } = await reader.read();
      if (fin) break;
      done += value.length;
      if (!out.write(Buffer.from(value))) await new Promise(res => out.once('drain', res));
      onProgress && onProgress(done, total);
    }
  } finally { await new Promise(res => out.end(res)); }
  return dest;
}
async function shaOf(fetchFn, info) {
  try {
    const txt = info.source === 'github' ? (info.shaUrl ? await (await fetchFn(info.shaUrl, { headers: { 'User-Agent': 'AAC-Gestion' } })).text() : '')
      : (info.shaChemin ? await fsp.readFile(info.shaChemin, 'utf8') : '');
    const m = /([0-9a-f]{64})/i.exec(txt); return m ? m[1] : null;
  } catch (e) { return null; }
}

/* ---------- installation (Windows) : script lancé après la fermeture de l'appli ---------- */
function canWrite(dir) {
  try { const t = path.join(dir, '.aac_ecriture'); fs.writeFileSync(t, 'ok'); fs.unlinkSync(t); return true; } catch (e) { return false; }
}
const PAUSE = n => `"%SYS%\\PING.EXE" -n ${n} 127.0.0.1 >nul`;   // attente d'environ n-1 secondes
function installScript({ pid, exe, resources, newAsar, restore, marqueur, controles = 60 }) {   // controles : nb de vérifications du marqueur (≈ 2 s chacune)
  const q = s => '"' + s + '"';
  const asar = path.win32.join(resources, 'app.asar'), bak = path.win32.join(resources, 'app.asar.bak');   // script Windows
  return [
    '@echo off', 'chcp 65001 >nul', 'setlocal',
    'rem Mise à jour AAC Gestion : attend la fermeture de l\'application, remplace resources\\app.asar puis relance',
    // commandes Windows appelées par leur chemin complet (un autre « find » du PATH, celui de Git par exemple, ne doit pas être pris)
    'set "SYS=%SystemRoot%\\System32"',
    'set N=0',
    ':attente',
    `"%SYS%\\tasklist.exe" /NH /FI "PID eq ${pid}" 2>nul | "%SYS%\\findstr.exe" /C:" ${pid} " >nul`,
    'if not errorlevel 1 (', '  set /a N+=1', '  if %N% GEQ 60 goto copie', '  ' + PAUSE(2), '  goto attente', ')',
    ':copie',
    restore ? 'rem retour à la version précédente' : `copy /y ${q(asar)} ${q(bak)} >nul`,
    'set M=0',
    ':remplace',
    `copy /y ${q(restore ? bak : newAsar)} ${q(asar)} >nul`,
    'if errorlevel 1 (', '  set /a M+=1', '  if %M% GEQ 30 goto echec', '  ' + PAUSE(2), '  goto remplace', ')',
    restore ? '' : `del /q ${q(newAsar)} >nul 2>&1`,
    marqueur ? `del /q ${q(marqueur)} >nul 2>&1` : '',
    `start "" ${q(exe)}`,
    // contrôle : la nouvelle version doit écrire son marqueur de démarrage réussi en moins de 2 minutes, sinon retour à l'ancienne
    ...(marqueur && !restore ? [
      'set W=0',
      ':controle',
      PAUSE(3),
      `if exist ${q(marqueur)} goto fin`,
      'set /a W+=1',
      `if %W% LSS ${controles} goto controle`,
      `"%SYS%\\taskkill.exe" /F /IM ${q(path.win32.basename(exe))} >nul 2>&1`,
      PAUSE(3),
      `copy /y ${q(bak)} ${q(asar)} >nul`,
      `start "" ${q(exe)}`] : []),
    'goto fin',
    ':echec',
    `if exist ${q(bak)} copy /y ${q(bak)} ${q(asar)} >nul`,
    `start "" ${q(exe)}`,
    ':fin',
    '(goto) 2>nul & del "%~f0"'
  ].filter(l => l !== '').join('\r\n') + '\r\n';
}

/* Lancement du script sans aucune fenêtre.
   Un processus « détaché » n'a pas de console : chaque commande du script (tasklist, findstr, ping…) en ouvrait alors
   une nouvelle, visible et impossible à fermer. On lance donc un cmd.exe à console cachée (non détaché) qui démarre
   aussitôt le script avec « start /b » : le script partage cette console cachée et, lancé par un petit-fils, sort du
   groupe de processus de l'application (libuv : JOB_OBJECT_LIMIT_SILENT_BREAKAWAY_OK) ; il survit donc à sa fermeture. */
function lanceur(script) {
  return { cmd: 'cmd.exe', args: ['/d', '/c', `start "" /b "%SystemRoot%\\System32\\cmd.exe" /d /c "${script}"`],
    opts: { stdio: 'ignore', windowsHide: true, windowsVerbatimArguments: true } };
}

/* Signature fournie à part, selon la source */
async function sigOf(fetchFn, info) {
  try {
    if (info.source === 'github') return info.sigUrl ? (await (await fetchFn(info.sigUrl, { headers: { 'User-Agent': 'AAC-Gestion' } })).text()) : null;
    if (info.sigChemin) return await fsp.readFile(info.sigChemin, 'utf8');
  } catch (e) { /* absente */ }
  return null;
}
module.exports = { verifier, signer, nomSig, sigOf, CLE_PUBLIQUE, cmpVer, zipEntries, zipRead, asarPackage, prepare, checkGithub, checkDir, fetchTo, shaOf, canWrite, installScript, lanceur, RE_ZIP, REPO };
