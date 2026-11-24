'use strict';
/**
 * ATS parse simulator.
 *  readDocument(extracted, profile)  -> the text an ATS with this profile would "see"
 *  idealText(extracted)               -> the human-correct reading (ground truth)
 *  fidelity(extracted, profile)       -> parse-fidelity score 0..100 + itemised issues
 */
const { parseResume, headingOf } = require('./parse');
const { norm, tokens, jaccard } = require('./util');
const { PUA } = require('./extract');

const cellFlat = (c) => c.replace(/\s*\n\s*/g, ' ').trim();

function docxBody(blocks, tableMode, visibleOnly) {
  const out = [];
  for (const it of blocks.items) {
    if (it.type === 'p') { const t = visibleOnly ? it.visible : it.text; if (t !== undefined) out.push(it.isList && t.trim() && !/^\s*[•▪■◦●\-*–·]/.test(t) ? '• ' + t : t); continue; }
    const rows = it.rows;
    if (tableMode === 'scramble') {
      // column-major cell order; the last line of one cell glues onto the first line of the next (no line break)
      const maxC = Math.max(0, ...rows.map((r) => r.length)); let carry = null;
      for (let c = 0; c < maxC; c++) for (const r of rows) { const cellT = r[c]; if (!cellT || !cellT.trim()) continue; const ls = cellT.split('\n').filter((x) => x.trim());
        if (carry !== null) { ls[0] = carry + ls[0]; carry = null; } carry = ls.pop(); out.push(...ls); }
      if (carry !== null) out.push(carry);
    } else for (const r of rows) for (const c of r) if (c.trim()) out.push(...c.split('\n'));
  }
  return out;
}
function idealLines(ex) {
  if (ex.fileType === 'pdf') return [ex.blocks.headerText, ...ex.blocks.aware, ex.blocks.footerText].filter(Boolean).join('\n').split('\n');
  const b = ex.blocks;
  return [b.headerText, ...docxBody(b, 'linear', true), ...b.textboxes.flatMap((t) => t.split('\n')), b.footerText].filter((x) => x !== undefined).join('\n').split('\n');
}
const PAGENUM = /\bpage\s+\d+\s+(of|\/)\s+\d+\b|^\s*\d+\s*\/\s*\d+\s*$/i;
const idealText = (ex) => idealLines(ex).filter((l) => !PAGENUM.test(l)).join('\n');

function readDocument(ex, profile) {
  const notes = [];
  let lines;
  if (ex.fileType === 'pdf') {
    const b = ex.blocks;
    lines = [];
    if (profile.headerFooter === 'read' && b.headerText) lines.push(...b.headerText.split('\n'));
    else if (b.headerText) notes.push('header band skipped');
    lines.push(...(profile.columns === 'rowmajor' ? b.rowmajor : b.aware));
    if (profile.headerFooter === 'read' && b.footerText) lines.push(...b.footerText.split('\n'));
    else if (b.footerText) notes.push('footer band skipped');
    if (profile.columns === 'rowmajor' && ex.signals.columns) notes.push('two-column layout read straight across the page');
  } else {
    const b = ex.blocks; lines = [];
    if (profile.headerFooter === 'read' && b.headerText) lines.push(...b.headerText.split('\n')); else if (b.headerText) notes.push('header skipped');
    lines.push(...docxBody(b, profile.tables));
    if (ex.signals.tables && profile.tables === 'scramble') notes.push('table cells read column-by-column and glued');
    if (b.textboxes.length) {
      if (profile.textboxes === 'drop') notes.push(`${b.textboxes.length} text box(es) dropped`);
      else lines.push(...b.textboxes.flatMap((t) => t.split('\n')));
    }
    if (profile.headerFooter === 'read' && b.footerText) lines.push(...b.footerText.split('\n')); else if (b.footerText) notes.push('footer skipped');
  }
  let text = lines.join('\n');
  const junk = (text.match(PUA) || []).length;
  if (profile.icons === 'garble' && junk) { text = text.replace(PUA, '�'); notes.push(`${junk} icon/symbol glyph(s) turned into junk characters`); }
  else text = text.replace(PUA, '');
  return { text, lines: text.split('\n'), notes, junk: profile.icons === 'garble' ? junk : 0 };
}

