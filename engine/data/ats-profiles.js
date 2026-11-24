'use strict';
/**
 * ATS BEHAVIOURAL PROFILES
 * These are *behavioural models* distilled from vendor documentation and
 * independent parsing studies (see docs/RESEARCH.md). They are NOT vendor source
 * code. Every field is a knob the simulator (engine/sim.js) turns on a document.
 *
 *  columns   : 'rowmajor' = reads straight across a page (interleaves 2-col layouts)
 *              'aware'    = reconstructs columns correctly
 *  tables    : 'scramble' = cell relationships lost (cells glued / reordered)
 *              'linear'   = cells read row by row, one per line (survivable)
 *  textboxes : 'drop' | 'append' (moved to end of doc) | 'inline'
 *  headerFooter : 'drop' | 'read'
 *  icons     : 'garble' (symbol glyphs become junk characters) | 'ignore'
 *  strictHeadings : only canonical headings open a section
 *  fileTrust : {pdf, docx} 0..1 reliability of text extraction for a clean file
 *  weights   : how the match model weighs components for this ATS (sum ~1)
 *  ranking   : plain-language description of how recruiters actually see you
 */
const P = (o) => o;
module.exports = {
  workday: P({
    id: 'workday', name: 'Workday Recruiting', vendor: 'Workday',
    columns: 'rowmajor', tables: 'scramble', textboxes: 'drop', headerFooter: 'drop', icons: 'garble',
    strictHeadings: true, fileTrust: { pdf: 0.9, docx: 1.0 }, prefers: 'docx',
    dates: 'MM/YYYY or Month YYYY',
    weights: { required: 0.38, preferred: 0.08, title: 0.22, years: 0.12, education: 0.05, context: 0.15 },
    ranking: 'Parses resume into profile fields that pre-fill the application. Recruiters search/filter on title, skills and years; knockout questions run first. Title match is heavily weighted by recruiters.',
    knockouts: ['work authorisation', 'years of experience', 'notice period / start date', 'location / relocation', 'degree'],
  }),
  taleo: P({
    id: 'taleo', name: 'Oracle Taleo', vendor: 'Oracle',
    columns: 'rowmajor', tables: 'scramble', textboxes: 'drop', headerFooter: 'drop', icons: 'garble',
    strictHeadings: true, fileTrust: { pdf: 0.75, docx: 0.95 }, prefers: 'docx',
    dates: 'MM/YYYY or Month YYYY',
    weights: { required: 0.45, preferred: 0.1, title: 0.15, years: 0.15, education: 0.05, context: 0.10 },
    ranking: 'Oldest and least forgiving parser. Recruiters run keyword searches and knockout/prescreen questions over the candidate pool; exact required keywords matter most.',
    knockouts: ['prescreen questions', 'work authorisation', 'years of experience', 'degree', 'location'],
  }),
  successfactors: P({
    id: 'successfactors', name: 'SAP SuccessFactors Recruiting', vendor: 'SAP',
    columns: 'rowmajor', tables: 'scramble', textboxes: 'drop', headerFooter: 'drop', icons: 'garble',
    strictHeadings: true, fileTrust: { pdf: 0.85, docx: 0.98 }, prefers: 'docx',
    dates: 'MM/YYYY or Month YYYY',
    weights: { required: 0.40, preferred: 0.08, title: 0.18, years: 0.14, education: 0.05, context: 0.15 },
    ranking: 'Profile-based parsing with keyword/competency search. Recruiters filter on skills, experience and prescreen answers.',
    knockouts: ['work authorisation', 'years of experience', 'location', 'notice period'],
  }),
  icims: P({
    id: 'icims', name: 'iCIMS Talent Cloud', vendor: 'iCIMS',
    columns: 'rowmajor', tables: 'scramble', textboxes: 'drop', headerFooter: 'drop', icons: 'garble',
    strictHeadings: false, fileTrust: { pdf: 0.92, docx: 0.98 }, prefers: 'docx',
    dates: 'Month YYYY',
    weights: { required: 0.40, preferred: 0.10, title: 0.18, years: 0.12, education: 0.05, context: 0.15 },
    ranking: 'Parses to a candidate profile; recruiters search the pool by keyword and filter. Skips header/footer content.',
    knockouts: ['work authorisation', 'location', 'years of experience'],
  }),
  greenhouse: P({
    id: 'greenhouse', name: 'Greenhouse', vendor: 'Greenhouse',
    columns: 'rowmajor', tables: 'linear', textboxes: 'drop', headerFooter: 'drop', icons: 'ignore',
    strictHeadings: false, fileTrust: { pdf: 0.97, docx: 0.97 }, prefers: 'pdf',
    dates: 'flexible',
    weights: { required: 0.30, preferred: 0.10, title: 0.20, years: 0.10, education: 0.05, context: 0.25 },
    ranking: 'No automatic reject score by default: a human reviews your application. Parse failures still blank the pre-filled fields and hurt search. Readable context (keywords inside experience bullets) wins reviewers.',
    knockouts: ['custom application questions'],
  }),
  lever: P({
    id: 'lever', name: 'Lever', vendor: 'Lever (Employ)',
    columns: 'aware', tables: 'linear', textboxes: 'append', headerFooter: 'drop', icons: 'ignore',
    strictHeadings: false, fileTrust: { pdf: 0.97, docx: 0.97 }, prefers: 'pdf',
    dates: 'flexible',
    weights: { required: 0.30, preferred: 0.10, title: 0.20, years: 0.10, education: 0.05, context: 0.25 },
    ranking: 'Lenient parser. Recruiters search candidates by keyword/tags and review resumes visually. Context-rich bullets and clear titles win.',
    knockouts: ['custom application questions'],
  }),
  smartrecruiters: P({
    id: 'smartrecruiters', name: 'SmartRecruiters', vendor: 'SAP (SmartRecruiters)',
    columns: 'rowmajor', tables: 'linear', textboxes: 'drop', headerFooter: 'drop', icons: 'ignore',
    strictHeadings: false, fileTrust: { pdf: 0.95, docx: 0.97 }, prefers: 'docx',
    dates: 'flexible',
    weights: { required: 0.34, preferred: 0.10, title: 0.18, years: 0.12, education: 0.05, context: 0.21 },
    ranking: 'Parses into structured profile with AI-assisted match indicators for recruiters.',
    knockouts: ['screening questions'],
  }),
  ashby: P({
    id: 'ashby', name: 'Ashby', vendor: 'Ashby',
    columns: 'aware', tables: 'linear', textboxes: 'append', headerFooter: 'drop', icons: 'ignore',
    strictHeadings: false, fileTrust: { pdf: 0.98, docx: 0.97 }, prefers: 'pdf',
    dates: 'flexible',
    weights: { required: 0.28, preferred: 0.10, title: 0.20, years: 0.10, education: 0.05, context: 0.27 },
    ranking: 'Modern parser; recruiters use filters and AI-assisted review. Evidence in context beats keyword lists.',
    knockouts: ['custom application questions'],
  }),
  oraclecloud: P({
    id: 'oraclecloud', name: 'Oracle Recruiting Cloud', vendor: 'Oracle',
    columns: 'rowmajor', tables: 'scramble', textboxes: 'drop', headerFooter: 'drop', icons: 'garble',
    strictHeadings: true, fileTrust: { pdf: 0.85, docx: 0.98 }, prefers: 'docx',
    dates: 'MM/YYYY or Month YYYY',
    weights: { required: 0.40, preferred: 0.08, title: 0.18, years: 0.14, education: 0.05, context: 0.15 },
    ranking: 'Successor to Taleo with a better parser but similar recruiter search + prescreen workflow.',
    knockouts: ['prescreen questions', 'work authorisation', 'location'],
  }),
  brassring: P({
    id: 'brassring', name: 'IBM Kenexa BrassRing', vendor: 'IBM / Infinite',
    columns: 'rowmajor', tables: 'scramble', textboxes: 'drop', headerFooter: 'drop', icons: 'garble',
    strictHeadings: true, fileTrust: { pdf: 0.8, docx: 0.95 }, prefers: 'docx',
    dates: 'MM/YYYY or Month YYYY',
    weights: { required: 0.42, preferred: 0.08, title: 0.16, years: 0.14, education: 0.05, context: 0.15 },
    ranking: 'Legacy enterprise ATS; keyword search and prescreen questionnaires dominate.',
    knockouts: ['prescreen questionnaire', 'work authorisation'],
  }),
  jobvite: P({
    id: 'jobvite', name: 'Jobvite', vendor: 'Employ',
    columns: 'rowmajor', tables: 'scramble', textboxes: 'drop', headerFooter: 'drop', icons: 'ignore',
    strictHeadings: false, fileTrust: { pdf: 0.9, docx: 0.97 }, prefers: 'docx',
    dates: 'flexible',
    weights: { required: 0.36, preferred: 0.10, title: 0.18, years: 0.12, education: 0.05, context: 0.19 },
    ranking: 'Keyword search and star ratings by reviewers.', knockouts: ['screening questions'],
  }),
  workable: P({
    id: 'workable', name: 'Workable', vendor: 'Workable',
    columns: 'rowmajor', tables: 'linear', textboxes: 'drop', headerFooter: 'drop', icons: 'ignore',
    strictHeadings: false, fileTrust: { pdf: 0.95, docx: 0.97 }, prefers: 'docx',
    dates: 'flexible',
    weights: { required: 0.34, preferred: 0.10, title: 0.18, years: 0.12, education: 0.05, context: 0.21 },
    ranking: 'Parses to profile; AI-assisted candidate ranking against the job.', knockouts: ['screening questions'],
  }),
  phenom: P({
    id: 'phenom', name: 'Phenom', vendor: 'Phenom',
    columns: 'rowmajor', tables: 'linear', textboxes: 'drop', headerFooter: 'drop', icons: 'ignore',
    strictHeadings: false, fileTrust: { pdf: 0.95, docx: 0.97 }, prefers: 'docx',
    dates: 'flexible',
    weights: { required: 0.32, preferred: 0.10, title: 0.18, years: 0.12, education: 0.05, context: 0.23 },
    ranking: 'AI talent-matching layer on top of a parsed profile; skills inference. Explicit skills still matter most.',
    knockouts: ['screening questions'],
  }),
  eightfold: P({
    id: 'eightfold', name: 'Eightfold AI', vendor: 'Eightfold',
    columns: 'aware', tables: 'linear', textboxes: 'append', headerFooter: 'drop', icons: 'ignore',
    strictHeadings: false, fileTrust: { pdf: 0.97, docx: 0.97 }, prefers: 'pdf',
    dates: 'flexible',
    weights: { required: 0.28, preferred: 0.10, title: 0.18, years: 0.10, education: 0.05, context: 0.29 },
    ranking: 'Skills-inference model; adjacent skills count, but explicit evidence in context is the strongest signal.',
    knockouts: ['screening questions'],
  }),
  inhouse: P({
    id: 'inhouse', name: 'In-house / Custom portal', vendor: 'Custom',
    columns: 'rowmajor', tables: 'scramble', textboxes: 'drop', headerFooter: 'drop', icons: 'garble',
    strictHeadings: true, fileTrust: { pdf: 0.85, docx: 0.95 }, prefers: 'docx',
    dates: 'MM/YYYY or Month YYYY',
    weights: { required: 0.40, preferred: 0.08, title: 0.18, years: 0.14, education: 0.05, context: 0.15 },
    ranking: 'Unknown parser. We assume the strictest common behaviour so the result is safe everywhere.',
    knockouts: ['unknown'],
  }),
};
