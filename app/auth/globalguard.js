'use strict';
/**
 * Sitewide circuit breakers that do NOT depend on the caller's IP address.
 *
 * Every other limiter in this app (per-IP signup cap, per-IP login throttle, the 5-accounts-
 * per-day trial cap) is keyed off ip(req), which trusts X-Forwarded-For when TRUST_PROXY=1.
 * That is correct ONLY if the real reverse proxy in front of this app always overwrites or
 * strips a client-supplied X-Forwarded-For before forwarding the request. If it instead passes
 * the header through untouched, a caller can put a different IP on every request and every
 * per-IP limit above becomes meaningless -- unlimited free trials, unlimited verification
 * codes, unlimited login attempts bucketed one-per-fake-IP.
 *
 * These counters are the backstop for that case. They are keyed by a FIXED name, never by
 * anything the caller controls, so no header can rotate them away. They are also stored in
 * the database (not the in-memory per-process limiter), so they hold across a restart and
 * across multiple app instances, which an in-memory Map does not.
 *
 * They are coarse on purpose: a safety net for the whole site, not a precise per-user limit.
 * A small race under heavy concurrency is acceptable here (see allow()).
 */
async function allow(store, now, name, max, windowMs) {
  const win = Math.floor(now / windowMs);
  try {
    await store.run('INSERT INTO rate_windows (name, win, count) VALUES (?, ?, 1)', [name, win]);
    if (Math.random() < 0.02) { try { await store.run('DELETE FROM rate_windows WHERE win < ?', [win - 3]); } catch { /* best-effort cleanup */ } }
    return true;
  } catch { /* row already exists for this window: fall through to a check-then-increment */ }
  const row = await store.get('SELECT count FROM rate_windows WHERE name = ? AND win = ?', [name, win]);
  if (row && row.count >= max) return false;
  await store.run('UPDATE rate_windows SET count = count + 1 WHERE name = ? AND win = ?', [name, win]);
  return true;
}
module.exports = { allow };
