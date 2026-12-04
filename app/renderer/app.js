'use strict';
const $ = (s, r = document) => r.querySelector(s);
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const STEPS = [['Resume', 'Upload your file'], ['Target', 'Company & role'], ['Job description', 'Paste the posting'], ['Design', 'Template & country'], ['Analyse', 'Gaps, ATS, rebuild'], ['Results', 'Scores & files']];
const S = { step: 0, file: null, peek: null, company: '', role: '', applyUrl: '', jd: '', ats: null, apiKey: '', model: 'claude-sonnet-5-5', facts: { linkedin: '', locationLine: '', workRights: '' }, positioning: { keepProjects: 3, founderAsExperience: false }, result: null, tab: 'overview', confirmed: [], template: 'classic-slate', country: 'standard', photo: '', personal: {}, rerender: false, cat: null };
const stage = $('#stage');
const AUTH = novrant.mode === 'web';
S.cfg = { googleClientId: '', priceUsd: 24.99, serverKey: false, paymentsEnabled: true, emailSignup: true }; S.user = null;
const api = (p, body) => fetch('/api/' + p, { method: body === undefined ? 'GET' : 'POST', headers: { 'content-type': 'application/json' }, body: body === undefined ? undefined : JSON.stringify(body), credentials: 'same-origin' })
  .then(async (r) => { const j = await r.json().catch(() => ({})); if (!r.ok) throw Object.assign(new Error(j.error || 'Something went wrong. Please try again.'), { status: r.status, data: j }); return j; });
const price = () => '$' + Number(S.cfg.priceUsd).toFixed(2);
const daysLeft = (u) => (u && u.paid && u.paidUntil ? Math.max(0, Math.ceil((u.paidUntil - Date.now()) / 86400000)) : null);
function renderAcct() {
  const el = $('#acct'); if (!el) return; if (!AUTH || !S.user) { el.innerHTML = ''; return; }
  const u = S.user; el.innerHTML = `<div class="acct"><div class="who" title="${esc(u.email)}">${esc(u.name || u.email)}</div><span class="chip ${u.paid ? (daysLeft(u) !== null && daysLeft(u) <= 30 ? 'amber' : 'mint') : u.trialAvailable ? 'amber' : 'coral'}">${u.paid ? 'Full access' + (daysLeft(u) !== null ? ` · ${daysLeft(u)} day${daysLeft(u) === 1 ? '' : 's'} left` : '') : u.trialAvailable ? '1 free analysis left' : 'Free analysis used'}</span>${!u.paid && !u.trialAvailable ? `<button class="link" id="upg">Unlock ${price()}</button>` : ''}${u.isAdmin ? '<a class="link" href="/admin" target="_blank" rel="noopener">Admin dashboard ↗</a>' : ''}<button class="link" id="so">Sign out</button></div>`;
  $('#so').onclick = async () => { try { await api('auth/logout', {}); } catch {} S.user = null; S.result = null; S.file = null; S.peek = null; S.step = 0; renderAcct(); renderRail(); loginView(); };
  const up = $('#upg'); if (up) up.onclick = () => paywallView();
}

