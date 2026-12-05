// Pure network policy engine for the real-mode broker (docs/notes/real-mode-plan-2026-11-29.md and
// docs/notes/wifi-real-mode-design.md sections 4.2-4.6 and 4.8). No I/O, no Date.now, no randomness:
// every time value is injected by the caller. Nothing in this module can enable Real mode; it only
// answers policy questions for a broker that does not exist in any build yet.
// v1 is public-internet HTTPS only and credential-free: Security's 2026-11-29 CHANGES verdict (relayed by
// Main) reads "No persistent credentials via terminal/chat; use the secure credential route or keep v1
// credential-free" - this module takes credential-free, so credentials are not modelled here at all.

export const LIMITS = {
  urlBytes: 2048,
  bodyBytes: 256 * 1024,
  responseBytes: 1024 * 1024,
  headerBytes: 16 * 1024,
  wallMs: 10_000,
  activeGlobal: 4,
  activePerBoard: 2,
  perProjectPerMinute: 60,
  burst: 10,
  maxRedirects: 3,
  hiddenRevokeMs: 300_000,
  grantOriginsPerBook: 64,
  // A resolver answer set past this is refused whole, never truncated: a truncated set could hide a denied
  // address behind the cut. Ported from the desktop copy of this policy when that copy was deleted.
  resolvedAddresses: 64,
} as const;

export type NetMethod = 'GET' | 'HEAD' | 'POST' | 'PUT' | 'PATCH' | 'DELETE';

/** A canonical origin: lowercase host (punycode kept, IPv6 in brackets), explicit port always present. */
export interface Origin { scheme: 'https'; host: string; port: number }
export interface OriginGrant { origin: Origin; methods: ReadonlySet<NetMethod> }

export function originKey(o: Origin): string { return `${o.scheme}://${o.host}:${o.port}`; }

// ---------- hosts and addresses ----------

const isDigit = (c: string) => c >= '0' && c <= '9';

/** Strict dotted-quad parse: four decimal parts, no leading zeros, 0-255. Anything else is not an IPv4 literal. */
function parseIpv4(h: string): [number, number, number, number] | null {
  const parts = h.split('.');
  if (parts.length !== 4) return null;
  const out: number[] = [];
  for (const p of parts) {
    if (p.length < 1 || p.length > 3 || ![...p].every(isDigit)) return null;
    if (p.length > 1 && p[0] === '0') return null; // 01 looks octal: ambiguous, reject
    const v = Number(p);
    if (v > 255) return null;
    out.push(v);
  }
  return out as [number, number, number, number];
}

/** Strict IPv6 parse to eight 16-bit words. Rejects zone ids and every IPv4-embedded form outright. */
function parseIpv6(h: string): number[] | null {
  if (h.includes('%') || h.includes('.')) return null; // zone id, or embedded IPv4 (mapped, compatible, 6to4, NAT64 text forms)
  const halves = h.split('::');
  if (halves.length > 2) return null;
  const parseGroups = (s: string): number[] | null => {
    if (s === '') return [];
    const gs = s.split(':');
    const out: number[] = [];
    for (const g of gs) {
      if (!/^[0-9a-fA-F]{1,4}$/.test(g)) return null;
      out.push(parseInt(g, 16));
    }
    return out;
  };
  const head = parseGroups(halves[0]);
  if (head === null) return null;
  if (halves.length === 1) return head.length === 8 ? head : null;
  const tail = parseGroups(halves[1]);
  if (tail === null || head.length + tail.length > 7) return null;
  return [...head, ...Array(8 - head.length - tail.length).fill(0), ...tail];
}

function classifyIpv4(b: [number, number, number, number]): { ok: true } | { ok: false; class: string } {
  const [a, c1, c2] = [b[0], b[1], b[2]];
  const deny = (cls: string) => ({ ok: false as const, class: cls });
  if (a === 0 && c1 === 0 && c2 === 0 && b[3] === 0) return deny('unspecified');
  if (a === 0) return deny('this-network');
  if (a === 10) return deny('private');
  if (a === 100 && (c1 & 0xc0) === 64) return deny('cgnat');
  if (a === 127) return deny('loopback');
  if (a === 169 && c1 === 254) return deny('link-local'); // cloud metadata lives here
  if (a === 172 && (c1 & 0xf0) === 16) return deny('private');
  if (a === 192 && c1 === 0 && c2 === 0) return deny('reserved-protocol');
  if (a === 192 && c1 === 0 && c2 === 2) return deny('documentation');
  if (a === 192 && c1 === 88 && c2 === 99) return deny('reserved'); // 6to4 relay anycast, deprecated
  if (a === 192 && c1 === 168) return deny('private');
  if (a === 198 && (c1 & 0xfe) === 18) return deny('benchmarking');
  if (a === 198 && c1 === 51 && c2 === 100) return deny('documentation');
  if (a === 203 && c1 === 0 && c2 === 113) return deny('documentation');
  if ((a & 0xf0) === 224) return deny('multicast');
  if ((a & 0xf0) === 240) return deny('reserved'); // includes the 255.255.255.255 broadcast
  return { ok: true };
}

