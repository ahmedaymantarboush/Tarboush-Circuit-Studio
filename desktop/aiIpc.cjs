'use strict';
// IPC for the AI assistant. The API key lives only in the main process (encrypted with the OS keychain through
// safeStorage, like the GitHub token). The page can save or clear a key and ask main to make one HTTP request on its
// behalf; main adds the key itself. There is no channel that returns a key, and replies are scrubbed of it.
// Secure-store behaviour on Windows and macOS is unverified (tested only with a fake safeStorage).
const { createTokenStore } = require('./tokenStore.cjs');
const { redact, redactError } = require('./redact.cjs');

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
function bindOrigin(baseUrl) {
  if (!baseUrl) throw new Error('A base URL is required to save a key for this provider.');
  const b = parseUrl(baseUrl);
  const loop = b.protocol === 'http:' && LOOPBACK.has(b.hostname);
  if (!(b.protocol === 'https:' || loop)) throw new Error('Only https addresses, or http on this computer (localhost), are allowed.');
  return b.origin;
}
function splitBound(v) {
  if (!v) return { key: null, origin: null };
  const i = v.indexOf('|');
  return i < 0 ? { key: v, origin: null } : { origin: v.slice(0, i), key: v.slice(i + 1) };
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
function checkTarget(a) {
  const u = parseUrl(a.url);
  if (a.provider === 'gemini') {
    if (u.protocol !== 'https:' || u.hostname !== 'generativelanguage.googleapis.com' || u.port) throw new Error('This address is not allowed for Gemini.');
    if (!u.href.startsWith(GEMINI_BASE)) throw new Error('This address is not allowed for Gemini.');
    return u.href;
  }
  if (!a.baseUrl) throw new Error('A base URL is required.');
  const b = parseUrl(a.baseUrl);
  const loop = b.protocol === 'http:' && LOOPBACK.has(b.hostname);
  if (!(b.protocol === 'https:' || loop)) throw new Error('Only https addresses, or http on this computer (localhost), are allowed.');
  const base = `${b.origin}${b.pathname.replace(/\/+$/, '')}/`;
  if (u.origin !== b.origin || !`${u.origin}${u.pathname}`.startsWith(base)) throw new Error('The request address does not match the base URL.');
  return u.href;
}

function registerAiIpc({ ipcMain, isAppFrame, safeStorage, userDataDir, fetchImpl = globalThis.fetch }) {
  const stores = new Map();
  const store = (p) => {
    if (!stores.has(p)) stores.set(p, createTokenStore({ safeStorage, userDataDir, blobName: `ai-key-${p}.bin`, validate: (v) => { if (v.length > 1000 || !/^[\x21-\x7e]+$/.test(v)) throw new Error('Invalid key.'); return v; } }));
    return stores.get(p);
  };
  const inflight = new Map();

  async function request(a) {
    if (a.method !== 'GET' && a.method !== 'POST') throw new Error('Method not allowed.');
    if (a.method === 'GET' && a.body !== undefined) throw new Error('GET takes no body.');
    const url = checkTarget(a);
    let key = store(a.provider).get();
    if (a.provider === 'openai-compat' && key) {
      const sp = splitBound(key);
      key = sp.key;
      if (sp.origin !== new URL(url).origin) throw new Error('The saved key belongs to a different server address. Save the key again for this address.');
    }
    if (a.provider === 'gemini' && !key) throw new Error('No Gemini API key is saved. Add it in AI settings.');
    const headers = {};
    if (a.method === 'POST') headers['content-type'] = 'application/json';
    if (key) { if (a.provider === 'gemini') headers['x-goog-api-key'] = key; else headers.authorization = `Bearer ${key}`; }
    const ctl = new AbortController();
    inflight.set(a.requestId, ctl);
    const timer = setTimeout(() => ctl.abort(), TIMEOUT_MS);
    try {
      const res = await fetchImpl(url, { method: a.method, headers, body: a.method === 'POST' ? (a.body ?? '') : undefined, redirect: 'error', signal: ctl.signal });
      const len = Number(res.headers?.get?.('content-length'));
      if (Number.isFinite(len) && len > MAX_RESPONSE) throw new Error('The reply was too large.');
      const text = await res.text();
      if (text.length > MAX_RESPONSE) throw new Error('The reply was too large.');
      return { status: res.status, body: redact(text, key ? [key] : []) };
    } finally {
      clearTimeout(timer);
      inflight.delete(a.requestId);
    }
  }

  const impl = {
    'ai:status': async (a) => store(a.provider).status(),
    'ai:saveKey': async (a) => {
      validateKey(a.key);
      const v = a.provider === 'openai-compat' ? `${bindOrigin(a.baseUrl)}|${a.key}` : a.key;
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
        for (const p of PROVIDERS) { try { const k = splitBound(store(p).get()).key; if (k) secrets.push(k); } catch { /* ignore */ } }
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

module.exports = { registerAiIpc, CHANNELS, GEMINI_BASE };
