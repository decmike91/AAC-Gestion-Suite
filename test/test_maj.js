/* Tests du processus de mise à jour (recherche, contrôle, extraction d'app.asar, script d'installation) */
'use strict';
const assert = require('assert'), fs = require('fs'), os = require('os'), path = require('path'), crypto = require('crypto');
const { execFileSync } = require('child_process');
const M = require('../src/main/updater');
let n = 0; const ok = (c, m) => { assert.ok(c, m); n++; };
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'aac-maj-'));
/* clé de test (la vraie clé privée n'est jamais dans le dépôt) */
const K = crypto.generateKeyPairSync('ed25519'), PUB = K.publicKey.export({ type: 'spki', format: 'pem' });

/* app.asar minimal (format asar) contenant un package.json */
function fauxAsar(pkg) {
  const data = Buffer.from(JSON.stringify(pkg));
  const str = Buffer.from(JSON.stringify({ files: { 'package.json': { size: data.length, offset: '0' }, 'src': { files: {} } } }));
  const pad = Math.ceil(str.length / 4) * 4, hp = Buffer.alloc(8 + pad);
  hp.writeUInt32LE(4 + pad, 0); hp.writeUInt32LE(str.length, 4); str.copy(hp, 8);
  const head = Buffer.alloc(8); head.writeUInt32LE(4, 0); head.writeUInt32LE(hp.length, 4);
  return Buffer.concat([head, hp, data]);
}
function fauxZip(nom, pkg, { complet = false, signe = true, cle = K.privateKey } = {}) {
  const d = path.join(tmp, 'z_' + Math.random().toString(36).slice(2)); fs.mkdirSync(path.join(d, 'AAC_Gestion', 'resources'), { recursive: true });
  const a = fauxAsar(pkg);
  fs.writeFileSync(path.join(d, 'AAC_Gestion', 'resources', 'app.asar'), a);
  if (signe) fs.writeFileSync(path.join(d, 'AAC_Gestion', 'resources', 'app.asar.sig'), M.signer(pkg.version, a, cle));
  if (complet) fs.writeFileSync(path.join(d, 'AAC_Gestion', 'AAC_Gestion.exe'), 'MZ');
  const z = path.join(tmp, nom); execFileSync('zip', ['-q', '-r', z, 'AAC_Gestion'], { cwd: d });
  return z;
}
const sha = f => crypto.createHash('sha256').update(fs.readFileSync(f)).digest('hex');

