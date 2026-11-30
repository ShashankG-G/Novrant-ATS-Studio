'use strict';
const { EMAIL, PHONE } = require('./extract');
const { findSkills, tokens, norm } = require('./util');

const HEADINGS = {
  contact: { std: ['contact', 'contact information', 'contact details', 'contact info'], ext: ['get in touch', 'reach me'] },
  summary: { std: ['summary', 'professional summary', 'profile', 'objective', 'career objective'], ext: ['about me', 'about', 'career summary', 'personal statement', 'executive summary'] },
  experience: { std: ['experience', 'work experience', 'professional experience', 'employment history', 'work history', 'employment'], ext: ['relevant experience', 'career history', 'professional background', 'industry experience', 'internships', 'internship'] },
  education: { std: ['education', 'academic background', 'education and training', 'academics'], ext: ['qualifications', 'academic qualifications', 'education & certifications'] },
  skills: { std: ['skills', 'technical skills', 'key skills', 'core competencies', 'skills summary'], ext: ['technologies', 'tech stack', 'tools and technologies', 'expertise', 'areas of expertise', 'competencies', 'toolbox'] },
  projects: { std: ['projects', 'academic projects', 'personal projects', 'key projects'], ext: ['selected projects', 'side projects', 'things i built'] },
  certifications: { std: ['certifications', 'licenses', 'certifications and licenses', 'certificates'], ext: ['courses', 'training', 'licenses and certifications'] },
  languages: { std: ['languages', 'language skills', 'spoken languages'], ext: ['language proficiency'] },
  awards: { std: ['awards', 'honors', 'achievements'], ext: ['awards and honors', 'accomplishments'] },
};
const MON = '(?:jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|jun(?:e)?|jul(?:y)?|aug(?:ust)?|sep(?:t(?:ember)?)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)\\.?';
const DATE = `(?:${MON}\\s+\\d{4}|\\d{1,2}[\\/.]\\d{4}|\\d{4})`;
const RANGE = new RegExp(`(${DATE})\\s*(?:-|–|—|to|until|till)\\s*(${DATE}|present|current|now|till date|ongoing|today)`, 'i');
const TITLE_WORDS = /\b(engineer|developer|analyst|manager|lead|architect|consultant|intern|scientist|specialist|director|administrator|associate|officer|designer|tester|qa|sde|programmer|founder|co-?founder|head|executive|trainee|researcher|technician|owner|cto|ceo|coordinator|strategist|advisor|fellow)\b/i;
const DEGREE = /\b(b\.?\s?tech|b\.?\s?e\b|b\.?\s?sc|bachelor[^,\n]*|m\.?\s?tech|m\.?\s?sc|master[^,\n]*|mba|ph\.?d|diploma|b\.?\s?com|bca|mca|b\.?\s?s\b|m\.?\s?s\b|associate degree)\b/i;

