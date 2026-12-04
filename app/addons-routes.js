'use strict';
/** HTTP routes for the paid add-on pack and the college batch tool. Kept out of server.js so the core file stays readable. */
const fs = require('fs'); const path = require('path');
const A = require('../engine/addons'); const svc = require('./service'); const PROFILES = require('../engine/data/ats-profiles'); const { analyzeJD } = require('../engine/jd');
const MIN = 60e3, HOUR = 3600e3, DAY = 24 * HOUR;
const str = (v, n) => String(v == null ? '' : v).slice(0, n);

async function handle(c, route, method, user, req, res) {
  const { store, limiter, send, fail, readJson, env, now, OUT } = c;
  if (!/^(addon|college)\//.test(route) || method !== 'POST') return false;
  const fresh = await store.get('SELECT * FROM users WHERE id = ?', [user.id]);
  const hasPack = !!fresh && (c.isUnlimited(fresh) || (fresh.addons_until && Number(fresh.addons_until) > now()));
  const paywall = () => send(res, 402, { error: 'This is part of the add-on pack (₹400).', addonRequired: true });
  const userErr = (e) => fail(res, e && e.userInput ? 400 : 502, e && e.userInput ? e.message : 'The AI service had a problem. Please try again in a minute.');
  const runDir = (run) => { const r = str(run, 140); if (!/^[A-Za-z0-9._-]{1,140}$/.test(r) || r.startsWith('.')) return null; const base = path.join(OUT, user.id); const d = path.resolve(base, r); return d.startsWith(base + path.sep) && fs.existsSync(path.join(d, 'model.json')) ? d : null; };

  if (route.startsWith('addon/')) {
    if (!hasPack) return paywall(), true;
    if (route === 'addon/retest') {
      if (!limiter.hit('retest:' + user.id, 60, DAY)) return fail(res, 429, 'Re-test limit reached for today.'), true;
      const a = await readJson(req, 12 * 1024 * 1024); let f; try { f = svc.stage(a); } catch (e) { return fail(res, 400, e.message), true; }
      try { return send(res, 200, await A.retest(f)), true; } catch { return fail(res, 400, 'We could not read that file.'), true; } finally { try { fs.rmSync(path.dirname(f), { recursive: true, force: true }); } catch {} }
    }
    if (route === 'addon/coverletter' || route === 'addon/linkedin') {
      if (!env.ANTHROPIC_API_KEY && route === 'addon/coverletter') return fail(res, 503, 'The AI service is not configured yet.'), true;
      if (!limiter.hit('addai:' + user.id, 30, DAY)) return fail(res, 429, 'Daily add-on limit reached. Come back tomorrow.'), true;
      const a = await readJson(req, 256 * 1024); const d = a.run ? runDir(a.run) : null; if (a.run && !d) return fail(res, 404, 'That analysis is no longer available. Please run it again.'), true;
      let mdl = null; if (d) { try { mdl = JSON.parse(fs.readFileSync(path.join(d, 'model.json'), 'utf8')).model; } catch { return fail(res, 404, 'That analysis is no longer available.'), true; } }
      try {
        if (route === 'addon/coverletter') {
          if (!mdl) return fail(res, 400, 'Run an analysis first; the cover letter is written from your rebuilt resume.'), true;
          const role = str(a.role, 120).trim(), company = str(a.company, 120).trim(); if (!role || !company || str(a.jd, 30000).trim().length < 80) return fail(res, 400, 'Company, role and the job description are required.'), true;
          return send(res, 200, await A.coverLetter({ apiKey: env.ANTHROPIC_API_KEY, mdl, company, role, jd: str(a.jd, 30000), tone: a.tone })), true;
        }
        const headline = str(a.headline, 400), about = str(a.about, 4000), experience = str(a.experience, 8000), role = str(a.role, 120).trim();
        if (!role) return fail(res, 400, 'Tell us the role you are aiming for.'), true; if ((headline + about + experience).trim().length < 60) return fail(res, 400, 'Paste your LinkedIn headline, About and experience text.'), true;
        return send(res, 200, await A.linkedin({ apiKey: env.ANTHROPIC_API_KEY, headline, about, experience, role, jd: str(a.jd, 30000), resumeModel: mdl })), true;
      } catch (e) { return userErr(e), true; }
    }
    return false;
  }
  // ---- college coordinators: listed in COORDINATOR_EMAILS (comma separated); no payment, no AI, nothing stored ----
  const coord = !!fresh && !!fresh.email_verified && String(env.COORDINATOR_EMAILS || '').toLowerCase().split(/[,\s;]+/).includes(String(fresh.email).toLowerCase());
  if (route === 'college/batch') {
    if (!coord) return fail(res, 404, 'Not found.'), true; if (!limiter.hit('batch:' + user.id, 10, HOUR)) return fail(res, 429, 'Too many batches this hour.'), true;
    const a = await readJson(req, 60 * 1024 * 1024); const files = Array.isArray(a.files) ? a.files.slice(0, 25) : []; const jdText = str(a.jd, 30000); const role = str(a.role, 120);
    if (!files.length) return fail(res, 400, 'Add at least one resume.'), true; if (jdText.trim().length < 80 || !role.trim()) return fail(res, 400, 'Role and job description are required.'), true;
    const jd = analyzeJD(jdText, { role, company: str(a.company, 120) }); const profile = PROFILES.workday || Object.values(PROFILES)[0]; const rows = [];
    for (const f of files) { let p; try { p = svc.stage({ fileName: f.fileName, fileB64: f.fileB64 }); rows.push(await A.batchRow(p, jd, profile)); } catch (e) { rows.push({ ok: false, msg: e.userInput ? e.message : 'Could not read this file.' }); } finally { if (p) try { fs.rmSync(path.dirname(p), { recursive: true, force: true }); } catch {} } }
    return send(res, 200, { summary: A.batchSummary(rows), rows, csv: A.batchCsv(rows), matchedAgainst: profile.name }), true;
  }
  return false;
}
module.exports = { handle };
