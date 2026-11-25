'use strict';
/** Shared by the Electron main process and the local web server: the only place the UI talks to the engine. */
const fs = require('fs'); const path = require('path'); const os = require('os');
const { analyze } = require('../engine/pipeline'); const { extractFile } = require('../engine/extract');
const { resolveATS } = require('../engine/detect'); const COMPANIES = require('../engine/data/companies'); const PROFILES = require('../engine/data/ats-profiles');
const { idealText, fidelity } = require('../engine/sim'); const { parseResume, totalYears } = require('../engine/parse'); const { makeReport } = require('../engine/report'); const { analyzeJD } = require('../engine/jd');

const safeName = (n) => (n || 'resume').replace(/[^A-Za-z0-9._-]+/g, '_').slice(0, 80);
function stage(a) {
  const ext = (path.extname(String(a.fileName || '')).toLowerCase() || '.pdf');
  if (!['.pdf', '.docx', '.txt'].includes(ext)) throw new Error('Please upload a PDF, DOCX or TXT resume.');
  if (typeof a.fileB64 !== 'string' || !a.fileB64) throw new Error('No file received.');
  const buf = Buffer.from(a.fileB64, 'base64');
  if (!buf.length || buf.length > 8 * 1024 * 1024) throw new Error('The resume must be between 1 byte and 8 MB.');
  const head = buf.subarray(0, 4).toString('latin1');
  if (ext === '.pdf' && !buf.subarray(0, 1024).toString('latin1').includes('%PDF-')) throw new Error('That file is not a valid PDF.');
  if (ext === '.docx' && !head.startsWith('PK')) throw new Error('That file is not a valid DOCX.');
  if (ext === '.txt' && buf.includes(0)) throw new Error('That file is not a text file.');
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
    const r = await analyze({ file: f, company: a.company, applyUrl: a.applyUrl || undefined, role: a.role, jd: a.jd, apiKey: a.apiKey || undefined, claudeModel: a.model || undefined, outDir, onProgress, facts: a.facts, positioning: a.positioning, confirmedFacts: a.confirmedFacts });
    const report = makeReport(r, { company: a.company, role: a.role }); if (!r.fatal) { const rp = path.join(outDir, 'Novrant_Report.md'); fs.mkdirSync(outDir, { recursive: true }); fs.writeFileSync(rp, report); r.files = { ...r.files, report: rp }; }
    r.reportText = report; r.outDir = outDir; return JSON.parse(JSON.stringify(r, (k, v) => (k === 'apiKey' ? undefined : v)));
  } finally { try { fs.rmSync(path.dirname(f), { recursive: true, force: true }); } catch {} }
}
function jdPreview({ jd, role }) { const j = analyzeJD(jd || '', { role }); return { skills: j.skills.filter((s) => !s.soft).slice(0, 24).map((s) => ({ name: s.canonical, required: s.required })), years: j.yearsRequired, degree: j.degreeReq, seniority: j.seniority, knockouts: j.knockouts }; }
module.exports = { companies, detect, peek, run, jdPreview };
