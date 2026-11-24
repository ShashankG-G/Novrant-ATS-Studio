'use strict';
const fs = require('fs');
const path = require('path');
const { Document, Packer, Paragraph, TextRun, TabStopType, AlignmentType, LevelFormat, BorderStyle } = require('docx');
const PDFDocument = require('pdfkit');
const { parseResume, headingOf } = require('./parse');
const { countSkill, countTerm, SKILLS, norm } = require('./util');
const { EMAIL } = require('./extract');
const byName = new Map(SKILLS.map((s) => [s.canonical, s]));

const LANGS = ['English', 'Hindi', 'Kannada', 'Marathi', 'Irish', 'Tamil', 'Telugu', 'Malayalam', 'French', 'German', 'Spanish', 'Urdu', 'Bengali', 'Gujarati', 'Punjabi', 'Tulu', 'Konkani', 'Arabic', 'Mandarin'];
const clean = (s) => s.replace(/\s{2,}/g, ' | ').replace(/\s+\|\s+\|/g, ' |').trim();

function splitCertsLangs(lines) {
  let t = lines.join(' ').replace(/\s+/g, ' ');
  const langs = []; t = t.replace(/IELTS\s*\d(\.\d)?/gi, (m) => { langs.push(m.trim()); return ' '; });
  for (const L of LANGS) t = t.replace(new RegExp(`\\b${L}\\b`, 'g'), () => { langs.push(L); return ' '; });
  t = t.replace(/\s+/g, ' ').replace(/(^|\s)·(\s|$)/g, '$1·$2').trim();
  const certs = t.split(/\s*[·•;]\s*/).map((x) => x.trim()).filter((x) => x.length > 3);
  return { certs, langs };
}
const MN = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const fmtD = (d, raw) => { if (!d) return ''; if (d.present) return 'Present'; return /[A-Za-z]{3}|\d{1,2}[\/.]\d{4}/.test(raw || '') ? `${MN[d.m - 1]} ${d.y}` : String(d.y); };
const dateStr = (e) => { if (!e.start) return ''; const a = fmtD(e.start, e.rawStart), b = fmtD(e.end || e.start, e.rawEnd); return a === b ? a : `${a} – ${b}`; };

/** Build the neutral resume model from the human-correct reading of the original. */
function buildModel(idealText) {
  const p = parseResume(idealText);
  const top = p.sections.top;
  let name = p.name, glued = '';
  if (!name && top[0]) { const w = top[0].split(/\s+/); let i = w.findIndex((x, k) => k >= 2 && (/[&·|,@\d]/.test(x) || /^(software|data|senior|junior|lead|full|backend|frontend|engineer|developer|analyst|manager|consultant|application|ai|ml|product|founder|co-founder)$/i.test(x))); if (i < 2 || i > 5) i = Math.min(3, w.length); name = w.slice(0, i).join(' '); glued = w.slice(i).join(' '); }
  name = name || 'Your Name';
  const rest = top.filter((l) => l !== name && !(glued && l === top[0]));
  const headline = (glued || rest.find((l) => !EMAIL.test(l) && !/\d{5}/.test(l) && !/https?:|\.com|\.net|\.io/i.test(l)) || '').trim();
  let contact = rest.filter((l) => l !== headline).map(clean).join(' | ');
  for (const [v, re] of [[p.email, null], [p.phone, null], [p.linkedin, null], [p.github, null]]) if (v && !contact.toLowerCase().includes(String(v).toLowerCase().replace(/\s+/g, ' ').trim()) && !contact.replace(/\s/g, '').includes(String(v).replace(/\s/g, ''))) contact += (contact ? ' | ' : '') + v;
  const skills = p.sections.skills.map((l) => { const m = l.match(/^([A-Za-z][A-Za-z &\/]{1,28}?)(?::|\s{2,})\s*(.+)$/); const label = m ? m[1].trim() : 'Skills'; const items = (m ? m[2] : l).split(/\s*[,;|•·]\s*/).map((x) => x.trim()).filter(Boolean); return { label, items }; });
  const exps = p.experience.map((e) => ({ title: e.title, company: e.company, header: e.header, lines: e.lines, dates: dateStr(e), bullets: e.bullets.slice(), raw: e }));
  const projs = p.projects.map((e) => ({ title: (e.lines[0] || e.header || 'Project').replace(/\s{2,}/g, ' '), sub: e.lines.slice(1).join(' · '), dates: dateStr(e), bullets: e.bullets.slice() }));
  const edu = p.education.map((e) => ({ line: e.lines[0], sub: e.lines.slice(1).join(' · '), dates: e.start ? dateStr(e) : (e.year || '') }));
  const certSrc = p.sections.certifications; const { certs, langs } = splitCertsLangs(certSrc);
  return { name, headline, contact, summary: p.sections.summary.join(' '), skills, experience: exps, projects: projs, education: edu, certifications: certs, languages: langs };
}

