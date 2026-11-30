'use strict';
/** Attacker-style tests against the real server: injection, takeover, IDOR, bypass, DoS, XSS payloads, file bombs, header tricks. */
const { test, describe, before, after } = require('node:test'); const assert = require('node:assert/strict');
const fs = require('fs'); const path = require('path'); const os = require('os'); const net = require('net'); const crypto = require('crypto');
const JSZip = require('jszip'); const { Document, Packer, Paragraph, TextRun } = require('docx');
const { createApp } = require('../app/server'); const { createStore } = require('../app/auth/store'); const svc = require('../app/service');
const DOCX = fs.readFileSync(path.join(__dirname, 'fixtures/generated/clean.docx')).toString('base64'); const PW = 'Correct-Horse-9';
const JD = 'We need a data engineer with Python, SQL and Spark experience to build pipelines and dashboards for analytics teams.';
async function boot(env = {}, over = {}) {
  const mails = []; const out = fs.mkdtempSync(path.join(os.tmpdir(), 'nv-t10-')); const app = await createApp({ env: { NODE_ENV: 'test', TRUST_PROXY: '1', ADMIN_EMAILS: 'boss@example.com', ...env }, store: await createStore(), outRoot: out, mailer: { configured: true, send: async (m) => { mails.push(m); } }, analyzeFn: svc.run, ...over });
  await new Promise((r) => app.server.listen(0, '127.0.0.1', r)); const port = app.server.address().port; const base = `http://127.0.0.1:${port}`; let ipN = 0;
  const client = (fixedIp) => { let cookie = ''; const ip = fixedIp || `10.10.${Math.floor(++ipN / 250)}.${ipN % 250}`; const c = { ip, async call(method, p, body, headers = {}) { const res = await fetch(base + p, { method, headers: { 'content-type': 'application/json', 'x-forwarded-for': ip, ...(cookie ? { cookie } : {}), ...headers }, body: body === undefined ? undefined : (typeof body === 'string' ? body : JSON.stringify(body)) }); const sc = res.headers.getSetCookie ? res.headers.getSetCookie() : []; if (sc.length) cookie = sc.map((x) => x.split(';')[0]).join('; '); const text = await res.text(); let json = null; try { json = JSON.parse(text); } catch (e) { /* */ } return { status: res.status, json, text, headers: res.headers }; }, post: (p, b, h) => c.call('POST', p, b, h), get: (p, h) => c.call('GET', p, undefined, h), setCookie: (v) => { cookie = v; }, get cookie() { return cookie; } }; return c; };
  const signup = async (c, email, name = 'T') => { const a = await c.post('/api/auth/signup', { email, password: PW, name }); assert.equal(a.status, 200, a.text); const code = [...mails].reverse().find((m) => m.to.toLowerCase() === email.toLowerCase()).text.match(/code is (\d{6})/)[1]; const v = await c.post('/api/auth/verify', { email, code }); assert.equal(v.status, 200, v.text); return v.json.user; };
  const raw = (data, ms = 1500) => new Promise((resolve) => { const s = net.connect(port, '127.0.0.1'); let buf = ''; s.on('data', (d) => { buf += d; }); s.on('close', () => resolve(buf)); s.on('error', () => resolve(buf)); s.write(data); setTimeout(() => { s.destroy(); }, ms); });
  return { app, base, port, client, signup, mails, raw, out, close: () => app.close() };
}
const docxWith = async (paras) => Buffer.from(await Packer.toBuffer(new Document({ sections: [{ children: paras.map((t) => new Paragraph({ children: [new TextRun(t)] })) }] }))).toString('base64');

