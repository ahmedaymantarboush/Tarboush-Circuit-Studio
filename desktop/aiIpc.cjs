'use strict';
// IPC for the AI assistant. The API key lives only in the main process (encrypted with the OS keychain through
// safeStorage, like the GitHub token). The page can save or clear a key and ask main to make one HTTP request on its
// behalf; main adds the key itself. There is no channel that returns a key, and replies are scrubbed of it.
// Secure-store behaviour on Windows and macOS is unverified (tested only with a fake safeStorage).
const { createTokenStore } = require('./tokenStore.cjs');
const { redact, redactError } = require('./redact.cjs');
const nodeDns = require('node:dns');
const nodeNet = require('node:net');
const nodeHttp = require('node:http');
const nodeHttps = require('node:https');

const GEMINI_BASE = 'https://generativelanguage.googleapis.com/v1beta/';
const PROVIDERS = new Set(['gemini', 'openai-compat']);
const MAX_BODY = 2 * 1024 * 1024;
const MAX_RESPONSE = 8 * 1024 * 1024;
const TIMEOUT_MS = 180000;
const LOOPBACK = new Set(['127.0.0.1', 'localhost', '[::1]']);

const PROVIDER = { type: 'string', max: 32, provider: true };
const SPECS = {
  'ai:status': { keys: { provider: PROVIDER }, required: ['provider'] },
  'ai:saveKey': { keys: { provider: PROVIDER, key: { type: 'string', max: 512 }, baseUrl: { type: 'string', max: 300 } }, required: ['provider', 'key'] },
  'ai:clearKey': { keys: { provider: PROVIDER }, required: ['provider'] },
  'ai:request': {
    keys: { provider: PROVIDER, baseUrl: { type: 'string', max: 300 }, url: { type: 'string', max: 2000 }, method: { type: 'string', max: 8 }, body: { type: 'string', max: MAX_BODY }, requestId: { type: 'string', max: 64, id: true } },
    required: ['provider', 'url', 'method', 'requestId'],
  },
  'ai:cancel': { keys: { requestId: { type: 'string', max: 64, id: true } }, required: ['requestId'] },
};
const CHANNELS = Object.keys(SPECS);

function validateKey(k) {
  if (typeof k !== 'string' || k.length < 8 || k.length > 512 || !/^[\x21-\x7e]+$/.test(k)) throw new Error('The key must be 8 to 512 visible characters with no spaces.');
  return k;
}

// An openai-compat key is stored together with the origin it was saved for ("origin|key"), so it can only be sent there.
function isPrivateHost(h) {
  const host = h.replace(/^\[|\]$/g, '').toLowerCase();
  if (parseIp(host)) return isPrivateIp(host); // every IP literal, v4 or v6, judged by the same rule set
  const bare = host.replace(/\.+$/, '');
  return bare !== host || bare === 'localhost' || bare.endsWith('.localhost') || bare.endsWith('.local') || bare.endsWith('.internal');
}
// Parses an IP literal: returns { v4: [o1,o2,o3,o4] } or { v6: 16 bytes }, or null when it is not an IP.
// IPv6 handles :: compression and a trailing embedded IPv4 (mapped and compatible forms, e.g. 0:0:0:0:0:ffff:7f00:1).
function parseIp(ip) {
  const a = String(ip).toLowerCase();
  const v4m = a.match(/^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/);
  if (v4m) { const o = v4m.slice(1).map(Number); return o.every((x) => x <= 255) ? { v4: o } : null; }
  if (!a.includes(':')) return null;
  let parts = a.split(':');
  let v4tail = null;
  const last = parts[parts.length - 1];
  if (last.includes('.')) {
    const m = last.match(/^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/);
    if (!m) return null;
    v4tail = m.slice(1).map(Number);
    if (!v4tail.every((x) => x <= 255)) return null;
    parts = parts.slice(0, -1);
  }
  // One '::' compression mark at most: interior (a single empty segment), at the very start ('', '', rest) or at
  // the very end (rest, '', ''). A lone leading or trailing colon ('1:', ':1') is not an address.
  const empties = parts.map((x, i) => (x === '' ? i : -1)).filter((i) => i >= 0);
  let head = []; let tail = []; let compressed = false;
  if (empties.length === 0) { head = parts; }
  else if (empties.length === 1) {
    const i = empties[0];
    if (i === 0 || i === parts.length - 1) return null;
    head = parts.slice(0, i); tail = parts.slice(i + 1); compressed = true;
  } else if (empties.length === 2 && empties[1] === empties[0] + 1 && (empties[0] === 0 || empties[1] === parts.length - 1)) {
    head = parts.slice(0, empties[0]); tail = parts.slice(empties[1] + 1); compressed = true;
  } else return null;
  const hex = head.concat(tail);
  if (hex.some((x) => !/^[0-9a-f]{1,4}$/.test(x))) return null;
  const need = v4tail ? 6 : 8;
  let words = hex.map((x) => parseInt(x, 16));
  if (!compressed && words.length !== need) return null;
  if (compressed) {
    const missing = need - words.length;
    if (missing < 0) return null;
    words = head.map((x) => parseInt(x, 16)).concat(new Array(missing).fill(0), tail.map((x) => parseInt(x, 16)));
  }
  const bytes = [];
  for (const w of words) { bytes.push((w >> 8) & 0xff, w & 0xff); }
  if (v4tail) bytes.push(v4tail[0], v4tail[1], v4tail[2], v4tail[3]);
  return bytes.length === 16 ? { v6: bytes } : null;
}

