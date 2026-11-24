'use strict';
/** Generates adversarial and clean fixture resumes (DOCX via raw OOXML, PDF via pdfkit). */
const fs = require('fs'); const path = require('path');
const JSZip = require('jszip'); const PDFDocument = require('pdfkit');
const C = require('./content');
const esc = (s) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
const run = (t, o = {}) => `<w:r><w:rPr>${o.bold ? '<w:b/>' : ''}${o.color ? `<w:color w:val="${o.color}"/>` : ''}${o.size ? `<w:sz w:val="${o.size}"/>` : ''}${o.vanish ? '<w:vanish/>' : ''}</w:rPr><w:t xml:space="preserve">${esc(t)}</w:t></w:r>`;
const para = (t, o = {}) => `<w:p>${o.list ? '<w:pPr><w:numPr><w:ilvl w:val="0"/><w:numId w:val="1"/></w:numPr></w:pPr>' : ''}${run(t, o)}</w:p>`;
const dateLine = (l, r) => `<w:p><w:pPr><w:tabs><w:tab w:val="right" w:pos="9500"/></w:tabs></w:pPr>${run(l, { bold: true })}<w:r><w:tab/></w:r>${run(r)}</w:p>`;
const cell = (inner, w) => `<w:tc><w:tcPr><w:tcW w:w="${w}" w:type="dxa"/></w:tcPr>${inner || '<w:p/>'}</w:tc>`;
const tbl = (rows, widths) => `<w:tbl><w:tblPr><w:tblW w:w="0" w:type="auto"/></w:tblPr>${rows.map((r) => `<w:tr>${r.map((c, i) => cell(c, widths[i])).join('')}</w:tr>`).join('')}</w:tbl>`;
const textbox = (inner) => `<w:p><w:r><w:pict><v:shape xmlns:v="urn:schemas-microsoft-com:vml" style="position:absolute"><v:textbox><w:txbxContent>${inner}</w:txbxContent></v:textbox></v:shape></w:pict></w:r></w:p>`;

const main = () => ({
  head: [para(C.name, { bold: true, size: 36 }), para(C.headline, { bold: true }), para(`${C.city} | ${C.phone} | ${C.email} | ${C.linkedin}`)],
  summary: [para('SUMMARY', { bold: true }), para(C.summary)],
  skills: [para('SKILLS', { bold: true }), ...C.skills.map(([a, b]) => para(`${a}: ${b}`))],
  exp: [para('EXPERIENCE', { bold: true }), ...C.jobs.flatMap((j) => [dateLine(`${j.title} | ${j.company}, ${j.loc}`, j.dates), ...j.bullets.map((b) => para(b, { list: true }))])],
  proj: [para('PROJECTS', { bold: true }), ...C.projects.flatMap((p) => [dateLine(p.name, p.dates), ...p.bullets.map((b) => para(b, { list: true }))])],
  edu: [para('EDUCATION', { bold: true }), ...C.edu.map((e) => dateLine(`${e.line} | ${e.school}`, e.dates))],
  certs: [para('CERTIFICATIONS', { bold: true }), ...C.certs.map((c) => para(c, { list: true }))],
});

async function writeDocx(file, { body, header, footer, cols = 1 }) {
  const z = new JSZip();
  z.file('[Content_Types].xml', `<?xml version="1.0" encoding="UTF-8"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/>${header ? '<Override PartName="/word/header1.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.header+xml"/>' : ''}${footer ? '<Override PartName="/word/footer1.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.footer+xml"/>' : ''}<Override PartName="/word/numbering.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.numbering+xml"/></Types>`);
  z.file('_rels/.rels', '<?xml version="1.0" encoding="UTF-8"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/></Relationships>');
  z.file('word/_rels/document.xml.rels', `<?xml version="1.0" encoding="UTF-8"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId9" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/numbering" Target="numbering.xml"/>${header ? '<Relationship Id="rId10" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/header" Target="header1.xml"/>' : ''}${footer ? '<Relationship Id="rId11" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/footer" Target="footer1.xml"/>' : ''}</Relationships>`);
  z.file('word/numbering.xml', '<?xml version="1.0" encoding="UTF-8"?><w:numbering xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:abstractNum w:abstractNumId="0"><w:lvl w:ilvl="0"><w:start w:val="1"/><w:numFmt w:val="bullet"/><w:lvlText w:val="•"/></w:lvl></w:abstractNum><w:num w:numId="1"><w:abstractNumId w:val="0"/></w:num></w:numbering>');
  const NS = 'xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"';
  if (header) z.file('word/header1.xml', `<?xml version="1.0" encoding="UTF-8"?><w:hdr ${NS}>${header}</w:hdr>`);
  if (footer) z.file('word/footer1.xml', `<?xml version="1.0" encoding="UTF-8"?><w:ftr ${NS}>${footer}</w:ftr>`);
  z.file('word/document.xml', `<?xml version="1.0" encoding="UTF-8"?><w:document ${NS}><w:body>${body}<w:sectPr>${header ? '<w:headerReference w:type="default" r:id="rId10"/>' : ''}${footer ? '<w:footerReference w:type="default" r:id="rId11"/>' : ''}<w:pgSz w:w="11906" w:h="16838"/><w:pgMar w:top="1000" w:right="1000" w:bottom="1000" w:left="1000"/>${cols > 1 ? `<w:cols w:num="${cols}" w:space="708"/>` : ''}</w:sectPr></w:body></w:document>`);
  fs.writeFileSync(file, await z.generateAsync({ type: 'nodebuffer' }));
}

