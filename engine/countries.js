'use strict';
/**
 * Country conventions for resumes/CVs. A profile only changes FORM, never content:
 *  - paper size, document label (Resume/CV), date style, section order, summary heading,
 *  - whether a photo is allowed, and which personal-detail lines may appear.
 * Personal details (date of birth, nationality, marital status, address, visa) are printed ONLY if the user typed them
 * in AND the country's convention includes them. They are never guessed, never sent to the AI, and are dropped (with a note)
 * for countries where employers do not expect them or where including them can create bias risk.
 * 'standard' is the free format: international, no country conventions.
 */
const ALL_SECTIONS = ['summary', 'skills', 'experience', 'projects', 'education', 'certifications', 'languages'];

const COUNTRIES = {
  standard: { name: 'Standard (international)', paper: 'A4', doc: 'Resume', dates: 'mon', photo: 'optional', personal: [], summary: 'Summary', order: ['summary', 'skills', 'experience', 'projects', 'education', 'certifications', 'languages'],
    note: 'A neutral format that works anywhere. Photo is optional; many employers prefer none.' },
  us: { name: 'United States', paper: 'LETTER', doc: 'Resume', dates: 'mon', photo: 'never', personal: [], summary: 'Professional Summary', order: ['summary', 'skills', 'experience', 'projects', 'education', 'certifications', 'languages'],
    note: 'US Letter paper. No photo, date of birth, marital status or nationality: US employers avoid them to prevent bias claims.' },
  ca: { name: 'Canada', paper: 'LETTER', doc: 'Resume', dates: 'mon', photo: 'never', personal: [], summary: 'Professional Summary', order: ['summary', 'skills', 'experience', 'projects', 'education', 'certifications', 'languages'],
    note: 'US Letter paper. No photo or personal details. Keep to 1-2 pages.' },
  uk: { name: 'United Kingdom', paper: 'A4', doc: 'CV', dates: 'mon', photo: 'never', personal: [], summary: 'Profile', order: ['summary', 'experience', 'education', 'skills', 'projects', 'certifications', 'languages'],
    note: 'A4 CV. No photo or personal details. Profile first, then experience, then education.' },
  ie: { name: 'Ireland', paper: 'A4', doc: 'CV', dates: 'mon', photo: 'never', personal: [], summary: 'Profile', order: ['summary', 'experience', 'education', 'skills', 'projects', 'certifications', 'languages'],
    note: 'A4 CV. No photo or personal details.' },
  au: { name: 'Australia', paper: 'A4', doc: 'Resume', dates: 'mon', photo: 'never', personal: [], summary: 'Professional Summary', order: ['summary', 'skills', 'experience', 'projects', 'education', 'certifications', 'languages'],
    note: 'A4. No photo, date of birth or marital status.' },
  nz: { name: 'New Zealand', paper: 'A4', doc: 'CV', dates: 'mon', photo: 'never', personal: [], summary: 'Profile', order: ['summary', 'skills', 'experience', 'education', 'projects', 'certifications', 'languages'],
    note: 'A4 CV. No photo or personal details.' },
  in: { name: 'India', paper: 'A4', doc: 'Resume', dates: 'mon', photo: 'optional', personal: ['dob', 'nationality', 'maritalStatus', 'address'], summary: 'Professional Summary', order: ['summary', 'skills', 'experience', 'projects', 'education', 'certifications', 'languages'], eduFirstIfNoExperience: true,
    note: 'A4. Photo and personal details are optional and only used if you provide them. Freshers get Education first.' },
  de: { name: 'Germany', paper: 'A4', doc: 'CV', dates: 'num', photo: 'optional', personal: ['dob', 'nationality', 'maritalStatus', 'address'], summary: 'Profile', order: ['summary', 'experience', 'education', 'skills', 'projects', 'certifications', 'languages'],
    note: 'A4, numeric dates (MM/YYYY), reverse-chronological. A photo and personal details are customary but optional, and used only if you provide them.' },
  fr: { name: 'France', paper: 'A4', doc: 'CV', dates: 'num', photo: 'optional', personal: ['dob', 'nationality', 'address'], summary: 'Profile', order: ['summary', 'experience', 'education', 'skills', 'languages', 'projects', 'certifications'],
    note: 'A4, numeric dates (MM/YYYY). Photo and a few personal details are common but optional. Aim for one page where you can.' },
  nl: { name: 'Netherlands', paper: 'A4', doc: 'CV', dates: 'mon', photo: 'optional', personal: ['dob', 'nationality', 'address'], summary: 'Profile', order: ['summary', 'experience', 'education', 'skills', 'projects', 'certifications', 'languages'],
    note: 'A4 CV. A photo is optional. Personal details are optional and used only if you provide them.' },
  es: { name: 'Spain', paper: 'A4', doc: 'CV', dates: 'num', photo: 'optional', personal: ['dob', 'nationality', 'address'], summary: 'Profile', order: ['summary', 'experience', 'education', 'skills', 'languages', 'projects', 'certifications'],
    note: 'A4, numeric dates (MM/YYYY). Photo and a few personal details are common but optional.' },
  it: { name: 'Italy', paper: 'A4', doc: 'CV', dates: 'num', photo: 'optional', personal: ['dob', 'nationality', 'address'], summary: 'Profile', order: ['summary', 'experience', 'education', 'skills', 'languages', 'projects', 'certifications'],
    note: 'A4, numeric dates (MM/YYYY). Italian employers often expect a data-processing consent line: add it yourself if you need it; we never add statements on your behalf.' },
  ae: { name: 'UAE / Gulf', paper: 'A4', doc: 'CV', dates: 'mon', photo: 'optional', personal: ['dob', 'nationality', 'maritalStatus', 'address', 'visa'], summary: 'Professional Summary', order: ['summary', 'skills', 'experience', 'projects', 'education', 'certifications', 'languages'],
    note: 'A4 CV. A photo and details such as nationality or visa status are common and optional; used only if you provide them.' },
  sg: { name: 'Singapore', paper: 'A4', doc: 'Resume', dates: 'mon', photo: 'optional', personal: ['nationality', 'visa'], summary: 'Professional Summary', order: ['summary', 'skills', 'experience', 'projects', 'education', 'certifications', 'languages'],
    note: 'A4. Nationality or work-pass status may be added if you provide it. A photo is optional.' },
};