const seqIntegrity = (truthLines, simLines) => {
  const T = truthLines.map(norm).filter(Boolean); const S = simLines.map(norm).filter(Boolean);
  if (T.length < 2) return 1;
  const pos = new Map(); S.forEach((l, i) => { if (!pos.has(l)) pos.set(l, i); });
  let kept = 0, n = 0;
  for (let i = 0; i < T.length - 1; i++) { n++; const a = pos.get(T[i]), b = pos.get(T[i + 1]); if (a !== undefined && b !== undefined && b === a + 1) kept++; }
  return n ? kept / n : 1;
};
const entryKey = (e) => `${e.start ? e.start.y + '-' + e.start.m : '?'}|${e.end ? (e.end.present ? 'P' : e.end.y + '-' + e.end.m) : '?'}`;

/** Compare what an ATS would extract against the human-correct reading. */
function compare(truth, got, truthLines, gotLines, profile, extra = {}) {
  const parts = [];
  const add = (key, w, frac, detail) => parts.push({ key, w, frac, detail });
  add('name', 8, truth.name ? (got.name && norm(got.name) === norm(truth.name) ? 1 : 0) : null, truth.name ? (got.name ? `read "${got.name}"` : 'not found') : '');
  add('email', 10, truth.email ? (got.email === truth.email ? 1 : 0) : null, got.email ? '' : 'email not found');
  add('phone', 6, truth.phone ? (got.phone && got.phone.replace(/\D/g, '') === truth.phone.replace(/\D/g, '') ? 1 : 0) : null, got.phone ? '' : 'phone not found');
  add('links', 2, truth.linkedin ? (got.linkedin ? 1 : 0) : null, '');
  // experience
  if (truth.experience.length) {
    let sum = 0; const missing = [];
    for (const te of truth.experience) {
      const ht = tokens(te.header);
      let best = 0;
      for (const ge of got.experience) {
        let sc = 0; if (entryKey(te) === entryKey(ge)) sc += 0.4;
        const j = jaccard(ht, tokens(ge.header)); sc += 0.6 * Math.min(1, j / 0.5);
        if (sc > best) best = sc;
      }
      sum += best; if (best < 0.6) missing.push(te.header || te.rawDate);
    }
    add('experience', 30, sum / truth.experience.length, missing.length ? `lost/garbled: ${missing.slice(0, 3).join('; ')}` : '');
    // bullets
    const gotB = norm(got.experience.flatMap((e) => e.bullets).join(' '));
    const tb = truth.experience.flatMap((e) => e.bullets);
    if (tb.length) { const hit = tb.filter((b) => { const t = norm(b).split(' ').slice(0, 5).join(' '); return t && gotB.includes(t); }).length; add('bullets', 12, hit / tb.length, `${tb.length - hit} of ${tb.length} bullets not attributed to a job`); }
  }
  if (truth.projects && truth.projects.length) {
    let sum = 0; for (const tp of truth.projects) { const ht = tokens(tp.header); let best = 0; for (const gp of (got.projects || [])) best = Math.max(best, Math.min(1, jaccard(ht, tokens(gp.header)) / 0.5)); sum += best; }
    add('projects', 8, sum / truth.projects.length, `${truth.projects.length} project(s) in a section this ATS does not recognise`);
  }
  if (truth.education.length) { const g = got.education.map((e) => norm(e.degree)); add('education', 8, truth.education.filter((e) => g.some((x) => x && (x === norm(e.degree)))).length / truth.education.length, ''); }
  if (truth.skillItems.length) { const g = new Set(got.skillItems.map(norm)); add('skills', 10, truth.skillItems.filter((s) => g.has(norm(s))).length / truth.skillItems.length, `${truth.skillItems.length - truth.skillItems.filter((s) => g.has(norm(s))).length} skills not captured in Skills field`); }
  add('order', 8, seqIntegrity(truthLines, gotLines), 'reading order integrity');
  const W = parts.filter((p) => p.frac !== null); const tot = W.reduce((a, p) => a + p.w, 0);
  let score = tot ? W.reduce((a, p) => a + p.w * p.frac, 0) / tot * 100 : 0;
  score -= Math.min(10, (extra.junk || 0) * 1.5);
  return { score: Math.max(0, Math.round(score * 10) / 10), parts };
}

