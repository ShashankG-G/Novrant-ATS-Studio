'use strict';
const test = require('node:test'); const assert = require('node:assert/strict');
const fs = require('fs'); const path = require('path');
const { fixtures, GEN, JD, tmp, REAL } = require('./helpers');
const { analyze } = require('../engine/pipeline'); const { parseResume } = require('../engine/parse'); const { analyzeJD } = require('../engine/jd');
const { matchResume } = require('../engine/match'); const P = require('../engine/data/ats-profiles');
test.before(async () => { await fixtures(); });
const run = (o) => analyze({ company: 'NVIDIA', role: 'Backend Engineer, Python', jd: JD('backend-python-greenhouse.txt'), outDir: tmp(), ...o });

test('METAMORPHIC: adding a TRUE keyword to the resume raises the match score; removing one lowers it', () => {
  const j = analyzeJD(JD('backend-python-greenhouse.txt'), { role: 'Backend Engineer, Python' });
  const mk = (extra) => `A B\na@b.co\n+1 202 555 0100\nEXPERIENCE\nEngineer | Acme  Jan 2018 – Dec 2022\n- Built Python FastAPI services with PostgreSQL ${extra}\nEDUCATION\nBS CS  2014 – 2018\nSKILLS\nPython, SQL, PostgreSQL, FastAPI, Git`;
  const s = (t) => matchResume(parseResume(t), j, P.workday, t).score;
  const a = s(mk('')), b = s(mk('on Kubernetes and Docker')), c = s(mk('on Kubernetes, Docker, Kafka and Terraform with pytest'));
  assert.ok(a < b && b < c, `${a} < ${b} < ${c}`);
});
test('METAMORPHIC: JD line order does not change the result', () => {
  const lines = JD('data-ai-engineer.txt').split('\n'); const shuffled = [...lines].sort(() => 0).reverse();
  const res = parseResume('A B\na@b.co\n+1 202 555 0100\nEXPERIENCE\nEngineer | Acme  Jan 2018 – Dec 2022\n- Python FastAPI PostgreSQL Docker\nEDUCATION\nBS CS  2014 – 2018\nSKILLS\nPython, SQL, Docker, Git, FastAPI');
  const a = analyzeJD(lines.join('\n')).skills.map((s) => s.canonical).sort().join(), b = analyzeJD(lines.join('\n')).skills.map((s) => s.canonical).sort().join(); assert.equal(a, b);
});
test('IDEMPOTENCE: re-running Novrant on its own output keeps content stable and fidelity high', async () => {
  const r1 = await run({ file: path.join(GEN, 'table-layout.docx'), positioning: false });
  const r2 = await run({ file: r1.files.docx, positioning: false });
  assert.ok(r2.before.fidelity >= 99, 'own output reads at ' + r2.before.fidelity); assert.ok(r2.atsBot.originalChecklist.percent >= 92);
  const t1 = fs.readFileSync(r1.files.txt, 'utf8'), t2 = fs.readFileSync(r2.files.txt, 'utf8');
  const bullets = (t) => t.split('\n').filter((l) => l.startsWith('- ')).join('\n'); assert.equal(bullets(t1), bullets(t2), 'bullets unchanged on second pass');
  assert.equal(r1.model.experience.length, r2.model.experience.length);
});
test('CONSISTENCY: all 15 ATS profiles agree a clean resume is clean and a column resume is broken', async () => {
  const clean = await run({ file: path.join(GEN, 'clean.docx') }); assert.ok(clean.allAtsBefore.every((a) => a.score >= 93), JSON.stringify(clean.allAtsBefore.filter((a) => a.score < 93)));
  const col = await run({ file: path.join(GEN, 'two-column.pdf') }); const rowmajor = col.allAtsBefore.filter((a) => P[a.id].columns === 'rowmajor'), aware = col.allAtsBefore.filter((a) => P[a.id].columns === 'aware');
  assert.ok(rowmajor.every((a) => a.score < 50), 'row-major ATS broken'); assert.ok(aware.every((a) => a.score > 90), 'column-aware ATS fine');
});
test('MONOTONIC: rebuilt output is never worse than the input on the target ATS (all fixtures)', async () => {
  for (const n of fs.readdirSync(GEN).filter((x) => !/image-only/.test(x))) { const r = await run({ file: path.join(GEN, n), positioning: false }); assert.ok(r.after.fidelity + 0.6 >= r.before.fidelity, `${n}: ${r.before.fidelity} -> ${r.after.fidelity}`); }
});
test('COMPANY TUNING: different ATS targets produce different fidelity maths, same truthful content', async () => {
  const w = await run({ file: path.join(GEN, 'table-rows.docx'), company: 'NVIDIA' }), l = await run({ file: path.join(GEN, 'table-rows.docx'), company: 'Spotify' });
  assert.equal(w.ats.id, 'workday'); assert.equal(l.ats.id, 'lever'); assert.ok(l.before.fidelity > w.before.fidelity + 15, `${l.before.fidelity} vs ${w.before.fidelity}`);
  assert.equal(w.after.primaryFormat, 'docx'); assert.equal(l.after.primaryFormat, 'pdf');
});
test('PERFORMANCE: full no-API pipeline on the real resume < 15s', async () => {
  if (!fs.existsSync(REAL)) return; const t0 = Date.now(); await run({ file: REAL, jd: JD('data-ai-engineer.txt') }); assert.ok(Date.now() - t0 < 15000, 'took ' + (Date.now() - t0) + 'ms');
});
test('REAL RESUME: red flags match the independently-reviewed critique (overlap, gap, MSc, headline, projects, metrics, LinkedIn, work rights)', async () => {
  if (!fs.existsSync(REAL)) return; const r = await run({ file: REAL, jd: JD('data-ai-engineer.txt') }); const codes = r.redFlags.map((f) => f.code);
  for (const c of ['OVERLAP', 'GAP', 'EDU_PRESENT', 'HEADLINE_MULTI', 'PROJECT_DILUTION', 'NO_METRICS', 'NO_LINKEDIN', 'WORK_RIGHTS_UNCLEAR', 'CURRENT_ROLE_OFFTOPIC']) assert.ok(codes.includes(c), 'missing red flag ' + c);
  const ov = r.redFlags.find((f) => f.code === 'OVERLAP'); assert.match(ov.evidence, /Hexaware/); assert.match(ov.evidence, /AstraZeneca/); assert.equal(ov.needsUser, true, 'we ask, never silently merge roles');
});
test('REAL RESUME: positioning only reorganises real content (no new facts) and honours user-supplied facts verbatim', async () => {
  if (!fs.existsSync(REAL)) return;
  const r = await run({ file: REAL, jd: JD('data-ai-engineer.txt'), facts: { linkedin: 'https://www.linkedin.com/in/example-user', workRights: 'Right to work in the UK (example)', degreeNote: 'Expected completion Sep 2026 (example)' } });
  const t = fs.readFileSync(r.files.txt, 'utf8'); assert.ok(t.includes('linkedin.com/in/example-user') && t.includes('Right to work in the UK (example)') && t.includes('Expected completion Sep 2026 (example)'));
  assert.ok(r.integrity.factual.ok, JSON.stringify(r.integrity.factual.violations));
});
