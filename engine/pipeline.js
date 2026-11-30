'use strict';
const path = require('path');
const fs = require('fs');
const PROFILES = require('./data/ats-profiles');
const { extractFile } = require('./extract');
const { resolveATS } = require('./detect');
const { fidelity, idealText } = require('./sim');
const { parseResume, totalYears } = require('./parse');
const { analyzeJD } = require('./jd');
const { matchResume, recruiterSearches } = require('./match');
const R = require('./rebuild');
const guard = require('./integrity');
const claude = require('./claude');
const { redFlags } = require('./redflags');
const { sectionMatrix, checklist } = require('./atsbot');
const photoLib = require('./photo'); const TPL = require('./templates'); const COUNTRY = require('./countries'); const render = require('./render');

const rnd1 = (x) => Math.round(x * 10) / 10;
function overall(match, fid) { return rnd1(match * (0.5 + 0.5 * fid / 100)); }
const band = (s) => (s >= 80 ? 'Strong' : s >= 65 ? 'Competitive' : s >= 50 ? 'Borderline' : 'Weak');

async function claudeTailor({ apiKey, model, mdl, jd, ats, fullText, log, missing, confirmed }) {
  const system = `You are Novrant's resume engine acting as a senior recruiter and resume writer with 10 years' experience. You rewrite ONLY from facts already present in the candidate's resume.
HARD RULES: never invent employers, titles, dates, tools, certifications, numbers, percentages, users or outcomes. Never add a skill the resume does not already show. Every digit in your output must already appear in the input resume.
FORMAT: rewrite every experience and project bullet with the Google XYZ formula: "Accomplished [X] as measured by [Y] by doing [Z]" expressed naturally as one sentence (e.g. "Kept 25+ validated GxP systems audit-ready across 3.1.2 to 3.1.4 releases by running change control and computer-system validation"). If the resume gives NO real measure for Y, still write the X-by-Z sentence using only real facts, set needs_metric=true and ask ONE short question that the candidate can answer to supply the real figure. Work the job's own wording in naturally ONLY where the candidate demonstrably did that work. <=32 words per bullet, plain text, no markdown, no special symbols. Keep the same number of bullets. Output JSON only.`;
  const payload = {
    target: { company: jd.company, role: jd.title, ats: ats.name },
    jd_required: jd.skills.filter((s) => s.required && !s.soft).slice(0, 14).map((s) => ({ skill: s.canonical, jd_wording: s.terms })),
    jd_preferred: jd.skills.filter((s) => !s.required && !s.soft).slice(0, 8).map((s) => s.canonical),
    keywords_missing_from_resume_do_not_add_unless_evidenced: (missing || []).slice(0, 8),
    candidate_confirmed_facts: (confirmed || []).map((c) => ({ about: c.about, fact: c.answer })),
    resume: { headline: mdl.headline, summary: mdl.summary, experience: mdl.experience.map((e, i) => ({ i, title: e.title, company: e.company, bullets: e.bullets })), projects: mdl.projects.map((e, i) => ({ i, title: e.title, bullets: e.bullets })) },
  };
  const user = `${JSON.stringify(payload)}\n\nReturn JSON: {"summary": "<=70 words, truthful, mirrors the role wording where true", "experience": [{"i":0,"bullets":[{"text":"...","needs_metric":false,"metric_question":""}]}], "projects": [{"i":0,"bullets":[{"text":"...","needs_metric":false,"metric_question":""}]}]}`;
  const r = await claude.askJSON({ apiKey, model, system, user, maxTokens: 12000 });
  return { json: r.json, usage: r.usage };
}
async function claudeRecruiter({ apiKey, model, jd, mdl, det, flags }) {
  const system = `Act as a senior recruiter with 10 years of experience hiring for this kind of role. Be blunt, specific and fair. You are given the resume, the job description analysis and deterministic findings. Never suggest lying; for each missing keyword say whether the candidate has honest evidence to add it. Output JSON only; plain text.`;
  const user = JSON.stringify({ role: jd.title, company: jd.company, jd_required: jd.skills.filter((s) => s.required).map((s) => s.canonical), jd_years: jd.yearsRequired, resume: { headline: mdl.headline, summary: mdl.summary, roles: mdl.experience.map((e) => ({ title: e.title, company: e.company, dates: e.dates, bullets: e.bullets })), projects: mdl.projects.map((p) => ({ title: p.title, dates: p.dates, bullets: p.bullets })), skills: mdl.skills }, deterministic: { novrant_match_score: det.match.score, missing_required: det.gaps.map((g) => g.skill), flags: flags.map((f) => f.code) } }) +
    `\n\nReturn JSON: {"score":0-100,"verdict":"one line","how_a_recruiter_reads_you":"2-3 sentences","top5_missing_keywords":[{"keyword":"","why_it_matters":"","honest_status":"have_evidence_add_it|adjacent_reframe|real_gap_build_it"}],"biggest_risks":["..."],"quick_wins":["..."]}`;
  const r = await claude.askJSON({ apiKey, model, system, user, maxTokens: 8000 });
  return { json: r.json, usage: r.usage };
}
async function claudeInterview({ apiKey, model, jd, mdl, gaps, years }) {
  const system = `Act as the hiring manager for this specific role. Ask the 3 hardest technical questions you would really ask this candidate (target the places where their resume is thinnest against the JD, plus depth on what they claim). Then write the perfect answer for each, in the candidate's first-person voice, grounded ONLY in their real background and the JD. If the honest answer involves a gap, show how to be truthful and still strong (closest real experience, how you would ramp, what you would check first). Never invent experience, numbers or tools. Output JSON only; plain text.`;
  const user = JSON.stringify({ role: jd.title, company: jd.company, jd_required: jd.skills.filter((s) => s.required).map((s) => s.canonical), jd_text_len: jd.length, candidate: { years, roles: mdl.experience.map((e) => ({ title: e.title, company: e.company, bullets: e.bullets })), projects: mdl.projects.map((p) => ({ title: p.title, bullets: p.bullets })), skills: mdl.skills }, gaps: gaps.map((g) => g.skill) }) +
    `\n\nReturn JSON: {"questions":[{"question":"","why_you_ask":"","perfect_answer":"","traps_to_avoid":"","evidence_used":["resume fact 1"]}]}`;
  const r = await claude.askJSON({ apiKey, model, system, user, maxTokens: 12000 });
  return { json: r.json, usage: r.usage };
}
async function claudePlaybook({ apiKey, model, mdl, jd, gaps, ats, yearsFound }) {
  const system = `You are an honest career strategist inside Novrant. You help candidates win LEGITIMATELY and aggressively: sharper positioning, evidence-based gap closing, recruiter outreach, knockout-question prep. You never suggest lying, hidden text, fake experience or bypassing security. Output JSON only. Plain text, no markdown.`;
  const user = JSON.stringify({ role: jd.title, company: jd.company, ats: ats.name, knockouts: jd.knockouts, candidate_years: yearsFound, candidate_headline: mdl.headline, candidate_roles: mdl.experience.map((e) => `${e.title} @ ${e.company}`), candidate_projects: mdl.projects.map((p) => p.title), missing_required_skills: gaps.map((g) => g.skill) }) +
    `\n\nReturn JSON: {"positioning":"2 sentences: the honest angle that makes this candidate stand out for this role","gap_plan":[{"skill":"","honest_move":"a concrete 1-2 week action that produces real evidence (project, cert, contribution) and where to show it on the resume"}],"knockout_prep":[{"question":"","how_to_answer_honestly":""}],"recruiter_note":"max 70 words LinkedIn/email note to a recruiter or hiring manager, truthful, specific","referral_ask":"max 40 words message to an employee for a referral"}`;
  const r = await claude.askJSON({ apiKey, model, system, user, maxTokens: 8000 });
  return { json: r.json, usage: r.usage };
}

