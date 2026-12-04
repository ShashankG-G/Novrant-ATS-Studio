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
const bk = require('../scripts/backup');
describe('plan B: kill switches, backup / restore, security.txt', () => {
  test('DISABLE_SIGNUPS blocks new accounts but existing users can still sign in; DISABLE_ANALYSIS pauses runs', async () => {
    const h = await boot({}); const old = h.client(); await h.signup(old, 'old@example.com'); await h.close();
    const g = await boot({ DISABLE_SIGNUPS: '1', DISABLE_ANALYSIS: '1' }); const c = g.client(); const r = await c.post('/api/auth/signup', { email: 'new@example.com', password: PW, name: 'N' }); assert.equal(r.status, 503); assert.match(r.json.error, /paused/);
    assert.equal((await c.post('/api/auth/verify', { email: 'new@example.com', code: '123456' })).status, 503); await g.close();
    const k = await boot({ DISABLE_ANALYSIS: '1' }); const u = k.client(); await k.signup(u, 'a@example.com'); const run = await u.post('/api/analyze', { fileName: 'r.docx', fileB64: DOCX, company: 'NVIDIA', role: 'Data Engineer', jd: JD }); assert.equal(run.status, 503); assert.equal((await u.post('/api/render', {})).status, 503); await k.close();
  });
  test('Google sign-in for a brand-new person is also paused by DISABLE_SIGNUPS', async () => {
    const mails = []; const app = await createApp({ env: { NODE_ENV: 'test', DISABLE_SIGNUPS: '1', GOOGLE_CLIENT_ID: 'x' }, store: await createStore(), outRoot: fs.mkdtempSync(path.join(os.tmpdir(), 'nv-g-')), mailer: { configured: true, send: async (m) => mails.push(m) }, googleVerify: async () => ({ sub: 's1', email: 'fresh@example.com', name: 'F' }) });
    await new Promise((r) => app.server.listen(0, '127.0.0.1', r)); const res = await fetch(`http://127.0.0.1:${app.server.address().port}/api/auth/google`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ credential: 'tok' }) }); assert.equal(res.status, 503); await app.close();
  });
  test('backup then restore into a fresh database brings every account, payment and request back; wrong key and tampering are rejected', async () => {
    const h = await boot({ ADMIN_EMAILS: 'boss@example.com' }); const u = h.client(); await h.signup(u, 'keep@example.com'); await u.post('/api/billing/upi/submit', { name: 'Keep Me', utr: '777788889999' });
    await h.app.store.run("UPDATE users SET paid_at = ?, paid_until = ? WHERE email_norm = 'keep@example.com'", [Date.now(), Date.now() + 365 * 86400000]);
    const data = await bk.dump(h.app.store); assert.ok(data.tables.users.length >= 1); const key = 'a-long-backup-passphrase'; const file = bk.pack(data, key); assert.ok(!file.includes('keep@example.com'), 'encrypted file hides emails');
    assert.throws(() => bk.unpack(file, 'wrong-passphrase')); const bad = Buffer.from(file); bad[bad.length - 5] ^= 1; assert.throws(() => bk.unpack(bad, key)); assert.throws(() => bk.unpack(file, ''));
    const fresh = await createStore(); const n = await bk.restore(fresh, bk.unpack(file, key)); assert.ok(n >= 2);
    const row = await fresh.get("SELECT paid_at, paid_until FROM users WHERE email_norm = 'keep@example.com'"); assert.ok(row.paid_at && row.paid_until); assert.equal((await fresh.get("SELECT payer_name FROM upi_requests WHERE utr = '777788889999'")).payer_name, 'Keep Me');
    assert.equal(await bk.restore(fresh, bk.unpack(file, key)), 0, 'running it twice changes nothing'); assert.equal(bk.unpack(bk.pack(data, ''), '').format, 'novrant-backup-1'); assert.ok(!JSON.stringify(data).includes('"id_hash"'), 'sessions are not exported'); await h.close();
  });
  test('/.well-known/security.txt is served', async () => {
    const h = await boot({}); const r = await fetch(h.base + '/.well-known/security.txt'); assert.equal(r.status, 200); assert.match(await r.text(), /^Contact: mailto:/m); await h.close();
  });
});
describe('origins', () => {
  test('PUBLIC_URL, its www twin and ALLOWED_ORIGINS may post; anything else gets 403', async () => {
    const h = await boot({ PUBLIC_URL: 'https://novrantatsstudio.com', ALLOWED_ORIGINS: 'https://novrant-ats-studio-main-a193352.kuberns.cloud, http://evil.example' });
    const post = (origin) => fetch(h.base + '/api/auth/login', { method: 'POST', headers: { 'content-type': 'application/json', origin }, body: JSON.stringify({ email: 'x@example.com', password: 'wrong-pass-1' }) }).then((r) => r.status);
    for (const ok of ['https://novrantatsstudio.com', 'https://www.novrantatsstudio.com', 'https://novrant-ats-studio-main-a193352.kuberns.cloud']) assert.equal(await post(ok), 401, ok);
    for (const bad of ['https://evil.example', 'http://novrantatsstudio.com', 'https://novrantatsstudio.com.evil.example', 'http://evil.example', 'null']) assert.equal(await post(bad), 403, bad); await h.close();
  });
});
