'use strict';
const { test, describe, before, after } = require('node:test'); const assert = require('node:assert/strict');
const fs = require('fs'); const path = require('path'); const os = require('os');
const { createApp } = require('../app/server'); const { createStore } = require('../app/auth/store'); const svc = require('../app/service');
async function boot(env = {}) {
  const out = fs.mkdtempSync(path.join(os.tmpdir(), 'nv-t14-')); const app = await createApp({ env: { NODE_ENV: 'test', TRUST_PROXY: '1', ...env }, store: await createStore(), outRoot: out, mailer: { configured: false, send: async () => {} }, analyzeFn: svc.run });
  await new Promise((r) => app.server.listen(0, '127.0.0.1', r)); const base = `http://127.0.0.1:${app.server.address().port}`;
  return { app, base, close: () => app.close() };
}
const get = (h, p, o = {}) => fetch(h.base + p, { redirect: 'manual', ...o });
const ORIGIN = 'https://novrantatsstudio.com';
describe('SEO / public site', () => {
  let h; let pages;
  before(async () => { h = await boot({ PUBLIC_URL: ORIGIN }); pages = JSON.parse(fs.readFileSync(path.join(__dirname, '../app/renderer/pages/site-pages.json'), 'utf8')); });
  after(() => h.close());
  test('every indexable page is 200 html with the right head', async () => {
    assert.ok(pages.length >= 6); const titles = new Set(), descs = new Set();
    for (const g of pages) {
      const r = await get(h, g.path); assert.equal(r.status, 200, g.path); assert.match(r.headers.get('content-type'), /text\/html/); const html = await r.text();
      assert.ok(!html.includes('{{'), 'unresolved token on ' + g.path);
      const title = html.match(/<title>([^<]+)<\/title>/)[1]; assert.ok(title.length >= 20 && title.length <= 65, `title length ${title.length} on ${g.path}`); assert.ok(!titles.has(title), 'dup title'); titles.add(title);
      const d = html.match(/<meta name="description" content="([^"]+)"/)[1]; assert.ok(d.length >= 70 && d.length <= 165, `desc length ${d.length} on ${g.path}`); assert.ok(!descs.has(d), 'dup desc'); descs.add(d);
      assert.ok(html.includes(`<link rel="canonical" href="${ORIGIN}${g.path}">`), 'canonical ' + g.path);
      assert.equal((html.match(/<h1[ >]/g) || []).length, 1, 'one h1 on ' + g.path);
      assert.match(html, /<html lang="en">/); assert.match(html, /property="og:image" content="https:\/\/novrantatsstudio\.com\/og\.png"/);
      for (const m of html.matchAll(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/g)) { const j = JSON.parse(m[1]); assert.ok(j['@graph'].length >= 2); }
      for (const m of html.matchAll(/<img\b[^>]*>/g)) assert.match(m[0], /\balt="[^"]{5,}"/, 'img alt on ' + g.path);
      assert.doesNotMatch(html, /noindex/);
    }
  });
  test('home has FAQ + software JSON-LD and subpages have breadcrumbs', async () => {
    const home = await (await get(h, '/')).text(); assert.match(home, /"FAQPage"/); assert.match(home, /"SoftwareApplication"/); assert.doesNotMatch(home, /aggregateRating|"review"/);
    const sub = await (await get(h, '/resume-templates')).text(); assert.match(sub, /"BreadcrumbList"/);
    assert.match(await (await get(h, '/guides/what-is-an-ats')).text(), /"Article"/);
  });
  test('robots.txt and sitemap.xml use the public origin and list every page', async () => {
    const rb = await (await get(h, '/robots.txt')).text(); assert.match(rb, /Disallow: \/api\//); assert.match(rb, /Disallow: \/admin/); assert.match(rb, new RegExp(`Sitemap: ${ORIGIN}/sitemap.xml`)); assert.doesNotMatch(rb, /Disallow: \/\s*$/m);
    const sm = await (await get(h, '/sitemap.xml')).text(); for (const g of pages) assert.ok(sm.includes(`<loc>${ORIGIN}${g.path}</loc>`), g.path); assert.ok(!sm.includes('/app<') && !sm.includes('/admin') && !sm.includes('404'));
  });
  test('app and admin are noindex; app has meta robots too', async () => {
    for (const p of ['/app', '/admin', '/upi-confirm']) { const r = await get(h, p); assert.equal(r.status, 200, p); assert.match(r.headers.get('x-robots-tag') || '', /noindex/, p); }
    assert.match(await (await get(h, '/app')).text(), /name="robots" content="noindex/);
  });
  test('redirects: .html, trailing slash, www; 404 is real and noindex', async () => {
    let r = await get(h, '/privacy.html'); assert.equal(r.status, 301); assert.equal(r.headers.get('location'), '/privacy');
    r = await get(h, '/index.html'); assert.equal(r.status, 301); assert.equal(r.headers.get('location'), '/');
    r = await get(h, '/resume-templates/'); assert.equal(r.status, 301); assert.equal(r.headers.get('location'), '/resume-templates');
    const www = await new Promise((ok, no) => { const q = require('http').request({ host: '127.0.0.1', port: new URL(h.base).port, path: '/resume-templates?x=1', headers: { host: 'www.novrantatsstudio.com' } }, (x) => { x.resume(); ok(x); }); q.on('error', no); q.end(); });
    assert.equal(www.statusCode, 301); assert.equal(www.headers.location, `${ORIGIN}/resume-templates?x=1`);
    r = await get(h, '/nope'); assert.equal(r.status, 404); assert.match(r.headers.get('x-robots-tag') || '', /noindex/); assert.match(await r.text(), /Page not found/);
    for (const p of ['/pages/home.html', '/pages/site-pages.json', '/pages/404.html', '/%2e%2e/package.json', '/index']) assert.equal((await get(h, p)).status, 404, p);
  });
  test('every internal link and asset on public pages resolves', async () => {
    const seen = new Set(['/app']);
    for (const g of pages) { const html = await (await get(h, g.path)).text(); for (const m of html.matchAll(/(?:href|src)="(\/[^"#?]*)"/g)) seen.add(m[1]); }
    for (const p of seen) { const r = await get(h, p); assert.equal(r.status, 200, 'broken link ' + p); }
  });
  test('assets are cached, security headers intact, HEAD works', async () => {
    const f = await get(h, '/fonts/bitter.woff2'); assert.equal(f.status, 200); assert.match(f.headers.get('cache-control'), /max-age=86400/); assert.equal(f.headers.get('content-type'), 'font/woff2');
    const r = await get(h, '/'); assert.match(r.headers.get('content-security-policy'), /frame-ancestors 'none'/); assert.equal(r.headers.get('x-content-type-options'), 'nosniff'); assert.match(r.headers.get('cache-control'), /max-age=600/);
    const hd = await get(h, '/', { method: 'HEAD' }); assert.equal(hd.status, 200);
    const og = await get(h, '/og.png'); assert.equal(og.headers.get('content-type'), 'image/png');
  });
  test('google verification tag only when configured and well-formed', async () => {
    const a = await boot({ PUBLIC_URL: ORIGIN, GOOGLE_SITE_VERIFICATION: 'abcdefghijklmnopqrstuvwxyz0123456789' }); const b = await boot({ PUBLIC_URL: ORIGIN, GOOGLE_SITE_VERIFICATION: '"><script>x' });
    try { assert.match(await (await get(a, '/')).text(), /name="google-site-verification" content="abcdefghijklmnopqrstuvwxyz0123456789"/); assert.doesNotMatch(await (await get(b, '/')).text(), /google-site-verification/); assert.doesNotMatch(await (await get(h, '/')).text(), /google-site-verification/); } finally { await a.close(); await b.close(); }
  });
  test('google site-verification file is served verbatim', async () => {
    const r = await get(h, '/googled6e61758ba421c2d.html'); assert.equal(r.status, 200); assert.equal(await r.text(), 'google-site-verification: googled6e61758ba421c2d.html'); assert.equal((await get(h, '/google0000000000000000.html')).status, 404);
  });
  test('without PUBLIC_URL the origin follows the request host', async () => {
    const d = await boot(); try { const t = await (await get(d, '/')).text(); assert.ok(t.includes(`href="${d.base}/"`)); } finally { await d.close(); }
  });
});
