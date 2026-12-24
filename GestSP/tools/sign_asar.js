/* Signe resources/app.asar pour la mise à jour intégrée.
   Usage : node tools/sign_asar.js <app.asar> [fichier.sig]   (clé privée : variable SPRE_SIGN_KEY ou fichier SPRE_SIGN_KEY_FILE)
   Écrit la signature à côté (app.asar.sig) : elle est ainsi incluse dans les zips, et publiée aussi à part. */
'use strict';
const fs = require('fs');
const M = require('../src/main/updater');
const asarPath = process.argv[2], out = process.argv[3] || asarPath + '.sig';
const cle = process.env.SPRE_SIGN_KEY || (process.env.SPRE_SIGN_KEY_FILE && fs.readFileSync(process.env.SPRE_SIGN_KEY_FILE, 'utf8'));
if (!asarPath || !cle) { console.error('Usage : SPRE_SIGN_KEY=... node tools/sign_asar.js <app.asar>'); process.exit(2); }
const asar = fs.readFileSync(asarPath);
const v = M.asarPackage(asar).version;
const sig = M.signer(v, asar, cle);
if (!M.verifier(v, asar, sig)) { console.error('La clé privée ne correspond pas à la clé publique intégrée à l\'application.'); process.exit(1); }
fs.writeFileSync(out, sig + '\n');
console.log(`app.asar ${v} signé : ${out}`);
