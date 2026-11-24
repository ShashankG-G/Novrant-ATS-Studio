'use strict';
const { countSkill, SKILLS, tokens, jaccard, clamp } = require('./util');
const { totalYears } = require('./parse');

const RELATED = [['aws', 'azure', 'gcp'], ['postgresql', 'mysql', 'sql server', 'oracle database', 'sqlite', 'sql'], ['react', 'angular', 'vue', 'next.js'], ['kafka', 'rabbitmq'], ['pytorch', 'tensorflow', 'keras'], ['jenkins', 'github actions', 'gitlab ci', 'ci/cd'], ['docker', 'kubernetes'], ['java', 'c#', 'kotlin', 'c++'], ['tableau', 'power bi', 'looker'], ['snowflake', 'bigquery', 'redshift', 'databricks'], ['fastapi', 'flask', 'django', 'spring boot'], ['playwright', 'selenium', 'cypress'], ['machine learning', 'deep learning', 'data science', 'llm', 'generative ai'], ['agile', 'scrum', 'kanban'], ['rest api', 'graphql', 'api design']];
const byName = new Map(SKILLS.map((s) => [s.canonical, s]));
const TITLE_SYN = { developer: 'engineer', programmer: 'engineer', sde: 'engineer', swe: 'engineer', sr: 'senior', jr: 'junior', analyst: 'analyst', consultant: 'consultant' };
const titleTokens = (t) => tokens(t).map((w) => TITLE_SYN[w] || w).filter((w) => !['and', 'the', 'of', 'ii', 'iii', 'i'].includes(w));

function sectionText(parsed) {
  const s = parsed.sections;
  const exp = [...parsed.experience, ...(parsed.projects || [])].map((e) => e.header + ' ' + e.bullets.join(' ')).join('\n');
  return { skills: s.skills.join('\n'), summary: s.summary.join('\n'), experience: exp, all: parsed.text };
}
function evidenceFor(skill, secs) {
  const inExp = countSkill(secs.experience, skill).count, inSkills = countSkill(secs.skills, skill).count, inSum = countSkill(secs.summary, skill).count, any = countSkill(secs.all, skill).count;
  if (inExp) return { status: 'proven', credit: 1, where: 'experience' };
  if (inSkills || inSum) return { status: 'listed', credit: 0.8, where: inSkills ? 'skills' : 'summary' };
  if (any) return { status: 'mentioned', credit: 0.6, where: 'elsewhere' };
  const rel = RELATED.find((g) => g.includes(skill.canonical));
  if (rel) for (const alt of rel) { if (alt === skill.canonical) continue; const a = byName.get(alt); if (a && countSkill(secs.all, a).count) return { status: 'adjacent', credit: 0.35, where: alt }; }
  return { status: 'missing', credit: 0, where: null };
}

function matchResume(parsed, jd, profile, simText) {
  const secs = sectionText(parsed);
  const items = jd.skills.filter((s) => !s.soft || s.weight >= 3).map((s) => ({ ...s, ev: evidenceFor(byName.get(s.canonical), secs), indexed: simText ? !!countSkill(simText, byName.get(s.canonical)).count : null }));
  const score = (arr) => { const W = arr.reduce((a, s) => a + s.weight, 0); return W ? arr.reduce((a, s) => a + s.weight * s.ev.credit, 0) / W : 1; };
  const req = items.filter((s) => s.required), pref = items.filter((s) => !s.required);
  const reqScore = score(req), prefScore = pref.length ? score(pref) : 1;
  const titles = parsed.experience.map((e) => e.title || e.header);
  const jt = titleTokens(jd.title || '');
  const titleScore = jt.length ? clamp(Math.max(0, ...titles.map((t) => jaccard(titleTokens(t), jt))) * 1.6) : 0.7;
  const years = totalYears(parsed.experience);
  const yearsScore = jd.yearsRequired ? clamp(years / jd.yearsRequired) : 1;
  const hasMasters = parsed.education.some((e) => /m\.?\s?sc|master|m\.?\s?tech|mba|ph\.?d/i.test(e.degree || e.header));
  const hasBach = hasMasters || parsed.education.some((e) => /b\.?\s?tech|b\.?\s?e\b|b\.?\s?sc|bachelor|bca|b\.?\s?com|b\.?\s?s\b/i.test(e.degree || e.header));
  const eduScore = !jd.degreeReq ? 1 : jd.degreeReq === 'masters' ? (hasMasters ? 1 : hasBach ? 0.5 : 0) : (hasBach ? 1 : 0.3);
  const matched = items.filter((s) => s.ev.credit >= 0.6);
  const ctxScore = matched.length ? matched.filter((s) => s.ev.status === 'proven').length / matched.length : 0;
  const w = profile.weights;
  const raw = w.required * reqScore + w.preferred * prefScore + w.title * titleScore + w.years * yearsScore + w.education * eduScore + w.context * ctxScore;
  const gaps = items.filter((s) => s.ev.credit < 0.6 && s.required).map((s) => ({ skill: s.canonical, status: s.ev.status, near: s.ev.where, weight: s.weight }));
  const listedOnly = items.filter((s) => s.ev.status === 'listed' || s.ev.status === 'mentioned').map((s) => s.canonical);
  return {
    score: Math.round(raw * 1000) / 10,
    components: { required: reqScore, preferred: prefScore, title: titleScore, years: yearsScore, education: eduScore, context: ctxScore },
    yearsFound: years, items, gaps, listedOnly,
    strengths: items.filter((s) => s.ev.status === 'proven').map((s) => s.canonical),
  };
}

/** Simulated recruiter searches run against what the ATS actually indexed (its parsed text). */
function recruiterSearches(jd, indexedText) {
  const req = jd.skills.filter((s) => s.required && !s.soft).slice(0, 8);
  const has = (s) => countSkill(indexedText, byName.get(s.canonical)).count > 0;
  const Q = [];
  if (req.length >= 2) Q.push({ q: `${req[0].canonical} AND ${req[1].canonical}`, ok: has(req[0]) && has(req[1]) });
  if (req.length >= 3) Q.push({ q: `${req[0].canonical} AND ${req[1].canonical} AND ${req[2].canonical}`, ok: has(req[0]) && has(req[1]) && has(req[2]) });
  if (req.length >= 5) Q.push({ q: `any 3 of (${req.slice(0, 5).map((s) => s.canonical).join(', ')})`, ok: req.slice(0, 5).filter(has).length >= 3 });
  if (jd.title) { const tt = titleTokens(jd.title).slice(0, 2).join(' '); if (tt) Q.push({ q: `title ~ "${tt}"`, ok: titleTokens(indexedText).join(' ').includes(tt) }); }
  for (const s of req.slice(0, 3)) Q.push({ q: s.canonical, ok: has(s) });
  return { queries: Q, passed: Q.filter((x) => x.ok).length, total: Q.length };
}
module.exports = { matchResume, recruiterSearches, RELATED };