function isPrivateV4(o) {
  const [a, b, c, d] = o;
  return a === 0 || a === 10 || a === 127 || (a === 169 && b === 254) || (a === 172 && b >= 16 && b <= 31)
    || (a === 192 && b === 168) || a >= 224 || (a === 100 && b >= 64 && b <= 127) // CGNAT, multicast+, broadcast 255.255.255.255
    || (a === 192 && b === 0 && c === 0) // 192.0.0.0/24 (IETF protocol assignments)
    || (a === 198 && (b === 18 || b === 19)) // 198.18.0.0/15 benchmarking
    || (a === 255 && b === 255 && c === 255 && d === 255);
}

// A resolved IP (not a hostname string). Anything not globally routable is refused: this is what stops DNS
// rebinding, where a public-looking name resolves to a private address.
function isPrivateIp(ip) {
  const p = parseIp(ip);
  if (!p) return true; // unparseable is not a public IP: refuse
  if (p.v4) return isPrivateV4(p.v4);
  const b = p.v6;
  if (b.slice(0, 12).every((x) => x === 0)) return true; // ::/96 incl. :: and ::1 and the deprecated v4-compatible form
  if (b.slice(0, 10).every((x) => x === 0) && b[10] === 0xff && b[11] === 0xff) return isPrivateV4(b.slice(12)); // ::ffff:0:0/96 mapped: judge the embedded v4
  if (b[0] === 0x00 && b[1] === 0x64 && b[2] === 0xff && b[3] === 0x9b) return true; // 0064:ff9b::/96 NAT64
  if (b[0] === 0x20 && b[1] === 0x02) return true; // 2002::/16 6to4
  if ((b[0] & 0xfe) === 0xfc) return true; // fc00::/7 ULA
  if (b[0] === 0xfe && (b[1] & 0xc0) === 0x80) return true; // fe80::/10 link-local
  if (b[0] === 0xfe && (b[1] & 0xc0) === 0xc0) return true; // fec0::/10 site-local
  if (b[0] === 0xff) return true; // ff00::/8 multicast
  return false;
}

// A fetch-shaped transport that pins DNS: the hostname is resolved once, every result must be a public IP, and the
// connection goes to that pinned IP through a custom lookup, so the TLS stack never resolves the name again (SNI and
// the Host header still carry the hostname). The lookup honours options.all (Node 20+/Electron ask for the array
// form). Rebinding to a private address after a public answer gets nothing.
function createPinnedFetch({ resolveImpl, httpImpl = nodeHttp, httpsImpl = nodeHttps } = {}) {
  const resolve = resolveImpl || ((h) => nodeDns.promises.lookup(h, { all: true, verbatim: true }));
  return function pinnedFetch(url, init = {}) {
    const u = new URL(url);
    const mod = u.protocol === 'http:' ? httpImpl : httpsImpl;
    const host = u.hostname.replace(/^\[|\]$/g, '');
    return Promise.resolve()
      .then(async () => {
        const opts = { method: init.method || 'GET', headers: init.headers || {} };
        if (u.protocol === 'https:' && nodeNet.isIP(host) === 0 && !LOOPBACK.has(u.hostname)) {
          const raw = await resolve(host);
          const list = (Array.isArray(raw) ? raw : [raw]).map((x) => (typeof x === 'string' ? { address: x, family: nodeNet.isIP(x) } : x));
          if (list.length === 0 || list.some((x) => !x || isPrivateIp(x.address))) throw new Error('That server name resolves to a private network address, which is not allowed.');
          const first = list[0];
          opts.lookup = (_h, o, cb) => (o && o.all ? cb(null, [{ address: first.address, family: first.family }]) : cb(null, first.address, first.family));
          opts.servername = host;
        }
        return opts;
      })
      .then((opts) => new Promise((done, fail) => {
        const req = mod.request(u, opts, (res) => {
          const chunks = [];
          let n = 0;
          res.on('data', (c) => {
            n += c.length;
            if (n > MAX_RESPONSE) req.destroy(Object.assign(new Error('The reply was too large.'), { name: 'AiResponseError' }));
            else chunks.push(c);
          });
          res.on('end', () => {
            try {
              const nullBody = res.statusCode === 204 || res.statusCode === 205 || res.statusCode === 304; // Response forbids a body on these
              done(new Response(nullBody ? null : Buffer.concat(chunks), { status: res.statusCode, headers: res.headers }));
            } catch (e) { fail(e); }
          });
          res.on('error', fail);
        });
        const onAbort = () => req.destroy(Object.assign(new Error('aborted'), { name: 'AbortError' }));
        if (init.signal) { if (init.signal.aborted) onAbort(); else init.signal.addEventListener('abort', onAbort, { once: true }); }
        req.on('error', fail);
        if (init.body !== undefined) req.write(init.body);
        req.end();
      }));
  };
}

