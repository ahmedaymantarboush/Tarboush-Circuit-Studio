'use strict';
// Real Wi-Fi mode, slice 1: pure policy. No sockets, no DNS, no electron. Nothing here is wired or active.
// Design: docs/notes/wifi-real-mode-design.md (4.2 URL rules, 4.3 network targets, 4.8 header allowlist).
// Everything fails closed: a string this module cannot classify with certainty is rejected, never interpreted.

const SCHEMES = new Map([['https', 443], ['mqtts', 8883], ['wss', 443]]);
const MAX_URL = 2048;
const MAX_HEADER_BYTES = 16 * 1024;
const MAX_HEADER_VALUE = 8 * 1024;

const fail = (reason) => ({ ok: false, reason });

// ---------- addresses ----------
function parseIPv4Strict(s) {
  if (!/^\d{1,3}(\.\d{1,3}){3}$/.test(s)) return null;
  const parts = s.split('.');
  const out = [];
  for (const p of parts) {
    if (p.length > 1 && p[0] === '0') return null; // octal-looking or padded: ambiguous
    const n = Number(p);
    if (n > 255) return null;
    out.push(n);
  }
  return out;
}

function parseIPv6Strict(s) {
  if (typeof s !== 'string' || s.includes('%') || !/^[0-9a-fA-F:.]+$/.test(s) || s.length > 45) return null;
  let tail = null;
  let str = s;
  const lastColon = str.lastIndexOf(':');
  if (str.includes('.')) {
    tail = parseIPv4Strict(str.slice(lastColon + 1));
    if (!tail) return null;
    str = `${str.slice(0, lastColon + 1)}0:0`; // placeholder for the two groups the dotted quad occupies
  }
  const halves = str.split('::');
  if (halves.length > 2) return null;
  const toGroups = (h) => (h === '' ? [] : h.split(':'));
  const head = toGroups(halves[0]);
  const rest = halves.length === 2 ? toGroups(halves[1]) : [];
  const all = [...head, ...rest];
  if (all.some((g) => !/^[0-9a-fA-F]{1,4}$/.test(g))) return null;
  let groups;
  if (halves.length === 2) {
    const missing = 8 - all.length;
    if (missing < 1) return null; // '::' must stand for at least one group
    groups = [...head, ...Array(missing).fill('0'), ...rest];
  } else {
    if (all.length !== 8) return null;
    groups = all;
  }
  const g = groups.map((x) => parseInt(x, 16));
  if (tail) { g[6] = (tail[0] << 8) | tail[1]; g[7] = (tail[2] << 8) | tail[3]; }
  return g;
}

const V4_DENY = [
  [[0, 0, 0, 0], 8], [[10, 0, 0, 0], 8], [[100, 64, 0, 0], 10], [[127, 0, 0, 0], 8], [[169, 254, 0, 0], 16],
  [[172, 16, 0, 0], 12], [[192, 0, 0, 0], 24], [[192, 0, 2, 0], 24], [[192, 88, 99, 0], 24], [[192, 168, 0, 0], 16],
  [[198, 18, 0, 0], 15], [[198, 51, 100, 0], 24], [[203, 0, 113, 0], 24], [[224, 0, 0, 0], 4], [[240, 0, 0, 0], 4],
];
const v4num = (a) => ((a[0] << 24) | (a[1] << 16) | (a[2] << 8) | a[3]) >>> 0;
function v4Denied(a) {
  const n = v4num(a);
  for (const [base, bits] of V4_DENY) {
    const mask = bits === 0 ? 0 : (0xffffffff << (32 - bits)) >>> 0;
    if ((n & mask) === (v4num(base) & mask)) return true;
  }
  return false;
}

// IPv6: ONLY global unicast 2000::/3 is considered, minus the special-use blocks inside it. Everything outside 2000::/3
// (loopback, unspecified, ULA, link-local, multicast, IPv4-mapped ::ffff:0:0/96, NAT64 64:ff9b::/96, ...) is denied by default.
function v6Denied(g) {
  if ((g[0] & 0xe000) !== 0x2000) return true;
  if (g[0] === 0x2001 && g[1] < 0x0200) return true; // 2001::/23 IETF protocol assignments (Teredo, ORCHID, benchmarking, ...)
  if (g[0] === 0x2001 && g[1] === 0x0db8) return true; // 2001:db8::/32 documentation
  if (g[0] === 0x2002) return true; // 2002::/16 6to4: embeds an IPv4 address we would have to trust
  if (g[0] === 0x3fff && (g[1] & 0xf000) === 0) return true; // 3fff::/20 documentation
  return false;
}

