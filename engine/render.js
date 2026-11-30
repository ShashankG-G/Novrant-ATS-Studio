'use strict';
/**
 * Template + country renderer: turns the neutral resume model into DOCX, PDF and TXT.
 * All layouts are single-column, text-only and ATS-safe (see templates.js). Country profiles only change form (see countries.js).
 */
const fs = require('fs');
const path = require('path');
const { Document, Packer, Paragraph, TextRun, TabStopType, AlignmentType, LevelFormat, BorderStyle, ShadingType, ImageRun,
  HorizontalPositionRelativeFrom, HorizontalPositionAlign, VerticalPositionRelativeFrom, TextWrappingType } = require('docx');
const PDFDocument = require('pdfkit');
const T = require('./templates');
const C = require('./countries');
const photoLib = require('./photo');

const PAPER = { A4: { w: 595.28, h: 841.89, tw: 11906, th: 16838 }, LETTER: { w: 612, h: 792, tw: 12240, th: 15840 } };
const PHOTO_BOX = { w: 76, h: 98, gap: 16 }; // pt
const HEAD = { summary: null, skills: 'Skills', experience: 'Experience', projects: 'Projects', education: 'Education', certifications: 'Certifications', languages: 'Languages' };

/** Characters outside the PDF base fonts' WinAnsi set are folded to plain Latin so nothing prints as a missing glyph. */
const WIN = /[ -~ -ÿ–—‘’“”•…€™]/;
const EXTRA = { 'ł': 'l', 'Ł': 'L', 'đ': 'd', 'Đ': 'D', 'ø': 'o', 'Ø': 'O', 'ı': 'i', 'İ': 'I', 'ß': 'ss', 'æ': 'ae', 'Æ': 'AE', 'œ': 'oe', 'Œ': 'OE', 'ð': 'd', 'þ': 'th', '‐': '-', '‑': '-', '‒': '-', '−': '-', '­': '' };
function pdfSafe(s) {
  return String(s == null ? '' : s).normalize('NFC').split('').map((ch) => {
    if (WIN.test(ch)) return ch; if (EXTRA[ch] !== undefined) return EXTRA[ch];
    const d = ch.normalize('NFD').replace(/[̀-ͯ]/g, ''); return d && WIN.test(d[0]) ? d : '';
  }).join('');
}

/** Build the country/template-specific view of the model. Pure: no I/O. */
function buildView(model, opts = {}) {
  const tpl = T.resolve(opts.template || T.DEFAULT_ID); if (!tpl) throw new Error('Unknown template: ' + opts.template);
  const country = C.get(opts.country || 'standard'); if (!country) throw new Error('Unknown country: ' + opts.country);
  const notes = []; const dt = (s) => C.convertDates(s, country.dates);
  const pers = C.personalLine(country, opts.personal || {});
  if (pers.dropped.length) notes.push(`Not shown for ${country.name}: ${pers.dropped.map((k) => C.PERSONAL_LABELS[k].toLowerCase()).join(', ')} (employers there do not expect it).`);
  let photo = null;
  if (opts.photo) {
    if (country.photo === 'never') notes.push(`Photo not included: ${country.name} ${country.doc}s omit photos.`);
    else { const p = opts.photo.data ? opts.photo : null; if (p) photo = p; }
  }
  let order = country.order.slice();
  if (country.eduFirstIfNoExperience && !(model.experience || []).length) order = ['summary', 'education', 'skills', 'projects', 'certifications', 'languages'];
  const sections = [];
  for (const key of order) {
    if (key === 'summary' && model.summary) sections.push({ key, title: country.summary, text: model.summary });
    else if (key === 'skills' && (model.skills || []).length) sections.push({ key, title: HEAD.skills, groups: model.skills });
    else if (key === 'experience' && (model.experience || []).length) sections.push({ key, title: HEAD.experience, entries: model.experience.map((e) => ({ left: `${e.title || e.header} | ${e.company || ''}`.replace(/ \| $/, ''), right: dt(e.dates), bullets: e.bullets })) });
    else if (key === 'projects' && (model.projects || []).length) sections.push({ key, title: HEAD.projects, entries: model.projects.map((e) => ({ left: e.title + (e.sub ? ' | ' + e.sub : ''), right: dt(e.dates), bullets: e.bullets })) });
    else if (key === 'education' && (model.education || []).length) sections.push({ key, title: HEAD.education, entries: model.education.map((e) => ({ left: e.line + (e.sub ? ' | ' + e.sub : ''), right: dt(e.dates), bullets: [], plain: true })) });
    else if (key === 'certifications' && (model.certifications || []).length) sections.push({ key, title: HEAD.certifications, bullets: model.certifications });
    else if (key === 'languages' && (model.languages || []).length) sections.push({ key, title: HEAD.languages, text: model.languages.join(', ') });
  }
  return { tpl, country, name: model.name, headline: model.headline, contact: model.contact, personalLine: pers.line, personalUsed: pers.used, photo, sections, notes, docLabel: country.doc };
}

