'use strict';
/**
 * Document extraction. Produces, for any PDF / DOCX / TXT:
 *   blocks   : structural pieces (body, tables, textboxes, header, footer) so the ATS simulator can
 *              re-read the document the way each ATS would
 *   ideal    : the human-correct reading (ground truth)
 *   signals  : layout hazards found (columns, tables, text boxes, header contact, image-only, icons, hidden text)
 */
const fs = require('fs');
const path = require('path');
const JSZip = require('jszip');
const LIMITS = { zipEntry: 20 * 1024 * 1024, zipTotal: 60 * 1024 * 1024 };

const EMAIL = /[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/;
const PHONE = /(\+?\d[\d\s().-]{8,}\d)/;
const PUA = /[-�]/g;
const decode = (s) => s.replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&amp;/g, '&');
const hasContact = (t) => EMAIL.test(t) || (PHONE.test(t) && (t.match(/\d/g) || []).length >= 10);

/* ----------------------------------------------------------------- DOCX */
function runsOf(xml) {
  // returns [{text, hidden:{white,tiny,vanish}}]
  const out = [];
  const re = /<w:r[ >][\s\S]*?<\/w:r>/g; let m;
  while ((m = re.exec(xml))) {
    const r = m[0];
    let text = '';
    r.replace(/<w:t[^>]*>([\s\S]*?)<\/w:t>|<w:tab\/>|<w:br\/>|<w:sym [^>]*w:char="([0-9A-Fa-f]+)"[^>]*\/>/g, (_, t, sym) => {
      if (t !== undefined) text += decode(t);
      else if (sym) text += String.fromCharCode(parseInt(sym, 16));
      else if (/tab/.test(_)) text += '\t'; else text += '\n';
      return '';
    });
    const rpr = (r.match(/<w:rPr>[\s\S]*?<\/w:rPr>/) || [''])[0];
    const color = (rpr.match(/<w:color w:val="([0-9A-Fa-f]{6}|auto)"/) || [])[1];
    const sz = (rpr.match(/<w:sz w:val="(\d+)"/) || [])[1];
    out.push({ text, hidden: { white: /^f{6}$/i.test(color || ''), tiny: sz ? Number(sz) <= 6 : false, vanish: /<w:vanish\/?>/.test(rpr) } });
  }
  return out;
}
const paraText = (runs) => runs.map((r) => r.text).join('');

