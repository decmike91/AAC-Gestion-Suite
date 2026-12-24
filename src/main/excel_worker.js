/* Processus isolé pour la lecture et l'écriture des fichiers Excel (SheetJS 0.18.5).
   Les failles connues de cette version (pollution de prototype, expressions régulières lentes) restent
   confinées à ce processus jetable, arrêté au bout de 60 s ; le processus principal ne reçoit que des données. */
'use strict';
const { readExcel, writeExcel } = require('./excel');
process.parentPort.on('message', (e) => {
  const m = e.data || {};
  try {
    if (m.op === 'read') process.parentPort.postMessage({ ok: true, data: JSON.parse(JSON.stringify(readExcel(m.file))) });
    else if (m.op === 'write') { writeExcel(m.file, m.sheets); process.parentPort.postMessage({ ok: true, data: m.file }); }
    else process.parentPort.postMessage({ ok: false, error: 'opération inconnue' });
  } catch (err) { process.parentPort.postMessage({ ok: false, error: err.message }); }
});
