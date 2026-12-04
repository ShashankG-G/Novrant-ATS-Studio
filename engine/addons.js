'use strict';
/**
 * Novrant add-on pack: cover letter, LinkedIn optimizer, unlimited re-tests, college batch report.
 * Same rule as the rest of the engine: rewrite only from facts the person already gave us.
 * Every AI output goes through integrity.checkText; anything that adds a skill or a number is rejected.
 */
const PROFILES = require('./data/ats-profiles');
const { extractFile } = require('./extract');
const { fidelity, idealText } = require('./sim');
const { parseResume, totalYears } = require('./parse');
const { analyzeJD } = require('./jd');
const { matchResume } = require('./match');
const { redFlags } = require('./redflags');
const guard = require('./integrity');
const claude = require('./claude');

const clip = (v, n) => String(v == null ? '' : v).slice(0, n);
const r1 = (x) => Math.round(x * 10) / 10;

/** Re-test: all 15 ATS reading models on an (edited) resume. No AI call, so no per-run cost. */
async function retest(file) {
  const ex = await extractFile(file); const text = idealText(ex);
  if (!text.trim()) return { ok: false, msg: 'No readable text. This looks like a scan or image: export a text-based PDF/DOCX.' };
  const scores = Object.values(PROFILES).map((p) => ({ id: p.id, name: p.name, score: fidelity(ex, p).score })).sort((a, b) => a.score - b.score);
  const hidden = guard.scanDocument(ex);
  const avg = r1(scores.reduce((s, x) => s + x.score, 0) / scores.length);
  return { ok: true, scores, min: scores[0].score, avg, below90: scores.filter((s) => s.score < 90).length, hiddenText: hidden.violations, fileType: ex.fileType };
}