const PERSONAL_LABELS = { dob: 'Date of birth', nationality: 'Nationality', maritalStatus: 'Marital status', address: 'Address', visa: 'Work authorisation' };
const PERSONAL_KEYS = Object.keys(PERSONAL_LABELS);
const get = (id) => { const k = String(id || 'standard'); return Object.prototype.hasOwnProperty.call(COUNTRIES, k) ? COUNTRIES[k] : null; };
const catalog = () => Object.entries(COUNTRIES).map(([id, c]) => ({ id, name: c.name, free: id === 'standard', paper: c.paper, doc: c.doc, photo: c.photo, personal: c.personal, dates: c.dates, note: c.note, summary: c.summary, order: c.order }));

const MON3 = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
/** 'Jan 2024 – Present' -> '01/2024 – Present' for numeric-date countries; year-only dates are unchanged. */
function convertDates(s, style) {
  if (!s || style !== 'num') return s;
  return s.replace(/\b(Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec)[a-z]*\.?\s+(\d{4})\b/g, (_, m, y) => `${String(MON3.indexOf(m) + 1).padStart(2, '0')}/${y}`);
}
/** Keep only personal fields the country allows AND the user typed. Returns {line, used, dropped}. */
function personalLine(country, personal = {}) {
  const used = [], dropped = [];
  for (const k of PERSONAL_KEYS) {
    const v = String(personal[k] == null ? '' : personal[k]).replace(/[\r\n\t|]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 120);
    if (!v) continue;
    if (country.personal.includes(k)) used.push([k, v]); else dropped.push(k);
  }
  return { line: used.map(([k, v]) => `${PERSONAL_LABELS[k]}: ${v}`).join(' | '), used: used.map((u) => u[0]), dropped };
}
module.exports = { COUNTRIES, ALL_SECTIONS, PERSONAL_LABELS, PERSONAL_KEYS, get, catalog, convertDates, personalLine };