function toYM(s) {
  s = s.toLowerCase();
  if (/present|current|now|till date|ongoing|today/.test(s)) return { y: 9999, m: 12, present: true };
  let m = s.match(/(\d{1,2})[\/.](\d{4})/); if (m) return { y: +m[2], m: +m[1] };
  const mi = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];
  m = s.match(/([a-z]{3})[a-z]*\.?\s+(\d{4})/); if (m && mi.indexOf(m[1]) >= 0) return { y: +m[2], m: mi.indexOf(m[1]) + 1 };
  m = s.match(/(\d{4})/); if (m) return { y: +m[1], m: 1 };
  return null;
}
function headingOf(line) {
  const raw = line.trim().replace(/[:：]+$/, '');
  if (!raw || raw.length > 42 || raw.split(/\s+/).length > 5) return null;
  const n = norm(raw);
  for (const [canon, v] of Object.entries(HEADINGS)) {
    if (v.std.some((h) => norm(h) === n)) return { raw, canon, standard: true };
    if (v.ext.some((h) => norm(h) === n)) return { raw, canon, standard: false };
  }
  if (raw === raw.toUpperCase() && /[A-Z]/.test(raw)) {
    const KW = [['experience', /\b(experience|employment)\b/i], ['projects', /\bprojects?\b/i], ['education', /\beducation\b/i], ['skills', /\bskills\b/i], ['certifications', /\bcertif/i], ['summary', /\b(profile|summary|objective)\b/i], ['awards', /\b(awards|honou?rs|achievements)\b/i]];
    let hit = null; for (const [c, re] of KW) { const m = raw.match(re); if (m && (!hit || m.index < hit.idx)) hit = { c, idx: m.index }; }
    if (hit) return { raw, canon: hit.c, standard: false };
  }
  // creative headings: short ALL-CAPS or Title lines w/o digits/punct that look like headings
  if (/^[A-Z][A-Za-z &']{2,30}$/.test(raw) && raw === raw.toUpperCase()) return { raw, canon: 'unknown', standard: false };
  if (/^(my|where|what|things|the)\b.{2,30}$/i.test(raw) && !/[.,;@\d]/.test(raw) && raw.split(/\s+/).length <= 5 && /journey|been|done|built|story|toolbox|stuff/i.test(raw)) return { raw, canon: 'unknown', standard: false };
  return null;
}
const isBullet = (l) => /^\s*[•▪■◦●\-*–·]\s+/.test(l);
const stripBullet = (l) => l.replace(/^\s*[•▪■◦●\-*–·]\s+/, '').trim();

/**
 * parseResume(text, {strictHeadings})
 * strictHeadings=true: only canonical headings open sections (content under creative headings is
 * "unparsed" – not attributed to a structured field, exactly like a strict ATS).
 */
function parseResume(text, opts = {}) {
  const lines = text.split(/\r?\n/).map((l) => l.replace(/\s+$/, ''));
  const strict = !!opts.strictHeadings;
  const sections = { languages: [], contact: [], top: [], summary: [], experience: [], education: [], skills: [], projects: [], certifications: [], awards: [], unparsed: [] };
  const headingsFound = [];
  let cur = 'top'; let chunk = null; const chunks = [];
  for (const l of lines) {
    if (!l.trim()) continue;
    const h = headingOf(l);
    if (h && !(cur === 'top' && sections.top.length === 0)) {
      headingsFound.push(h);
      if (h.canon === 'unknown' || (strict && !h.standard)) { cur = 'unparsed'; chunk = { raw: h.raw, lines: [] }; chunks.push(chunk); continue; }
      cur = h.canon; chunk = null; continue;
    }
    sections[cur].push(l.trim()); if (chunk && cur === 'unparsed') chunk.lines.push(l.trim());
  }
  // lenient readers infer what an unfamiliar heading holds from its content; strict ones leave it unparsed
  if (!strict) for (const c of chunks) { const dated = c.lines.filter((x) => RANGE.test(x)).length; const target = dated >= 1 ? 'experience' : (c.lines.length && c.lines.every((x) => x.length < 90 && /[,;|·]/.test(x)) ? 'skills' : null); if (target) { for (const x of c.lines) { const i = sections.unparsed.indexOf(x); if (i >= 0) sections.unparsed.splice(i, 1); } sections[target].push(...c.lines); } }
  sections.top.push(...sections.contact);
  const all = lines.join('\n');
  const email = (all.match(EMAIL) || [])[0] || null;
  const phoneM = [...(all.match(/(?:\+?\d{1,3}[\s.-]?)?(?:\(?\d{2,5}\)?[\s.-]?)?\d{3,5}[\s.-]?\d{4,6}/g) || []), ...(all.match(/\+?\(?\d[\d ().-]{7,}\d/g) || []).filter((x) => !x.split(/\D+/).filter(Boolean).every((t) => /^(19|20)\d\d$/.test(t)))];
  const phone = phoneM.find((p) => p.replace(/\D/g, '').length >= 10 && !RANGE.test(p)) || null;
  const linkedin = (all.match(/linkedin\.com\/in\/[\w-]+/i) || [])[0] || null;
  const github = (all.match(/github\.com\/[\w-]+/i) || [])[0] || null;
  // name: first plausible line in 'top'
  let name = null;
  for (const l of sections.top.slice(0, 6)) {
    if (EMAIL.test(l) || /\d/.test(l) || /linkedin|github|http/i.test(l)) continue;
    const w = l.split(/\s+/);
    if (w.length >= 2 && w.length <= 5 && /^[\p{L}.'’\- ]+$/u.test(l)) { name = l; break; }
  }
  // experience / projects / education entries
  const exp = parseEntries(sections.experience);
  const projects = parseEntries(sections.projects, { allowYear: true });
  // education
  const edu = parseEntries(sections.education, { allowYear: true }).map((e) => ({ degree: (e.header.match(DEGREE) || [''])[0] || e.title || e.header, line: e.header, year: e.end && !e.end.present ? String(e.end.y) : (e.end && e.end.present ? 'Present' : null), header: e.header, lines: e.lines, start: e.start, end: e.end, bullets: e.bullets }));
  // skills
  const skillItems = [];
  for (const l of sections.skills) {
    let body = l; if (l.includes(':')) body = l.split(':').slice(1).join(':'); else { const m = l.match(/^([A-Z][A-Za-z &\/]{2,24}?)\s{2,}(.+)$/); if (m) body = m[2]; }
    body.split(/[,;|•·•]|\s{3,}/).map((s) => s.trim()).filter((s) => s && s.length < 40).forEach((s) => skillItems.push(s));
  }
  const taxo = findSkills(all).map((s) => s.canonical);
  return { name, email, phone, linkedin, github, sections, headingsFound, experience: exp, projects, education: edu, skillItems, skillsDetected: taxo, text: all };
}


const SINGLE_YEAR = /\b((?:19|20)\d{2})\s*$/;
function parseEntries(ex, opts = {}) {
  const exp = []; let curE = null; let pending = []; let open = false; // open = last bullet may continue on next line
  const addBullet = (e, t) => { if (open && e.bullets.length && !/[.!?)]$/.test(e.bullets[e.bullets.length - 1]) && /^[a-z0-9(,;:&]/.test(t)) e.bullets[e.bullets.length - 1] += ' ' + t; else e.bullets.push(t); open = true; };
  for (let i = 0; i < ex.length; i++) {
    const l = ex[i]; let rm = l.match(RANGE); let single = null;
    if (!rm && opts.allowYear && !isBullet(l) && l.length <= 90 && SINGLE_YEAR.test(l) && !/[.]\s*$/.test(l)) single = l.match(SINGLE_YEAR)[1];
    if ((rm || single) && !isBullet(l)) {
      const dateStr = rm ? rm[0] : single;
      const rest = l.replace(dateStr, '').replace(/[()|,–—@•·\-\s]+$/g, '').replace(/^[()|,–—@•·\-\s]+/g, '').trim();
      let lines;
      if ((rest.split(/\s+/).filter(Boolean).length < 2 || rest.length < 4) && pending.length) lines = pending.slice(-2);
      else if (pending.length && !TITLE_WORDS.test(rest) && !opts.allowYear) lines = pending.slice(-1).concat(rest);
      else lines = [rest];
      const e = { header: lines.join(' | '), lines: lines.slice(), start: toYM(rm ? rm[1] : single), end: rm ? toYM(rm[2]) : toYM(single), bullets: [], rawDate: dateStr, rawStart: rm ? rm[1] : single, rawEnd: rm ? rm[2] : single, sub: false };
      exp.push(e); curE = e; pending = []; open = false;
    } else if (isBullet(l)) { if (curE) { open = false; addBullet(curE, stripBullet(l)); } }
    else {
      const next = ex[i + 1]; const nextHasDate = next && !isBullet(next) && (RANGE.test(next) || (opts.allowYear && next.length <= 90 && SINGLE_YEAR.test(next) && !/[.]\s*$/.test(next)));
      const sentence = /[.!?]\s*$/.test(l) && l.length > 45;
      const selfSuff = nextHasDate && (() => { const dm = next.match(RANGE); const ds = dm ? dm[0] : (next.match(SINGLE_YEAR) || [''])[0]; return next.replace(ds, '').replace(/[()|,–—@•·\-\s]+/g, ' ').trim().split(/\s+/).filter(Boolean).length >= 2; })();
      if (curE && !curE.sub && curE.bullets.length === 0 && (!nextHasDate || selfSuff) && l.length <= 70 && !/[.]\s*$/.test(l) && !(next && /^[a-z]/.test(next))) { curE.lines.push(l); curE.header += ' | ' + l; curE.sub = true; }
      else if (curE && open && curE.bullets.length && /^[a-z0-9(,;:&]/.test(l) && !/[.!?)]$/.test(curE.bullets[curE.bullets.length - 1]) && !(nextHasDate && TITLE_WORDS.test(l) && l.length < 40)) addBullet(curE, l);
      else if (curE && (sentence || (!nextHasDate && (l.length > 60 || curE.bullets.length)))) addBullet(curE, l);
      else pending.push(l);
    }
  }
  for (const e of exp) {
    const parts = e.header.split(/\s+\|\s+|\s+(?:@|—|–|-|at)\s+/).map((s) => s.trim()).filter(Boolean);
    e.title = parts.find((p) => TITLE_WORDS.test(p)) || parts[0] || null;
    e.company = parts.find((p) => p !== e.title) || null;
  }
  return exp;
}

function totalYears(exp) {
  const spans = exp.filter((e) => e.start && e.end).map((e) => {
    const now = new Date(); const s = e.start.y * 12 + e.start.m; const en = e.end.present ? now.getFullYear() * 12 + now.getMonth() + 1 : e.end.y * 12 + e.end.m; return [s, Math.max(s, en)];
  }).sort((a, b) => a[0] - b[0]);
  let total = 0, cs = null, ce = null;
  for (const [s, e] of spans) { if (cs === null) { cs = s; ce = e; } else if (s <= ce) ce = Math.max(ce, e); else { total += ce - cs; cs = s; ce = e; } }
  if (cs !== null) total += ce - cs;
  return Math.round(total / 12 * 10) / 10;
}
module.exports = { parseEntries, parseResume, totalYears, RANGE, toYM, headingOf, HEADINGS, isBullet, stripBullet, TITLE_WORDS };
