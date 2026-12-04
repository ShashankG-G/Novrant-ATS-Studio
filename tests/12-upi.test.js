'use strict';
const { test, describe, before, after } = require('node:test'); const assert = require('node:assert/strict');
const fs = require('fs'); const path = require('path'); const os = require('os');
const { createApp } = require('../app/server'); const { createStore } = require('../app/auth/store'); const svc = require('../app/service'); const admin = require('../app/admin');
const DOCX = fs.readFileSync(path.join(__dirname, 'fixtures/generated/clean.docx')).toString('base64'); const PW = 'Correct-Horse-9';
const JD = 'We need a data engineer with Python, SQL and Spark experience to build pipelines and dashboards for analytics teams.';
async function boot(env = {}) {
  const mails = []; const out = fs.mkdtempSync(path.join(os.tmpdir(), 'nv-t9-')); const app = await createApp({ env: { NODE_ENV: 'test', TRUST_PROXY: '1', ...env }, store: await createStore(), outRoot: out, mailer: { configured: true, send: async (m) => { mails.push(m); } }, analyzeFn: svc.run });
  await new Promise((r) => app.server.listen(0, '127.0.0.1', r)); const base = `http://127.0.0.1:${app.server.address().port}`; let ipN = 0;
  const client = () => { let cookie = ''; const ip = `10.9.${Math.floor(++ipN / 250)}.${ipN % 250}`; const c = { async call(method, p, body) { const res = await fetch(base + p, { method, headers: { 'content-type': 'application/json', 'x-forwarded-for': ip, ...(cookie ? { cookie } : {}) }, body: body === undefined ? undefined : JSON.stringify(body) }); const sc = res.headers.getSetCookie ? res.headers.getSetCookie() : []; if (sc.length) cookie = sc.map((x) => x.split(';')[0]).join('; '); const text = await res.text(); let json = null; try { json = JSON.parse(text); } catch (e) { /* */ } return { status: res.status, json, text }; }, post: (p, b) => c.call('POST', p, b), get: (p) => c.call('GET', p) }; return c; };
  const signup = async (c, email) => { await c.post('/api/auth/signup', { email, password: PW, name: 'T' }); const code = [...mails].reverse().find((m) => m.to.toLowerCase() === email.toLowerCase()).text.match(/code is (\d{6})/)[1]; const v = await c.post('/api/auth/verify', { email, code }); assert.equal(v.status, 200); return v.json.user; };
  return { app, base, client, signup, close: () => app.close() };
}
describe('manual UPI payments', () => {
  let h; before(async () => { h = await boot({ UPI_ID: 'novrant@okhdfcbank', UPI_AMOUNT_INR: '2099', ADMIN_EMAILS: 'boss@example.com' }); }); after(() => h.close());
  test('UPI details need a login, and the pay link carries the exact id and amount', async () => {
    assert.equal((await h.client().get('/api/billing/upi')).status, 401); assert.equal((await h.client().get('/api/config')).json.upiEnabled, true);
    const c = h.client(); await h.signup(c, 'u1@example.com'); const d = (await c.get('/api/billing/upi')).json; assert.equal(d.enabled, true); assert.equal(d.amountInr, 2099); assert.match(d.link, /^upi:\/\/pay\?pa=novrant%40okhdfcbank&pn=Novrant%20AI&am=2099\.00&cu=INR&tn=Novrant%20NV[0-9A-F]{6}$/); assert.match(d.ref, /^NV[0-9A-F]{6}$/);
  });
  test('submit validates the UTR, allows one pending request, and refuses a reused UTR', async () => {
    const a = h.client(); await h.signup(a, 'u2@example.com'); const b = h.client(); await h.signup(b, 'u3@example.com');
    for (const bad of ['', '123', 'abc def', "12345678901'; DROP TABLE users;--", 'x'.repeat(40)]) assert.equal((await a.post('/api/billing/upi/submit', { utr: bad })).status, 400, bad);
    assert.equal((await a.post('/api/billing/upi/submit', { utr: '4123 4567 8901' })).status, 200); assert.equal((await a.get('/api/billing/upi')).json.status, 'pending');
    assert.equal((await a.post('/api/billing/upi/submit', { utr: '999999999999' })).status, 409, 'second pending'); assert.equal((await b.post('/api/billing/upi/submit', { utr: '412345678901' })).status, 409, 'reused UTR');
    assert.equal((await a.get('/api/billing/upi')).json.paid, false); assert.equal((await a.get('/api/templates')).json.paid, false, 'submitting alone unlocks nothing');
  });
  test('ordinary users cannot see or decide requests (404), anonymous gets 401', async () => {
    const c = h.client(); await h.signup(c, 'u4@example.com'); assert.equal((await c.get('/api/admin/upi')).status, 404); assert.equal((await c.post('/api/admin/upi/decide', { id: 'a'.repeat(32), action: 'approve' })).status, 404); assert.equal((await h.client().get('/api/admin/upi')).status, 401);
  });
  test('admin approves: the user becomes paid; reject keeps them free; a second decision is refused', async () => {
    const u = h.client(); await h.signup(u, 'buyer2@example.com'); await u.post('/api/billing/upi/submit', { utr: '555555555555' }); const w = h.client(); await h.signup(w, 'liar@example.com'); await w.post('/api/billing/upi/submit', { utr: '666666666666' });
    const boss = h.client(); await h.signup(boss, 'boss@example.com'); const list = (await boss.get('/api/admin/upi')).json; assert.equal(list.enabled, true); const ru = list.requests.find((x) => x.email === 'buyer2@example.com'), rw = list.requests.find((x) => x.email === 'liar@example.com'); assert.ok(ru && rw);
    assert.equal((await boss.post('/api/admin/upi/decide', { id: ru.id, action: 'approve' })).status, 200); assert.equal((await boss.post('/api/admin/upi/decide', { id: rw.id, action: 'reject' })).status, 200);
    assert.equal((await u.get('/api/templates')).json.paid, true); assert.equal((await u.get('/api/billing/upi')).json.paid, true); assert.equal((await w.get('/api/templates')).json.paid, false); assert.equal((await w.get('/api/billing/upi')).json.status, 'rejected');
    assert.equal((await boss.post('/api/admin/upi/decide', { id: ru.id, action: 'reject' })).status, 409, 'already decided'); assert.equal((await u.get('/api/templates')).json.paid, true, 'a late reject never revokes');
    assert.equal((await boss.post('/api/admin/upi/decide', { id: 'zz', action: 'approve' })).status, 400); assert.equal((await boss.post('/api/admin/upi/decide', { id: ru.id, action: 'drop' })).status, 400);
  });
  test('UPI is off without a valid UPI_ID', async () => {
    for (const env of [{}, { UPI_ID: 'not an id' }, { UPI_ID: 'a@b' }]) { const x = await boot(env); const c = x.client(); await x.signup(c, 'q@example.com'); assert.equal((await c.get('/api/billing/upi')).json.enabled, false, JSON.stringify(env)); assert.equal((await c.post('/api/billing/upi/submit', { utr: '123456789012' })).status, 503); await x.close(); }
  });
});
