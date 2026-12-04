'use strict';
const crypto = require('crypto');
/** Stripe Checkout (hosted page) via REST: no card data ever touches this server. */
async function createCheckout({ secret, user, publicUrl, priceId, amountCents = 2499, currency = 'usd', fetchImpl = fetch }) {
  const f = new URLSearchParams();
  f.set('mode', 'payment'); f.set('success_url', `${publicUrl}/app?paid=1`); f.set('cancel_url', `${publicUrl}/app?canceled=1`);
  f.set('client_reference_id', user.id); f.set('customer_email', user.email); f.set('metadata[user_id]', user.id); f.set('payment_intent_data[metadata][user_id]', user.id);
  f.set('line_items[0][quantity]', '1');
  if (priceId) f.set('line_items[0][price]', priceId);
  else { f.set('line_items[0][price_data][currency]', currency); f.set('line_items[0][price_data][unit_amount]', String(amountCents)); f.set('line_items[0][price_data][product_data][name]', 'Novrant ATS Studio — full access'); }
  const r = await fetchImpl('https://api.stripe.com/v1/checkout/sessions', { method: 'POST', headers: { authorization: `Bearer ${secret}`, 'content-type': 'application/x-www-form-urlencoded', 'idempotency-key': crypto.randomUUID() }, body: f });
  const j = await r.json(); if (!r.ok || !j.url) throw new Error('stripe_error'); return { url: j.url, id: j.id };
}
/** Verifies the Stripe-Signature header (HMAC-SHA256 over `${t}.${rawBody}`) with a replay window. */
function verifyWebhook(rawBody, header, secret, { now = Date.now, toleranceSec = 300 } = {}) {
  if (!secret || !header) return null;
  const p = {}; for (const kv of String(header).split(',')) { const i = kv.indexOf('='); if (i > 0) (p[kv.slice(0, i)] = p[kv.slice(0, i)] || []).push(kv.slice(i + 1)); }
  const t = Number((p.t || [])[0]); if (!t || Math.abs(now() / 1000 - t) > toleranceSec) return null;
  const expected = crypto.createHmac('sha256', secret).update(`${t}.${rawBody}`).digest('hex');
  if (!(p.v1 || []).some((s) => s.length === expected.length && crypto.timingSafeEqual(Buffer.from(s), Buffer.from(expected)))) return null;
  try { return JSON.parse(rawBody); } catch { return null; }
}
module.exports = { createCheckout, verifyWebhook };
