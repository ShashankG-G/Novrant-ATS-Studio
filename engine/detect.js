'use strict';
const FP = require('./data/fingerprints');
const COMPANIES = require('./data/companies');
const PROFILES = require('./data/ats-profiles');
const { norm } = require('./util');

/** Identify ATS from an apply/careers URL (strongest signal). */
function detectFromUrl(url) {
  if (!url) return null;
  for (const f of FP) if (f.url.some((re) => re.test(url))) return { ats: f.ats, confidence: 'confirmed', via: 'url', evidence: url };
  return null;
}
/** Identify ATS from fetched page HTML / final redirect URL. */
function detectFromHtml(html, finalUrl) {
  const u = detectFromUrl(finalUrl); if (u) return u;
  if (!html) return null;
  for (const f of FP) {
    const hits = f.html.filter((re) => re.test(html));
    if (hits.length) return { ats: f.ats, confidence: hits.length > 1 ? 'confirmed' : 'likely', via: 'html', evidence: hits[0].source };
  }
  return null;
}
/** Lookup in the seed table. */
function detectFromCompany(name) {
  const n = norm(name || ''); if (!n) return null;
  let best = null;
  for (const c of COMPANIES) {
    const names = [c.name, ...c.aliases].map(norm);
    if (names.some((x) => x === n)) { best = c; break; }
    if (!best && names.some((x) => n.includes(x) && x.length > 3)) best = c;
  }
  if (!best) return null;
  return { ats: best.ats, confidence: best.confidence === 'high' ? 'likely' : 'unverified', via: 'seed-table', evidence: best.note, company: best.name };
}
/** Master resolver: URL > seed table > strict fallback. Always returns a usable profile. */
function resolveATS({ company, applyUrl, forceAts } = {}) {
  let r = null;
  if (forceAts && PROFILES[forceAts]) r = { ats: forceAts, confidence: 'user-selected', via: 'manual', evidence: 'chosen by user' };
  r = r || detectFromUrl(applyUrl) || detectFromCompany(company);
  if (!r) r = { ats: 'inhouse', confidence: 'unknown', via: 'fallback', evidence: 'No match. Using strictest common behaviour so the resume is safe on any parser.' };
  return { ...r, profile: PROFILES[r.ats] };
}
module.exports = { detectFromUrl, detectFromHtml, detectFromCompany, resolveATS };
