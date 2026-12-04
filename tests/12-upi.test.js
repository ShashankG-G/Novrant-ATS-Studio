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
  return { app, base, client, signup, mails, close: () => app.close() };
}
const DAY = 86400000; const pad = (n) => String(n).padStart(12, '0'); let seq = 100000000000; const utr = () => pad(++seq);
describe('manual UPI payments (1-year access, owner approves from an emailed link)', () => {
  let h; before(async () => { h = await boot({ ADMIN_EMAILS: 'boss@example.com' }); }); after(() => h.close());
  const ownerLink = (utrNo) => { const m = [...h.mails].reverse().find((x) => x.to === 'boss@example.com' && x.text.includes(utrNo)); assert.ok(m, 'owner was emailed'); return m; };
  const tokenOf = (m) => Object.fromEntries(new URL(m.text.match(/https?:\/\/\S+/)[0]).searchParams);
  test('defaults: Novrantai@kotak, Rs 2199, 365 days; the pay link carries id and amount; needs a login', async () => {
    assert.equal((await h.client().get('/api/billing/upi')).status, 401); assert.equal((await h.client().get('/api/config')).json.upiEnabled, true);
    const c = h.client(); await h.signup(c, 'u1@example.com'); const d = (await c.get('/api/billing/upi')).json; assert.equal(d.upiId, 'Novrantai@kotak'); assert.equal(d.amountInr, 2199); assert.equal(d.validityDays, 365); assert.equal(d.canPay, true);
    assert.match(d.qr, /^data:image\/svg\+xml;base64,/); assert.match(Buffer.from(d.qr.split(',')[1], 'base64').toString(), /^<svg/);
    assert.match(d.link, /^upi:\/\/pay\?pa=Novrantai%40kotak&pn=Novrant%20AI&am=2199\.00&cu=INR&tn=Novrant%20NV[0-9A-F]{6}$/);
  });
  test('submit needs a payer name and a valid UTR, allows one pending, refuses a reused UTR, unlocks nothing by itself', async () => {
    const a = h.client(); await h.signup(a, 'u2@example.com'); const b = h.client(); await h.signup(b, 'u3@example.com'); const good = utr();
    assert.equal((await a.post('/api/billing/upi/submit', { utr: good })).status, 400, 'name required'); assert.equal((await a.post('/api/billing/upi/submit', { name: 'A', utr: good })).status, 400);
    for (const bad of ['', '123', 'abc def', "12345678901'; DROP TABLE users;--", 'x'.repeat(40)]) assert.equal((await a.post('/api/billing/upi/submit', { name: 'Asha Rao', utr: bad })).status, 400, bad);
    assert.equal((await a.post('/api/billing/upi/submit', { name: 'Asha Rao', utr: good })).status, 200); assert.equal((await a.get('/api/billing/upi')).json.status, 'pending');
    assert.equal((await a.post('/api/billing/upi/submit', { name: 'Asha Rao', utr: utr() })).status, 409, 'second pending'); assert.equal((await b.post('/api/billing/upi/submit', { name: 'Bo', utr: good })).status, 409, 'reused UTR');
    assert.equal((await a.get('/api/templates')).json.paid, false);
  });
  test('the owner gets an email with name, account, UTR, amount and a signed link; the page shows the details without changing anything', async () => {
    const u = h.client(); await h.signup(u, 'payer@example.com'); const n = utr(); await u.post('/api/billing/upi/submit', { name: 'Priya Nair', utr: n });
    const m = ownerLink(n); assert.match(m.subject, /Rs 2199.*Priya Nair/); for (const need of ['Priya Nair', 'payer@example.com', n, 'Rs 2199', 'NV']) assert.ok(m.text.includes(need), need);
    const t = tokenOf(m); const r = await fetch(h.base + '/api/upi/review?' + new URLSearchParams(t)); assert.equal(r.status, 200); const d = await r.json(); assert.equal(d.payer, 'Priya Nair'); assert.equal(d.utr, n); assert.equal(d.status, 'pending');
    assert.equal((await u.get('/api/templates')).json.paid, false, 'opening the link decides nothing'); assert.equal((await fetch(h.base + '/upi-confirm?' + new URLSearchParams(t))).status, 200);
  });
  test('YES approves once: access for 365 days, customer emailed; a second click or a late NO changes nothing', async () => {
    const u = h.client(); await h.signup(u, 'buyer2@example.com'); const n = utr(); await u.post('/api/billing/upi/submit', { name: 'Ravi K', utr: n }); const t = tokenOf(ownerLink(n));
    const post = (b) => fetch(h.base + '/api/upi/review', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(b) });
    const r = await post({ ...t, action: 'approve' }); assert.equal(r.status, 200); assert.equal((await r.json()).status, 'approved');
    const me = (await u.get('/api/me')).json.user; assert.equal(me.paid, true); const left = (me.paidUntil - Date.now()) / DAY; assert.ok(left > 364.9 && left < 365.1, 'about a year: ' + left);
    assert.ok(h.mails.some((x) => x.to === 'buyer2@example.com' && /active/.test(x.subject)), 'customer told'); assert.equal((await u.get('/api/templates')).json.paid, true);
    assert.equal((await post({ ...t, action: 'reject' })).status, 409); assert.equal((await post({ ...t, action: 'approve' })).status, 409); assert.equal((await u.get('/api/me')).json.user.paid, true);
  });
  test('forged, tampered, swapped, expired or action-less links are refused', async () => {
    const u = h.client(); await h.signup(u, 'victim@example.com'); const n = utr(); await u.post('/api/billing/upi/submit', { name: 'Vic', utr: n }); const t = tokenOf(ownerLink(n));
    const post = (b) => fetch(h.base + '/api/upi/review', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(b) });
    for (const bad of [{ ...t, sig: 'a'.repeat(64) }, { ...t, sig: t.sig.slice(0, 63) }, { ...t, exp: String(Number(t.exp) + 1) }, { ...t, exp: String(Date.now() - 1000) }, { ...t, id: 'b'.repeat(32) }, { id: t.id, exp: t.exp }, { ...t, sig: undefined }]) { assert.equal((await post({ ...bad, action: 'approve' })).status, 403, JSON.stringify(bad).slice(0, 60)); }
    assert.equal((await post({ ...t, action: 'drop' })).status, 403); assert.equal((await fetch(h.base + '/api/upi/review?id=' + t.id)).status, 403); assert.equal((await u.get('/api/templates')).json.paid, false);
    const other = tokenOf(ownerLink(n)); const u2 = h.client(); await h.signup(u2, 'victim2@example.com'); const n2 = utr(); await u2.post('/api/billing/upi/submit', { name: 'V2', utr: n2 });
    assert.equal((await post({ id: tokenOf(ownerLink(n2)).id, exp: other.exp, sig: other.sig, action: 'approve' })).status, 403, 'a token cannot be moved to another request');
  });
  test('NO leaves the account free and tells the customer', async () => {
    const u = h.client(); await h.signup(u, 'liar@example.com'); const n = utr(); await u.post('/api/billing/upi/submit', { name: 'Liar', utr: n }); const t = tokenOf(ownerLink(n));
    assert.equal((await fetch(h.base + '/api/upi/review', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ ...t, action: 'reject' }) })).status, 200);
    assert.equal((await u.get('/api/templates')).json.paid, false); assert.equal((await u.get('/api/billing/upi')).json.status, 'rejected'); assert.ok(h.mails.some((x) => x.to === 'liar@example.com' && /could not match/.test(x.subject)));
  });
  test('after one year access ends by itself; renewal opens only in the last 30 days and adds a full year on top', async () => {
    const u = h.client(); await h.signup(u, 'year@example.com'); const n = utr(); await u.post('/api/billing/upi/submit', { name: 'Yr', utr: n });
    await fetch(h.base + '/api/upi/review', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ ...tokenOf(ownerLink(n)), action: 'approve' }) }); assert.equal((await u.get('/api/me')).json.user.paid, true);
    assert.equal((await u.post('/api/billing/upi/submit', { name: 'Yr', utr: utr() })).status, 409, 'cannot pay again with 364 days left');
    const row = () => h.app.store.get("SELECT paid_until FROM users WHERE email_norm = 'year@example.com'"); await h.app.store.run("UPDATE users SET paid_until = ? WHERE email_norm = 'year@example.com'", [Date.now() + 10 * DAY]); const before = (await row()).paid_until;
    const n2 = utr(); assert.equal((await u.post('/api/billing/upi/submit', { name: 'Yr', utr: n2 })).status, 200, 'renewal window'); await fetch(h.base + '/api/upi/review', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ ...tokenOf(ownerLink(n2)), action: 'approve' }) });
    const after = (await row()).paid_until; assert.ok(Math.abs(after - (before + 365 * DAY)) < 5000, 'extends from the old end date, no days lost');
    await h.app.store.run("UPDATE users SET paid_until = ? WHERE email_norm = 'year@example.com'", [Date.now() - 1000]); const me = (await u.get('/api/me')).json.user; assert.equal(me.paid, false, 'expired'); assert.equal(me.trialAvailable, false); assert.equal((await u.get('/api/templates')).json.paid, false);
    const run = await u.post('/api/analyze', { fileName: 'r.docx', fileB64: DOCX, company: 'NVIDIA', role: 'Data Engineer', jd: JD, template: 'executive-indigo' }); assert.equal(run.status, 402, 'back behind the paywall');
    assert.equal((await u.post('/api/billing/upi/submit', { name: 'Yr', utr: utr() })).status, 200, 'can pay again after expiry');
  });
  test('/admin: only the owner sees requests, can decide there too; ordinary users get 404; revenue is shown in rupees', async () => {
    const c = h.client(); await h.signup(c, 'u4@example.com'); assert.equal((await c.get('/api/admin/upi')).status, 404); assert.equal((await c.post('/api/admin/upi/decide', { id: 'a'.repeat(32), action: 'approve' })).status, 404); assert.equal((await h.client().get('/api/admin/upi')).status, 401);
    const u = h.client(); await h.signup(u, 'adm-buyer@example.com'); await u.post('/api/billing/upi/submit', { name: 'Adm Buyer', utr: utr() }); const boss = h.client(); await h.signup(boss, 'boss@example.com');
    const list = (await boss.get('/api/admin/upi')).json; const r = list.requests.find((x) => x.email === 'adm-buyer@example.com'); assert.equal(r.payer, 'Adm Buyer'); assert.equal((await boss.post('/api/admin/upi/decide', { id: r.id, action: 'approve' })).status, 200);
    const st = (await boss.get('/api/admin/stats')).json.totals; assert.ok(st.revenueInr >= 2199 * 3, 'INR revenue counted'); assert.ok(st.upiCustomers >= 3); assert.equal(st.revenueUsd, 0, 'UPI customers are not counted at the USD price');
  });
  test('UPI is off with an invalid UPI_ID, and the UPI_ID / amount can be overridden', async () => {
    const x = await boot({ UPI_ID: 'not an id' }); const c = x.client(); await x.signup(c, 'q@example.com'); assert.equal((await c.get('/api/billing/upi')).json.enabled, false); assert.equal((await c.post('/api/billing/upi/submit', { name: 'Q Q', utr: '123456789012' })).status, 503); await x.close();
    const y = await boot({ UPI_ID: 'shop@okicici', UPI_AMOUNT_INR: '999' }); const d = y.client(); await y.signup(d, 'q2@example.com'); const j = (await d.get('/api/billing/upi')).json; assert.equal(j.upiId, 'shop@okicici'); assert.equal(j.amountInr, 999); await y.close();
  });
});
