'use strict';
const fs = require('fs'); const os = require('os'); const path = require('path'); const { execFileSync } = require('child_process');
const { makeAll } = require('./fixtures/make');
const GEN = path.join(__dirname, 'fixtures', 'generated');
const JD = (n) => fs.readFileSync(path.join(__dirname, 'fixtures', 'jd', n), 'utf8');
const REAL = process.env.REAL_RESUME || '/mnt/user-data/uploads/68813566-Shashank_Resume.pdf';
let made = false; async function fixtures() { if (!made) { await makeAll(GEN); made = true; } return GEN; }
const tmp = (p = 'novrant-test-') => fs.mkdtempSync(path.join(os.tmpdir(), p));
function oracle(file) { return JSON.parse(execFileSync('python3', [path.join(__dirname, 'oracles', 'oracle.py'), file], { maxBuffer: 1 << 26 }).toString()); }
const KEY = process.env.ANTHROPIC_API_KEY || '';
module.exports = { fixtures, GEN, JD, REAL, tmp, oracle, KEY };