// Conservative POSITIVE gate (Security 2026-11-29, sourced): IANA allocates 2000::/3 as the only global
// unicast space (iana.org/assignments/ipv6-address-space); everything outside it fails. Inside it, a
// maintained special-purpose deny table applies (iana.org/assignments/iana-ipv6-special-registry).
// Deliberately stricter than IANA's globally-reachable exceptions: the whole 2001::/23 protocol block is
// denied, including its few reachable exceptions. That is a documented conservative denial, not a claim
// of full routing support.
function classifyIpv6(w: number[]): { ok: true } | { ok: false; class: string } {
  const deny = (cls: string) => ({ ok: false as const, class: cls });
  if (w.every((x) => x === 0)) return deny('unspecified');
  if (w.slice(0, 7).every((x) => x === 0) && w[7] === 1) return deny('loopback');
  // Embedded IPv4 transition forms are denied outright (plan section 4: rejected, not interpreted).
  if (w[0] === 0 && w[1] === 0 && w[2] === 0 && w[3] === 0 && w[4] === 0 && w[5] === 0xffff) return deny('embedded-ipv4'); // IPv4-mapped ::ffff/96
  if (w[0] === 0 && w[1] === 0 && w[2] === 0 && w[3] === 0 && w[4] === 0 && w[5] === 0) return deny('embedded-ipv4'); // IPv4-compatible ::/96 (all of it, not only ::/112)
  if ((w[0] & 0xffc0) === 0xfe80) return deny('link-local'); // fe80::/10
  if ((w[0] & 0xfe00) === 0xfc00) return deny('unique-local'); // fc00::/7
  if ((w[0] & 0xffc0) === 0xfec0) return deny('site-local'); // fec0::/10, deprecated
  if ((w[0] & 0xff00) === 0xff00) return deny('multicast');
  if (w[0] === 0x0100 && w[1] === 0 && w[2] === 0 && w[3] === 0) return deny('discard-only'); // 100::/64
  if (w[0] === 0x0064 && w[1] === 0xff9b) return deny('embedded-ipv4'); // NAT64 64:ff9b::/96 and 64:ff9b:1::/48
  // The positive gate: only 2000::/3 is global unicast. Anything else (incl. 4000::/3, 5f00::/16) fails.
  if ((w[0] & 0xe000) !== 0x2000) return deny('non-global');
  // Special-purpose deny table inside 2000::/3.
  if (w[0] === 0x2001 && w[1] === 0x0000) return deny('embedded-ipv4'); // Teredo 2001::/32
  if (w[0] === 0x2002) return deny('embedded-ipv4'); // 6to4
  if (w[0] === 0x2001 && (w[1] & 0xfe00) === 0) return deny('reserved-protocol'); // 2001::/23 (IETF protocol assignments; conservative: reachable exceptions denied too)
  if (w[0] === 0x2001 && w[1] === 0x0db8) return deny('documentation'); // 2001:db8::/32
  if (w[0] === 0x3fff && (w[1] & 0xf000) === 0) return deny('documentation'); // 3fff::/20
  return { ok: true };
}

/** Classify a literal address (no DNS here). Only globally routable unicast passes. */
export function classifyAddress(addr: string): { ok: true } | { ok: false; class: string } {
  const v4 = parseIpv4(addr);
  if (v4) return classifyIpv4(v4);
  const bare = addr.startsWith('[') && addr.endsWith(']') ? addr.slice(1, -1) : addr;
  if (bare.includes(':') && bare.includes('.')) return { ok: false, class: 'embedded-ipv4' }; // mapped/compatible text form
  const v6 = parseIpv6(bare);
  if (v6) return classifyIpv6(v6);
  return { ok: false, class: 'malformed' };
}

