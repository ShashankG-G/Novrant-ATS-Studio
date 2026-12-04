'use strict';
const crypto = require('crypto');

const sha256 = (s) => crypto.createHash('sha256').update(s).digest('hex');
const hmac = (secret, s) => crypto.createHmac('sha256', secret).update(s).digest('hex');
const safeEq = (a, b) => { const x = Buffer.from(String(a)), y = Buffer.from(String(b)); return x.length === y.length && crypto.timingSafeEqual(x, y); };
const newId = () => crypto.randomBytes(16).toString('hex');
const newToken = () => crypto.randomBytes(32).toString('base64url');

/** One account per real mailbox: lowercase, strip +tags, and strip dots / unify domain for Gmail. */
function normalizeEmail(raw) {
  const e = String(raw || '').trim().toLowerCase();
  if (e.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(e) || /[\r\n,;<>()"\\]/.test(e)) return null;
  let [local, domain] = e.split('@');
  local = local.split('+')[0];
  if (domain === 'googlemail.com') domain = 'gmail.com';
  if (domain === 'gmail.com') local = local.replace(/\./g, '');
  if (!local) return null;
  return `${local}@${domain}`;
}
const cleanEmail = (raw) => { const e = String(raw || '').trim(); return normalizeEmail(e) ? e.slice(0, 254) : null; };

const COMMON = new Set(['password', 'password1', 'password123', '1234567890', 'qwertyuiop', 'iloveyou12', 'letmein123', 'welcome123', 'admin12345', '0123456789', 'novrant123']);
function passwordProblem(pw) {
  if (typeof pw !== 'string') return 'Password is required.';
  if (pw.length < 10) return 'Use at least 10 characters.';
  if (pw.length > 128) return 'Use at most 128 characters.';
  if (COMMON.has(pw.toLowerCase()) || /^(.)\1+$/.test(pw)) return 'That password is too easy to guess.';
  if (!/[a-zA-Z]/.test(pw) || !/[0-9\W_]/.test(pw)) return 'Mix letters with at least one number or symbol.';
  return null;
}

const SCRYPT = { N: 32768, r: 8, p: 1, maxmem: 96 * 1024 * 1024 };
const scrypt = (pw, salt, len = 32, o = SCRYPT) => new Promise((res, rej) => crypto.scrypt(pw.normalize('NFKC'), salt, len, o, (e, k) => (e ? rej(e) : res(k))));
async function hashPassword(pw) { const salt = crypto.randomBytes(16); const k = await scrypt(pw, salt); return `scrypt$${SCRYPT.N}$${SCRYPT.r}$${SCRYPT.p}$${salt.toString('base64')}$${k.toString('base64')}`; }
let DUMMY; // verify against a dummy hash for unknown accounts so timing does not reveal which emails exist
async function verifyPassword(pw, stored) {
  if (!stored) { DUMMY = DUMMY || await hashPassword('dummy-password-for-timing'); stored = DUMMY; pw = pw + '\u0000'; }
  const [alg, N, r, p, salt, hash] = String(stored).split('$'); if (alg !== 'scrypt') return false;
  const k = await scrypt(pw, Buffer.from(salt, 'base64'), Buffer.from(hash, 'base64').length, { N: +N, r: +r, p: +p, maxmem: 96 * 1024 * 1024 });
  return crypto.timingSafeEqual(k, Buffer.from(hash, 'base64')) && stored !== DUMMY;
}
const makeCode = () => String(crypto.randomInt(0, 1000000)).padStart(6, '0');

/** Sliding-window limiter (in-memory: per instance). Persistent per-email throttles also live in the database. */
function createLimiter(now = Date.now) {
  const hits = new Map();
  const timer = setInterval(() => { const t = now(); for (const [k, v] of hits) if (!v.length || t - v[v.length - 1] > 3600e3) hits.delete(k); }, 60e3); timer.unref();
  return { hit(key, max, windowMs) { const t = now(); const a = (hits.get(key) || []).filter((x) => t - x < windowMs); if (a.length >= max) { hits.set(key, a); return false; } a.push(t); hits.set(key, a); return true; }, stop: () => clearInterval(timer) };
}
function parseCookies(h) { const o = {}; for (const part of String(h || '').split(';')) { const i = part.indexOf('='); if (i > 0) { const v = part.slice(i + 1).trim(); let d; try { d = decodeURIComponent(v); } catch { d = v; } o[part.slice(0, i).trim()] = d; } } return o; }
module.exports = { sha256, hmac, safeEq, newId, newToken, normalizeEmail, cleanEmail, passwordProblem, hashPassword, verifyPassword, makeCode, createLimiter, parseCookies };
