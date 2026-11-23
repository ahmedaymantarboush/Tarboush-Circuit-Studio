// Unofficial fallback: replays a user-captured Gemini web-UI "batchexecute" request with our own conversation.
// This is Google's private, undocumented RPC (not the Gemini API): it can break or be rejected at any time and
// may not comply with Google's terms — it is opt-in, per user, and the captured session never lives in source control.
import fs from 'node:fs';
import path from 'node:path';

const FETCH_RE = /^\s*fetch\(\s*("(?:\\.|[^"\\])*")\s*,\s*(\{[\s\S]*\})\s*\)\s*;?\s*$/;
const HOST = 'gemini.google.com';

export class WebRpcError extends Error {}

/** Parse a DevTools "Copy as fetch" snippet of a Gemini web RPC call. */
export function parseCapture(text) {
  const m = FETCH_RE.exec(String(text ?? ''));
  if (!m) throw new WebRpcError('Could not parse it. In gemini.google.com DevTools → Network → send a message → right-click the batchexecute request → Copy → Copy as fetch.');
  let url, options;
  try {
    url = JSON.parse(m[1]);
    options = JSON.parse(m[2]);
  } catch {
    throw new WebRpcError('The pasted fetch(...) is not valid JSON-style text. Copy it again as “Copy as fetch” (not “Node.js fetch”).');
  }
  if (String(options.method ?? 'GET').toUpperCase() !== 'POST') throw new WebRpcError('Expected an HTTP POST request.');
  const u = new URL(url);
  if (u.protocol !== 'https:' || u.hostname !== HOST) throw new WebRpcError(`Only https://${HOST} requests are accepted.`);
  if (typeof options.body !== 'string') throw new WebRpcError('The request has no form body.');
  const form = [...new URLSearchParams(options.body).entries()];
  const fReq = form.find(([k]) => k === 'f.req')?.[1];
  if (!fReq) throw new WebRpcError('Missing f.req in the request body.');
  let frame, inner, payload;
  try {
    frame = JSON.parse(fReq);
    inner = JSON.parse(frame[0][0][1]);
    payload = JSON.parse(inner[1]);
    if (!Array.isArray(payload.contents)) throw new Error('no contents');
  } catch {
    throw new WebRpcError('Unexpected f.req structure — capture a plain chat message request (rpcids=q4uTj).');
  }
  return { url, headers: { ...(options.headers ?? {}) }, referrer: options.referrer, form, frame, inner, payload };
}

const enc = (s) => encodeURIComponent(s).replace(/%20/g, '%20');

/** Build the POST for a conversation. Keeps the captured wrapper, headers and tokens; replaces contents + system prompt, drops tools. */
export function buildRequest(cap, contents, systemInstruction, seq = 0) {
  const payload = { ...cap.payload, contents };
  delete payload.tools;
  if (systemInstruction) payload.systemInstruction = { parts: [{ text: systemInstruction }] };
  const inner = [...cap.inner];
  inner[1] = JSON.stringify(payload);
  const frame = JSON.parse(JSON.stringify(cap.frame));
  frame[0][0][1] = JSON.stringify(inner);
  const body = cap.form.map(([k, v]) => `${enc(k)}=${enc(k === 'f.req' ? JSON.stringify(frame) : v)}`).join('&');
  const url = new URL(cap.url);
  const reqid = Number(url.searchParams.get('_reqid'));
  if (Number.isFinite(reqid) && reqid > 0) url.searchParams.set('_reqid', String(reqid + 100000 * (seq + 1)));
  return {
    url: url.toString(),
    init: {
      method: 'POST',
      body,
      headers: {
        Referer: cap.referrer ?? `https://${HOST}/`,
        Origin: `https://${HOST}`,
        Accept: '*/*',
        'User-Agent': 'Mozilla/5.0 (compatible; TarboushStudio/1.0)',
        ...cap.headers,
      },
    },
  };
}

// ───────── response parsing (length-prefixed batchexecute frames, nested JSON strings) ─────────

