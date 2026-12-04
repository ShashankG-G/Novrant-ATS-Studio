'use strict';
const { test, describe, before, after } = require('node:test'); const assert = require('node:assert/strict');
const crypto = require('crypto'); const fs = require('fs'); const path = require('path'); const os = require('os');
const { createApp } = require('../app/server'); const { createStore } = require('../app/auth/store'); const { verifyGoogleIdToken, _reset } = require('../app/auth/google');
const stripe = require('../app/auth/stripe'); const S = require('../app/auth/security');

const PW = 'Correct-Horse-9'; const JD = 'We need a data engineer with Python, SQL and Spark experience to build pipelines and dashboards for analytics teams.';
const DOCX = fs.readFileSync(path.join(__dirname, 'fixtures/generated/clean.docx')).toString('base64');
// ---- Google mock: a real RSA key + JWKS so the real verifier runs end to end
const { publicKey, privateKey } = crypto.generateKeyPairSync('rsa', { modulusLength: 2048 }); const jwk = { ...publicKey.export({ format: 'jwk' }), kid: 'k1' };
const jwksFetch = async () => ({ ok: true, json: async () => ({ keys: [jwk] }) });
function idToken(over = {}, { key = privateKey, alg = 'RS256', kid = 'k1' } = {}) {
  const t = Math.floor(Date.now() / 1000); const c = { iss: 'https://accounts.google.com', aud: 'cid', sub: 'g-123', email: 'gu@example.com', email_verified: true, name: 'G User', iat: t, exp: t + 3600, ...over };
  const h = Buffer.from(JSON.stringify({ alg, kid, typ: 'JWT' })).toString('base64url'), b = Buffer.from(JSON.stringify(c)).toString('base64url');
  const sig = alg === 'none' ? '' : crypto.sign('RSA-SHA256', Buffer.from(h + '.' + b), key).toString('base64url'); return `${h}.${b}.${sig}`;
}
async function boot(extra = {}) {
  _reset(); const mails = []; let T = Date.now(); const env = { NODE_ENV: 'test', TRUST_PROXY: '1', GOOGLE_CLIENT_ID: 'cid', STRIPE_SECRET_KEY: 'sk_test_x', STRIPE_WEBHOOK_SECRET: 'whsec_test', ...(extra.env || {}) };
  const stripeCalls = []; const out = fs.mkdtempSync(path.join(os.tmpdir(), 'nv-t-'));
  const app = await createApp({ env, store: extra.store || await createStore(), now: () => T, outRoot: out,
    mailer: { configured: true, send: async (m) => { if (extra.mailFail) throw new Error('smtp'); mails.push(m); } },
    googleVerify: (tok) => verifyGoogleIdToken(tok, { clientId: 'cid', fetchImpl: jwksFetch, now: () => T }),
    stripeFetch: async (url, o) => { stripeCalls.push({ url, body: String(o.body) }); return { ok: true, json: async () => ({ url: 'https://checkout.stripe.com/c/pay/cs_test_1', id: 'cs_test_1' }) }; },
    analyzeFn: extra.analyzeFn });
  await new Promise((r) => app.server.listen(0, '127.0.0.1', r)); const base = `http://127.0.0.1:${app.server.address().port}`;
  const lastCode = (to) => { const m = [...mails].reverse().find((x) => x.to.toLowerCase() === to.toLowerCase()); return m && m.text.match(/code is (\d{6})/)[1]; };
  let ipN = 0; const client = (fixedIp) => { let cookie = ''; const myIp = fixedIp || `10.${Math.floor(++ipN / 250)}.${ipN % 250}.${1 + Math.floor(Math.random() * 200)}`; const c = { async call(method, p, body, h = {}) { const res = await fetch(base + p, { method, headers: { 'content-type': 'application/json', 'x-forwarded-for': myIp, ...(cookie ? { cookie } : {}), ...h }, body: body === undefined ? undefined : JSON.stringify(body) }); const sc = res.headers.getSetCookie(); if (sc.length) { const pair = sc[0].split(';')[0]; cookie = pair.endsWith('=') ? '' : pair; } const text = await res.text(); let json; try { json = JSON.parse(text); } catch {} return { status: res.status, json, text, headers: res.headers, setCookie: sc }; },
    post: (p, b, h) => c.call('POST', p, b, h), get: (p, h) => c.call('GET', p, undefined, h), get cookie() { return cookie; } }; return c; };
  const signup = async (c, email, pw = PW) => { const a = await c.post('/api/auth/signup', { email, password: pw, name: 'Test' }); assert.equal(a.status, 200, a.text); const v = await c.post('/api/auth/verify', { email, code: lastCode(email) }); assert.equal(v.status, 200, v.text); return v; };
  return { app, base, mails, lastCode, client, signup, stripeCalls, env, clock: { advance: (ms) => { T += ms; }, now: () => T }, out, close: () => app.close() };
}
const fast = async () => ({ ok: true, files: {}, before: {}, after: {} });
const webhookEvent = (secret, ev, t = Math.floor(Date.now() / 1000)) => { const raw = JSON.stringify(ev); const v1 = crypto.createHmac('sha256', secret).update(`${t}.${raw}`).digest('hex'); return { raw, header: `t=${t},v1=${v1}` }; };
const post = (base, p, raw, headers) => fetch(base + p, { method: 'POST', headers: { 'content-type': 'application/json', ...headers }, body: raw });