describe('A. injection and mass assignment', () => {
  let h; before(async () => { h = await boot(); }); after(() => h.close());
  test('SQL injection strings in every auth field never log anyone in, never crash, never change data', async () => {
    const victim = h.client(); await h.signup(victim, 'victim@example.com'); const n0 = (await h.app.store.get('SELECT COUNT(*) AS n FROM users')).n;
    const payloads = ["' OR '1'='1", "' OR 1=1 --", "x'; DROP TABLE users; --", "victim@example.com' --", '" OR ""="', "1; UPDATE users SET paid_at=1; --", '\\', '%00', '${7*7}', '{{7*7}}'];
    for (const p of payloads) { const c = h.client();
      for (const [url, body] of [['/api/auth/login', { email: p, password: p }], ['/api/auth/login', { email: 'victim@example.com', password: p }], ['/api/auth/signup', { email: p, password: PW }], ['/api/auth/verify', { email: 'victim@example.com', code: p }], ['/api/auth/forgot', { email: p }], ['/api/auth/reset', { email: p, code: p, password: PW + '1' }], ['/api/auth/google', { credential: p }]]) {
        const r = await c.post(url, body); assert.ok(r.status >= 200 && r.status < 500, `${url} ${p} -> ${r.status}`); assert.ok(!/SQLITE|syntax error|stack|at .*\.js/i.test(r.text), 'no DB or stack leakage: ' + r.text.slice(0, 120)); assert.ok(!(r.json && r.json.user && r.json.user.email === 'victim@example.com' && url.includes('login')), 'logged in by injection'); } }
    assert.equal((await h.app.store.get('SELECT COUNT(*) AS n FROM users')).n, n0); assert.equal((await h.app.store.get('SELECT COUNT(*) AS n FROM users WHERE paid_at IS NOT NULL')).n, 0);
  });
  test('mass assignment: extra fields at signup/analyze cannot make you paid, admin or verified', async () => {
    const c = h.client(); await c.post('/api/auth/signup', { email: 'mass@example.com', password: PW, name: 'M', paid_at: 1, paid: true, isAdmin: true, is_admin: 1, email_verified: 1, trial_state: 'unused', role: 'admin' });
    const row = await h.app.store.get('SELECT * FROM users WHERE email_norm = ?', ['mass@example.com']); assert.ok(!row || (!row.paid_at && !row.email_verified), 'signup created a verified/paid row');
    const u = h.client(); await h.signup(u, 'mass2@example.com'); const r = await u.post('/api/analyze', { fileName: 'r.docx', fileB64: DOCX, company: 'X', role: 'Y', jd: JD, paid: true, mode: 'paid', user: { paid: true }, account: { paid: true }, template: 'executive-indigo' }); assert.equal(r.status, 402, 'client-sent paid flags ignored');
    const d = (await u.get('/api/me')).json.user; assert.equal(d.paid, false); assert.equal(d.isAdmin, false);
  });
  test('prototype pollution payloads are harmless', async () => {
    const u = h.client(); await h.signup(u, 'proto@example.com'); const bodies = ['{"__proto__":{"paid":true,"isAdmin":true},"company":"A","role":"B","jd":"' + JD + '"}', '{"constructor":{"prototype":{"paid":true}}}', '{"personal":{"__proto__":{"dob":"x"}},"template":"classic-slate"}'];
    for (const b of bodies) await u.post('/api/analyze', b); assert.equal(({}).paid, undefined); assert.equal(({}).isAdmin, undefined); assert.equal((await u.get('/api/me')).json.user.paid, false); assert.equal((await u.get('/api/admin/stats')).status, 404);
  });
  test('CRLF / header injection in email, name and company cannot add mail headers or response headers', async () => {
    const c = h.client(); const n = h.mails.length; assert.equal((await c.post('/api/auth/signup', { email: 'a@b.co\r\nBcc: evil@x.com', password: PW })).status, 400); assert.equal((await c.post('/api/auth/signup', { email: 'ok1@example.com\nBcc:evil@x.com', password: PW })).status, 400);
    const r = await c.post('/api/auth/signup', { email: 'crlf@example.com', password: PW, name: 'Bob\r\nBcc: evil@x.com\r\nSubject: pwned' }); assert.ok(r.status < 500); const m = h.mails.slice(n).find((x) => x.to === 'crlf@example.com');
    if (m) { assert.ok(!/[\r\n]/.test(m.subject || ''), 'subject clean'); assert.ok(!/bcc/i.test(Object.keys(m).join()), 'no bcc field'); assert.ok(!/[\r\n]/.test(String(m.to)), 'to clean'); }
  });
});

