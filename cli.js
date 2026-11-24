#!/usr/bin/env node
'use strict';
const fs = require('fs');
const { analyze } = require('./engine/pipeline');
const a = Object.fromEntries(process.argv.slice(2).map((x) => { const m = x.match(/^--([^=]+)=(.*)$/); return m ? [m[1], m[2]] : [x.replace(/^--/, ''), true]; }));
(async () => {
  const jd = a.jdfile ? fs.readFileSync(a.jdfile, 'utf8') : a.jd;
  const r = await analyze({ file: a.resume, company: a.company, role: a.role, jd, applyUrl: a.url, apiKey: process.env.ANTHROPIC_API_KEY || undefined, outDir: a.out || 'novrant-output', onProgress: (s) => process.stderr.write('• ' + s + '\n') });
  if (a.json) fs.writeFileSync(a.json, JSON.stringify(r, null, 2));
  console.log(JSON.stringify({ ats: r.ats && r.ats.name, before: r.before && { fid: r.before.fidelity, match: r.before.match.score, overall: r.before.overall }, after: r.after && { fid: r.after.fidelity, match: r.after.match.score, overall: r.after.overall, minDocx: r.after.minDocx, minPdf: r.after.minPdf }, files: r.files, integrity: r.integrity && [r.integrity.document.ok, r.integrity.stuffing.ok, r.integrity.factual.ok], warnings: r.warnings }, null, 1));
})().catch((e) => { console.error(e); process.exit(1); });
