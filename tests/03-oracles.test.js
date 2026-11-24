'use strict';
/** Third-party parsers as an independent oracle. Nothing here uses Novrant's own reader. */
const test = require('node:test'); const assert = require('node:assert/strict');
const fs = require('fs'); const path = require('path'); const { execFileSync } = require('child_process');
const { fixtures, GEN, JD, REAL, tmp, oracle } = require('./helpers');
const { analyze } = require('../engine/pipeline'); const C = require('./fixtures/content');
const squash = (s) => s.replace(/\s+/g, ' ').toLowerCase();
test.before(async () => { await fixtures(); });

/* --- premise validation: do real parsers actually choke on the hazards my simulator claims? */
test('PREMISE: python-docx (real library) does not see header-resident contact details in the body', () => {
  const o = oracle(path.join(GEN, 'header-contact.docx'));
  assert.ok(!o['python-docx-body'].includes(C.email), 'email absent from body'); assert.ok(o['python-docx-headerfooter'].includes(C.email), 'email is in the header');
});
test('PREMISE: python-docx body skips table and text-box content', () => {
  const t = oracle(path.join(GEN, 'table-layout.docx')); assert.ok(!t['python-docx-body'].includes('Python, Java, SQL'), 'skills hidden inside table'); assert.ok(t['python-docx-tables'].includes('Python, Java, SQL'));
  const x = oracle(path.join(GEN, 'textbox-sidebar.docx')); assert.ok(!x['python-docx-body'].includes('Python, Java, SQL'), 'skills hidden inside text box');
});
test('PREMISE: Poppler layout mode puts two columns on the SAME text line (so line-based parsers interleave them)', () => {
  const o = oracle(path.join(GEN, 'two-column.pdf')); const lines = o['pdftotext-layout'].split('\n');
  assert.ok(lines.some((l) => /CONTACT/.test(l) && /SUMMARY/.test(l)), 'sidebar heading and main heading share a line');
});
test('PREMISE: hidden white/tiny text IS extracted by real parsers (that is why stuffing is detectable and risky)', () => {
  const d = oracle(path.join(GEN, 'hidden-text.docx')); assert.ok(/kubernetes terraform spark/i.test(d['python-docx-body']));
  const p = oracle(path.join(GEN, 'tiny-text.pdf')); assert.ok(/kubernetes terraform spark/i.test(p['pdftotext']));
});