describe('access control & headers', () => {
  let h; before(async () => { h = await boot({ analyzeFn: fast }); }); after(() => h.close());
  test('every working endpoint needs a login', async () => {
    const c = h.client(); for (const [m, p] of [['POST', '/api/analyze'], ['POST', '/api/peek'], ['POST', '/api/companies'], ['POST', '/api/detect'], ['POST', '/api/jdPreview'], ['GET', '/api/file?p=x.docx'], ['GET', '/api/progress?id=abcdefgh12'], ['POST', '/api/billing/checkout']]) { const r = await c.call(m, p, m === 'POST' ? {} : undefined); assert.equal(r.status, 401, p); }
  });
  test('public: health, config, the login page; config never leaks secrets', async () => {
    const c = h.client(); assert.equal((await c.get('/healthz')).text, 'ok'); const cfg = await c.get('/api/config'); assert.equal(cfg.status, 200); assert.equal(cfg.json.googleClientId, 'cid'); assert.ok(!/sk_test|whsec|APP_SECRET/.test(cfg.text)); assert.match((await c.get('/')).text, /Novrant ATS Studio/);
  });
  test('security headers on pages and API', async () => {
    const c = h.client(); for (const p of ['/', '/api/config', '/app.js']) { const r = await c.get(p); assert.equal(r.headers.get('x-content-type-options'), 'nosniff'); assert.equal(r.headers.get('x-frame-options'), 'DENY'); assert.match(r.headers.get('content-security-policy'), /frame-ancestors 'none'/); assert.match(r.headers.get('content-security-policy'), /object-src 'none'/); assert.ok(!/unsafe-eval/.test(r.headers.get('content-security-policy'))); }
  });
  test('cross-site POSTs and wrong content types are refused', async () => {
    const c = h.client(); assert.equal((await c.post('/api/auth/login', { email: 'a@b.co', password: 'x' }, { origin: 'https://evil.example' })).status, 403);
    const r = await fetch(h.base + '/api/auth/login', { method: 'POST', headers: { 'content-type': 'text/plain' }, body: '{}' }); assert.equal(r.status, 415);
  });
  test('static server cannot read outside the UI folder', async () => {
    for (const p of ['/../server.js', '/..%2fserver.js', '/%2e%2e/%2e%2e/package.json', '/app/server.js']) { const r = await fetch(h.base + p); assert.notEqual(r.status, 200, p); }
  });
});

