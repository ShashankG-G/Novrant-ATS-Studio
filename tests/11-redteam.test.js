'use strict';
const { test, describe, before, after } = require('node:test'); const assert = require('node:assert/strict');
const fs = require('fs'); const path = require('path'); const os = require('os');
const { createApp } = require('../app/server'); const { createStore } = require('../app/auth/store'); const svc = require('../app/service'); const admin = require('../app/admin');
const DOCX = fs.readFileSync(path.join(__dirname, 'fixtures/generated/clean.docx')).toString('base64'); const PW = 'Correct-Horse-9';
const JD = 'We need a data engineer with Python, SQL and Spark experience to build pipelines and dashboards for analytics teams.';
async function boot(env = {}) {
  const mails = []; const out = fs.mkdtempSync(path.join(os.tmpdir(), 'nv-t9-')); const app = await createApp({ env: { NODE_ENV: 'test', TRUST_PROXY: '1', ...env }, store: await createStore(), outRoot: out, mailer: { configured: true, send: async (m) => { mails.push(m); } }, analyzeFn: svc.run });
  await new Promise((r) => app.server.listen(0, '127.0.0.1', r)); const base = `http://127.0.0.1:${app.server.address().port}`; let ipN = 0;
  const client = () => { let cookie = ''; const ip = `10.9.${Math.floor(++ipN / 250)}.${ipN % 250}`; const c = { async call(method, p, body) { const res = await fetch(base + p, { method, headers: { 'content-type': 'application/json', 'x-forwarded-for': ip, ...(cookie ? { cookie } : {}) }, body: body === undefined ? undefined : JSON.stringify(body) }); const sc = res.headers.getSetCookie ? res.headers.getSetCookie() : []; if (sc.length) cookie = sc.map((x) => x.split(';')[0]).join('; '); const text = await res.text(); let json = null; try { json = JSON.parse(text); } catch (e) { /* */ } return { status: res.status, json, text }; }, get cookie() { return cookie; }, post: (p, b) => c.call('POST', p, b), get: (p) => c.call('GET', p) }; return c; };
  const signup = async (c, email) => { await c.post('/api/auth/signup', { email, password: PW, name: 'T' }); const code = [...mails].reverse().find((m) => m.to.toLowerCase() === email.toLowerCase()).text.match(/code is (\d{6})/)[1]; const v = await c.post('/api/auth/verify', { email, code }); assert.equal(v.status, 200); return v.json.user; };
  return { app, base, client, signup, close: () => app.close() };
}
describe('red-team regressions', () => {
  let h; before(async () => { h = await boot({ ADMIN_EMAILS: 'boss@corp.example', UNLIMITED_EMAILS: 'vip@corp.example' }); }); after(() => h.close());
  test('malformed cookies never cause a 500', async () => {
    for (const c of ['sid=%', '__Host-sid=%E0%A4%A', 'a=%zz; b=%', '%=%']) { const r = await fetch(h.base + '/api/me', { headers: { cookie: c } }); assert.equal(r.status, 200, c); assert.equal((await r.json()).user, null); const s = await fetch(h.base + '/', { headers: { cookie: c } }); assert.equal(s.status, 200); }
  });
  test('a +alias of an admin or unlimited address does NOT inherit those rights', async () => {
    const a = h.client(); const ua = await h.signup(a, 'boss+evil@corp.example'); assert.equal(ua.isAdmin, false); assert.equal((await a.get('/api/admin/stats')).status, 404);
    const v = h.client(); const uv = await h.signup(v, 'vip+x@corp.example'); assert.equal(uv.paid, false);
    const h2 = await boot({ ADMIN_EMAILS: 'boss@corp.example', UNLIMITED_EMAILS: 'vip@corp.example' }); // the genuine addresses still work
    assert.equal((await h2.signup(h2.client(), 'boss@corp.example')).isAdmin, true); assert.equal((await h2.signup(h2.client(), 'vip@corp.example')).paid, true); await h2.close();
  });
  test('parallel password guesses are counted atomically and the lock message equals the normal failure (no enumeration)', async () => {
    await h.signup(h.client(), 'race@example.com'); const rs = await Promise.all(Array.from({ length: 9 }, (_, i) => h.client().post('/api/auth/login', { email: 'race@example.com', password: 'Bad-guess-' + i })));
    assert.ok(rs.every((r) => r.status === 401)); const row = await h.app.store.get('SELECT failed_logins, locked_until FROM users WHERE email_norm = ?', ['race@example.com']); assert.ok(row.locked_until > Date.now() || row.failed_logins >= 8, 'counter saw the parallel guesses');
    const locked = await h.client().post('/api/auth/login', { email: 'race@example.com', password: PW }); const unknown = await h.client().post('/api/auth/login', { email: 'ghost@example.com', password: PW }); assert.equal(locked.json.error, unknown.json.error);
  });
  test('one user cannot hold more than 3 progress streams open', async () => {
    const c = h.client(); await h.signup(c, 'sse@example.com'); const ctl = []; let ok = 0, denied = 0;
    for (let i = 0; i < 8; i++) { const ac = new AbortController(); ctl.push(ac); const r = await fetch(h.base + '/api/progress?id=stream0000' + i, { headers: { cookie: c.cookie }, signal: ac.signal }); if (r.status === 200) ok++; else denied++; }
    ctl.forEach((a) => a.abort()); assert.equal(ok, 3); assert.equal(denied, 5);
  });
  test('a database error while recording a Stripe event is retried, not silently dropped as a duplicate', async () => {
    const crypto = require('crypto'); const secret = 'whsec_test'; const h2 = await boot({ STRIPE_WEBHOOK_SECRET: secret, STRIPE_SECRET_KEY: 'sk_test_x' });
    const real = h2.app.store.run; h2.app.store.run = async (sql, a) => { if (/INSERT INTO stripe_events/.test(sql)) throw new Error('connection reset'); return real(sql, a); };
    const body = JSON.stringify({ id: 'evt_1', type: 'checkout.session.completed', data: { object: {} } }); const t = Math.floor(Date.now() / 1000); const sig = crypto.createHmac('sha256', secret).update(`${t}.${body}`).digest('hex');
    const r = await fetch(h2.base + '/api/stripe/webhook', { method: 'POST', headers: { 'content-type': 'application/json', 'stripe-signature': `t=${t},v1=${sig}` }, body }); assert.equal(r.status, 500); await h2.close();
  });
  test('responses carry cross-origin-resource-policy and sessions are capped at 10 per account', async () => {
    const r = await fetch(h.base + '/'); assert.equal(r.headers.get('cross-origin-resource-policy'), 'same-origin');
    await h.signup(h.client(), 'many@example.com'); for (let i = 0; i < 14; i++) await h.client().post('/api/auth/login', { email: 'many@example.com', password: PW });
    const n = (await h.app.store.get("SELECT COUNT(*) AS n FROM sessions s JOIN users u ON u.id = s.user_id WHERE u.email_norm = 'many@example.com'")).n; assert.ok(n <= 10, 'sessions ' + n);
  });
});
