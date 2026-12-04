'use strict';
/** CEO analytics. Aggregates only: no resume content ever reaches this module. Portable SQL (SQLite + Postgres). */
const DAY = 86400000;
const n = (v) => Number(v || 0);
const dayKey = (ms) => new Date(ms).toISOString().slice(0, 10);
function series(rows, from, days, field = 'created_at') {
  const m = new Map(); for (const r of rows) { const k = dayKey(n(r[field])); m.set(k, (m.get(k) || 0) + 1); }
  const out = []; for (let i = days - 1; i >= 0; i--) { const k = dayKey(from - i * DAY); out.push({ day: k, n: m.get(k) || 0 }); } return out;
}
const top = (rows, key, limit = 8) => { const m = new Map(); for (const r of rows) { const k = (r[key] == null || r[key] === '') ? '(none)' : String(r[key]); m.set(k, (m.get(k) || 0) + 1); } return [...m].sort((a, b) => b[1] - a[1]).slice(0, limit).map(([name, count]) => ({ name, count })); };
const mask = (e) => { const [u, d] = String(e).split('@'); return u.length <= 2 ? u[0] + '*@' + d : u.slice(0, 2) + '***@' + d; };

async function stats(store, { now = Date.now(), priceCents = 2499, days = 30, freeEmails = new Set() } = {}) {
  const since = now - days * DAY; const week = now - 7 * DAY;
  const users = await store.all('SELECT id, email, name, email_verified, created_at, paid_at, paid_until, trial_state, google_sub FROM users ORDER BY created_at DESC');
  const runs = await store.all('SELECT id, user_id, mode, created_at, status FROM runs');
  const rs = await store.all('SELECT * FROM run_stats'); const looks = await store.all('SELECT * FROM look_changes');
  const upiRows = await store.all("SELECT user_id, amount_inr FROM upi_requests WHERE status = 'approved'"); const upiUsers = new Set(upiRows.map((r) => r.user_id)); const revenueInr = upiRows.reduce((t, r) => t + n(r.amount_inr), 0); // UPI is counted in rupees, free/unlimited accounts earn nothing
  const verified = users.filter((u) => n(u.email_verified)); const paid = users.filter((u) => u.paid_at); const done = runs.filter((r) => r.status === 'done'); const failed = runs.filter((r) => r.status === 'failed');
  const ranUsers = new Set(done.map((r) => r.user_id)); const activeWeek = new Set(runs.filter((r) => n(r.created_at) > week).map((r) => r.user_id));
  const avg = (a, k) => { const v = a.map((x) => x[k]).filter((x) => x != null).map(Number); return v.length ? Math.round(v.reduce((s, x) => s + x, 0) / v.length * 10) / 10 : null; };
  return {
    generatedAt: now, windowDays: days, priceUsd: priceCents / 100,
    totals: { users: users.length, verified: verified.length, google: users.filter((u) => u.google_sub).length, ranAnalysis: ranUsers.size, paid: paid.length, analyses: done.length, failedAnalyses: failed.length, lookChanges: looks.length,
      conversionPct: verified.length ? Math.round(paid.length / verified.length * 1000) / 10 : 0, trialToPaidPct: ranUsers.size ? Math.round(paid.filter((u) => ranUsers.has(u.id)).length / ranUsers.size * 1000) / 10 : 0,
      failureRatePct: runs.length ? Math.round(failed.length / runs.length * 1000) / 10 : 0, revenueUsd: Math.round(paid.filter((u) => !upiUsers.has(u.id) && !freeEmails.has(String(u.email).toLowerCase())).length * priceCents) / 100, revenueInr, upiCustomers: upiUsers.size, expiringSoon: paid.filter((u) => u.paid_until && n(u.paid_until) < now + 30 * DAY).length, activeUsers7d: activeWeek.size,
      signups24h: users.filter((u) => n(u.created_at) > now - DAY).length, signups7d: users.filter((u) => n(u.created_at) > week).length, analyses7d: done.filter((r) => n(r.created_at) > week).length, paid7d: paid.filter((u) => n(u.paid_at) > week).length },
    funnel: [{ step: 'Signed up', n: users.length }, { step: 'Verified email', n: verified.length }, { step: 'Ran an analysis', n: ranUsers.size }, { step: 'Paid', n: paid.length }],
    signupsByDay: series(users, now, days), analysesByDay: series(done, now, days), paymentsByDay: series(paid, now, days, 'paid_at'),
    quality: { avgReadiness: avg(rs, 'readiness'), avgAtsReadQuality: avg(rs, 'fidelity'), withPhotoPct: rs.length ? Math.round(rs.filter((r) => n(r.photo)).length / rs.length * 100) : 0 },
    topTemplates: top([...rs, ...looks], 'template'), topCountries: top([...rs, ...looks], 'country'), topAts: top(rs, 'ats'), topCompanies: top(rs, 'company', 10),
    recentUsers: users.slice(0, 25).map((u) => ({ email: mask(u.email), name: u.name || '', verified: !!n(u.email_verified), via: u.google_sub ? 'Google' : 'Email', signedUp: n(u.created_at), status: u.paid_at ? 'Paid' : (u.trial_state === 'used' ? 'Trial used' : 'New') })),
    note: 'Revenue is paid accounts x price, recorded from signed Stripe webhooks. Emails are partly masked. Resume content is never stored in these tables.',
  };
}
module.exports = { stats, mask };
