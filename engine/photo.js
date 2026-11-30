'use strict';
/** Validates and sanitises a profile photo: JPEG or PNG only, size/dimension limits, metadata (EXIF/GPS, text chunks) stripped. */
const MAX_BYTES = 700 * 1024, MIN_PX = 100, MAX_PX = 3000;

function jpegInfo(b) {
  if (b[0] !== 0xff || b[1] !== 0xd8) return null;
  const keep = [b.subarray(0, 2)]; let i = 2, w = 0, h = 0, sawSOF = false;
  while (i + 4 <= b.length) {
    if (b[i] !== 0xff) return null;
    while (b[i] === 0xff && i < b.length) i++;
    const m = b[i++]; if (m === 0xd9) { keep.push(Buffer.from([0xff, 0xd9])); break; }
    if (m === 0x01 || (m >= 0xd0 && m <= 0xd7)) { keep.push(Buffer.from([0xff, m])); continue; }
    const len = b.readUInt16BE(i); if (len < 2 || i + len > b.length) return null;
    const seg = b.subarray(i - 2, i + len);
    if (m >= 0xc0 && m <= 0xcf && m !== 0xc4 && m !== 0xc8 && m !== 0xcc) { h = b.readUInt16BE(i + 3); w = b.readUInt16BE(i + 5); sawSOF = true; }
    // drop metadata segments: APP1 (EXIF/XMP), APP2..APP15, COM; keep APP0 (JFIF) and APP14 (Adobe colour transform)
    const drop = (m >= 0xe1 && m <= 0xed) || m === 0xef || m === 0xfe;
    if (!drop) keep.push(seg);
    i += len;
    if (m === 0xda) { keep.push(b.subarray(i)); break; } // entropy-coded data to the end
  }
  return sawSOF ? { type: 'jpg', w, h, data: Buffer.concat(keep) } : null;
}
function pngInfo(b) {
  const sig = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]); if (!b.subarray(0, 8).equals(sig)) return null;
  const KEEP = new Set(['IHDR', 'PLTE', 'IDAT', 'IEND', 'tRNS']); const out = [sig]; let i = 8, w = 0, h = 0, sawEnd = false;
  while (i + 12 <= b.length) {
    const len = b.readUInt32BE(i), type = b.toString('latin1', i + 4, i + 8); if (i + 12 + len > b.length) return null;
    if (type === 'IHDR') { w = b.readUInt32BE(i + 8); h = b.readUInt32BE(i + 12); }
    if (KEEP.has(type)) out.push(b.subarray(i, i + 12 + len));
    i += 12 + len; if (type === 'IEND') { sawEnd = true; break; }
  }
  return w && h && sawEnd ? { type: 'png', w, h, data: Buffer.concat(out) } : null;
}
/** @param {string|Buffer} input base64 string (optionally a data: URL) or Buffer. Returns {ok, photo|error}. */
function parsePhoto(input) {
  try {
    if (input == null || input === '') return { ok: false, error: 'No photo.' };
    let buf = input;
    if (typeof input === 'string') { const s = input.replace(/^data:image\/[a-z+]+;base64,/i, ''); if (s.length > MAX_BYTES * 1.4) return { ok: false, error: 'The photo is too large. Use one under 700 KB.' }; if (!/^[A-Za-z0-9+/=\s]+$/.test(s)) return { ok: false, error: 'That photo could not be read.' }; buf = Buffer.from(s, 'base64'); }
    if (!buf.length || buf.length > MAX_BYTES) return { ok: false, error: 'The photo is too large. Use one under 700 KB.' };
    const info = jpegInfo(buf) || pngInfo(buf); if (!info) return { ok: false, error: 'The photo must be a JPG or PNG image.' };
    if (info.w < MIN_PX || info.h < MIN_PX) return { ok: false, error: 'The photo is too small. Use at least 100 x 100 pixels.' };
    if (info.w > MAX_PX || info.h > MAX_PX) return { ok: false, error: 'The photo is too large in pixels. Use at most 3000 x 3000.' };
    return { ok: true, photo: info };
  } catch { return { ok: false, error: 'That photo could not be read.' }; }
}
/** Fit a photo into a (boxW x boxH) frame, preserving aspect ratio. */
function fit(photo, boxW, boxH) { const r = Math.min(boxW / photo.w, boxH / photo.h); return { w: photo.w * r, h: photo.h * r }; }
module.exports = { parsePhoto, fit, MAX_BYTES };
