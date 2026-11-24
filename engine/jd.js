'use strict';
const { findSkills, STOP, tokens, norm, termRegex } = require('./util');
const PREF = /\b(nice to have|nice-to-have|preferred|bonus|a plus|is a plus|good to have|desirable|advantageous|ideally|optional)\b/i;
const REQ_H = /^(requirements?|qualifications?|what you('|’)?ll need|what you bring|must[- ]have|minimum qualifications?|basic qualifications?|you have|skills( required)?|who you are|about you|required skills?)\b/i;
const RESP_H = /^(responsibilities|what you('|’)?ll do|the role|key responsibilities|your role|duties|day[- ]to[- ]day|you will)\b/i;
const PREF_H = /^(nice to have|preferred( qualifications)?|bonus( points)?|good to have|desirable|plus(es)?)\b/i;

function seniorityOf(t) {
  t = t.toLowerCase();
  if (/\b(intern|trainee|graduate|fresher|entry[- ]level|junior|jr\.?|associate)\b/.test(t)) return 'junior';
  if (/\b(principal|staff|architect|director|head of|vp)\b/.test(t)) return 'principal';
  if (/\b(senior|sr\.?|lead|manager)\b/.test(t)) return 'senior';
  return 'mid';
}
function analyzeJD(jd, { role = '', company = '' } = {}) {
  const lines = jd.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
  let mode = 'default'; const buckets = { default: [], required: [], resp: [], preferred: [] };
  for (const l of lines) {
    const bare = l.replace(/[:：]$/, '');
    if (bare.length < 50 && PREF_H.test(bare)) { mode = 'preferred'; continue; }
    if (bare.length < 50 && REQ_H.test(bare)) { mode = 'required'; continue; }
    if (bare.length < 50 && RESP_H.test(bare)) { mode = 'resp'; continue; }
    buckets[PREF.test(l) ? 'preferred' : mode].push(l);
  }
  const W = { required: 3, resp: 2, default: 2, preferred: 1 };
  const found = new Map();
  for (const [b, ls] of Object.entries(buckets)) for (const s of findSkills(ls.join('\n'))) {
    const cur = found.get(s.canonical) || { canonical: s.canonical, w: 0, count: 0, soft: s.soft, terms: new Set(), bucket: b };
    cur.count += s.count; s.matched.forEach((m) => cur.terms.add(m));
    const w = W[b]; if (w > cur.w) { cur.w = w; cur.bucket = b; }
    found.set(s.canonical, cur);
  }
  const skills = [...found.values()].map((s) => ({
    canonical: s.canonical, soft: s.soft, count: s.count, terms: [...s.terms],
    weight: s.w + Math.min(2, s.count - 1) * 0.5, required: s.bucket !== 'preferred', bucket: s.bucket,
  })).sort((a, b) => b.weight - a.weight);
  for (const sk of skills) { sk.display = {}; for (const t of sk.terms) { const re = termRegex(t); re.lastIndex = 0; const m = re.exec(jd); if (m) sk.display[t] = m[0]; } }
  // extra phrases not in taxonomy (domain terms)
  const toks = tokens(jd).filter((w) => !STOP.has(w) && w.length > 2);
  const freq = new Map(); for (let i = 0; i < toks.length - 1; i++) { const bg = toks[i] + ' ' + toks[i + 1]; if (STOP.has(toks[i]) || STOP.has(toks[i + 1])) continue; freq.set(bg, (freq.get(bg) || 0) + 1); }
  const known = new Set(skills.flatMap((s) => s.terms));
  const phrases = [...freq.entries()].filter(([k, v]) => v >= 2 && ![...known].some((t) => k.includes(t))).sort((a, b) => b[1] - a[1]).slice(0, 10).map(([k]) => k);
  const yrs = [...jd.matchAll(/(\d{1,2})\s*\+?\s*(?:to|-|–)?\s*(\d{1,2})?\s*\+?\s*years?/gi)].map((m) => Number(m[1]));
  const yearsRequired = yrs.length ? Math.max(...yrs.filter((y) => y <= 20), 0) || null : null;
  const degreeReq = /\b(bachelor|b\.?\s?tech|b\.?\s?e\b|bsc|degree|master|msc|m\.?\s?tech|mba|phd)\b/i.test(jd) ? (/\b(master|msc|m\.?\s?tech|mba)\b/i.test(jd) && !/bachelor/i.test(jd) ? 'masters' : 'bachelors') : null;
  const titleGuess = role || (lines[0] && lines[0].length < 80 ? lines[0] : '');
  const knockouts = [];
  if (/\b(visa|work authori[sz]ation|right to work|sponsor)/i.test(jd)) knockouts.push('Work authorisation / right to work');
  if (/\b(notice period|immediate joiner|start date)/i.test(jd)) knockouts.push('Notice period / availability');
  if (/\b(on-?site|hybrid|relocat|in-office|remote)\b/i.test(jd)) knockouts.push('Work location / mode');
  if (yearsRequired) knockouts.push(`Minimum ${yearsRequired}+ years experience`);
  if (degreeReq) knockouts.push(`Degree (${degreeReq})`);
  return { company, title: titleGuess, seniority: seniorityOf(titleGuess + ' ' + lines.slice(0, 3).join(' ')), yearsRequired, degreeReq, skills, phrases, knockouts, length: jd.length };
}
module.exports = { analyzeJD, seniorityOf };
