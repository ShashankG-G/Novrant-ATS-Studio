'use strict';
/** Plain-markdown report: paste into Novrant chat / upload to the website. */
const f1 = (x) => (Math.round(x * 10) / 10).toFixed(1);
function makeReport(r, meta = {}) {
  if (r.fatal) return `# Novrant ATS report\n\nCould not analyse: ${r.fatal}\n`;
  const L = []; const h = (t) => L.push('', t); const bullets = (a) => a.forEach((x) => L.push('- ' + x));
  L.push(`# Novrant ATS Report${meta.company ? ' – ' + meta.company : ''}${meta.role ? ' – ' + meta.role : ''}`);
  L.push(`Candidate: ${r.candidate.name || '-'} | Experience found: ${r.candidate.years} yrs | Target ATS: ${r.ats.name} (${r.ats.confidence}; via ${r.ats.via})`);
  h('## Scores'); L.push('| | Before | After |', '|---|---|---|');
  L.push(`| ATS parse fidelity (${r.ats.name}) | ${f1(r.before.fidelity)} | ${f1(r.after.fidelity)} |`);
  L.push(`| Job match | ${f1(r.before.match.score)} | ${f1(r.after.match.score)} |`, `| Overall readiness | ${f1(r.before.overall)} (${r.verdict.before}) | ${f1(r.after.overall)} (${r.verdict.after}) |`);
  L.push(`| Recruiter searches that find you | ${r.before.searches.passed}/${r.before.searches.total} | ${r.after.searches.passed}/${r.after.searches.total} |`);
  L.push(`Rebuilt file read by all ${r.after.allAts.length} ATS models: min ${f1(r.after.minDocx)} (DOCX) / ${f1(r.after.minPdf)} (PDF). ATS-bot checklist: ${r.atsBot.checklist.passed}/${r.atsBot.checklist.total} (${r.atsBot.checklist.percent}%).`);
  if (r.recruiter) { h(`## Senior-recruiter review (score ${r.recruiter.score}/100)`); L.push(r.recruiter.verdict, '', r.recruiter.how_a_recruiter_reads_you); h('### Top 5 missing keywords'); r.recruiter.top5_missing_keywords.forEach((k, i) => L.push(`${i + 1}. **${k.keyword}** (${k.honest_status}) – ${k.why_it_matters}`)); h('### Biggest risks'); bullets(r.recruiter.biggest_risks || []); h('### Quick wins'); bullets(r.recruiter.quick_wins || []); }
  h('## Red flags found by Novrant'); r.redFlags.forEach((f) => L.push(`- [${f.sev.toUpperCase()}] **${f.title}** – ${f.evidence} Fix: ${f.fix}`));
  h('## What the ATS reads wrongly in your ORIGINAL file'); (r.before.issues.length ? r.before.issues : [{ sev: 'ok', msg: 'No parse problems found', fix: '' }]).forEach((i) => L.push(`- [${i.sev}] ${i.msg}${i.fix ? ' Fix: ' + i.fix : ''}`));
  h('## Changes applied to the rebuilt resume'); bullets(r.rebuild.changes);
  if (r.rebuild.rejectedByIntegrity.length) L.push(`\n_${r.rebuild.rejectedByIntegrity.length} AI rewrites were rejected by the truth guard (invented skills/numbers) and replaced with your original wording._`);
  if (r.metricQuestions && r.metricQuestions.length) { h('## Answer these to unlock stronger Google-XYZ bullets (real numbers only)'); r.metricQuestions.forEach((m) => L.push(`- ${m.where}: ${m.question}`)); }
  h('## Gaps vs the job (build real evidence, do not fake)'); r.gaps.forEach((g) => L.push(`- ${g.skill} (${g.status}${g.near ? ', closest: ' + g.near : ''})`));
  if (r.playbook && r.playbook.positioning) { h('## Positioning'); L.push(r.playbook.positioning); h('### 1–2 week gap plan'); (r.playbook.gap_plan || []).forEach((g) => L.push(`- **${g.skill}**: ${g.honest_move}`)); h('### Knockout questions to prepare'); (r.playbook.knockout_prep || []).forEach((k) => L.push(`- ${k.question} → ${k.how_to_answer_honestly}`)); h('### Recruiter note'); L.push(r.playbook.recruiter_note || ''); h('### Referral ask'); L.push(r.playbook.referral_ask || ''); }
  if (r.interview) { h('## Hiring-manager interview: 3 hardest questions'); r.interview.questions.forEach((q, i) => { L.push(`### Q${i + 1}. ${q.question}`, `*Why they ask:* ${q.why_you_ask}`, '', q.perfect_answer, '', `*Avoid:* ${q.traps_to_avoid}`); }); }
  h('## Integrity'); L.push(`Hidden text: ${r.integrity.document.ok ? 'none' : 'FOUND'} | Keyword stuffing: ${r.integrity.stuffing.ok ? 'none' : 'FOUND'} | New skills/numbers vs your original: ${r.integrity.factual.ok ? 'none' : JSON.stringify(r.integrity.factual.violations)}`);
  if (r.warnings.length) { h('## Warnings'); bullets(r.warnings); }
  return L.join('\n') + '\n';
}
module.exports = { makeReport };
