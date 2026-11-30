'use strict';
const { test, describe, before, after } = require('node:test'); const assert = require('node:assert/strict');
const fs = require('fs'); const path = require('path'); const os = require('os'); const crypto = require('crypto');
const TPL = require('../engine/templates'); const COUNTRY = require('../engine/countries'); const photoLib = require('../engine/photo'); const render = require('../engine/render'); const R = require('../engine/rebuild');
const { extractFile } = require('../engine/extract'); const { idealText } = require('../engine/sim');
const { createApp } = require('../app/server'); const { createStore } = require('../app/auth/store'); const svc = require('../app/service');

const DOCX = fs.readFileSync(path.join(__dirname, 'fixtures/generated/clean.docx')).toString('base64'); const CLEAN = path.join(__dirname, 'fixtures/generated/clean.docx');
const JD = 'We need a data engineer with Python, SQL and Spark experience to build pipelines and dashboards for analytics teams.';
const PW = 'Correct-Horse-9';
// a real, tiny JPEG with an EXIF (APP1) block carrying fake GPS text, built without any image library
function jpeg(w = 120, h = 160, withExif = true) {
  const b = (n, ...x) => Buffer.from([n, ...x]); const seg = (m, d) => Buffer.concat([b(0xff, m), Buffer.from([(d.length + 2) >> 8, (d.length + 2) & 255]), d]);
  const sof = Buffer.from([8, h >> 8, h & 255, w >> 8, w & 255, 1, 1, 0x11, 0]); const exif = seg(0xe1, Buffer.from('Exif\0\0GPSLatitude=12.97;GPSLongitude=77.59'));
  return Buffer.concat([b(0xff, 0xd8), withExif ? exif : Buffer.alloc(0), seg(0xc0, sof), seg(0xda, Buffer.from([1, 1, 0, 0, 63, 0])), Buffer.from([1, 2, 3]), b(0xff, 0xd9)]);
}

describe('template and country catalogues', () => {
  test('50 distinct templates = 10 layouts x 5 palettes; exactly 5 are free and each looks different', () => {
    assert.equal(TPL.TEMPLATES.length, 50); assert.equal(new Set(TPL.TEMPLATES.map((t) => t.id)).size, 50);
    assert.equal(TPL.FREE_IDS.length, 5); assert.equal(new Set(TPL.FREE_IDS.map((id) => TPL.getTemplate(id).layout)).size, 5, 'free layouts differ'); assert.equal(new Set(TPL.FREE_IDS.map((id) => TPL.getTemplate(id).palette || TPL.getTemplate(id).accent)).size, 5, 'free colours differ');
    for (const id of TPL.FREE_IDS) assert.ok(TPL.isFree(id)); assert.equal(TPL.TEMPLATES.filter((t) => TPL.isFree(t.id)).length, 5); assert.ok(TPL.isFree(TPL.DEFAULT_ID));
    assert.ok(!TPL.getTemplate('nope')); assert.ok(!TPL.getTemplate('__proto__')); assert.ok(!TPL.isFree('__proto__'));
  });
  test('15 country profiles; only Standard is free; every profile is complete', () => {
    const ids = Object.keys(COUNTRY.COUNTRIES); assert.equal(ids.length, 15); const cat = COUNTRY.catalog(); assert.deepEqual(cat.filter((c) => c.free).map((c) => c.id), ['standard']);
    for (const id of ids) { const c = COUNTRY.COUNTRIES[id]; assert.ok(['A4', 'LETTER'].includes(c.paper), id); assert.ok(['mon', 'num'].includes(c.dates), id); assert.ok(['never', 'optional'].includes(c.photo), id); assert.ok(c.order.includes('experience'), id); assert.ok(c.name && c.doc, id); }
    assert.equal(COUNTRY.COUNTRIES.us.photo, 'never'); assert.equal(COUNTRY.COUNTRIES.us.paper, 'LETTER'); assert.equal(COUNTRY.COUNTRIES.de.paper, 'A4'); assert.equal(COUNTRY.get('__proto__'), null); assert.equal(COUNTRY.get('constructor'), null);
  });
  test('date conversion and personal fields follow the country', () => {
    assert.equal(COUNTRY.convertDates('Jan 2024 – Present', 'num'), '01/2024 – Present'); assert.equal(COUNTRY.convertDates('Jan 2024 – Present', 'mon'), 'Jan 2024 – Present');
    const us = COUNTRY.personalLine(COUNTRY.get('us'), { dob: '1 May 1990', nationality: 'X' }); assert.equal(us.line, ''); assert.deepEqual(us.used, []); assert.ok(us.dropped.includes('dob'));
    const de = COUNTRY.personalLine(COUNTRY.get('de'), { dob: '1 May 1990', nationality: 'Indian' }); assert.match(de.line, /1 May 1990/); assert.equal(COUNTRY.personalLine(COUNTRY.get('de'), {}).line, '');
  });
});

