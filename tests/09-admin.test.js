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
describe('CEO admin dashboard', () => {
  let h; before(async () => { h = await boot({ ADMIN_EMAILS: 'Boss@Example.com' }); }); after(() => h.close());
  test('anonymous: 401; ordinary user: 404 (page does not reveal the API exists); admin flag is false', async () => {
    assert.equal((await h.client().get('/api/admin/stats')).status, 401); const c = h.client(); const u = await h.signup(c, 'user1@example.com');
    assert.equal(u.isAdmin, false); assert.equal((await c.get('/api/admin/stats')).status, 404); assert.equal((await c.post('/api/admin/stats', {})).status, 404);
  });
  test('the listed email becomes admin after verifying it (case-insensitive) and sees real numbers', async () => {
    const u1 = h.client(); await h.signup(u1, 'buyer@example.com'); const run = await u1.post('/api/analyze', { fileName: 'r.docx', fileB64: DOCX, company: 'NVIDIA', role: 'Data Engineer', jd: JD, template: 'modern-indigo' }); assert.equal(run.status, 200);
    await h.app.store.run('UPDATE users SET paid_at = ? WHERE email_norm = ?', [Date.now(), 'buyer@example.com']);
    const c = h.client(); const me = await h.signup(c, 'boss@example.com'); assert.equal(me.isAdmin, true); assert.equal((await c.get('/api/me')).json.user.isAdmin, true);
    const r = await c.get('/api/admin/stats'); assert.equal(r.status, 200); const d = r.json; const t = d.totals;
    assert.equal(t.users, 3); assert.equal(t.verified, 3); assert.equal(t.paid, 1); assert.equal(t.analyses, 1); assert.equal(t.ranAnalysis, 1); assert.equal(t.revenueUsd, 24.99); assert.equal(t.conversionPct, 33.3);
    assert.equal(d.funnel.map((x) => x.n).join(), '3,3,1,1'); assert.equal(d.signupsByDay.length, 30); assert.equal(d.signupsByDay.reduce((s, x) => s + x.n, 0), 3);
    assert.equal(d.topTemplates[0].name, 'modern-indigo'); assert.equal(d.topCompanies[0].name, 'NVIDIA'); assert.equal(d.topCountries[0].name, 'standard');
    assert.ok(d.recentUsers.every((x) => /\*\*\*@/.test(x.email)), 'emails masked'); assert.ok(!/pw_hash|scrypt|code_hash|id_hash|@example\.com"/.test(r.text.replace(/\*\*\*@example\.com/g, '')), 'no secrets or raw emails');
  });
  test('look changes are counted', async () => {
    const u = h.client(); await h.signup(u, 'looks@example.com'); const run = (await u.post('/api/analyze', { fileName: 'r.docx', fileB64: DOCX, company: 'ACME', role: 'Data Engineer', jd: JD })).json.files.docx.split('/')[0];
    assert.equal((await u.post('/api/render', { run, template: 'banner-teal' })).status, 200); const c = h.client(); await h.signup(c, 'boss@example.com').catch(() => {}); const lg = await c.post('/api/auth/login', { email: 'boss@example.com', password: PW }); assert.equal(lg.status, 200);
    const d = (await c.get('/api/admin/stats')).json; assert.equal(d.totals.lookChanges, 1); assert.ok(d.topTemplates.some((x) => x.name === 'banner-teal'));
  });
  test('an unverified record with the admin email is not an admin', async () => {
    await h.app.store.run('UPDATE users SET email_verified = 0 WHERE email_norm = ?', ['boss@example.com']); const c = h.client(); const lg = await c.post('/api/auth/login', { email: 'boss@example.com', password: PW });
    if (lg.status === 200) assert.equal((await c.get('/api/admin/stats')).status, 404); await h.app.store.run('UPDATE users SET email_verified = 1 WHERE email_norm = ?', ['boss@example.com']);
  });
  test('the /admin page is public HTML with no data in it, noindex, and nothing is exposed under other paths', async () => {
    const r = await fetch(h.base + '/admin'); assert.equal(r.status, 200); const html = await r.text(); assert.match(html, /noindex/); assert.ok(!/@example\.com|revenue/i.test(html)); assert.equal((await fetch(h.base + '/admin.js')).status, 200);
  });
  test('stats helper masks emails', () => { assert.equal(admin.mask('shashank@gmail.com'), 'sh***@gmail.com'); assert.equal(admin.mask('ab@x.io'), 'a*@x.io'); });
});
describe('no ADMIN_EMAILS configured: nobody is an admin', () => {
  test('even a user called admin gets 404', async () => { const h = await boot({}); const c = h.client(); const u = await h.signup(c, 'admin@example.com'); assert.equal(u.isAdmin, false); assert.equal((await c.get('/api/admin/stats')).status, 404); await h.close(); });
});