const TUNING = (profile) => ({
  primary: profile.prefers,
  skillsStyle: profile.weights.required >= 0.38 ? 'exact-keywords' : 'grouped',
  bulletFocus: profile.weights.context >= 0.2,
  dateFmt: profile.dates,
});

/** Deterministic, truth-preserving tailoring: reorder + alias JD phrasing onto skills the candidate already has. */
function tailorDeterministic(model, jd, profile, fullText) {
  const m = JSON.parse(JSON.stringify(model)); const changes = [];
  const jdSkills = jd.skills.filter((s) => !s.soft);
  const jdCanon = new Set(jdSkills.map((s) => s.canonical));
  const weight = new Map(jdSkills.map((s) => [s.canonical, s.weight]));
  const score = (item) => { let best = 0; for (const s of SKILLS) if (jdCanon.has(s.canonical) && countSkill(item, s).count) best = Math.max(best, weight.get(s.canonical)); return best; };
  for (const g of m.skills) {
    const before = g.items.join('|');
    g.items = g.items.map((x, i) => ({ x, i, s: score(x) })).sort((a, b) => b.s - a.s || a.i - b.i).map((o) => o.x);
    if (g.items.join('|') !== before) changes.push(`Reordered "${g.label}" to lead with ${g.items.slice(0, 3).join(', ')}`);
    g.s = Math.max(0, ...g.items.map(score));
  }
  m.skills.sort((a, b) => b.s - a.s); // stable: groups with JD hits first
  // alias exact JD phrasing next to the candidate's own wording (only when candidate genuinely has the skill)
  for (const js of jdSkills) {
    const sk = byName.get(js.canonical); if (!sk) continue;
    const has = countSkill(fullText, sk).count > 0; if (!has) continue;
    for (const term of js.terms) {
      if (countTerm(fullText, term) > 0) continue;
      const shown = (js.display && js.display[term]) || term;
      if (m.skills.some((g) => g.items.some((it) => norm(it.replace(/\s*\(.*\)$/, '')) === norm(shown)))) continue;
      for (const g of m.skills) { const idx = g.items.findIndex((it) => countSkill(it, sk).count > 0); if (idx >= 0) { g.items[idx] = `${g.items[idx]} (${shown})`; changes.push(`Added the JD's wording "${shown}" beside your existing "${g.items[idx].split(' (')[0]}"`); break; } }
    }
  }
  return { model: m, changes };
}