/** A DNS answer set is valid only whole: any one denied address fails the entire lookup. */
export function validateAnswerSet(addrs: readonly string[]): { ok: true } | { ok: false; class: string; address: string } {
  if (addrs.length === 0) return { ok: false, class: 'empty', address: '' };
  if (addrs.length > LIMITS.resolvedAddresses) return { ok: false, class: 'too-many', address: '' };
  for (const a of addrs) {
    const r = classifyAddress(a);
    if (!r.ok) return { ok: false, class: r.class, address: a };
  }
  return { ok: true };
}

/** Canonical lowercase IPv6 text with the longest zero run compressed (RFC 5952 style). */
export function canonIpv6(w: number[]): string {
  let bestStart = -1, bestLen = 0;
  for (let i = 0; i < 8;) {
    if (w[i] !== 0) { i++; continue; }
    let j = i; while (j < 8 && w[j] === 0) j++;
    if (j - i > bestLen) { bestStart = i; bestLen = j - i; }
    i = j;
  }
  if (bestLen < 2) bestStart = -1;
  const parts: string[] = [];
  for (let i = 0; i < 8; i++) {
    if (i === bestStart) { parts.push(''); i += bestLen - 1; if (i === 7) parts.push(''); continue; }
    parts.push(w[i].toString(16));
  }
  let out = parts.join(':');
  if (bestStart === 0) out = ':' + out;
  return out;
}

/** Canonical host for the allowlist and TLS: a reg-name, a strict IPv4 literal, or a bracketed strict IPv6 literal. */
export function canonicalizeHost(raw: string): { ok: true; host: string } | { ok: false; reason: string } {
  const no = (reason: string) => ({ ok: false as const, reason });
  if (raw.length === 0) return no('empty host');
  if (raw.startsWith('[')) {
    if (!raw.endsWith(']')) return no('bad IPv6 brackets');
    const w = parseIpv6(raw.slice(1, -1));
    if (!w) return no('the IPv6 literal is malformed, has a zone id, or embeds IPv4 (all rejected)');
    const cls = classifyIpv6(w);
    if (!cls.ok) return no(`the IPv6 literal is ${cls.class}: only globally routable addresses can be allowlisted`);
    return { ok: true, host: `[${canonIpv6(w)}]` };
  }
  const h0 = raw.toLowerCase();
  const lastLabel = h0.split('.').pop()!;
  const numericish = /^[0-9.]+$/.test(h0) || /^0x[0-9a-f]+$/i.test(lastLabel) || /^\d+$/.test(lastLabel);
  if (numericish) {
    // WHATWG ends-in-a-number rule: a numeric last label makes the host an IPv4 attempt, and only a strict quad passes.
    const v4 = parseIpv4(h0);
    if (!v4) return no('ambiguous IPv4 syntax is rejected, not interpreted');
    const cls = classifyIpv4(v4);
    if (!cls.ok) return no(`the IPv4 literal is ${cls.class}: only globally routable addresses can be allowlisted`);
    return { ok: true, host: v4.join('.') };
  }
  if (h0.length > 253 || h0.endsWith('.') || h0.startsWith('.')) return no('bad host name');
  if (!/^[a-z0-9.-]+$/.test(h0)) return no('the host name must be ASCII (punycode for IDN)');
  for (const label of h0.split('.')) {
    if (label.length === 0 || label.length > 63) return no('bad host label');
    if (label.startsWith('-') || label.endsWith('-')) return no('bad host label');
  }
  return { ok: true, host: h0 };
}

// ---------- URLs ----------

export interface ParsedUrl { origin: Origin; path: string }