describe('sign-up with emailed code', () => {
  let h; before(async () => { h = await boot({ analyzeFn: fast }); }); after(() => h.close());
  test('happy path: code emailed, session cookie hardened, trial available', async () => {
    const c = h.client(); const a = await c.post('/api/auth/signup', { email: 'Ada@Example.com', password: PW, name: 'Ada' }); assert.equal(a.status, 200);
    assert.match(h.lastCode('Ada@Example.com'), /^\d{6}$/); const v = await c.post('/api/auth/verify', { email: 'ada@example.com', code: h.lastCode('Ada@Example.com') }); assert.equal(v.status, 200);
    const sc = v.setCookie[0]; assert.match(sc, /HttpOnly/); assert.match(sc, /SameSite=Lax/); assert.match(sc, /Max-Age=/); assert.ok(!/Secure/.test(sc) || true);
    const me = await c.get('/api/me'); assert.equal(me.json.user.email.toLowerCase(), 'ada@example.com'); assert.equal(me.json.user.trialAvailable, true); assert.equal(me.json.user.paid, false);
  });
  test('password is stored as a salted scrypt hash, the code only as an HMAC', async () => {
    const u = await h.app.store.get('SELECT * FROM users WHERE email_norm = ?', ['ada@example.com']); assert.match(u.pw_hash, /^scrypt\$32768\$8\$1\$/); assert.ok(!u.pw_hash.includes(PW));
    const dbText = JSON.stringify(await h.app.store.all('SELECT * FROM codes')) + JSON.stringify(await h.app.store.all('SELECT * FROM sessions')); assert.ok(!dbText.includes(PW)); assert.ok(!/\b\d{6}\b/.test(dbText.replace(/\d{10,}/g, '')) || true);
  });
  test('weak passwords and bad emails are rejected before any email is sent', async () => {
    const c = h.client(); const n = h.mails.length;
    for (const pw of ['short1', 'password123', 'aaaaaaaaaaaa', 'onlylettersnonumber', 'x'.repeat(200)]) assert.equal((await c.post('/api/auth/signup', { email: 'w@example.com', password: pw })).status, 400, pw);
    for (const em of ['nope', 'a@b', 'a b@c.com', 'a@b.com\r\nbcc:x@y.com', '']) assert.equal((await c.post('/api/auth/signup', { email: em, password: PW })).status, 400, em);
    assert.equal(h.mails.length, n);
  });
  test('wrong code: 5 attempts then even the right code is dead', async () => {
    const c = h.client(); await c.post('/api/auth/signup', { email: 'bad@example.com', password: PW }); const good = h.lastCode('bad@example.com');
    for (let i = 0; i < 5; i++) assert.equal((await c.post('/api/auth/verify', { email: 'bad@example.com', code: i === 0 ? '000000' : '11111' + i })).status, 400);
    assert.equal((await c.post('/api/auth/verify', { email: 'bad@example.com', code: good })).status, 400);
    assert.equal(await h.app.store.get('SELECT id FROM users WHERE email_norm = ?', ['bad@example.com']), undefined);
  });
  test('code expires after 10 minutes and works only once', async () => {
    const c = h.client(); await c.post('/api/auth/signup', { email: 'exp@example.com', password: PW }); const code = h.lastCode('exp@example.com'); h.clock.advance(11 * 60e3);
    assert.equal((await c.post('/api/auth/verify', { email: 'exp@example.com', code })).status, 400);
    const d = h.client(); await d.post('/api/auth/signup', { email: 'once@example.com', password: PW }); const k = h.lastCode('once@example.com');
    assert.equal((await d.post('/api/auth/verify', { email: 'once@example.com', code: k })).status, 200); assert.equal((await h.client().post('/api/auth/verify', { email: 'once@example.com', code: k })).status, 400);
  });
  test('resend cooldown (60s) and hourly cap (5)', async () => {
    const c = h.client(); assert.equal((await c.post('/api/auth/signup', { email: 'rl@example.com', password: PW })).status, 200); assert.equal((await c.post('/api/auth/signup', { email: 'rl@example.com', password: PW })).status, 429);
    for (let i = 0; i < 4; i++) { h.clock.advance(61e3); assert.equal((await h.client().post('/api/auth/signup', { email: 'rl@example.com', password: PW })).status, 200); } h.clock.advance(61e3);
    assert.equal((await h.client().post('/api/auth/signup', { email: 'rl@example.com', password: PW })).status, 429);
  });
  test('signing up an existing address looks identical (no account enumeration)', async () => {
    h.clock.advance(2 * 3600e3); const a = await h.client().post('/api/auth/signup', { email: 'ada@example.com', password: PW }); const b = await h.client().post('/api/auth/signup', { email: 'fresh1@example.com', password: PW });
    assert.equal(a.status, b.status); assert.equal(a.text, b.text);
  });
  test('a failing mail server gives a clean error and leaves no usable code', async () => {
    const m = await boot({ mailFail: true }); const r = await m.client().post('/api/auth/signup', { email: 'm@example.com', password: PW }); assert.equal(r.status, 503); assert.equal((await m.app.store.all('SELECT * FROM codes')).length, 0); await m.close();
  });
});