/* ---------------------------------------------------------------- DOCX */
function toDocx(v, scale = 1, photoOk = true) {
  const L = v.tpl.layoutSpec, P = v.tpl.palSpec, paper = PAPER[v.country.paper];
  const font = L.font === 'serif' ? 'Cambria' : 'Calibri'; const hp = (pt) => Math.round(pt * scale * 2); // half-points
  const margin = Math.round(L.margin * scale * 20); const content = paper.tw - 2 * margin;
  const col = (k) => (k === 'accent' ? P.accent : P.ink);
  const run = (text, o = {}) => new TextRun({ text, font, size: hp(o.size || L.body), color: o.color || P.ink, bold: o.bold, italics: o.italics, characterSpacing: o.spacing ? Math.round(o.spacing * 20) : undefined });
  const gap = (pt) => Math.round(pt * L.gap * scale * 20);
  const usePhoto = !!(v.photo && photoOk); const indentRight = usePhoto ? Math.round((PHOTO_BOX.w + PHOTO_BOX.gap) * 20) : 0;
  const bandBorder = L.name.band ? { top: { style: BorderStyle.SINGLE, size: 4, color: P.tint, space: 6 }, bottom: { style: BorderStyle.SINGLE, size: 4, color: P.tint, space: 6 }, left: { style: BorderStyle.SINGLE, size: 4, color: P.tint, space: 6 }, right: { style: BorderStyle.SINGLE, size: 4, color: P.tint, space: 6 } } : undefined;
  const hdrP = (children, o = {}) => new Paragraph({ children, alignment: L.name.align === 'center' ? AlignmentType.CENTER : AlignmentType.LEFT, spacing: { before: o.before || 0, after: o.after ?? gap(2) }, indent: indentRight ? { right: indentRight } : undefined, ...(L.name.band ? { shading: { type: ShadingType.CLEAR, fill: P.tint, color: 'auto' }, border: bandBorder } : {}) });
  const c = [];
  const nameKids = [run(v.name, { size: L.name.size, bold: true, color: col(L.name.color) })];
  if (usePhoto) {
    const f = photoLib.fit(v.photo, PHOTO_BOX.w, PHOTO_BOX.h);
    nameKids.push(new ImageRun({ type: v.photo.type, data: v.photo.data, transformation: { width: Math.round(f.w * 96 / 72), height: Math.round(f.h * 96 / 72) },
      floating: { horizontalPosition: { relative: HorizontalPositionRelativeFrom.MARGIN, align: HorizontalPositionAlign.RIGHT }, verticalPosition: { relative: VerticalPositionRelativeFrom.PARAGRAPH, offset: 0 }, wrap: { type: TextWrappingType.NONE }, allowOverlap: true, behindDocument: false },
      altText: { title: 'Profile photo', description: 'Profile photo of the candidate', name: 'Profile photo' } }));
  }
  c.push(hdrP(nameKids, { after: gap(2) }));
  if (v.headline) c.push(hdrP([run(v.headline, { bold: true, size: L.body + 0.5 })]));
  if (v.contact) c.push(hdrP([run(v.contact, { size: L.body - 0.3 })]));
  if (v.personalLine) c.push(hdrP([run(v.personalLine, { size: L.body - 0.3 })]));
  if (usePhoto) c.push(new Paragraph({ children: [], spacing: { before: 0, after: 0, line: Math.round(Math.max(0, (PHOTO_BOX.h - 62) * scale) * 20), lineRule: 'exact' } })); // spacer so the photo never overlaps the first heading
  const rule = { thin: { style: BorderStyle.SINGLE, size: 6, color: L.head.color === 'ink' ? '444444' : P.rule, space: 1 }, thick: { style: BorderStyle.SINGLE, size: 14, color: P.accent, space: 1 }, double: { style: BorderStyle.DOUBLE, size: 6, color: P.accent, space: 1 }, dotted: { style: BorderStyle.DOTTED, size: 8, color: P.accent, space: 1 } }[L.head.rule];
  const H = (title) => new Paragraph({ keepNext: true, alignment: L.head.align === 'center' ? AlignmentType.CENTER : AlignmentType.LEFT, children: [run(L.head.caps ? title.toUpperCase() : title, { size: L.head.size, bold: true, color: col(L.head.color), spacing: L.head.spacing })],
    spacing: { before: gap(L.head.before), after: gap(L.head.after) },
    ...(rule ? { border: { bottom: rule } } : {}),
    ...(L.head.bar ? { border: { left: { style: BorderStyle.SINGLE, size: 30, color: P.accent, space: 6 } }, indent: { left: 140 } } : {}),
    ...(L.head.band ? { shading: { type: ShadingType.CLEAR, fill: P.tint, color: 'auto' }, border: { top: { style: BorderStyle.SINGLE, size: 4, color: P.tint, space: 2 }, bottom: { style: BorderStyle.SINGLE, size: 4, color: P.tint, space: 2 }, left: { style: BorderStyle.SINGLE, size: 4, color: P.tint, space: 4 } } } : {}) });
  const row = (left, right, bold = true) => new Paragraph({ keepNext: false, tabStops: [{ type: TabStopType.RIGHT, position: content }], spacing: { before: gap(4), after: gap(1) }, children: [run(left, { bold }), ...(right ? [run('\t' + right)] : [])] });
  const B = (t) => new Paragraph({ children: [run(t)], numbering: { reference: 'b', level: 0 }, spacing: { after: gap(1) } });
  const P_ = (children) => new Paragraph({ children, spacing: { after: gap(2) } });
  for (const s of v.sections) {
    c.push(H(s.title));
    if (s.text) c.push(P_([run(s.text)]));
    if (s.groups) for (const g of s.groups) c.push(P_([run(g.label + ': ', { bold: true }), run(g.items.join(', '))]));
    if (s.entries) for (const e of s.entries) { c.push(row(e.left, e.right, !e.plain)); for (const b of e.bullets) c.push(B(b)); }
    if (s.bullets) for (const b of s.bullets) c.push(B(b));
  }
  return new Document({ creator: v.name, title: `${v.name} - ${v.docLabel}`,
    numbering: { config: [{ reference: 'b', levels: [{ level: 0, format: LevelFormat.BULLET, text: '•', alignment: AlignmentType.LEFT, style: { paragraph: { indent: { left: 360, hanging: 220 } } } }] }] },
    sections: [{ properties: { page: { size: { width: paper.tw, height: paper.th }, margin: { top: margin, bottom: margin, left: margin, right: margin } } }, children: c }] });
}

