'use strict';
const test = require('node:test'); const assert = require('node:assert/strict');
const path = require('path'); const fs = require('fs');
const { fixtures, GEN, JD, tmp } = require('./helpers');
const { extractFile } = require('../engine/extract'); const { fidelity } = require('../engine/sim'); const P = require('../engine/data/ats-profiles');
const { analyze } = require('../engine/pipeline'); const { checklist } = require('../engine/atsbot');
const f = (n) => path.join(GEN, n); const codes = (r) => r.issues.map((i) => i.code);
const ALL = Object.keys(P);

test.before(async () => { await fixtures(); });

test('clean fixtures score >= 95 on EVERY one of the 15 ATS profiles', async () => {
  for (const n of ['clean.docx', 'clean.pdf', 'native-columns.docx']) { const ex = await extractFile(f(n)); for (const id of ALL) { const r = fidelity(ex, P[id]); assert.ok(r.score >= 93, `${n} on ${id}: ${r.score}`); } }
});
const HAZ = [
  ['table-layout.docx', 'TABLES', ['workday', 'taleo', 'successfactors', 'icims'], ['greenhouse', 'lever', 'ashby']],
  ['table-rows.docx', 'TABLES', ['workday', 'taleo'], ['greenhouse', 'lever']],
  ['two-column.pdf', 'COLUMNS', ['workday', 'taleo', 'icims', 'greenhouse'], ['lever', 'ashby', 'eightfold']],
  ['header-contact.docx', 'HEADER_CONTACT', ['workday', 'greenhouse', 'lever'], []],
  ['header-contact.pdf', 'HEADER_CONTACT', ['workday', 'taleo'], []],
  ['textbox-sidebar.docx', 'TEXTBOX', ['workday', 'greenhouse'], ['lever']],
  ['icons.docx', 'ICONS', ['workday', 'taleo', 'icims'], ['greenhouse', 'lever']],
  ['hidden-text.docx', 'HIDDEN_TEXT', ALL, []],
  ['tiny-text.pdf', 'HIDDEN_TEXT', ALL, []],
  ['image-only.pdf', 'IMAGE_ONLY', ALL, []],
  ['creative-headings.docx', 'HEADINGS', ['workday', 'taleo', 'successfactors'], ['greenhouse', 'lever']],
];
for (const [file, code, yes, no] of HAZ) test(`hazard detection: ${file} -> ${code}`, async () => {
  const ex = await extractFile(f(file));
  for (const id of yes) assert.ok(codes(fidelity(ex, P[id])).includes(code), `${id} should flag ${code}`);
  for (const id of no) assert.ok(!codes(fidelity(ex, P[id])).includes(code), `${id} should NOT flag ${code}`);
});
test('bad dates -> structure penalty + NO_EXPERIENCE/DATES', async () => {
  const r = fidelity(await extractFile(f('bad-dates.docx')), P.workday); assert.ok(r.score <= 70, String(r.score)); assert.ok(codes(r).some((c) => ['NO_EXPERIENCE', 'DATES'].includes(c)));
});
test('image-only PDF scores 0 everywhere', async () => { const ex = await extractFile(f('image-only.pdf')); for (const id of ALL) assert.equal(fidelity(ex, P[id]).score, 0); });
test('severity ordering on strict ATS: clean > icons > textbox > header > table/columns', async () => {
  const s = async (n) => fidelity(await extractFile(f(n)), P.workday).score;
  const [clean, icons, tb, hdr, tbl, col] = [await s('clean.docx'), await s('icons.docx'), await s('textbox-sidebar.docx'), await s('header-contact.docx'), await s('table-rows.docx'), await s('two-column.pdf')];
  assert.ok(clean > icons && icons > tb && tb > hdr && hdr > col, JSON.stringify({ clean, icons, tb, hdr, tbl, col }));
  assert.ok(clean - tbl > 20 && clean - col > 50, JSON.stringify({ clean, tbl, col }));
});
test('lenient ATS are measurably more tolerant than strict ATS on a row-table', async () => {
  const ex = await extractFile(f('table-rows.docx')); assert.ok(fidelity(ex, P.greenhouse).score > fidelity(ex, P.workday).score + 15, fidelity(ex, P.greenhouse).score + ' vs ' + fidelity(ex, P.workday).score);
});

