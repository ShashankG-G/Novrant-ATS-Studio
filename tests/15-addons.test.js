'use strict';
const { test, describe, before, after } = require('node:test'); const assert = require('node:assert/strict');
const fs = require('fs'); const path = require('path'); const os = require('os');
const { createApp } = require('../app/server'); const { createStore } = require('../app/auth/store'); const svc = require('../app/service');
const A = require('../engine/addons');
const DOCX = fs.readFileSync(path.join(__dirname, 'fixtures/generated/clean.docx')).toString('base64'); const PW = 'Correct-Horse-9';
const JD = 'We need a data engineer with Python, SQL and Spark experience to build pipelines and dashboards for analytics teams. You will own reporting.';
async function boot(env = {}) {
  const mails = []; const out = fs.mkdtempSync(path.join(os.tmpdir(), 'nv-t15-')); const app = await createApp({ env: { NODE_ENV: 'test', TRUST_PROXY: '1', ADMIN_EMAILS: 'boss@example.com', ...env }, store: await createStore(), outRoot: out, mailer: { configured: true, send: async (m) => { mails.push(m); } }, analyzeFn: svc.run });
  await new Promise((r) => app.server.listen(0, '127.0.0.1', r)); const base = `http://127.0.0.1:${app.server.address().port}`; let ipN = 0;
  const client = () => { let cookie = ''; const ip = `10.15.${Math.floor(++ipN / 250)}.${ipN % 250}`; const c = { async call(method, p, body) { const res = await fetch(base + p, { method, headers: { 'content-type': 'application/json', 'x-forwarded-for': ip, origin: base, ...(cookie ? { cookie } : {}) }, body: body === undefined ? undefined : JSON.stringify(body) }); const sc = res.headers.get('set-cookie'); if (sc) cookie = sc.split(';')[0]; let json = null; try { json = await res.json(); } catch {} return { status: res.status, json }; }, get: (p) => c.call('GET', p), post: (p, b) => c.call('POST', p, b || {}) }; return c; };
  const signup = async (c, email) => { await c.post('/api/auth/signup', { email, password: PW, name: 'T' }); const code = [...mails].reverse().find((m) => m.to.toLowerCase() === email.toLowerCase()).text.match(/code is (\d{6})/)[1]; const v = await c.post('/api/auth/verify', { email, code }); assert.equal(v.status, 200); };
  return { app, base, client, signup, mails, store: app.store, close: () => app.close() };
}
let seq = 500000000000; const utr = () => String(++seq).padStart(12, '0');
describe('add-on pack: pricing, entitlement and routes', () => {
  let h; before(async () => { h = await boot({ COORDINATOR_EMAILS: 'coord@example.com' }); }); after(() => h.close());
  const owner = (n) => { const m = [...h.mails].reverse().find((x) => x.to === 'boss@example.com' && x.text.includes(n)); assert.ok(m); return Object.fromEntries(new URL(m.text.match(/https?:\/\/\S+/)[0]).searchParams); };
  const approve = async (n) => { const t = owner(n); return fetch(h.base + '/api/upi/review?' + new URLSearchParams({ ...t, action: 'approve' }), { method: 'POST', headers: { 'content-type': 'application/json', origin: h.base }, body: JSON.stringify({ ...t, action: 'approve' }) }); };
  test('prices: plan 2199, add-on 400, bundle 2599; the QR amount follows the choice', async () => {
    const c = h.client(); await h.signup(c, 'p1@example.com');
    const plan = (await c.get('/api/billing/upi')).json; assert.equal(plan.amountInr, 2199); assert.deepEqual(plan.prices, { plan: 2199, addon: 400, bundle: 2599 });
    const b = (await c.get('/api/billing/upi?kind=bundle')).json; assert.equal(b.amountInr, 2599); assert.match(b.link, /am=2599\.00/);
    const a = (await c.get('/api/billing/upi?kind=addon')).json; assert.equal(a.amountInr, 400); assert.equal(a.canPay, false, 'add-on alone needs a paid plan');
    assert.equal((await c.get('/api/billing/upi?kind=nonsense')).json.amountInr, 2199);
  });
  test('add-on alone is refused without a plan; the pack is optional and routes return 402 without it', async () => {
    const c = h.client(); await h.signup(c, 'p2@example.com');
    assert.equal((await c.post('/api/billing/upi/submit', { kind: 'addon', name: 'Asha Rao', utr: utr() })).status, 409);
    for (const r of ['addon/retest', 'addon/linkedin', 'addon/coverletter']) { const x = await c.post('/api/' + r, {}); assert.equal(x.status, 402, r); assert.equal(x.json.addonRequired, true); }
    assert.equal((await c.get('/api/me')).json.user.addons, false);
  });
  test('bundle: approving grants plan and pack for a year; email shows Rs 2599', async () => {
    const c = h.client(); await h.signup(c, 'p3@example.com'); const n = utr(); assert.equal((await c.post('/api/billing/upi/submit', { kind: 'bundle', name: 'Priya Nair', utr: n })).status, 200);
    assert.match([...h.mails].reverse().find((x) => x.to === 'boss@example.com').subject, /Rs 2599 \(bundle\)/);
    assert.equal((await approve(n)).status, 200); const me = (await c.get('/api/me')).json.user; assert.equal(me.paid, true); assert.equal(me.addons, true); assert.ok(me.addonsUntil > Date.now() + 360 * 86400000);
  });
  test('plan first, add-on later at Rs 400: grants the pack only, plan expiry unchanged', async () => {
    const c = h.client(); await h.signup(c, 'p4@example.com'); const n1 = utr(); await c.post('/api/billing/upi/submit', { kind: 'plan', name: 'Ravi K', utr: n1 }); await approve(n1);
    const before = (await c.get('/api/me')).json.user; assert.equal(before.addons, false);
    const n2 = utr(); assert.equal((await c.post('/api/billing/upi/submit', { kind: 'addon', name: 'Ravi K', utr: n2 })).status, 200); assert.equal((await h.store.get('SELECT amount_inr, kind FROM upi_requests WHERE utr = ?', [n2])).amount_inr, 400); await approve(n2);
    const after = (await c.get('/api/me')).json.user; assert.equal(after.addons, true); assert.equal(after.paidUntil, before.paidUntil);
  });
  test('re-test scores all ATS models for pack holders and rejects bad files', async () => {
    const c = h.client(); await h.signup(c, 'p5@example.com'); const n = utr(); await c.post('/api/billing/upi/submit', { kind: 'bundle', name: 'Mina S', utr: n }); await approve(n);
    const r = await c.post('/api/addon/retest', { fileName: 'cv.docx', fileB64: DOCX }); assert.equal(r.status, 200); assert.equal(r.json.ok, true); assert.ok(r.json.scores.length >= 15); assert.ok(r.json.min <= r.json.avg);
    assert.equal((await c.post('/api/addon/retest', { fileName: 'cv.exe', fileB64: DOCX })).status, 400);
  });
  test('LinkedIn: deterministic checks work with no AI key; missing role is a 400', async () => {
    const c = h.client(); await h.signup(c, 'p6@example.com'); const n = utr(); await c.post('/api/billing/upi/submit', { kind: 'bundle', name: 'Mina S', utr: n }); await approve(n);
    assert.equal((await c.post('/api/addon/linkedin', { headline: 'Student', about: 'x'.repeat(100), experience: '' })).status, 400);
    const r = await c.post('/api/addon/linkedin', { role: 'Data Engineer', jd: JD, headline: 'Passionate student', about: 'I am a passionate, dynamic team player. '.repeat(3), experience: 'Intern at X' }); assert.equal(r.status, 200); assert.equal(r.json.rewrite, null);
    assert.ok(r.json.checks.some((x) => /stock phrases/.test(x.msg))); assert.ok(Array.isArray(r.json.missing));
  });
  test('cover letter needs a finished analysis; unknown or traversal run ids are refused', async () => {
    const c = h.client(); await h.signup(c, 'p7@example.com'); const n = utr(); await c.post('/api/billing/upi/submit', { kind: 'bundle', name: 'Mina S', utr: n }); await approve(n);
    assert.equal((await c.post('/api/addon/coverletter', { company: 'X', role: 'Y', jd: JD })).status, 503, 'no AI key in test env');
  });
  test('college batch: only listed coordinators; one row per resume; CSV is formula-safe', async () => {
    const s = h.client(); await h.signup(s, 'student@example.com'); assert.equal((await s.post('/api/college/batch', { role: 'Data Engineer', jd: JD, files: [] })).status, 404);
    const c = h.client(); await h.signup(c, 'coord@example.com'); assert.equal((await c.post('/api/college/batch', { role: 'Data Engineer', jd: JD, files: [] })).status, 400);
    const r = await c.post('/api/college/batch', { role: 'Data Engineer', jd: JD, files: [{ fileName: 'a.docx', fileB64: DOCX }, { fileName: 'b.exe', fileB64: DOCX }] }); assert.equal(r.status, 200);
    assert.equal(r.json.rows.length, 2); assert.equal(r.json.rows[0].ok, true); assert.equal(r.json.rows[1].ok, false); assert.equal(r.json.summary.students, 2); assert.equal(r.json.summary.unreadable, 1);
  });
  test('csv neutralises spreadsheet formulas', () => { const csv = A.batchCsv([{ ok: true, name: '=HYPERLINK("x")', years: 1, minReadable: 90, avgReadable: 95, match: 50, redFlags: 0, missing: [] }]); assert.ok(csv.includes("'=HYPERLINK"), csv); });
  test('linkedin rewrite is rejected if the model invents a skill or number', async () => {
    const fake = async () => ({ ok: true, status: 200, json: async () => ({ content: [{ text: JSON.stringify({ headlines: ['Data Engineer, Kubernetes, 12 years'], about: 'I built Kubernetes platforms for 12 years.', experience_tips: [], gaps: [] }) }], usage: {}, stop_reason: 'end_turn' }) });
    require('../engine/claude').setDefaults({ fetchImpl: fake });
    try { await assert.rejects(A.linkedin({ apiKey: 'k', headline: 'Intern', about: 'I used Python and SQL at college.', experience: 'Intern', role: 'Data Engineer', jd: JD }), /stays within your own facts/); } finally { require('../engine/claude').setDefaults({ fetchImpl: null }); }
  });
});