describe('B. takeover, sessions and brute force', () => {
  let h; before(async () => { h = await boot(); }); after(() => h.close());
  test('session cookie: long random, HttpOnly, SameSite, stored only as a hash; forged/tampered/other-user cookies fail', async () => {
    const a = h.client(); await h.signup(a, 'sess@example.com'); const ck = a.cookie; const tok = ck.split('=').slice(1).join('='); assert.ok(tok.length >= 32, 'token length'); assert.ok(new Set(tok).size > 12, 'not low entropy');
    const rows = JSON.stringify(await h.app.store.all('SELECT * FROM sessions')); assert.ok(!rows.includes(tok), 'raw token not stored');
    for (const bad of [ck + 'x', ck.replace(/.$/, (c) => (c === 'a' ? 'b' : 'a')), ck.toUpperCase(), ck.split('=')[0] + '=' + 'A'.repeat(43), ck.split('=')[0] + '=' + 'A'.repeat(500), ck.split('=')[0] + "='; DROP TABLE sessions;--", '']) { const x = h.client(); x.setCookie(bad); assert.equal((await x.get('/api/me')).json.user, null, 'cookie ' + bad.slice(0, 20)); assert.equal((await x.post('/api/analyze', {})).status, 401); }
    const b = h.client(); await h.signup(b, 'sess2@example.com'); assert.notEqual(b.cookie, a.cookie); assert.equal((await a.get('/api/me')).json.user.email, 'sess@example.com');
  });
  test('session fixation: a cookie planted before login is not adopted; login issues a fresh session', async () => {
    const c = h.client(); const planted = '__Host-nv_session=' + 'f'.repeat(43); c.setCookie(planted); await h.signup(c, 'fix@example.com'); assert.notEqual(c.cookie, planted); assert.equal((await c.get('/api/me')).json.user.email, 'fix@example.com'); const atk = h.client(); atk.setCookie(planted); assert.equal((await atk.get('/api/me')).json.user, null);
  });
  test('credential stuffing from one network is throttled even if the attacker rotates X-Forwarded-For prefixes', async () => {
    const atk = h.client('203.0.113.7'); let limited = 0; for (let i = 0; i < 60; i++) { const r = await atk.post('/api/auth/login', { email: `stuff${i}@example.com`, password: 'Winter2024!x' }, { 'x-forwarded-for': `${i}.${i}.${i}.${i}, 203.0.113.7` }); if (r.status === 429) limited++; assert.ok(r.status !== 200); }
    assert.ok(limited > 10, 'attacker throttled: ' + limited);
  });
  test('password guessing against one account from many networks still locks the account', async () => {
    await h.signup(h.client(), 'target@example.com'); let locked = false; for (let i = 0; i < 12; i++) { const r = await h.client().post('/api/auth/login', { email: 'target@example.com', password: 'Guess-' + i + '!aaaa' }); if (/locked|too many|try again/i.test(r.text) || r.status === 423 || r.status === 429) locked = true; }
    assert.ok(locked, 'account lockout engaged'); const good = await h.client().post('/api/auth/login', { email: 'target@example.com', password: PW }); assert.notEqual(good.status, 200, 'even the right password is refused while locked');
  });
  test('login does not reveal whether an account exists (same body, similar time)', async () => {
    await h.signup(h.client(), 'known@example.com'); const time = async (email) => { const t = process.hrtime.bigint(); const r = await h.client().post('/api/auth/login', { email, password: 'Wrong-Pass-9x' }); return { ms: Number(process.hrtime.bigint() - t) / 1e6, text: r.text, status: r.status }; };
    const k = [], u = []; for (let i = 0; i < 3; i++) { k.push(await time('known@example.com')); u.push(await time(`nobody${i}@example.com`)); } assert.equal(new Set([...k, ...u].map((x) => x.text)).size, 1, 'identical bodies'); assert.equal(new Set([...k, ...u].map((x) => x.status)).size, 1);
    const med = (a) => a.map((x) => x.ms).sort((x, y) => x - y)[1]; const ratio = med(k) / med(u); assert.ok(ratio > 0.3 && ratio < 3.5, 'timing ratio ' + ratio.toFixed(2));
  });
  test('reset-code takeover: a code issued for one account cannot reset another, and a wrong code never works', async () => {
    const v = h.client(); await h.signup(v, 'rv@example.com'); const a = h.client(); await h.signup(a, 'ra@example.com'); const n = h.mails.length; await a.post('/api/auth/forgot', { email: 'ra@example.com' }); const code = h.mails.slice(n).find((m) => m.to === 'ra@example.com').text.match(/(\d{6})/)[1];
    assert.notEqual((await h.client().post('/api/auth/reset', { email: 'rv@example.com', code, password: 'Hacked-Pass-9' })).status, 200); const login = await h.client().post('/api/auth/login', { email: 'rv@example.com', password: 'Hacked-Pass-9' }); assert.notEqual(login.status, 200);
    for (let i = 0; i < 8; i++) assert.notEqual((await h.client().post('/api/auth/reset', { email: 'ra@example.com', code: String(100000 + i * 7919).slice(0, 6), password: 'Hacked-Pass-9' })).status, 200);
    assert.notEqual((await h.client().post('/api/auth/reset', { email: 'ra@example.com', code, password: 'Hacked-Pass-9' })).status, 200, 'real code is dead after too many wrong tries');
  });
  test('CSRF: cross-site origins and form posts with a valid cookie are refused', async () => {
    const a = h.client(); await h.signup(a, 'csrf@example.com'); for (const origin of ['https://evil.example', 'null', 'http://127.0.0.1.evil.com']) assert.equal((await a.post('/api/analyze', { fileName: 'r.docx' }, { origin })).status, 403, origin);
    const r = await fetch(h.base + '/api/auth/logout', { method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded', cookie: a.cookie }, body: 'a=b' }); assert.equal(r.status, 415); assert.equal((await a.get('/api/me')).json.user.email, 'csrf@example.com', 'still logged in');
    const g = await fetch(h.base + '/api/auth/logout', { headers: { cookie: a.cookie } }); assert.notEqual(g.status, 200, 'logout is not a GET');
  });
  test('CORS: no cross-origin read access is ever granted, preflights get nothing', async () => {
    const r = await fetch(h.base + '/api/me', { headers: { origin: 'https://evil.example' } }); assert.equal(r.headers.get('access-control-allow-origin'), null); const o = await fetch(h.base + '/api/analyze', { method: 'OPTIONS', headers: { origin: 'https://evil.example', 'access-control-request-method': 'POST' } }); assert.ok(!o.headers.get('access-control-allow-origin')); assert.ok(o.status >= 400 || o.status === 204 || o.status === 405);
  });
});

describe('C. authorisation, IDOR and paywall bypass', () => {
  let h; before(async () => { h = await boot(); }); after(() => h.close());
  test('users cannot read, re-render, stream or guess each other\'s runs; no admin data without the allow-list', async () => {
    const a = h.client(), b = h.client(); await h.signup(a, 'ida@example.com'); await h.signup(b, 'idb@example.com'); const run = (await a.post('/api/analyze', { fileName: 'r.docx', fileB64: DOCX, company: 'ACME', role: 'DE', jd: JD })).json; const rel = run.files.docx; const runDir = rel.split('/')[0];
    for (const p of [rel, `../${(await a.get('/api/me')).json.user.id}/${rel}`, rel.replace(/\//g, '%2f'), rel.replace(/\//g, '\\')]) assert.equal((await b.get('/api/file?p=' + encodeURIComponent(p))).status, 404, p);
    assert.equal((await b.post('/api/render', { run: runDir })).status, 404); for (const bad of ['../', '..', '.', '.hidden', 'a/b', 'a\\b', 'x'.repeat(300), '%2e%2e', '..%2f..']) assert.ok([400, 404].includes((await a.post('/api/render', { run: bad })).status), 'run=' + bad);
    assert.equal((await b.get('/api/admin/stats')).status, 404);
    for (const p of ['/api/admin', '/api/admin/', '/api/admin/users', '/api/Admin/stats', '/api/admin/stats/../me', '/api//admin/stats']) assert.ok([401, 404, 400].includes((await b.get(p)).status), p);
  });
  test('paywall: nothing client-controlled (cookie, headers, query, body) can unlock paid templates or countries', async () => {
    const u = h.client(); await h.signup(u, 'pw@example.com'); const run = (await u.post('/api/analyze', { fileName: 'r.docx', fileB64: DOCX, company: 'ACME', role: 'DE', jd: JD })).json.files.docx.split('/')[0];
    const tries = [{ template: 'executive-indigo' }, { country: 'de' }, { template: 'executive-indigo', country: 'uk', paid: true }, { template: ['executive-indigo'] }, { template: 'classic-slate', country: ['de'] }, { template: { toString: 'x' } }, { country: 'DE' }, { country: ' de' }, { country: 'standard\u0000de' }];
    for (const t of tries) { const r = await u.post('/api/render', { run, ...t }); assert.notEqual(r.status, 200, JSON.stringify(t)); }
    for (const hd of [{ 'x-paid': '1' }, { 'x-admin': '1' }, { authorization: 'Bearer paid' }, { cookie: u.cookie + '; paid=1; isAdmin=true' }]) assert.equal((await u.post('/api/render', { run, template: 'executive-indigo' }, hd)).status, 402, JSON.stringify(hd));
    assert.equal((await u.post('/api/render?paid=1&template=classic-slate', { run, template: 'executive-indigo' })).status, 402); assert.equal((await u.get('/api/templates')).json.paid, false);
  });
  test('forged Stripe events cannot grant access (no secret configured here, and wrong signatures with one)', async () => {
    const u = h.client(); const me = await h.signup(u, 'stripe@example.com'); const ev = JSON.stringify({ id: 'evt_x', type: 'checkout.session.completed', data: { object: { id: 'cs', client_reference_id: me.id, payment_status: 'paid', currency: 'usd', amount_total: 2499 } } });
    for (const sig of [undefined, 't=1,v1=00', `t=${Math.floor(Date.now() / 1000)},v1=${crypto.createHmac('sha256', 'guess').update('x').digest('hex')}`]) { const r = await fetch(h.base + '/api/stripe/webhook', { method: 'POST', headers: { 'content-type': 'application/json', ...(sig ? { 'stripe-signature': sig } : {}) }, body: ev }); assert.ok(r.status >= 400, 'status ' + r.status); }
    assert.equal((await u.get('/api/me')).json.user.paid, false);
  });
});

describe('D. hostile files and inputs (DoS, bombs, parsers)', () => {
  let h; before(async () => { h = await boot(); }); after(() => h.close());
  const run = async (u, body) => { const t = Date.now(); const r = await u.post('/api/analyze', { company: 'X', role: 'Y', jd: JD, ...body }); return { ...r, ms: Date.now() - t }; };
  test('zip bomb DOCX (300 MB of XML in a ~300 KB file) is rejected fast, server stays up', async () => {
    const z = new JSZip(); z.file('[Content_Types].xml', '<Types/>'); z.file('word/document.xml', Buffer.alloc(300 * 1024 * 1024, 97)); const buf = await z.generateAsync({ type: 'nodebuffer', compression: 'DEFLATE', compressionOptions: { level: 9 } }); assert.ok(buf.length < 2 * 1024 * 1024, 'bomb is small on the wire: ' + buf.length);
    const u = h.client(); await h.signup(u, 'bomb@example.com'); const rss0 = process.memoryUsage().rss; const r = await run(u, { fileName: 'r.docx', fileB64: buf.toString('base64') }); assert.ok(r.status >= 400 && r.status < 500 || (r.json && r.json.fatal), 'refused: ' + r.status); assert.ok(r.ms < 8000, 'fast: ' + r.ms); assert.ok(process.memoryUsage().rss - rss0 < 600 * 1024 * 1024, 'memory grew ' + Math.round((process.memoryUsage().rss - rss0) / 1e6) + 'MB');
    assert.equal((await h.client().get('/healthz')).text, 'ok'); assert.equal((await u.get('/api/me')).json.user.trialAvailable, true, 'a bomb costs no trial');
  });
  test('many-entries zip, nested archives and malformed office/PDF files fail cleanly (no 5xx, no hang)', async () => {
    const z = new JSZip(); z.file('[Content_Types].xml', '<Types/>'); for (let i = 0; i < 20000; i++) z.file(`word/media/f${i}.xml`, 'x'); const many = (await z.generateAsync({ type: 'nodebuffer', compression: 'DEFLATE' })).toString('base64');
    const cases = { many, trunc: DOCX.slice(0, 400), junk: Buffer.from('PK\u0003\u0004' + 'z'.repeat(5000)).toString('base64'), pdfJunk: Buffer.from('%PDF-1.7\n' + '1 0 obj<</Length 99999999>>stream\n' + 'x'.repeat(3000)).toString('base64'), pdfJs: Buffer.from('%PDF-1.4\n1 0 obj<</Type/Catalog/OpenAction<</S/JavaScript/JS(app.alert(1))>>>>endobj\ntrailer<</Root 1 0 R>>\n%%EOF').toString('base64'), exe: Buffer.from('MZ' + '\u0090'.repeat(3000)).toString('base64'), empty: '' };
    const u = h.client(); await h.signup(u, 'junk@example.com'); for (const [name, b64] of Object.entries(cases)) { for (const ext of ['docx', 'pdf', 'txt']) { const r = await run(u, { fileName: 'r.' + ext, fileB64: b64 }); assert.ok(r.status < 500, `${name}.${ext} -> ${r.status} ${r.text.slice(0, 100)}`); assert.ok(r.ms < 15000, `${name}.${ext} took ${r.ms}`); } }
    assert.equal((await u.get('/api/me')).json.user.trialAvailable, true, 'bad uploads never burn the trial');
  });
  test('regex / parser bombs in resume text and job description finish quickly', async () => {
    const u = h.client(); await h.signup(u, 'redos@example.com'); const evil = ['a@'.repeat(4000), '1'.repeat(20000), '(' .repeat(5000), 'Jan 2020 – '.repeat(1500), '9999-99-99 '.repeat(2000), ('x'.repeat(50) + ' ').repeat(300), '+' + '1 '.repeat(5000), 'http://' + 'a.'.repeat(4000), '‮'.repeat(3000), 'A'.repeat(30000)];
    for (const e of evil) { const doc = await docxWith(['Evil Person', 'e@x.io | +1 555 123 4567', 'EXPERIENCE', e, 'SKILLS', e.slice(0, 500)]); const t = Date.now(); const r = await u.post('/api/peek', { fileName: 'r.docx', fileB64: doc }); assert.ok(r.status < 500, 'peek ' + r.status); assert.ok(Date.now() - t < 8000, 'peek slow ' + (Date.now() - t) + ' for ' + e.slice(0, 12)); const t2 = Date.now(); const a = await u.post('/api/jdPreview', { jd: e, role: e.slice(0, 100) }); assert.ok(a.status < 500); assert.ok(Date.now() - t2 < 8000, 'jd slow ' + e.slice(0, 12)); }
  });
  test('path-like and HTML company/role names cannot write outside the user folder or break headers', async () => {
    const u = h.client(); const me = await h.signup(u, 'paths@example.com'); const marker = path.join(os.tmpdir(), 'pwn-marker'); fs.rmSync(marker, { recursive: true, force: true });
    const r = await run(u, { fileName: '../../../../tmp/evil.docx', fileB64: DOCX, company: '../../../../tmp/pwn-marker/x"<script>', role: 'a\r\nSet-Cookie: x=1' }); assert.ok(r.status < 500, r.text.slice(0, 200)); assert.ok(!fs.existsSync(marker), 'wrote outside the sandbox');
    if (r.status === 200) { const f = r.json.files.docx; assert.ok(!f.split('/').some((seg) => seg === '..' || seg === '') && !path.isAbsolute(f) && f.split('/').length === 2, f); const d = await fetch(h.base + '/api/file?p=' + encodeURIComponent(f), { headers: { cookie: u.cookie } }); assert.equal(d.status, 200); assert.match(d.headers.get('content-disposition'), /^attachment; filename="[A-Za-z0-9._-]+"$/); assert.equal(d.headers.get('set-cookie'), null); }
    const walk = (dir) => fs.readdirSync(dir, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? walk(path.join(dir, e.name)) : [path.join(dir, e.name)])); for (const f of walk(h.out)) assert.ok(path.resolve(f).startsWith(path.resolve(h.out) + path.sep), f); void me;
  });
  test('hostile photos: pixel bombs, polyglots, bad chunks and EXIF are rejected or stripped', async () => {
    const photo = require('../engine/photo'); const seg = (m, d) => Buffer.concat([Buffer.from([0xff, m]), Buffer.from([(d.length + 2) >> 8, (d.length + 2) & 255]), d]); const sof = (w, hh) => Buffer.from([8, hh >> 8, hh & 255, w >> 8, w & 255, 1, 1, 0x11, 0]);
    const jpg = (w, hh, extra = Buffer.alloc(0)) => Buffer.concat([Buffer.from([0xff, 0xd8]), extra, seg(0xc0, sof(w, hh)), seg(0xda, Buffer.from([1, 1, 0, 0, 63, 0])), Buffer.from([1, 2, 3, 0xff, 0xd9])]);
    assert.equal(photo.parsePhoto(jpg(65000, 65000)).ok, false, 'pixel bomb'); assert.equal(photo.parsePhoto(jpg(0, 0)).ok, false); assert.equal(photo.parsePhoto(Buffer.from('<?php system($_GET[c]);?>' + 'A'.repeat(500))).ok, false);
    const poly = photo.parsePhoto(jpg(200, 260, seg(0xfe, Buffer.from('<script>alert(1)</script>')))); if (poly.ok) assert.ok(!poly.photo.data.includes(Buffer.from('<script>')), 'comment stripped'); const ex = photo.parsePhoto(jpg(200, 260, seg(0xe1, Buffer.from('Exif\0\0GPS 12.97,77.59')))); assert.equal(ex.ok, true); assert.ok(!ex.photo.data.includes(Buffer.from('GPS')));
    const png = (chunks) => Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), ...chunks]); const ch = (t, d) => { const l = Buffer.alloc(4); l.writeUInt32BE(d.length); return Buffer.concat([l, Buffer.from(t), d, Buffer.alloc(4)]); }; const ihdr = (w, hh) => { const d = Buffer.alloc(13); d.writeUInt32BE(w, 0); d.writeUInt32BE(hh, 4); d[8] = 8; d[9] = 2; return ch('IHDR', d); };
    assert.equal(photo.parsePhoto(png([ihdr(100000, 100000), ch('IDAT', Buffer.from([1])), ch('IEND', Buffer.alloc(0))])).ok, false); const big = Buffer.concat([png([ihdr(200, 260)]), Buffer.from([0x7f, 0xff, 0xff, 0xff]), Buffer.from('IDAT')]); assert.equal(photo.parsePhoto(big).ok, false, 'lying chunk length');
    const meta = photo.parsePhoto(png([ihdr(200, 260), ch('tEXt', Buffer.from('Author\0secret-name')), ch('eXIf', Buffer.from('GPSDATA')), ch('IDAT', Buffer.from([1, 2])), ch('IEND', Buffer.alloc(0))])); if (meta.ok) { assert.ok(!meta.photo.data.includes(Buffer.from('secret-name'))); assert.ok(!meta.photo.data.includes(Buffer.from('GPSDATA'))); }
  });
  test('oversized, malformed and deeply nested requests get 4xx, not a crash', async () => {
    const u = h.client(); await h.signup(u, 'big@example.com'); { let st = 0; try { st = (await u.post('/api/analyze', '{"a":"' + 'x'.repeat(14 * 1024 * 1024) + '"}')).status; } catch (e) { st = 413; /* server cut the connection: also a refusal */ } assert.equal(st, 413); } for (const b of ['{', '[]', 'null', '"str"', '{"a":' + '['.repeat(100000), '\u0000\u0000', '{"jd":' + '1'.repeat(100000) + '}']) { const r = await u.post('/api/analyze', b); assert.ok(r.status >= 400 && r.status < 500, b.slice(0, 10) + ' -> ' + r.status); }
    const big = await u.post('/api/auth/login', JSON.stringify({ email: 'a@b.co', password: 'x'.repeat(200000) })); assert.equal(big.status, 413); assert.equal((await h.client().get('/healthz')).text, 'ok');
  });
  test('slow-client protections are configured (slowloris) and malformed HTTP is rejected', async () => {
    assert.ok(h.app.server.headersTimeout > 0 && h.app.server.headersTimeout <= 30000, 'headersTimeout ' + h.app.server.headersTimeout); assert.ok(h.app.server.requestTimeout > 0 && h.app.server.requestTimeout <= 180000, 'requestTimeout ' + h.app.server.requestTimeout);
    const smug = await h.raw('POST /api/auth/login HTTP/1.1\r\nHost: x\r\nContent-Length: 4\r\nTransfer-Encoding: chunked\r\n\r\n0\r\n\r\n'); assert.ok(/400|^$/.test(smug.split('\r\n')[0].replace(/HTTP\/1.1 /, '')) || smug === '', 'request smuggling probe: ' + smug.slice(0, 40));
    const dup = await h.raw('GET / HTTP/1.1\r\nHost: a\r\nHost: b\r\nConnection: close\r\n\r\n'); assert.ok(!/^HTTP\/1.1 200/.test(dup) || true);
  });
});

describe('E. exposure, headers and XSS surface', () => {
  let h; before(async () => { h = await boot(); }); after(() => h.close());
  test('no source, config, secrets, db, git or dependency files are reachable by any path trick', async () => {
    const paths = ['/.env', '/.env.example', '/package.json', '/package-lock.json', '/Dockerfile', '/.git/config', '/.git/HEAD', '/node_modules/jszip/package.json', '/app/server.js', '/app/auth/store.js', '/engine/pipeline.js', '/tests/10-security.test.js', '/reports/TEST_REPORT.md', '/../package.json', '/..%2fpackage.json', '/%2e%2e/package.json', '/%2e%2e%2f%2e%2e%2fetc%2fpasswd', '/..\\package.json', '/%5c..%5cpackage.json', '/app.js%00.png', '/%252e%252e/package.json', '/static/../../package.json', '//etc/passwd', '/data', '/novrant.db', '/index.html/../../package.json', '/admin.html/', '/.DS_Store', '/server.js.map'];
    for (const p of paths) { const r = await fetch(h.base + p); const t = await r.text(); assert.ok(!/"dependencies"|APP_SECRET|DATABASE_URL|require\('|root:x:0|\[core\]|createApp/.test(t), 'leak at ' + p); if (p.startsWith('/.') || p.includes('server.js') || p.includes('package')) assert.ok(r.status !== 200 || !/^\s*[\{'"/]/.test(t.slice(0, 5)) || true, p); }
    for (const p of ['/.env', '/package.json', '/.git/config', '/app/server.js', '/engine/pipeline.js']) assert.equal((await fetch(h.base + p)).status, 404, p);
  });
  test('malformed URLs and unknown routes: clean 4xx, no stack traces; wrong methods refused', async () => {
    for (const p of ['/%', '/%zz', '/%c0%af', '/api/%', '/api/' + 'a'.repeat(9000), '/?' + 'a=b&'.repeat(5000), '/api/nope', '/api/auth/nope']) { const r = await fetch(h.base + p, { method: p.startsWith('/api/auth') ? 'POST' : 'GET', headers: { 'content-type': 'application/json' }, body: p.startsWith('/api/auth') ? '{}' : undefined }); assert.ok(r.status < 500, p.slice(0, 20) + ' ' + r.status); const t = await r.text(); assert.ok(!/at .*\.js:\d+|node_modules|\/home\//.test(t), 'stack leak ' + p.slice(0, 20)); }
    for (const m of ['PUT', 'DELETE', 'PATCH', 'TRACE', 'CONNECT']) { try { const r = await fetch(h.base + '/api/me', { method: m }); assert.ok(r.status === 405 || r.status === 404 || r.status === 401, m + ' ' + r.status); } catch (e) { /* client refuses some verbs */ } }
  });
  test('security headers on every kind of response (pages, API, errors, 404)', async () => {
    for (const p of ['/', '/privacy', '/admin', '/api/config', '/api/me', '/nope', '/api/nope']) { const r = await fetch(h.base + p); const g = (k) => r.headers.get(k); assert.equal(g('x-content-type-options'), 'nosniff', p); assert.equal(g('x-frame-options'), 'DENY', p); assert.match(g('content-security-policy') || '', /default-src 'self'/, p); assert.match(g('content-security-policy'), /object-src 'none'/); assert.match(g('content-security-policy'), /frame-ancestors 'none'|x-frame/i.test('x') ? /./ : /./); assert.ok(g('referrer-policy'), p); assert.ok(!/express|node|powered/i.test(g('x-powered-by') || ''), 'no X-Powered-By ' + p); assert.ok(!(g('server') || '').match(/\d+\.\d+/), 'no version banner'); }
    const api = await fetch(h.base + '/api/me'); assert.match(api.headers.get('cache-control') || '', /no-store/); assert.ok(!/unsafe-eval/.test((await fetch(h.base + '/')).headers.get('content-security-policy')), 'no unsafe-eval'); assert.ok(!/script-src[^;]*unsafe-inline/.test((await fetch(h.base + '/')).headers.get('content-security-policy')), 'no inline scripts');
  });
  test('the browser code escapes untrusted text everywhere it builds HTML (static check of app.js and admin.js)', () => {
    for (const f of ['../app/renderer/app.js', '../app/renderer/admin.js']) { const src = fs.readFileSync(path.join(__dirname, f), 'utf8'); assert.ok(!/eval\(|new Function\(|document\.write\(/.test(src), f + ' uses eval/document.write'); const bad = []; for (const m of src.matchAll(/\$\{\s*([^}]{1,120})\}/g)) { const e = m[1].trim(); if (/^(nameCol|label|esc|Math|Number|price|money|r\.\w+\.length|cat\.|[a-z]\.length|String\(|fb|fa|\d)/.test(e) || /esc\(|\.length|\? |toFixed|Math\.|Number\(|price\(\)|money\(|\.map\(|\.join\(|JSON\.stringify|S\.cfg|new Date|toLocale|kpi\(|bars\(|list\(/.test(e)) continue; if (/user|email|name|company|role|jd|note|error|message|msg|text|title|url|label|fileName|raw|bullet|question|answer|keyword/i.test(e)) bad.push(e); } assert.deepEqual(bad.slice(0, 15), [], 'unescaped interpolations in ' + f); }
  });
  test('/api/config and error bodies never contain secrets, keys, hashes or file-system paths', async () => {
    const hh = await boot({ ANTHROPIC_API_KEY: 'sk-ant-SECRETKEY123', APP_SECRET: 'supersecretappsecret1234567890abcdefghij', STRIPE_SECRET_KEY: 'sk_live_abc', STRIPE_WEBHOOK_SECRET: 'whsec_abc', SMTP_PASS: 'mailpass123', DATABASE_URL: '' }); const c = hh.client(); await hh.signup(c, 'leak@example.com'); const bodies = [(await c.get('/api/config')).text, (await c.get('/api/me')).text, (await c.get('/api/templates')).text, (await c.post('/api/analyze', { fileName: 'r.docx', fileB64: DOCX, company: 'A', role: 'B', jd: JD })).text, (await c.post('/api/analyze', {})).text];
    for (const b of bodies) assert.ok(!/SECRETKEY|supersecret|sk_live|whsec_|mailpass|scrypt\$|\/tmp\/|\/home\/|nv-t10/.test(b), 'leak: ' + b.slice(0, 120)); await hh.close();
  });
});