function checkBase(baseUrl) {
  const b = parseUrl(baseUrl);
  const loop = b.protocol === 'http:' && LOOPBACK.has(b.hostname);
  if (!(b.protocol === 'https:' || loop)) throw new Error('Only https addresses, or http on this computer (localhost), are allowed.');
  if (b.protocol === 'https:' && isPrivateHost(b.hostname)) throw new Error('Private and link-local network addresses are not allowed.');
  return `${b.origin}${b.pathname.replace(/\/+$/, '')}/`;
}
function bindOrigin(baseUrl) {
  if (!baseUrl) throw new Error('A base URL is required to save a key for this provider.');
  return checkBase(baseUrl); // origin + path prefix, trailing slash
}
function splitBound(v) {
  if (!v) return { key: null, origin: null };
  const i = v.indexOf('\n');
  return i <= 0 ? { key: null, origin: null } : { origin: v.slice(0, i), key: v.slice(i + 1) };
}

function validate(spec, args) {
  if (args === null || typeof args !== 'object' || Array.isArray(args)) throw new Error('Invalid arguments.');
  const proto = Object.getPrototypeOf(args);
  if (proto !== Object.prototype && proto !== null) throw new Error('Invalid arguments.');
  const out = {};
  for (const k of Object.keys(args)) {
    const rule = spec.keys[k];
    if (!rule || !Object.prototype.hasOwnProperty.call(spec.keys, k)) throw new Error(`Unknown argument: ${k}`);
    const v = args[k];
    if (typeof v !== rule.type) throw new Error(`Invalid argument: ${k}`);
    if (rule.type === 'string') {
      if (v.length > rule.max) throw new Error(`Argument too long: ${k}`);
      if (rule.provider && !PROVIDERS.has(v)) throw new Error('Unknown AI provider.');
      if (rule.id && !/^[A-Za-z0-9_-]{8,64}$/.test(v)) throw new Error(`Invalid argument: ${k}`);
    }
    out[k] = v;
  }
  for (const k of spec.required || []) if (!(k in out)) throw new Error(`Missing argument: ${k}`);
  return out;
}

function parseUrl(s) {
  let u;
  try { u = new URL(s); } catch { throw new Error('Invalid URL.'); }
  if (u.username || u.password) throw new Error('Credentials in URLs are not allowed.');
  if (/%2e|%2f|%5c/i.test(u.pathname) || u.pathname.includes('..')) throw new Error('Invalid URL path.');
  return u;
}

/** Returns the exact URL string main may call, or throws. */
function checkTarget(a, savedBase) {
  const u = parseUrl(a.url);
  if (a.provider === 'gemini') {
    if (u.protocol !== 'https:' || u.hostname !== 'generativelanguage.googleapis.com' || u.port) throw new Error('This address is not allowed for Gemini.');
    if (!u.href.startsWith(GEMINI_BASE)) throw new Error('This address is not allowed for Gemini.');
    return u.href;
  }
  // With a saved key the base is the one stored with it; the page's baseUrl is ignored. Without a key nothing secret is sent.
  const base = savedBase || (a.baseUrl ? checkBase(a.baseUrl) : null);
  if (!base) throw new Error('A base URL is required.');
  const bu = new URL(base);
  if (u.origin !== bu.origin || !`${u.origin}${u.pathname}`.startsWith(bu.href)) throw new Error('The request address does not match the saved server address.');
  return u.href;
}

async function readLimited(res, max) {
  if (!res.body || typeof res.body.getReader !== 'function') {
    const t = await res.text();
    if (Buffer.byteLength(t) > max) throw new Error('The reply was too large.');
    return t;
  }
  const reader = res.body.getReader();
  const chunks = [];
  let n = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    n += value.byteLength;
    if (n > max) { try { await reader.cancel(); } catch { /* ignore */ } throw new Error('The reply was too large.'); }
    chunks.push(Buffer.from(value));
  }
  return Buffer.concat(chunks).toString('utf8');
}