function issuesFor(ex, profile, truth, got, sim) {
  const s = ex.signals, out = []; const I = (sev, code, msg, fix) => out.push({ sev, code, msg, fix });
  if (ex.fileType === 'pdf' && s.imageOnly) I('critical', 'IMAGE_ONLY', 'No text layer: the PDF is an image/scan. No ATS runs OCR on uploads, so your resume reads as blank.', 'Export a text-based PDF/DOCX from your editor (not a screenshot or print-to-image).');
  if (s.headerHasContact && profile.headerFooter === 'drop') I('critical', 'HEADER_CONTACT', `Contact details sit in the page header, which ${profile.name} skips.`, 'Move name, email, phone, LinkedIn into the main body.');
  if (s.footerHasContact && profile.headerFooter === 'drop') I('high', 'FOOTER_CONTACT', `Contact details sit in the footer, which ${profile.name} skips.`, 'Move contact info into the main body.');
  if (ex.fileType === 'pdf' && s.columns && profile.columns === 'rowmajor') I('critical', 'COLUMNS', `Multi-column layout: ${profile.name} reads straight across the page and interleaves both columns.`, 'Use a single column. Put Skills as its own section.');
  if (ex.fileType === 'docx' && s.tables && profile.tables === 'scramble') I('critical', 'TABLES', `${s.tables} table(s) used for layout: ${profile.name} loses cell relationships (dates/titles/companies get shuffled).`, 'Replace tables with plain paragraphs and tab-aligned dates.');
  else if (ex.fileType === 'docx' && s.tables) I('low', 'TABLES_OK', `Tables present. ${profile.name} reads them row by row, but other ATS in your pipeline may not.`, 'Prefer plain paragraphs.');
  if (s.textboxes && profile.textboxes === 'drop') I('critical', 'TEXTBOX', `${s.textboxes} text box(es): ${profile.name} ignores their content entirely.`, 'Move text-box content into the normal body flow.');
  else if (s.textboxes) I('medium', 'TEXTBOX_ORDER', `${s.textboxes} text box(es): content is pulled out of order.`, 'Move text-box content into the body.');
  if (s.nativeColumns > 1) I('low', 'NATIVE_COLS', 'Word column layout is used. Fine for most parsers, risky for strict ones.', 'Single column is the universal safe choice.');
  if (s.icons && profile.icons === 'garble') I('medium', 'ICONS', `${s.icons} icon/symbol glyph(s) will turn into junk characters in ${profile.name}.`, 'Use plain text labels (Email:, Phone:) not icon fonts.');
  if (s.images > 0 && ex.fileType === 'docx') I('medium', 'IMAGES', `${s.images} embedded image(s)/graphic(s). Text inside images is invisible to ATS.`, 'Remove photos, logos and skill-bar graphics.');
  const hid = s.hidden;
  if (hid.white.length || hid.tiny.length || hid.vanish.length) I('critical', 'HIDDEN_TEXT', `Hidden text found (${hid.white.length} white, ${hid.tiny.length} tiny, ${hid.vanish.length} hidden-attribute run(s)). Modern ATS and recruiters flag this as keyword stuffing; it can get you blacklisted.`, 'Remove it. Novrant never adds hidden text.');
  const nonStd = (truth.headingsFound || []).filter((h) => !h.standard);
  if (nonStd.length && profile.strictHeadings) I('high', 'HEADINGS', `Non-standard section heading(s) ${nonStd.map((h) => '"' + h.raw + '"').join(', ')}: ${profile.name} only recognises canonical headings, so content beneath is left unparsed.`, 'Rename to Experience, Education, Skills, Projects, Certifications.');
  if (/^[A-Z][A-Z &]{3,}\s{2,}[A-Z][A-Z &]{3,}\s*$/m.test(sim.truthText || '')) I('medium', 'SPLIT_HEADING', 'Two section headings share one line (side-by-side blocks). Parsers cannot tell which content belongs to which heading.', 'Give each section its own heading line.');
  if (!truth.email) I('critical', 'NO_EMAIL', 'No email address found anywhere.', 'Add your email in the body.');
  if (!truth.phone) I('medium', 'NO_PHONE', 'No phone number found.', 'Add a phone number with country code.');
  const badDates = truth.experience.filter((e) => !e.start || !e.end);
  if (badDates.length) I('high', 'DATES', `${badDates.length} role(s) have unparseable dates.`, `Use ${profile.dates}.`);
  if (!truth.experience.length) I('high', 'NO_EXPERIENCE', 'Could not identify any dated work-experience entries.', 'Use "Title | Company" then "Mon YYYY – Mon YYYY" on each role.');
  if (profile.prefers === 'docx' && ex.fileType === 'pdf') I('low', 'FORMAT', `${profile.name} parses DOCX more reliably than PDF.`, 'Submit the DOCX version when given a choice.');
  if (ex.fileType === 'pdf' && s.pages > 2) I('low', 'LENGTH', `${s.pages} pages.`, 'Aim for 1–2 pages unless 10+ years of experience.');
  for (const n of sim.notes) if (!out.some((o) => o.msg.toLowerCase().includes(n.split(' ')[0]))) { /* notes feed UI separately */ }
  const order = { critical: 0, high: 1, medium: 2, low: 3 };
  return out.sort((a, b) => order[a.sev] - order[b.sev]);
}

