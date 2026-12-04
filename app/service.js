'use strict';
/** Shared by the Electron main process and the local web server: the only place the UI talks to the engine. */
const fs = require('fs'); const path = require('path'); const os = require('os');
const { analyze } = require('../engine/pipeline'); const { extractFile } = require('../engine/extract');
const { resolveATS } = require('../engine/detect'); const COMPANIES = require('../engine/data/companies'); const PROFILES = require('../engine/data/ats-profiles');
const TPL = require('../engine/templates'); const COUNTRY = require('../engine/countries'); const renderLib = require('../engine/render'); const photoLib = require('../engine/photo');
const { idealText, fidelity } = require('../engine/sim'); const { parseResume, totalYears } = require('../engine/parse'); const { makeReport } = require('../engine/report'); const { analyzeJD } = require('../engine/jd');

const safeName = (n) => (n || 'resume').replace(/[^A-Za-z0-9._-]+/g, '_').slice(0, 80);
const badInput = (m) => Object.assign(new Error(m), { userInput: true });
function stage(a) {
  const ext = (path.extname(String(a.fileName || '')).toLowerCase() || '.pdf');
  if (!['.pdf', '.docx', '.txt'].includes(ext)) throw badInput('Please upload a PDF, DOCX or TXT resume.');
  if (typeof a.fileB64 !== 'string' || !a.fileB64) throw badInput('No file received.');
  const buf = Buffer.from(a.fileB64, 'base64');
  if (!buf.length || buf.length > 8 * 1024 * 1024) throw badInput('The resume must be between 1 byte and 8 MB.');
  const head = buf.subarray(0, 4).toString('latin1');
  if (ext === '.pdf' && !buf.subarray(0, 1024).toString('latin1').includes('%PDF-')) throw badInput('That file is not a valid PDF.');
  if (ext === '.docx' && !head.startsWith('PK')) throw badInput('That file is not a valid DOCX.');
  if (ext === '.txt' && buf.includes(0)) throw badInput('That file is not a text file.');
  const d = fs.mkdtempSync(path.join(os.tmpdir(), 'novrant-in-')); const f = path.join(d, 'resume' + ext); fs.writeFileSync(f, buf); return f;
}
const companies = () => ({ names: COMPANIES.map((c) => c.name), ats: Object.values(PROFILES).map((p) => ({ id: p.id, name: p.name })) });
function detect({ company, applyUrl }) { const r = resolveATS({ company, applyUrl }); return { id: r.ats, name: r.profile.name, confidence: r.confidence, via: r.via, evidence: r.evidence, ranking: r.profile.ranking, prefers: r.profile.prefers }; }
async function peek(a) {
  const f = stage(a); try { const ex = await extractFile(f); const t = idealText(ex); if (!t.trim()) return { ok: false, msg: 'No readable text. This looks like a scan or image: export a text-based PDF/DOCX.' };
    const p = parseResume(t); try { p.name = p.name || require('../engine/rebuild').buildModel(t).name; } catch {} const worst = Object.values(PROFILES).map((pr) => ({ id: pr.id, name: pr.name, score: fidelity(ex, pr).score })).sort((x, y) => x.score - y.score);
    return { ok: true, name: p.name, email: p.email, roles: p.experience.length, years: totalYears(p.experience), skills: p.skillItems.length, projects: p.projects.length, education: p.education.length, fileType: ex.fileType, worst: worst.slice(0, 3), unreadableBy: worst.filter((w) => w.score < 80).length, total: worst.length, signals: { columns: !!ex.signals.columns, tables: ex.signals.tables || 0, textboxes: ex.signals.textboxes || 0, headerContact: ex.signals.headerHasContact || ex.signals.footerHasContact, hidden: (ex.signals.hidden.white.length + ex.signals.hidden.tiny.length + ex.signals.hidden.vanish.length) > 0 } };
  } finally { try { fs.rmSync(path.dirname(f), { recursive: true, force: true }); } catch {} }
}
async function run(a, outRoot, onProgress) {
  const f = stage(a); const stamp = new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19); const outDir = path.join(outRoot, `${stamp}_${safeName(a.company || 'target')}`);
  try {
    const r = await analyze({ file: f, company: a.company, applyUrl: a.applyUrl || undefined, role: a.role, jd: a.jd, apiKey: a.apiKey || undefined, claudeModel: a.model || undefined, outDir, onProgress, facts: a.facts, positioning: a.positioning, confirmedFacts: a.confirmedFacts, template: a.template, country: a.country, photoB64: a.photoB64, personal: a.personal });
    if (r.model) { try { const m = JSON.parse(JSON.stringify(r.model, (k, v) => (k === 'raw' ? undefined : v))); fs.mkdirSync(outDir, { recursive: true }); fs.writeFileSync(path.join(outDir, 'model.json'), JSON.stringify({ model: m, company: a.company || '' })); } catch {} }
    const report = makeReport(r, { company: a.company, role: a.role }); if (!r.fatal) { const rp = path.join(outDir, 'Novrant_Report.md'); fs.mkdirSync(outDir, { recursive: true }); fs.writeFileSync(rp, report); r.files = { ...r.files, report: rp }; }
    r.reportText = report; r.outDir = outDir; return JSON.parse(JSON.stringify(r, (k, v) => (k === 'apiKey' ? undefined : v)));
  } finally { try { fs.rmSync(path.dirname(f), { recursive: true, force: true }); } catch {} }
}
function jdPreview({ jd, role }) { const j = analyzeJD(jd || '', { role }); return { skills: j.skills.filter((s) => !s.soft).slice(0, 24).map((s) => ({ name: s.canonical, required: s.required })), years: j.yearsRequired, degree: j.degreeReq, seniority: j.seniority, knockouts: j.knockouts }; }
/** Re-render an already analysed resume in another template/country: no AI calls, no analysis quota. */
async function render(a, runDir) {
  const f = path.join(runDir, 'model.json'); if (!fs.existsSync(f)) throw new Error('That analysis is no longer available. Please run it again.');
  const { model, company } = JSON.parse(fs.readFileSync(f, 'utf8'));
  const opts = { template: a.template, country: a.country, personal: a.personal || {}, detail: true };
  if (a.photoB64) { const pr = photoLib.parsePhoto(a.photoB64); if (!pr.ok) throw new Error(pr.error); opts.photo = pr.photo; }
  const tag = `${opts.template || TPL.DEFAULT_ID}${opts.country && opts.country !== 'standard' ? '_' + opts.country : ''}`;
  const base = `${(model.name || 'resume').replace(/[^A-Za-z0-9]+/g, '_')}_${(company || 'target').replace(/[^A-Za-z0-9]+/g, '_')}`.slice(0, 50) + '__' + tag;
  const r = await renderLib.writeAll(model, runDir, base, opts); return { files: r.files, format: r.format };
}
const catalog = () => ({ templates: TPL.catalog(), countries: COUNTRY.catalog(), freeTemplateIds: TPL.FREE_IDS, defaultTemplate: TPL.DEFAULT_ID });
module.exports = { stage, companies, detect, peek, run, jdPreview, render, catalog };
