'use strict';
/** "Act as an ATS filter": scans the NEW resume file and reports readable vs risky sections + a pass/fail checklist. */
const PROFILES = require('./data/ats-profiles');
const { parseResume } = require('./parse');
const { idealText, readDocument } = require('./sim');
const { norm, tokens, jaccard } = require('./util');

function sectionMatrix(ex) {
  const truth = parseResume(idealText(ex)); const rows = [];
  for (const p of Object.values(PROFILES)) {
    const got = parseResume(readDocument(ex, p).text, { strictHeadings: p.strictHeadings });
    const frac = (T, G, f) => (T.length ? T.filter((t) => G.some((g) => jaccard(tokens(f(t)), tokens(f(g))) >= 0.5)).length / T.length : null);
    rows.push({ ats: p.name, id: p.id,
      contact: !!got.email && !!got.name && !!got.phone ? 1 : (got.email ? 0.5 : 0),
      summary: truth.sections.summary.length ? (got.sections.summary.length ? 1 : 0) : null,
      skills: truth.skillItems.length ? got.skillItems.filter((s) => truth.skillItems.map(norm).includes(norm(s))).length / truth.skillItems.length : null,
      experience: frac(truth.experience, got.experience, (e) => e.header),
      projects: frac(truth.projects || [], got.projects || [], (e) => e.header),
      education: frac(truth.education, got.education, (e) => e.header) });
  }
  return rows;
}
function checklist(ex, profile, opts = {}) {
  const s = ex.signals; const t = parseResume(idealText(ex)); const C = [];
  const c = (id, label, pass, detail) => C.push({ id, label, pass: !!pass, detail: detail || '' });
  c('text-layer', 'Real text layer (not an image)', s.textLayer !== false && !s.imageOnly);
  c('single-column', 'Single column reading order', ex.fileType === 'docx' ? s.nativeColumns <= 1 : !s.columns, ex.fileType === 'docx' ? '' : `column-lines=${s.columnLines}`);
  c('no-tables', 'No layout tables', !s.tables);
  c('no-textboxes', 'No text boxes', !s.textboxes);
  c('no-header-footer', 'Nothing important in header/footer', !s.headerHasContact && !s.footerHasContact && !(ex.fileType === 'docx' && (s.headerText || s.footerText)), 'header/footer should be empty');
  c('no-images', opts.photo ? 'Only the profile photo you chose (no other images)' : 'No images or graphics', opts.photo ? s.images <= 1 : !s.images, opts.photo ? 'A photo is ignored by most ATS but can distract some; it is included because you chose it.' : '');
  c('no-icons', 'No icon glyphs / symbols', !s.icons);
  c('no-hidden', 'No hidden/white/tiny text', !(s.hidden.white.length + s.hidden.tiny.length + s.hidden.vanish.length));
  c('contact-body', 'Name, email, phone in body', !!(t.name && t.email && t.phone));
  c('std-headings', 'Only standard section headings', t.headingsFound.every((h) => h.standard), t.headingsFound.filter((h) => !h.standard).map((h) => h.raw).join(', '));
  c('dates', 'Every role has parseable dates', t.experience.length > 0 && t.experience.every((e) => e.start && e.end));
  c('exp-titles', 'Every role has title and company', t.experience.length > 0 && t.experience.every((e) => e.title && e.company));
  c('length', '1 to 2 pages', ex.fileType !== 'pdf' || s.pages <= 2, `pages=${s.pages || '?'}`);
  c('skills-section', 'Dedicated Skills section', t.skillItems.length >= 5);
  const pass = C.filter((x) => x.pass).length;
  return { items: C, passed: pass, total: C.length, percent: Math.round(pass / C.length * 1000) / 10 };
}
module.exports = { sectionMatrix, checklist };