describe('photo handling', () => {
  test('a clean JPEG passes, metadata is stripped, size and type are enforced', () => {
    const ok = photoLib.parsePhoto(jpeg()); assert.equal(ok.ok, true, ok.error); assert.ok(!ok.photo.data.includes(Buffer.from('GPSLatitude')), 'EXIF/GPS removed'); assert.equal(ok.photo.type, 'jpg');
    assert.equal(photoLib.parsePhoto(jpeg().toString('base64')).ok, true); assert.equal(photoLib.parsePhoto(Buffer.from('not an image')).ok, false); assert.equal(photoLib.parsePhoto(Buffer.concat([jpeg(), Buffer.alloc(800 * 1024)])).ok, false); assert.equal(photoLib.parsePhoto(jpeg(20, 20)).ok, false); assert.equal(photoLib.parsePhoto('').ok, false);
  });
});

describe('rendering every look', () => {
  let model, tmp; before(async () => { tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'nv-r-')); model = R.buildModel(idealText(await extractFile(CLEAN))); }); after(() => fs.rmSync(tmp, { recursive: true, force: true }));
  test('all 50 templates render docx+pdf+txt that an ATS reads cleanly, within 2 pages', async () => {
    const { checklist } = require('../engine/atsbot'); const P = require('../engine/data/ats-profiles'); let n = 0;
    for (const t of TPL.TEMPLATES) { const w = await render.writeAll(model, tmp, 't' + n++, { template: t.id, country: 'standard', detail: true }); assert.ok(w.format.pages <= 2, t.id);
      for (const k of ['docx', 'pdf']) { const ex = await extractFile(w.files[k]); const bad = checklist(ex, P.workday).items.filter((i) => !i.pass).map((i) => i.id); assert.deepEqual(bad, [], `${t.id} ${k}`); } }
  });
  test('each country uses its paper, document label, date style and section order', async () => {
    for (const id of Object.keys(COUNTRY.COUNTRIES)) { const c = COUNTRY.COUNTRIES[id]; const w = await render.writeAll(model, tmp, 'c' + id, { template: 'classic-slate', country: id, detail: true }); assert.equal(w.format.paper, c.paper, id); assert.equal(w.format.docLabel, c.doc, id); assert.equal(w.format.dateStyle, c.dates, id);
      const mb = fs.readFileSync(w.files.pdf).toString('latin1').match(/\/MediaBox\s*\[\s*0\s+0\s+([\d.]+)/)[1]; assert.equal(Math.round(+mb) === 612, c.paper === 'LETTER', id);
      const txt = fs.readFileSync(w.files.txt, 'utf8'); if (c.dates === 'num') assert.ok(!/\b(Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec)[a-z]* (19|20)\d\d/.test(txt), id); }
  });
  test('photo only appears where the country allows it; nothing personal is printed unless typed', async () => {
    const photo = photoLib.parsePhoto(jpeg()).photo; const us = await render.writeAll(model, tmp, 'pus', { template: 'classic-slate', country: 'us', photo, detail: true }); assert.equal(us.format.photo, false); assert.ok(us.format.notes.some((n) => /photo/i.test(n)));
    const de = await render.writeAll(model, tmp, 'pde', { template: 'modern-indigo', country: 'de', photo, personal: { dob: '3 Feb 1991' }, detail: true }); assert.equal(de.format.photo, true); assert.match(fs.readFileSync(de.files.txt, 'utf8'), /3 Feb 1991/);
    const none = await render.writeAll(model, tmp, 'pno', { template: 'modern-indigo', country: 'de', detail: true }); assert.equal(none.format.photo, false); assert.ok(!/Date of birth|Nationality|Marital/.test(fs.readFileSync(none.files.txt, 'utf8')));
  });
  test('accented and non-Latin-1 names survive in docx, pdf and txt', async () => {
    const m = { ...model, name: 'Zoë Müller-Łukasz' }; const w = await render.writeAll(m, tmp, 'acc', { template: 'executive-teal', country: 'de', detail: true }); assert.match(fs.readFileSync(w.files.txt, 'utf8'), /Zoë Müller-Łukasz/);
    const e = await extractFile(w.files.docx); assert.match(JSON.stringify(e.blocks), /Zoë Müller/); const p = await extractFile(w.files.pdf); assert.match(JSON.stringify(p.blocks), /Zo.{1,3} M.{1,3}ller/);
  });
});