/** How much structured data can be extracted AT ALL, even by a perfect reader. */
function structureScore(t) {
  let sc = 100; const why = [];
  if (!t.name) { sc -= 10; why.push('no name'); }
  if (!t.email) { sc -= 20; why.push('no email'); }
  if (!t.phone) { sc -= 5; why.push('no phone'); }
  if (!t.experience.length) { sc -= 40; why.push('no dated roles'); }
  else { const bad = t.experience.filter((e) => !e.start || !e.end || !(e.title || e.header)).length; if (bad) { sc -= Math.min(30, bad * 10); why.push(bad + ' role(s) missing dates/title'); } }
  if (!t.education.length) { sc -= 5; why.push('no education'); }
  if (t.skillItems.length < 3) { sc -= 5; why.push('thin skills section'); }
  return { score: Math.max(0, sc), why };
}
function fidelity(ex, profile) {
  if (ex.signals.imageOnly || !idealText(ex).trim()) {
    return { score: 0, structure: { score: 0, why: ['no text layer'] }, parts: [], notes: ['no text layer'], issues: issuesFor(ex, profile, parseResume(''), parseResume(''), { notes: [], truthText: '' }), simText: '', truthText: '' };
  }
  const truthText = idealText(ex);
  const truth = parseResume(truthText, { strictHeadings: false });
  const sim = readDocument(ex, profile);
  const got = parseResume(sim.text, { strictHeadings: profile.strictHeadings });
  const cmp = compare(truth, got, truthText.split('\n'), sim.lines, profile, { junk: sim.junk });
  const trust = profile.fileTrust[ex.fileType === 'pdf' ? 'pdf' : 'docx'] ?? 0.95;
  const st = structureScore(truth);
  const score = Math.round(cmp.score * (0.85 + 0.15 * trust) * st.score / 100 * 10) / 10;
  return { score, structure: st, reading: Math.round(cmp.score * (0.85 + 0.15 * trust) * 10) / 10, parts: cmp.parts, notes: sim.notes, issues: issuesFor(ex, profile, truth, got, { ...sim, truthText }), simText: sim.text, truthText, truth, got };
}
module.exports = { readDocument, idealText, fidelity, compare, issuesFor };