(async () => {
  ok(M.cmpVer('1.10.0', '1.9.3') === 1 && M.cmpVer('1.4.0', '1.4.0') === 0 && M.cmpVer('1.3.9', '1.4.0') === -1, 'comparaison de versions');
  ok(M.asarPackage(fauxAsar({ name: 'aac-gestion', version: '2.0.0' })).version === '2.0.0', 'lecture du package.json dans app.asar');
  const out = path.join(tmp, 'maj');
  const z1 = fauxZip('AAC_Gestion-1.5.1-mise-a-jour.zip', { name: 'aac-gestion', version: '1.5.1', aac: { electron: '45.6.0' } });
  let r = await M.prepare(z1, { current: '1.5.0', electron: '45.6.0', expectedSha: sha(z1), outDir: out, clePublique: PUB });
  ok(r.version === '1.5.1' && r.plusRecente && fs.existsSync(r.file) && M.asarPackage(fs.readFileSync(r.file)).version === '1.5.1', 'zip de mise à jour : app.asar extrait et contrôlé');
  ok(!/\.asar$/.test(r.file), "fichier préparé sans extension .asar (non ouvert comme archive par Electron)");
  await assert.rejects(M.prepare(z1, { current: '1.5.0', electron: '45.6.0', expectedSha: 'a'.repeat(64), outDir: out, clePublique: PUB }), /SHA-256/); n++;
  await assert.rejects(M.prepare(z1, { current: '1.5.0', electron: '46.0.0', expectedSha: null, outDir: out, clePublique: PUB }), /moteur Electron 45\.6\.0/); n++;
  const z2 = fauxZip('autre.zip', { name: 'mes-taches', version: '9.0.0' });
  await assert.rejects(M.prepare(z2, { current: '1.5.0', outDir: out, clePublique: PUB }), /n'est pas une mise à jour d'AAC Gestion/); n++;
  const z3 = fauxZip('AAC_Gestion-1.6.0-windows-x64.zip', { name: 'aac-gestion', version: '1.6.0' }, { complet: true });
  ok((await M.prepare(z3, { current: '1.5.0', outDir: out, clePublique: PUB })).version === '1.6.0', 'le zip complet est aussi accepté (app.asar extrait)');
  // signature
  const zns = fauxZip('ns.zip', { name: 'aac-gestion', version: '1.7.0' }, { signe: false });
  await assert.rejects(M.prepare(zns, { current: '1.5.0', outDir: out, clePublique: PUB }), /non signée/); n++;
  const zmk = fauxZip('mk.zip', { name: 'aac-gestion', version: '1.7.0' }, { cle: crypto.generateKeyPairSync('ed25519').privateKey });
  await assert.rejects(M.prepare(zmk, { current: '1.5.0', outDir: out, clePublique: PUB }), /signature invalide/); n++;
  const asar17 = fauxAsar({ name: 'aac-gestion', version: '1.7.0' });
  ok((await M.prepare(zns, { current: '1.5.0', outDir: out, clePublique: PUB, signature: async v => M.signer(v, asar17, K.privateKey) })).version === '1.7.0', 'signature fournie à part (fichier .sig ou release) acceptée');
  ok(!M.verifier('1.7.1', asar17, M.signer('1.7.0', asar17, K.privateKey), PUB), 'signature liée au numéro de version');
  await assert.rejects(M.prepare(z1, { current: '1.5.0', outDir: out }), /signature invalide/); n++;   // clé de production : la clé de test n'est pas reconnue
  fs.writeFileSync(path.join(tmp, 'pas_un_zip.zip'), 'xx'); await assert.rejects(M.prepare(path.join(tmp, 'pas_un_zip.zip'), { current: '1', outDir: out, clePublique: PUB }), /zip illisible/); n++;

  // dossier réseau : la version la plus haute est retenue, avec son .sha256
  const dir = path.join(tmp, 'partage'); fs.mkdirSync(dir);
  for (const v of ['1.4.0', '1.10.2', '1.9.0']) fs.copyFileSync(z1, path.join(dir, `AAC_Gestion-${v}-mise-a-jour.zip`));
  fs.writeFileSync(path.join(dir, 'AAC_Gestion-1.10.2-mise-a-jour.zip.sha256'), sha(z1) + '  AAC_Gestion-1.10.2-mise-a-jour.zip');
  fs.writeFileSync(path.join(dir, 'MesTaches-9.9.9.zip'), 'x');
  fs.writeFileSync(path.join(dir, M.nomSig('1.10.2')), 'xyz');
  const d = await M.checkDir(dir);
  ok(d.version === '1.10.2' && d.shaChemin && d.sigChemin && d.taille > 0, 'dossier réseau : dernière version, empreinte et signature trouvées');
  ok(await M.shaOf(null, d) === sha(z1), 'dossier réseau : empreinte lue');

  // GitHub : releases « aac-v* » seulement
  const rel = [
    { tag_name: 'v3.3.0', assets: [{ name: 'MesTaches-3.3.0-windows-x64.zip', browser_download_url: 'x' }] },
    { tag_name: 'aac-v1.4.0', assets: [{ name: 'AAC_Gestion-1.4.0-mise-a-jour.zip', size: 5, browser_download_url: 'u140' }] },
    { tag_name: 'aac-v1.5.0', body: 'notes', html_url: 'h', assets: [{ name: 'AAC_Gestion-1.5.0-mise-a-jour.zip', size: 6, browser_download_url: 'u150' }, { name: 'AAC_Gestion-1.5.0-mise-a-jour.zip.sha256', browser_download_url: 's150' }, { name: 'AAC_Gestion-1.5.0-app.asar.sig', browser_download_url: 'g150' }, { name: 'AAC_Gestion-1.5.0-windows-x64.zip' }] },
    { tag_name: 'aac-v9.0.0', draft: true, assets: [{ name: 'AAC_Gestion-9.0.0-mise-a-jour.zip' }] }
  ];
  const g = await M.checkGithub(async () => ({ ok: true, json: async () => rel }));
  ok(g.version === '1.5.0' && g.url === 'u150' && g.shaUrl === 's150' && g.sigUrl === 'g150' && g.notes === 'notes', 'GitHub : dernière release AAC Gestion (brouillons et autres applications ignorés)');

  // téléchargement en flux avec progression
  const buf = fs.readFileSync(z1); let prog = 0;
  const fakeFetch = async () => new Response(buf, { headers: { 'content-length': String(buf.length) } });
  const dl = path.join(tmp, 'dl.zip'); await M.fetchTo(fakeFetch, 'x', dl, (a) => { prog = a; });
  ok(sha(dl) === sha(z1) && prog === buf.length, 'téléchargement complet avec progression');

  // script d'installation Windows
  const s = M.installScript({ pid: 1234, exe: 'C:\\Outils\\AAC_Gestion\\AAC_Gestion.exe', resources: 'C:\\Outils\\AAC_Gestion\\resources', newAsar: 'C:\\d\\maj\\app-1.5.1.asar.new' });
  ok(/PID eq 1234/.test(s) && s.includes('copy /y "C:\\Outils\\AAC_Gestion\\resources\\app.asar" "C:\\Outils\\AAC_Gestion\\resources\\app.asar.bak"') && s.includes('copy /y "C:\\d\\maj\\app-1.5.1.asar.new" "C:\\Outils\\AAC_Gestion\\resources\\app.asar"') && /start "" "C:\\Outils\\AAC_Gestion\\AAC_Gestion.exe"/.test(s), 'script : attente, sauvegarde, remplacement, relance');
  ok(!/AAC_Gestion\.exe" "/.test(s) && !/copy[^\r\n]*AAC_Gestion\.exe/.test(s), "script : le programme .exe n'est jamais remplacé");
  const sr = M.installScript({ pid: 1, exe: 'e.exe', resources: 'R', restore: true });
  ok(sr.includes('copy /y "R\\app.asar.bak" "R\\app.asar"') && !sr.includes('"R\\app.asar" "R\\app.asar.bak"'), 'script : retour à la version précédente');
  ok(s.includes('\r\n'), 'script : fins de ligne Windows');

  const pkg = require('../package.json');
  ok(pkg.aac && pkg.aac.electron === pkg.devDependencies.electron, 'package.json : moteur Electron déclaré pour le contrôle des mises à jour');
  console.log(`✓ ${n} vérifications réussies (mise à jour)`);
})().catch(e => { console.error(e); process.exit(1); });
