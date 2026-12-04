(function () {
  'use strict';
  const root = document.getElementById('root'); const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const money = (n) => '$' + Number(n).toLocaleString(undefined, { minimumFractionDigits: n % 1 ? 2 : 0, maximumFractionDigits: 2 });
  const kpi = (l, v, s) => `<div class="kpi"><small>${l}</small><b>${v}</b><i>${s || '&nbsp;'}</i></div>`;
  const bars = (a, cls) => { const m = Math.max(1, ...a.map((x) => x.n)); return `<div class="bars ${cls || ''}">${a.map((x) => `<div title="${x.day}: ${x.n}" style="height:${Math.max(2, x.n / m * 100)}%"></div>`).join('')}</div><div class="axis"><span>${a[0].day.slice(5)}</span><span>total ${a.reduce((s, x) => s + x.n, 0)}</span><span>${a[a.length - 1].day.slice(5)}</span></div>`; };
  const list = (a) => { const m = Math.max(1, ...a.map((x) => x.count)); return a.length ? a.map((x) => `<div class="row"><span title="${esc(x.name)}">${esc(x.name)}</span><span class="t"><div style="width:${x.count / m * 100}%"></div></span><em>${x.count}</em></div>`).join('') : '<span class="muted">No data yet</span>'; };
  async function load() {
    let r; try { r = await fetch('/api/admin/stats', { credentials: 'same-origin', cache: 'no-store' }); } catch (e) { root.innerHTML = '<div class="err">Could not reach the server.</div>'; return; }
    if (r.status === 401) { root.innerHTML = '<div class="err">Please sign in first. <a href="/">Open the app and sign in</a>, then come back to this page.</div>'; return; }
    if (r.status === 404) { root.innerHTML = '<div class="err">This account is not an administrator.</div>'; return; }
    if (!r.ok) { root.innerHTML = '<div class="err">Something went wrong. Try again.</div>'; return; }
    const d = await r.json(), t = d.totals; document.getElementById('when').textContent = 'Updated ' + new Date(d.generatedAt).toLocaleTimeString();
    const f0 = Math.max(1, d.funnel[0].n);
    root.innerHTML = `<div class="kpis">${kpi('Revenue', money(t.revenueUsd) + (t.revenueInr ? ' + ₹' + Number(t.revenueInr).toLocaleString('en-IN') : ''), `${t.paid} active · ${t.upiCustomers || 0} via UPI · ${t.expiringSoon || 0} expiring in 30 days`)}${kpi('Users', t.users, `${t.signups24h} today · ${t.signups7d} this week`)}${kpi('Paid conversion', t.conversionPct + '%', `of verified · ${t.trialToPaidPct}% of users who ran an analysis`)}${kpi('Analyses', t.analyses, `${t.analyses7d} this week · ${t.failureRatePct}% failed`)}</div>
    <div class="kpis" style="margin-top:14px">${kpi('Active (7 days)', t.activeUsers7d, 'users who ran something')}${kpi('Paid this week', t.paid7d, '')}${kpi('Look changes', t.lookChanges, 'template / country re-renders')}${kpi('Avg ATS read-quality', d.quality.avgAtsReadQuality == null ? '–' : d.quality.avgAtsReadQuality, `avg readiness ${d.quality.avgReadiness == null ? '–' : d.quality.avgReadiness} · photo on ${d.quality.withPhotoPct}%`)}</div>
    <h2>Funnel</h2><div class="card">${d.funnel.map((x) => `<div class="row"><span>${x.step}</span><span class="t"><div style="width:${x.n / f0 * 100}%"></div></span><em>${x.n}</em></div>`).join('')}</div>
    <h2>Last ${d.windowDays} days</h2><div class="grid2"><div class="card"><h3>Signups per day</h3>${bars(d.signupsByDay)}</div><div class="card"><h3>Analyses per day</h3>${bars(d.analysesByDay, 'mint')}</div></div>
    <div class="card" style="margin-top:14px"><h3>Payments per day</h3>${bars(d.paymentsByDay, 'coral')}</div>
    <h2>What people use</h2><div class="grid2"><div class="card"><h3>Top templates</h3>${list(d.topTemplates)}</div><div class="card"><h3>Top country formats</h3>${list(d.topCountries)}</div><div class="card"><h3>Target companies</h3>${list(d.topCompanies)}</div><div class="card"><h3>ATS systems detected</h3>${list(d.topAts)}</div></div>
    <h2>Latest signups</h2><div class="card"><table><tr><th>Email</th><th>Name</th><th>Via</th><th>Status</th><th>Signed up</th></tr>${d.recentUsers.map((u) => `<tr><td>${esc(u.email)}</td><td>${esc(u.name)}</td><td>${u.via}${u.verified ? '' : ' (unverified)'}</td><td><span class="tag ${u.status.split(' ')[0]}">${u.status}</span></td><td>${new Date(u.signedUp).toLocaleString()}</td></tr>`).join('')}</table></div>
    <div id="upiBox"></div><p class="muted" style="margin-top:18px">${esc(d.note)}</p>`;
    loadUpi();
  }
  async function loadUpi() {
    const box = document.getElementById('upiBox'); if (!box) return; let r; try { r = await fetch('/api/admin/upi', { credentials: 'same-origin', cache: 'no-store' }); } catch { return; } if (!r.ok) return; const d = await r.json(); if (!d.enabled) { box.innerHTML = '<h2>UPI payments</h2><div class="card muted">UPI is not switched on. Set UPI_ID on the server to enable it.</div>'; return; }
    const pend = d.requests.filter((x) => x.status === 'pending').length;
    box.innerHTML = `<h2>UPI payments ${pend ? `<span class="pill">${pend} waiting</span>` : ''}</h2><div class="card"><p class="muted">Open your bank / UPI app, find the payment with the same UTR and amount, then approve. Approving unlocks that account. UPI ID: ${esc(d.upiId)}</p>${d.requests.length ? `<table><tr><th>Email</th><th>Name on payment</th><th>UTR</th><th>₹</th><th>Status</th><th>Submitted</th><th></th></tr>${d.requests.map((x) => `<tr><td>${esc(x.email)}</td><td>${esc(x.payer)}</td><td>${esc(x.utr)}</td><td>${esc(x.amountInr)}</td><td>${esc(x.status)}</td><td>${new Date(x.createdAt).toLocaleString()}</td><td>${x.status === 'pending' ? `<button class="btn" data-a="approve" data-id="${esc(x.id)}">Approve</button> <button class="btn ghost" data-a="reject" data-id="${esc(x.id)}">Reject</button>` : ''}</td></tr>`).join('')}</table>` : '<p class="muted">No UPI payments yet.</p>'}</div>`;
    box.querySelectorAll('button[data-id]').forEach((b) => b.addEventListener('click', async () => { if (b.dataset.a === 'approve' && !confirm('Approve only if you can see this exact payment in your bank / UPI app. Continue?')) return; b.disabled = true; try { await fetch('/api/admin/upi/decide', { method: 'POST', credentials: 'same-origin', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ id: b.dataset.id, action: b.dataset.a }) }); } catch {} loadUpi(); }));
  }

  document.getElementById('rf').onclick = load; load();
})();