function renderRail() {
  $('#steps').innerHTML = STEPS.map((s, i) => `<li class="${i === S.step ? 'on' : i < S.step ? 'done' : ''}" data-i="${i}"><span class="dot">${i < S.step ? '✓' : i + 1}</span><span><b>${s[0]}</b><small>${s[1]}</small></span></li>`).join('');
  $('#meter-bar').style.width = ((S.step + 1) / STEPS.length * 100) + '%'; $('#meter-txt').textContent = `Step ${S.step + 1} of ${STEPS.length}`;
  document.querySelectorAll('#steps li.done').forEach((li) => li.onclick = () => { if (S.step < 4 || S.step === 5) go(+li.dataset.i); });
}
const rail = document.querySelector('.rail'), mb = document.getElementById('menuBtn');
if (mb) { mb.onclick = () => { const o = rail.classList.toggle('open'); mb.setAttribute('aria-expanded', o ? 'true' : 'false'); mb.textContent = o ? '✕' : '☰'; }; stage.addEventListener('click', () => { if (rail.classList.contains('open')) { rail.classList.remove('open'); mb.setAttribute('aria-expanded', 'false'); mb.textContent = '☰'; } }); }
const trialSpent = () => AUTH && S.user && !S.user.paid && !S.user.trialAvailable;
// Gate: signed-out users must log in; once the free analysis is used, every step before the results asks for payment first.
const go = (i) => { if (AUTH && !S.user) return loginView(); if (i <= 4 && trialSpent() && !(i === 3 && S.rerender)) { S.step = 0; renderRail(); return paywallView(); } S.step = i; renderRail(); VIEWS[i](); stage.scrollTop = 0; };
const openDesign = () => { S.rerender = true; S.step = 3; renderRail(); VIEWS[3](); stage.scrollTop = 0; };
function thumb(t) {
  const a = t.accent, ti = t.tint, ink = '#2a2a2a', g = '#cfd1dc', L = t.layout, cen = L === 'centered' || L === 'executive'; const nameCol = ['modern', 'banner', 'centered', 'compact', 'tinted', 'elegant'].includes(L) ? a : ink;
  let s = `<svg viewBox="0 0 100 130" xmlns="http://www.w3.org/2000/svg" aria-hidden="true"><rect width="100" height="130" rx="4" fill="#fff"/>`;
  if (L === 'banner') s += `<rect x="5" y="5" width="90" height="24" fill="${ti}"/>`;
  s += `<rect x="${cen ? 28 : 12}" y="12" width="44" height="5" rx="1.5" fill="${nameCol}"/><rect x="${cen ? 22 : 12}" y="21" width="${cen ? 56 : 58}" height="2.2" rx="1" fill="${g}"/>`;
  let y = L === 'compact' ? 33 : 37; const step = L === 'compact' ? 30 : 31;
  for (let i = 0; i < 3; i++) {
    const hx = L === 'centered' ? 38 : 12; const hc = ['classic', 'tinted'].includes(L) ? ink : a;
    if (L === 'tinted') s += `<rect x="10" y="${y - 3}" width="80" height="8" fill="${ti}"/>`;
    if (L === 'sidebar') s += `<rect x="8" y="${y - 2}" width="2.2" height="7" fill="${a}"/>`;
    s += `<rect x="${hx + (L === 'sidebar' ? 2 : 0)}" y="${y}" width="24" height="3.4" rx="1" fill="${hc}"/>`;
    const ly = y + 6.5; if (L === 'classic' || L === 'banner' || L === 'compact' || L === 'centered') s += `<rect x="12" y="${ly}" width="76" height="0.7" fill="${L === 'classic' ? '#777' : a}" opacity="${L === 'classic' ? 0.7 : 0.55}"/>`;
    if (L === 'modern') s += `<rect x="12" y="${ly}" width="76" height="1.6" fill="${a}"/>`;
    if (L === 'executive') s += `<rect x="12" y="${ly}" width="76" height="0.6" fill="${a}"/><rect x="12" y="${ly + 1.8}" width="76" height="0.6" fill="${a}"/>`;
    if (L === 'elegant') s += `<line x1="12" y1="${ly + 0.4}" x2="88" y2="${ly + 0.4}" stroke="${a}" stroke-width="0.8" stroke-dasharray="1 1.6"/>`;
    for (let k = 0; k < 3; k++) s += `<rect x="12" y="${y + 11 + k * 4.6}" width="${[76, 70, 52][k]}" height="1.9" rx="0.9" fill="${g}"/>`;
    y += step;
  }
  return s + '</svg>';
}
const cropPhoto = (file) => new Promise((res, rej) => {
  if (!/^image\/(jpeg|png)$/.test(file.type)) return rej(new Error('Please choose a JPG or PNG photo.')); if (file.size > 12 * 1024 * 1024) return rej(new Error('That photo is too large. Choose one under 12 MB.'));
  const img = new Image(); const url = URL.createObjectURL(file);
  img.onload = () => { URL.revokeObjectURL(url); const W = 360, H = 480, c = document.createElement('canvas'); c.width = W; c.height = H; const x = c.getContext('2d'); x.fillStyle = '#fff'; x.fillRect(0, 0, W, H);
    const r = Math.max(W / img.naturalWidth, H / img.naturalHeight), sw = W / r, sh = H / r, sx = (img.naturalWidth - sw) / 2, sy = (img.naturalHeight - sh) * 0.2; x.drawImage(img, sx, sy, sw, sh, 0, 0, W, H); const d = c.toDataURL('image/jpeg', 0.86); d.length < 900000 ? res(d) : rej(new Error('That photo is too detailed. Try a smaller one.')); };
  img.onerror = () => { URL.revokeObjectURL(url); rej(new Error('That photo could not be read.')); }; img.src = url; });
function toast(m) { const t = document.createElement('div'); t.className = 'toast'; t.textContent = m; document.body.appendChild(t); setTimeout(() => t.remove(), 2600); }
function confetti() { const c = $('#confetti'); const cols = ['#ffb020', '#ff6b6b', '#18c29c', '#7c5cff', '#38bdf8', '#ff5fa2']; for (let i = 0; i < 70; i++) { const e = document.createElement('i'); e.style.left = Math.random() * 100 + 'vw'; e.style.background = cols[i % cols.length]; e.style.animationDuration = 1.8 + Math.random() * 1.8 + 's'; e.style.animationDelay = Math.random() * .5 + 's'; c.appendChild(e); setTimeout(() => e.remove(), 4500); } }
const col = (v) => v >= 85 ? 'var(--good)' : v >= 65 ? 'var(--warn)' : 'var(--bad)';
const ring = (v, label) => `<div class="ring" style="--v:${Math.round(v)};--c:${col(v)}"><span>${Math.round(v)}</span><small>${label}</small></div>`;
const b64 = (f) => new Promise((res, rej) => { const r = new FileReader(); r.onload = () => res(String(r.result).split(',')[1]); r.onerror = rej; r.readAsDataURL(f); });

async function setFile(name, data) {
  S.file = { name, b64: data }; S.peek = null; VIEWS[0]();
  try { S.peek = await novrant.peek({ fileName: name, fileB64: data }); } catch (e) { if (e.status === 402) return paywallView(e.message); if (e.status === 401) { S.user = null; renderAcct(); return loginView('Please sign in to continue.'); } S.peek = { ok: false, msg: e.message }; }
  VIEWS[0]();
}