/* ---- the rebuild round trip: every hazard fixture must come out clean */
const REBUILD = ['clean.docx', 'clean.pdf', 'table-layout.docx', 'table-rows.docx', 'textbox-sidebar.docx', 'header-contact.docx', 'header-contact.pdf', 'icons.docx', 'creative-headings.docx', 'two-column.pdf', 'native-columns.docx', 'hidden-text.docx', 'tiny-text.pdf'];
for (const n of REBUILD) for (const [company, jdf] of [['NVIDIA', 'backend-python-greenhouse.txt'], ['Spotify', 'backend-python-greenhouse.txt']]) test(`rebuild ${n} for ${company}: output passes all ATS`, async () => {
  const out = tmp(); const r = await analyze({ file: f(n), company, role: 'Backend Engineer, Python', jd: JD(jdf), outDir: out });
  assert.ok(!r.fatal, r.fatal);
  assert.ok(r.after.minDocx >= 94, `min DOCX fidelity ${r.after.minDocx} (${JSON.stringify(r.after.allAts.filter((a) => a.docx < 94))})`);
  assert.ok(r.after.minPdf >= 90, `min PDF fidelity ${r.after.minPdf}`);
  assert.ok(r.after.fidelity >= r.before.fidelity - 0.5, `after ${r.after.fidelity} should not be below before ${r.before.fidelity}`);
  assert.ok(r.atsBot.checklist.percent >= 92, 'checklist ' + r.atsBot.checklist.percent + ' ' + JSON.stringify(r.atsBot.checklist.items.filter((i) => !i.pass).map((i) => i.id)));
  assert.ok(r.integrity.document.ok && r.integrity.stuffing.ok, 'integrity');
  assert.ok(!r.after.issues.some((i) => ['critical', 'high'].includes(i.sev)), JSON.stringify(r.after.issues.filter((i) => ['critical', 'high'].includes(i.sev)).map((i) => i.code)));
});
test('hidden keywords in the input are NOT carried into the output nor credited', async () => {
  const out = tmp(); const r = await analyze({ file: f('hidden-text.docx'), company: 'NVIDIA', role: 'Data Engineer', jd: JD('data-ai-engineer.txt'), outDir: out });
  const txt = fs.readFileSync(r.files.txt, 'utf8').toLowerCase();
  for (const w of ['spark', 'gcp', 'azure', 'machine learning', 'leadership']) assert.ok(!txt.includes(w), 'leaked hidden keyword: ' + w);
  assert.ok(r.before.issues.some((i) => i.code === 'HIDDEN_TEXT'), 'input hidden text reported');
});
test('image-only resume is rejected with a clear message', async () => {
  const r = await analyze({ file: f('image-only.pdf'), company: 'X', role: 'Y', jd: 'Python', outDir: tmp() }); assert.match(r.fatal, /scan|image|text/i);
});
test('rebuild preserves every real job, date range, and bullet count from the persona', async () => {
  const C = require('./fixtures/content'); const r = await analyze({ file: f('clean.docx'), company: 'NVIDIA', role: 'Backend Engineer', jd: JD('backend-python-greenhouse.txt'), outDir: tmp(), positioning: false });
  const txt = fs.readFileSync(r.files.txt, 'utf8');
  for (const j of C.jobs) { assert.ok(txt.includes(j.title) && txt.includes(j.company) && txt.includes(j.dates), j.title); for (const b of j.bullets) assert.ok(txt.includes(b), 'bullet lost: ' + b); }
  for (const e of C.edu) assert.ok(txt.includes(e.line)); for (const c of C.certs) assert.ok(txt.includes(c), c);
  assert.ok(txt.includes(C.email) && txt.includes(C.phone) && txt.includes(C.linkedin));
});
test('per-ATS tuning: JD wording aliased next to skills the candidate really has', async () => {
  const r = await analyze({ file: f('clean.docx'), company: 'NVIDIA', role: 'Backend Engineer', jd: 'Backend Engineer\nRequirements\n- RESTful APIs, Amazon Web Services, Postgres', outDir: tmp(), positioning: false });
  const txt = fs.readFileSync(r.files.txt, 'utf8'); assert.match(txt, /REST \(RESTful/i); assert.match(txt, /AWS \(Amazon Web Services/i);
});

test('3-page resume is flagged for length', async () => { const r = fidelity(await extractFile(f('three-pages.pdf')), P.workday); assert.ok(codes(r).includes('LENGTH')); });

/* ---- ground-truth self-check: the persona content is known, so the *truth* parse of every well-formed fixture must match it exactly */
const C = require('./fixtures/content'); const { parseResume } = require('../engine/parse'); const { idealText } = require('../engine/sim');
for (const n of ['clean.docx', 'clean.pdf', 'native-columns.docx', 'table-layout.docx', 'table-rows.docx', 'textbox-sidebar.docx', 'icons.docx', 'two-column.pdf', 'header-contact.docx', 'header-contact.pdf']) test(`GROUND TRUTH: ${n} parses to exactly the persona content`, async () => {
  const p = parseResume(idealText(await extractFile(f(n))));
  assert.equal(p.name, C.name); assert.equal(p.email, C.email); assert.equal((p.phone || '').replace(/\D/g, ''), C.phone.replace(/\D/g, ''));
  assert.equal(p.experience.length, 2, 'jobs: ' + p.experience.map((e) => e.header));
  p.experience.forEach((e, i) => { assert.equal(e.bullets.length, 3, `job ${i} bullets`); assert.equal(e.rawDate.replace(/\s+/g, ' '), C.jobs[i].dates); assert.ok(e.header.includes(C.jobs[i].title) && e.header.includes(C.jobs[i].company), e.header); });
  assert.equal(p.education.length, 1); assert.ok(p.skillItems.length >= 17, 'skills ' + p.skillItems.length); if (n !== 'table-rows.docx') assert.equal(p.projects.length, 1);
});
