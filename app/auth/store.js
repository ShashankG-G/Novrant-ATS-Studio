'use strict';
/** Tiny async SQL layer. Postgres when DATABASE_URL (or an injected pool) is given, otherwise node:sqlite (dev/tests).
 *  SQL is written once with `?` placeholders and kept portable between both engines. */
const path = require('path');
const SCHEMA = [
  `CREATE TABLE IF NOT EXISTS users (
    id TEXT PRIMARY KEY, email TEXT NOT NULL, email_norm TEXT NOT NULL UNIQUE, name TEXT,
    pw_hash TEXT, google_sub TEXT UNIQUE, email_verified INTEGER NOT NULL DEFAULT 0,
    created_at BIGINT NOT NULL, signup_ip TEXT,
    paid_at BIGINT, paid_until BIGINT, stripe_payment_intent TEXT,
    trial_state TEXT NOT NULL DEFAULT 'unused', trial_reserved_at BIGINT, trial_used_at BIGINT,
    failed_logins INTEGER NOT NULL DEFAULT 0, locked_until BIGINT NOT NULL DEFAULT 0)`,
  `CREATE TABLE IF NOT EXISTS sessions (
    id_hash TEXT PRIMARY KEY, user_id TEXT NOT NULL, created_at BIGINT NOT NULL, expires_at BIGINT NOT NULL, ip TEXT, ua TEXT)`,
  `CREATE INDEX IF NOT EXISTS sessions_user ON sessions (user_id)`,
  `CREATE TABLE IF NOT EXISTS codes (
    id TEXT PRIMARY KEY, email_norm TEXT NOT NULL, purpose TEXT NOT NULL, code_hash TEXT NOT NULL, pw_hash TEXT, name TEXT,
    expires_at BIGINT NOT NULL, attempts INTEGER NOT NULL DEFAULT 0, used INTEGER NOT NULL DEFAULT 0, created_at BIGINT NOT NULL, ip TEXT)`,
  `CREATE INDEX IF NOT EXISTS codes_email ON codes (email_norm, purpose)`,
  `CREATE TABLE IF NOT EXISTS stripe_events (id TEXT PRIMARY KEY, type TEXT, created_at BIGINT NOT NULL)`,
  `CREATE TABLE IF NOT EXISTS runs (id TEXT PRIMARY KEY, user_id TEXT NOT NULL, mode TEXT NOT NULL, created_at BIGINT NOT NULL, status TEXT NOT NULL)`,
  `CREATE INDEX IF NOT EXISTS runs_user ON runs (user_id, created_at)`,
  `CREATE TABLE IF NOT EXISTS run_stats (run_id TEXT PRIMARY KEY, user_id TEXT NOT NULL, created_at BIGINT NOT NULL, company TEXT, ats TEXT, template TEXT, country TEXT, photo INTEGER NOT NULL DEFAULT 0, readiness REAL, fidelity REAL)`,
  `CREATE TABLE IF NOT EXISTS upi_requests (id TEXT PRIMARY KEY, user_id TEXT NOT NULL, payer_name TEXT, utr TEXT NOT NULL UNIQUE, amount_inr INTEGER NOT NULL, status TEXT NOT NULL, created_at BIGINT NOT NULL, decided_at BIGINT, decided_by TEXT)`,
  `CREATE INDEX IF NOT EXISTS upi_user ON upi_requests (user_id, created_at)`,
  `CREATE TABLE IF NOT EXISTS rate_windows (name TEXT NOT NULL, win BIGINT NOT NULL, count INTEGER NOT NULL DEFAULT 0, PRIMARY KEY (name, win))`, // sitewide circuit breakers (app/auth/globalguard.js); not keyed by IP
  `CREATE TABLE IF NOT EXISTS look_changes (id TEXT PRIMARY KEY, user_id TEXT NOT NULL, created_at BIGINT NOT NULL, template TEXT, country TEXT, photo INTEGER NOT NULL DEFAULT 0)`,
];
const toPg = (sql) => { let i = 0; return sql.replace(/\?/g, () => '$' + (++i)); };

async function createStore({ databaseUrl, pool, sqliteFile } = {}) {
  let impl;
  if (pool || databaseUrl) {
    const pg = require('pg'); pg.types.setTypeParser(20, (v) => parseInt(v, 10)); // BIGINT -> number
    const p = pool || new pg.Pool({ connectionString: databaseUrl, max: 8, ssl: /sslmode=disable|localhost|127\.0\.0\.1/.test(databaseUrl || '') ? false : { rejectUnauthorized: process.env.PG_SSL_STRICT === '1' } });
    impl = { kind: 'postgres',
      run: async (sql, a = []) => { const r = await p.query(toPg(sql), a); return { changes: r.rowCount || 0 }; },
      get: async (sql, a = []) => (await p.query(toPg(sql), a)).rows[0],
      all: async (sql, a = []) => (await p.query(toPg(sql), a)).rows,
      close: async () => { if (!pool) await p.end(); } };
  } else {
    const { DatabaseSync } = require('node:sqlite'); const file = sqliteFile || ':memory:';
    if (file !== ':memory:') require('fs').mkdirSync(path.dirname(file), { recursive: true });
    const db = new DatabaseSync(file); db.exec('PRAGMA journal_mode=WAL; PRAGMA busy_timeout=5000; PRAGMA foreign_keys=ON;');
    impl = { kind: 'sqlite',
      run: async (sql, a = []) => ({ changes: Number(db.prepare(sql).run(...a).changes) }),
      get: async (sql, a = []) => db.prepare(sql).get(...a),
      all: async (sql, a = []) => db.prepare(sql).all(...a),
      close: async () => db.close() };
  }
  for (const s of SCHEMA) await impl.run(s);
  for (const m of ['ALTER TABLE users ADD COLUMN paid_until BIGINT', 'ALTER TABLE upi_requests ADD COLUMN payer_name TEXT', 'ALTER TABLE users ADD COLUMN addons_until BIGINT', "ALTER TABLE upi_requests ADD COLUMN kind TEXT NOT NULL DEFAULT 'plan'"]) { try { await impl.run(m); } catch { /* column already there */ } } // upgrades for databases created by an earlier version
  return impl;
}
module.exports = { createStore };
