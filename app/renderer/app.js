'use strict';
const $ = (s, r = document) => r.querySelector(s);
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const STEPS = [['Resume', 'Upload your file'], ['Target', 'Company & role'], ['Job description', 'Paste the posting'], ['Analyse', 'Gaps, ATS, rebuild'], ['Results', 'Scores & files']];
const S = { step: 0, file: null, peek: null, company: '', role: '', applyUrl: '', jd: '', ats: null, apiKey: '', model: 'claude-sonnet-5-5', facts: { linkedin: '', locationLine: '', workRights: '' }, positioning: { keepProjects: 3, founderAsExperience: false }, result: null, tab: 'overview', confirmed: [] };
const stage = $('#stage');

function renderRail() {
  $('#steps').innerHTML = STEPS.map((s, i) => `<li class="${i === S.step ? 'on' : i < S.step ? 'done' : ''}" data-i="${i}"><span class="dot">${i < S.step ? '✓' : i + 1}</span><span><b>${s[0]}</b><small>${s[1]}</small></span></li>`).join('');
  $('#meter-bar').style.width = ((S.step + 1) / STEPS.length * 100) + '%'; $('#meter-txt').textContent = `Step ${S.step + 1} of ${STEPS.length}`;
  document.querySelectorAll('#steps li.done').forEach((li) => li.onclick = () => { if (S.step < 3 || S.step === 4) go(+li.dataset.i); });
}
const go = (i) => { S.step = i; renderRail(); VIEWS[i](); stage.scrollTop = 0; };
function toast(m) { const t = document.createElement('div'); t.className = 'toast'; t.textContent = m; document.body.appendChild(t); setTimeout(() => t.remove(), 2600); }
function confetti() { const c = $('#confetti'); const cols = ['#ffb020', '#ff6b6b', '#18c29c', '#7c5cff', '#38bdf8', '#ff5fa2']; for (let i = 0; i < 70; i++) { const e = document.createElement('i'); e.style.left = Math.random() * 100 + 'vw'; e.style.background = cols[i % cols.length]; e.style.animationDuration = 1.8 + Math.random() * 1.8 + 's'; e.style.animationDelay = Math.random() * .5 + 's'; c.appendChild(e); setTimeout(() => e.remove(), 4500); } }
const col = (v) => v >= 85 ? 'var(--good)' : v >= 65 ? 'var(--warn)' : 'var(--bad)';
const ring = (v, label) => `<div class="ring" style="--v:${Math.round(v)};--c:${col(v)}"><span>${Math.round(v)}</span><small>${label}</small></div>`;
const b64 = (f) => new Promise((res, rej) => { const r = new FileReader(); r.onload = () => res(String(r.result).split(',')[1]); r.onerror = rej; r.readAsDataURL(f); });