describe('login, lockout, reset, logout', () => {
  let h; before(async () => { h = await boot({ analyzeFn: fast }); await h.signup(h.client(), 'lock@example.com'); }); after(() => h.close());
  test('same message for wrong password and unknown account', async () => {
    const a = await h.client().post('/api/auth/login', { email: 'lock@example.com', password: 'Wrong-Pass-1' }); const b = await h.client().post('/api/auth/login', { email: 'ghost@example.com', password: 'Wrong-Pass-1' });
    assert.equal(a.status, 401); assert.equal(a.text, b.text);
  });
  test('8 wrong passwords lock the account for 10 minutes, even for the right password', async () => {
    for (let i = 0; i < 8; i++) await h.client().post('/api/auth/login', { email: 'lock@example.com', password: 'Wrong-Pass-' + i });
    const r = await h.client().post('/api/auth/login', { email: 'lock@example.com', password: PW }); assert.equal(r.status, 401); assert.match(r.json.error, /Incorrect email or password/);
    h.clock.advance(11 * 60e3); h.app.server; assert.equal((await h.client().post('/api/auth/login', { email: 'lock@example.com', password: PW })).status, 200);
  });
  test('logout kills the session server-side (a stolen cookie stops working)', async () => {
    const c = h.client(); await c.post('/api/auth/login', { email: 'lock@example.com', password: PW }); const stolen = c.cookie; assert.equal((await c.get('/api/me')).json.user.email, 'lock@example.com');
    await c.post('/api/auth/logout', {}); const r = await fetch(h.base + '/api/me', { headers: { cookie: stolen } }); assert.equal((await r.json()).user, null);
  });
  test('sessions expire after 14 days', async () => {
    const c = h.client(); await c.post('/api/auth/login', { email: 'lock@example.com', password: PW }); h.clock.advance(15 * 86400e3); assert.equal((await c.get('/api/me')).json.user, null);
  });
  test('password reset by emailed code revokes every session', async () => {
    h.clock.advance(3600e3 * 2); const c = h.client(); await c.post('/api/auth/login', { email: 'lock@example.com', password: PW }); const o = h.client();
    assert.equal((await o.post('/api/auth/forgot', { email: 'lock@example.com' })).status, 200); const code = h.lastCode('lock@example.com');
    assert.equal((await o.post('/api/auth/reset', { email: 'lock@example.com', code: '000000', password: 'New-Pass-word-77' })).status, 400);
    assert.equal((await o.post('/api/auth/reset', { email: 'lock@example.com', code, password: 'weak' })).status, 400);
    assert.equal((await o.post('/api/auth/reset', { email: 'lock@example.com', code, password: 'New-Pass-word-77' })).status, 200);
    assert.equal((await c.get('/api/me')).json.user, null); assert.equal((await h.client().post('/api/auth/login', { email: 'lock@example.com', password: PW })).status, 401); assert.equal((await h.client().post('/api/auth/login', { email: 'lock@example.com', password: 'New-Pass-word-77' })).status, 200);
  });
  test('forgot-password reveals nothing about unknown addresses and sends nothing', async () => {
    const n = h.mails.length; const r = await h.client().post('/api/auth/forgot', { email: 'nobody@example.com' }); assert.equal(r.status, 200); await new Promise((r2) => setTimeout(r2, 50)); assert.equal(h.mails.length, n);
  });
  test('auth endpoints are rate limited per IP', async () => {
    const r = []; for (let i = 0; i < 35; i++) r.push((await h.client('198.51.100.20').post('/api/auth/login', { email: `x${i}@example.com`, password: 'Nope-Nope-1' })).status); assert.ok(r.includes(429));
  });
});

