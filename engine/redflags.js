'use strict';
/** Deterministic recruiter red-flag checks (timeline, seniority, impact, positioning). Every flag cites evidence. */
const { TITLE_WORDS } = require('./parse');
const { countSkill, SKILLS } = require('./util');
const MN = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const ym = (d, now) => (d.present ? now.getFullYear() * 12 + now.getMonth() + 1 : d.y * 12 + (d.m || 1));
const lab = (v) => `${MN[(v - 1) % 12]} ${Math.floor((v - 1) / 12)}`;
const WEAK = /^(supported|worked (on|with)|handled|helped|assisted|responsible for|involved in|participated|ran|took)\b/i;

function redFlags(parsed, jd, now = new Date()) {
  const F = []; const add = (f) => F.push(f);
  const roles = parsed.experience.filter((e) => e.start && e.end).map((e) => ({ e, s: ym(e.start, now), t: ym(e.end, now) })).sort((a, b) => a.s - b.s);
  // 1. overlapping full-time roles at different employers
  for (let i = 0; i < roles.length; i++) for (let j = i + 1; j < roles.length; j++) {
    const a = roles[i], b = roles[j]; const ov = Math.min(a.t, b.t) - Math.max(a.s, b.s);
    if (ov >= 3 && (a.e.company || '').split(/[·,]/)[0].trim() !== (b.e.company || '').split(/[·,]/)[0].trim())
      add({ code: 'OVERLAP', sev: 'high', title: 'Two roles overlap', evidence: `${a.e.title} @ ${a.e.company} and ${b.e.title} @ ${b.e.company} overlap for ${ov} months (${lab(Math.max(a.s, b.s))} to ${lab(Math.min(a.t, b.t))}).`, why: 'Reads like two full-time jobs at once; recruiters stop reading or assume an error.', fix: 'If one employer was the client of the other, write one entry: "Employer (client: Client)". If the dates are wrong, correct them. Novrant will not merge roles for you: only you know which is true.', needsUser: true, question: 'Was one of these a client placement of the other (e.g. consultancy -> client)?' });
  }
  // 2. gaps between roles
  const ends = roles.map((r) => r.t); 
  const sorted = [...roles].sort((a, b) => a.s - b.s); let maxEnd = sorted[0] ? sorted[0].t : 0;
  for (let i = 1; i < sorted.length; i++) { const gap = sorted[i].s - maxEnd; if (gap >= 4) {
    const edu = parsed.education.find((e) => e.start && e.start.y * 12 + (e.start.m || 1) <= maxEnd + 2 && (e.end ? ym(e.end, now) : 0) >= sorted[i].s - 2);
    add({ code: 'GAP', sev: edu ? 'low' : 'medium', title: `${gap}-month gap`, evidence: `${lab(maxEnd)} to ${lab(sorted[i].s)} has no role listed.${edu ? ' Your ' + (edu.degree || 'degree') + ' covers part of it.' : ''}`, why: 'Unexplained gaps trigger questions in screens.', fix: edu ? 'Add one line making the study period explicit (it is already on the resume, but dates must visibly cover the gap).' : 'Add a one-line explanation (study, project, caring, relocation, founder work).', needsUser: !edu }); }
    maxEnd = Math.max(maxEnd, sorted[i].t); }
  // 3. open-ended degree
  for (const ed of parsed.education) if (ed.end && ed.end.present && ed.start) { const yrs = (now.getFullYear() * 12 + now.getMonth() + 1 - ym(ed.start, now)) / 12; if (yrs >= 1.3 && /m\.?sc|master|mba|m\.?tech/i.test(ed.degree + ed.header))
    add({ code: 'EDU_PRESENT', sev: 'medium', title: 'Degree shown as "Present" for a long time', evidence: `${ed.degree}: ${yrs.toFixed(1)} years since start, still "Present".`, why: 'A master\'s is usually 1 to 2 years; an open end date looks unfinished or hides status.', fix: 'State the real status: expected completion date, classification/grade (if known) and dissertation topic. Part-time/distance study should say so.', needsUser: true, question: 'Is this degree complete, part-time, or ongoing? Expected end date? Dissertation topic?' }); }
  // 4. headline identity dilution
  const head = (parsed.sections.top || [])[1] || '';
  const idents = head.split(/\s*[·|•\/]\s*|\s+&\s+/).filter((x) => x.length > 2);
  if (idents.length >= 3) add({ code: 'HEADLINE_MULTI', sev: 'medium', title: `Headline carries ${idents.length} identities`, evidence: head, why: 'Recruiters scan the headline in two seconds; three identities reads as "none of them".', fix: 'Use one target title that matches the job (e.g. "Data / AI Engineer (Python)"), then 3 proof keywords.', needsUser: false });
  // 5. current role relevance
  const latest = [...roles].sort((a, b) => b.t - a.t || b.s - a.s)[0];
  if (latest && jd && jd.skills.length) { const txt = latest.e.header + ' ' + latest.e.bullets.join(' '); const hits = jd.skills.filter((s) => !s.soft && countSkill(txt, SKILLS.find((k) => k.canonical === s.canonical)).count).length;
    if (hits === 0) { const monthsSince = (now.getFullYear() * 12 + now.getMonth() + 1) - Math.max(...roles.filter((r) => r.e !== latest.e && jd.skills.some((s) => !s.soft && countSkill(r.e.header + r.e.bullets.join(' '), SKILLS.find((k) => k.canonical === s.canonical)).count)).map((r) => r.t), 0);
      add({ code: 'CURRENT_ROLE_OFFTOPIC', sev: 'high', title: 'Most recent role shows no target-role skills', evidence: `${latest.e.title} @ ${latest.e.company}: 0 of the JD's technical skills appear in it.`, why: 'Recruiters weigh recent experience most; a sponsor/recruiter sees no engineering work lately.', fix: 'Put current engineering evidence (founder/engineer work, open projects) in Experience, dated to the present, ahead of or beside the non-technical job.', needsUser: false }); } }
  // 6. duties not impact
  const bullets = parsed.experience.flatMap((e) => e.bullets);
  if (bullets.length) { const withNum = bullets.filter((b) => /\d/.test(b)).length; const weak = bullets.filter((b) => WEAK.test(b.trim())).length;
    if (withNum / bullets.length < 0.3) add({ code: 'NO_METRICS', sev: 'high', title: 'Bullets describe duties, not impact', evidence: `${withNum} of ${bullets.length} experience bullets contain a number; ${weak} start with weak verbs (supported / worked on / handled / ran / took).`, why: 'Hiring managers look for outcomes: how big, how fast, how many.', fix: 'Rewrite each bullet as Accomplished [X] as measured by [Y] by doing [Z]. Novrant will only use numbers that already exist in your resume and will ask you for the rest.', needsUser: true, question: 'For each flagged bullet, what is the real size/speed/volume/users figure?' }); }
  // 7. project dilution
  if ((parsed.projects || []).length >= 5) add({ code: 'PROJECT_DILUTION', sev: 'medium', title: `${parsed.projects.length} unrelated projects/ventures`, evidence: parsed.projects.map((p) => p.lines[0].replace(/\s{2,}/g, ' ')).join(' / '), why: 'Many unrelated ventures read as a generalist freelancer and raise retention doubts for some employers.', fix: 'Keep 2 projects that match the target role in detail; compress the rest into one "Other client work" line.', needsUser: false });
  // 8. location / work rights
  const text = parsed.text; const phones = (text.match(/\+\d{1,3}[\s-]?\d/g) || []).map((p) => p.replace(/[\s-]/g, '').slice(0, 3)); const codes = new Set(phones);
  const rights = /work authori[sz]ation|right to work|visa|sponsorship|citizen|settled|permanent resident|graduate route|psw|blue card/i.test(text);
  if (codes.size >= 2 && !rights) add({ code: 'WORK_RIGHTS_UNCLEAR', sev: 'high', title: 'Location and work rights unclear', evidence: `Phone numbers with ${codes.size} country codes and no work-authorisation line.`, why: 'Recruiters filter on location and right-to-work first; ambiguity is an easy reject.', fix: 'Add one line under contact, e.g. "Based in X | Right to work in Y | Open to relocation to Z". Only state what is true.', needsUser: true, question: 'Where are you based now, what work rights do you hold, and where will you relocate?' });
  if (!parsed.linkedin) add({ code: 'NO_LINKEDIN', sev: 'medium', title: 'No LinkedIn URL', evidence: 'No linkedin.com/in/ link found.', why: 'Most recruiters cross-check LinkedIn before calling.', fix: 'Add your LinkedIn URL in the contact line.', needsUser: true, question: 'What is your LinkedIn URL?' });
  const order = { high: 0, medium: 1, low: 2 }; return F.sort((a, b) => order[a.sev] - order[b.sev]);
}
module.exports = { redFlags };