function loadGoogle(cb) { if (window.google && google.accounts) return cb(); const s = document.createElement('script'); s.src = 'https://accounts.google.com/gsi/client'; s.async = true; s.onload = cb; document.head.appendChild(s); }
function afterAuth(user) { S.user = user; renderAcct(); renderRail(); go(0); }
function loginView(note) {
  const inApp = /Electron/i.test(navigator.userAgent); const g = S.cfg.googleClientId && !inApp;
  stage.innerHTML = `<section class="card auth"><span class="eyebrow">Welcome</span><h1>Sign in to get started</h1><p class="sub">Your first analysis is free. After that, full access is ${price()}.</p>
    ${note ? `<div class="callout info"><span class="ic">ℹ️</span><div>${esc(note)}</div></div>` : ''}
    ${g ? '<div id="gbtn" class="gwrap"></div><div class="or"><span>or use your email</span></div>' : (S.cfg.googleClientId && inApp ? '<div class="callout info"><span class="ic">ℹ️</span><div>Google sign-in is not available inside the desktop window. Use email below, or open this app in your browser.</div></div>' : '')}
    <div class="tabs" id="amode"><button class="tab on" data-m="signup">Create account</button><button class="tab" data-m="login">Sign in</button></div><div id="aform"></div><div id="amsg"></div>
    <p class="tiny" style="color:var(--mut);margin-top:18px">By continuing you agree that your resume is processed on our server to produce your results, and deleted within 24 hours.</p></section>`;
  const msg = (t, bad = true) => { $('#amsg').innerHTML = t ? `<div class="${bad ? 'err' : 'callout ok'}">${esc(t)}</div>` : ''; };
  const busy = (b, on) => { b.disabled = on; b.dataset.t = b.dataset.t || b.textContent; b.textContent = on ? 'Please wait…' : b.dataset.t; };
  let mode = 'signup'; const form = $('#aform');
  const sw = (m) => { mode = m; document.querySelectorAll('#amode .tab').forEach((t) => t.classList.toggle('on', t.dataset.m === m)); msg(''); m === 'signup' ? signupForm() : loginForm(); };
  document.querySelectorAll('#amode .tab').forEach((t) => t.onclick = () => sw(t.dataset.m));
  function signupForm() {
    form.innerHTML = `<label>Name <small>(optional)</small></label><input type="text" id="nm" autocomplete="name"><label>Email</label><input type="text" id="em" autocomplete="email" inputmode="email"><label>Password <small>(10+ characters, with a number or symbol)</small></label><input type="password" id="pw" autocomplete="new-password"><div class="actions"><span></span><button class="btn" id="go">Email me a code →</button></div>`;
    $('#go').onclick = async () => { const b = $('#go'); busy(b, true); msg(''); try { await api('auth/signup', { email: $('#em').value, password: $('#pw').value, name: $('#nm').value }); codeStep($('#em').value, 'verify'); } catch (e) { msg(e.message); } busy(b, false); };
  }
  function codeStep(email, kind) {
    const reset = kind === 'reset';
    form.innerHTML = `<div class="callout ok"><span class="ic">✉️</span><div>If that address can receive mail, we sent a 6-digit code to <b>${esc(email)}</b>. It expires in 10 minutes.</div></div><label>6-digit code</label><input type="text" id="cd" inputmode="numeric" autocomplete="one-time-code" maxlength="6" class="code" placeholder="••••••">${reset ? '<label>New password</label><input type="password" id="np" autocomplete="new-password">' : ''}<div class="actions"><button class="btn ghost" id="rs">Resend code</button><button class="btn" id="go">${reset ? 'Set new password' : 'Verify & continue'}</button></div>`;
    $('#cd').focus(); $('#cd').oninput = (e) => { e.target.value = e.target.value.replace(/\D/g, '').slice(0, 6); };
    $('#go').onclick = async () => { const b = $('#go'); busy(b, true); msg(''); try { if (reset) { await api('auth/reset', { email, code: $('#cd').value, password: $('#np').value }); sw('login'); msg('Password updated. Sign in with your new password.', false); } else { const r = await api('auth/verify', { email, code: $('#cd').value }); afterAuth(r.user); return; } } catch (e) { msg(e.message); } busy(b, false); };
    $('#rs').onclick = async () => { msg(''); try { if (reset) await api('auth/forgot', { email }); else { msg('To resend, go back and press "Email me a code" again.', true); return; } msg('New code sent.', false); } catch (e) { msg(e.message); } };
  }
  function loginForm() {
    form.innerHTML = `<label>Email</label><input type="text" id="em" autocomplete="email" inputmode="email"><label>Password</label><input type="password" id="pw" autocomplete="current-password"><div class="actions"><button class="link" id="fg">Forgot password?</button><button class="btn" id="go">Sign in →</button></div>`;
    const submit = async () => { const b = $('#go'); busy(b, true); msg(''); try { const r = await api('auth/login', { email: $('#em').value, password: $('#pw').value }); afterAuth(r.user); return; } catch (e) { msg(e.message); } busy(b, false); };
    $('#go').onclick = submit; $('#pw').onkeydown = (e) => { if (e.key === 'Enter') submit(); };
    $('#fg').onclick = async () => { const email = $('#em').value; if (!email) return msg('Enter your email first.'); try { await api('auth/forgot', { email }); codeStep(email, 'reset'); } catch (e) { msg(e.message); } };
  }
  signupForm();
  if (g) loadGoogle(() => { google.accounts.id.initialize({ client_id: S.cfg.googleClientId, callback: async (resp) => { msg(''); try { const r = await api('auth/google', { credential: resp.credential }); afterAuth(r.user); } catch (e) { msg(e.message); } } }); google.accounts.id.renderButton($('#gbtn'), { theme: 'filled_blue', size: 'large', shape: 'pill', text: 'continue_with', width: 320 }); });
}
function paywallView(why) {
  const back = S.result; const stripeOn = !!S.cfg.paymentsEnabled, upiOn = !!S.cfg.upiEnabled, showCard = stripeOn || !upiOn;
  stage.innerHTML = `<section class="card paywall"><span class="eyebrow">${S.user && S.user.paid ? 'Full access' : 'Your free analysis is used'}</span><h1>Unlock full access</h1><p class="sub">${esc(why || 'You have used your one free analysis. Unlock to keep optimising resumes for every application.')}</p>
    ${showCard ? `<div class="price"><b>${price()}</b><span>USD · valid for 1 year</span></div>` : ''}
    <ul class="perks"><li>One payment, <b>1 year</b> of full access from the day you pay</li><li>Full analyses: ATS rebuild for any company, XYZ rewrite, bot scan, interview prep</li><li>All 50 templates, plus country formats (US, UK, India, Germany, France, UAE and more) with photo and personal details where the country expects them</li><li>Fair use: up to 20 analyses per day</li>${showCard ? '<li>Secure checkout by Stripe. We never see or store your card.</li>' : '<li>Pay with any UPI app. We only see the transaction reference you submit.</li>'}</ul>
    <div id="pmsg"></div><div class="actions">${back ? '<button class="btn ghost" id="bk">← Back to my results</button>' : '<span></span>'}${showCard ? `<button class="btn go" id="pay" ${stripeOn ? '' : 'disabled'}>Unlock for ${price()} →</button>` : ''}</div>${S.cfg.upiEnabled ? '<div id="upi" class="upi"></div>' : ''}</section>`;
  if (S.cfg.upiEnabled) upiBlock();
  if (back) $('#bk').onclick = () => { S.step = 5; renderRail(); VIEWS[5](); };
  if ($('#pay')) $('#pay').onclick = async () => { const b = $('#pay'); b.disabled = true; b.textContent = 'Opening secure checkout…'; try { const r = await api('billing/checkout', {}); location.href = r.url; } catch (e) { $('#pmsg').innerHTML = `<div class="err">${esc(e.message)}</div>`; b.disabled = false; b.textContent = `Unlock for ${price()} →`; } };
}
var UPI_KIND = 'plan'; window.UPI_KIND = UPI_KIND;
async function upiBlock() {
  const box = $('#upi'); if (!box) return; let d; try { d = await api('billing/upi?kind=' + encodeURIComponent(window.UPI_KIND || 'plan')); } catch { return; } if (!d || !d.enabled) { box.remove(); return; }
  const until = d.paidUntil ? new Date(d.paidUntil).toLocaleDateString(undefined, { day: 'numeric', month: 'long', year: 'numeric' }) : '';
  if (d.paid) { S.user = (await api('me')).user; renderAcct(); }
  if (d.paid && !d.canPay && d.kind !== 'addon') { box.innerHTML = `<div class="callout ok"><div><b>Your access is active${until ? ' until ' + esc(until) : ''}.</b> You can renew during the last 30 days.</div></div>${d.hasAddons ? '' : '<div class="actions"><span></span><button class="btn ghost" id="addonPick">Add the optional add-on pack (₹' + esc(d.prices.addon) + ')</button></div>'}`; const ap = $('#addonPick'); if (ap) ap.onclick = () => { window.UPI_KIND = 'addon'; upiBlock(); }; return; }
  const pick = d.prices ? `<div class="tabs" id="kindPick">${[['plan', 'Full access ₹' + d.prices.plan], ['bundle', 'Access + add-on pack ₹' + d.prices.bundle]].concat(d.paid ? [['addon', 'Add-on pack only ₹' + d.prices.addon]] : []).map((k) => `<button class="tab ${d.kind === k[0] ? 'on' : ''}" data-k="${k[0]}">${k[1]}</button>`).join('')}</div><p class="tiny">The add-on pack is optional: cover letter, LinkedIn optimizer, unlimited re-tests.</p>` : '';
  const safeLink = /^upi:\/\/pay\?/.test(d.link) ? d.link : '';
  const form = d.status === 'pending' ? '<div class="callout info"><span class="ic">⏳</span><div><b>Payment submitted.</b> We check it against our bank record and unlock your account, usually within a few hours. You will get an email when it is done.</div></div><div class="actions"><span></span><button class="btn ghost" id="upiRef">Check status</button></div>'
    : `${d.status === 'rejected' ? '<div class="err">We could not match your last payment. Check the reference and try again.</div>' : ''}
    <ol class="upisteps"><li>Pay <b>₹${esc(d.amountInr)}</b> to <b id="upiId">${esc(d.upiId)}</b> (${esc(d.payee)}). Add <b>${esc(d.ref)}</b> as the payment note.</li><li>Copy the <b>UTR / transaction reference</b> from your UPI app.</li><li>Enter your name and the UTR here:</li></ol>
    <div class="row-in stack"><input id="pname" autocomplete="name" maxlength="60" placeholder="Your name, as shown on the UPI payment" aria-label="Your name"><input id="utr" inputmode="text" autocomplete="off" maxlength="30" placeholder="12-digit UTR" aria-label="UTR reference"><button class="btn go" id="utrGo">Submit payment</button></div><div id="umsg"></div>`;
  const qrOk = /^data:image\/svg\+xml;base64,[A-Za-z0-9+\/=]+$/.test(d.qr || '');
  const qrBox = qrOk && d.status !== 'pending' ? `<figure class="upiqr"><img src="${d.qr}" width="188" height="188" alt="UPI QR code to pay ₹${esc(d.amountInr)} to ${esc(d.upiId)}"><figcaption>Scan with Google Pay, PhonePe, Paytm or any UPI app. The amount and note are filled in for you.</figcaption></figure>` : '';
  box.innerHTML = `<div class="or"><span>or pay with UPI (India)</span></div>${d.status === 'pending' ? '' : pick}<div class="upi-top"><b>₹${esc(d.amountInr)}</b><span>${d.paid ? 'renewal' : 'one-time'} · valid for 1 year</span>${safeLink ? `<a class="btn ghost" href="${esc(safeLink)}">Open my UPI app</a>` : ''}</div>${qrBox}${form}`;
  document.querySelectorAll('#kindPick .tab').forEach((b) => (b.onclick = () => { window.UPI_KIND = b.dataset.k; upiBlock(); }));
  const rf = $('#upiRef'); if (rf) rf.onclick = () => upiBlock();
  const go = $('#utrGo'); if (go) { if (S.user && S.user.name) $('#pname').value = S.user.name; go.onclick = async () => { go.disabled = true; try { await api('billing/upi/submit', { name: $('#pname').value, utr: $('#utr').value, kind: d.kind }); upiBlock(); } catch (e) { $('#umsg').innerHTML = `<div class="err">${esc(e.message)}</div>`; go.disabled = false; } }; }
}
async function confirmPayment() {
  history.replaceState({}, '', location.pathname);
  stage.innerHTML = `<section class="card"><span class="eyebrow">Payment</span><h1>Confirming your payment…</h1><p class="sub">This usually takes a few seconds.</p></section>`;
  for (let i = 0; i < 20; i++) { try { const m = await api('me'); if (m.user && m.user.paid) { S.user = m.user; renderAcct(); confetti(); go(0); return true; } } catch {} await new Promise((r) => setTimeout(r, 2000)); }
  stage.innerHTML = `<section class="card"><h1>Still waiting for confirmation</h1><p class="sub">If you completed the payment, access will appear within a minute. Refresh this page to check.</p></section>`; return true;
}

