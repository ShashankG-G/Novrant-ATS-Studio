'use strict';
/**
 * Resume templates = 10 LAYOUTS x 5 PALETTES = 50 templates.
 * Every layout is a single-column, text-only design (no tables, no text boxes, no header/footer content,
 * no icon fonts, no white or tiny text) so the ATS read-quality does not depend on which one you pick.
 * Colour is used only on non-body elements (name, headings, rules, tinted bands) and always passes WCAG AA on white.
 * The first FREE_IDS.length templates are free; the other 45 need full access.
 */
const PALETTES = {
  slate:   { name: 'Slate',   ink: '1A1A1A', accent: '2F4A6D', mid: '3B6EA8', tint: 'EAF0F7', rule: 'B8C4D4' },
  indigo:  { name: 'Indigo',  ink: '1A1A1A', accent: '4338CA', mid: '6A5FF0', tint: 'EEEDFB', rule: 'BDB8F0' },
  teal:    { name: 'Teal',    ink: '1A1A1A', accent: '0F766E', mid: '14B8A6', tint: 'E6F5F3', rule: 'A9D8D2' },
  crimson: { name: 'Crimson', ink: '1A1A1A', accent: '9B1C31', mid: 'D6455D', tint: 'FBECEF', rule: 'E3B3BC' },
  amber:   { name: 'Amber',   ink: '1A1A1A', accent: 'A8460A', mid: 'E08A1E', tint: 'FCF1E2', rule: 'E8C9A0' },
};

/**
 * Layout knobs (all sizes in points).
 *  font: 'sans' | 'serif'            -> Calibri/Helvetica or Cambria/Times
 *  name: {size, align, color: 'ink'|'accent', caps, spacing, band}   band = tinted block behind the header
 *  head: {size, color, caps, spacing, rule: 'none'|'thin'|'thick'|'double'|'dotted', bar, band, align, before, after}
 *  body: base size; gap: spacing multiplier for entries; margin: page margin in pt
 */
const LAYOUTS = {
  classic:  { label: 'Classic',  font: 'sans',  body: 10,  gap: 1,    margin: 46, name: { size: 19, align: 'left',   color: 'ink',    caps: false, spacing: 0, band: false }, head: { size: 10.5, color: 'ink',    caps: true,  spacing: 0,   rule: 'thin',   bar: false, band: false, align: 'left',   before: 9, after: 3 } },
  modern:   { label: 'Modern',   font: 'sans',  body: 10,  gap: 1,    margin: 46, name: { size: 22, align: 'left',   color: 'accent', caps: false, spacing: 0, band: false }, head: { size: 11,   color: 'accent', caps: true,  spacing: 0.5, rule: 'thick',  bar: false, band: false, align: 'left',   before: 10, after: 3 } },
  banner:   { label: 'Banner',   font: 'sans',  body: 10,  gap: 1,    margin: 46, name: { size: 22, align: 'left',   color: 'accent', caps: false, spacing: 0, band: true },  head: { size: 10.5, color: 'accent', caps: true,  spacing: 0.5, rule: 'thin',   bar: false, band: false, align: 'left',   before: 9, after: 3 } },
  centered: { label: 'Centered', font: 'sans',  body: 10,  gap: 1,    margin: 50, name: { size: 21, align: 'center', color: 'accent', caps: false, spacing: 0, band: false }, head: { size: 10.5, color: 'accent', caps: true,  spacing: 0.6, rule: 'thin',   bar: false, band: false, align: 'center', before: 9, after: 3 } },
  sidebar:  { label: 'Side bar', font: 'sans',  body: 10,  gap: 1,    margin: 46, name: { size: 21, align: 'left',   color: 'ink',    caps: false, spacing: 0, band: false }, head: { size: 11,   color: 'accent', caps: true,  spacing: 0.5, rule: 'none',   bar: true,  band: false, align: 'left',   before: 10, after: 3 } },
  executive:{ label: 'Executive',font: 'serif', body: 10.5,gap: 1.05, margin: 50, name: { size: 21, align: 'center', color: 'ink',    caps: false, spacing: 0, band: false }, head: { size: 10.5, color: 'accent', caps: true,  spacing: 0.6, rule: 'double', bar: false, band: false, align: 'left',   before: 10, after: 3 } },
  compact:  { label: 'Compact',  font: 'sans',  body: 9.4, gap: 0.8,  margin: 38, name: { size: 18, align: 'left',   color: 'accent', caps: false, spacing: 0, band: false }, head: { size: 9.8,  color: 'accent', caps: true,  spacing: 0.3, rule: 'thin',   bar: false, band: false, align: 'left',   before: 6, after: 2 } },
  minimal:  { label: 'Minimal',  font: 'sans',  body: 10,  gap: 1.05, margin: 54, name: { size: 20, align: 'left',   color: 'ink',    caps: false, spacing: 0, band: false }, head: { size: 10,   color: 'accent', caps: true,  spacing: 0.6, rule: 'none',   bar: false, band: false, align: 'left',   before: 12, after: 3 } },
  tinted:   { label: 'Tinted',   font: 'sans',  body: 10,  gap: 1,    margin: 46, name: { size: 21, align: 'left',   color: 'accent', caps: false, spacing: 0, band: false }, head: { size: 10.5, color: 'ink',    caps: true,  spacing: 0.5, rule: 'none',   bar: false, band: true,  align: 'left',   before: 9, after: 4 } },
  elegant:  { label: 'Elegant',  font: 'serif', body: 10.5,gap: 1.05, margin: 52, name: { size: 22, align: 'left',   color: 'accent', caps: false, spacing: 0, band: false }, head: { size: 10.5, color: 'accent', caps: true,  spacing: 0.6, rule: 'dotted', bar: false, band: false, align: 'left',   before: 10, after: 3 } },
};

// the five FREE templates: five different layouts in five different colours
const FREE_IDS = ['classic-slate', 'modern-indigo', 'banner-teal', 'centered-crimson', 'minimal-amber'];
const DEFAULT_ID = 'classic-slate';

const TEMPLATES = [];
for (const [lid, L] of Object.entries(LAYOUTS)) for (const [pid, P] of Object.entries(PALETTES)) {
  const id = `${lid}-${pid}`;
  TEMPLATES.push({ id, layout: lid, palette: pid, name: `${L.label} ${P.name}`, free: FREE_IDS.includes(id), colors: { accent: '#' + P.accent, tint: '#' + P.tint } });
}
// free templates first, then the rest in layout order
TEMPLATES.sort((a, b) => (b.free - a.free) || 0);
const BY_ID = new Map(TEMPLATES.map((t) => [t.id, t]));

const getTemplate = (id) => BY_ID.get(String(id || DEFAULT_ID));
const resolve = (id) => { const t = getTemplate(id); if (!t) return null; return { ...t, layoutSpec: LAYOUTS[t.layout], palSpec: PALETTES[t.palette] }; };
const isFree = (id) => FREE_IDS.includes(String(id || DEFAULT_ID));
const catalog = () => TEMPLATES.map((t) => ({ id: t.id, name: t.name, layout: t.layout, palette: t.palette, free: t.free, accent: t.colors.accent, tint: t.colors.tint }));

module.exports = { PALETTES, LAYOUTS, TEMPLATES, FREE_IDS, DEFAULT_ID, getTemplate, resolve, isFree, catalog };
