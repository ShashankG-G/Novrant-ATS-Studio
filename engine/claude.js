'use strict';
/** Minimal Anthropic Messages client. The key is passed per call and never written to disk by the engine. */
const URL_ = 'https://api.anthropic.com/v1/messages';
const D = { fetchImpl: null, timeoutMs: 120000 };
function setDefaults(o = {}) { if ('fetchImpl' in o) D.fetchImpl = o.fetchImpl; if ('timeoutMs' in o) D.timeoutMs = o.timeoutMs; }
async function ask({ apiKey, model = 'claude-sonnet-5-5', system, user, maxTokens = 3000, timeoutMs = D.timeoutMs, fetchImpl = D.fetchImpl || fetch }) {
  if (!apiKey) throw new Error('No API key');
  const ctl = new AbortController(); const t = setTimeout(() => ctl.abort(), timeoutMs);
  try {
    const r = await fetchImpl(URL_, { method: 'POST', signal: ctl.signal, headers: { 'x-api-key': apiKey, 'anthropic-version': '2023-06-01', 'content-type': 'application/json' }, body: JSON.stringify({ model, max_tokens: maxTokens, system, messages: [{ role: 'user', content: user }] }) });
    const body = await r.json().catch(() => ({}));
    if (!r.ok) throw new Error(`Claude API ${r.status}: ${(body.error && body.error.message) || 'request failed'}`.replace(apiKey, '***'));
    return { text: (body.content || []).map((c) => c.text || '').join(''), usage: body.usage || {}, model: body.model, stop: body.stop_reason };
  } finally { clearTimeout(t); }
}
function extractJSON(text) {
  const s = text.indexOf('{'); const e = text.lastIndexOf('}');
  if (s < 0 || e < 0) throw new Error('No JSON in model output');
  return JSON.parse(text.slice(s, e + 1));
}
/** Strict-JSON call: detects truncation (reasoning tokens share max_tokens), repairs, retries with a bigger budget. */
async function askJSON(o) {
  let budget = o.maxTokens || 4000; let lastErr; const usage = { input_tokens: 0, output_tokens: 0 };
  for (let attempt = 0; attempt < 3; attempt++) {
    const user = attempt === 0 ? o.user : o.user + `\n\nIMPORTANT: your previous reply could not be parsed as JSON (${lastErr}). Reply with ONE strictly valid JSON object only. Escape any inner double quotes as \\". No markdown fences, no commentary.`;
    const r = await ask({ ...o, user, maxTokens: budget });
    usage.input_tokens += r.usage.input_tokens || 0; usage.output_tokens += r.usage.output_tokens || 0;
    try { return { json: extractJSON(r.text), usage, attempts: attempt + 1 }; }
    catch (e) { lastErr = e.message.slice(0, 80); if (r.stop === 'max_tokens' || attempt === 0) budget = Math.min(budget * 2, 24000); }
  }
  throw new Error('Model did not return valid JSON after 3 attempts (' + lastErr + ')');
}
module.exports = { ask, askJSON, extractJSON, setDefaults };
