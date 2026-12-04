(function () {
  'use strict';
  const root = document.getElementById('root'); const q = new URLSearchParams(location.search); const tok = { id: q.get('id') || '', exp: q.get('exp') || '', sig: q.get('sig') || '' };
  const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const bad = (m) => { root.innerHTML = `<div class="err">${esc(m)}</div>`; };
  async function show() {
    let r; try { r = await fetch('/api/upi/review?' + new URLSearchParams(tok), { cache: 'no-store' }); } catch { return bad('Could not reach the server.'); }
    if (!r.ok) return bad((await r.json().catch(() => ({}))).error || 'This link is invalid or has expired.');
    const d = await r.json();
    const row = (k, v) => `<tr><th style="text-align:left;width:42%">${k}</th><td><b>${esc(v || '-')}</b></td></tr>`;
    root.innerHTML = `<div class="card"><h2 style="margin-top:0">Did this payment reach your bank account?</h2><table>${row('Name on payment', d.payer)}${row('Account name', d.name)}${row('Account email', d.email)}${row('UTR', d.utr)}${row('Amount', '₹' + d.amountInr)}${row('Submitted', new Date(d.createdAt).toLocaleString())}</table>
      ${d.status === 'pending' ? '<p class="muted">Open your bank / UPI app first and look for this exact UTR and amount. Approving gives this account full access for 1 year.</p><p><button class="btn" id="yes">Yes, I received it: approve</button> <button class="btn ghost" id="no">No: reject</button></p><div id="m"></div>' : `<p><b>Already ${esc(d.status)}.</b> Nothing more to do.</p>`}</div>`;
    const go = async (action) => { document.querySelectorAll('button').forEach((b) => { b.disabled = true; }); let x; try { x = await fetch('/api/upi/review', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ ...tok, action }) }); } catch { return bad('Could not reach the server.'); } const j = await x.json().catch(() => ({})); root.innerHTML = x.ok ? `<div class="card"><h2 style="margin-top:0">${j.status === 'approved' ? 'Approved' : 'Rejected'}</h2><p>${j.status === 'approved' ? 'The customer now has access for 1 year and has been emailed.' : 'The customer was told it could not be matched.'}</p></div>` : `<div class="err">${esc(j.error || 'Something went wrong.')}</div>`; };
    const y = document.getElementById('yes'); if (y) { y.onclick = () => go('approve'); document.getElementById('no').onclick = () => go('reject'); }
  }
  show();
})();