/**
 * analyze(): the whole Novrant flow.
 * opts: { file, company, role, jd, applyUrl, forceAts, apiKey, claudeModel, outDir, onProgress }
 */
async function analyze(opts) {
  const step = (s) => opts.onProgress && opts.onProgress(s);
  const out = { warnings: [], claude: { used: false, calls: 0, inTokens: 0, outTokens: 0 } };
  step('Reading your resume');
  let ex; try { ex = await extractFile(opts.file); } catch (e) { out.fatal = /unreasonable size|too many parts/.test(String(e && e.message)) ? 'That file is not a normal resume document (it unpacks to an unreasonable size).' : 'We could not read that file. Please upload a normal PDF, DOCX or TXT resume.'; return out; }
  out.file = { type: ex.fileType, signals: ex.signals };
  const ideal = idealText(ex); const parsed = parseResume(ideal);
  if (!ideal.trim()) { out.fatal = 'No readable text. This file is probably a scan/image. Export a text-based PDF or DOCX.'; return out; }
  step('Identifying the ATS');
  const ats = resolveATS({ company: opts.company, applyUrl: opts.applyUrl, forceAts: opts.forceAts });
  out.ats = { id: ats.ats, name: ats.profile.name, confidence: ats.confidence, via: ats.via, evidence: ats.evidence, ranking: ats.profile.ranking, knockouts: ats.profile.knockouts };
  step('Reverse-engineering how that ATS reads your file');
  const fidT = fidelity(ex, ats.profile);
  out.before = { fidelity: fidT.score, issues: fidT.issues, notes: fidT.notes, parts: fidT.parts };
  out.allAtsBefore = Object.values(PROFILES).map((p) => ({ id: p.id, name: p.name, score: fidelity(ex, p).score }));
  step('Analysing the job description');
  const jd = analyzeJD(opts.jd || '', { role: opts.role, company: opts.company });
  out.jd = jd;
  step('Finding what is missing');
  const mB = matchResume(parsed, jd, ats.profile, fidT.simText);
  const sB = recruiterSearches(jd, fidT.simText);
  out.before.match = mB; out.before.searches = sB; out.before.overall = overall(mB.score, fidT.score);
  out.candidate = { name: parsed.name, email: parsed.email, years: mB.yearsFound, titles: parsed.experience.map((e) => e.title) };

  step('Rebuilding for ' + ats.profile.name);
  const model0 = R.buildModel(ideal);
  const { model: model1, changes } = R.tailorDeterministic(model0, jd, ats.profile, ideal);
  let model = model1; const allChanges = [...changes]; const violations = [];
  if (opts.apiKey) {
    try {
      step('Claude is tailoring bullets (truth-checked)');
      const t = await claudeTailor({ apiKey: opts.apiKey, model: opts.claudeModel, mdl: model, jd, ats: ats.profile, fullText: ideal, missing: mB.gaps.map((g) => g.skill), confirmed: opts.confirmedFacts });
      out.claude.used = true; out.claude.calls++; out.claude.inTokens += t.usage.input_tokens || 0; out.claude.outTokens += t.usage.output_tokens || 0;
      const J = t.json; const corpus = ideal.replace(/\s+/g, ' ') + ' ' + model0.certifications.join(' ') + ' ' + model0.languages.join(' ') + ' ' + (opts.confirmedFacts || []).map((c) => c.answer).join(' ');
      if (J.summary) { const g = guard.checkText(corpus, J.summary); if (g.ok) { model.summary = J.summary; allChanges.push('Rewrote summary toward the role (truth-checked)'); } else violations.push({ where: 'summary', ...g }); }
      out.metricQuestions = [];
      const apply = (list, arr, label) => (list || []).forEach((u) => { const t0 = arr[u.i]; if (!t0 || !Array.isArray(u.bullets) || u.bullets.length !== t0.bullets.length) { if (t0) violations.push({ where: label + u.i, violations: [{ type: 'bullet-count-mismatch' }] }); return; }
        u.bullets.forEach((bo, k) => { const b = typeof bo === 'string' ? bo : (bo.text || ''); const g = guard.checkText(corpus, b);
          if (g.ok && b.trim()) { if (b.trim() !== t0.bullets[k]) { t0.bullets[k] = b.trim(); allChanges.push(`XYZ rewrite: ${label} ${u.i + 1}, bullet ${k + 1}`); } if (bo.needs_metric) out.metricQuestions.push({ where: `${label} ${u.i + 1} (${t0.title || ''}) bullet ${k + 1}`, bullet: b.trim(), question: bo.metric_question || 'What is the real measurable result?' }); }
          else violations.push({ where: `${label}${u.i}.b${k}`, bullet: b, violations: g.violations }); }); });
      apply(J.experience, model.experience, 'role'); apply(J.projects, model.projects, 'project');
    } catch (e) { out.warnings.push('Claude tailoring skipped: ' + e.message); }
  } else out.warnings.push('No API key: used deterministic tailoring only (no bullet rewrites).');
  if (opts.positioning !== false) { const pos = R.applyPositioning(model, jd, opts.positioning || {}, ideal); model = pos.model; allChanges.push(...pos.changes); }
  if (opts.facts) { const f = R.applyFacts(model, opts.facts); model = f.model; allChanges.push(...f.changes); }
  out.rebuild = { changes: allChanges, rejectedByIntegrity: violations };

  const outDir = opts.outDir || path.join(process.cwd(), 'novrant-output');
  const base = ((parsed.name || 'resume').replace(/[^A-Za-z0-9]+/g, '_') + '_' + (opts.company || 'target').replace(/[^A-Za-z0-9]+/g, '_')).slice(0, 60);
  // ---- format: template + country (+ optional photo and personal details the user typed; never sent to the AI)
  const fmtOpts = { template: opts.template || TPL.DEFAULT_ID, country: opts.country || 'standard', personal: opts.personal || {}, detail: true };
  if (!TPL.getTemplate(fmtOpts.template)) throw new Error('Unknown template: ' + fmtOpts.template);
  if (!COUNTRY.get(fmtOpts.country)) throw new Error('Unknown country: ' + fmtOpts.country);
  if (opts.photoB64) { const pr = photoLib.parsePhoto(opts.photoB64); if (pr.ok) fmtOpts.photo = pr.photo; else out.warnings.push('Photo skipped: ' + pr.error); }
  const written = await R.writeAll(model, outDir, base, fmtOpts);
  const files = written.files; out.files = files; out.format = written.format; out.warnings.push(...written.format.notes);

  step('Re-testing the rebuilt resume through every ATS');
  const exD = await extractFile(files.docx), exP = await extractFile(files.pdf);
  const idealD = idealText(exD); const parsedD = parseResume(idealD);
  const fidD = fidelity(exD, ats.profile), fidP = fidelity(exP, ats.profile);
  const allAfter = Object.values(PROFILES).map((p) => ({ id: p.id, name: p.name, docx: fidelity(exD, p).score, pdf: fidelity(exP, p).score }));
  const primary = ats.profile.prefers === 'docx' ? fidD : fidP;
  const mA = matchResume(parsedD, jd, ats.profile, fidD.simText); const sA = recruiterSearches(jd, fidD.simText);
  out.after = { fidelityDocx: fidD.score, fidelityPdf: fidP.score, fidelity: primary.score, issues: [...fidD.issues, ...fidP.issues.filter((i) => !fidD.issues.some((x) => x.code === i.code))], allAts: allAfter,
    minDocx: Math.min(...allAfter.map((a) => a.docx)), minPdf: Math.min(...allAfter.map((a) => a.pdf)), match: mA, searches: sA, overall: overall(mA.score, primary.score), primaryFormat: ats.profile.prefers };
  const userFacts = Object.values(opts.personal || {}).join(' ') + ' ' + Object.values(opts.facts || {}).join(' ');
  const dateCorpus = written.view.sections.flatMap((x) => (x.entries || []).map((e) => e.right || '')).join(' ');
  out.integrity = { document: guard.scanDocument(exD), stuffing: guard.stuffing(idealD), factual: guard.checkText(ideal.replace(/\s+/g, ' ') + ' ' + model0.certifications.join(' ') + ' ' + model0.languages.join(' ') + ' ' + userFacts + ' ' + dateCorpus, idealD.replace(/\s+/g, ' ')) };
  // The factual check above compares final doc to the original: any skill/number in the output but not in the input.
  out.redFlags = redFlags(parsed, jd);
  out.atsBot = { checklist: checklist(exD, ats.profile, { photo: !!written.format.photo }), checklistPdf: checklist(exP, ats.profile, { photo: !!written.format.photo }), sections: sectionMatrix(exD), sectionsPdf: sectionMatrix(exP), originalChecklist: checklist(ex, ats.profile) };
  out.verdict = { before: band(out.before.overall), after: band(out.after.overall) };

  out.gaps = mA.gaps;
  out.playbook = { knockoutsFromJD: jd.knockouts, knockoutsFromATS: ats.profile.knockouts, prefill: { yearsExperience: mA.yearsFound, highestDegree: parsed.education[0] ? parsed.education[0].line : null } };
  if (opts.apiKey && out.claude.used !== undefined) {
    try {
      step('Building your strategy playbook');
      const pb = await claudePlaybook({ apiKey: opts.apiKey, model: opts.claudeModel, mdl: model, jd, gaps: mA.gaps, ats: ats.profile, yearsFound: mA.yearsFound });
      out.claude.calls++; out.claude.inTokens += pb.usage.input_tokens || 0; out.claude.outTokens += pb.usage.output_tokens || 0; out.claude.used = true;
      Object.assign(out.playbook, pb.json);
    } catch (e) { out.warnings.push('Playbook skipped: ' + e.message); }
  }
  if (opts.apiKey) {
    const safe = async (name, fn) => { try { const r = await fn(); out.claude.calls++; out.claude.inTokens += r.usage.input_tokens || 0; out.claude.outTokens += r.usage.output_tokens || 0; return r.json; } catch (e) { out.warnings.push(name + ' skipped: ' + e.message); return null; } };
    step('Senior-recruiter review');
    out.recruiter = await safe('Recruiter review', () => claudeRecruiter({ apiKey: opts.apiKey, model: opts.claudeModel, jd, mdl: model0, det: { match: mB, gaps: mB.gaps }, flags: out.redFlags }));
    step('Hiring-manager interview round');
    out.interview = await safe('Interview prep', () => claudeInterview({ apiKey: opts.apiKey, model: opts.claudeModel, jd, mdl: model, gaps: mA.gaps, years: mA.yearsFound }));
  }
  const key = (e) => ((e.title || '') + '|' + (e.company || '')).toLowerCase().replace(/[^a-z0-9|]/g, '');
  const origEntries = [...model0.experience.map((e) => ({ k: key(e), e })), ...model0.projects.map((e) => ({ k: ((e.title || '').toLowerCase().replace(/[^a-z0-9]/g, '')), e }))];
  out.rewrite = [...model.experience.map((e) => ({ kind: 'role', title: e.title, company: e.company, dates: e.dates, after: e.bullets, before: ((origEntries.find((o) => o.k === key(e)) || origEntries.find((o) => (e.company || '').split(' ')[0] && o.k.includes(((e.company || '').split(' ')[0]).toLowerCase().replace(/[^a-z0-9]/g, '')))) || { e: { bullets: [] } }).e.bullets })), ...model.projects.filter((p) => !p.compressed).map((p) => ({ kind: 'project', title: p.title, company: p.sub, dates: p.dates, after: p.bullets, before: ((origEntries.find((o) => o.k === (p.title || '').toLowerCase().replace(/[^a-z0-9]/g, ''))) || { e: { bullets: [] } }).e.bullets }))];
  out.originalSummary = model0.summary; out.newSummary = model.summary; out.headline = { before: model0.headline, after: model.headline };
  out.model = model;
  step('Done');
  return out;
}
module.exports = { analyze, overall, band };