async function boot() {
  const mails = []; const out = fs.mkdtempSync(path.join(os.tmpdir(), 'nv-t8-')); const app = await createApp({ env: { NODE_ENV: 'test', TRUST_PROXY: '1', PAID_DAILY_CAP: '50' }, store: await createStore(), outRoot: out, mailer: { configured: true, send: async (m) => { mails.push(m); } }, analyzeFn: svc.run });
  await new Promise((r) => app.server.listen(0, '127.0.0.1', r)); const base = `http://127.0.0.1:${app.server.address().port}`; let ipN = 0;
  const client = () => { let cookie = ''; const ip = `10.8.${Math.floor(++ipN / 250)}.${ipN % 250}`; const c = { async call(method, p, body) { const res = await fetch(base + p, { method, headers: { 'content-type': 'application/json', 'x-forwarded-for': ip, ...(cookie ? { cookie } : {}) }, body: body === undefined ? undefined : JSON.stringify(body) }); const sc = res.headers.getSetCookie ? res.headers.getSetCookie() : []; if (sc.length) cookie = sc.map((x) => x.split(';')[0]).join('; '); const text = await res.text(); let json = null; try { json = JSON.parse(text); } catch (e) { /* */ } return { status: res.status, json, text }; }, post: (p, b) => c.call('POST', p, b), get: (p) => c.call('GET', p) }; return c; };
  const signup = async (c, email) => { await c.post('/api/auth/signup', { email, password: PW, name: 'T' }); const code = [...mails].reverse().find((m) => m.to.toLowerCase() === email.toLowerCase()).text.match(/code is (\d{6})/)[1]; const v = await c.post('/api/auth/verify', { email, code }); assert.equal(v.status, 200); return v.json.user; };
  const markPaid = (id) => app.store.run('UPDATE users SET paid_at = ? WHERE id = ?', [Date.now(), id]);
  return { app, base, client, signup, markPaid, close: () => app.close() };
}
const BODY = { fileName: 'r.docx', fileB64: DOCX, company: 'NVIDIA', role: 'Data Engineer', jd: JD };

