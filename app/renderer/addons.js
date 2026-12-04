/* Add-on pack UI: cover letter, LinkedIn optimizer, re-test, placement-cell batch. Loaded after app.js (shares its globals). */
(function () {
  'use strict';
  const has = () => !!(S.user && S.user.addons);
  const runName = () => { const f = S.result && S.result.files ? Object.values(S.result.files)[0] : ''; return typeof f === 'string' && f.includes('/') ? f.split('/')[0] : ''; };
  const b64 = (file) => new Promise((ok, no) => { const r = new FileReader(); r.onload = () => ok(String(r.result).split(',')[1]); r.onerror = no; r.readAsDataURL(file); });
  const copy = (t, btn) => { navigator.clipboard.writeText(t).then(() => { const o = btn.textContent; btn.textContent = 'Copied'; setTimeout(() => (btn.textContent = o), 1200); }); };
  const err = (el, e) => { el.innerHTML = `<div class="err">${esc(e.message)}</div>`; };
  const offer = () => `<div class="callout info"><span class="ic">✨</span><div><b>Optional add-on pack · ₹400 for a year</b><br>Cover letter from your rebuilt resume, LinkedIn optimizer, and unlimited re-tests on all 15 ATS models. Full access plus the pack is ₹2,599 together. You do not need it to use ATS Studio.</div></div><div class="actions"><span></span><button class="btn go" id="addOffer">${S.user && S.user.paid ? 'Add the pack for ₹400' : 'Get access + pack for ₹2,599'}</button></div>`;
  function bindOffer() { const b = $('#addOffer'); if (b) b.onclick = () => { window.UPI_KIND = S.user && S.user.paid ? 'addon' : 'bundle'; paywallView('The add-on pack is optional. Pay by UPI and we unlock it after we verify the payment.'); }; }

  function coverCard() {
    const run = runName();
    return `<div class="item"><h4>Cover letter</h4><p><small>Written only from your rebuilt resume. It never adds skills or numbers you do not have.</small></p>${run ? `<div class="actions"><select id="clTone" aria-label="Tone"><option value="direct">Direct</option><option value="warm">Warm</option><option value="formal">Formal</option></select><button class="btn go" id="clGo">Write my cover letter</button></div>` : '<p><small>Run an analysis first (it takes a few minutes), then come back here.</small></p>'}<div id="clOut"></div></div>`;
  }
  function liCard() {
    return `<div class="item"><h4>LinkedIn optimizer</h4><p><small>Paste text from your profile. We do not log in to LinkedIn or post anything for you.</small></p>
      <input id="liRole" maxlength="120" placeholder="Role you are aiming for" value="${esc(S.role || '')}" aria-label="Target role"><input id="liHead" maxlength="400" placeholder="Current headline" aria-label="Headline">
      <textarea id="liAbout" rows="5" maxlength="4000" placeholder="About section" aria-label="About"></textarea><textarea id="liExp" rows="5" maxlength="8000" placeholder="Experience text (roles and bullets)" aria-label="Experience"></textarea>
      <div class="actions"><span></span><button class="btn go" id="liGo">Check and improve my profile</button></div><div id="liOut"></div></div>`;
  }
  function retestCard() {
    return `<div class="item"><h4>Re-test an edited resume</h4><p><small>Upload a new version and see how all 15 ATS reading models read it. No limit on edits; up to 60 tests a day.</small></p><input type="file" id="rtFile" accept=".pdf,.docx,.txt" aria-label="Resume file"><div id="rtOut"></div></div>`;
  }
  function collegeCard() {
    return `<details class="item"><summary><b>Placement cell batch report</b></summary><p><small>For coordinators set up by Novrant. Up to 25 resumes against one role. Nothing is stored.</small></p>
      <input id="cbRole" maxlength="120" placeholder="Role" aria-label="Role"><textarea id="cbJd" rows="4" placeholder="Paste the job description" aria-label="Job description"></textarea><input type="file" id="cbFiles" multiple accept=".pdf,.docx,.txt" aria-label="Resumes">
      <div class="actions"><span></span><button class="btn ghost" id="cbGo">Build the class report</button></div><div id="cbOut"></div></details>`;
  }

  function view() {
    stage.innerHTML = `<section class="card"><span class="eyebrow">Add-on pack</span><h1>Extra tools</h1>${has() ? '' : offer()}<div ${has() ? '' : 'style="opacity:.55;pointer-events:none" aria-disabled="true"'}>${coverCard()}${liCard()}${retestCard()}</div>${collegeCard()}<div class="actions"><button class="btn ghost" id="addBack">← Back</button><span></span></div></section>`;
    bindOffer(); $('#addBack').onclick = () => { if (S.result) { S.step = 5; renderRail(); VIEWS[5](); } else { go(S.step || 0); } }; bindTools();
  }
  window.openAddons = view;

  function bindTools() {
    const cl = $('#clGo'); if (cl) cl.onclick = async () => { cl.disabled = true; $('#clOut').innerHTML = '<p>Writing…</p>'; try { const r = await api('addon/coverletter', { run: runName(), company: S.company, role: S.role, jd: S.jd, tone: $('#clTone').value }); $('#clOut').innerHTML = `<h4>${esc(r.subject)}</h4><pre class="mono" style="white-space:pre-wrap">${esc(r.letter)}</pre><div class="actions"><span></span><button class="btn ghost" id="clCp">Copy</button></div><p><small>Read it once and make it yours before you send it.</small></p>`; $('#clCp').onclick = (e) => copy(r.letter, e.target); } catch (e) { err($('#clOut'), e); } cl.disabled = false; };
    $('#liGo').onclick = async (ev) => { const b = ev.target; b.disabled = true; $('#liOut').innerHTML = '<p>Checking…</p>'; try {
      const r = await api('addon/linkedin', { role: $('#liRole').value, headline: $('#liHead').value, about: $('#liAbout').value, experience: $('#liExp').value, jd: S.jd, run: runName() || undefined });
      const rw = r.rewrite; $('#liOut').innerHTML = `${(r.checks || []).map((c) => `<div class="callout ${c.level === 'fix' ? 'warn' : 'info'}"><div>${esc(c.msg)}</div></div>`).join('')}<p><small>Skills the role asks for that your text already shows: ${esc((r.found || []).join(', ') || 'none yet')}. Not shown yet: ${esc((r.missing || []).join(', ') || 'none')}. Add one only if it is true for you.</small></p>${rw ? `<h4>Headline options</h4>${rw.headlines.map((h, i) => `<p>${esc(h)} <button class="btn ghost" data-cp="h${i}">Copy</button></p>`).join('')}<h4>About</h4><pre class="mono" style="white-space:pre-wrap">${esc(rw.about)}</pre><button class="btn ghost" id="liCpA">Copy About</button>${rw.experienceTips.length ? `<h4>Experience tips</h4><ul>${rw.experienceTips.map((t) => `<li>${esc(t)}</li>`).join('')}</ul>` : ''}${rw.gaps.length ? `<p><small>Only if true for you: ${esc(rw.gaps.join(', '))}</small></p>` : ''}` : '<p><small>Rewrite suggestions are unavailable right now.</small></p>'}`;
      if (rw) { document.querySelectorAll('[data-cp]').forEach((x) => (x.onclick = () => copy(rw.headlines[Number(x.dataset.cp.slice(1))], x))); $('#liCpA').onclick = (e) => copy(rw.about, e.target); } } catch (e) { err($('#liOut'), e); } b.disabled = false; };
    $('#rtFile').onchange = async (ev) => { const f = ev.target.files[0]; if (!f) return; $('#rtOut').innerHTML = '<p>Testing…</p>'; try { const r = await api('addon/retest', { fileName: f.name, fileB64: await b64(f) }); if (!r.ok) return ($('#rtOut').innerHTML = `<div class="err">${esc(r.msg)}</div>`);
      $('#rtOut').innerHTML = `<p><b>Lowest ${r.min}</b> · average ${r.avg} · ${r.below90} of ${r.scores.length} models below 90</p>${r.hiddenText.length ? '<div class="err">Hidden or tiny text found. Remove it: it can get you rejected.</div>' : ''}<table class="heat"><tr><th>ATS reading model</th><th>Score</th></tr>${r.scores.map((s) => `<tr><td>${esc(s.name)}</td><td>${s.score}</td></tr>`).join('')}</table>`; } catch (e) { err($('#rtOut'), e); } };
    $('#cbGo').onclick = async (ev) => { const b = ev.target; const files = [...$('#cbFiles').files].slice(0, 25); b.disabled = true; $('#cbOut').innerHTML = '<p>Reading…</p>'; try {
      const r = await api('college/batch', { role: $('#cbRole').value, jd: $('#cbJd').value, files: await Promise.all(files.map(async (f) => ({ fileName: f.name, fileB64: await b64(f) }))) }); const s = r.summary;
      $('#cbOut').innerHTML = `<p><b>${s.students}</b> resumes · average readability <b>${s.avgReadable}</b> · average role match <b>${s.avgMatch}</b> · ${s.below80} below 80 on some ATS · ${s.withRedFlags} with red flags · ${s.unreadable} unreadable</p><div class="actions"><span></span><button class="btn ghost" id="cbCsv">Download CSV</button></div>`;
      $('#cbCsv').onclick = () => { const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([r.csv], { type: 'text/csv' })); a.download = 'class-report.csv'; a.click(); }; } catch (e) { err($('#cbOut'), e.status === 404 ? new Error('This account is not set up as a placement coordinator. Contact Novrant.') : e); } b.disabled = false; };
  }

  // results-page tab
  TABS.addons = (r, el) => { el.innerHTML = has() ? '<p>Your add-on pack is active.</p><div class="actions"><span></span><button class="btn go" id="addOpen">Open the add-on tools</button></div>' : offer() + '<div class="actions"><span></span><button class="btn ghost" id="addOpen">See the tools</button></div>'; bindOffer(); $('#addOpen').onclick = view; };
  // account chip: a quiet link to the pack
  const baseAcct = renderAcct; renderAcct = function () { baseAcct(); const a = $('#acct .acct'); if (a && S.user) { const b = document.createElement('button'); b.className = 'btn ghost'; b.type = 'button'; b.textContent = has() ? 'Add-on tools' : 'Add-on pack'; b.onclick = view; a.appendChild(b); } };
  // job description sent by the Novrant Chrome extension (#jd=base64url JSON). Public text only; the fragment never reaches the server.
  try { const m = /[#&]jd=([A-Za-z0-9_-]+)/.exec(location.hash); if (m) { const j = JSON.parse(decodeURIComponent(escape(atob(m[1].replace(/-/g, '+').replace(/_/g, '/'))))); S.jd = String(j.j || '').slice(0, 30000); S.role = String(j.t || '').slice(0, 120); S.company = String(j.c || '').slice(0, 120); history.replaceState({}, '', location.pathname + location.search); } } catch { /* ignore a bad fragment */ }
})();