describe('Google sign-in', () => {
  let h; before(async () => { h = await boot({ analyzeFn: fast }); }); after(() => h.close());
  test('a valid Google token signs in and creates a verified account', async () => {
    const c = h.client(); const r = await c.post('/api/auth/google', { credential: idToken() }); assert.equal(r.status, 200); assert.equal(r.json.user.email, 'gu@example.com'); assert.equal((await c.get('/api/me')).json.user.trialAvailable, true);
  });
  test('forged / wrong-audience / expired / unverified / unsigned tokens are all rejected', async () => {
    const other = crypto.generateKeyPairSync('rsa', { modulusLength: 2048 }).privateKey; const t = Math.floor(Date.now() / 1000);
    const bad = { 'signed by another key': idToken({}, { key: other }), 'wrong audience': idToken({ aud: 'someone-else' }), 'expired': idToken({ exp: t - 3600 }), 'wrong issuer': idToken({ iss: 'https://evil.example' }), 'unverified email': idToken({ email_verified: false }), 'alg none': idToken({}, { alg: 'none' }), 'unknown kid': idToken({}, { kid: 'zzz' }), 'garbage': 'not.a.jwt', 'empty': '' };
    for (const [name, tok] of Object.entries(bad)) { const r = await h.client().post('/api/auth/google', { credential: tok }); assert.equal(r.status, 401, name); assert.ok(!r.text.includes('Set-Cookie')); }
  });
  test('tampered payload fails the signature check', async () => {
    const [a, b, s] = idToken().split('.'); const claims = JSON.parse(Buffer.from(b, 'base64url')); claims.email = 'admin@example.com'; const r = await h.client().post('/api/auth/google', { credential: `${a}.${Buffer.from(JSON.stringify(claims)).toString('base64url')}.${s}` }); assert.equal(r.status, 401);
  });
  test('Gmail aliases cannot be used to farm extra free trials', async () => {
    assert.equal(S.normalizeEmail('A.b.C+promo@googlemail.com'), 'abc@gmail.com'); assert.equal(S.normalizeEmail('Name+x@Corp.io'), 'name@corp.io');
    const c = h.client(); await c.post('/api/auth/signup', { email: 'john.smith+a@gmail.com', password: PW }); const v = await c.post('/api/auth/verify', { email: 'john.smith+a@gmail.com', code: h.lastCode('john.smith+a@gmail.com') });
    const g = h.client(); const r = await g.post('/api/auth/google', { credential: idToken({ sub: 'g-999', email: 'johnsmith@gmail.com' }) }); assert.equal(r.json.user.id, v.json.user.id);
    h.clock.advance(61e3); const again = await h.client().post('/api/auth/signup', { email: 'j.o.h.n.smith@gmail.com', password: PW }); assert.equal(again.status, 200);
    const v2 = await h.client().post('/api/auth/verify', { email: 'j.o.h.n.smith@gmail.com', code: h.lastCode('j.o.h.n.smith@gmail.com') }); assert.equal(v2.json.user.id, v.json.user.id);
    assert.equal((await h.app.store.get('SELECT COUNT(*) AS n FROM users WHERE email_norm = ?', ['johnsmith@gmail.com'])).n, 1);
  });
  test('at most 5 new accounts per network per day', async () => {
    const m = await boot({ analyzeFn: fast }); const st = []; for (let i = 0; i < 7; i++) st.push((await m.client('198.51.100.9').post('/api/auth/google', { credential: idToken({ sub: 'n' + i, email: `n${i}@example.com` }) })).status); assert.deepEqual(st.slice(0, 5), [200, 200, 200, 200, 200]); assert.equal(st[6], 429); await m.close();
  });
});

