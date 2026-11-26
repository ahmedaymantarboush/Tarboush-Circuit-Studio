// Probe server: the app's real header logic (desktop/security.cjs) over a fixture. Test fixture only, not packaged.
// Counts every request that reaches it per path: same-origin /<mode>/counted, plus a second "denied endpoint" server that counts
// plain requests and WebSocket upgrades per path. A blocked probe must leave its counter at 0, the control run must raise it.
const http = require('node:http');
const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');
const { securityHeadersFor, ESP32SIM_WORKER_PATH } = require('../../desktop/security.cjs');

async function startProbe(wasmPath) {
  const counts = {};
  const bump = (k) => { counts[k] = (counts[k] || 0) + 1; };
  const denied = http.createServer((req, res) => { bump('denied:' + req.url.split('?')[0]); res.statusCode = 204; res.setHeader('Access-Control-Allow-Origin', '*'); res.end(); });
  denied.on('upgrade', (req, socket) => {
    bump('denied-upgrade:' + req.url.split('?')[0]);
    const key = crypto.createHash('sha1').update(req.headers['sec-websocket-key'] + '258EAFA5-E914-47DA-95CA-C5AB0DC85B11').digest('base64');
    socket.write('HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Accept: ' + key + '\r\n\r\n');
    socket.on('error', () => {});
  });
  await new Promise((r) => denied.listen(0, '127.0.0.1', r));
  const rd = (f) => fs.readFileSync(path.join(__dirname, f));
  const html = ['text/html', rd('probe.html')];
  const files = {
    '/restricted.html': html, '/control.html': html,
    '/page.js': ['text/javascript', rd('page.js')],
    [ESP32SIM_WORKER_PATH]: ['text/javascript', rd('worker.js')],
    '/control/worker.js': ['text/javascript', rd('worker.js')],
    '/engine.wasm': ['application/wasm', fs.readFileSync(wasmPath)],
  };
  const waiters = {};
  const result = (mode) => (waiters[mode] ||= (() => { let f; const p = new Promise((r) => { f = r; }); return { p, f }; })()).p;
  const server = http.createServer((req, res) => {
    const url = req.url.split('?')[0];
    if (req.method === 'POST' && url === '/result') { let b = ''; req.on('data', (c) => (b += c)); req.on('end', () => { res.statusCode = 204; res.end(); let o = null; try { o = JSON.parse(b); } catch {} result(o && o.mode); waiters[o && o.mode].f(o); }); return; }
    // the control run gets NO security headers, so it shows each API works when allowed
    if (!url.startsWith('/control')) for (const [k, v] of Object.entries(securityHeadersFor(req.url))) res.setHeader(k, v);
    if (url === '/counts') { res.setHeader('Content-Type', 'application/json'); return res.end(JSON.stringify(counts)); }
    if (/^\/(restricted|control)\/counted$/.test(url)) { bump('same:' + url); res.statusCode = 204; return res.end(); }
    const hit = files[url];
    if (!hit) { res.statusCode = 404; return res.end(); }
    res.setHeader('Content-Type', hit[0]); res.end(hit[1]);
  });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  return { result, counts: () => ({ ...counts }), port: server.address().port, deniedPort: denied.address().port, close: () => { server.close(); denied.close(); } };
}
module.exports = { startProbe };
