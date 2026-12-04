'use strict';
const { test, describe, before, after } = require('node:test'); const assert = require('node:assert/strict');
const fs = require('fs'); const path = require('path'); const os = require('os');
const { createApp } = require('../app/server'); const { createStore } = require('../app/auth/store'); const svc = require('../app/service');

async function boot(env = {}) {
  const mails = []; const out = fs.mkdtempSync(path.join(os.tmpdir(), 'nv-t16-'));
  const app = await createApp({ env: { NODE_ENV: 'production', PUBLIC_URL: 'https://local-drill.test', APP_SECRET: 'x'.repeat(40), TRUST_PROXY: '1', ALLOW_EPHEMERAL_DB: '1', ...env }, store: await createStore(), outRoot: out, mailer: { configured: true, send: async (m) => { mails.push(m); } }, analyzeFn: svc.run });
  await new Promise((r) => app.server.listen(0, '127.0.0.1', r));
  const base = `http://127.0.0.1:${app.server.address().port}`;
  const call = (method, p, body, ip) => fetch(base + p, { method, headers: { 'content-type': 'application/json', origin: 'https://local-drill.test', ...(ip ? { 'x-forwarded-for': ip } : {}) }, body: body === undefined ? undefined : JSON.stringify(body) }).then(async (r) => ({ status: r.status, json: await r.json().catch(() => ({})) }));
  return { app, base, call, mails, store: app.store, close: () => app.close() };
}

describe('sitewide circuit breakers survive a different X-Forwarded-For on every request', () => {
  test('verification-code issuance is capped sitewide, not per spoofed IP', async () => {
    const h = await boot({ GLOBAL_CODE_CAP_PER_HOUR: '12' }); try {
      let ok = 0, blocked = 0;
      for (let i = 0; i < 25; i++) { const r = await h.call('POST', '/api/auth/signup', { email: `c${i}@x.com`, password: 'Correct-Horse-9', name: 'C' }, `41.${i}.1.1`); r.status === 200 ? ok++ : blocked++; }
      assert.equal(ok, 12); assert.equal(blocked, 13);
    } finally { await h.close(); }
  });

  test('new-account creation is capped sitewide, not per spoofed IP', async () => {
    const h = await boot({ GLOBAL_SIGNUP_CAP_PER_HOUR: '5' }); try {
      let created = 0, blocked = 0;
      for (let i = 0; i < 9; i++) {
        const ip = `42.${i}.1.1`; const s = await h.call('POST', '/api/auth/signup', { email: `f${i}@x.com`, password: 'Correct-Horse-9', name: 'Full' }, ip);
        const m = h.mails.find((x) => x.to === `f${i}@x.com`); const code = m ? m.text.match(/code is (\d{6})/)[1] : null;
        const v = code ? await h.call('POST', '/api/auth/verify', { email: `f${i}@x.com`, code }, ip) : { status: 0 };
        v.status === 200 ? created++ : blocked++;
      }
      assert.equal(created, 5); assert.equal(blocked, 4);
    } finally { await h.close(); }
  });

  test('the UPI pending queue has a sitewide size cap', async () => {
    const h = await boot({ UPI_PENDING_CAP: '3' }); try {
      const authed = async (email, ip) => { let cookie = ''; const c = async (p, b) => { const r = await fetch(h.base + p, { method: 'POST', headers: { 'content-type': 'application/json', origin: 'https://local-drill.test', 'x-forwarded-for': ip, ...(cookie ? { cookie } : {}) }, body: JSON.stringify(b) }); const sc = r.headers.get('set-cookie'); if (sc) cookie = sc.split(';')[0]; return { status: r.status, json: await r.json().catch(() => ({})) }; };
        await c('/api/auth/signup', { email, password: 'Correct-Horse-9', name: 'Payer' }); const m = h.mails.find((x) => x.to === email); const code = m.text.match(/code is (\d{6})/)[1]; await c('/api/auth/verify', { email, code }); return c; };
      let accepted = 0, refused = 0;
      for (let i = 0; i < 6; i++) { const ip = `43.${i}.1.1`; const c = await authed(`p${i}@x.com`, ip); const r = await c('/api/billing/upi/submit', { name: 'Payer Name', utr: String(800000000000 + i) }); r.status === 200 ? accepted++ : refused++; }
      assert.equal(accepted, 3); assert.equal(refused, 3);
    } finally { await h.close(); }
  });

  test('a malformed X-Forwarded-For value is ignored, falling back to the real connection address', async () => {
    const h = await boot({}); try {
      await h.call('POST', '/api/auth/signup', { email: 'garbage@x.com', password: 'Correct-Horse-9', name: 'G' }, 'not-an-ip; also not one');
      const m = h.mails.find((x) => x.to === 'garbage@x.com'); const code = m.text.match(/code is (\d{6})/)[1];
      await h.call('POST', '/api/auth/verify', { email: 'garbage@x.com', code }, 'not-an-ip; also not one');
      const row = await h.store.get('SELECT signup_ip FROM users WHERE email_norm = ?', ['garbage@x.com']);
      assert.notEqual(row.signup_ip, 'not-an-ip; also not one', 'the garbage header value must never be stored as the signup IP');
    } finally { await h.close(); }
  });

  test('a real, well-formed X-Forwarded-For is still honoured (no regression for the normal case)', async () => {
    const h = await boot({}); try {
      const r = await h.call('POST', '/api/auth/signup', { email: 'real@x.com', password: 'Correct-Horse-9', name: 'R' }, '203.0.113.5');
      assert.equal(r.status, 200);
    } finally { await h.close(); }
  });
});