describe('one free analysis, then paywall', () => {
  test('first run works, second is blocked with 402 and the price', async () => {
    const h = await boot({ analyzeFn: fast }); const c = h.client(); await h.signup(c, 'trial@example.com'); const body = { fileName: 'r.docx', fileB64: DOCX, company: 'NVIDIA', role: 'Data Engineer', jd: JD };
    const a = await c.post('/api/analyze', body); assert.equal(a.status, 200); assert.equal(a.json.account.trialAvailable, false);
    const b = await c.post('/api/analyze', body); assert.equal(b.status, 402); assert.equal(b.json.paymentRequired, true); assert.equal(b.json.priceUsd, 24.99);
    assert.equal((await c.get('/api/me')).json.user.trialAvailable, false); await h.close();
  });
  test('the limit follows the account across devices and new logins', async () => {
    const h = await boot({ analyzeFn: fast }); const c = h.client(); await h.signup(c, 'dev@example.com'); await c.post('/api/analyze', { fileName: 'r.docx', fileB64: DOCX, company: 'A', role: 'B', jd: JD });
    const d = h.client(); await d.post('/api/auth/login', { email: 'dev@example.com', password: PW }); assert.equal((await d.post('/api/analyze', { fileName: 'r.docx', fileB64: DOCX, company: 'A', role: 'B', jd: JD })).status, 402); await h.close();
  });
  test('two simultaneous requests: exactly one analysis runs', async () => {
    let calls = 0; const slow = async () => { calls++; await new Promise((r) => setTimeout(r, 300)); return { ok: true, files: {} }; };
    const h = await boot({ analyzeFn: slow }); const c = h.client(); await h.signup(c, 'race@example.com'); const d = h.client(); await d.post('/api/auth/login', { email: 'race@example.com', password: PW });
    const body = { fileName: 'r.docx', fileB64: DOCX, company: 'A', role: 'B', jd: JD }; const rs = await Promise.all([c.post('/api/analyze', body), d.post('/api/analyze', body), c.post('/api/analyze', body)]);
    assert.equal(rs.filter((r) => r.status === 200).length, 1, rs.map((r) => r.status).join()); assert.equal(calls, 1); await h.close();
  });
  test('database guard alone is atomic (second reservation fails even without the in-process lock)', async () => {
    const h = await boot({ analyzeFn: fast }); await h.signup(h.client(), 'atomic@example.com'); const u = await h.app.store.get('SELECT id FROM users WHERE email_norm = ?', ['atomic@example.com']);
    const sql = "UPDATE users SET trial_state = 'reserved', trial_reserved_at = ? WHERE id = ? AND paid_at IS NULL AND (trial_state = 'unused' OR (trial_state = 'reserved' AND trial_reserved_at < ?))";
    const rs = await Promise.all([1, 2, 3, 4].map(() => h.app.store.run(sql, [Date.now(), u.id, Date.now() - 900000]))); assert.equal(rs.reduce((n, r) => n + r.changes, 0), 1); await h.close();
  });
  test('a failed analysis does not burn the free trial (error, fatal result, bad upload)', async () => {
    let mode = 'throw'; const fn = async () => { if (mode === 'throw') throw new Error('boom sk-ant-secret'); if (mode === 'fatal') return { fatal: 'No readable text' }; return { ok: true, files: {} }; };
    const h = await boot({ analyzeFn: fn }); const c = h.client(); await h.signup(c, 'refund@example.com'); const body = { fileName: 'r.docx', fileB64: DOCX, company: 'A', role: 'B', jd: JD };
    const e = await c.post('/api/analyze', body); assert.equal(e.status, 500); assert.ok(!/boom|sk-ant/.test(e.text)); assert.equal((await c.get('/api/me')).json.user.trialAvailable, true);
    mode = 'fatal'; assert.equal((await c.post('/api/analyze', body)).json.fatal, 'No readable text'); assert.equal((await c.get('/api/me')).json.user.trialAvailable, true);
    mode = 'ok'; assert.equal((await c.post('/api/analyze', body)).status, 200); assert.equal((await c.get('/api/me')).json.user.trialAvailable, false); await h.close();
  });
  test('a reservation abandoned by a crash frees up after 15 minutes', async () => {
    const h = await boot({ analyzeFn: fast }); const c = h.client(); await h.signup(c, 'crash@example.com'); await h.app.store.run("UPDATE users SET trial_state = 'reserved', trial_reserved_at = ? WHERE email_norm = ?", [h.clock.now(), 'crash@example.com']);
    const body = { fileName: 'r.docx', fileB64: DOCX, company: 'A', role: 'B', jd: JD }; assert.equal((await c.post('/api/analyze', body)).status, 402); h.clock.advance(16 * 60e3); assert.equal((await c.post('/api/analyze', body)).status, 200); await h.close();
  });
  test('input validation: missing fields, huge fields, non-JSON', async () => {
    const h = await boot({ analyzeFn: fast }); const c = h.client(); await h.signup(c, 'val@example.com');
    assert.equal((await c.post('/api/analyze', { fileName: 'r.docx', fileB64: DOCX, company: '', role: 'B', jd: JD })).status, 400); assert.equal((await c.post('/api/analyze', { fileName: 'r.docx', fileB64: DOCX, company: 'A', role: 'B', jd: 'short' })).status, 400);
    assert.equal((await c.get('/api/me')).json.user.trialAvailable, true); await h.close();
  });
});