/** Minimal relative-Location resolution (absolute, scheme-relative, path-absolute, relative with dot segments). */
export function resolveUrl(base: string, ref: string): string | null {
  if (ref.length > LIMITS.urlBytes + 64) return null; // a hostile Location header dies before any split/merge work
  if (/^[A-Za-z][A-Za-z0-9+.-]*:/.test(ref)) return ref; // an absolute URL with any scheme: parseHttpsUrl judges it
  const b = parseHttpsUrl(base);
  if (!b.ok) return null;
  const origin = `https://${b.origin.host}${b.origin.port === 443 ? '' : ':' + String(b.origin.port)}`;
  const basePath = b.path.split(/[?#]/)[0];
  const baseQuery = (b.path.match(/\?[^#]*/) ?? [''])[0];
  if (ref === '') return origin + basePath + baseQuery; // empty ref: the base, minus any fragment
  if (ref.startsWith('#')) return origin + basePath + baseQuery + ref; // fragment-only: path and query survive
  if (ref.startsWith('?')) return origin + basePath + ref; // query-only: the path survives, the query is replaced
  if (ref.startsWith('//')) return 'https:' + ref;
  const refPath = ref.split(/([?#])/)[0];
  const suffix = ref.slice(refPath.length);
  const dir = basePath.endsWith('/') ? basePath : basePath.slice(0, basePath.lastIndexOf('/') + 1);
  const joined = refPath.startsWith('/') ? refPath : dir + refPath;
  // Dot-segment removal follows WHATWG: a segment equal to '.', '..', or their %2e spellings (any case)
  // is a dot segment; a trailing dot segment (or trailing '/') keeps a trailing slash on the result.
  const segs: string[] = [];
  for (const seg of joined.split('/')) {
    const norm = seg.toLowerCase().replace(/%2e/g, '.');
    if (norm === '.') continue;
    if (norm === '..') { segs.pop(); continue; }
    segs.push(seg);
  }
  let path = segs.join('/');
  if (!path.startsWith('/')) path = '/' + path;
  const last = joined.split('/').pop()!.toLowerCase().replace(/%2e/g, '.');
  if ((last === '.' || last === '..' || joined.endsWith('/')) && !path.endsWith('/')) path += '/';
  return origin + path + suffix;
  // Known deltas vs WHATWG URL (verified by the differential battery in realmodePolicy.test.ts):
  // - backslash refs: WHATWG treats '\' as a path separator in special schemes. resolveUrl keeps it
  //   literal in the string it returns, but every resolved URL goes through parseHttpsUrl before use,
  //   whose real new URL serializer applies the same separator rule - so the wire form matches WHATWG.
  // - './%2e%2e/q' and the encoded dot-segment spellings are covered by the battery and match WHATWG.
}

// Cheap raw-input ceiling, BEFORE any regex/split/serialization allocation. This ceiling is for COST, not
// behavior: dot-segment removal can shrink a path without bound, so a raw input over the ceiling is refused
// even when its dot segments would have shrunk it under the 2 KiB wire cap. Hostile megabyte inputs die here
// for the cost of one length read; the serialized cap in parseHttpsUrl is the exact behavioral one.
const RAW_URL_CEILING = LIMITS.urlBytes + 64;

export function parseHttpsUrl(url: string): { ok: true; origin: Origin; path: string; href: string } | { ok: false; reason: string } {
  const no = (reason: string) => ({ ok: false as const, reason });
  if (url.length > RAW_URL_CEILING) return no('the URL is past the raw-input ceiling'); // cheap guard; the serialized cap below is the exact one
  if (/[\x00-\x20]/.test(url)) return no('spaces and control characters are never valid in a URL'); // a raw space/tab/newline must not reach the wire
  const m = /^([A-Za-z][A-Za-z0-9+.-]*):\/\/([^/?#]*)((?:[/?#].*)?)$/.exec(url); // the authority stops at / ? #
  if (!m) return no('not an absolute URL');
  if (m[1].toLowerCase() !== 'https') return no('https only: no plain http, no downgrade');
  const authority = m[2];
  if (authority.includes('@')) return no('URLs with embedded credentials are rejected');
  const bracket = authority.startsWith('[') ? authority.indexOf(']') : -1;
  const hostRaw = bracket >= 0 ? authority.slice(0, bracket + 1) : authority.split(':')[0];
  const portRaw = bracket >= 0 ? authority.slice(bracket + 1) : authority.slice(hostRaw.length);
  const hostR = canonicalizeHost(hostRaw);
  if (!hostR.ok) return no(hostR.reason);
  let port = 443;
  if (portRaw !== '') {
    if (!portRaw.startsWith(':') || !/^:(0|[1-9]\d{0,4})$/.test(portRaw)) return no('bad port'); // no leading zeros: :080 is refused, not read as 80
    port = Number(portRaw.slice(1));
    if (port < 1 || port > 65535) return no('bad port');
  }
  // Serialize with the REAL standard serializer (new URL) now that our strict prechecks passed - never a
  // homegrown 'WHATWG-exact' encode set (Security r3: the special-query set escapes even apostrophes).
  let u: URL;
  try { u = new URL(url); } catch { return no('the URL cannot be serialized'); }
  // href is the serialized outbound form over OUR canonical origin. The 2 KiB cap applies to THIS string -
  // the broker MUST send exactly href, never the raw input. Accepted hrefs are byte-stable under
  // new URL(href).href (pinned by a corpus invariant test).
  const originText = `https://${hostR.host}${port === 443 ? '' : ':' + String(port)}`;
  const href = originText + u.pathname + u.search + u.hash;
  if (href.length > LIMITS.urlBytes) return no('the serialized URL is past the 2 KiB cap'); // ASCII after encoding: length == wire bytes
  return { ok: true, origin: { scheme: 'https', host: hostR.host, port }, path: href.slice(originText.length), href };
}

// ---------- grants ----------

export function methodAllowed(grants: readonly OriginGrant[], origin: Origin, method: NetMethod): boolean {
  const key = originKey(origin);
  return grants.some((g) => originKey(g.origin) === key && g.methods.has(method));
}

/** Consent state for ONE (project, board, run) triple. A grant anywhere else is structurally invisible here. */
export class GrantBook {
  private readonly grants = new Map<string, OriginGrant>();
  private hiddenSince: number | null = null;
  private revoked = false;
  grant(origin: Origin, methods: ReadonlySet<NetMethod>): void {
    if (this.revoked) throw new Error('the session grant is revoked');
    // Snapshot and validate: the caller's objects must never alias our state (a later mutation changes nothing here).
    if (origin.scheme !== 'https') throw new Error('grant origin must be https');
    const h = canonicalizeHost(origin.host);
    if (!h.ok) throw new Error(`grant origin host rejected: ${h.reason}`);
    if (!Number.isInteger(origin.port) || origin.port < 1 || origin.port > 65535) throw new Error('grant origin port rejected');
    const VALID: readonly string[] = ['GET', 'HEAD', 'POST', 'PUT', 'PATCH', 'DELETE'];
    const ms = new Set<NetMethod>();
    for (const m of methods) {
      if (!VALID.includes(m)) throw new Error(`grant method rejected: ${String(m)}`);
      ms.add(m);
    }
    if (ms.size === 0) throw new Error('a grant with no methods is empty');
    const key = originKey({ scheme: 'https', host: h.host, port: origin.port });
    if (!this.grants.has(key) && this.grants.size >= LIMITS.grantOriginsPerBook) throw new Error('per-book grant origin cap reached: fail closed');
    this.grants.set(originKey({ scheme: 'https', host: h.host, port: origin.port }), Object.freeze({ origin: Object.freeze({ scheme: 'https' as const, host: h.host, port: origin.port }), methods: ms }));
  }
  revokeAll(): void { this.revoked = true; this.grants.clear(); }
  /** Read-only view of the LIVE grants for the transport (single source of truth, no mirrored list). Empty once
   *  revoked or past the hidden-revoke limit; frozen, with copied method sets, so a caller can never alias book state. */
  snapshot(now: number): readonly OriginGrant[] {
    if (this.revoked) return Object.freeze([]);
    if (this.hiddenSince !== null && now - this.hiddenSince >= LIMITS.hiddenRevokeMs) { this.revoked = true; this.grants.clear(); return Object.freeze([]); }
    return Object.freeze([...this.grants.values()].map((g) => Object.freeze({ origin: g.origin, methods: new Set(g.methods) as ReadonlySet<NetMethod> })));
  }
  noteHidden(now: number): void { if (this.hiddenSince === null) this.hiddenSince = now; }
  noteVisible(): void { this.hiddenSince = null; }
  isAllowed(origin: Origin, method: NetMethod, now: number): 'ok' | 'blocked' | 'revoked' {
    if (this.revoked) return 'revoked';
    if (this.hiddenSince !== null && now - this.hiddenSince >= LIMITS.hiddenRevokeMs) { this.revoked = true; this.grants.clear(); return 'revoked'; }
    const g = this.grants.get(originKey(origin));
    return g && g.methods.has(method) ? 'ok' : 'blocked';
  }
}

const IDENT = /^[A-Za-z0-9._-]{1,64}$/; // bounded, framed identifiers: no separator tricks, no flooding by length

/** Books keyed by the exact (project, board, run) triple: a grant from another project, board or run is never
 *  honored. Keys are NESTED MAPS, never concatenated strings: (ab,c,d) and (a,bc,d) are structurally distinct. */
export class GrantRegistry {
  private static readonly MAX_PROJECTS = 256;
  private static readonly MAX_BOARDS = 64;   // per project
  private static readonly MAX_RUNS = 64;     // per board
  private readonly projects = new Map<string, Map<string, Map<string, GrantBook>>>();
  /** Test-only introspection. */
  projectCount(): number { return this.projects.size; }
  book(triple: { projectId: string; boardId: string; runId: string }): GrantBook {
    for (const id of [triple.projectId, triple.boardId, triple.runId]) {
      if (!IDENT.test(id)) throw new Error(`bad identifier ${JSON.stringify(id)}: 1-64 chars of [A-Za-z0-9._-]`);
    }
    let boards = this.projects.get(triple.projectId);
    if (!boards) {
      if (this.projects.size >= GrantRegistry.MAX_PROJECTS) throw new Error('grant registry project cap reached: refusing a new project, fail closed');
      boards = new Map(); this.projects.set(triple.projectId, boards);
    }
    let runs = boards.get(triple.boardId);
    if (!runs) {
      if (boards.size >= GrantRegistry.MAX_BOARDS) throw new Error('grant registry board cap reached: refusing a new board, fail closed');
      runs = new Map(); boards.set(triple.boardId, runs);
    }
    let b = runs.get(triple.runId);
    if (!b) {
      if (runs.size >= GrantRegistry.MAX_RUNS) throw new Error('grant registry run cap reached: refusing a new run, fail closed');
      b = new GrantBook(); runs.set(triple.runId, b);
    }
    return b;
  }
  /** Lifecycle release: every grant of a project dies with its session, INCLUDING book handles a caller
   *  already holds (revokeAll before deletion, so a stale handle answers 'revoked', never 'ok').
   *  Fail closed: a re-created book starts empty. */
  release(projectId: string): void {
    const boards = this.projects.get(projectId);
    if (!boards) return;
    for (const runs of boards.values()) for (const b of runs.values()) b.revokeAll();
    this.projects.delete(projectId);
  }
}

// ---------- redirects ----------

export interface RedirectRequest { method: NetMethod; url: string }

export function redirectPlan(
  req: RedirectRequest, status: number, location: string, grants: readonly OriginGrant[], hops: number,
): { ok: true; next: RedirectRequest } | { ok: false; reason: string } {
  const no = (reason: string) => ({ ok: false as const, reason });
  if (!Number.isSafeInteger(hops) || hops < 0) return no('bad hop count'); // NaN, negative or fractional hops fail closed
  if (hops >= LIMITS.maxRedirects) return no('too many redirects');
  if (![301, 302, 303, 307, 308].includes(status)) return no('not a redirect status'); // a 2xx/4xx/5xx with a Location header is not a redirect
  const resolved = resolveUrl(req.url, location);
  if (!resolved) return no('the redirect target cannot be resolved');
  const p = parseHttpsUrl(resolved);
  if (!p.ok) return no(`redirect target refused: ${p.reason}`);
  // 307/308 keep method and body; 301/302 turn a POST into a GET; 303 turns EVERY non-HEAD method into GET
  // (fetch semantics). The result must be granted.
  const method: NetMethod =
    status === 307 || status === 308 ? req.method
    : status === 303 ? (req.method === 'HEAD' ? 'HEAD' : 'GET')
    : req.method === 'POST' ? 'GET' : req.method;
  if (!methodAllowed(grants, p.origin, method)) return no(`no grant for ${method} on ${originKey(p.origin)}`);
  const port = p.origin.port === 443 ? '' : ':' + String(p.origin.port);
  return { ok: true, next: { method, url: `https://${p.origin.host}${port}${p.path}` } };
}

// ---------- sizes and budgets ----------

/** Byte caps checked from DECLARED lengths, before anything is buffered or decoded. */
export function checkDeclaredSizes(s: { bodyBytes: number; headerBytes: number; responseBytes?: number }): { ok: true } | { ok: false; field: string } {
  if (!Number.isSafeInteger(s.bodyBytes) || s.bodyBytes < 0 || s.bodyBytes > LIMITS.bodyBytes) return { ok: false, field: 'bodyBytes' };
  if (!Number.isSafeInteger(s.headerBytes) || s.headerBytes < 0 || s.headerBytes > LIMITS.headerBytes) return { ok: false, field: 'headerBytes' };
  if (s.responseBytes !== undefined && (!Number.isSafeInteger(s.responseBytes) || s.responseBytes < 0 || s.responseBytes > LIMITS.responseBytes)) return { ok: false, field: 'responseBytes' };
  return { ok: true };
}

export interface Lease { projectId: string; boardId: string; ended: boolean }

/**
 * Concurrency and rate budget. The per-project token bucket is keyed by project only: a new run on the
 * same project gets NO fresh budget (design 4.8). Time is injected.
 */
export class RequestBudget {
  private static readonly MAX_BUCKETS = 256; // project-id flood bound; at capacity only debt-free buckets are reclaimed, else fail closed
  private active = 0;
  private readonly perBoard = new Map<string, number>();
  private readonly buckets = new Map<string, { tokens: number; at: number }>(); // insertion-ordered; re-touched on use; NEVER evicted while debt-bearing
  private readonly live = new WeakMap<Lease, { boardId: string }>(); // issued leases by identity: a fabricated or mutated lease frees nothing
  /** Test-only introspection. */
  debugSizes(): { active: number; boards: number; buckets: number } {
    return { active: this.active, boards: this.perBoard.size, buckets: this.buckets.size };
  }
  tryStart(now: number, projectId: string, boardId: string): { ok: true; lease: Lease } | { ok: false; reason: string } {
    if (!Number.isFinite(now)) return { ok: false, reason: 'non-finite clock: fail closed' }; // the trusted clock is the bridge's monotonic time; NaN/Infinity poison the bucket, so they are refused
    if (this.active >= LIMITS.activeGlobal) return { ok: false, reason: 'too many active requests' };
    const pb = this.perBoard.get(boardId) ?? 0;
    if (pb >= LIMITS.activePerBoard) return { ok: false, reason: 'too many active requests on this board' };
    let b = this.buckets.get(projectId);
    if (!b) {
      if (this.buckets.size >= RequestBudget.MAX_BUCKETS) {
        // Never evict a debt-bearing bucket: that would hand a throttled project a fresh burst. Reclaim only
        // an entry whose debt provably expired (it would be full by now under the trusted monotonic clock).
        let reclaimed = false;
        for (const [id, x] of this.buckets) {
          const elapsed = Math.max(0, now - x.at);
          if (x.tokens + (elapsed / 60_000) * LIMITS.perProjectPerMinute >= LIMITS.burst) { this.buckets.delete(id); reclaimed = true; break; }
        }
        if (!reclaimed) return { ok: false, reason: 'project budget capacity reached and every bucket carries live debt: fail closed' };
      }
      b = { tokens: LIMITS.burst, at: now };
    } else {
      this.buckets.delete(projectId); // refresh recency
    }
    this.buckets.set(projectId, b);
    const elapsed = Math.max(0, now - b.at); // backwards time adds nothing (fail closed) and never moves the clock back
    b.tokens = Math.min(LIMITS.burst, b.tokens + (elapsed / 60_000) * LIMITS.perProjectPerMinute);
    b.at = Math.max(b.at, now);
    if (b.tokens < 1) return { ok: false, reason: 'the per-project request rate is spent' };
    b.tokens -= 1;
    this.active += 1;
    this.perBoard.set(boardId, pb + 1);
    const lease: Lease = { projectId, boardId, ended: false };
    this.live.set(lease, { boardId });
    return { ok: true, lease };
  }
  finish(lease: Lease): void {
    const rec = this.live.get(lease);
    if (!rec) return; // foreign, fabricated, mutated or already-finished lease: free nothing
    this.live.delete(lease);
    lease.ended = true;
    this.active -= 1;
    const n = (this.perBoard.get(rec.boardId) ?? 1) - 1;
    if (n <= 0) this.perBoard.delete(rec.boardId); else this.perBoard.set(rec.boardId, n); // no residue: the boards map tracks live load only
  }
  /** Lifecycle release. Deliberately does NOT delete a debt-bearing token bucket: a project that ends its
   *  session keeps its spent rolling rate until it refills. Re-creating a session is never a reset.
   *  (Capacity eviction also refuses to touch debt-bearing buckets - see tryStart.) */
  release(projectId: string): void {
    const b = this.buckets.get(projectId);
    if (b && b.tokens >= LIMITS.burst) this.buckets.delete(projectId); // fully refilled: nothing left to enforce
  }
}