const VIEWS = [
  function upload() {
    const p = S.peek;
    stage.innerHTML = `<section class="card"><span class="eyebrow">Step 1 · Your resume</span><h1>Let's see how a robot reads you.</h1><p class="sub">Drop your resume. We'll check it against 15 different ATS reading behaviours before you spend a minute on tailoring.</p>
    <div class="drop" id="drop"><div class="big">📄</div><b>${S.file ? esc(S.file.name) : 'Drop a PDF, DOCX or TXT here'}</b><p>${S.file ? 'Click to choose a different file' : (AUTH ? 'or click to browse · processed on our server, deleted within 24 hours' : 'or click to browse · stays on your machine')}</p><input id="fi" type="file" accept=".pdf,.docx,.txt" hidden></div>
    ${S.file && !p ? '<p class="sub" style="margin-top:14px">⏳ Reading your file…</p>' : ''}
    ${p && !p.ok ? `<div class="err">${esc(p.msg)}</div>` : ''}
    ${p && p.ok ? `<div class="callout hook"><span class="ic">🔎</span><div><b>${p.unreadableBy > 0 ? `${p.unreadableBy} of ${p.total} ATS models would partly mis-read this file.` : `All ${p.total} ATS models read this file well.`}</b><br>Weakest: ${p.worst.map((w) => `${esc(w.name)} (${Math.round(w.score)}%)`).join(', ')}. We'll fix it in the rebuild.</div></div>
    <div>${[`👤 ${esc(p.name || 'name not found')}`, `💼 ${Number(p.roles) || 0} roles · ${Number(p.years) || 0} yrs`, `🧠 ${Number(p.skills) || 0} skills`, `🧪 ${Number(p.projects) || 0} projects`, `🎓 ${Number(p.education) || 0} education`, p.signals.columns ? '⚠ columns' : '', p.signals.tables ? '⚠ tables' : '', p.signals.textboxes ? '⚠ text boxes' : '', p.signals.headerContact ? '⚠ contact in header' : '', p.signals.hidden ? '⚠ hidden text' : ''].filter(Boolean).map((t) => `<span class="chip ${t.startsWith('⚠') ? 'coral' : 'mint'}">${t}</span>`).join('')}</div>` : ''}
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
    ${S.cfg.serverKey ? '' : `<details style="margin-top:12px" open><summary><b>Claude API key</b> <small>(needed for XYZ rewrite, recruiter review, interview prep)</small></summary><input type="password" id="ak" placeholder="sk-ant-…" value="${esc(S.apiKey)}" autocomplete="off"><p class="tiny" style="color:var(--mut)">${novrant.mode === 'desktop' ? 'Stored encrypted by your OS.' : 'Kept in memory for this tab only.'} Without a key you still get the deterministic ATS fix.</p></details>`}
    <div class="actions"><button class="btn ghost" id="back">← Back</button><button class="btn go" id="run">Next: choose a design →</button></div></section>`;
    const jp = async () => { S.jd = $('#jd').value; $('#run').disabled = S.jd.trim().length < 80; if (S.jd.trim().length < 80) { $('#jp').innerHTML = ''; return; } try { const r = await novrant.jdPreview({ jd: S.jd, role: S.role }); if (r.skills && r.skills.length) $('#jp').innerHTML = `<p class="sub" style="margin:12px 0 4px">Detected in the posting:</p>${r.skills.map((s) => `<span class="chip ${s.required ? 'coral' : ''}">${esc(s.name)}</span>`).join('')}`; } catch { } };
    $('#jd').addEventListener('input', jp); jp();
    const save = () => { S.jd = $('#jd').value; S.facts = { linkedin: $('#li').value.trim(), locationLine: $('#lo').value.trim(), workRights: $('#wr').value.trim() }; S.positioning = { keepProjects: +$('#kp').value, founderAsExperience: $('#fo').checked }; S.apiKey = $('#ak') ? $('#ak').value.trim() : ''; };
    $('#back').onclick = () => { save(); go(1); }; $('#run').onclick = () => { save(); if (!AUTH) novrant.setSettings({ apiKey: S.apiKey }); go(3); };
  },
  async function design() {
    const paid = !AUTH || !!(S.user && S.user.paid);
    if (!S.cat) { try { S.cat = await novrant.templates(); } catch (e) { stage.innerHTML = `<section class="card"><h1>Could not load the designs</h1><div class="err">${esc(e.message)}</div><div class="actions"><button class="btn ghost" id="b">← Back</button></div></section>`; $('#b').onclick = () => go(2); return; } }
    const cat = S.cat; const free = new Set(cat.freeTemplateIds); const cOf = (id) => cat.countries.find((c) => c.id === id) || cat.countries[0];
    if (!paid) { if (!free.has(S.template)) S.template = cat.defaultTemplate; S.country = 'standard'; }
    const PL = { dob: 'Date of birth', nationality: 'Nationality', maritalStatus: 'Marital status', address: 'Address (city, country)', visa: 'Work authorisation' };
    let view = paid ? 'all' : 'free';
    const draw = () => {
      const c = cOf(S.country); const list = cat.templates.filter((t) => view === 'all' || t.free);
      stage.innerHTML = `<section class="card"><span class="eyebrow">Step 4 · Design</span><h1>${S.rerender ? 'Change the look of your resume' : 'Pick how it looks.'}</h1>
      <p class="sub">Every design is single-column and text-only, so each one reads cleanly in an ATS. Colour and layout never change what the ATS sees.</p>
      ${paid ? '' : `<div class="callout hook"><span class="ic">🔓</span><div><b>Free: 5 templates and the standard format.</b> Full access (${price()}) unlocks all 50 templates and country formats (US, UK, India, Germany, France, UAE and more). <button class="link" id="unl">Unlock →</button></div></div>`}
      <label>Country format</label><select id="cty">${cat.countries.map((k) => `<option value="${k.id}" ${S.country === k.id ? 'selected' : ''} ${!paid && !k.free ? 'disabled' : ''}>${esc(k.name)}${!paid && !k.free ? '  (full access)' : ''}</option>`).join('')}</select>
      <p class="tiny cnote">${esc(c.note || '')}</p>
      <label>Template <small>· ${list.length} shown</small></label>
      <div class="tabs"><button class="tab ${view === 'free' ? 'on' : ''}" data-v="free">Free (${cat.templates.filter((t) => t.free).length})</button><button class="tab ${view === 'all' ? 'on' : ''}" data-v="all">All ${cat.templates.length}${paid ? '' : ' 🔒'}</button></div>
      <div class="tgrid" id="tg">${list.map((t) => `<button class="tcard ${S.template === t.id ? 'on' : ''} ${!paid && !t.free ? 'lock' : ''}" data-id="${t.id}" title="${esc(t.name)}">${thumb(t)}<span>${esc(t.name)}</span>${!paid && !t.free ? '<i class="lk">🔒</i>' : ''}</button>`).join('')}</div>
      <label>Profile photo <small>(optional)</small></label>
      <div class="photo">${S.photo ? `<img src="${S.photo}" alt="Your photo preview"><button class="btn ghost" id="phx">Remove</button>` : `<button class="btn ghost" id="phb">Add a photo</button>`}<input id="ph" type="file" accept="image/jpeg,image/png" hidden>
        <p class="tiny" style="color:var(--mut);margin:0">${c.photo === 'never' ? `${esc(c.name)} ${esc(c.doc)}s do not use photos, so it will be left out.` : 'Most ATS ignore photos and a few get distracted by them. Add one only if employers in your target country expect it. It is cropped to 3:4 and stripped of metadata.'}</p></div><div id="phmsg"></div>
      ${(c.personal || []).length ? `<details style="margin-top:14px" ${Object.values(S.personal).some(Boolean) ? 'open' : ''}><summary><b>Personal details for ${esc(c.name)}</b> <small>(optional)</small></summary><p class="tiny" style="color:var(--mut)">Printed only if you fill them in. Never guessed, and never sent to the AI.</p><div class="row">${c.personal.map((k) => `<div><label>${PL[k]}</label><input type="text" class="pd" data-k="${k}" maxlength="120" value="${esc(S.personal[k] || '')}"></div>`).join('')}</div></details>` : ''}
      <div id="dmsg"></div><div class="actions"><button class="btn ghost" id="back">← Back</button><button class="btn go" id="run">${S.rerender ? 'Apply to my results' : '⚡ Analyse &amp; rebuild'}</button></div></section>`;
      const keep = () => { S.personal = {}; document.querySelectorAll('.pd').forEach((i) => { if (i.value.trim()) S.personal[i.dataset.k] = i.value.trim(); }); };
      const ul = $('#unl'); if (ul) ul.onclick = () => { keep(); paywallView(); };
      $('#cty').onchange = (e) => { keep(); S.country = e.target.value; draw(); };
      document.querySelectorAll('[data-v]').forEach((b) => b.onclick = () => { keep(); view = b.dataset.v; draw(); });
      document.querySelectorAll('.tcard').forEach((b) => b.onclick = () => { if (b.classList.contains('lock')) { toast('Unlock full access to use this template'); return; } keep(); S.template = b.dataset.id; draw(); });
      const pb = $('#phb'), px = $('#phx'), pi = $('#ph'); if (pb) pb.onclick = () => pi.click(); if (px) px.onclick = () => { keep(); S.photo = ''; draw(); };
      pi.onchange = async () => { const f = pi.files[0]; if (!f) return; try { keep(); S.photo = await cropPhoto(f); draw(); } catch (e) { $('#phmsg').innerHTML = `<div class="err">${esc(e.message)}</div>`; } };
      $('#back').onclick = () => { keep(); if (S.rerender) { S.rerender = false; go(5); } else go(2); };
      $('#run').onclick = async () => {
        keep();
        if (!S.rerender) { go(4); return; }
        const b = $('#run'); b.disabled = true; b.textContent = 'Applying…';
        try { const run = String((S.result.files.docx || S.result.files.pdf || '').split('/')[0]); const r = await novrant.render({ run, template: S.template, country: S.country, photo: S.photo || undefined, personal: S.personal });
          S.result.files = { ...S.result.files, docx: r.files.docx, pdf: r.files.pdf, txt: r.files.txt }; S.result.format = r.format; S.rerender = false; S.tab = 'files'; go(5); toast('New look applied'); }
        catch (e) { if (e.status === 402) { S.rerender = false; return paywallView(e.message); } if (e.status === 401) { S.user = null; renderAcct(); return loginView('Your session expired. Please sign in again.'); } $('#dmsg').innerHTML = `<div class="err">${esc(e.message)}</div>`; b.disabled = false; b.textContent = 'Apply to my results'; }
      };
    };
    draw();
  },
  async function analyse() {
    const PH = ['Reading your file', 'Detecting the ATS', 'Measuring ATS fidelity', 'Analysing the job description', 'Scoring match & recruiter searches', 'Rebuilding your resume', 'Re-testing on all 15 ATS models', 'Claude: recruiter, rewrite & interview'];
    stage.innerHTML = `<section class="card"><span class="eyebrow">Step 4 · Working</span><h1>Rebuilding for ${esc(S.company)}…</h1><p class="sub">With Claude's reasoning this takes 1–3 minutes. Everything is being tested as it goes.</p><ul class="progress-list" id="pl">${PH.map((p, i) => `<li data-i="${i}"><span class="pdot">${i + 1}</span>${p}</li>`).join('')}</ul><div id="live" class="tiny" style="color:var(--mut)"></div></section>`;
    let idx = 0; const mark = (n) => { document.querySelectorAll('#pl li').forEach((li, i) => li.className = i < n ? 'done' : i === n ? 'on' : ''); }; mark(0);
    const MAP = [[/Reading your/i, 0], [/Identifying/i, 1], [/Reverse-engineering/i, 2], [/Analysing the job/i, 3], [/Finding what/i, 4], [/Rebuilding for|tailoring/i, 5], [/Re-testing/i, 6], [/playbook|recruiter review|interview|Done/i, 7]];
    const onP = (s) => { const t = typeof s === 'string' ? s : (s.message || s.step || JSON.stringify(s)); $('#live').textContent = t; for (const [re, i] of MAP) if (re.test(t) && i >= idx) { idx = i; mark(i); break; } };
    try {
      const r = await novrant.analyze({ fileName: S.file.name, fileB64: S.file.b64, company: S.company, applyUrl: S.applyUrl || undefined, forceAts: S.forceAts, role: S.role, jd: S.jd, apiKey: S.apiKey || undefined, model: S.model, facts: S.facts, positioning: S.positioning, confirmedFacts: S.confirmed, template: S.template, country: S.country, photo: S.photo || undefined, personal: S.personal }, onP);
      if (r.fatal) throw new Error(r.fatal); S.result = r; if (r.account) { S.user = r.account; renderAcct(); } S.tab = 'overview'; S.step = 5; renderRail(); VIEWS[5](); confetti();
    } catch (e) { if (e.status === 402) return paywallView(e.message); if (e.status === 401) { S.user = null; renderAcct(); return loginView('Your session expired. Please sign in again.'); }
      stage.innerHTML = `<section class="card"><h1>That didn't work</h1><div class="err">${esc(e.message)}</div><div class="actions"><button class="btn ghost" id="b">← Back</button></div></section>`; $('#b').onclick = () => go(3); }
  },
  function results() {
    const r = S.result; if (!r) return go(0);
    const tabs = [['overview', 'Overview'], ['missing', "What's missing"], ['rewrite', 'Rewrite'], ['bot', 'ATS bot scan'], ['interview', 'Interview'], ['files', 'Files & report']].concat(AUTH ? [['addons', 'Add-ons']] : []);
    stage.innerHTML = `<section class="card"><span class="eyebrow">Step 5 · Results</span><h1>${esc(S.company)} · ${esc(S.role)}</h1><div class="tabs">${tabs.map((t) => `<button class="tab ${S.tab === t[0] ? 'on' : ''}" data-t="${t[0]}">${t[1]}</button>`).join('')}</div><div id="tb"></div></section>`;
    document.querySelectorAll('.tab').forEach((b) => b.onclick = () => { S.tab = b.dataset.t; VIEWS[5](); });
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
      ${AUTH && S.user && !S.user.paid ? `<div class="callout hook"><span class="ic">🔓</span><div><b>That was your free analysis.</b> Unlock full access (${price()}) to analyse more resumes and jobs, or re-run this one with your real numbers. <button class="link" id="unl">Unlock →</button></div></div>` : ''}<div class="callout hook"><span class="ic">💡</span><div><b>Honest truth:</b> the rebuild fixes how robots <i>read</i> you. The match score only rises with real evidence — see "What's missing" for the projects or experience that would genuinely move it.</div></div>
      <h3>Read-quality on every ATS model <small style="font-weight:400;color:var(--mut)">(before → after)</small></h3><div class="atsgrid">${(r.after.allAts || []).map((a) => { const b = (r.allAtsBefore || []).find((x) => x.id === a.id); const v = a.docx; return `<div class="atsc"><b>${esc(a.name)}${r.ats && a.id === r.ats.id ? ' ★' : ''}</b><div class="sc"><div class="bar"><i style="width:${v}%;background:${col(v)}"></i></div>${b ? Math.round(b.score) + '→' : ''}${Math.round(v)}</div></div>`; }).join('')}</div>`;
    const ub = $('#unl'); if (ub) ub.onclick = () => paywallView();
  },
  missing(r, el) {
    const rec = r.recruiter || {}; const rf = r.redFlags || [];
    el.innerHTML = `<h3>Top 5 missing keywords <small style="color:var(--mut);font-weight:400">(senior recruiter view)</small></h3>${(rec.top5_missing_keywords || []).map((k) => `<div class="item"><h4>${esc(k.keyword)} <span class="chip ${/^(have|real_have|already|evidenced|listed)/i.test(k.honest_status || '') ? 'mint' : 'amber'}">${esc(String(k.honest_status || '').replace(/_/g, ' '))}</span></h4><p>${esc(k.why_it_matters || k.why || '')}</p></div>`).join('') || '<p class="sub">Add an API key to get the recruiter review.</p>'}
      <h3>Gaps found by the engine</h3>${(r.gaps || []).slice(0, 16).map((g) => `<span class="chip ${g.status === 'adjacent' ? 'amber' : 'coral'}">${esc(g.skill)}${g.near ? ' (≈ ' + esc(g.near) + ')' : ''}</span>`).join('')}
      <h3>Resume red flags</h3>${rf.map((f) => `<div class="item"><span class="sev ${esc(f.sev || 'medium')}">${esc(f.sev || '')}</span> <b>${esc(f.title || f.code)}</b><p>${esc(f.evidence || '')}</p><p><small>${esc(f.why || '')}</small></p>${f.fix ? `<p><b>Fix:</b> ${esc(f.fix)}</p>` : ''}</div>`).join('') || '<p class="sub">None.</p>'}
      ${(r.metricQuestions || []).length ? `<h3>Numbers only you know</h3><p class="sub">Answer honestly; we'll add them to the matching bullets. Leave blank to skip.</p>${r.metricQuestions.slice(0, 12).map((q, i) => `<label>${esc(q.question)}<br><small>${esc((q.bullet || '').slice(0, 140))}</small></label><input type="text" class="mq" data-i="${i}">`).join('')}<div class="actions"><span></span><button class="btn mint" id="rr">↻ Re-run with my numbers${AUTH && S.user && !S.user.paid ? ' (full access)' : ''}</button></div>` : ''}`;
    const b = $('#rr'); if (b) b.onclick = () => { const out = []; document.querySelectorAll('.mq').forEach((i) => { if (i.value.trim()) out.push({ question: r.metricQuestions[+i.dataset.i].question, bullet: r.metricQuestions[+i.dataset.i].bullet, answer: i.value.trim() }); }); S.confirmed = out; go(4); };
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
    el.innerHTML = `${r.outDir ? `<p class="sub">Saved to <span class="mono">${esc(r.outDir)}</span></p>` : '<p class="sub">Download your files below. They are deleted from our server within 24 hours.</p>'}<div class="copyrow">${[['docx', 'Word (.docx)', 'mint'], ['pdf', 'PDF', ''], ['txt', 'Plain text', 'ghost'], ['report', 'Full report (.md)', 'ghost']].filter((x) => f[x[0]]).map((x) => `<button class="btn ${x[2]}" data-k="${x[0]}">⬇ ${x[1]}</button>`).join('')}${novrant.mode === 'desktop' ? '<button class="btn ghost" id="of">📂 Open folder</button>' : ''}<button class="btn ghost" id="cp">⧉ Copy report for Novrant chat</button></div>
      <div class="callout ok"><span class="ic">${f.docx && (r.after.minDocx ?? 100) >= 94 ? '🏆' : '✅'}</span><div>${r.ats ? `Prefers <b>${esc(r.ats.prefers || 'docx').toUpperCase()}</b> for ${esc(r.ats.name || '')}. ` : ''}Upload the DOCX unless the portal asks for PDF.</div></div>
      ${r.format ? `<div class="item"><h4>Format used</h4><p>${esc(r.format.templateName)} · ${esc(r.format.countryName)} · ${esc(r.format.paper)} · ${r.format.pages} page${r.format.pages === 1 ? '' : 's'}${r.format.photo ? ' · with photo' : ''}</p>${(r.format.notes || []).map((n) => `<p><small>${esc(n)}</small></p>`).join('')}${AUTH ? '<button class="btn ghost" id="chl">Change template or country</button><p class="tiny" style="color:var(--mut)">Free to try as often as you like. It re-uses this analysis, so it does not count as a new one.</p>' : ''}</div>` : ''}
      <h3>How it was tested</h3><ul><li>Your original and new files were re-extracted and scored against 15 ATS reading behaviours.</li><li>Text-layer outputs verified with independent parsers (pdftotext, pdfminer, python-docx).</li><li>Every rewritten bullet was checked: no new skills or numbers unless you confirmed them.</li></ul>
      <details><summary>Report preview</summary><pre style="white-space:pre-wrap" class="mono">${esc((r.reportText || '').slice(0, 6000))}</pre></details>`;
    el.querySelectorAll('[data-k]').forEach((b) => b.onclick = () => { const p = f[b.dataset.k]; novrant.mode === 'desktop' ? novrant.saveAs(p, p.split(/[\\/]/).pop()).then((x) => x && toast('Saved')) : novrant.saveAs(p, p.split('/').pop()); });
    const chl = $('#chl'); if (chl) chl.onclick = () => openDesign(); const of = $('#of'); if (of) of.onclick = () => novrant.openFolder(f.docx || f.pdf); $('#cp').onclick = async () => { await novrant.copy(r.reportText || ''); toast('Report copied — paste it into Novrant chat'); };
  },
};
(async () => {
  renderRail();
  if (!AUTH) { try { const st = await novrant.getSettings(); S.apiKey = st.apiKey || ''; S.model = st.model || S.model; } catch { } return VIEWS[0](); }
  try { S.cfg = { ...S.cfg, ...(await api('config')) }; const m = await api('me'); S.user = m.user; } catch { }
  renderAcct(); if (!S.user) return loginView();
  if (/[?&]paid=1/.test(location.search)) return confirmPayment();
  if (/[?&]canceled=1/.test(location.search)) { history.replaceState({}, '', location.pathname); return paywallView('Payment was cancelled. You have not been charged.'); }
  go(0);
})();