function paragraphsOf(xml) {
  const ps = []; const re = /<w:p[ >][\s\S]*?<\/w:p>/g; let m;
  while ((m = re.exec(xml))) {
    const runs = runsOf(m[0]);
    const isList = /<w:numPr>/.test(m[0]);
    const vis = runs.filter((r) => !(r.hidden.white || r.hidden.tiny || r.hidden.vanish));
    ps.push({ text: paraText(runs).replace(/\n/g, ' ').trimEnd(), visible: paraText(vis).replace(/\n/g, ' ').trimEnd(), runs, isList });
  }
  return ps;
}
async function extractDocx(buf) {
  const zip = await JSZip.loadAsync(buf);
  // Zip-bomb guards: entry count, declared sizes, and a hard cap while inflating (declared sizes can lie).
  const entries = Object.values(zip.files); if (entries.length > 3000) throw new Error('That file has too many parts to be a normal document.');
  const declared = entries.reduce((a, f) => a + ((f._data && f._data.uncompressedSize) || 0), 0); if (declared > LIMITS.zipTotal || entries.some((f) => ((f._data && f._data.uncompressedSize) || 0) > LIMITS.zipEntry)) throw new Error('That document unpacks to an unreasonable size.');
  let inflated = 0;
  const readCapped = (entry) => new Promise((resolve, reject) => { const chunks = []; let n = 0; const st = entry.nodeStream('nodebuffer'); st.on('data', (d) => { n += d.length; inflated += d.length; if (n > LIMITS.zipEntry || inflated > LIMITS.zipTotal) { st.pause(); st.removeAllListeners('data'); reject(new Error('That document unpacks to an unreasonable size.')); } else chunks.push(d); }); st.on('end', () => resolve(Buffer.concat(chunks).toString('utf8'))); st.on('error', reject); });
  const get = async (n) => (zip.file(n) ? readCapped(zip.file(n)) : '');
  let doc = await get('word/document.xml');
  doc = doc.replace(/<mc:Fallback>[\s\S]*?<\/mc:Fallback>/g, ''); // avoid double counting textboxes
  const headerFiles = Object.keys(zip.files).filter((n) => /^word\/header\d*\.xml$/.test(n));
  const footerFiles = Object.keys(zip.files).filter((n) => /^word\/footer\d*\.xml$/.test(n));
  let headerText = '', footerText = '';
  for (const f of headerFiles) headerText += paragraphsOf(await get(f)).map((p) => p.text).filter(Boolean).join('\n') + '\n';
  for (const f of footerFiles) footerText += paragraphsOf(await get(f)).map((p) => p.text).filter(Boolean).join('\n') + '\n';
  headerText = headerText.trim(); footerText = footerText.trim();

  // textboxes: pull out first, replace with marker
  const textboxes = [];
  doc = doc.replace(/<w:txbxContent>([\s\S]*?)<\/w:txbxContent>/g, (_, inner) => {
    const lines = paragraphsOf(inner).filter((p) => p.text.trim()).map((p) => (p.isList ? '• ' + p.text : p.text));
    textboxes.push(lines.join('\n'));
    return '';
  });
  // tables and body in document order
  const body = doc.match(/<w:body>([\s\S]*)<\/w:body>/)?.[1] || doc;
  const items = []; // {type:'p'|'tbl'|'tbx', ...}
  const tokenRe = /<w:tbl>[\s\S]*?<\/w:tbl>|<w:p[ >][\s\S]*?<\/w:p>/g; let m; let tbxIdx = 0;
  // Re-scan original (with textbox markers) to keep position: simple approach – paragraphs containing a drawing/pict that held a textbox get a marker
  while ((m = tokenRe.exec(body))) {
    const chunk = m[0];
    if (chunk.startsWith('<w:tbl>')) {
      const rows = []; const rr = /<w:tr[ >][\s\S]*?<\/w:tr>/g; let r;
      while ((r = rr.exec(chunk))) {
        const cells = []; const cc = /<w:tc>[\s\S]*?<\/w:tc>/g; let c;
        while ((c = cc.exec(r[0]))) cells.push(paragraphsOf(c[0]).filter((p) => p.text.trim()).map((p) => (p.isList ? '• ' + p.text : p.text)).join('\n'));
        rows.push(cells);
      }
      items.push({ type: 'tbl', rows });
    } else {
      const ps = paragraphsOf(chunk)[0];
      items.push({ type: 'p', text: ps.text, visible: ps.visible, runs: ps.runs, isList: ps.isList });
    }
  }
  // textbox position: we lost it by removal; mark as floating (position unknown) – that's exactly the parser's problem.
  const runsAll = items.filter((i) => i.type === 'p').flatMap((i) => i.runs);
  const tableCells = items.filter((i) => i.type === 'tbl').flatMap((t) => t.rows.flat());
  const hidden = {
    white: runsAll.filter((r) => r.hidden.white && r.text.trim()).map((r) => r.text.trim()),
    tiny: runsAll.filter((r) => r.hidden.tiny && r.text.trim()).map((r) => r.text.trim()),
    vanish: runsAll.filter((r) => r.hidden.vanish && r.text.trim()).map((r) => r.text.trim()),
  };
  const colsNum = Math.max(1, ...[...doc.matchAll(/<w:cols [^>]*w:num="(\d+)"/g)].map((x) => Number(x[1])));
  const images = (doc.match(/<w:drawing>|<w:pict>/g) || []).length - textboxes.length;
  const body_text_for_signals = items.filter((i) => i.type === 'p').map((p) => p.text).join('\n');
  return {
    fileType: 'docx',
    blocks: { items, textboxes, headerText, footerText, nativeColumns: colsNum },
    signals: {
      tables: items.filter((i) => i.type === 'tbl').length,
      tableCells: tableCells.length,
      textboxes: textboxes.length,
      nativeColumns: colsNum,
      images: Math.max(0, images),
      headerHasContact: hasContact(headerText), footerHasContact: hasContact(footerText),
      headerText, footerText,
      bodyHasContact: hasContact(body_text_for_signals + '\n' + tableCells.join('\n')),
      hidden,
      icons: ((body_text_for_signals + tableCells.join('')).match(PUA) || []).length + (doc.match(/<w:sym /g) || []).length,
      textLayer: true,
    },
  };
}