/* --- Novrant OUTPUT through the oracles */
async function outputs(file, company = 'NVIDIA', jd = 'backend-python-greenhouse.txt', opts = {}) { const r = await analyze({ file, company, role: 'Backend Engineer, Python', jd: JD(jd), outDir: tmp(), ...opts }); return r; }
function verifyPdf(o, r, label) {
  for (const parser of ['pdftotext', 'pdftotext-layout', 'pdfminer', 'pypdf']) {
    const t = squash(o[parser]); assert.ok(t.length > 500, `${label}/${parser}: extracted text too short`);
    assert.ok(t.includes(squash(r.model.name)), `${label}/${parser}: name`);
    assert.ok(t.replace(/\s/g, '').includes((r.candidate.email || '').toLowerCase()), `${label}/${parser}: email`);
    for (const e of r.model.experience) { assert.ok(t.replace(/\s/g, '').includes(e.dates.toLowerCase().replace(/\s/g, '')), `${label}/${parser}: dates ${e.dates}`); }
    assert.ok(!/page \d+ of/.test(t), 'no page-number footers');
  }
  // job order preserved (most recent first) in every parser
  for (const parser of ['pdftotext', 'pdfminer', 'pypdf']) { const al = (x) => x.toLowerCase().replace(/[^a-z0-9]/g, ''); const t = al(o[parser]); const idx = r.model.experience.map((e) => t.indexOf(al((e.title || '') + (e.company || '')).slice(0, 22))); assert.ok(idx.every((i) => i >= 0) && idx.every((v, i, a) => !i || v > a[i - 1]), `${label}/${parser}: role order ${idx}`); }
  const body = squash(o['pdftotext']).replace(/\s/g, ''); let ok = 0, n = 0; for (const e of r.model.experience) for (const b of e.bullets) { n++; if (body.includes(squash(b).replace(/\s/g, '').slice(0, 60))) ok++; } assert.ok(n === 0 || ok / n >= 0.97, `${label}: bullets intact ${ok}/${n}`);
}
function verifyDocx(o, r, label) {
  const b = squash(o['python-docx-body']); assert.ok(b.includes(squash(r.model.name)) && b.includes((r.candidate.email || '').toLowerCase()), label + ': contact in BODY (not header)');
  assert.equal(o['python-docx-tables'].trim(), '', label + ': no tables'); assert.equal(o['python-docx-headerfooter'].trim(), '', label + ': empty header/footer');
  for (const e of r.model.experience) assert.ok(b.includes(e.dates.toLowerCase()), `${label}: ${e.dates}`);
  for (const h of ['summary', 'skills', 'experience', 'education']) assert.ok(new RegExp('(^|\\n)\\s*' + h + '\\s*(\\n|$)', 'i').test(o['python-docx-body']), `${label}: heading ${h}`);
}
for (const n of ['clean.docx', 'table-layout.docx', 'table-rows.docx', 'textbox-sidebar.docx', 'header-contact.docx', 'icons.docx', 'two-column.pdf', 'header-contact.pdf', 'creative-headings.docx', 'hidden-text.docx']) test(`OUTPUT from ${n}: PDF+DOCX read correctly by Poppler, pdfminer, pypdf, python-docx`, async () => {
  const r = await outputs(path.join(GEN, n)); verifyPdf(oracle(r.files.pdf), r, n + ' pdf'); verifyDocx(oracle(r.files.docx), r, n + ' docx');
});
test('OUTPUT: LibreOffice opens the generated DOCX and renders every section (file validity)', () => {
  return analyze({ file: path.join(GEN, 'clean.docx'), company: 'NVIDIA', role: 'Backend Engineer', jd: JD('backend-python-greenhouse.txt'), outDir: tmp() }).then((r) => {
    const od = tmp(); execFileSync('soffice', ['--headless', '--convert-to', 'pdf', '--outdir', od, r.files.docx], { timeout: 120000, stdio: 'pipe' });
    const pdf = fs.readdirSync(od).find((x) => x.endsWith('.pdf')); assert.ok(pdf, 'LibreOffice produced a PDF'); const o = oracle(path.join(od, pdf));
    const t = squash(o.pdftotext); for (const w of [C.name, C.email, 'finlytics', 'cloudnest', 'mar 2021', 'education', 'skills']) assert.ok(t.includes(w.toLowerCase()), 'missing after LibreOffice render: ' + w);
    const pages = Number((execFileSync('pdfinfo', [path.join(od, pdf)]).toString().match(/Pages:\s+(\d+)/) || [])[1]); assert.ok(pages <= 2, 'pages ' + pages);
  });
});
/* --- the real resume */
test('REAL RESUME OUTPUT (no API): Poppler/pdfminer/pypdf/python-docx/LibreOffice all read name, email, phone, 3 roles, dates, order, bullets', { timeout: 300000 }, async () => {
  if (!fs.existsSync(REAL)) return;
  const r = await analyze({ file: REAL, company: 'NVIDIA', role: 'Data / AI Engineer (Python)', jd: JD('data-ai-engineer.txt'), outDir: tmp() });
  verifyPdf(oracle(r.files.pdf), r, 'real pdf'); verifyDocx(oracle(r.files.docx), r, 'real docx');
  const t = squash(oracle(r.files.pdf).pdftotext); for (const w of ['astrazeneca', 'hexaware', 'jockey club', 'novrant ai', 'university of liverpool', 'klE society'.toLowerCase(), '21 cfr part 11']) assert.ok(t.includes(w), 'real resume lost: ' + w);
  assert.ok(t.replace(/\s/g, '').includes('+919900099767'), 'phone');
});
