// Probe server: the app's real header logic (desktop/security.cjs) over a fixture. Test fixture only, not packaged.
const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');
const { securityHeadersFor, ESP32SIM_WORKER_PATH } = require('../../desktop/security.cjs');

async function startProbe(wasmPath) {
  let deniedHits = 0;
  const denied = http.createServer((_q, res) => { deniedHits++; res.statusCode = 204; res.end(); });
  await new Promise((r) => denied.listen(0, '127.0.0.1', r));
  const files = {
    '/': ['text/html', fs.readFileSync(path.join(__dirname, 'probe.html'))],
    '/probe.html': ['text/html', fs.readFileSync(path.join(__dirname, 'probe.html'))],
    '/page.js': ['text/javascript', fs.readFileSync(path.join(__dirname, 'page.js'))],
    [ESP32SIM_WORKER_PATH]: ['text/javascript', fs.readFileSync(path.join(__dirname, 'worker.js'))],
    '/engine.wasm': ['application/wasm', fs.readFileSync(wasmPath)],
  };
  let onResult; const result = new Promise((r) => { onResult = r; });
  const server = http.createServer((req, res) => {
    if (req.method === 'POST' && req.url === '/result') { let b = ''; req.on('data', (c) => (b += c)); req.on('end', () => { res.statusCode = 204; res.end(); try { onResult(JSON.parse(b)); } catch { onResult(null); } }); return; }
    for (const [k, v] of Object.entries(securityHeadersFor(req.url))) res.setHeader(k, v);
    if (req.url === '/denied-hits') { res.setHeader('Content-Type', 'application/json'); return res.end(JSON.stringify(deniedHits)); }
    const hit = files[req.url.split('?')[0]];
    if (!hit) { res.statusCode = 404; return res.end(); }
    res.setHeader('Content-Type', hit[0]); res.end(hit[1]);
  });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  return { result, port: server.address().port, deniedPort: denied.address().port, close: () => { server.close(); denied.close(); } };
}
module.exports = { startProbe };
