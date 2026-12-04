'use strict';
// Runs the offline suites (no API key needed) and writes reports/TEST_REPORT.md
const { spawnSync } = require('child_process'); const fs = require('fs'); const path = require('path');
const root = path.join(__dirname, '..'); const suites = fs.readdirSync(path.join(root, 'tests')).filter((f) => /^(0[1-5789]|1[0-3]).*\.test\.js$/.test(f)).sort();
const rows = []; let fail = 0;
for (const s of suites) { const r = spawnSync(process.execPath, ['--test', path.join('tests', s)], { cwd: root, encoding: 'utf8' }); const o = r.stdout + r.stderr; const g = (k) => +(o.match(new RegExp('# ' + k + ' (\\d+)')) || [0, 0])[1]; rows.push({ s, pass: g('pass'), fail: g('fail'), ms: Math.round(g('duration_ms')) }); fail += g('fail') + (r.status && !g('pass') ? 1 : 0); if (g('fail')) console.log(o.split('\n').filter((l) => /^\s*not ok/.test(l)).join('\n')); }
const md = ['# Novrant ATS Studio — offline test report', '', `Generated ${new Date().toISOString()}`, '', '| Suite | Pass | Fail |', '|---|---|---|', ...rows.map((r) => `| ${r.s} | ${r.pass} | ${r.fail} |`), '', `**Total: ${rows.reduce((a, r) => a + r.pass, 0)} passed, ${fail} failed.**`, ''].join('\n');
fs.mkdirSync(path.join(root, 'reports'), { recursive: true }); fs.writeFileSync(path.join(root, 'reports', 'TEST_REPORT.md'), md); console.log(md); process.exit(fail ? 1 : 0);
