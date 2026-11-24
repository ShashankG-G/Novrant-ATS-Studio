'use strict';
/** Local web mode: same UI in a browser (for the Novrant website demo / testing). Binds to 127.0.0.1 only. */
const http = require('http'); const fs = require('fs'); const path = require('path'); const os = require('os');
const svc = require('./service');
const ROOT = path.join(__dirname, 'renderer'); const OUT = path.join(os.tmpdir(), 'novrant-web-out');
const MIME = { '.html': 'text/html; charset=utf-8', '.css': 'text/css', '.js': 'text/javascript', '.svg': 'image/svg+xml', '.png': 'image/png', '.pdf': 'application/pdf', '.docx': 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', '.md': 'text/markdown; charset=utf-8', '.txt': 'text/plain; charset=utf-8' };
const channels = new Map();
function body(req) { return new Promise((res, rej) => { const c = []; let n = 0; req.on('data', (d) => { n += d.length; if (n > 40e6) { rej(new Error('too large')); req.destroy(); } else c.push(d); }); req.on('end', () => { try { res(JSON.parse(Buffer.concat(c).toString() || '{}')); } catch (e) { rej(e); } }); }); }
const send = (res, code, obj) => { res.writeHead(code, { 'content-type': 'application/json', 'cache-control': 'no-store' }); res.end(JSON.stringify(obj)); };
const server = http.createServer(async (req, res) => {
  const u = new URL(req.url, 'http://x');
  try {
    if (req.method === 'GET' && u.pathname === '/api/progress') { res.writeHead(200, { 'content-type': 'text/event-stream', 'cache-control': 'no-store', connection: 'keep-alive' }); channels.set(u.searchParams.get('id'), res); req.on('close', () => channels.delete(u.searchParams.get('id'))); res.write(': ok\n\n'); return; }
    if (req.method === 'GET' && u.pathname === '/api/file') { const f = path.resolve(u.searchParams.get('p') || ''); if (!f.startsWith(OUT + path.sep) || !fs.existsSync(f)) { res.writeHead(404); return res.end('not found'); } res.writeHead(200, { 'content-type': MIME[path.extname(f)] || 'application/octet-stream', 'content-disposition': `${u.searchParams.get('dl') ? 'attachment' : 'inline'}; filename="${path.basename(f)}"` }); return fs.createReadStream(f).pipe(res); }
    if (req.method === 'GET' && u.pathname === '/healthz') { res.writeHead(200); return res.end('ok'); }
    if (req.method === 'POST' && u.pathname.startsWith('/api/')) {
      const fn = u.pathname.slice(5); const a = await body(req);
      if (fn === 'health') return send(res, 200, { ok: true }); if (fn === 'companies') return send(res, 200, svc.companies()); if (fn === 'detect') return send(res, 200, svc.detect(a)); if (fn === 'peek') return send(res, 200, await svc.peek(a)); if (fn === 'jdPreview') return send(res, 200, svc.jdPreview(a));
      if (fn === 'analyze') { const ch = a.progressId; const r = await svc.run(a, OUT, (s) => { const c = channels.get(ch); if (c) c.write(`data: ${JSON.stringify(s)}\n\n`); }); return send(res, 200, r); }
      return send(res, 404, { error: 'unknown' });
    }
    let p = u.pathname === '/' ? '/index.html' : u.pathname; const f = path.normalize(path.join(ROOT, p)); if (!f.startsWith(ROOT)) { res.writeHead(403); return res.end(); }
    if (!fs.existsSync(f)) { res.writeHead(404); return res.end('not found'); } res.writeHead(200, { 'content-type': MIME[path.extname(f)] || 'application/octet-stream' }); fs.createReadStream(f).pipe(res);
  } catch (e) { send(res, 500, { error: String(e.message || e).replace(/sk-ant-[A-Za-z0-9_-]+/g, '***') }); }
});
const port = Number(process.env.PORT || 4173); const host = process.env.HOST || '127.0.0.1'; server.listen(port, host, () => console.log(`Novrant ATS Studio (web mode) http://${host}:${port}`));
module.exports = server;