/* ---------- PDF helpers */
function pdf(file, draw) { return new Promise((res) => { const d = new PDFDocument({ size: 'A4', margin: 0 }); const s = fs.createWriteStream(file); d.pipe(s); draw(d); d.end(); s.on('finish', res); }); }
function pdfLines(d, x, y, w, lines, size = 10, gap = 14, dw = 120) { d.fontSize(size); for (const l of lines) { if (l.h) { d.font('Helvetica-Bold').text(l.h, x, y, { width: w }); y += gap + 2; } else if (l.r) { d.font('Helvetica').text(l.l, x, y, { width: w - dw }); d.text(l.r, x + w - dw, y, { width: dw, align: 'right' }); y += gap; } else { d.font(l.b ? 'Helvetica-Bold' : 'Helvetica').text(l.t, x, y, { width: w }); y += gap * Math.max(1, Math.ceil(d.widthOfString(l.t) / w)); } } return y; }
const flat = () => {
  const L = [{ h: 'SUMMARY' }, { t: C.summary }, { h: 'SKILLS' }, ...C.skills.map(([a, b]) => ({ t: `${a}: ${b}` })), { h: 'EXPERIENCE' }];
  for (const j of C.jobs) { L.push({ l: `${j.title} | ${j.company}, ${j.loc}`, r: j.dates }); j.bullets.forEach((b) => L.push({ t: '- ' + b })); }
  L.push({ h: 'PROJECTS' }); for (const p of C.projects) { L.push({ l: p.name, r: p.dates }); p.bullets.forEach((b) => L.push({ t: '- ' + b })); }
  L.push({ h: 'EDUCATION' }); C.edu.forEach((e) => L.push({ l: `${e.line} | ${e.school}`, r: e.dates }));
  L.push({ h: 'CERTIFICATIONS' }); C.certs.forEach((c) => L.push({ t: '- ' + c }));
  return L;
};