/** Classify one address string. ok only for a globally routable unicast address in canonical syntax. */
function classifyAddress(addr) {
  if (typeof addr !== 'string' || addr === '') return fail('empty address');
  if (addr.includes(':')) {
    const g = parseIPv6Strict(addr);
    if (!g) return fail('unparseable or ambiguous IPv6 address');
    return v6Denied(g) ? fail('IPv6 address is not globally routable unicast') : { ok: true, family: 6 };
  }
  const a = parseIPv4Strict(addr);
  if (!a) return fail('unparseable or ambiguous IPv4 address');
  return v4Denied(a) ? fail('IPv4 address is not globally routable unicast') : { ok: true, family: 4 };
}

/** The resolver answer set: every address must pass, and an empty set fails. One bad address fails the lookup. */
function checkResolved(addrs) {
  if (!Array.isArray(addrs) || addrs.length === 0) return fail('no addresses');
  if (addrs.length > 64) return fail('too many addresses');
  for (const a of addrs) {
    const r = classifyAddress(a);
    if (!r.ok) return fail(`address refused: ${r.reason}`);
  }
  return { ok: true };
}

// ---------- URLs ----------
function parseHost(raw) {
  if (raw.startsWith('[')) {
    if (!raw.endsWith(']')) return fail('malformed IPv6 host');
    const inner = raw.slice(1, -1);
    const g = parseIPv6Strict(inner);
    if (!g) return fail('unparseable or ambiguous IPv6 host');
    return { ok: true, host: inner.toLowerCase(), literal: 6, display: `[${inner.toLowerCase()}]` };
  }
  if (!/^[A-Za-z0-9.-]+$/.test(raw)) return fail('host has characters other than ASCII letters, digits, dot and hyphen');
  const host = raw.toLowerCase();
  if (host.length > 253) return fail('host too long');
  if (host.endsWith('.')) return fail('trailing dot in host');
  const labels = host.split('.');
  for (const l of labels) {
    if (l.length < 1 || l.length > 63) return fail('bad label length in host');
    if (l.startsWith('-') || l.endsWith('-')) return fail('label starts or ends with a hyphen');
  }
  const last = labels[labels.length - 1];
  if (/^(\d+|0x[0-9a-f]*)$/i.test(last)) {
    // Looks like an IPv4 address in some syntax (decimal, octal, hex, short form): accept ONLY the strict dotted quad.
    return parseIPv4Strict(host) ? { ok: true, host, literal: 4, display: host } : fail('ambiguous IPv4 syntax (decimal, octal, hex or short form)');
  }
  return { ok: true, host, literal: 0, display: host };
}

