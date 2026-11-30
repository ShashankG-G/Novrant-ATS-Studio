'use strict';
/** Hard test matrix: resumes x templates x countries x photo/personal. Writes JSON results; exits 1 on any failure.
 *  usage: node scripts/matrix.js <out.json> [--quick] */
const fs = require('fs'); const path = require('path'); const os = require('os');
const { extractFile } = require('../engine/extract'); const { idealText, fidelity } = require('../engine/sim'); const PROFILES = Object.values(require('../engine/data/ats-profiles'));
const R = require('../engine/rebuild'); const render = require('../engine/render'); const { checklist } = require('../engine/atsbot'); const TPL = require('../engine/templates'); const COUNTRY = require('../engine/countries');
const { writePersonas } = require('../tests/fixtures/personas');
const outFile = process.argv[2] || '/tmp/matrix.json'; const quick = process.argv.includes('--quick');
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'mx-')); const PHOTO = process.env.MX_PHOTO ? fs.readFileSync(process.env.MX_PHOTO).toString('base64') : null;
const nums = (t) => new Set((String(t).match(/\d[\d,.]*/g) || []).map((x) => x.replace(/[,.]+$/, '')));
const tIds = TPL.TEMPLATES.map((t) => t.id); const cIds = Object.keys(COUNTRY.COUNTRIES);
function pdfPaper(f) { const b = fs.readFileSync(f).toString('latin1'); const m = b.match(/\/MediaBox\s*\[\s*0\s+0\s+([\d.]+)\s+([\d.]+)\s*\]/); if (!m) return '?'; const w = Math.round(+m[1]); return w === 595 || w === 596 ? 'A4' : w === 612 ? 'LETTER' : 'w' + w; }
const fails = []; const rows = []; let n = 0;
async function one(res, tid, cid, opts = {}) {
  const t0 = Date.now(); const key = `${res.id}|${tid}|${cid}${opts.photo ? '|photo' : ''}${opts.personal ? '|personal' : ''}`; const f = [];
  try {
    const w = await render.writeAll(res.model, tmp, `x${n++}`, { template: tid, country: cid, photo: opts.photo ? require('../engine/photo').parsePhoto(PHOTO).photo : undefined, personal: opts.personal || {}, detail: true });
    const fm = w.format; const eD = await extractFile(w.files.docx), eP = await extractFile(w.files.pdf); const txt = fs.readFileSync(w.files.txt, 'utf8');
    if (fm.pages > res.pageBudget) f.push(`pages ${fm.pages} > ${res.pageBudget}`);
    const want = COUNTRY.COUNTRIES[cid].paper; if (pdfPaper(w.files.pdf) !== want) f.push(`paper ${pdfPaper(w.files.pdf)} != ${want}`);
    let minFid = 100;
    for (const [lab, ex] of [['docx', eD], ['pdf', eP]]) {
      const cl = checklist(ex, PROFILES[0], { photo: !!fm.photo }); const bad = cl.items.filter((i) => !i.pass).map((i) => i.id); if (bad.length) f.push(`${lab} checklist: ${bad.join(',')}`);
      for (const p of PROFILES) { const s = fidelity(ex, p).score; if (s < minFid) minFid = s; if (s < 88) f.push(`${lab} fidelity ${s} on ${p.id || p.name}`); }
    }
    const plain = [eD, eP].map((e) => ((e.blocks && e.blocks.items) || []).map((b) => b.text || '').join('\n')).join('\n') + '\n' + txt;
    for (const must of [res.name, res.email, ...res.companies]) if (!plain.includes(must) && !plain.replace(/\s+/g, ' ').includes(must)) f.push(`missing "${must}"`);
    // no invented numbers
    const src = nums(res.source + ' ' + Object.values(opts.personal || {}).join(' ')); const extra = [...nums(txt)].filter((x) => !src.has(x) && !/^(0?[1-9]|1[0-2])$/.test(x) && !/^(19|20)\d\d$/.test(x));
    if (extra.length) f.push('invented numbers: ' + extra.slice(0, 5).join(','));
    // date style
    const txtNoPers = txt.split('\n').filter((l) => !/Date of birth|Geburtsdatum|Born/i.test(l)).join('\n');
    if (fm.dateStyle === 'num' && /\b(Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec)[a-z]*\.? (19|20)\d\d/.test(txtNoPers)) f.push('month names left in numeric-date country');
    if (fm.dateStyle === 'mon' && /\b(0[1-9]|1[0-2])\/(19|20)\d\d\b/.test(res.source) === false && /\b(0[1-9]|1[0-2])\/(19|20)\d\d\b/.test(txt)) f.push('numeric dates in month-style country');
    // photo policy
    const pol = COUNTRY.COUNTRIES[cid].photo; if (opts.photo && pol === 'never' && fm.photo) f.push('photo used where policy is never'); if (opts.photo && pol === 'optional' && !fm.photo) f.push('photo dropped though allowed'); if (!opts.photo && fm.photo) f.push('photo appeared uninvited');
    // personal fields
    const allowed = new Set(COUNTRY.COUNTRIES[cid].personal); for (const k of Object.keys(opts.personal || {})) { const val = opts.personal[k]; const shown = txt.includes(val); if (allowed.has(k) && !shown) f.push(`personal ${k} missing`); if (!allowed.has(k) && shown) f.push(`personal ${k} printed where not allowed`); }
    if (!opts.personal) for (const k of ['Date of birth', 'Nationality', 'Marital']) if (txt.includes(k)) f.push('personal label printed uninvited: ' + k);
    // hidden/white text
    if (/<w:color w:val="FFFFFF"/i.test(fs.readFileSync(w.files.docx).toString('latin1')) === true) { /* docx is zipped; deep check handled by checklist hidden-text item */ }
    rows.push({ key, pages: fm.pages, scale: fm.scale, minFid, ms: Date.now() - t0, ok: !f.length });
  } catch (e) { f.push('exception ' + (e.stack || e).toString().split('\n').slice(0, 2).join(' ')); rows.push({ key, ok: false }); }
  if (f.length) fails.push({ key, f });
}
(async () => {
  const resumes = []; const real = '/mnt/user-data/uploads/08e51849-Shashank_Resume.pdf';
  const pers = await writePersonas(path.join(tmp, 'p')); const list = [{ id: 'real-shashank', file: real, budget: 2 }, ...pers.map((p) => ({ id: p.id, file: p.file, budget: 2 }))];
  for (const r of list) { const ex = await extractFile(r.file); const text = idealText(ex); const model = R.buildModel(text); const em = (text.match(/[\w.+-]+@[\w-]+\.[\w.]+/) || [''])[0];
    const companies = (model.experience || []).map((e) => e.company).filter((c) => c && c.length > 3).slice(0, 3); resumes.push({ id: r.id, model, source: text, name: model.name, email: em, companies, pageBudget: r.budget }); }
  const PERS = { dob: '12 March 1994', nationality: 'Test Nationality', maritalStatus: 'Single', address: 'Test Street, Test City', visa: 'Work permit holder' };
  const plan = [];
  for (const r of resumes) {
    if (r.id === 'real-shashank' && !quick) { for (const t of tIds) for (const c of cIds) plan.push([r, t, c, {}]); }
    else { tIds.forEach((t, i) => plan.push([r, t, cIds[i % cIds.length], {}])); for (const c of cIds) plan.push([r, 'classic-slate', c, {}], [r, 'sidebar-teal', c, {}]); }
    // photo + personal on every country, rotating templates
    cIds.forEach((c, i) => { plan.push([r, tIds[(i * 7) % tIds.length], c, { photo: !!PHOTO && true, personal: PERS }]); });
    if (quick && r.id !== 'real-shashank') {}
  }
  const seen = new Set(); const uniq = plan.filter(([r, t, c, o]) => { const k = `${r.id}|${t}|${c}|${!!o.photo}|${!!o.personal}`; if (seen.has(k)) return false; seen.add(k); return true; });
  const todo = quick ? uniq.filter((_, i) => i % 6 === 0) : uniq; console.log('combos', todo.length); const t0 = Date.now();
  for (const [r, t, c, o] of todo) { await one(r, t, c, o); if (n % 100 === 0) console.log(n, 'done', fails.length, 'failing', Math.round((Date.now() - t0) / 1000) + 's'); }
  fs.writeFileSync(outFile, JSON.stringify({ total: rows.length, failed: fails.length, resumes: resumes.map((r) => r.id), templates: tIds.length, countries: cIds.length, fails, rows }, null, 0));
  console.log(`DONE ${rows.length} combos, ${fails.length} failing`); fs.rmSync(tmp, { recursive: true, force: true }); process.exit(fails.length ? 1 : 0);
})();
