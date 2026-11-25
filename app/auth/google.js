'use strict';
const crypto = require('crypto');
const JWKS_URL = 'https://www.googleapis.com/oauth2/v3/certs';
let cache = { at: 0, keys: new Map() };
async function loadKeys(fetchImpl, now) {
  if (now() - cache.at < 3600e3 && cache.keys.size) return cache.keys;
  const r = await fetchImpl(JWKS_URL, { headers: { accept: 'application/json' } }); if (!r.ok) throw new Error('jwks');
  const j = await r.json(); const m = new Map(); for (const k of j.keys || []) if (k.kid && k.kty === 'RSA') m.set(k.kid, k);
  cache = { at: now(), keys: m }; return m;
}
/** Verifies a Google Sign-In ID token (signature, audience, issuer, expiry, verified email). Throws on any problem. */
async function verifyGoogleIdToken(idToken, { clientId, fetchImpl = fetch, now = Date.now } = {}) {
  if (!clientId) throw new Error('google_not_configured');
  const parts = String(idToken || '').split('.'); if (parts.length !== 3 || idToken.length > 4096) throw new Error('bad_token');
  const header = JSON.parse(Buffer.from(parts[0], 'base64url').toString()); const claims = JSON.parse(Buffer.from(parts[1], 'base64url').toString());
  if (header.alg !== 'RS256' || !header.kid) throw new Error('bad_alg');
  let keys = await loadKeys(fetchImpl, now); let jwk = keys.get(header.kid);
  if (!jwk) { cache.at = 0; keys = await loadKeys(fetchImpl, now); jwk = keys.get(header.kid); }
  if (!jwk) throw new Error('unknown_key');
  const ok = crypto.verify('RSA-SHA256', Buffer.from(parts[0] + '.' + parts[1]), crypto.createPublicKey({ key: jwk, format: 'jwk' }), Buffer.from(parts[2], 'base64url'));
  if (!ok) throw new Error('bad_signature');
  const t = Math.floor(now() / 1000);
  if (claims.aud !== clientId) throw new Error('bad_audience');
  if (!['accounts.google.com', 'https://accounts.google.com'].includes(claims.iss)) throw new Error('bad_issuer');
  if (!(claims.exp > t - 30) || (claims.iat && claims.iat > t + 300)) throw new Error('expired');
  if (!(claims.email_verified === true || claims.email_verified === 'true')) throw new Error('email_unverified');
  if (!claims.sub || !claims.email) throw new Error('missing_claims');
  return { sub: String(claims.sub), email: String(claims.email), name: claims.name ? String(claims.name).slice(0, 100) : '' };
}
module.exports = { verifyGoogleIdToken, _reset: () => { cache = { at: 0, keys: new Map() }; } };