/* ------------------------------------------------------------------ PDF */
let pdfjs;
async function loadPdfjs() { if (!pdfjs) pdfjs = await import('pdfjs-dist/legacy/build/pdf.mjs'); return pdfjs; }
const DATEISH = /\b(?:(?:jan|feb|mar|apr|may|jun|jul|aug|sep|sept|oct|nov|dec)[a-z]*\.?\s+)?\d{4}\b|\bpresent\b|\bcurrent\b|\d{1,2}\/\d{4}|[–—-]/gi;


const ALLCAPS = /^[A-Z][A-Z0-9 &\/,'\-]{2,45}$/;
/** Join wrapped lines using geometry: previous line reaches the column's right edge, same indent, no terminal punctuation. */
function mergeWrapped(items) {
  const edge = new Map(); for (const it of items) if (it.ok) { const k = Math.round(it.x0 / 4); edge.set(k, Math.max(edge.get(k) || 0, it.x1)); }
  const out = [];
  for (const it of items) {
    const prev = out[out.length - 1];
    const full = prev && prev.ok && (() => { const e = edge.get(Math.round(prev.x0 / 4)) || 0; return prev.x1 >= e - 0.18 * (e - prev.x0); })() && prev.x1 - prev.x0 > 150;
    if (prev && full && it.ok && Math.abs(it.x0 - prev.x0) <= 14 && (prev.h === undefined || it.h === undefined || Math.abs(prev.h - it.h) < 1.2) && !/[.:;!?]\s*$/.test(prev.t) && !ALLCAPS.test(it.t.trim()) && !/^\s*[-•▪●*–·]\s/.test(it.t)) { prev.t += ' ' + it.t.trim(); prev.x1 = it.x1; }
    else out.push({ ...it });
  }
  return out.map((x) => x.t);
}

async function extractPdf(buf) {
  const lib = await loadPdfjs();
  const doc = await lib.getDocument({ data: new Uint8Array(buf), useSystemFonts: true, disableFontFace: true, verbosity: 0 }).promise;
  const pages = [];
  let imageOps = 0, tiny = 0, icons = 0, chars = 0, tinyCount = 0;
  for (let p = 1; p <= doc.numPages; p++) {
    const page = await doc.getPage(p);
    const vp = page.getViewport({ scale: 1 });
    const tc = await page.getTextContent();
    const items = tc.items.filter((i) => i.str !== undefined && i.str.trim() !== '' && (Math.abs(i.height) || Math.abs(i.transform[3]) || 10) >= 3 || (i.str && i.str.trim() && (Math.abs(i.height) || 10) < 3 && (tinyCount++, false))).map((i) => ({
      s: i.str, x: i.transform[4], y: i.transform[5], w: i.width, h: Math.abs(i.height) || Math.abs(i.transform[3]) || 10,
    }));
    const ops = await page.getOperatorList();
    const OPS = lib.OPS;
    imageOps += ops.fnArray.filter((f) => f === OPS.paintImageXObject || f === OPS.paintInlineImageXObject || f === OPS.paintJpegXObject).length;
    for (const it of items) { chars += it.s.length; if (it.h < 3) tiny++; icons += (it.s.match(PUA) || []).length; }
    // group into lines
    items.sort((a, b) => b.y - a.y || a.x - b.x);
    const lines = [];
    for (const it of items) {
      const L = lines.find((l) => Math.abs(l.y - it.y) <= Math.max(2, it.h * 0.45));
      if (L) L.items.push(it); else lines.push({ y: it.y, h: it.h, items: [it] });
    }
    lines.sort((a, b) => b.y - a.y);
    for (const L of lines) {
      L.items.sort((a, b) => a.x - b.x);
      const segs = [];
      for (const it of L.items) {
        const last = segs[segs.length - 1];
        const gap = last ? it.x - (last.x1) : 0;
        if (last && gap < Math.max(8, L.h * 0.9)) { last.text += (gap > L.h * 0.18 ? ' ' : '') + it.s; last.x1 = it.x + it.w; }
        else segs.push({ x0: it.x, x1: it.x + it.w, text: it.s });
      }
      L.segs = segs; L.x0 = segs[0].x0; L.x1 = segs[segs.length - 1].x1;
    }
    pages.push({ width: vp.width, height: vp.height, lines });
  }
  // ---- column / table-layout detection (page-normalised)
  const buckets = new Map(); let bodyLines = 0, crossing = 0;
  for (const pg of pages) for (const L of pg.lines) {
    bodyLines++;
    for (let i = 1; i < L.segs.length; i++) {
      const left = L.segs[i - 1], right = L.segs[i];
      if (right.x0 - left.x1 < 18) continue;
      const rest = right.text.replace(DATEISH, '').trim();
      const textual = rest.split(/\s+/).filter(Boolean).length >= 2 || rest.length >= 12;
      if (!textual) continue;
      const key = Math.round(right.x0 / pg.width * 50); // 2% buckets
      buckets.set(key, (buckets.get(key) || 0) + 1); crossing++;
    }
  }
  let best = null; for (const [k, v] of buckets) { const n = v + (buckets.get(k - 1) || 0) + (buckets.get(k + 1) || 0); if (!best || n > best.n) best = { k, n }; }
  const colsDetected = !!best && best.n >= 4 && best.n / Math.max(1, bodyLines) >= 0.18;
  const splitFrac = colsDetected ? (best.k * 2 - 1.5) / 100 : null;
  // sidebar-style two-column: lines that START in the right zone (no left segment) also count
  let rightStarters = 0;
  if (colsDetected) for (const pg of pages) for (const L of pg.lines) if (L.x0 / pg.width >= splitFrac - 0.005) rightStarters++;

  // ---- header / footer bands (position heuristic)
  const headerLines = [], footerLines = [];
  for (const pg of pages) {
    const gaps = []; for (let i = 1; i < pg.lines.length; i++) gaps.push(pg.lines[i - 1].y - pg.lines[i].y);
    const med = [...gaps].sort((a, b) => a - b)[Math.floor(gaps.length / 2)] || 14;
    const bandTop = pg.height * 0.92, bandBot = pg.height * 0.08;
    const topBand = pg.lines.filter((l) => l.y > bandTop); const nextTop = pg.lines.find((l) => l.y <= bandTop);
    if (topBand.length && topBand.length <= 4 && nextTop && topBand[topBand.length - 1].y - nextTop.y > Math.max(med * 2.2, 30)) headerLines.push(...topBand);
    const botBand = pg.lines.filter((l) => l.y < bandBot); const prevBot = [...pg.lines].reverse().find((l) => l.y >= bandBot);
    if (botBand.length && botBand.length <= 3 && prevBot && prevBot.y - botBand[0].y > Math.max(med * 2.2, 30)) footerLines.push(...botBand);
  }
  const lineText = (L) => L.segs.map((s) => s.text).join('  ');
  let headerText = '', footerText = '';
  
  // repeated "Page x of y" style lines are footers/headers regardless of position
  for (const pg of pages) for (const L of pg.lines) { const t = lineText(L); if (/\bpage\s+\d+\s+of\s+\d+\b/i.test(t) && !footerLines.includes(L) && !headerLines.includes(L)) footerLines.push(L); }
  const headerText2 = headerLines.map(lineText).join('\n'), footerText2 = footerLines.map(lineText).join('\n');
  headerText = headerText2; footerText = footerText2;
  const headerSet = new Set(headerLines), footerSet = new Set(footerLines);
  const mk = (mode) => {
    const out = [];
    for (const pg of pages) {
      const split = splitFrac ? splitFrac * pg.width : null;
      const L2 = pg.lines.filter((L) => !headerSet.has(L) && !footerSet.has(L));
      if (mode === 'rowmajor' || !split) { out.push(...mergeWrapped(L2.map((L) => ({ t: lineText(L).replace(/  +/g, '  '), x0: L.x0, x1: L.x1, ok: L.segs.length === 1, h: L.h })))); continue; }
      let left = [], right = [];
      const flush = () => { out.push(...mergeWrapped(left), ...mergeWrapped(right)); left = []; right = []; };
      for (const L of L2) {
        const fullWidth = L.segs.length === 1 && L.x0 < split - 6 && L.x1 > split + 24;
        if (fullWidth) { flush(); out.push(lineText(L)); continue; }
        const lSegs = L.segs.filter((s) => s.x0 < split - 6), rSegs = L.segs.filter((s) => s.x0 >= split - 6);
        if (lSegs.length) left.push({ t: lSegs.map((s) => s.text).join('  '), x0: lSegs[0].x0, x1: lSegs[lSegs.length - 1].x1, ok: lSegs.length === 1, h: L.h });
        if (rSegs.length) right.push({ t: rSegs.map((s) => s.text).join('  '), x0: rSegs[0].x0, x1: rSegs[rSegs.length - 1].x1, ok: rSegs.length === 1, h: L.h });
      }
      flush();
    }
    return out;
  };
  const rowmajor = mk('rowmajor'), aware = mk('aware');
  const totalText = pages.flatMap((p) => p.lines.map(lineText)).join('\n');
  return {
    fileType: 'pdf',
    blocks: { rowmajor, aware, headerText, footerText, pages: pages.length },
    signals: {
      pages: pages.length,
      columns: colsDetected, columnSplit: splitFrac, columnLines: best ? best.n : 0,
      images: imageOps, textboxes: 0, tables: 0, nativeColumns: 1,
      headerText, footerText, headerHasContact: hasContact(headerText), footerHasContact: hasContact(footerText),
      bodyHasContact: hasContact([...rowmajor].join('\n')),
      hidden: { white: [], tiny: tinyCount ? ['(tiny/invisible text x' + tinyCount + ')'] : [], vanish: [] },
      icons, textLayer: chars >= 40 * pages.length,
      imageOnly: chars < 40 * pages.length,
      chars,
    },
    _totalText: totalText,
  };
}

/* ------------------------------------------------------------------ TXT */
function extractTxt(buf) {
  const t = buf.toString('utf8');
  return { fileType: 'txt', blocks: { items: t.split(/\r?\n/).map((x) => ({ type: 'p', text: x, visible: x })), textboxes: [], headerText: '', footerText: '', nativeColumns: 1 },
    signals: { tables: 0, textboxes: 0, nativeColumns: 1, images: 0, headerText: '', footerText: '', headerHasContact: false, footerHasContact: false, bodyHasContact: hasContact(t), hidden: { white: [], tiny: [], vanish: [] }, icons: (t.match(PUA) || []).length, textLayer: true } };
}

async function extractFile(file) {
  const buf = Buffer.isBuffer(file) ? file : fs.readFileSync(file);
  const ext = Buffer.isBuffer(file) ? sniff(buf) : path.extname(file).toLowerCase().slice(1);
  if (ext === 'pdf') return extractPdf(buf);
  if (ext === 'docx') return extractDocx(buf);
  if (ext === 'txt' || ext === 'md') return extractTxt(buf);
  throw new Error('Unsupported file type: .' + ext + ' (use PDF, DOCX or TXT)');
}
function sniff(b) { if (b.slice(0, 4).toString() === '%PDF') return 'pdf'; if (b[0] === 0x50 && b[1] === 0x4b) return 'docx'; return 'txt'; }

module.exports = { extractFile, extractDocx, extractPdf, hasContact, PUA, EMAIL, PHONE };