/** College batch: no AI, no names stored. One row per resume for a coordinator's class summary. */
async function batchRow(file, jd, profile) {
  const ex = await extractFile(file); const text = idealText(ex);
  if (!text.trim()) return { ok: false, msg: 'Unreadable (scan or image).' };
  const parsed = parseResume(text); const scores = Object.values(PROFILES).map((p) => fidelity(ex, p).score);
  const fid = fidelity(ex, profile); const m = matchResume(parsed, jd, profile, fid.simText); const flags = redFlags(parsed, jd);
  return { ok: true, name: clip(parsed.name || '', 80), years: totalYears(parsed.experience), minReadable: Math.min(...scores), avgReadable: r1(scores.reduce((a, b) => a + b, 0) / scores.length), match: m.score, redFlags: flags.length, missing: (m.missing || m.gaps || []).slice(0, 5).map((x) => (typeof x === 'string' ? x : x.skill || x.name || '')).filter(Boolean) };
}
function batchSummary(rows) {
  const ok = rows.filter((r) => r.ok); const n = ok.length; const avg = (k) => (n ? r1(ok.reduce((s, r) => s + r[k], 0) / n) : 0);
  return { students: rows.length, readable: n, unreadable: rows.length - n, avgReadable: avg('avgReadable'), avgMatch: avg('match'), below80: ok.filter((r) => r.minReadable < 80).length, withRedFlags: ok.filter((r) => r.redFlags > 0).length };
}
const csvCell = (v) => { let s = String(v == null ? '' : v); if (/^[=+\-@\t\r]/.test(s)) s = "'" + s; return /[",\n]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s; };
function batchCsv(rows) { const head = ['#', 'Name', 'Years', 'Lowest ATS readability', 'Average readability', 'Role match', 'Red flags', 'Top gaps']; const lines = [head.join(',')]; rows.forEach((r, i) => lines.push((r.ok ? [i + 1, r.name, r.years, r.minReadable, r.avgReadable, r.match, r.redFlags, r.missing.join('; ')] : [i + 1, '', '', '', '', '', '', r.msg]).map(csvCell).join(','))); return lines.join('\n'); }

const RULES = `HARD RULES: write ONLY from facts present in the candidate's material below. Never invent employers, titles, dates, tools, certifications, numbers, percentages or outcomes. Never add a skill the material does not show. Every digit you write must already appear in the material. No guarantees about interviews, views or rankings. Plain, specific, human wording; no clichés such as "passionate", "results-driven", "dynamic".`;

function factsOf(mdl) { try { return JSON.stringify(mdl, (k, v) => (k === 'raw' ? undefined : v)); } catch { return ''; } }

async function verified(call, facts, pick = (j) => j) {
  let r = await call(''); let chk = guard.checkText(facts, JSON.stringify(pick(r.json)));
  if (!chk.ok) { r = await call(`Your previous draft added things that are not in the material: ${chk.violations.map((v) => v.type + ' ' + v.detail).join(', ')}. Remove them and keep to the material only.`); chk = guard.checkText(facts, JSON.stringify(pick(r.json))); }
  if (!chk.ok) throw Object.assign(new Error('We could not produce a draft that stays within your own facts. Please add more detail and try again.'), { userInput: true });
  return r;
}

/** Cover letter from the rebuilt resume model + the job description. */
async function coverLetter({ apiKey, model, mdl, company, role, jd, tone }) {
  const facts = factsOf(mdl); const j = analyzeJD(clip(jd, 30000), { role, company });
  const system = `You write concise cover letters for job applicants. ${RULES} Length 170 to 230 words, three short paragraphs, no placeholders, no address block. Open with why this role at this company using only what the job description says; then two proven strengths with the evidence from the resume; close plainly.`;
  const call = (fix) => claude.askJSON({ apiKey, model, system, maxTokens: 3000, user: JSON.stringify({ company, role, tone: ['warm', 'formal', 'direct'].includes(tone) ? tone : 'direct', jd_required: j.skills.filter((s) => s.required && !s.soft).slice(0, 10).map((s) => s.canonical), resume: JSON.parse(facts), fix }) + '\n\nReturn JSON: {"subject":"...","letter":"...","used_evidence":["resume line used"]}' });
  const r = await verified(call, facts); // the job description is NOT a source of facts about the candidate
  return { subject: clip(r.json.subject, 140), letter: clip(r.json.letter, 3000), usage: r.usage };
}

const CLICHES = ['passionate', 'results-driven', 'dynamic', 'team player', 'hard-working', 'go-getter', 'synergy', 'self-starter', 'detail-oriented'];
function linkedinChecks({ headline, about, experience, role, jd }) {
  const text = `${headline}\n${about}\n${experience}`.toLowerCase(); const j = analyzeJD(clip(jd, 30000) || role, { role });
  const want = j.skills.filter((s) => !s.soft).slice(0, 16).map((s) => s.canonical); const have = want.filter((s) => text.includes(String(s).toLowerCase())); const out = [];
  if (!headline.trim()) out.push({ level: 'fix', msg: 'Add a headline. It is what recruiters see first in search results.' });
  else if (headline.length > 220) out.push({ level: 'fix', msg: `Headline is ${headline.length} characters; LinkedIn allows 220.` });
  else if (headline.length < 40) out.push({ level: 'tip', msg: 'Headline is short. Name your target role and 2 or 3 real skills.' });
  if (about.length < 400) out.push({ level: 'tip', msg: 'About section is short. 800 to 1,500 characters reads best.' }); if (about.length > 2600) out.push({ level: 'fix', msg: 'About is over LinkedIn\'s 2,600 character limit.' });
  const cl = CLICHES.filter((c) => text.includes(c)); if (cl.length) out.push({ level: 'tip', msg: 'Replace stock phrases with proof: ' + cl.join(', ') + '.' });
  if (!/\d/.test(about + experience)) out.push({ level: 'tip', msg: 'No numbers anywhere. Add real figures you can back up.' });
  return { checks: out, targetSkills: want, found: have, missing: want.filter((s) => !have.includes(s)) };
}

/** LinkedIn optimizer. Works from pasted text only: no scraping, no login, nothing posted to LinkedIn. */
async function linkedin({ apiKey, model, headline, about, experience, role, jd, resumeModel }) {
  const det = linkedinChecks({ headline, about, experience, role, jd }); const out = { ...det, rewrite: null };
  if (!apiKey) return out;
  const facts = `${headline}\n${about}\n${experience}\n${resumeModel ? factsOf(resumeModel) : ''}`;
  const system = `You improve LinkedIn profiles for job seekers. ${RULES} Headline max 220 characters, about 800 to 1,500 characters in first person. Use a target skill only if the material already evidences it; list the others under "gaps" as things to add only if true.`;
  const call = (fix) => claude.askJSON({ apiKey, model, system, maxTokens: 4000, user: JSON.stringify({ target_role: role, target_skills: det.targetSkills, headline, about, experience: clip(experience, 6000), resume: resumeModel ? JSON.parse(factsOf(resumeModel)) : undefined, fix }) + '\n\nReturn JSON: {"headlines":["3 options"],"about":"...","experience_tips":["max 4 short tips"],"gaps":["skill the person may add ONLY if true"]}' });
  const r = await verified(call, facts, (x) => ({ headlines: x.headlines, about: x.about, experience_tips: x.experience_tips })); // gaps are suggestions, not claims
  const j = r.json; out.rewrite = { headlines: (j.headlines || []).slice(0, 3).map((x) => clip(x, 220)), about: clip(j.about, 2600), experienceTips: (j.experience_tips || []).slice(0, 4).map((x) => clip(x, 240)), gaps: (j.gaps || []).slice(0, 8).map((x) => clip(x, 60)) };
  out.usage = r.usage; return out;
}

module.exports = { retest, batchRow, batchSummary, batchCsv, coverLetter, linkedin, linkedinChecks };