/* ------------------------------------------------------------- writers */
const FONT = 'Calibri';
function toDocx(m) {
  const P = (children, opts = {}) => new Paragraph({ children, spacing: { after: 40 }, ...opts });
  const T = (text, o = {}) => new TextRun({ text, font: FONT, size: 21, ...o });
  const H = (t) => new Paragraph({ children: [new TextRun({ text: t.toUpperCase(), bold: true, font: FONT, size: 22 })], spacing: { before: 160, after: 60 }, border: { bottom: { style: BorderStyle.SINGLE, size: 6, color: '444444', space: 1 } } });
  const tabbed = (left, right, bold = true) => new Paragraph({ tabStops: [{ type: TabStopType.RIGHT, position: 10300 }], spacing: { before: 80, after: 20 }, children: [new TextRun({ text: left, bold, font: FONT, size: 21 }), ...(right ? [new TextRun({ text: '\t' + right, font: FONT, size: 21 })] : [])] });
  const B = (t) => new Paragraph({ children: [T(t)], numbering: { reference: 'b', level: 0 }, spacing: { after: 20 } });
  const c = [];
  c.push(new Paragraph({ children: [new TextRun({ text: m.name, bold: true, font: FONT, size: 36 })], spacing: { after: 40 } }));
  if (m.headline) c.push(P([T(m.headline, { bold: true })]));
  if (m.contact) c.push(P([T(m.contact)]));
  if (m.summary) { c.push(H('Summary')); c.push(P([T(m.summary)])); }
  if (m.skills.length) { c.push(H('Skills')); for (const g of m.skills) c.push(P([T(g.label + ': ', { bold: true }), T(g.items.join(', '))])); }
  if (m.experience.length) { c.push(H('Experience')); for (const e of m.experience) { c.push(tabbed(`${e.title || e.header} | ${e.company || ''}`.replace(/ \| $/, ''), e.dates)); for (const b of e.bullets) c.push(B(b)); } }
  if (m.projects.length) { c.push(H('Projects')); for (const e of m.projects) { c.push(tabbed(e.title + (e.sub ? ' | ' + e.sub : ''), e.dates)); for (const b of e.bullets) c.push(B(b)); } }
  if (m.education.length) { c.push(H('Education')); for (const e of m.education) c.push(tabbed(e.line + (e.sub ? ' | ' + e.sub : ''), e.dates, false)); }
  if (m.certifications.length) { c.push(H('Certifications')); for (const x of m.certifications) c.push(B(x)); }
  if (m.languages.length) { c.push(H('Languages')); c.push(P([T(m.languages.join(', '))])); }
  return new Document({ creator: m.name, title: `${m.name} – Resume`, numbering: { config: [{ reference: 'b', levels: [{ level: 0, format: LevelFormat.BULLET, text: '•', alignment: AlignmentType.LEFT, style: { paragraph: { indent: { left: 360, hanging: 220 } } } }] }] },
    sections: [{ properties: { page: { margin: { top: 720, bottom: 720, left: 760, right: 760 } } }, children: c }] });
}
function toPdf(m, file) {
  return new Promise((res, rej) => {
    const doc = new PDFDocument({ size: 'A4', margins: { top: 40, bottom: 40, left: 46, right: 46 }, info: { Title: `${m.name} – Resume`, Author: m.name } });
    const s = fs.createWriteStream(file); doc.pipe(s); s.on('finish', res); s.on('error', rej);
    const W = doc.page.width - 92;
    const H = (t) => { doc.moveDown(0.5); doc.font('Helvetica-Bold').fontSize(10.5).text(t.toUpperCase(), { width: W }); const y = doc.y; doc.moveTo(46, y).lineTo(46 + W, y).lineWidth(0.6).stroke('#444'); doc.moveDown(0.25); };
    const row = (l, r, bold = true) => { doc.font(bold ? 'Helvetica-Bold' : 'Helvetica').fontSize(10); const y = doc.y; if (r) { const rw = doc.widthOfString(r); doc.text(l, 46, y, { width: W - rw - 8, continued: false }); const y2 = doc.y; doc.font('Helvetica').text(r, 46 + W - rw, y, { width: rw + 2, lineBreak: false }); doc.y = y2; } else doc.text(l, 46, y, { width: W }); };
    const bullet = (t) => { doc.font('Helvetica').fontSize(9.8).text('•  ' + t, 54, doc.y, { width: W - 8, indent: 0, lineGap: 1 }); };
    doc.font('Helvetica-Bold').fontSize(18).text(m.name, 46, 40, { width: W });
    if (m.headline) doc.font('Helvetica-Bold').fontSize(10).text(m.headline, 46, doc.y, { width: W });
    if (m.contact) doc.font('Helvetica').fontSize(9.5).text(m.contact, 46, doc.y, { width: W });
    if (m.summary) { H('Summary'); doc.font('Helvetica').fontSize(9.8).text(m.summary, 46, doc.y, { width: W, lineGap: 1 }); }
    if (m.skills.length) { H('Skills'); for (const g of m.skills) { doc.font('Helvetica-Bold').fontSize(9.8).text(g.label + ': ', 46, doc.y, { width: W, continued: true }).font('Helvetica').text(g.items.join(', ')); } }
    if (m.experience.length) { H('Experience'); for (const e of m.experience) { doc.moveDown(0.2); row(`${e.title || e.header} | ${e.company || ''}`.replace(/ \| $/, ''), e.dates); for (const b of e.bullets) bullet(b); } }
    if (m.projects.length) { H('Projects'); for (const e of m.projects) { doc.moveDown(0.2); row(e.title + (e.sub ? ' | ' + e.sub : ''), e.dates); for (const b of e.bullets) bullet(b); } }
    if (m.education.length) { H('Education'); for (const e of m.education) row(e.line + (e.sub ? ' | ' + e.sub : ''), e.dates, false); }
    if (m.certifications.length) { H('Certifications'); for (const x of m.certifications) bullet(x); }
    if (m.languages.length) { H('Languages'); doc.font('Helvetica').fontSize(9.8).text(m.languages.join(', '), 46, doc.y, { width: W }); }
    doc.end();
  });
}
function toTxt(m) {
  const L = []; L.push(m.name); if (m.headline) L.push(m.headline); if (m.contact) L.push(m.contact);
  const sec = (t) => { L.push('', t.toUpperCase()); };
  if (m.summary) { sec('Summary'); L.push(m.summary); }
  if (m.skills.length) { sec('Skills'); m.skills.forEach((g) => L.push(`${g.label}: ${g.items.join(', ')}`)); }
  if (m.experience.length) { sec('Experience'); m.experience.forEach((e) => { L.push(`${e.title || e.header} | ${e.company || ''}  ${e.dates}`); e.bullets.forEach((b) => L.push('- ' + b)); }); }
  if (m.projects.length) { sec('Projects'); m.projects.forEach((e) => { L.push(`${e.title}${e.sub ? ' | ' + e.sub : ''}  ${e.dates}`); e.bullets.forEach((b) => L.push('- ' + b)); }); }
  if (m.education.length) { sec('Education'); m.education.forEach((e) => L.push(`${e.line}${e.sub ? ' | ' + e.sub : ''}  ${e.dates}`)); }
  if (m.certifications.length) { sec('Certifications'); m.certifications.forEach((x) => L.push('- ' + x)); }
  if (m.languages.length) { sec('Languages'); L.push(m.languages.join(', ')); }
  return L.join('\n') + '\n';
}
async function writeAll(model, outDir, base) {
  fs.mkdirSync(outDir, { recursive: true });
  const files = { docx: path.join(outDir, base + '.docx'), pdf: path.join(outDir, base + '.pdf'), txt: path.join(outDir, base + '.txt') };
  fs.writeFileSync(files.docx, await Packer.toBuffer(toDocx(model)));
  await toPdf(model, files.pdf); fs.writeFileSync(files.txt, toTxt(model));
  return files;
}
module.exports = { buildModel, tailorDeterministic, writeAll, TUNING, toTxt, splitCertsLangs };

