'use strict';
/** Novrant ATS Studio web server: mandatory login (Google or email + code), one free analysis, then Stripe-paid access. */
const http = require('http'); const fs = require('fs'); const path = require('path'); const os = require('os');
const svc = require('./service'); const { createStore } = require('./auth/store'); const S = require('./auth/security');
const adminLib = require('./admin'); const guard = require('./auth/globalguard'); const TPL = require('../engine/templates'); const COUNTRY = require('../engine/countries'); const photoLib = require('../engine/photo');
const { verifyGoogleIdToken } = require('./auth/google'); const stripe = require('./auth/stripe'); const { createMailer } = require('./auth/mail');

const ROOT = path.join(__dirname, 'renderer');
const MIME = { '.woff2': 'font/woff2', '.webp': 'image/webp', '.xml': 'application/xml', '.txt': 'text/plain; charset=utf-8', '.json': 'application/json', '.html': 'text/html; charset=utf-8', '.css': 'text/css; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.svg': 'image/svg+xml', '.png': 'image/png', '.pdf': 'application/pdf', '.docx': 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', '.md': 'text/markdown; charset=utf-8', '.txt': 'text/plain; charset=utf-8' };
const DL_EXT = new Set(['.pdf', '.docx', '.md', '.txt']);
const MIN = 60e3, HOUR = 3600e3, DAY = 24 * HOUR;

async function createApp(opts = {}) {
  const env = opts.env || process.env; const now = opts.now || Date.now; const prod = env.NODE_ENV === 'production';
  const publicUrl = (env.PUBLIC_URL || '').replace(/\/+$/, '');
  const secret = env.APP_SECRET || (prod ? null : 'dev-only-secret-not-for-production-use-0000');
  if (!secret || secret.length < 32) throw new Error('APP_SECRET (32+ random characters) is required in production.');
  if (prod && !publicUrl) throw new Error('PUBLIC_URL (https://your-domain) is required in production.');
  const store = opts.store || await createStore({ databaseUrl: env.DATABASE_URL, sqliteFile: env.SQLITE_FILE || path.join(process.cwd(), 'data', 'novrant.sqlite') });
  if (prod && store.kind !== 'postgres' && env.ALLOW_EPHEMERAL_DB !== '1') throw new Error('DATABASE_URL (Postgres) is required in production so the free-trial record survives redeploys.');
  const mailer = opts.mailer || createMailer(env); const limiter = S.createLimiter(now);
  const googleVerify = opts.googleVerify || ((tok) => verifyGoogleIdToken(tok, { clientId: env.GOOGLE_CLIENT_ID, now }));
  const stripeFetch = opts.stripeFetch || fetch; const runAnalysis = opts.analyzeFn || svc.run;
  const OUT = opts.outRoot || path.join(os.tmpdir(), 'novrant-web-out'); fs.mkdirSync(OUT, { recursive: true });
  const priceCents = Number(env.PRICE_CENTS || 2499); const paidDailyCap = Number(env.PAID_DAILY_CAP || 20); const maxConcurrent = Number(env.MAX_CONCURRENT || 3);
  const trustProxy = env.TRUST_PROXY === '1' || prod; const secureCookie = prod ? true : publicUrl.startsWith('https://');
  const proxyHops = Math.max(1, Math.min(5, Number(env.TRUSTED_PROXY_HOPS || 1) || 1)); const COOKIE = secureCookie ? '__Host-sid' : 'sid'; const SESSION_MS = 14 * DAY; const CODE_MS = 10 * MIN;
  const allowedOrigin = publicUrl ? new URL(publicUrl).origin : null;
  const allowedOrigins = new Set(allowedOrigin ? [allowedOrigin] : []); if (allowedOrigin) { const u0 = new URL(allowedOrigin); allowedOrigins.add(`${u0.protocol}//${u0.hostname.startsWith('www.') ? u0.hostname.slice(4) : 'www.' + u0.hostname}${u0.port ? ':' + u0.port : ''}`); } for (const o of String(env.ALLOWED_ORIGINS || '').split(/[,\s;]+/)) { try { if (o) { const x = new URL(o); if (x.protocol === 'https:' || x.hostname === 'localhost') allowedOrigins.add(x.origin); } } catch { /* ignore a bad entry */ } } // the www twin of PUBLIC_URL and any extra https domains you list
  const upiRaw = String(env.UPI_ID || 'Novrantai@kotak').trim(); const upi = /^[a-zA-Z0-9.\-_]{2,100}@[a-zA-Z0-9]{2,40}$/.test(upiRaw) ? { id: upiRaw, payee: String(env.UPI_PAYEE || 'Novrant AI').replace(/[^\w .&-]/g, '').slice(0, 40) || 'Novrant AI', amountInr: Math.max(1, Math.min(100000, Math.round(Number(env.UPI_AMOUNT_INR || 2199)))) } : null; // manual UPI: you approve each payment in /admin
  const ACCESS_MS = 365 * DAY; const ADDON_INR = Math.max(1, Math.round(Number(env.ADDON_INR || 400))); // optional add-on pack; plan + pack = 2599
  const KINDS = new Set(['plan', 'addon', 'bundle']); const kindAmount = (k) => (k === 'addon' ? ADDON_INR : k === 'bundle' ? upi.amountInr + ADDON_INR : upi.amountInr); // every purchase is valid for one year
  const noSignups = env.DISABLE_SIGNUPS === '1', noAnalysis = env.DISABLE_ANALYSIS === '1'; // plan-B kill switches: flip on Kuberns, no code change
  const upiRef = (u) => 'NV' + String(u.id).slice(0, 6).toUpperCase();
  let active = 0; const userActive = new Set(); const channels = new Map();

  const IP_RE = /^(\d{1,3}\.\d{1,3}\.\d{1,3}\.\d{1,3}|[0-9a-fA-F:]{2,45})$/; // plausible IPv4 or IPv6, nothing else
  // IMPORTANT: this only identifies callers correctly if the real reverse proxy in front of this app always
  // overwrites or strips a client-supplied X-Forwarded-For before forwarding. If it instead passes the header
  // through untouched, a caller can put a fresh IP on every request and every per-IP limit below is for show.
  // Ask your host (Kuberns) to confirm that behaviour; GLOBAL_* caps further down do not depend on this value.
  const ip = (req) => { if (trustProxy) { const x = String(req.headers['x-forwarded-for'] || '').split(',').map((s) => s.trim()).filter(Boolean); const hop = x[x.length - proxyHops]; if (hop && IP_RE.test(hop)) return hop.slice(0, 64); } return req.socket.remoteAddress || 'unknown'; };
  const headers = (extra = {}) => ({
    'content-security-policy': "default-src 'self'; script-src 'self' https://accounts.google.com/gsi/client; style-src 'self' 'unsafe-inline' https://accounts.google.com/gsi/style; img-src 'self' data: blob: https://*.googleusercontent.com; connect-src 'self' https://accounts.google.com/gsi/; frame-src https://accounts.google.com/gsi/; object-src 'none'; base-uri 'none'; form-action 'self' https://checkout.stripe.com; frame-ancestors 'none'",
    'x-content-type-options': 'nosniff', 'x-frame-options': 'DENY', 'referrer-policy': 'strict-origin-when-cross-origin', 'permissions-policy': 'camera=(), microphone=(), geolocation=()',
    'cross-origin-opener-policy': 'same-origin-allow-popups', 'cross-origin-resource-policy': 'same-origin', ...(secureCookie ? { 'strict-transport-security': 'max-age=31536000; includeSubDomains' } : {}), ...extra });
  const send = (res, code, obj, extra = {}) => { res.writeHead(code, headers({ 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store', ...extra })); res.end(JSON.stringify(obj)); };
  const fail = (res, code, error, extra) => send(res, code, { error }, extra);
  const readBody = (req, limit) => new Promise((resolve, reject) => { const c = []; let n = 0, over = false; req.on('data', (d) => { n += d.length; if (n > limit) { if (!over) { over = true; c.length = 0; reject(Object.assign(new Error('too large'), { status: 413 })); } } else if (!over) c.push(d); }); req.on('end', () => resolve(Buffer.concat(c))); req.on('error', reject); });
  const readJson = async (req, limit = 64 * 1024) => { if (!/^application\/json/i.test(req.headers['content-type'] || '')) throw Object.assign(new Error('bad content type'), { status: 415 }); try { const v = JSON.parse((await readBody(req, limit)).toString() || '{}'); if (!v || typeof v !== 'object' || Array.isArray(v)) throw Object.assign(new Error('bad json'), { status: 400 }); return v; } catch (e) { if (e.status) throw e; throw Object.assign(new Error('bad json'), { status: 400 }); } };
  const originOk = (req) => { const o = req.headers.origin; if (!o) return true; if (allowedOrigin) return allowedOrigins.has(o); try { return new URL(o).host === req.headers.host; } catch { return false; } };

  const exact = (x) => String(x || '').trim().toLowerCase(); // allow-lists match the exact verified address: '+tag' aliases must never inherit admin / unlimited rights
  const adminSet = new Set(String(env.ADMIN_EMAILS || '').split(/[,\s;]+/).map(exact).filter((x) => S.normalizeEmail(x)));
  const unlimitedSet = new Set(['shashankbs_@outlook.com', ...String(env.UNLIMITED_EMAILS || '').split(/[,\s;]+/)].map(exact).filter((x) => S.normalizeEmail(x)));
  const isUnlimited = (u) => !!u && !!u.email_verified && unlimitedSet.has(exact(u.email));
  const isAdmin = (u) => !!u && !!u.email_verified && adminSet.has(exact(u.email));
  const publicUser = (u) => u && ({ isAdmin: isAdmin(u), id: u.id, email: u.email, name: u.name || '', paid: !!u.paid_at, paidUntil: u.paid_until ? Number(u.paid_until) : null, addons: !!(u.addons_until && Number(u.addons_until) > now()) || isUnlimited(u), addonsUntil: u.addons_until ? Number(u.addons_until) : null, trialAvailable: !u.paid_at && (u.trial_state === 'unused' || (u.trial_state === 'reserved' && now() - u.trial_reserved_at > 15 * MIN)) });
  async function grantUnlimited(row) { if (row && !row.paid_at && isUnlimited(row)) { await store.run('UPDATE users SET paid_at = ? WHERE id = ? AND paid_at IS NULL', [now(), row.id]); row.paid_at = now(); } return row; }
  async function sessionUser(req) {
    const tok = S.parseCookies(req.headers.cookie)[COOKIE]; if (!tok || tok.length > 100) return null;
    const row = await store.get('SELECT u.* FROM sessions s JOIN users u ON u.id = s.user_id WHERE s.id_hash = ? AND s.expires_at > ?', [S.sha256(tok), now()]);
    if (row && row.paid_at && row.paid_until && Number(row.paid_until) < now()) { await store.run("UPDATE users SET paid_at = NULL, paid_until = NULL, trial_state = CASE WHEN trial_state = 'unused' THEN 'used' ELSE trial_state END WHERE id = ? AND paid_until < ?", [row.id, now()]); row.paid_at = null; row.paid_until = null; if (row.trial_state === 'unused') row.trial_state = 'used'; } // the year is over: back to the free tier
    return (await grantUnlimited(row)) || null;
  }
  async function startSession(req, res, user) {
    const tok = S.newToken(); await store.run('INSERT INTO sessions (id_hash, user_id, created_at, expires_at, ip, ua) VALUES (?,?,?,?,?,?)', [S.sha256(tok), user.id, now(), now() + SESSION_MS, ip(req), String(req.headers['user-agent'] || '').slice(0, 200)]);
    await store.run('DELETE FROM sessions WHERE user_id = ? AND id_hash NOT IN (SELECT id_hash FROM sessions WHERE user_id = ? ORDER BY created_at DESC LIMIT 10)', [user.id, user.id]); // at most 10 live sessions per account
    return { 'set-cookie': `${COOKIE}=${tok}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${SESSION_MS / 1000}${secureCookie ? '; Secure' : ''}` };
  }
  const clearCookie = () => ({ 'set-cookie': `${COOKIE}=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0${secureCookie ? '; Secure' : ''}` });
  const hashCode = (norm, purpose, code) => S.hmac(secret, `${norm}|${purpose}|${code}`);

  const GLOBAL_CODE_CAP = Number(env.GLOBAL_CODE_CAP_PER_HOUR || 300); // sitewide codes/hour, any target email, not keyed by IP
  const GLOBAL_SIGNUP_CAP = Number(env.GLOBAL_SIGNUP_CAP_PER_HOUR || 150); // sitewide NEW accounts/hour, not keyed by IP
  async function issueCode(norm, email, purpose, req, { pwHash = null, name = null } = {}) {
    if (!(await guard.allow(store, now(), 'codes', GLOBAL_CODE_CAP, HOUR))) return { limited: true, wait: 600 }; // sitewide backstop: see auth/globalguard.js
    const recent = await store.all('SELECT created_at FROM codes WHERE email_norm = ? AND purpose = ? AND created_at > ? ORDER BY created_at DESC', [norm, purpose, now() - HOUR]);
    if (recent.length >= 5) return { limited: true, wait: 600 };
    if (recent.length && now() - recent[0].created_at < MIN) return { limited: true, wait: Math.ceil((MIN - (now() - recent[0].created_at)) / 1000) };
    const code = S.makeCode(); await store.run('UPDATE codes SET used = 1 WHERE email_norm = ? AND purpose = ? AND used = 0', [norm, purpose]); // older codes die, history stays for the hourly cap
    const id = S.newId(); await store.run('INSERT INTO codes (id, email_norm, purpose, code_hash, pw_hash, name, expires_at, attempts, used, created_at, ip) VALUES (?,?,?,?,?,?,?,0,0,?,?)', [id, norm, purpose, hashCode(norm, purpose, code), pwHash, name, now() + CODE_MS, now(), ip(req)]);
    try { await mailer.send({ to: email, subject: `Your Novrant verification code: ${code}`, text: `Your Novrant ATS Studio code is ${code}\n\nIt expires in 10 minutes. If you didn't request it, you can ignore this email.` }); }
    catch (e) { await store.run('DELETE FROM codes WHERE id = ?', [id]); return { mailFailed: true }; }
    return { sent: true };
  }
  async function checkCode(norm, purpose, code) {
    const row = await store.get('SELECT * FROM codes WHERE email_norm = ? AND purpose = ? AND used = 0 ORDER BY created_at DESC', [norm, purpose]); if (!row || !/^\d{6}$/.test(String(code || ''))) return null;
    const bumped = await store.run('UPDATE codes SET attempts = attempts + 1 WHERE id = ? AND used = 0 AND attempts < 5 AND expires_at > ?', [row.id, now()]); if (bumped.changes !== 1) return null;
    if (!S.safeEq(row.code_hash, hashCode(norm, purpose, String(code)))) return null;
    const used = await store.run('UPDATE codes SET used = 1 WHERE id = ? AND used = 0', [row.id]); return used.changes === 1 ? row : null;
  }
  async function upsertUser({ email, norm, name, pwHash, googleSub, req }) {
    const existing = await store.get('SELECT * FROM users WHERE email_norm = ?', [norm]);
    if (existing) { await store.run('UPDATE users SET pw_hash = COALESCE(?, pw_hash), google_sub = COALESCE(google_sub, ?), email_verified = 1, name = COALESCE(NULLIF(name, \'\'), ?) WHERE id = ?', [pwHash, googleSub, name || '', existing.id]); return grantUnlimited(await store.get('SELECT * FROM users WHERE id = ?', [existing.id])); }
    if ((await store.get('SELECT COUNT(*) AS n FROM users WHERE signup_ip = ? AND created_at > ?', [ip(req), now() - DAY])).n >= 5) return { limited: true };
    if (!(await guard.allow(store, now(), 'signups', GLOBAL_SIGNUP_CAP, HOUR))) return { limited: true }; // sitewide backstop: see auth/globalguard.js
    const id = S.newId(); await store.run('INSERT INTO users (id, email, email_norm, name, pw_hash, google_sub, email_verified, created_at, signup_ip) VALUES (?,?,?,?,?,?,1,?,?)', [id, email, norm, name || '', pwHash, googleSub, now(), ip(req)]);
    return grantUnlimited(await store.get('SELECT * FROM users WHERE id = ?', [id]));
  }
  async function reserveTrial(uid) { const r = await store.run("UPDATE users SET trial_state = 'reserved', trial_reserved_at = ? WHERE id = ? AND paid_at IS NULL AND (trial_state = 'unused' OR (trial_state = 'reserved' AND trial_reserved_at < ?))", [now(), uid, now() - 15 * MIN]); return r.changes === 1; }

  async function handle(req, res) {
    const u = new URL(req.url, 'http://x'); const p = u.pathname; const method = req.method; const client = ip(req);
    if (method === 'GET' && p === '/healthz') { res.writeHead(200, headers({ 'content-type': 'text/plain' })); return res.end('ok'); }
    if (p.startsWith('/api/')) {
      if (!limiter.hit('api:' + client, 240, MIN)) return fail(res, 429, 'Too many requests. Slow down.');
      if (method === 'POST' && p === '/api/stripe/webhook') return webhook(req, res);
      if (method === 'POST' && !originOk(req)) return fail(res, 403, 'Bad origin.');
      const route = p.slice(5);
      if (method === 'GET' && route === 'config') return send(res, 200, { googleClientId: env.GOOGLE_CLIENT_ID || '', emailSignup: !!(mailer.configured || !prod), priceUsd: priceCents / 100, serverKey: !!env.ANTHROPIC_API_KEY, paymentsEnabled: !!env.STRIPE_SECRET_KEY, upiEnabled: !!upi });
      if (method === 'GET' && route === 'me') { const user = await sessionUser(req); return send(res, 200, { user: publicUser(user) }); }
      if (method === 'POST' && route.startsWith('auth/')) return auth(route.slice(5), req, res, client);
      if (route === 'upi/review' && (method === 'GET' || method === 'POST')) return upiReview(req, res, u, client);
      const user = await sessionUser(req); if (!user) return fail(res, 401, 'Please sign in.');
      if (method === 'POST' && route === 'billing/checkout') return checkout(user, res);
      if (method === 'GET' && route === 'billing/upi') return upiInfo(user, res, u.searchParams.get('kind'));
      if (method === 'POST' && route === 'billing/upi/submit') return upiSubmit(user, req, res);
      if (route === 'admin/upi' || route === 'admin/upi/decide') { if (!isAdmin(user)) return fail(res, 404, 'Not found.'); if (!limiter.hit('admin:' + user.id, 60, MIN)) return fail(res, 429, 'Too many requests.'); return method === 'GET' && route === 'admin/upi' ? upiAdminList(res) : method === 'POST' && route === 'admin/upi/decide' ? upiDecide(user, req, res) : fail(res, 404, 'Not found.'); }
      if (await require('./addons-routes').handle({ store, limiter, send, fail, readJson, env, now, OUT, isUnlimited }, route, method, user, req, res)) return;
      if (method === 'GET' && route === 'progress') { const id = u.searchParams.get('id') || ''; if (!/^[a-z0-9]{8,40}$/.test(id)) return fail(res, 400, 'Bad id.'); const key = `${user.id}:${id}`; const mine = [...channels.keys()].filter((k) => k.startsWith(user.id + ':')); if (channels.size >= 300 || (!channels.has(key) && mine.length >= 3)) { return fail(res, 429, 'Too many open progress streams.'); } res.writeHead(200, headers({ 'content-type': 'text/event-stream', 'cache-control': 'no-store', connection: 'keep-alive' })); const prev = channels.get(key); if (prev) try { prev.end(); } catch {} channels.set(key, res); req.on('close', () => { if (channels.get(key) === res) channels.delete(key); }); return res.write(': ok\n\n'); }
      if (method === 'GET' && route === 'admin/stats') { if (!isAdmin(user)) return fail(res, 404, 'Not found.'); if (!limiter.hit('admin:' + user.id, 60, MIN)) return fail(res, 429, 'Too many requests.'); return send(res, 200, await adminLib.stats(store, { now: now(), priceCents, freeEmails: unlimitedSet })); }
      if (method === 'GET' && route === 'file') return download(user, u, res);
      if (method === 'GET' && route === 'templates') return send(res, 200, { ...svc.catalog(), paid: !!(await store.get('SELECT paid_at FROM users WHERE id = ?', [user.id])).paid_at });
      if (method === 'POST') {
        if ((route === 'analyze' || route === 'render') && noAnalysis) return fail(res, 503, 'Analyses are paused for maintenance. Please try again soon.');
        if (route === 'analyze') return analyze(user, req, res);
        if (route === 'render') return renderRoute(user, req, res);
        if (!limiter.hit('light:' + user.id, 60, MIN)) return fail(res, 429, 'Too many requests.');
        if (['peek', 'detect', 'jdPreview'].includes(route) && !(await entitled(user))) return send(res, 402, paywallBody());
        const a = await readJson(req, route === 'peek' ? 12 * 1024 * 1024 : 256 * 1024);
        if (route === 'companies') return send(res, 200, svc.companies());
        if (route === 'detect') return send(res, 200, svc.detect({ company: String(a.company || '').slice(0, 120), applyUrl: String(a.applyUrl || '').slice(0, 500), forceAts: a.forceAts }));
        if (route === 'jdPreview') return send(res, 200, svc.jdPreview({ jd: String(a.jd || '').slice(0, 30000), role: String(a.role || '').slice(0, 120) }));
        if (route === 'peek') { if (!limiter.hit('peek:' + user.id, 20, HOUR)) return fail(res, 429, 'Too many previews this hour.'); return send(res, 200, await svc.peek(a)); }
      }
      return fail(res, 404, 'Not found.');
    }
    if (method !== 'GET' && method !== 'HEAD') { res.writeHead(405, headers()); return res.end(); }
    return serveStatic(req, res, u, method);
  }
  // ---- public site: clean URLs, robots, sitemap, canonical redirects, 404 ----
  const pageMap = () => { const m = {}; for (const g of pageList()) m[g.path] = g.file; return m; };
  const SHELL = { '/app': 'index.html', '/privacy': 'privacy.html', '/terms': 'terms.html', '/admin': 'admin.html', '/upi-confirm': 'upi-confirm.html' };
  const PRIVATE_PAGES = new Set(['/app', '/admin', '/upi-confirm']);
  const originFor = (req) => publicUrl ? new URL(publicUrl).origin : `http://${String(req.headers.host || 'localhost').replace(/[^A-Za-z0-9.:\[\]-]/g, '')}`;
  const verifyTag = () => /^[A-Za-z0-9_-]{20,80}$/.test(env.GOOGLE_SITE_VERIFICATION || '') ? `<meta name="google-site-verification" content="${env.GOOGLE_SITE_VERIFICATION}">\n` : '';
  let pageCache = null; const pageList = () => { if (pageCache) return pageCache; try { pageCache = JSON.parse(fs.readFileSync(path.join(ROOT, 'pages', 'site-pages.json'), 'utf8')); } catch { pageCache = []; } return pageCache; };
  const redirect = (res, to) => { res.writeHead(301, headers({ location: to, 'cache-control': 'public, max-age=3600' })); res.end(); };
  function sendFile(req, res, f, code, cache, extra = {}) {
    const type = MIME[path.extname(f)] || 'application/octet-stream';
    if (path.extname(f) === '.html') {
      const html = fs.readFileSync(f, 'utf8').split('{{ORIGIN}}').join(originFor(req)).split('{{VERIFY}}').join(verifyTag());
      res.writeHead(code, headers({ 'content-type': type, 'cache-control': cache, ...extra })); return res.end(req.method === 'HEAD' ? undefined : html);
    }
    res.writeHead(code, headers({ 'content-type': type, 'cache-control': cache, ...extra })); if (req.method === 'HEAD') return res.end(); fs.createReadStream(f).pipe(res);
  }
  function notFound(req, res) { const f = path.join(ROOT, 'pages', '404.html'); if (fs.existsSync(f)) return sendFile(req, res, f, 404, 'no-cache', { 'x-robots-tag': 'noindex' }); res.writeHead(404, headers({ 'content-type': 'text/plain' })); res.end('not found'); }
  function serveStatic(req, res, u, method) {
    let p = u.pathname;
    if (publicUrl) { const want = new URL(publicUrl).host; const have = String(req.headers.host || '').toLowerCase(); if (have && have !== want && have === 'www.' + want) return redirect(res, new URL(publicUrl).origin + u.pathname + u.search); }
    if (p === '/robots.txt') { const o = originFor(req); res.writeHead(200, headers({ 'content-type': 'text/plain; charset=utf-8', 'cache-control': 'public, max-age=3600' })); return res.end(`User-agent: *\nAllow: /\nDisallow: /api/\nDisallow: /app\nDisallow: /admin\nDisallow: /upi-confirm\n\nSitemap: ${o}/sitemap.xml\n`); }
    if (p === '/sitemap.xml') { const o = originFor(req); const x = pageList().map((g) => `  <url><loc>${o}${g.path === '/' ? '/' : g.path}</loc><lastmod>${g.lastmod}</lastmod></url>`).join('\n'); res.writeHead(200, headers({ 'content-type': 'application/xml; charset=utf-8', 'cache-control': 'public, max-age=3600' })); return res.end(`<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${x}\n</urlset>\n`); }
    if (p.length > 1 && p.endsWith('/')) return redirect(res, p.replace(/\/+$/, '') + u.search);
    if (/^\/google[a-f0-9]{16}\.html$/.test(p)) { const gf = path.join(ROOT, p.slice(1)); if (fs.existsSync(gf)) return sendFile(req, res, gf, 200, 'public, max-age=600'); }
    if (p.endsWith('.html')) { const clean = p.slice(0, -5) === '/index' ? '/' : p.slice(0, -5); if (pageMap()[clean] || SHELL[clean]) return redirect(res, clean + u.search); return notFound(req, res); }
    { const pf = pageMap()[p]; if (pf && /^[a-z0-9-]+\.html$/.test(pf)) return sendFile(req, res, path.join(ROOT, 'pages', pf), 200, 'public, max-age=600'); }
    if (SHELL[p]) return sendFile(req, res, path.join(ROOT, SHELL[p]), 200, 'no-cache', PRIVATE_PAGES.has(p) ? { 'x-robots-tag': 'noindex, nofollow' } : {});
    if (p === '/index' || p.startsWith('/pages/') || p.includes('\0')) return notFound(req, res);
    let f; try { f = path.normalize(path.join(ROOT, decodeURIComponent(p))); } catch { return notFound(req, res); }
    if (!f.startsWith(ROOT + path.sep) || !fs.existsSync(f) || !fs.statSync(f).isFile() || path.extname(f) === '.html') return notFound(req, res);
    const long = /^\/(fonts|img)\//.test(p) || /\.(woff2|webp|png|svg)$/.test(p);
    return sendFile(req, res, f, 200, long ? 'public, max-age=86400' : 'no-cache');
  }

  async function auth(action, req, res, client) {
    if (!limiter.hit('auth:' + client, 30, 10 * MIN)) return fail(res, 429, 'Too many attempts. Try again in a few minutes.');
    if (action === 'logout') { if (!/^application\/json/i.test(req.headers['content-type'] || '')) return fail(res, 415, 'Unsupported content type.'); const tok = S.parseCookies(req.headers.cookie)[COOKIE]; if (tok) await store.run('DELETE FROM sessions WHERE id_hash = ?', [S.sha256(tok)]); return send(res, 200, { ok: true }, clearCookie()); }
    const a = await readJson(req);
    if (noSignups && (action === 'signup' || action === 'verify')) return fail(res, 503, 'New sign-ups are paused for a short while. Please try again later.');
    if (action === 'google') {
      let g; try { g = await googleVerify(String(a.credential || '')); } catch { return fail(res, 401, 'Google sign-in failed. Please try again.'); }
      const norm = S.normalizeEmail(g.email); if (!norm) return fail(res, 401, 'Google sign-in failed.');
      const bySub = await grantUnlimited(await store.get('SELECT * FROM users WHERE google_sub = ?', [g.sub])); let user = bySub;
      if (!user && noSignups && !(await store.get('SELECT id FROM users WHERE email_norm = ?', [norm]))) return fail(res, 503, 'New sign-ups are paused for a short while. Please try again later.'); if (!user) { user = await upsertUser({ email: g.email, norm, name: g.name, pwHash: null, googleSub: g.sub, req }); if (user.limited) return fail(res, 429, 'Too many new accounts from this network today.'); }
      return send(res, 200, { user: publicUser(user) }, await startSession(req, res, user));
    }
    const email = S.cleanEmail(a.email), norm = S.normalizeEmail(a.email); if (!norm) return fail(res, 400, 'Enter a valid email address.');
    if (action === 'signup' || action === 'forgot') {
      if (!mailer.configured && prod) return fail(res, 503, 'Email sign-up is not available right now. Please use Google.');
      if (!limiter.hit('mail:' + client, 10, HOUR)) return fail(res, 429, 'Too many codes requested. Try again later.');
      if (action === 'signup') {
        const problem = S.passwordProblem(a.password); if (problem) return fail(res, 400, problem);
        const r = await issueCode(norm, email, 'signup', req, { pwHash: await S.hashPassword(a.password), name: String(a.name || '').trim().slice(0, 100) });
        if (r.limited) return fail(res, 429, `Please wait ${r.wait}s before requesting another code.`); if (r.mailFailed) return fail(res, 503, "We couldn't send the email. Please try again.");
        return send(res, 200, { ok: true });
      }
      const exists = await store.get('SELECT id FROM users WHERE email_norm = ?', [norm]);
      if (exists) issueCode(norm, email, 'reset', req).catch(() => {});
      return send(res, 200, { ok: true });
    }
    if (action === 'verify') {
      if (!limiter.hit('verify:' + norm, 10, 15 * MIN)) return fail(res, 429, 'Too many attempts. Request a new code.');
      const row = await checkCode(norm, 'signup', a.code); if (!row) return fail(res, 400, 'That code is invalid or has expired.');
      const user = await upsertUser({ email, norm, name: row.name, pwHash: row.pw_hash, googleSub: null, req }); if (user.limited) return fail(res, 429, 'Too many new accounts from this network today.');
      return send(res, 200, { user: publicUser(user) }, await startSession(req, res, user));
    }
    if (action === 'reset') {
      if (!limiter.hit('verify:' + norm, 10, 15 * MIN)) return fail(res, 429, 'Too many attempts. Request a new code.');
      const problem = S.passwordProblem(a.password); if (problem) return fail(res, 400, problem);
      const row = await checkCode(norm, 'reset', a.code); if (!row) return fail(res, 400, 'That code is invalid or has expired.');
      const user = await store.get('SELECT * FROM users WHERE email_norm = ?', [norm]); if (!user) return fail(res, 400, 'That code is invalid or has expired.');
      await store.run('UPDATE users SET pw_hash = ?, failed_logins = 0, locked_until = 0 WHERE id = ?', [await S.hashPassword(a.password), user.id]); await store.run('DELETE FROM sessions WHERE user_id = ?', [user.id]);
      return send(res, 200, { ok: true });
    }
    if (action === 'login') {
      if (!limiter.hit('login:' + client + ':' + norm, 10, 15 * MIN)) return fail(res, 429, 'Too many attempts. Try again in a few minutes.');
      const user = await store.get('SELECT * FROM users WHERE email_norm = ?', [norm]); const locked = user && user.locked_until > now();
      const ok = await S.verifyPassword(String(a.password || '').slice(0, 128), user && user.pw_hash);
      if (!user || locked || !ok) {
        if (user && !locked) { // atomic counter (parallel guesses cannot dodge it); the lock is short and the email-code reset always clears it, so it cannot be used to shut the owner out for long
          await store.run('UPDATE users SET failed_logins = failed_logins + 1 WHERE id = ?', [user.id]);
          const f = await store.get('SELECT failed_logins FROM users WHERE id = ?', [user.id]);
          if (f && f.failed_logins >= 8) await store.run('UPDATE users SET failed_logins = 0, locked_until = ? WHERE id = ?', [now() + 10 * MIN, user.id]);
        }
        return fail(res, 401, 'Incorrect email or password. After several wrong tries sign-in pauses for a few minutes; you can also reset your password by email.'); // same text for unknown, wrong and locked: no account enumeration
      }
      await store.run('UPDATE users SET failed_logins = 0, locked_until = 0 WHERE id = ?', [user.id]); await grantUnlimited(user); return send(res, 200, { user: publicUser(user) }, await startSession(req, res, user));
    }
    return fail(res, 404, 'Not found.');
  }

  async function checkout(user, res) {
    if (user.paid_at) return fail(res, 409, 'You already have full access.'); if (!env.STRIPE_SECRET_KEY) return fail(res, 503, 'Payments are not available yet.');
    if (!limiter.hit('checkout:' + user.id, 10, HOUR)) return fail(res, 429, 'Too many attempts.');
    try { const r = await stripe.createCheckout({ secret: env.STRIPE_SECRET_KEY, user, publicUrl: publicUrl || 'http://localhost', priceId: env.STRIPE_PRICE_ID, amountCents: priceCents, fetchImpl: stripeFetch }); return send(res, 200, { url: r.url }); }
    catch { return fail(res, 502, "We couldn't start checkout. Please try again."); }
  }
  const canRenew = (f) => !f || !f.paid_at || (f.paid_until && Number(f.paid_until) - now() < 30 * DAY); // renewing is allowed in the last 30 days of a year
  async function upiInfo(user, res, kindIn) {
    if (!upi) return send(res, 200, { enabled: false });
    const kind = KINDS.has(kindIn) ? kindIn : 'plan'; const amt = kindAmount(kind);
    const fresh = await store.get('SELECT paid_at, paid_until, addons_until FROM users WHERE id = ?', [user.id]); const last = await store.get('SELECT status FROM upi_requests WHERE user_id = ? ORDER BY created_at DESC', [user.id]); const ref = upiRef(user);
    const link = `upi://pay?pa=${encodeURIComponent(upi.id)}&pn=${encodeURIComponent(upi.payee)}&am=${amt}.00&cu=INR&tn=${encodeURIComponent('Novrant ' + ref)}`;
    let qr = ''; try { const q = require('qrcode-generator')(0, 'M'); q.addData(link); q.make(); qr = 'data:image/svg+xml;base64,' + Buffer.from(q.createSvgTag({ cellSize: 6, margin: 4, scalable: true })).toString('base64'); } catch { qr = ''; }
    return send(res, 200, { enabled: true, qr, upiId: upi.id, payee: upi.payee, amountInr: amt, kind, prices: { plan: upi.amountInr, addon: ADDON_INR, bundle: upi.amountInr + ADDON_INR }, hasAddons: !!(fresh && fresh.addons_until && Number(fresh.addons_until) > now()), ref, link, paid: !!(fresh && fresh.paid_at), paidUntil: fresh && fresh.paid_until ? Number(fresh.paid_until) : null, canPay: kind === 'addon' ? !!(fresh && fresh.paid_at) && !(fresh.addons_until && Number(fresh.addons_until) - now() > 30 * DAY) : canRenew(fresh), validityDays: 365, status: last ? last.status : null });
  }
  /** Signed, expiring review link that goes in the owner's email. It only opens a confirmation page; nothing happens until a button on that page is pressed. */
  const reviewSig = (id, exp) => S.hmac(secret, `upi-review|${id}|${exp}`);
  const reviewOk = (id, exp, sig) => /^[a-f0-9]{32}$/.test(String(id)) && Number(exp) > now() && Number(exp) < now() + 8 * DAY && typeof sig === 'string' && sig.length === 64 && S.safeEq(sig, reviewSig(id, Number(exp)));
  const notifyList = () => String(env.UPI_NOTIFY_EMAIL || '').split(/[,\s;]+/).filter((x) => S.normalizeEmail(x)).concat(String(env.UPI_NOTIFY_EMAIL ? '' : env.ADMIN_EMAILS || '').split(/[,\s;]+/).filter((x) => S.normalizeEmail(x)));
  async function notifyOwner(user, reqId, payer, utr, amt = upi.amountInr, kind = 'plan') {
    const to = [...new Set(notifyList().map((x) => x.trim()))]; if (!to.length) return; const exp = now() + 7 * DAY; const url = `${publicUrl || 'http://localhost'}/upi-confirm?id=${reqId}&exp=${exp}&sig=${reviewSig(reqId, exp)}`;
    const text = `A customer says they paid by UPI.\n\nName on payment: ${payer}\nAccount name:    ${user.name || '(not given)'}\nAccount email:   ${user.email}\nUTR:             ${utr}\nAmount:          Rs ${amt} (${kind})\nPayment note:    ${upiRef(user)}\n\n1. Open your bank / UPI app and find this payment (same UTR and amount).\n2. Then tap the link below and press YES to approve (or NO to reject).\n\n${url}\n\nThe link works for 7 days and decides this one payment only. Approving gives the account access for 1 year. If you did not see the money, press NO or just ignore this email.`;
    for (const t of to) { try { await mailer.send({ to: t, subject: `UPI payment to verify: Rs ${amt} (${kind}) from ${payer}`, text }); } catch { /* the request stays pending in /admin even if the email fails */ } }
  }
  const UPI_PENDING_CAP = Number(env.UPI_PENDING_CAP || 300); // caps how many fake/unverified UTRs can pile up in your approval queue at once
  async function upiSubmit(user, req, res) {
    if (!upi) return fail(res, 503, 'UPI payments are not available yet.');
    if ((await store.get("SELECT COUNT(*) AS n FROM upi_requests WHERE status = 'pending'")).n >= UPI_PENDING_CAP) return fail(res, 503, 'We are verifying a large number of payments right now. Please try again in a few hours.');
    const a = await readJson(req, 2048); const kind = KINDS.has(a.kind) ? a.kind : 'plan'; const amt = kindAmount(kind); const fresh = await store.get('SELECT paid_at, paid_until, addons_until FROM users WHERE id = ?', [user.id]);
    if (kind === 'addon') { if (!fresh.paid_at) return fail(res, 409, 'Unlock full access first, or choose the bundle.'); if (fresh.addons_until && Number(fresh.addons_until) - now() > 30 * DAY) return fail(res, 409, 'You already have the add-on pack.'); } else if (!canRenew(fresh)) return fail(res, 409, 'You already have full access.');
    const payer = String(a.name || '').replace(/[\r\n\t<>]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 60); if (payer.length < 2) return fail(res, 400, 'Enter your name exactly as it appears on the UPI payment.');
    const utr = String(a.utr || '').replace(/\s+/g, '').toUpperCase(); if (!/^[A-Z0-9]{12,22}$/.test(utr)) return fail(res, 400, 'Enter the 12-digit UTR / transaction reference shown in your UPI app after paying.');
    if (!limiter.hit('upi:' + user.id, 8, DAY)) return fail(res, 429, 'Too many submissions today. Please try again tomorrow.');
    if (await store.get("SELECT id FROM upi_requests WHERE user_id = ? AND status = 'pending'", [user.id])) return fail(res, 409, 'Your payment is already waiting for approval.');
    const id = S.newId(); try { await store.run("INSERT INTO upi_requests (id, user_id, payer_name, utr, amount_inr, status, created_at, kind) VALUES (?,?,?,?,?,'pending',?,?)", [id, user.id, payer, utr, amt, now(), kind]); }
    catch (e) { if (/unique|duplicate|constraint/i.test(String((e && e.message) || '') + ' ' + String((e && e.code) || ''))) return fail(res, 409, 'That reference has already been submitted.'); throw e; }
    await notifyOwner(user, id, payer, utr, amt, kind);
    return send(res, 200, { ok: true, status: 'pending' });
  }
  async function upiAdminList(res) {
    const rows = await store.all('SELECT r.id, r.utr, r.payer_name, r.amount_inr, r.status, r.created_at, r.decided_at, u.email FROM upi_requests r JOIN users u ON u.id = r.user_id ORDER BY (CASE WHEN r.status = \'pending\' THEN 0 ELSE 1 END), r.created_at DESC LIMIT 50');
    return send(res, 200, { enabled: !!upi, upiId: upi ? upi.id : null, requests: rows.map((r) => ({ id: r.id, email: r.email, payer: r.payer_name || '', utr: r.utr, amountInr: r.amount_inr, status: r.status, createdAt: r.created_at, decidedAt: r.decided_at })) });
  }
  /** Marks the request decided exactly once; approving starts (or extends) the 1-year access and tells the customer. */
  async function decideUpi(id, action, by) {
    const row = await store.get('SELECT * FROM upi_requests WHERE id = ?', [id]); if (!row) return { status: 404, error: 'Not found.' };
    const done = await store.run('UPDATE upi_requests SET status = ?, decided_at = ?, decided_by = ? WHERE id = ? AND status = \'pending\'', [action === 'approve' ? 'approved' : 'rejected', now(), by, id]); if (done.changes !== 1) return { status: 409, error: 'Already decided.' };
    const u = await store.get('SELECT * FROM users WHERE id = ?', [row.user_id]); let until = null;
    const kind = row.kind || 'plan';
    if (action === 'approve' && u && (kind === 'addon' || kind === 'bundle')) { const b = Math.max(Number(u.addons_until) || 0, now()); await store.run('UPDATE users SET addons_until = ? WHERE id = ?', [b + ACCESS_MS, u.id]); }
    if (action === 'approve' && u && kind !== 'addon') {
      if (u.paid_at && !u.paid_until) until = null; // unlimited / legacy accounts never expire
      else { const base = Math.max(Number(u.paid_until) || 0, now()); until = base + ACCESS_MS; await store.run('UPDATE users SET paid_at = COALESCE(paid_at, ?), paid_until = ? WHERE id = ?', [now(), until, u.id]); }
    }
    if (u) { try { await mailer.send({ to: u.email, subject: action === 'approve' ? 'Your Novrant access is active' : 'We could not match your UPI payment', text: action === 'approve' ? `Thanks! Your payment was verified and your Novrant ATS Studio access is active${until ? ' until ' + new Date(until).toDateString() : ''}. Open the app and sign in to use all 50 templates and country formats.` : `We could not find your UPI payment (UTR ${row.utr}). Please check the reference in your UPI app and submit it again, or reply to this email if you believe this is a mistake.` }); } catch { /* the decision stands even if the email bounces */ } }
    return { status: 200, until };
  }
  async function upiDecide(admin, req, res) {
    const a = await readJson(req, 1024); const id = String(a.id || ''); const action = a.action; if (!/^[a-f0-9]{32}$/.test(id) || (action !== 'approve' && action !== 'reject')) return fail(res, 400, 'Bad request.');
    const r = await decideUpi(id, action, admin.id); return r.error ? fail(res, r.status, r.error) : send(res, 200, { ok: true });
  }
  /** Email link (no login): GET shows what is being decided, POST decides. Both need the signed token. */
  async function upiReview(req, res, u, client) {
    if (!limiter.hit('upirev:' + client, 30, 10 * MIN)) return fail(res, 429, 'Too many attempts.');
    if (req.method === 'GET') { const id = u.searchParams.get('id'), exp = u.searchParams.get('exp'), sig = u.searchParams.get('sig'); if (!reviewOk(id, exp, sig)) return fail(res, 403, 'This link is invalid or has expired.');
      const r = await store.get('SELECT r.id, r.utr, r.payer_name, r.amount_inr, r.status, r.created_at, u.name, u.email FROM upi_requests r JOIN users u ON u.id = r.user_id WHERE r.id = ?', [id]); if (!r) return fail(res, 404, 'Not found.');
      return send(res, 200, { payer: r.payer_name || '', name: r.name || '', email: r.email, utr: r.utr, amountInr: r.amount_inr, status: r.status, createdAt: r.created_at }); }
    const a = await readJson(req, 1024); if (!reviewOk(a.id, a.exp, a.sig) || (a.action !== 'approve' && a.action !== 'reject')) return fail(res, 403, 'This link is invalid or has expired.');
    const r = await decideUpi(String(a.id), a.action, 'email-link'); return r.error ? fail(res, r.status, r.error) : send(res, 200, { ok: true, status: a.action === 'approve' ? 'approved' : 'rejected' });
  }
  async function webhook(req, res) {
    let raw; try { raw = (await readBody(req, 1024 * 1024)).toString('utf8'); } catch { return fail(res, 413, 'Too large.'); }
    const ev = stripe.verifyWebhook(raw, req.headers['stripe-signature'], env.STRIPE_WEBHOOK_SECRET, { now }); if (!ev || !ev.id) return fail(res, 400, 'Invalid signature.');
    try { await store.run('INSERT INTO stripe_events (id, type, created_at) VALUES (?,?,?)', [ev.id, ev.type, now()]); } catch (e) { if (/unique|duplicate|constraint/i.test(String((e && (e.message || '')) + ' ' + (e && e.code || '')))) return send(res, 200, { ok: true, duplicate: true }); return fail(res, 500, 'Retry.'); }
    try {
      const o = (ev.data && ev.data.object) || {};
      if (ev.type === 'checkout.session.completed' || ev.type === 'checkout.session.async_payment_succeeded') {
        const uid = o.client_reference_id || (o.metadata && o.metadata.user_id);
        if (o.payment_status === 'paid' && uid && o.currency === 'usd' && Number(o.amount_total) >= priceCents) await store.run('UPDATE users SET paid_at = ?, paid_until = ?, stripe_payment_intent = ? WHERE id = ? AND paid_at IS NULL', [now(), now() + ACCESS_MS, o.payment_intent || null, uid]);
      } else if ((ev.type === 'charge.refunded' && o.refunded === true) || ev.type === 'charge.dispute.created') {
        if (o.payment_intent) await store.run('UPDATE users SET paid_at = NULL, paid_until = NULL WHERE stripe_payment_intent = ?', [o.payment_intent]);
      }
    } catch { await store.run('DELETE FROM stripe_events WHERE id = ?', [ev.id]).catch(() => {}); return fail(res, 500, 'Retry.'); }
    return send(res, 200, { ok: true });
  }

  const paywallBody = (why) => ({ error: why || 'Your free analysis has been used. Unlock full access to continue.', paymentRequired: true, priceUsd: priceCents / 100 });
  async function entitled(user) { const f = await store.get('SELECT paid_at, trial_state FROM users WHERE id = ?', [user.id]); return !!f && (!!f.paid_at || f.trial_state !== 'used'); }
  /** Validates template / country / photo / personal details and enforces the free vs paid entitlement on the SERVER. */
  function parseFormat(a, paid) {
    const str = (v, n) => String(v == null ? '' : v).slice(0, n);
    const template = str(a.template, 40) || TPL.DEFAULT_ID, country = str(a.country, 10) || 'standard';
    if (!TPL.getTemplate(template)) return { error: 'Unknown template.', status: 400 }; if (!COUNTRY.get(country)) return { error: 'Unknown country format.', status: 400 };
    if (!paid && !TPL.isFree(template)) return { error: 'That template is part of full access. Unlock to use all 50 templates.', status: 402, body: paywallBody('That template is part of full access. Unlock to use all 50 templates.') };
    if (!paid && country !== 'standard') return { error: 'Country formats are part of full access.', status: 402, body: paywallBody('Country-specific formats are part of full access. Unlock to use them.') };
    let photoB64; if (a.photo) { const pr = photoLib.parsePhoto(str(a.photo, 1100000)); if (!pr.ok) return { error: pr.error, status: 400 }; photoB64 = str(a.photo, 1100000); }
    const personal = {}; if (a.personal && typeof a.personal === 'object') for (const k of COUNTRY.PERSONAL_KEYS) if (a.personal[k]) personal[k] = str(a.personal[k], 120);
    return { template, country, photoB64, personal };
  }
  async function renderRoute(user, req, res) {
    if (!limiter.hit('render:' + user.id, 200, HOUR)) return fail(res, 429, 'Too many template changes this hour.');
    let a; try { a = await readJson(req, 1.6 * 1024 * 1024); } catch (e) { return fail(res, e.status || 400, 'Bad request.'); }
    const fresh = await store.get('SELECT * FROM users WHERE id = ?', [user.id]); const fmt = parseFormat(a, !!fresh.paid_at); if (fmt.error) return send(res, fmt.status, fmt.body || { error: fmt.error });
    const run = String(a.run || ''); if (!/^[A-Za-z0-9._-]{1,140}$/.test(run) || run.startsWith('.')) return fail(res, 400, 'Bad request.');
    const base = path.join(OUT, user.id); const dir = path.resolve(base, run); if (!dir.startsWith(base + path.sep) || !fs.existsSync(dir)) return fail(res, 404, 'That analysis is no longer available. Please run it again.');
    try { const r = await svc.render({ template: fmt.template, country: fmt.country, photoB64: fmt.photoB64, personal: fmt.personal }, dir); const rel = (f) => path.relative(base, f).split(path.sep).join('/'); try { await store.run('INSERT INTO look_changes (id, user_id, created_at, template, country, photo) VALUES (?,?,?,?,?,?)', [S.newId(), user.id, now(), r.format.template, r.format.country, r.format.photo ? 1 : 0]); } catch (e) { /* analytics only */ } return send(res, 200, { files: Object.fromEntries(Object.entries(r.files).map(([k, v]) => [k, rel(v)])), format: r.format }); }
    catch (e) { return fail(res, 400, /no longer available/.test(e.message) || /photo/i.test(e.message) ? e.message : 'We could not render that template. Please try again.'); }
  }
  async function analyze(user, req, res) {
    if (!limiter.hit('analyze:' + user.id, 6, HOUR)) return fail(res, 429, 'Too many analyses this hour.');
    let a; try { a = await readJson(req, 12 * 1024 * 1024); } catch (e) { return fail(res, e.status || 400, e.status === 413 ? 'File too large.' : 'Bad request.'); }
    const str = (v, n) => String(v == null ? '' : v).slice(0, n); const company = str(a.company, 120).trim(), role = str(a.role, 120).trim(), jd = str(a.jd, 30000);
    if (!company || !role || jd.trim().length < 80) return fail(res, 400, 'Company, role and a full job description are required.');
    const fresh = await store.get('SELECT * FROM users WHERE id = ?', [user.id]); let mode;
    const fmt = parseFormat(a, !!fresh.paid_at); if (fmt.error) return send(res, fmt.status, fmt.body || { error: fmt.error });
    if (userActive.has(user.id)) return fail(res, 429, 'You already have an analysis running.'); if (active >= maxConcurrent) return fail(res, 503, 'We are busy right now. Please try again in a minute.');
    { // failed runs are refunded, so cap raw attempts too: nobody can burn AI spend with inputs built to fail late
      const tried = (await store.get('SELECT COUNT(*) AS n FROM runs WHERE user_id = ? AND created_at > ?', [user.id, now() - DAY])).n;
      const attemptCap = isUnlimited(fresh) ? 300 : fresh.paid_at ? paidDailyCap * 3 : 6;
      if (tried >= attemptCap) return fail(res, 429, 'Too many attempts today. Please come back tomorrow.');
    }
    if (fresh.paid_at && isUnlimited(fresh)) mode = 'paid';
    else if (fresh.paid_at) { const n = (await store.get("SELECT COUNT(*) AS n FROM runs WHERE user_id = ? AND created_at > ? AND status <> 'failed'", [user.id, now() - DAY])).n; if (n >= paidDailyCap) return fail(res, 429, `Daily limit of ${paidDailyCap} analyses reached. Come back tomorrow.`); mode = 'paid'; }
    else { if (!(await reserveTrial(user.id))) return send(res, 402, { error: 'Your free analysis has been used. Unlock full access to continue.', paymentRequired: true, priceUsd: priceCents / 100 }); mode = 'trial'; }
    const runId = S.newId(); await store.run('INSERT INTO runs (id, user_id, mode, created_at, status) VALUES (?,?,?,?,?)', [runId, user.id, mode, now(), 'running']);
    active++; userActive.add(user.id); const progressKey = `${user.id}:${String(a.progressId || '')}`;
    const refund = async () => { if (mode === 'trial') await store.run("UPDATE users SET trial_state = 'unused' WHERE id = ? AND trial_state = 'reserved'", [user.id]); await store.run("UPDATE runs SET status = 'failed' WHERE id = ?", [runId]); };
    try {
      const userOut = path.join(OUT, user.id); fs.mkdirSync(userOut, { recursive: true });
      const r = await runAnalysis({ fileName: str(a.fileName, 200), fileB64: a.fileB64, company, role, jd, applyUrl: str(a.applyUrl, 500) || undefined, forceAts: a.forceAts ? str(a.forceAts, 40) : undefined,
        apiKey: env.ANTHROPIC_API_KEY || (typeof a.apiKey === 'string' ? a.apiKey.slice(0, 300) : undefined), model: undefined,
        facts: { linkedin: str(a.facts && a.facts.linkedin, 300), locationLine: str(a.facts && a.facts.locationLine, 200), workRights: str(a.facts && a.facts.workRights, 200) },
        positioning: { keepProjects: Math.min(4, Math.max(1, Number(a.positioning && a.positioning.keepProjects) || 3)), founderAsExperience: !!(a.positioning && a.positioning.founderAsExperience) },
        template: fmt.template, country: fmt.country, photoB64: fmt.photoB64, personal: fmt.personal,
        confirmedFacts: Array.isArray(a.confirmedFacts) ? a.confirmedFacts.slice(0, 30).map((c) => ({ question: str(c.question, 300), bullet: str(c.bullet, 500), answer: str(c.answer, 300) })) : undefined },
        userOut, (s) => { const c = channels.get(progressKey); if (c) c.write(`data: ${JSON.stringify(s)}\n\n`); });
      if (r.fatal) { await refund(); return send(res, 200, r); }
      if (mode === 'trial') await store.run("UPDATE users SET trial_state = 'used', trial_used_at = ? WHERE id = ? AND paid_at IS NULL", [now(), user.id]);
      await store.run("UPDATE runs SET status = 'done' WHERE id = ?", [runId]);
      try { const f = r.format || {}; await store.run('INSERT INTO run_stats (run_id, user_id, created_at, company, ats, template, country, photo, readiness, fidelity) VALUES (?,?,?,?,?,?,?,?,?,?)', [runId, user.id, now(), company.slice(0, 80), String((r.ats && r.ats.name) || '').slice(0, 60), f.template || null, f.country || null, f.photo ? 1 : 0, r.after && r.after.overall != null ? Number(r.after.overall) : null, r.after && r.after.fidelity != null ? Number(r.after.fidelity) : null]); } catch (e) { /* analytics must never break a user's run */ }
      const rel = (f) => f && path.relative(userOut, f).split(path.sep).join('/');
      r.files = Object.fromEntries(Object.entries(r.files || {}).map(([k, v]) => [k, rel(v)])); r.outDir = '';
      const after = await store.get('SELECT * FROM users WHERE id = ?', [user.id]); r.account = publicUser(after);
      return send(res, 200, r);
    } catch (e) { await refund(); if (e && e.userInput) return fail(res, 400, e.message); return fail(res, 500, 'The analysis failed on our side. Your free analysis was not used. Please try again.'); }
    finally { active--; userActive.delete(user.id); }
  }
  function download(user, u, res) {
    const rel = String(u.searchParams.get('p') || ''); const base = path.join(OUT, user.id); const f = path.resolve(base, rel);
    if (!rel || rel.includes('\0') || !f.startsWith(base + path.sep) || !DL_EXT.has(path.extname(f).toLowerCase()) || !fs.existsSync(f)) return fail(res, 404, 'Not found.');
    res.writeHead(200, headers({ 'content-type': MIME[path.extname(f)], 'content-disposition': `attachment; filename="${path.basename(f).replace(/[^A-Za-z0-9._-]/g, '_')}"`, 'cache-control': 'private, no-store' })); fs.createReadStream(f).pipe(res);
  }
  function sweep() { const cut = now() - Number(env.OUTPUT_RETENTION_HOURS || 24) * HOUR; try { for (const d of fs.readdirSync(OUT)) { const ud = path.join(OUT, d); for (const r of fs.readdirSync(ud)) { const rp = path.join(ud, r); if (fs.statSync(rp).mtimeMs < cut) fs.rmSync(rp, { recursive: true, force: true }); } } } catch {} store.run('DELETE FROM sessions WHERE expires_at < ?', [now()]).catch(() => {}); store.run('DELETE FROM codes WHERE expires_at < ?', [now() - DAY]).catch(() => {}); }
  const sweeper = setInterval(sweep, HOUR); sweeper.unref();

  const server = http.createServer((req, res) => { handle(req, res).catch((e) => { if (res.headersSent) return res.end(); const st = e && e.status; if (st === 413) { res.once('finish', () => setTimeout(() => req.destroy(), 50)); } fail(res, st || 500, st === 413 ? 'Request too large.' : st === 415 ? 'Unsupported content type.' : st === 400 ? 'Bad request.' : 'Something went wrong.'); }); });
  server.headersTimeout = 15000; server.requestTimeout = 120000; server.keepAliveTimeout = 5000; server.maxHeadersCount = 60; // slowloris: slow or stalled clients are cut off
  return { server, store, close: async () => { clearInterval(sweeper); limiter.stop(); await new Promise((r) => server.close(r)); await store.close(); }, sweep };
}
module.exports = { createApp };
if (require.main === module) {
  process.on('unhandledRejection', (e) => console.error('unhandledRejection', e && e.message)); process.on('uncaughtException', (e) => console.error('uncaughtException', e && e.message)); // log, never leak, and keep serving
  createApp().then((app) => { const port = Number(process.env.PORT || 4173); const host = process.env.HOST || '127.0.0.1'; app.server.listen(port, host, () => console.log(`Novrant ATS Studio http://${host}:${port}`)); }).catch((e) => { console.error('Startup error:', e.message); process.exit(1); });
}