async function setFile(name, data) {
  S.file = { name, b64: data }; S.peek = null; VIEWS[0]();
  try { S.peek = await novrant.peek({ fileName: name, fileB64: data }); } catch (e) { S.peek = { ok: false, msg: e.message }; }
  VIEWS[0]();
}
const VIEWS = [
  function upload() {
    const p = S.peek;
    stage.innerHTML = `<section class="card"><span class="eyebrow">Step 1 · Your resume</span><h1>Let's see how a robot reads you.</h1><p class="sub">Drop your resume. We'll check it against 15 different ATS reading behaviours before you spend a minute on tailoring.</p>
    <div class="drop" id="drop"><div class="big">📄</div><b>${S.file ? esc(S.file.name) : 'Drop a PDF, DOCX or TXT here'}</b><p>${S.file ? 'Click to choose a different file' : 'or click to browse · stays on your machine'}</p><input id="fi" type="file" accept=".pdf,.docx,.txt" hidden></div>
    ${S.file && !p ? '<p class="sub" style="margin-top:14px">⏳ Reading your file…</p>' : ''}
    ${p && !p.ok ? `<div class="err">${esc(p.msg)}</div>` : ''}
    ${p && p.ok ? `<div class="callout hook"><span class="ic">🔎</span><div><b>${p.unreadableBy > 0 ? `${p.unreadableBy} of ${p.total} ATS models would partly mis-read this file.` : `All ${p.total} ATS models read this file well.`}</b><br>Weakest: ${p.worst.map((w) => `${esc(w.name)} (${Math.round(w.score)}%)`).join(', ')}. We'll fix it in the rebuild.</div></div>
    <div>${[`👤 ${esc(p.name || 'name not found')}`, `💼 ${p.roles} roles · ${p.years} yrs`, `🧠 ${p.skills} skills`, `🧪 ${p.projects} projects`, `🎓 ${p.education} education`, p.signals.columns ? '⚠ columns' : '', p.signals.tables ? '⚠ tables' : '', p.signals.textboxes ? '⚠ text boxes' : '', p.signals.headerContact ? '⚠ contact in header' : '', p.signals.hidden ? '⚠ hidden text' : ''].filter(Boolean).map((t) => `<span class="chip ${t.startsWith('⚠') ? 'coral' : 'mint'}">${t}</span>`).join('')}</div>` : ''}
    <div class="actions"><span></span><button class="btn" id="next" ${p && p.ok ? '' : 'disabled'}>Continue →</button></div></section>`;
    const d = $('#drop'), fi = $('#fi'); d.onclick = async () => { if (novrant.mode === 'desktop') { const f = await novrant.pickFile(); if (f) setFile(f.name, f.b64); } else fi.click(); };
    fi.onchange = async () => fi.files[0] && setFile(fi.files[0].name, await b64(fi.files[0]));
    d.ondragover = (e) => { e.preventDefault(); d.classList.add('over'); }; d.ondragleave = () => d.classList.remove('over'); d.ondrop = async (e) => { e.preventDefault(); d.classList.remove('over'); const f = e.dataTransfer.files[0]; if (f) setFile(f.name, await b64(f)); };
    $('#next').onclick = () => go(1);
  },
  async function target() {
    const c = await novrant.companies().catch(() => ({ names: [], ats: [] }));
    stage.innerHTML = `<section class="card"><span class="eyebrow">Step 2 · Target</span><h1>Who are you applying to?</h1><p class="sub">The company decides which ATS reads your file. A pasted apply link is more reliable than our company table.</p>
    <div class="row"><div><label>Company</label><input type="text" id="co" list="cos" value="${esc(S.company)}" placeholder="e.g. NVIDIA"><datalist id="cos">${c.names.map((n) => `<option value="${esc(n)}">`).join('')}</datalist></div><div><label>Job role</label><input type="text" id="ro" value="${esc(S.role)}" placeholder="e.g. Data Engineer"></div></div>
    <label>Apply link <small>(optional — most accurate way to detect the ATS)</small></label><input type="url" id="ur" value="${esc(S.applyUrl)}" placeholder="https://…myworkdayjobs.com/…">
    <label>Override ATS <small>(optional)</small></label><select id="ov"><option value="">Auto-detect</option>${c.ats.map((a) => `<option value="${a.id}" ${S.forceAts === a.id ? 'selected' : ''}>${esc(a.name)}</option>`).join('')}</select>
    <div id="det"></div>
    <div class="actions"><button class="btn ghost" id="back">← Back</button><button class="btn" id="next">Continue →</button></div></section>`;
    const upd = async () => { S.company = $('#co').value.trim(); S.role = $('#ro').value.trim(); S.applyUrl = $('#ur').value.trim(); S.forceAts = $('#ov').value || undefined;
      $('#next').disabled = !(S.company && S.role); if (!S.company && !S.applyUrl && !S.forceAts) { $('#det').innerHTML = ''; return; }
      try { const d = await novrant.detect({ company: S.company, applyUrl: S.applyUrl, forceAts: S.forceAts }); S.ats = d; const lab = { high: 'mint', medium: 'amber', low: 'coral' }[d.confidence] || 'amber';
        $('#det').innerHTML = `<div class="callout info"><span class="ic">🧭</span><div><b>Likely ATS: ${esc(d.name)}</b> <span class="chip ${lab}">${esc(d.confidence)} confidence</span><br><small>${esc(d.evidence || d.via || '')}${d.confidence !== 'high' ? ' — paste the apply link for certainty.' : ''}</small></div></div>`; } catch { } };
    ['co', 'ro', 'ur', 'ov'].forEach((i) => $('#' + i).addEventListener('input', upd)); $('#ov').onchange = upd; upd();
    $('#back').onclick = () => go(0); $('#next').onclick = () => go(2);
  },
  function jd() {
    stage.innerHTML = `<section class="card"><span class="eyebrow">Step 3 · The posting</span><h1>Paste the job description.</h1><p class="sub">This is what the ATS will score you against. Paste the whole thing — requirements matter most.</p>
    <textarea id="jd" placeholder="Paste the full job description here…">${esc(S.jd)}</textarea><div id="jp"></div>
    <details style="margin-top:16px"><summary><b>Optional: facts to add (never invented)</b></summary>
      <div class="row"><div><label>LinkedIn URL</label><input type="text" id="li" value="${esc(S.facts.linkedin)}"></div><div><label>Location line</label><input type="text" id="lo" value="${esc(S.facts.locationLine)}" placeholder="Bengaluru, India (open to relocate)"></div></div>
      <label>Work-authorization line <small>(only if true)</small></label><input type="text" id="wr" value="${esc(S.facts.workRights)}" placeholder="e.g. Authorized to work in India">
      <div class="toggle"><input type="checkbox" id="fo" ${S.positioning.founderAsExperience ? 'checked' : ''}><div><b>List my startup as an Experience entry</b><br><small>Recommended if it's your most relevant engineering work.</small></div></div>
      <label>Projects to keep in full <small>(others are compressed)</small></label><select id="kp">${[1, 2, 3, 4].map((n) => `<option ${S.positioning.keepProjects === n ? 'selected' : ''}>${n}</option>`).join('')}</select></details>
    <details style="margin-top:12px" open><summary><b>Claude API key</b> <small>(needed for XYZ rewrite, recruiter review, interview prep)</small></summary><input type="password" id="ak" placeholder="sk-ant-…" value="${esc(S.apiKey)}" autocomplete="off"><p class="tiny" style="color:var(--mut)">${novrant.mode === 'desktop' ? 'Stored encrypted by your OS.' : 'Kept in memory for this tab only.'} Without a key you still get the deterministic ATS fix.</p></details>
    <div class="actions"><button class="btn ghost" id="back">← Back</button><button class="btn go" id="run">⚡ Analyse &amp; rebuild</button></div></section>`;
    const jp = async () => { S.jd = $('#jd').value; $('#run').disabled = S.jd.trim().length < 80; if (S.jd.trim().length < 80) { $('#jp').innerHTML = ''; return; } try { const r = await novrant.jdPreview({ jd: S.jd, role: S.role }); if (r.skills && r.skills.length) $('#jp').innerHTML = `<p class="sub" style="margin:12px 0 4px">Detected in the posting:</p>${r.skills.map((s) => `<span class="chip ${s.required ? 'coral' : ''}">${esc(s.name)}</span>`).join('')}`; } catch { } };
    $('#jd').addEventListener('input', jp); jp();
    const save = () => { S.jd = $('#jd').value; S.facts = { linkedin: $('#li').value.trim(), locationLine: $('#lo').value.trim(), workRights: $('#wr').value.trim() }; S.positioning = { keepProjects: +$('#kp').value, founderAsExperience: $('#fo').checked }; S.apiKey = $('#ak').value.trim(); };
    $('#back').onclick = () => { save(); go(1); }; $('#run').onclick = () => { save(); novrant.setSettings({ apiKey: S.apiKey }); go(3); };
  },
  async function analyse() {
    const PH = ['Reading your file', 'Detecting the ATS', 'Measuring ATS fidelity', 'Analysing the job description', 'Scoring match & recruiter searches', 'Rebuilding your resume', 'Re-testing on all 15 ATS models', 'Claude: recruiter, rewrite & interview'];
    stage.innerHTML = `<section class="card"><span class="eyebrow">Step 4 · Working</span><h1>Rebuilding for ${esc(S.company)}…</h1><p class="sub">With Claude's reasoning this takes 1–3 minutes. Everything is being tested as it goes.</p><ul class="progress-list" id="pl">${PH.map((p, i) => `<li data-i="${i}"><span class="pdot">${i + 1}</span>${p}</li>`).join('')}</ul><div id="live" class="tiny" style="color:var(--mut)"></div></section>`;
    let idx = 0; const mark = (n) => { document.querySelectorAll('#pl li').forEach((li, i) => li.className = i < n ? 'done' : i === n ? 'on' : ''); }; mark(0);
    const MAP = [[/Reading your/i, 0], [/Identifying/i, 1], [/Reverse-engineering/i, 2], [/Analysing the job/i, 3], [/Finding what/i, 4], [/Rebuilding for|tailoring/i, 5], [/Re-testing/i, 6], [/playbook|recruiter review|interview|Done/i, 7]];
    const onP = (s) => { const t = typeof s === 'string' ? s : (s.message || s.step || JSON.stringify(s)); $('#live').textContent = t; for (const [re, i] of MAP) if (re.test(t) && i >= idx) { idx = i; mark(i); break; } };
    try {
      const r = await novrant.analyze({ fileName: S.file.name, fileB64: S.file.b64, company: S.company, applyUrl: S.applyUrl || undefined, forceAts: S.forceAts, role: S.role, jd: S.jd, apiKey: S.apiKey || undefined, model: S.model, facts: S.facts, positioning: S.positioning, confirmedFacts: S.confirmed }, onP);
      if (r.fatal) throw new Error(r.fatal); S.result = r; S.tab = 'overview'; go(4); confetti();
    } catch (e) { stage.innerHTML = `<section class="card"><h1>That didn't work</h1><div class="err">${esc(e.message)}</div><div class="actions"><button class="btn ghost" id="b">← Back</button></div></section>`; $('#b').onclick = () => go(2); }
  },
  function results() {
    const r = S.result; if (!r) return go(0);
    const tabs = [['overview', 'Overview'], ['missing', "What's missing"], ['rewrite', 'Rewrite'], ['bot', 'ATS bot scan'], ['interview', 'Interview'], ['files', 'Files & report']];
    stage.innerHTML = `<section class="card"><span class="eyebrow">Step 5 · Results</span><h1>${esc(S.company)} · ${esc(S.role)}</h1><div class="tabs">${tabs.map((t) => `<button class="tab ${S.tab === t[0] ? 'on' : ''}" data-t="${t[0]}">${t[1]}</button>`).join('')}</div><div id="tb"></div></section>`;
    document.querySelectorAll('.tab').forEach((b) => b.onclick = () => { S.tab = b.dataset.t; VIEWS[4](); });
    TABS[S.tab](r, $('#tb'));
  },
];
const list = (a) => (a || []).map((x) => `<li>${esc(typeof x === 'string' ? x : x.text || x.message || JSON.stringify(x))}</li>`).join('');
const TABS = {
  overview(r, el) {
    const mB = r.before.match?.score ?? 0, mA = r.after.match?.score ?? mB; const fb = +r.before.fidelity || 0, fa = +r.after.fidelity || 0;
    const rec = r.recruiter && r.recruiter.score != null ? r.recruiter.score : null;
    el.innerHTML = `<div class="hero">${ring(r.after.overall ?? (mA * (.5 + .5 * fa / 100)), 'READINESS')}<div><h2>${esc(typeof r.verdict === 'object' ? 'Verdict: ' + r.verdict.after + (r.verdict.before !== r.verdict.after ? ' (was ' + r.verdict.before + ')' : '') : r.verdict || '')}</h2><p class="sub">Readiness = how well you match the job × how faithfully the ATS can read your file.</p>
      <div class="grid4"><div class="kpi"><small>ATS read-quality</small><b>${Math.round(fb)}→${Math.round(fa)}</b><div class="delta">${fa - fb >= 0 ? '+' : ''}${(fa - fb).toFixed(1)}</div></div><div class="kpi"><small>Keyword match</small><b>${Math.round(mB)}→${Math.round(mA)}</b></div><div class="kpi"><small>Recruiter score</small><b>${rec ?? '–'}</b><small>/100 (Claude)</small></div><div class="kpi"><small>Integrity</small><b>${(r.rebuild?.rejectedByIntegrity || []).length}</b><small>rewrites rejected</small></div></div></div></div>
      <div class="callout hook"><span class="ic">💡</span><div><b>Honest truth:</b> the rebuild fixes how robots <i>read</i> you. The match score only rises with real evidence — see "What's missing" for the projects or experience that would genuinely move it.</div></div>
      <h3>Read-quality on every ATS model <small style="font-weight:400;color:var(--mut)">(before → after)</small></h3><div class="atsgrid">${(r.after.allAts || []).map((a) => { const b = (r.allAtsBefore || []).find((x) => x.id === a.id); const v = a.docx; return `<div class="atsc"><b>${esc(a.name)}${r.ats && a.id === r.ats.id ? ' ★' : ''}</b><div class="sc"><div class="bar"><i style="width:${v}%;background:${col(v)}"></i></div>${b ? Math.round(b.score) + '→' : ''}${Math.round(v)}</div></div>`; }).join('')}</div>`;
  },
  missing(r, el) {
    const rec = r.recruiter || {}; const rf = r.redFlags || [];
    el.innerHTML = `<h3>Top 5 missing keywords <small style="color:var(--mut);font-weight:400">(senior recruiter view)</small></h3>${(rec.top5_missing_keywords || []).map((k) => `<div class="item"><h4>${esc(k.keyword)} <span class="chip ${/^(have|real_have|already|evidenced|listed)/i.test(k.honest_status || '') ? 'mint' : 'amber'}">${esc(String(k.honest_status || '').replace(/_/g, ' '))}</span></h4><p>${esc(k.why_it_matters || k.why || '')}</p></div>`).join('') || '<p class="sub">Add an API key to get the recruiter review.</p>'}
      <h3>Gaps found by the engine</h3>${(r.gaps || []).slice(0, 16).map((g) => `<span class="chip ${g.status === 'adjacent' ? 'amber' : 'coral'}">${esc(g.skill)}${g.near ? ' (≈ ' + esc(g.near) + ')' : ''}</span>`).join('')}
      <h3>Resume red flags</h3>${rf.map((f) => `<div class="item"><span class="sev ${esc(f.sev || 'medium')}">${esc(f.sev || '')}</span> <b>${esc(f.title || f.code)}</b><p>${esc(f.evidence || '')}</p><p><small>${esc(f.why || '')}</small></p>${f.fix ? `<p><b>Fix:</b> ${esc(f.fix)}</p>` : ''}</div>`).join('') || '<p class="sub">None.</p>'}
      ${(r.metricQuestions || []).length ? `<h3>Numbers only you know</h3><p class="sub">Answer honestly; we'll add them to the matching bullets. Leave blank to skip.</p>${r.metricQuestions.slice(0, 12).map((q, i) => `<label>${esc(q.question)}<br><small>${esc((q.bullet || '').slice(0, 140))}</small></label><input type="text" class="mq" data-i="${i}">`).join('')}<div class="actions"><span></span><button class="btn mint" id="rr">↻ Re-run with my numbers</button></div>` : ''}`;
    const b = $('#rr'); if (b) b.onclick = () => { const out = []; document.querySelectorAll('.mq').forEach((i) => { if (i.value.trim()) out.push({ question: r.metricQuestions[+i.dataset.i].question, bullet: r.metricQuestions[+i.dataset.i].bullet, answer: i.value.trim() }); }); S.confirmed = out; go(3); };
  },
  rewrite(r, el) {
    const rw = r.rewrite || [];
    el.innerHTML = `<p class="sub">Google XYZ: <i>Accomplished [X] as measured by [Y] by doing [Z]</i>. Every number was checked against your original; unsupported ones are blocked.</p>${rw.map((e) => `<div class="item"><h4>${esc(e.title)} <small style="color:var(--mut)">${esc(e.company || '')} ${esc(e.dates || '')}</small></h4><div class="ba"><div class="b"><b>Before</b><ul>${list(e.before)}</ul></div><div class="a"><b>After</b><ul>${list(e.after)}</ul></div></div></div>`).join('')}
      <h3>Changes made</h3><ul>${list(r.rebuild?.changes || [])}</ul>${(r.rebuild?.rejectedByIntegrity || []).length ? `<h3>Blocked by integrity guard</h3><ul>${list(r.rebuild.rejectedByIntegrity.map((c) => c.reason || c.text || JSON.stringify(c)))}</ul>` : ''}`;
  },
  bot(r, el) {
    const cl = r.atsBot?.checklist || { items: [] }; const sm = r.atsBot?.sections;
    el.innerHTML = `<div class="hero">${ring(cl.percent, 'COMPATIBLE')}<div><h2>${cl.passed}/${cl.total} checks pass on the new resume</h2><p class="sub">Tested on the generated DOCX, re-extracted exactly as a bot would.</p></div></div>
      <h3>Checklist</h3><table>${cl.items.map((i) => `<tr><td>${i.pass ? '✅' : '❌'}</td><td><b>${esc(i.label)}</b>${i.detail ? `<br><small>${esc(i.detail)}</small>` : ''}</td></tr>`).join('')}</table>
      ${sm ? `<h3>Section recovery per ATS</h3><table class="heat"><tr><th>ATS</th>${['contact','summary','skills','experience','projects','education'].map((k) => `<th>${k}</th>`).join('')}</tr>${sm.map((row) => `<tr><td>${esc(row.ats)}</td>${['contact','summary','skills','experience','projects','education'].map((k) => { const v = Math.round((row[k] ?? 0) * 100); return `<td class="h" style="background:${v >= 90 ? '#dcf8f0' : v >= 60 ? '#fff0cf' : '#ffe3e3'}">${v}%</td>`; }).join('')}</tr>`).join('')}</table>` : ''}`;
  },
  interview(r, el) {
    const q = r.interview?.questions || []; const pb = r.playbook;
    el.innerHTML = `<h3>The 3 hardest questions</h3><div class="q">${(Array.isArray(q) ? q : []).map((x, i) => `<details ${i === 0 ? 'open' : ''}><summary>${i + 1}. ${esc(x.question)}</summary><p><small>${esc(x.why_you_ask || '')}</small></p><div class="ans"><b>Perfect response</b>\n${esc(x.perfect_answer || x.answer || '')}</div>${x.traps_to_avoid ? `<p><b>Avoid:</b> ${esc([].concat(x.traps_to_avoid).join('; '))}</p>` : ''}</details>`).join('') || '<p class="sub">Add an API key to generate interview prep.</p>'}</div>
      ${pb ? `<h3>Application playbook</h3>${[['knockoutsFromJD','Knock-out screens in this posting'],['knockout_prep','How to answer them'],['gap_plan','Closing the gaps honestly'],['recruiter_note','Note to the recruiter'],['referral_ask','Referral ask']].filter((k) => pb[k[0]]).map((k) => `<div class="item"><h4>${k[1]}</h4>${Array.isArray(pb[k[0]]) ? `<ul>${list(pb[k[0]].map((z) => typeof z === 'string' ? z : Object.values(z).join(' — ')))}</ul>` : `<p style="white-space:pre-wrap">${esc(typeof pb[k[0]] === 'string' ? pb[k[0]] : JSON.stringify(pb[k[0]], null, 1))}</p>`}</div>`).join('')}` : ''}`;
  },
  files(r, el) {
    const f = r.files || {};
    el.innerHTML = `<p class="sub">Saved to <span class="mono">${esc(r.outDir || '')}</span></p><div class="copyrow">${[['docx', 'Word (.docx)', 'mint'], ['pdf', 'PDF', ''], ['txt', 'Plain text', 'ghost'], ['report', 'Full report (.md)', 'ghost']].filter((x) => f[x[0]]).map((x) => `<button class="btn ${x[2]}" data-k="${x[0]}">⬇ ${x[1]}</button>`).join('')}${novrant.mode === 'desktop' ? '<button class="btn ghost" id="of">📂 Open folder</button>' : ''}<button class="btn ghost" id="cp">⧉ Copy report for Novrant chat</button></div>
      <div class="callout ok"><span class="ic">${f.docx && (r.after.minDocx ?? 100) >= 94 ? '🏆' : '✅'}</span><div>${r.ats ? `Prefers <b>${esc(r.ats.prefers || 'docx').toUpperCase()}</b> for ${esc(r.ats.name || '')}. ` : ''}Upload the DOCX unless the portal asks for PDF.</div></div>
      <h3>How it was tested</h3><ul><li>Your original and new files were re-extracted and scored against 15 ATS reading behaviours.</li><li>Text-layer outputs verified with independent parsers (pdftotext, pdfminer, python-docx).</li><li>Every rewritten bullet was checked: no new skills or numbers unless you confirmed them.</li></ul>
      <details><summary>Report preview</summary><pre style="white-space:pre-wrap" class="mono">${esc((r.reportText || '').slice(0, 6000))}</pre></details>`;
    el.querySelectorAll('[data-k]').forEach((b) => b.onclick = () => { const p = f[b.dataset.k]; novrant.mode === 'desktop' ? novrant.saveAs(p, p.split(/[\\/]/).pop()).then((x) => x && toast('Saved')) : novrant.saveAs(p, p.split('/').pop()); });
    const of = $('#of'); if (of) of.onclick = () => novrant.openFolder(f.docx || f.pdf); $('#cp').onclick = async () => { await novrant.copy(r.reportText || ''); toast('Report copied — paste it into Novrant chat'); };
  },
};
(async () => { try { const s = await novrant.getSettings(); S.apiKey = s.apiKey || ''; S.model = s.model || S.model; } catch { } renderRail(); VIEWS[0](); })();