/* ---------------------------------------------------------------- PDF */
const hex = (h) => '#' + h;
function toPdf(v, file, scale = 1) {
  return new Promise((res, rej) => {
    const L = v.tpl.layoutSpec, P = v.tpl.palSpec, paper = PAPER[v.country.paper], m = L.margin * scale;
    const F = L.font === 'serif' ? { r: 'Times-Roman', b: 'Times-Bold' } : { r: 'Helvetica', b: 'Helvetica-Bold' };
    const doc = new PDFDocument({ size: [paper.w, paper.h], margins: { top: m, bottom: m, left: m, right: m }, info: { Title: pdfSafe(`${v.name} - ${v.docLabel}`), Author: pdfSafe(v.name) } });
    let pages = 1; doc.on('pageAdded', () => { pages++; });
    const s = fs.createWriteStream(file); doc.pipe(s); s.on('finish', () => res({ pages })); s.on('error', rej);
    const W = paper.w - 2 * m, X = m, bottom = paper.h - m; const sz = (pt) => pt * scale; const gap = (pt) => pt * L.gap * scale;
    const col = (k) => hex(k === 'accent' ? P.accent : P.ink);
    const usePhoto = !!v.photo; const hw = usePhoto ? W - PHOTO_BOX.w - PHOTO_BOX.gap : W;
    const txt = pdfSafe;
    const hdr = [{ t: txt(v.name), size: L.name.size, bold: true, color: col(L.name.color) }];
    if (v.headline) hdr.push({ t: txt(v.headline), size: L.body + 0.5, bold: true, color: hex(P.ink) });
    if (v.contact) hdr.push({ t: txt(v.contact), size: L.body - 0.3, bold: false, color: hex(P.ink) });
    if (v.personalLine) hdr.push({ t: txt(v.personalLine), size: L.body - 0.3, bold: false, color: hex(P.ink) });
    const align = L.name.align === 'center' ? 'center' : 'left';
    const hh = (h) => { doc.font(h.bold ? F.b : F.r).fontSize(sz(h.size)); return doc.heightOfString(h.t, { width: hw, align }); };
    const blockH = hdr.reduce((a, h) => a + hh(h) + 2 * scale, 0);
    const top = m; const pad = L.name.band ? 10 * scale : 0;
    if (L.name.band) { doc.save().rect(X - pad, top - pad, W + 2 * pad, Math.max(blockH, usePhoto ? PHOTO_BOX.h : 0) + 2 * pad).fill(hex(P.tint)).restore(); }
    let y = top;
    for (const h of hdr) { doc.font(h.bold ? F.b : F.r).fontSize(sz(h.size)).fillColor(h.color).text(h.t, X, y, { width: hw, align }); y = doc.y + 2 * scale; }
    if (usePhoto) { const f = photoLib.fit(v.photo, PHOTO_BOX.w, PHOTO_BOX.h); doc.image(v.photo.data, X + W - PHOTO_BOX.w + (PHOTO_BOX.w - f.w), top, { width: f.w, height: f.h }); y = Math.max(y, top + f.h + 4); }
    doc.y = y + pad * 0.6; doc.fillColor(hex(P.ink));
    const room = (need) => { if (doc.y + need > bottom) doc.addPage(); };
    const heading = (title) => {
      room(50); doc.y += gap(L.head.before); const t = L.head.caps ? title.toUpperCase() : title; const y0 = doc.y;
      doc.font(F.b).fontSize(sz(L.head.size)).fillColor(col(L.head.color));
      const th = doc.heightOfString(t, { width: W });
      if (L.head.band) doc.save().rect(X - 4, y0 - 2, W + 8, th + 4).fill(hex(P.tint)).restore().fillColor(col(L.head.color));
      if (L.head.bar) { doc.save().rect(X - 8, y0 - 1, 3.5, th + 2).fill(hex(P.accent)).restore().fillColor(col(L.head.color)); }
      doc.text(t, X, y0, { width: W, align: L.head.align === 'center' ? 'center' : 'left', characterSpacing: L.head.spacing * scale * 0.5 });
      const yy = doc.y + 1;
      if (L.head.rule !== 'none') {
        const c = L.head.rule === 'thin' && L.head.color === 'ink' ? '#444444' : (L.head.rule === 'thin' ? hex(P.rule) : hex(P.accent));
        const lw = { thin: 0.6, thick: 1.6, double: 0.5, dotted: 0.8 }[L.head.rule];
        doc.save().lineWidth(lw).strokeColor(c); if (L.head.rule === 'dotted') doc.dash(1, { space: 2 });
        doc.moveTo(X, yy).lineTo(X + W, yy).stroke(); if (L.head.rule === 'double') doc.moveTo(X, yy + 2.2).lineTo(X + W, yy + 2.2).stroke(); doc.restore();
        doc.y = yy + (L.head.rule === 'double' ? 3 : 1) + gap(L.head.after);
      } else doc.y = yy + gap(L.head.after);
      doc.fillColor(hex(P.ink));
    };
    const row = (l, r, bold) => {
      room(38); doc.y += gap(3.5); doc.font(bold ? F.b : F.r).fontSize(sz(L.body)).fillColor(hex(P.ink)); const y0 = doc.y;
      if (r) { doc.font(F.r); const rw = doc.widthOfString(txt(r)); doc.font(bold ? F.b : F.r); doc.text(txt(l), X, y0, { width: W - rw - 10 }); const y2 = doc.y; doc.font(F.r).text(txt(r), X + W - rw, y0, { width: rw + 2, lineBreak: false }); doc.y = y2; }
      else doc.text(txt(l), X, y0, { width: W });
    };
    const bullet = (t) => { room(16); doc.font(F.r).fontSize(sz(L.body - 0.2)).text('•  ' + txt(t), X + 8, doc.y, { width: W - 8, lineGap: 1 * scale }); };
    for (const s of v.sections) {
      heading(s.title);
      if (s.text) doc.font(F.r).fontSize(sz(L.body - 0.2)).text(txt(s.text), X, doc.y, { width: W, lineGap: 1 * scale });
      if (s.groups) for (const g of s.groups) { room(16); doc.font(F.b).fontSize(sz(L.body - 0.2)).text(txt(g.label) + ': ', X, doc.y, { width: W, continued: true }).font(F.r).text(txt(g.items.join(', '))); }
      if (s.entries) for (const e of s.entries) { row(e.left, e.right, !e.plain); for (const b of e.bullets) bullet(b); }
      if (s.bullets) for (const b of s.bullets) bullet(b);
    }
    doc.end();
  });
}