function registerAiIpc({ ipcMain, isAppFrame, safeStorage, userDataDir, fetchImpl, resolveImpl }) {
  // Default transport is the DNS-pinning one; an injected fetchImpl (tests) bypasses pinning on purpose.
  const transport = fetchImpl || createPinnedFetch({ resolveImpl });
  const stores = new Map();
  const store = (p) => {
    if (!stores.has(p)) stores.set(p, createTokenStore({ safeStorage, userDataDir, blobName: `ai-key-${p}.bin`, validate: (v) => { if (v.length > 1000 || !/^[\x21-\x7e\n]+$/.test(v)) throw new Error('Invalid key.'); return v; } }));
    return stores.get(p);
  };
  const inflight = new Map();

  async function request(a) {
    if (a.method !== 'GET' && a.method !== 'POST') throw new Error('Method not allowed.');
    if (a.method === 'GET' && a.body !== undefined) throw new Error('GET takes no body.');
    let key = store(a.provider).get();
    let savedBase = null;
    // An openai-compat blob with no bound address (older or damaged) counts as not saved: no key is sent.
    if (a.provider === 'openai-compat' && key) { const sp = splitBound(key); key = sp.key; savedBase = sp.origin; }
    let url;
    try { url = checkTarget(a, savedBase); } catch (e) {
      if (savedBase) throw new Error('The saved key belongs to a different server address. Save the key again for this address.');
      throw e;
    }
    if (a.provider === 'gemini' && !key) throw new Error('No Gemini API key is saved. Add it in AI settings.');
    const headers = {};
    if (a.method === 'POST') headers['content-type'] = 'application/json';
    if (key) { if (a.provider === 'gemini') headers['x-goog-api-key'] = key; else headers.authorization = `Bearer ${key}`; }
    const ctl = new AbortController();
    inflight.set(a.requestId, ctl);
    const timer = setTimeout(() => ctl.abort(), TIMEOUT_MS);
    try {
      const res = await transport(url, { method: a.method, headers, body: a.method === 'POST' ? (a.body ?? '') : undefined, redirect: 'error', signal: ctl.signal });
      const len = Number(res.headers?.get?.('content-length'));
      if (Number.isFinite(len) && len > MAX_RESPONSE) throw new Error('The reply was too large.');
      const text = await readLimited(res, MAX_RESPONSE);
      return { status: res.status, body: redact(text, key ? [key] : []) };
    } finally {
      clearTimeout(timer);
      inflight.delete(a.requestId);
    }
  }

  const impl = {
    'ai:status': async (a) => {
      const st = store(a.provider).status();
      if (a.provider === 'openai-compat' && st.connected && !splitBound(store(a.provider).get()).key) return { ...st, connected: false };
      return st;
    },
    'ai:saveKey': async (a) => {
      validateKey(a.key);
      const v = a.provider === 'openai-compat' ? `${bindOrigin(a.baseUrl)}\n${a.key}` : a.key;
      store(a.provider).save(v);
      return store(a.provider).status();
    },
    'ai:clearKey': async (a) => { store(a.provider).clear(); return store(a.provider).status(); },
    'ai:request': request,
    'ai:cancel': async (a) => { const c = inflight.get(a.requestId); if (c) c.abort(); return null; },
  };

  for (const channel of CHANNELS) {
    ipcMain.handle(channel, async (event, args) => {
      const secrets = [];
      try {
        let ok = false;
        try { ok = !!isAppFrame(event); } catch { ok = false; }
        if (!ok) throw new Error('Not allowed from this page.');
        if (typeof args?.key === 'string') secrets.push(args.key);
        for (const p of PROVIDERS) { try { const raw = store(p).get(); const k = p === 'openai-compat' ? splitBound(raw).key : raw; if (raw) secrets.push(raw); if (k) secrets.push(k); } catch { /* ignore */ } }
        const clean = validate(SPECS[channel], args);
        const data = await impl[channel](clean);
        return { ok: true, data: JSON.parse(redact(JSON.stringify(data ?? null), secrets)) };
      } catch (e) {
        if (e && e.name === 'AbortError') return { ok: false, error: { message: 'Request cancelled.' } };
        return { ok: false, error: redactError(e, secrets) };
      }
    });
  }
}

module.exports = { registerAiIpc, CHANNELS, GEMINI_BASE, isPrivateHost, isPrivateIp, parseIp, createPinnedFetch, MAX_RESPONSE };