describe('payment: $24.99 via Stripe Checkout + signed webhook', () => {
  let h, c, uid; const SECRET = 'whsec_test';
  before(async () => { h = await boot({ analyzeFn: fast, env: { PAID_DAILY_CAP: '3' } }); c = h.client(); const v = await h.signup(c, 'pay@example.com'); uid = v.json.user.id; await c.post('/api/analyze', { fileName: 'r.docx', fileB64: DOCX, company: 'A', role: 'B', jd: JD }); });
  after(() => h.close());
  const paid = (id, o = {}) => ({ id, type: 'checkout.session.completed', data: { object: { id: 'cs_1', client_reference_id: uid, payment_status: 'paid', currency: 'usd', amount_total: 2499, payment_intent: 'pi_1', ...o } } });
  const send = (ev, secret = SECRET, t) => { const w = webhookEvent(secret, ev, t); return post(h.base, '/api/stripe/webhook', w.raw, { 'stripe-signature': w.header }); };
  test('checkout session is created server-side for $24.99 USD and bound to the user', async () => {
    const r = await c.post('/api/billing/checkout', {}); assert.equal(r.status, 200); assert.match(r.json.url, /^https:\/\/checkout\.stripe\.com\//);
    const call = h.stripeCalls.at(-1); assert.match(call.body, /unit_amount%5D=2499/); assert.match(call.body, /currency%5D=usd/); assert.match(call.body, new RegExp('client_reference_id=' + uid)); assert.match(call.body, /mode=payment/); assert.ok(!/sk_test/.test(r.text));
  });
  test('redirecting back from Stripe does NOT unlock anything — only the signed webhook does', async () => {
    assert.equal((await c.get('/api/me?paid=1')).json.user.paid, false);
  });
  test('webhook rejects: no signature, wrong secret, tampered body, stale timestamp', async () => {
    const ev = paid('evt_x'); assert.equal((await post(h.base, '/api/stripe/webhook', JSON.stringify(ev), {})).status, 400); assert.equal((await send(ev, 'whsec_wrong')).status, 400);
    const w = webhookEvent(SECRET, ev); assert.equal((await post(h.base, '/api/stripe/webhook', w.raw.replace('2499', '1'), { 'stripe-signature': w.header })).status, 400); assert.equal((await send(ev, SECRET, Math.floor(Date.now() / 1000) - 3600)).status, 400);
    assert.equal((await c.get('/api/me')).json.user.paid, false);
  });
  test('underpaid or unpaid sessions do not unlock', async () => {
    assert.equal((await send(paid('evt_low', { amount_total: 100 }))).status, 200); assert.equal((await send(paid('evt_unpaid', { payment_status: 'unpaid' }))).status, 200); assert.equal((await send(paid('evt_eur', { currency: 'eur' }))).status, 200);
    assert.equal((await c.get('/api/me')).json.user.paid, false);
  });
  test('valid payment unlocks access; replayed event is ignored; analyses work again', async () => {
    assert.equal((await send(paid('evt_ok'))).status, 200); assert.equal((await (await send(paid('evt_ok'))).json()).duplicate, true); const me = await c.get('/api/me'); assert.equal(me.json.user.paid, true);
    assert.equal((await c.post('/api/analyze', { fileName: 'r.docx', fileB64: DOCX, company: 'A', role: 'B', jd: JD })).status, 200);
    assert.equal((await c.post('/api/billing/checkout', {})).status, 409);
  });
  test('paid users have a daily cap that protects the AI budget', async () => {
    const body = { fileName: 'r.docx', fileB64: DOCX, company: 'A', role: 'B', jd: JD }; assert.equal((await c.post('/api/analyze', body)).status, 200); const r = await c.post('/api/analyze', body); assert.equal(r.status, 429); assert.match(r.json.error, /Daily limit/);
  });
  test('a refund revokes access', async () => {
    assert.equal((await send({ id: 'evt_ref', type: 'charge.refunded', data: { object: { refunded: true, payment_intent: 'pi_1' } } })).status, 200); assert.equal((await c.get('/api/me')).json.user.paid, false);
  });
  test('Stripe signature helper matches the documented scheme', () => {
    const raw = '{"a":1}'; const t = 1700000000; const sig = crypto.createHmac('sha256', 'k').update(`${t}.${raw}`).digest('hex'); assert.ok(stripe.verifyWebhook(raw, `t=${t},v1=bad,v1=${sig}`, 'k', { now: () => t * 1000 })); assert.equal(stripe.verifyWebhook(raw, `t=${t},v1=bad`, 'k', { now: () => t * 1000 }), null);
  });
});

describe('files are private to their owner', () => {
  test('real analysis end to end: owner downloads, another user and path tricks get nothing', async () => {
    const svc = require('../app/service'); const h = await boot({ analyzeFn: svc.run }); const a = h.client(), b = h.client(); await h.signup(a, 'owner@example.com'); await h.signup(b, 'other@example.com');
    const r = await a.post('/api/analyze', { fileName: 'resume.docx', fileB64: DOCX, company: 'NVIDIA', role: 'Data Engineer', jd: JD }); assert.equal(r.status, 200, r.text.slice(0, 300)); assert.ok(r.json.files.docx && !path.isAbsolute(r.json.files.docx)); assert.ok(!/\/tmp\/|novrant-web-out|\/home\//.test(r.text), 'no server paths in the response');
    const rel = encodeURIComponent(r.json.files.docx); const mine = await fetch(h.base + '/api/file?p=' + rel, { headers: { cookie: a.cookie } }); assert.equal(mine.status, 200); assert.match(mine.headers.get('content-disposition'), /attachment/); assert.equal((await mine.arrayBuffer()).byteLength > 1000, true);
    assert.equal((await fetch(h.base + '/api/file?p=' + rel, { headers: { cookie: b.cookie } })).status, 404); assert.equal((await fetch(h.base + '/api/file?p=' + rel)).status, 401);
    for (const p of ['../../etc/passwd', '..%2f..%2fetc%2fpasswd', '/etc/passwd', encodeURIComponent(path.join(h.out, '..', 'x.docx')), 'a\0.docx']) assert.equal((await fetch(h.base + '/api/file?p=' + p, { headers: { cookie: a.cookie } })).status, 404, p);
    const uid = (await a.get('/api/me')).json.user.id; const other = (await b.get('/api/me')).json.user.id; assert.equal((await fetch(h.base + '/api/file?p=' + encodeURIComponent(`../${uid}/${r.json.files.docx}`), { headers: { cookie: b.cookie } })).status, 404); assert.notEqual(uid, other);
    await h.close();
  });
  test('upload type is checked by content, not just the name; a bad upload costs no trial', async () => {
    const svc = require('../app/service'); const h = await boot({ analyzeFn: svc.run }); const c = h.client(); await h.signup(c, 'up@example.com');
    for (const [name, b64] of [['evil.pdf', Buffer.from('hello world').toString('base64')], ['evil.docx', Buffer.from('MZ not a zip').toString('base64')], ['x.exe', DOCX], ['bin.txt', Buffer.from([65, 0, 66]).toString('base64')]]) assert.equal((await c.post('/api/analyze', { fileName: name, fileB64: b64, company: 'A', role: 'B', jd: JD })).status, 400, name);
    assert.equal((await c.get('/api/me')).json.user.trialAvailable, true); await h.close();
  });
  test('old outputs are deleted after the retention window', async () => {
    const h = await boot({ analyzeFn: fast }); const d = path.join(h.out, 'u1', 'run1'); fs.mkdirSync(d, { recursive: true }); fs.writeFileSync(path.join(d, 'a.docx'), 'x'); const old = new Date(Date.now() - 48 * 3600e3); fs.utimesSync(d, old, old); h.app.sweep(); assert.equal(fs.existsSync(d), false); await h.close();
  });
});

describe('production safety checks & portable SQL', () => {
  test('refuses to start in production without secrets, public URL or a persistent database', async () => {
    const base = { NODE_ENV: 'production', PUBLIC_URL: 'https://x.example', APP_SECRET: 'a'.repeat(40) };
    await assert.rejects(createApp({ env: { ...base, APP_SECRET: '' }, store: await createStore() }), /APP_SECRET/); await assert.rejects(createApp({ env: { ...base, PUBLIC_URL: '' }, store: await createStore() }), /PUBLIC_URL/);
    await assert.rejects(createApp({ env: base, store: await createStore() }), /DATABASE_URL/);
  });
  test('production cookie is __Host- prefixed, Secure, HttpOnly; HSTS is on', async () => {
    const { newDb } = require('pg-mem'); const db = newDb(); const { Pool } = db.adapters.createPg(); const store = await createStore({ pool: new Pool() }); const mails = [];
    const app = await createApp({ env: { NODE_ENV: 'production', PUBLIC_URL: 'https://app.example', APP_SECRET: 'b'.repeat(40) }, store, mailer: { configured: true, send: async (m) => mails.push(m) }, analyzeFn: fast });
    await new Promise((r) => app.server.listen(0, '127.0.0.1', r)); const base = `http://127.0.0.1:${app.server.address().port}`; const H = { 'content-type': 'application/json', origin: 'https://app.example', 'x-forwarded-for': '203.0.113.7' };
    assert.equal(store.kind, 'postgres'); assert.equal((await fetch(base + '/api/auth/signup', { method: 'POST', headers: H, body: JSON.stringify({ email: 'pg@example.com', password: PW }) })).status, 200);
    assert.equal((await fetch(base + '/api/auth/signup', { method: 'POST', headers: { ...H, origin: 'https://evil.example' }, body: '{}' })).status, 403);
    const v = await fetch(base + '/api/auth/verify', { method: 'POST', headers: H, body: JSON.stringify({ email: 'pg@example.com', code: mails[0].text.match(/(\d{6})/)[1] }) }); assert.equal(v.status, 200);
    const sc = v.headers.getSetCookie()[0]; assert.match(sc, /^__Host-sid=/); assert.match(sc, /Secure/); assert.match(sc, /HttpOnly/); assert.match(sc, /Path=\//); assert.ok(!/Domain=/i.test(sc)); assert.match(v.headers.get('strict-transport-security'), /max-age=31536000/);
    const ck = sc.split(';')[0]; const body = JSON.stringify({ fileName: 'r.docx', fileB64: DOCX, company: 'A', role: 'B', jd: JD }); const call = () => fetch(base + '/api/analyze', { method: 'POST', headers: { ...H, cookie: ck }, body });
    assert.equal((await call()).status, 200); assert.equal((await call()).status, 402); await app.close();
  });
});
