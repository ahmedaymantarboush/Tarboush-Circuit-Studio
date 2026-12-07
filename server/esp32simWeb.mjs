// Loopback-only web bridge for the optional esp32sim engine, for `npm start` / `vite preview` in a browser.
// It serves the same verified bytes the Electron IPC serves, through four fixed GET paths with no arguments:
//   /__esp32sim/status   /__esp32sim/engine   /__esp32sim/rom-esp32s3   /__esp32sim/rom-esp32
// plus, when a ROM fetcher is configured, the in-app download of the pinned mask ROM:
//   GET  /__esp32sim/rom-esp32s3-state   /__esp32sim/rom-esp32-state    { phase, bytes, total, message }
//   POST /__esp32sim/rom-esp32s3-fetch   /__esp32sim/rom-esp32-fetch    starts or resumes it, answers 202 at once
// The engine and ROM checks are the desktop ones (hash vs install.json / pin.json, size cap, regular file, no link), reused
// as they are. Nothing is served when a check fails. Requests must arrive over a loopback socket, with a loopback Host,
// and a same-origin fetch (Origin / Sec-Fetch-Site when sent). The page never supplies a path, name or hash.
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const { loadEngine } = require('../desktop/esp32simIpc.cjs');
const { loadRom } = require('../desktop/esp32simRom.cjs');

// Paths where the engine and ROM files live. Vite's ordinary static serving would hand them out without the checks above
// (a swapped or invalid file would be served as is), so any request that reaches them by any spelling is refused first.
const STORAGE_RE = /(^|\/)(desktop\/vendor|vendor\/esp32sim|\.cache\/esp32sim[\w.-]*|engines\/esp32sim)(\/|$)/;
export function isEngineStoragePath(rawUrl) {
  let p = String(rawUrl || '').split('#')[0].split('?')[0];
  for (let i = 0; i < 5; i++) {
    let d;
    try { d = decodeURIComponent(p); } catch { return true; } // a malformed escape is refused, not interpreted
    if (d === p) break;
    p = d;
  }
  if (/\0/.test(p)) return true;
  p = p.replace(/\\/g, '/').replace(/\/{2,}/g, '/').replace(/\/\.(?=\/|$)/g, '').toLowerCase();
  const segs = []; for (const x of p.split('/')) { if (x === '..') segs.pop(); else segs.push(x); }
  return STORAGE_RE.test(segs.join('/')) || STORAGE_RE.test(p);
}
export function denyEngineStorage(req, res, next) {
  if (!isEngineStoragePath(req.url)) return next();
  res.statusCode = 404;
  res.setHeader('Content-Type', 'text/plain');
  res.setHeader('Cache-Control', 'no-store');
  res.end('Not found.');
}

export const WEB_PREFIX = '/__esp32sim/';
const ROMS = { 'rom-esp32s3': 'esp32s3_rev0_rom.elf', 'rom-esp32': 'esp32_rev300_rom.elf' };
const LOOPBACK_SOCKET = new Set(['127.0.0.1', '::1', '::ffff:127.0.0.1']);
const HOST_RE = /^(localhost|127\.0\.0\.1|\[::1\])(:\d{1,5})?$/i;

export function isLoopbackRequest(req) {
  const addr = req.socket && req.socket.remoteAddress;
  if (!addr || !LOOPBACK_SOCKET.has(addr)) return false;
  const host = req.headers.host;
  if (typeof host !== 'string' || !HOST_RE.test(host)) return false;
  const origin = req.headers.origin;
  if (origin !== undefined && origin !== `http://${host}` && origin !== `https://${host}`) return false;
  const site = req.headers['sec-fetch-site'];
  if (site !== undefined && site !== 'same-origin') return false;
  return true;
}

const FETCH_RE = /^rom-(esp32s3|esp32)-(state|fetch)$/;

export function createEsp32simWebApi({ engineDir, romDir, romPolicy, romFetch }) {
  const send = (res, code, type, body) => {
    res.statusCode = code;
    res.setHeader('Content-Type', type);
    res.setHeader('Cache-Control', 'no-store');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Cross-Origin-Resource-Policy', 'same-origin');
    res.end(body);
  };
  const fail = (res, code, msg) => send(res, code, 'application/json', JSON.stringify({ ok: false, message: msg }));
  return function esp32simWeb(req, res, next) {
    const url = req.url || '';
    if (!url.startsWith(WEB_PREFIX)) return next();
    if (!isLoopbackRequest(req)) return fail(res, 403, 'Not allowed.');
    const name = url.slice(WEB_PREFIX.length);
    if (!/^[a-z0-9-]{1,20}$/.test(name)) return fail(res, 404, 'Not found.'); // also rejects a query string, a path and ..
    const fm = FETCH_RE.exec(name);
    if (fm) {
      // The download endpoints: the page names one of two fixed ROMs and nothing else. A start is a POST so a prefetch, a
      // link or an <img> cannot begin a download; a state read is a GET. The fetcher itself never takes a URL from the page.
      if (!romFetch) return fail(res, 404, 'The ROM downloader is not available.');
      const romName = `rom-${fm[1]}`;
      try {
        if (fm[2] === 'state') {
          if (req.method !== 'GET') return fail(res, 405, 'GET only.');
          return send(res, 200, 'application/json', JSON.stringify(romFetch.state(romName)));
        }
        if (req.method !== 'POST') return fail(res, 405, 'POST only.');
        return send(res, 202, 'application/json', JSON.stringify(romFetch.start(romName)));
      } catch { return fail(res, 500, 'Failed.'); }
    }
    if (req.method !== 'GET') return fail(res, 405, 'GET only.');
    try {
      if (name === 'status') {
        const e = loadEngine(engineDir);
        return send(res, 200, 'application/json', JSON.stringify(e.installed ? e.info : { installed: false }));
      }
      if (name === 'engine') {
        const e = loadEngine(engineDir);
        if (!e.installed) return fail(res, 404, 'The esp32sim engine is not installed.');
        return send(res, 200, 'application/wasm', e.bytes['esp32sim.wasm']);
      }
      if (Object.hasOwn(ROMS, name)) {
        if (!romDir || !romPolicy) return fail(res, 404, 'The ROM is not configured.');
        let r;
        try { r = loadRom(romDir, ROMS[name], romPolicy); } catch { return fail(res, 404, 'The ROM is not installed or failed its check.'); }
        return send(res, 200, 'application/octet-stream', r);
      }
      return fail(res, 404, 'Not found.');
    } catch {
      return fail(res, 500, 'Failed.');
    }
  };
}
