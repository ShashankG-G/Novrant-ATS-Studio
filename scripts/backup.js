'use strict';
/** Plan B: export the database to one gzipped JSON file (optionally AES-256-GCM encrypted with BACKUP_KEY).
 *  Usage:  DATABASE_URL=... BACKUP_KEY=long-passphrase node scripts/backup.js [out-file]   (without DATABASE_URL it reads the local SQLite file) */
const fs = require('fs'); const zlib = require('zlib'); const crypto = require('crypto'); const path = require('path');
const { createStore } = require('../app/auth/store');
const TABLES = ['users', 'upi_requests', 'runs', 'run_stats', 'look_changes', 'stripe_events']; // sessions and email codes are deliberately left out: they are short-lived
const MAGIC = Buffer.from('NVBK1');
function seal(buf, key) { const salt = crypto.randomBytes(16), iv = crypto.randomBytes(12); const k = crypto.scryptSync(key, salt, 32); const c = crypto.createCipheriv('aes-256-gcm', k, iv); const enc = Buffer.concat([c.update(buf), c.final()]); return Buffer.concat([MAGIC, salt, iv, c.getAuthTag(), enc]); }
function unseal(buf, key) { if (!buf.subarray(0, 5).equals(MAGIC)) throw new Error('not an encrypted Novrant backup'); const salt = buf.subarray(5, 21), iv = buf.subarray(21, 33), tag = buf.subarray(33, 49); const d = crypto.createDecipheriv('aes-256-gcm', crypto.scryptSync(key, salt, 32), iv); d.setAuthTag(tag); return Buffer.concat([d.update(buf.subarray(49)), d.final()]); }
async function dump(store) { const out = { format: 'novrant-backup-1', createdAt: Date.now(), tables: {} }; for (const t of TABLES) out.tables[t] = await store.all(`SELECT * FROM ${t}`); return out; }
const pack = (data, key) => { const gz = zlib.gzipSync(Buffer.from(JSON.stringify(data))); return key ? seal(gz, key) : gz; };
const unpack = (buf, key) => JSON.parse(zlib.gunzipSync(buf.subarray(0, 5).equals(MAGIC) ? unseal(buf, key) : buf).toString());
async function restore(store, data) { if (!data || data.format !== 'novrant-backup-1') throw new Error('not a Novrant backup'); let n = 0; for (const t of TABLES) for (const row of data.tables[t] || []) { const cols = Object.keys(row); const r = await store.run(`INSERT INTO ${t} (${cols.join(',')}) VALUES (${cols.map(() => '?').join(',')}) ON CONFLICT DO NOTHING`, cols.map((c) => row[c])); n += r.changes; } return n; } // existing rows are never overwritten
module.exports = { TABLES, dump, pack, unpack, restore };
if (require.main === module) (async () => {
  const store = await createStore({ databaseUrl: process.env.DATABASE_URL, sqliteFile: process.env.SQLITE_FILE });
  const key = process.env.BACKUP_KEY || ''; if (!key) console.error('WARNING: BACKUP_KEY is not set, so this file is NOT encrypted. It contains emails and password hashes: keep it private.');
  const out = process.argv[2] || `novrant-backup-${new Date().toISOString().slice(0, 10)}.json.gz${key ? '.enc' : ''}`; fs.writeFileSync(path.resolve(out), pack(await dump(store), key), { mode: 0o600 });
  console.log('Backup written to', path.resolve(out)); await store.close();
})().catch((e) => { console.error('Backup failed:', e.message); process.exit(1); });