describe('server: free vs paid entitlement', () => {
  let h; before(async () => { h = await boot(); }); after(() => h.close());
  test('catalogue needs a login, lists 50 templates and 15 countries, and says who is paid', async () => {
    assert.equal((await h.client().get('/api/templates')).status, 401); const c = h.client(); await h.signup(c, 'cat@example.com'); const r = await c.get('/api/templates'); assert.equal(r.status, 200);
    assert.equal(r.json.templates.length, 50); assert.equal(r.json.templates.filter((t) => t.free).length, 5); assert.equal(r.json.countries.length, 15); assert.equal(r.json.paid, false);
  });
  test('unpaid: paid templates and country formats are refused (402) BEFORE the free trial is spent', async () => {
    const c = h.client(); await h.signup(c, 'lock@example.com'); const locked = TPL.TEMPLATES.find((t) => !t.free).id;
    for (const extra of [{ template: locked }, { country: 'uk' }, { template: locked, country: 'de' }]) { const r = await c.post('/api/analyze', { ...BODY, ...extra }); assert.equal(r.status, 402, JSON.stringify(extra)); assert.equal(r.json.paymentRequired, true); }
    assert.equal((await c.get('/api/me')).json.user.trialAvailable, true, 'trial untouched by the refused attempts');
    assert.equal((await c.post('/api/analyze', { ...BODY, template: 'nope' })).status, 400); assert.equal((await c.post('/api/analyze', { ...BODY, country: 'zz' })).status, 400);
  });
  test('unpaid: first run with a FREE template + Standard works; afterwards everything asks for payment', async () => {
    const c = h.client(); await h.signup(c, 'free@example.com'); const free = TPL.FREE_IDS[2];
    const a = await c.post('/api/analyze', { ...BODY, template: free, country: 'standard' }); assert.equal(a.status, 200, a.text.slice(0, 200)); assert.equal(a.json.format.template, free); assert.equal(a.json.format.country, 'standard'); assert.equal(a.json.account.trialAvailable, false);
    for (const [p, b] of [['/api/analyze', BODY], ['/api/peek', { fileName: 'r.docx', fileB64: DOCX }], ['/api/detect', { company: 'NVIDIA' }], ['/api/jdPreview', { jd: JD, role: 'x' }]]) { const r = await c.post(p, b); assert.equal(r.status, 402, p); assert.equal(r.json.paymentRequired, true, p); assert.equal(r.json.priceUsd, 24.99); }
  });
  test('unpaid after the trial: can still switch between the 5 free looks for free, never to a locked one', async () => {
    const c = h.client(); await h.signup(c, 'swap@example.com'); const a = await c.post('/api/analyze', BODY); assert.equal(a.status, 200); const run = a.json.files.docx.split('/')[0];
    for (const id of TPL.FREE_IDS) { const r = await c.post('/api/render', { run, template: id, country: 'standard' }); assert.equal(r.status, 200, id + r.text.slice(0, 200)); assert.equal(r.json.format.template, id); assert.ok(r.json.files.docx && r.json.files.pdf); }
    const locked = TPL.TEMPLATES.find((t) => !t.free).id; assert.equal((await c.post('/api/render', { run, template: locked })).status, 402); assert.equal((await c.post('/api/render', { run, country: 'uk' })).status, 402);
    assert.equal((await c.post('/api/render', { run: '../x' })).status, 400); assert.equal((await c.post('/api/render', { run: 'doesnotexist' })).status, 404);
  });
  test('paid: every one of the 50 templates and all 15 countries are allowed, with photo and personal details', async () => {
    const c = h.client(); const u = await h.signup(c, 'paid@example.com'); const a = await c.post('/api/analyze', BODY); assert.equal(a.status, 200); const run = a.json.files.docx.split('/')[0]; await h.markPaid(u.id);
    assert.equal((await c.get('/api/templates')).json.paid, true); const photo = jpeg().toString('base64');
    for (const t of TPL.TEMPLATES) { const r = await c.post('/api/render', { run, template: t.id, country: 'standard' }); assert.equal(r.status, 200, t.id); assert.equal(r.json.format.template, t.id); }
    for (const id of Object.keys(COUNTRY.COUNTRIES)) { const r = await c.post('/api/render', { run, template: 'sidebar-crimson', country: id, photo, personal: { dob: '1 Jan 1990' } }); assert.equal(r.status, 200, id); assert.equal(r.json.format.country, id); assert.equal(r.json.format.photo, COUNTRY.COUNTRIES[id].photo === 'optional'); }
    assert.equal((await c.post('/api/render', { run, photo: 'AAAA' })).status, 400, 'bad photo rejected');
    assert.equal((await c.post('/api/peek', { fileName: 'r.docx', fileB64: DOCX })).status, 200, 'paid users keep full access to the wizard');
  });
  test('another user cannot re-render someone else\'s analysis', async () => {
    const a = h.client(), b = h.client(); await h.signup(a, 'own@example.com'); await h.signup(b, 'thief@example.com'); const r = await a.post('/api/analyze', BODY); const run = r.json.files.docx.split('/')[0];
    assert.equal((await b.post('/api/render', { run })).status, 404); assert.equal((await h.client().post('/api/render', { run })).status, 401);
  });
});