/** Parse an https, mqtts or wss URL under the design rules. Returns { ok, scheme, host, port, origin, path } or { ok:false, reason }. */
function parseUrl(input, { allowPath = true } = {}) {
  if (typeof input !== 'string') return fail('url must be a string');
  if (input.length === 0 || input.length > MAX_URL) return fail('url empty or longer than 2 KiB');
  if (/[\u0000-\u0020\u007f-\uffff\\]/.test(input)) return fail('url has control, space, non-ASCII or backslash characters');
  const m = /^([A-Za-z][A-Za-z0-9+.-]*):\/\/([^/?#]*)([^#]*)(#.*)?$/.exec(input);
  if (!m) return fail('not an absolute url with an authority');
  const scheme = m[1].toLowerCase();
  if (!SCHEMES.has(scheme)) return fail(`scheme ${scheme} is not allowed (https, mqtts and wss only)`);
  if (m[4] !== undefined) return fail('fragments are not allowed');
  const authority = m[2];
  if (authority.includes('@')) return fail('credentials in the url are not allowed');
  if (authority === '') return fail('empty host');
  let hostPart = authority; let portPart = null;
  if (authority.startsWith('[')) {
    const close = authority.indexOf(']');
    if (close < 0) return fail('malformed IPv6 host');
    hostPart = authority.slice(0, close + 1);
    const after = authority.slice(close + 1);
    if (after !== '') { if (!after.startsWith(':')) return fail('malformed authority'); portPart = after.slice(1); }
  } else if (authority.includes(':')) {
    const i = authority.lastIndexOf(':');
    hostPart = authority.slice(0, i); portPart = authority.slice(i + 1);
    if (hostPart.includes(':')) return fail('unbracketed IPv6 host');
  }
  let port = SCHEMES.get(scheme);
  if (portPart !== null) {
    if (!/^[1-9]\d{0,4}$/.test(portPart)) return fail('port must be a plain decimal number');
    port = Number(portPart);
    if (port > 65535) return fail('port out of range');
  }
  const h = parseHost(hostPart);
  if (!h.ok) return h;
  if (h.literal) { const c = classifyAddress(h.host); if (!c.ok) return fail(`host address refused: ${c.reason}`); }
  const path = m[3] === '' ? '/' : (m[3].startsWith('?') ? `/${m[3]}` : m[3]);
  if (!allowPath && path !== '/') return fail('an origin must not carry a path');
  if (path.includes('%2e') || path.includes('%2E') || /(^|\/)\.\.?(\/|\?|$)/.test(path)) return fail('dot segments in the path are not allowed');
  return { ok: true, scheme, host: h.host, port, origin: `${scheme}://${h.display}:${port}`, path };
}

/** The allowlist is exact scheme + host + port. No wildcards. An empty list reaches nothing. */
function makeAllowlist(origins) {
  const set = new Set();
  if (!Array.isArray(origins)) throw new Error('allowlist: array required');
  if (origins.length > 32) throw new Error('allowlist: at most 32 origins');
  for (const o of origins) {
    const p = parseUrl(o, { allowPath: false });
    if (!p.ok) throw new Error(`allowlist: ${p.reason}`);
    set.add(p.origin);
  }
  return {
    origins: () => [...set],
    /** Returns the parsed url when its origin is listed, else a refusal. */
    check(url) {
      const p = parseUrl(url);
      if (!p.ok) return p;
      return set.has(p.origin) ? p : fail('origin is not on the allowlist');
    },
  };
}

// ---------- headers (4.8) ----------
const DENY_HEADERS = new Set(['host', 'connection', 'upgrade', 'transfer-encoding', 'content-length', 'expect', 'te', 'trailer', 'keep-alive', 'cookie', 'set-cookie', 'forwarded', 'via', 'origin', 'referer', 'content-encoding', 'accept-encoding', 'range', 'if-range']);
const ALLOW_HEADERS = new Set(['accept', 'accept-language', 'content-type', 'if-none-match', 'if-modified-since', 'cache-control', 'user-agent']);
const CREDENTIAL_HEADERS = new Set(['authorization', 'x-api-key']);

/** Validate the headers a firmware asks for. Rejects (never silently drops) so the firmware sees a failure. */
function checkHeaders(headers, { credentialsGranted = false } = {}) {
  if (headers === null || typeof headers !== 'object' || Array.isArray(headers)) return fail('headers must be an object');
  let total = 0; const out = {}; const seen = new Set();
  for (const [name, value] of Object.entries(headers)) {
    if (!/^[A-Za-z0-9-]{1,64}$/.test(name)) return fail('bad header name');
    const lower = name.toLowerCase();
    if (seen.has(lower)) return fail('duplicate header');
    seen.add(lower);
    if (lower.startsWith('proxy-') || lower.startsWith('sec-') || DENY_HEADERS.has(lower)) return fail(`header ${lower} is set by the broker or denied`);
    if (CREDENTIAL_HEADERS.has(lower)) { if (!credentialsGranted) return fail(`header ${lower} needs a credentials grant`); }
    else if (!ALLOW_HEADERS.has(lower)) return fail(`header ${lower} is not on the allowlist`);
    if (typeof value !== 'string' || value.length > MAX_HEADER_VALUE || /[\u0000-\u001f\u007f-\uffff]/.test(value)) return fail(`bad value for header ${lower}`);
    total += name.length + value.length + 4;
    if (total > MAX_HEADER_BYTES) return fail('headers larger than 16 KiB');
    out[lower] = value;
  }
  return { ok: true, headers: out };
}

const METHODS_READ = new Set(['GET']);
const METHODS_MUTATE = new Set(['POST', 'PUT', 'PATCH', 'DELETE']);
/** Method check against a grant's mutate flag. HEAD/OPTIONS and anything else are refused in v1. */
function checkMethod(method, { mutateGranted = false } = {}) {
  if (typeof method !== 'string') return fail('method must be a string');
  if (METHODS_READ.has(method)) return { ok: true };
  if (METHODS_MUTATE.has(method)) return mutateGranted ? { ok: true } : fail(`${method} needs the separate change grant`);
  return fail('method not allowed');
}

/** The method for a redirect hop. 307 and 308 keep the method (which must itself be granted). 301, 302 and 303 are followed only
 *  for a GET, as a GET: a mutating call is never rewritten into something else and a GET is never turned into a mutating call. */
function redirectMethod(status, method) {
  if (status === 307 || status === 308) return { ok: true, method };
  if ((status === 301 || status === 302 || status === 303) && method === 'GET') return { ok: true, method: 'GET' };
  return fail(`redirect status ${status} is not followed for ${method}`);
}

module.exports = { classifyAddress, checkResolved, parseUrl, makeAllowlist, checkHeaders, checkMethod, redirectMethod, parseIPv4Strict, parseIPv6Strict, MAX_URL, SCHEMES };
