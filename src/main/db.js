/* Base locale SQLite (sql.js / WebAssembly : aucune compilation native, fonctionne en application portable).
   Chaque table garde des documents JSON indexés par identifiant et par saison : toutes les saisons restent
   dans la même base (plus besoin de copier des onglets « Adhesions 2025-2026 » pour archiver).
   Écriture du fichier : atomique (fichier .tmp puis renommage), copie de secours .bak de la version précédente. */
'use strict';
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const TABLES = ['commandes', 'personnes', 'inscriptions', 'formulaires', 'annotations', 'imports', 'params'];

let SQL = null;
async function initSql() {
  if (SQL) return SQL;
  const initSqlJs = require('sql.js/dist/sql-wasm.js');
  const wasmBinary = fs.readFileSync(require.resolve('sql.js/dist/sql-wasm.wasm'));
  SQL = await initSqlJs({ wasmBinary });
  return SQL;
}
const uuid = () => crypto.randomUUID();
const now = () => new Date().toISOString();

class Store {
  constructor({ file, log }) { this.file = file; this.log = log || (() => {}); this.db = null; this.timer = null; this.dirty = false; }

  async open() {
    const S = await initSql();
    let buf = null;
    for (const f of [this.file, this.file + '.bak']) {
      try {
        if (!fs.existsSync(f)) continue;
        buf = fs.readFileSync(f);
        const d = new S.Database(buf); d.exec('SELECT 1'); this.db = d;
        if (f !== this.file) {
          this.log('Base principale illisible : copie de secours ' + path.basename(f) + ' utilisée.');
          // la base abîmée est mise de côté : elle ne doit pas remplacer la copie de secours au prochain enregistrement
          try { if (fs.existsSync(this.file)) fs.renameSync(this.file, this.file + '.abime-' + Date.now()); } catch (e) {}
        }
        break;
      } catch (e) { this.log('Base ' + path.basename(f) + ' illisible : ' + e.message); this.db = null; }
    }
    if (!this.db) this.db = new S.Database();
    for (const t of TABLES) {
      this.db.run(`CREATE TABLE IF NOT EXISTS ${t} (id TEXT PRIMARY KEY, saison TEXT, data TEXT NOT NULL, updated_at TEXT NOT NULL)`);
      this.db.run(`CREATE INDEX IF NOT EXISTS ix_${t}_saison ON ${t}(saison)`);
    }
    this.flush();
    return this;
  }
  chk(t) { if (!TABLES.includes(t)) throw new Error('table inconnue : ' + t); }
  rows(sql, p) {
    const st = this.db.prepare(sql);
    try { if (p) st.bind(p); const out = []; while (st.step()) out.push(st.getAsObject()); return out; } finally { st.free(); }
  }
  dec(r) { const o = JSON.parse(r.data); o.id = r.id; if (r.saison !== null && o.saison === undefined) o.saison = r.saison; o.updated_at = r.updated_at; return o; }

  list(t, { saison } = {}) {
    this.chk(t);
    return (saison ? this.rows(`SELECT * FROM ${t} WHERE saison = ?`, [saison]) : this.rows(`SELECT * FROM ${t}`)).map(r => this.dec(r));
  }
  get(t, id) { this.chk(t); const r = this.rows(`SELECT * FROM ${t} WHERE id = ?`, [id])[0]; return r ? this.dec(r) : null; }
  count(t, saison) { this.chk(t); return this.rows(`SELECT COUNT(*) n FROM ${t}${saison ? ' WHERE saison = ?' : ''}`, saison ? [saison] : undefined)[0].n; }

  put(t, o) {
    const id = o.id || uuid(), d = Object.assign({}, o); delete d.id; delete d.updated_at;
    this.db.run(`INSERT INTO ${t} (id, saison, data, updated_at) VALUES (?,?,?,?) ON CONFLICT(id) DO UPDATE SET saison=excluded.saison, data=excluded.data, updated_at=excluded.updated_at`,
      [id, o.saison || null, JSON.stringify(d), now()]);
    return id;
  }
  save(t, o) { this.chk(t); const cur = o.id ? this.get(t, o.id) : null; const id = this.put(t, Object.assign({}, cur || {}, o)); this.later(); return this.get(t, id); }
  remove(t, id) { this.chk(t); this.db.run(`DELETE FROM ${t} WHERE id = ?`, [id]); this.later(); return true; }

  /* Remplace, dans une transaction, les documents d'une saison qui satisfont garder === false (ex. même source d'import) */
  remplacer(t, saison, docs, aRemplacer = () => true) {
    this.chk(t);
    this.db.run('BEGIN');
    try {
      for (const o of this.list(t, { saison })) if (aRemplacer(o)) this.db.run(`DELETE FROM ${t} WHERE id = ?`, [o.id]);
      for (const o of docs) this.put(t, Object.assign({ saison }, o));
      this.db.run('COMMIT');
    } catch (e) { this.db.run('ROLLBACK'); throw e; }
    this.later();
  }

  saisons() {
    const L = new Set();
    for (const t of ['commandes', 'personnes']) for (const r of this.rows(`SELECT DISTINCT saison FROM ${t} WHERE saison IS NOT NULL`)) L.add(r.saison);
    return [...L].sort().reverse();
  }
  supprimerSaison(saison) {
    this.db.run('BEGIN');
    try { for (const t of ['commandes', 'personnes', 'inscriptions', 'annotations']) this.db.run(`DELETE FROM ${t} WHERE saison = ?`, [saison]); this.db.run('COMMIT'); }
    catch (e) { this.db.run('ROLLBACK'); throw e; }
    this.later();
  }

  getParam(k, d = null) { const o = this.get('params', k); return o ? o.valeur : d; }
  setParam(k, v) { this.save('params', { id: k, valeur: v }); return v; }

  later() { this.dirty = true; clearTimeout(this.timer); this.timer = setTimeout(() => this.flush(), 800); }
  flush() {
    clearTimeout(this.timer); this.timer = null;
    if (!this.db) return;
    const buf = Buffer.from(this.db.export());
    fs.mkdirSync(path.dirname(this.file), { recursive: true });
    const tmp = this.file + '.tmp';
    fs.writeFileSync(tmp, buf);
    try { if (fs.existsSync(this.file)) fs.copyFileSync(this.file, this.file + '.bak'); } catch (e) {}
    fs.renameSync(tmp, this.file);
    this.dirty = false;
  }
  exportBuffer() { return Buffer.from(this.db.export()); }
}

module.exports = { Store, TABLES, uuid };
