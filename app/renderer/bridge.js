'use strict';
// In the desktop app the preload script defines window.novrant. In a browser (web mode) talk to the local server instead.
if (!window.novrant) {
  const post = async (fn, body) => { const r = await fetch('/api/' + fn, { method: 'POST', headers: { 'content-type': 'application/json' }, credentials: 'same-origin', body: JSON.stringify(body || {}) }); const j = await r.json().catch(() => ({})); if (!r.ok) throw Object.assign(new Error(j.error || 'Request failed'), { status: r.status, data: j }); return j; };
  let apiKey = ''; let model = 'claude-sonnet-5-5';
  window.novrant = { mode: 'web',
    companies: () => post('companies'), templates: () => fetch('/api/templates', { credentials: 'same-origin' }).then(async (r) => { const j = await r.json().catch(() => ({})); if (!r.ok) throw Object.assign(new Error(j.error || 'Could not load templates.'), { status: r.status }); return j; }), render: (a) => post('render', a), detect: (a) => post('detect', a), peek: (a) => post('peek', a), jdPreview: (a) => post('jdPreview', a),
    analyze: (a, onProgress) => { const id = Math.random().toString(36).slice(2); const es = new EventSource('/api/progress?id=' + id); es.onmessage = (e) => onProgress && onProgress(JSON.parse(e.data)); return post('analyze', { ...a, progressId: id }).finally(() => es.close()); },
    getSettings: async () => ({ hasKey: !!apiKey, apiKey, model, encrypted: false }), setSettings: async (v) => { if ('apiKey' in v) apiKey = v.apiKey; if (v.model) model = v.model; return true; },
    openFolder: async () => true, openFile: async (f) => { window.open('/api/file?p=' + encodeURIComponent(f), '_blank'); return ''; }, copy: async (t) => { await navigator.clipboard.writeText(t); return true; },
    saveAs: async (from, name) => { const a = document.createElement('a'); a.href = '/api/file?dl=1&p=' + encodeURIComponent(from); a.download = name; a.click(); return true; },
    pickFile: async () => null };
}
if (!window.novrant.jdPreview) window.novrant.jdPreview = async () => ({ skills: [] });