async function makeAll(dir) {
  fs.mkdirSync(dir, { recursive: true }); const m = main(); const J = (n) => path.join(dir, n); const out = {};
  const std = [...m.head, ...m.summary, ...m.skills, ...m.exp, ...m.proj, ...m.edu, ...m.certs].join('');
  await writeDocx(J('clean.docx'), { body: std });
  // two-column layout table: sidebar (contact+skills+edu) | main
  await writeDocx(J('table-layout.docx'), { body: [...m.head.slice(0, 2), tbl([[[m.head[2], ...m.skills, ...m.edu, ...m.certs].join(''), [...m.summary, ...m.exp, ...m.proj].join('')]], [3200, 6700])].join('') });
  // experience as ONE big table: header|dates rows interleaved with bullet rows -> column-major readers detach dates from roles
  const rows = []; for (const j of C.jobs) { rows.push([para(`${j.title} | ${j.company}, ${j.loc}`, { bold: true }), para(j.dates)]); rows.push([j.bullets.map((b) => para(b, { list: true })).join(''), '']); }
  await writeDocx(J('table-rows.docx'), { body: [...m.head, ...m.summary, ...m.skills, para('EXPERIENCE', { bold: true }), tbl(rows, [7400, 2500]), ...m.edu, ...m.certs].join('') });
  await writeDocx(J('textbox-sidebar.docx'), { body: [...m.head, textbox([...m.skills, ...m.certs].join('')), ...m.summary, ...m.exp, ...m.proj, ...m.edu].join('') });
  await writeDocx(J('header-contact.docx'), { header: [para(C.name, { bold: true, size: 36 }), para(`${C.phone} | ${C.email} | ${C.linkedin}`)].join(''), footer: para('Page 1 of 2'), body: [para(C.headline), ...m.summary, ...m.skills, ...m.exp, ...m.proj, ...m.edu, ...m.certs].join('') });
  await writeDocx(J('hidden-text.docx'), { body: [std, para('kubernetes terraform spark airflow snowflake kafka docker aws gcp azure machine learning', { color: 'FFFFFF' }), para('python sql react', { size: 2 }), para('leadership', { vanish: true })].join('') });
  const icons = [para(C.name, { bold: true, size: 36 }), para(` ${C.phone}    ${C.email}    ${C.linkedin}`), ...m.summary, ...m.skills, ...m.exp, ...m.proj, ...m.edu, ...m.certs].join('');
  await writeDocx(J('icons.docx'), { body: icons });
  const cre = std.replace('>EXPERIENCE<', '>MY JOURNEY<').replace('>SKILLS<', '>TOOLBOX<').replace('>PROJECTS<', '>THINGS I BUILT<');
  await writeDocx(J('creative-headings.docx'), { body: cre });
  await writeDocx(J('native-columns.docx'), { body: std, cols: 2 });
  await writeDocx(J('bad-dates.docx'), { body: std.replace(/Mar 2021 – Present/, "'21 to now").replace(/Jul 2018 – Feb 2021/, 'Summer 2018 - early 2021') });
  /* PDFs */
  await pdf(J('clean.pdf'), (d) => { d.font('Helvetica-Bold').fontSize(20).text(C.name, 50, 50); d.font('Helvetica').fontSize(10).text(C.headline, 50, 76); d.text(`${C.city} | ${C.phone} | ${C.email} | ${C.linkedin}`, 50, 90); pdfLines(d, 50, 116, 495, flat()); });
  await pdf(J('two-column.pdf'), (d) => { d.font('Helvetica-Bold').fontSize(20).text(C.name, 50, 40); d.font('Helvetica').fontSize(10).text(C.headline, 50, 66);
    let y = pdfLines(d, 50, 100, 140, [{ h: 'CONTACT' }, { t: C.email }, { t: C.phone }, { t: C.linkedin }, { h: 'SKILLS' }, ...C.skills.map(([a, b]) => ({ t: `${a}: ${b}` })), { h: 'EDUCATION' }, ...C.edu.map((e) => ({ t: `${e.line}, ${e.school}, ${e.dates}` })), { h: 'CERTIFICATIONS' }, ...C.certs.map((c) => ({ t: c }))], 9);
    pdfLines(d, 205, 100, 345, flat().filter((x) => !['SKILLS', 'EDUCATION', 'CERTIFICATIONS'].includes(x.h)).slice(0, 2).concat(flat().slice(flat().findIndex((x) => x.h === 'EXPERIENCE'), flat().findIndex((x) => x.h === 'EDUCATION'))), 10, 14, 120); });
  await pdf(J('header-contact.pdf'), (d) => { d.font('Helvetica-Bold').fontSize(20).text(C.name, 50, 12); d.font('Helvetica').fontSize(9).text(`${C.phone} | ${C.email} | ${C.linkedin}`, 50, 34); pdfLines(d, 50, 110, 495, flat()); });
  await pdf(J('image-only.pdf'), (d) => { d.rect(50, 50, 495, 700).fill('#dddddd'); d.rect(60, 60, 200, 20).fill('#333'); });
  await pdf(J('tiny-text.pdf'), (d) => { d.font('Helvetica-Bold').fontSize(20).text(C.name, 50, 50); d.font('Helvetica').fontSize(10).text(`${C.city} | ${C.phone} | ${C.email}`, 50, 76); pdfLines(d, 50, 100, 495, flat()); d.fontSize(1.5).fillColor('#ffffff').text('kubernetes terraform spark airflow snowflake kafka docker aws gcp azure rag langchain', 50, 780); });
  await pdf(J('three-pages.pdf'), (d) => { d.font('Helvetica-Bold').fontSize(20).text(C.name, 50, 50); d.font('Helvetica').fontSize(10).text(`${C.city} | ${C.phone} | ${C.email}`, 50, 76); let y = 100; for (let p = 0; p < 3; p++) { y = pdfLines(d, 50, y, 495, flat().slice(0, 14)); if (p < 2) { d.addPage(); y = 50; } } });
  return fs.readdirSync(dir);
}
module.exports = { makeAll, C };
if (require.main === module) makeAll(process.argv[2] || path.join(__dirname, 'generated')).then((f) => console.log(f.join('\n')));
