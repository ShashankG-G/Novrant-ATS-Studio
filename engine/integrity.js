'use strict';
/**
 * Integrity guard = where Novrant draws the line.  We go as far as the rules allow
 * (format engineering, keyword alignment from TRUE experience, findability, knockout prep)
 * and never cross into deception: no invented skills/numbers/employers, no hidden text.
 */
const { findSkills, norm } = require('./util');

const nums = (t) => (t.match(/\d[\d,.]*\+?%?/g) || []).map((x) => x.replace(/[,.]$/, ''));
function checkText(originalText, newText) {
  const v = [];
  const origSkills = new Set(findSkills(originalText).map((s) => s.canonical));
  const stems = new Set((originalText.toLowerCase().match(/[a-z]{5,}/g) || []).map((w) => w.slice(0, 5)));
  for (const s of findSkills(newText)) {
    if (origSkills.has(s.canonical)) continue;
    if (s.soft && s.matched.some((t) => t.split(/\s+/).some((w) => w.length >= 5 && stems.has(w.slice(0, 5))))) continue; // soft-skill inflection (mentored/mentoring)
    v.push({ type: 'new-skill', detail: s.canonical });
  }
  const origNums = new Set(nums(originalText));
  for (const n of nums(newText)) if (!origNums.has(n) && !origNums.has(n.replace(/[%+]/g, ''))) v.push({ type: 'new-number', detail: n });
  return { ok: v.length === 0, violations: v };
}
/** Final-document scan for deception markers. */
function scanDocument(ex) {
  const h = ex.signals.hidden || { white: [], tiny: [], vanish: [] };
  const v = [];
  if (h.white.length) v.push({ type: 'white-text', detail: h.white.slice(0, 3).join(' | ') });
  if (h.tiny.length) v.push({ type: 'tiny-text', detail: h.tiny.slice(0, 3).join(' | ') });
  if (h.vanish.length) v.push({ type: 'hidden-attr', detail: h.vanish.slice(0, 3).join(' | ') });
  return { ok: v.length === 0, violations: v };
}
/** Keyword-stuffing detector: any single skill repeated implausibly often. */
function stuffing(text) {
  const worst = findSkills(text).filter((s) => s.count >= 8 && !s.soft).map((s) => ({ skill: s.canonical, count: s.count }));
  return { ok: worst.length === 0, offenders: worst };
}
module.exports = { checkText, scanDocument, stuffing };
