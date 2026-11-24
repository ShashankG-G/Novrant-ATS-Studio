'use strict';
const { list: SKILLS, SOFT } = require('./data/skills');

const AMBIGUOUS = new Set(['go', 'csv', 'ml', 'rag', 'ui', 'ux', 'ts', 'js', 'iam', 'sas', 'spring', 'shell', 'node', 'express', 'rest', 'r language', 'ios', 'sap', 'c', 'py', 'oop', 'sre', 'swift', 'rails', 'scala', 'rust', 'ruby']);
const esc = (s) => s.replace(/[.*+?^${}()|[\]\\\/]/g, '\\$&');
const cache = new Map();

/** Build a RegExp that finds `term` as a whole token. Ambiguous short terms are case-sensitive. */
function termRegex(term) {
  if (cache.has(term)) return cache.get(term);
  const body = esc(term).replace(/\\ /g, '[\\s\\-]+');
  const L = '(?<![A-Za-z0-9+#])', R = '(?![A-Za-z0-9+#]|\\.[A-Za-z0-9])';
  let re;
  if (AMBIGUOUS.has(term)) {
    const cap = term.replace(/\b\w/g, (c) => c.toUpperCase());
    const forms = [...new Set([cap, term.toUpperCase()])].map((f) => esc(f).replace(/\\ /g, '[\\s\\-]+'));
    re = new RegExp(`${L}(?:${forms.join('|')})${R}`, 'g');
  } else re = new RegExp(`${L}${body}${R}`, 'gi');
  cache.set(term, re);
  return re;
}
function countTerm(text, term) {
  const re = termRegex(term); re.lastIndex = 0;
  const m = text.match(re); return m ? m.length : 0;
}
/** count of any synonym of a skill; returns {count, matched:[terms]} */
function countSkill(text, skill) {
  let count = 0; const matched = [];
  for (const t of skill.terms) { const c = countTerm(text, t); if (c) { count += c; matched.push(t); } }
  return { count, matched };
}
function findSkills(text) {
  const out = [];
  for (const s of SKILLS) { const r = countSkill(text, s); if (r.count) out.push({ canonical: s.canonical, count: r.count, matched: r.matched, soft: SOFT.has(s.canonical) }); }
  return out;
}
const STOP = new Set('a an and are as at be by for from has have in is it of on or that the to with will you your we our their this these those can must should may not but if than then also into over per within across using use used ability able etc via such including include includes strong good great excellent work working team teams experience years year role company position candidate looking join about who what when where which while more most other any all each both new'.split(' '));
const tokens = (t) => (t.toLowerCase().match(/[a-z0-9+#.\/]+/g) || []).map((w) => w.replace(/^[.\/]+|[.\/]+$/g, '')).filter(Boolean);
const stem = (w) => w.replace(/(ing|ed|es|s|er|ers|ion|ions)$/i, '');
const jaccard = (a, b) => { const A = new Set(a), B = new Set(b); if (!A.size && !B.size) return 1; let i = 0; for (const x of A) if (B.has(x)) i++; return i / (A.size + B.size - i); };
const norm = (s) => s.toLowerCase().replace(/[^a-z0-9+#]+/g, ' ').trim();
const clamp = (x, a = 0, b = 1) => Math.max(a, Math.min(b, x));

module.exports = { termRegex, countTerm, countSkill, findSkills, STOP, tokens, stem, jaccard, norm, clamp, SKILLS, SOFT };