function* jsonValues(raw) {
  let text = raw.replace(/^\uFEFF/, '');
  if (text.startsWith(")]}'")) text = text.slice(text.indexOf('\n') + 1);
  const candidates = [text.trim(), ...text.split(/\r?\n/).map((l) => l.trim()).filter((l) => l.startsWith('[') || l.startsWith('{'))];
  const seen = new Set();
  for (const c of candidates) {
    if (seen.has(c)) continue;
    seen.add(c);
    try {
      yield JSON.parse(c);
    } catch {
      /* not a JSON line */
    }
  }
}

const joinParts = (parts) => parts.filter((p) => p && typeof p.text === 'string').map((p) => p.text).join('').trim();

function findModelText(node, depth = 0) {
  if (depth > 14) return null;
  if (typeof node === 'string') {
    const s = node.trim();
    if (s.startsWith('{') || s.startsWith('[')) {
      try {
        return findModelText(JSON.parse(s), depth + 1);
      } catch {
        return null;
      }
    }
    return null;
  }
  if (Array.isArray(node)) {
    for (const c of node) {
      const t = findModelText(c, depth + 1);
      if (t) return t;
    }
    return null;
  }
  if (node && typeof node === 'object') {
    if (Array.isArray(node.candidates)) {
      for (const cand of node.candidates) {
        const parts = cand?.content?.parts;
        if (Array.isArray(parts)) {
          const t = joinParts(parts);
          if (t) return t;
        }
      }
    }
    if (node.role === 'model' && Array.isArray(node.parts)) {
      const t = joinParts(node.parts);
      if (t) return t;
    }
    for (const v of Object.values(node)) {
      const t = findModelText(v, depth + 1);
      if (t) return t;
    }
  }
  return null;
}

export function extractReply(raw) {
  for (const v of jsonValues(raw)) {
    const t = findModelText(v);
    if (t) return t;
  }
  if (raw.includes('accounts.google.com') || /Sign in/i.test(raw.slice(0, 2000))) {
    throw new WebRpcError('Google asked for a sign-in: the captured session is no longer valid. Capture a fresh request.');
  }
  throw new WebRpcError('Google answered, but the response format was not recognised.');
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

export class GeminiWebSession {
  /** @param {{dataDir:string, fetchImpl?: typeof fetch, retries?: number, timeoutMs?: number}} opts */
  constructor(opts) {
    this.file = path.join(opts.dataDir, 'gemini-web-capture.txt');
    this.fetchImpl = opts.fetchImpl ?? fetch;
    this.retries = opts.retries ?? 2;
    this.timeoutMs = opts.timeoutMs ?? 60000;
    this.seq = 0;
  }

  load() {
    try {
      return parseCapture(fs.readFileSync(this.file, 'utf8'));
    } catch (e) {
      if (e instanceof WebRpcError) throw e;
      return null;
    }
  }

  configured() {
    try {
      return this.load() !== null;
    } catch {
      return false;
    }
  }

  save(text) {
    if (!text) {
      fs.rmSync(this.file, { force: true });
      return;
    }
    parseCapture(text); // validate before touching disk
    fs.mkdirSync(path.dirname(this.file), { recursive: true });
    fs.writeFileSync(this.file, text, { mode: 0o600 });
  }

  async generate(contents, systemInstruction) {
    const cap = this.load();
    if (!cap) throw new WebRpcError('No Gemini web session is configured.');
    for (let attempt = 0; ; attempt++) {
      const { url, init } = buildRequest(cap, contents, systemInstruction, this.seq++);
      try {
        const res = await this.fetchImpl(url, { ...init, signal: AbortSignal.timeout(this.timeoutMs) });
        const text = await res.text();
        if (!res.ok) {
          if ([429, 500, 502, 503, 504].includes(res.status) && attempt < this.retries) {
            await sleep(Math.min(2 ** attempt * 1000, 8000));
            continue;
          }
          const why = [400, 401, 403].includes(res.status) ? 'the captured session token expired or was rejected — capture a fresh request' : 'remote error';
          throw new WebRpcError(`Gemini web RPC HTTP ${res.status}: ${why}.`);
        }
        return extractReply(text);
      } catch (e) {
        if (e instanceof WebRpcError) throw e;
        if (attempt < this.retries) {
          await sleep(Math.min(2 ** attempt * 1000, 8000));
          continue;
        }
        throw new WebRpcError(`Network error talking to Google: ${e?.message ?? e}`);
      }
    }
  }
}