/* ---------------------------------------------------------------- TXT */
function toTxt(v) {
  const o = [v.name]; if (v.headline) o.push(v.headline); if (v.contact) o.push(v.contact); if (v.personalLine) o.push(v.personalLine);
  for (const s of v.sections) {
    o.push('', s.title.toUpperCase());
    if (s.text) o.push(s.text);
    if (s.groups) s.groups.forEach((g) => o.push(`${g.label}: ${g.items.join(', ')}`));
    if (s.entries) s.entries.forEach((e) => { o.push(`${e.left}${e.right ? '  ' + e.right : ''}`); e.bullets.forEach((b) => o.push('- ' + b)); });
    if (s.bullets) s.bullets.forEach((b) => o.push('- ' + b));
  }
  return o.join('\n') + '\n';
}

/**
 * writeAll(model, outDir, base, {template, country, photo, personal, maxPages})
 * Renders PDF first (to measure pages), shrinks spacing/fonts a little if it runs over the page budget, then renders the DOCX with the same scale.
 */
async function writeAll(model, outDir, base, opts = {}) {
  fs.mkdirSync(outDir, { recursive: true });
  const view = buildView(model, opts);
  const stem = base || (view.name || 'resume').replace(/[^A-Za-z0-9]+/g, '_');
  const files = { docx: path.join(outDir, stem + '.docx'), pdf: path.join(outDir, stem + '.pdf'), txt: path.join(outDir, stem + '.txt') };
  const budget = opts.maxPages || 2; let scale = 1, pages = 0;
  for (const sc of [1, 0.95, 0.9, 0.86]) { scale = sc; ({ pages } = await toPdf(view, files.pdf, sc)); if (pages <= budget) break; }
  fs.writeFileSync(files.docx, await Packer.toBuffer(toDocx(view, scale)));
  fs.writeFileSync(files.txt, toTxt(view));
  const format = { template: view.tpl.id, templateName: view.tpl.name, country: opts.country || 'standard', countryName: view.country.name, paper: view.country.paper, docLabel: view.docLabel, pages, scale, photo: !!view.photo, personalUsed: view.personalUsed, notes: view.notes, dateStyle: view.country.dates, sections: view.sections.map((s) => s.key) };
  return { files, format, view };
}
module.exports = { buildView, toDocx, toPdf, toTxt, writeAll, pdfSafe, PAPER, PHOTO_BOX };