/* ------------------------------------------------ positioning (opt-in, truth-preserving) */
function relevance(text, jd) { let r = 0; for (const s of jd.skills) { const k = byName.get(s.canonical); if (k && !s.soft && countSkill(text, k).count) r += s.weight; } return r; }
/**
 * opts: { keepProjects (default 2), founderAsExperience (default true), retitleHeadline (default true) }
 * Reorganises REAL content only. Nothing is added except the user's target title in the headline.
 */
function applyPositioning(model, jd, opts = {}, fullText = '') {
  const m = JSON.parse(JSON.stringify(model)); const changes = [];
  const keep = opts.keepProjects ?? 2;
  const scored = m.projects.map((p) => ({ p, r: relevance(p.title + ' ' + p.sub + ' ' + p.bullets.join(' '), jd) }));
  if (opts.founderAsExperience !== false) {
    for (const o of scored.filter((x) => /founder/i.test(x.p.title) && x.r > 0)) {
      const [name, role] = o.p.title.split(/\s*·\s*/); const roleClean = (role || 'Founder').replace(/\s+\S+\.(com|net|io|ai|co)\S*/i, '').trim();
      const dom = ((role || '') + ' ' + o.p.title).match(/\b[\w-]+\.(com|net|io|ai|co)\b/i);
      m.experience.push({ title: roleClean, company: `${name.trim()}${dom ? ' (' + dom[0] + ')' : ''}`, header: o.p.title, lines: [o.p.title], dates: o.p.dates, bullets: o.p.bullets, founder: true, rel: o.r });
      o.moved = true; changes.push(`Moved "${name.trim()}" from Projects to Experience as ${roleClean}`);
    }
    m.experience.forEach((e) => { e.rel = e.rel ?? relevance((e.bullets || []).join(' ') + ' ' + (e.title || ''), jd); });
    const cur = m.experience.filter((e) => /present/i.test(e.dates)); const past = m.experience.filter((e) => !/present/i.test(e.dates));
    cur.sort((a, b) => b.rel - a.rel); m.experience = [...cur, ...past];
  }
  const rest = scored.filter((x) => !x.moved).sort((a, b) => b.r - a.r);
  const detailed = rest.slice(0, keep).map((x) => x.p); const compressed = rest.slice(keep).map((x) => x.p);
  if (compressed.length) {
    const line = 'Also delivered: ' + compressed.map((p) => `${p.title.replace(/\s*·.*$/, '').replace(/\s{2,}.*$/, '')}${p.sub ? ' (' + p.sub.split(' · ')[0] + ')' : ''}${p.dates ? ', ' + p.dates : ''}`).join('; ') + '.';
    detailed.push({ title: 'Other client and venture work', sub: '', dates: '', bullets: [line], compressed: true });
    changes.push(`Kept ${keep} most role-relevant projects in detail; compressed ${compressed.length} others into one line`);
  }
  m.projects = detailed.filter((p) => p.title);
  if (opts.retitleHeadline !== false && jd.title) {
    const proven = jd.skills.filter((s) => !s.soft).map((s) => s.canonical).filter((c) => countSkill(fullText, byName.get(c) || { terms: [] }).count).slice(0, 3);
    if (proven.length) { m.headline = `${jd.title} | ${proven.map((c) => (byName.get(c).terms[0].length <= 4 ? c.toUpperCase() : c.replace(/\b\w/g, (x) => x.toUpperCase()))).join(', ')}`; changes.push('Headline now states ONE target role plus skills you can evidence (edit if it overstates your current title)'); }
  }
  return { model: m, changes };
}
/** User-supplied facts only (we never guess them). */
function applyFacts(model, facts = {}) {
  const m = JSON.parse(JSON.stringify(model)); const changes = []; const add = [];
  if (facts.linkedin) { add.push(facts.linkedin.replace(/^https?:\/\/(www\.)?/, '')); changes.push('Added LinkedIn URL you supplied'); }
  if (facts.locationLine) { add.push(facts.locationLine); changes.push('Added location line you supplied'); }
  if (facts.workRights) { add.push(facts.workRights); changes.push('Added work-rights line you supplied'); }
  if (add.length) m.contact = (m.contact ? m.contact + ' | ' : '') + add.join(' | ');
  if (facts.degreeNote) { const e = m.education.find((x) => /m\.?sc|master/i.test(x.line)); if (e) { e.sub = (e.sub ? e.sub + ' | ' : '') + facts.degreeNote; changes.push('Added degree status note you supplied'); } }
  return { model: m, changes };
}
module.exports.applyPositioning = applyPositioning; module.exports.applyFacts = applyFacts;
