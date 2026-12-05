// @vitest-environment node
// Pure real-mode network policy engine (docs/notes/real-mode-plan-2026-11-29.md, wifi-real-mode-design.md 4.2-4.8):
// URL/address rules, allowlist+grants, redirect policy, and budget counters. No I/O anywhere; time is injected.
// v1 is credential-free by Security's ruling (2026-11-29): no credentialed requests exist, so none are modelled.
import { describe, expect, it } from 'vitest';
import {
  LIMITS, GrantBook, GrantRegistry, RequestBudget,
  parseHttpsUrl, canonicalizeHost, classifyAddress, validateAnswerSet,
  originKey, methodAllowed, redirectPlan, resolveUrl, checkDeclaredSizes,
  type Lease, type Origin, type OriginGrant,
} from '../simulation/realmode/netPolicy';

const O = (host: string, port = 443): Origin => ({ scheme: 'https', host, port });
const grant = (host: string, methods: string[] = ['GET'], port = 443): OriginGrant => ({ origin: O(host, port), methods: new Set(methods as never) });

describe('canonicalizeHost', () => {
  it('lowercases names, keeps punycode, and rejects trailing dots, empty labels and non-ASCII', () => {
    expect(canonicalizeHost('API.Example.COM')).toEqual({ ok: true, host: 'api.example.com' });
    expect(canonicalizeHost('xn--bcher-kva.example')).toEqual({ ok: true, host: 'xn--bcher-kva.example' });
    for (const h of ['example.com.', '.example.com', 'ex..ample.com', 'bücher.de', 'ex ample.com', '-bad-.com', '']) {
      expect(canonicalizeHost(h), h).toMatchObject({ ok: false });
    }
  });
  it('rejects every ambiguous IPv4 spelling instead of interpreting it', () => {
    for (const h of ['0x7f000001', '0177.0.0.1', '2130706433', '127.1', '127.0.1', '1.2.3.04', '0', '4294967295']) {
      expect(canonicalizeHost(h), h).toMatchObject({ ok: false });
    }
  });
  it('accepts a strict dotted quad and brackets a strict IPv6 literal; rejects zone ids and embedded IPv4', () => {
    expect(canonicalizeHost('8.8.8.8')).toEqual({ ok: true, host: '8.8.8.8' });
    expect(canonicalizeHost('[2606:4700:4700::1111]')).toEqual({ ok: true, host: '[2606:4700:4700::1111]' });
    for (const h of ['[fe80::1%eth0]', '[::ffff:8.8.8.8]', '[::ffff:0808:0808]', '[2002:0808:0808::]', '[64:ff9b::808:808]', 'fe80::1', '[::1]x']) {
      expect(canonicalizeHost(h), h).toMatchObject({ ok: false });
    }
  });
});

describe('classifyAddress: only globally routable unicast passes', () => {
  it('refuses every denied IPv4 class', () => {
    const denied: [string, string][] = [
      ['0.0.0.0', 'unspecified'], ['0.1.2.3', 'this-network'], ['10.0.0.1', 'private'], ['10.255.255.255', 'private'],
      ['100.64.0.1', 'cgnat'], ['100.127.255.255', 'cgnat'], ['127.0.0.1', 'loopback'], ['127.255.0.1', 'loopback'],
      ['169.254.0.1', 'link-local'], ['169.254.169.254', 'link-local'], ['172.16.0.1', 'private'], ['172.31.255.255', 'private'],
      ['192.0.0.1', 'reserved-protocol'], ['192.0.2.1', 'documentation'], ['192.88.99.1', 'reserved'], ['192.168.0.1', 'private'],
      ['198.18.0.1', 'benchmarking'], ['198.19.255.1', 'benchmarking'], ['198.51.100.1', 'documentation'],
      ['203.0.113.1', 'documentation'], ['224.0.0.1', 'multicast'], ['239.255.255.255', 'multicast'],
      ['240.0.0.1', 'reserved'], ['255.255.255.255', 'reserved'],
    ];
    for (const [ip, cls] of denied) expect(classifyAddress(ip), ip).toEqual({ ok: false, class: cls });
  });
  it('passes globally routable IPv4 and refuses malformed input', () => {
    for (const ip of ['8.8.8.8', '1.1.1.1', '100.128.0.1', '11.0.0.1', '172.32.0.1', '192.0.3.1', '203.0.114.1', '223.255.255.255']) {
      expect(classifyAddress(ip), ip).toEqual({ ok: true });
    }
    for (const bad of ['256.1.1.1', '1.2.3', '1.2.3.4.5', 'a.b.c.d', '']) expect(classifyAddress(bad), bad).toMatchObject({ ok: false });
  });
  it('refuses every denied IPv6 class and every IPv4-embedded form', () => {
    const denied: [string, string][] = [
      ['::', 'unspecified'], ['::1', 'loopback'], ['64:ff9b::808:808', 'embedded-ipv4'], ['64:ff9b:1::1', 'embedded-ipv4'],
      ['2002:808:808::', 'embedded-ipv4'], ['2001::1', 'embedded-ipv4'], // Teredo and 6to4 carry an embedded v4 address
      ['::ffff:8.8.8.8', 'embedded-ipv4'], ['::ffff:808:808', 'embedded-ipv4'], ['::8.8.8.8', 'embedded-ipv4'],
      ['100::', 'discard-only'], ['2001:2::1', 'reserved-protocol'], ['2001:db8::1', 'documentation'], ['3fff::1', 'documentation'],
      ['2001:10::1', 'reserved-protocol'], ['2001:20::1', 'reserved-protocol'], // benchmarking/ORCHID live inside the conservatively denied 2001::/23
      ['fc00::1', 'unique-local'], ['fdff::1', 'unique-local'], ['fe80::1', 'link-local'], ['febf::1', 'link-local'],
      ['ff00::1', 'multicast'], ['ff02::1', 'multicast'],
    ];
    for (const [ip, cls] of denied) expect(classifyAddress(ip), ip).toEqual({ ok: false, class: cls });
  });
  it('passes globally routable IPv6 and refuses malformed input', () => {
    for (const ip of ['2606:4700:4700::1111', '2001:4860:4860::8888', '2a00::1']) expect(classifyAddress(ip), ip).toEqual({ ok: true });
    for (const bad of [':::', '1::2::3', 'gggg::1', '1:2:3:4:5:6:7:8:9', 'fe80::1%eth0']) expect(classifyAddress(bad), bad).toMatchObject({ ok: false });
  });
  it('a DNS answer set fails whole when any one address is denied', () => {
    expect(validateAnswerSet(['8.8.8.8', '1.1.1.1'])).toEqual({ ok: true });
    const r = validateAnswerSet(['8.8.8.8', '169.254.169.254']);
    expect(r).toMatchObject({ ok: false, address: '169.254.169.254' });
    expect(validateAnswerSet([])).toMatchObject({ ok: false });
  });
  it('refuses an answer set past the cap whole instead of truncating it', () => {
    const at = Array.from({ length: LIMITS.resolvedAddresses }, () => '8.8.8.8');
    expect(validateAnswerSet(at)).toEqual({ ok: true });
    expect(validateAnswerSet([...at, '8.8.8.8'])).toMatchObject({ ok: false, class: 'too-many' });
    // a set at the cap whose tail carries a denied address: a truncating implementation would have cut it off and passed
    const deniedAtTail = [...at.slice(2), '169.254.169.254', '8.8.8.8'];
    expect(deniedAtTail).toHaveLength(LIMITS.resolvedAddresses);
    expect(validateAnswerSet(deniedAtTail)).toMatchObject({ ok: false, address: '169.254.169.254' });
  });
});

describe('parseHttpsUrl', () => {
  it('accepts https only, canonicalizes scheme/host/case and the default port', () => {
    expect(parseHttpsUrl('HTTPS://API.Example.COM/a?b=c')).toMatchObject({ ok: true, origin: O('api.example.com'), path: '/a?b=c' });
    expect(parseHttpsUrl('https://api.example.com:443/x')).toMatchObject({ ok: true, origin: O('api.example.com') });
    expect(parseHttpsUrl('https://api.example.com:8443/x')).toMatchObject({ ok: true, origin: O('api.example.com', 8443) });
    expect(parseHttpsUrl('https://[2606:4700:4700::1111]/x')).toMatchObject({ ok: true });
    expect(parseHttpsUrl('https://api.example.com')).toMatchObject({ ok: true, path: '/' });
  });
  it('refuses plain http, ambiguous hosts and bad ports', () => {
    for (const u of ['http://api.example.com/', 'https://0x7f000001/', 'https://127.1/', 'https://example.com./',
      'https://api.example.com:0/', 'https://api.example.com:65536/', 'https://api.example.com:abc/',
      'https://api.example.com:080/', 'https://api.example.com:00080/', // leading zeros are refused, not normalized
      'https:///', 'ftp://api.example.com/', 'https://api.example.com:443x/']) {
      expect(parseHttpsUrl(u), u).toMatchObject({ ok: false });
    }
  });
  it('refuses userinfo tricks for the credential reason, not a downstream syntax miss', () => {
    for (const u of ['https://allowed@evil.com/', 'https://allowed.com@evil.com/', 'https://evil.com@allowed.com/']) {
      const r = parseHttpsUrl(u);
      expect(r.ok, u).toBe(false);
      expect((r as { reason: string }).reason, u).toContain('embedded credentials'); // pins the userinfo refusal itself
    }
  });
  it('enforces the 2 KiB URL cap', () => {
    expect(parseHttpsUrl('https://api.example.com/' + 'a'.repeat(LIMITS.urlBytes))).toMatchObject({ ok: false });
    expect(parseHttpsUrl('https://api.example.com/' + 'a'.repeat(100))).toMatchObject({ ok: true });
  });
});

describe('grants and method scope', () => {
  const grants = [grant('api.example.com'), grant('write.example.com', ['GET', 'POST'])];
  it('originKey pins scheme+host+port exactly; methodAllowed checks the per-origin method set', () => {
    expect(originKey(O('api.example.com'))).toBe('https://api.example.com:443');
    expect(methodAllowed(grants, O('api.example.com'), 'GET')).toBe(true);
    expect(methodAllowed(grants, O('api.example.com'), 'POST')).toBe(false);
    expect(methodAllowed(grants, O('write.example.com'), 'POST')).toBe(true);
    expect(methodAllowed(grants, O('api.example.com', 8443), 'GET')).toBe(false); // a different port is a different origin
    expect(methodAllowed(grants, O('other.example.com'), 'GET')).toBe(false);
    expect(methodAllowed([], O('api.example.com'), 'GET')).toBe(false); // an empty allowlist reaches nothing
  });
});

describe('GrantBook: consent state bound to project/board/run', () => {
  const triple = { projectId: 'p1', boardId: 'b1', runId: 'r1' };
  it('a grant on one run is invisible to another run, project or board', () => {
    const reg = new GrantRegistry();
    reg.book(triple).grant(O('api.example.com'), new Set(['GET']));
    expect(reg.book(triple).isAllowed(O('api.example.com'), 'GET', 0)).toBe('ok');
    for (const t of [{ ...triple, runId: 'r2' }, { ...triple, boardId: 'b2' }, { ...triple, projectId: 'p2' }]) {
      expect(reg.book(t).isAllowed(O('api.example.com'), 'GET', 0)).toBe('blocked');
    }
  });
  it('grants after revocation are refused; revoke blocks everything, forever', () => {
    const b = new GrantRegistry().book(triple);
    b.grant(O('api.example.com'), new Set(['GET']));
    b.revokeAll();
    expect(b.isAllowed(O('api.example.com'), 'GET', 0)).toBe('revoked');
    expect(() => b.grant(O('api.example.com'), new Set(['GET']))).toThrow(/revoked/);
  });
  it('five minutes hidden revokes; 4:59 does not; showing the window again does not un-revoke', () => {
    const b = new GrantRegistry().book(triple);
    b.grant(O('api.example.com'), new Set(['GET']));
    b.noteHidden(10_000);
    expect(b.isAllowed(O('api.example.com'), 'GET', 10_000 + LIMITS.hiddenRevokeMs - 1)).toBe('ok');
    expect(b.isAllowed(O('api.example.com'), 'GET', 10_000 + LIMITS.hiddenRevokeMs)).toBe('revoked');
    b.noteVisible();
    expect(b.isAllowed(O('api.example.com'), 'GET', 10_000 + LIMITS.hiddenRevokeMs + 1)).toBe('revoked');
  });
});

describe('redirectPlan', () => {
  const grants = [grant('a.example.com'), grant('b.example.com', ['GET', 'POST'])];
  it('follows at most 3 hops', () => {
    const req = { method: 'GET' as const, url: 'https://a.example.com/x' };
    expect(redirectPlan(req, 302, 'https://b.example.com/y', grants, 2)).toMatchObject({ ok: true });
    expect(redirectPlan(req, 302, 'https://b.example.com/y', grants, 3)).toMatchObject({ ok: false });
  });
  it('refuses a downgrade to plain http and any unlisted target', () => {
    const req = { method: 'GET' as const, url: 'https://a.example.com/x' };
    expect(redirectPlan(req, 302, 'http://b.example.com/y', grants, 0)).toMatchObject({ ok: false });
    expect(redirectPlan(req, 302, 'https://c.example.com/y', grants, 0)).toMatchObject({ ok: false });
  });
  it('307/308 keep the method, which must be granted on the new origin; 301/302/303 turn POST into GET', () => {
    const post = { method: 'POST' as const, url: 'https://b.example.com/x' };
    expect(redirectPlan(post, 307, 'https://b.example.com/y', grants, 0)).toMatchObject({ ok: true, next: { method: 'POST' } });
    expect(redirectPlan(post, 307, 'https://a.example.com/y', grants, 0)).toMatchObject({ ok: false }); // a.example.com has no POST grant
    expect(redirectPlan(post, 303, 'https://a.example.com/y', grants, 0)).toMatchObject({ ok: true, next: { method: 'GET' } });
    expect(redirectPlan(post, 302, 'https://a.example.com/y', grants, 0)).toMatchObject({ ok: true, next: { method: 'GET' } });
  });
  it('resolves relative Locations against the current URL', () => {
    const req = { method: 'GET' as const, url: 'https://a.example.com/dir/page' };
    expect(redirectPlan(req, 302, 'next', grants, 0)).toMatchObject({ ok: true, next: { url: 'https://a.example.com/dir/next' } });
    expect(redirectPlan(req, 302, '/abs', grants, 0)).toMatchObject({ ok: true, next: { url: 'https://a.example.com/abs' } });
    expect(redirectPlan(req, 302, '//a.example.com/scheme-rel', grants, 0)).toMatchObject({ ok: true, next: { url: 'https://a.example.com/scheme-rel' } });
    expect(redirectPlan(req, 302, '../up', grants, 0)).toMatchObject({ ok: true, next: { url: 'https://a.example.com/up' } });
  });
});

describe('RequestBudget', () => {
  const start = (bud: RequestBudget, now: number, p: string, b: string) => bud.tryStart(now, p, b);
  it('bounds active requests globally and per board', () => {
    const bud = new RequestBudget();
    for (let i = 0; i < LIMITS.activeGlobal; i++) expect(start(bud, 0, 'p', 'b' + i).ok).toBe(true);
    expect(start(bud, 0, 'p', 'b9')).toMatchObject({ ok: false });
    const b2 = new RequestBudget();
    expect(start(b2, 0, 'p', 'b1')).toMatchObject({ ok: true });
    expect(start(b2, 0, 'p', 'b1')).toMatchObject({ ok: true });
    expect(start(b2, 0, 'p', 'b1')).toMatchObject({ ok: false }); // third on one board
    expect(start(b2, 0, 'p', 'b2')).toMatchObject({ ok: true });
  });
  it('per-project rate is a token bucket: one burst, then refill paces the flow, and a new run does not refresh the budget', () => {
    const bud = new RequestBudget();
    const go = (now: number, board = 'bx') => { const r = bud.tryStart(now, 'p', board); if (r.ok) bud.finish((r as { lease: Lease }).lease); return r; }; // finish each so only the bucket is tested
    for (let i = 0; i < 10; i++) expect(go(i), String(i)).toMatchObject({ ok: true }); // the 10-token burst
    expect(go(10)).toMatchObject({ ok: false }); // bucket empty
    for (let i = 0; i < 10; i++) expect(go(10_010 + i), String(i)).toMatchObject({ ok: true }); // ~10 refilled tokens
    expect(go(10_020)).toMatchObject({ ok: false }); // refill is 1/s, not instant
    expect(go(11_020)).toMatchObject({ ok: true }); // 1s later: one token
    const bud2 = new RequestBudget();
    for (let i = 0; i < 10; i++) { const r = bud2.tryStart(0, 'p', 'b' + i); if (r.ok) bud2.finish((r as { lease: Lease }).lease); }
    expect(bud2.tryStart(11, 'p', 'new-run-board')).toMatchObject({ ok: false }); // same project: a run change is not a budget reset
  });
  it('finishing a lease twice counts once', () => {
    const bud = new RequestBudget();
    const l1 = bud.tryStart(0, 'p', 'b1'); const l2 = bud.tryStart(1, 'p', 'b1');
    expect(l1.ok && l2.ok).toBe(true);
    expect(bud.tryStart(2, 'p', 'b1')).toMatchObject({ ok: false }); // board cap 2 reached
    bud.finish((l1 as { lease: Lease }).lease); bud.finish((l1 as { lease: Lease }).lease); // idempotent
    expect(bud.tryStart(3, 'p', 'b1')).toMatchObject({ ok: true }); // one slot freed, not two
    expect(bud.tryStart(4, 'p', 'b1')).toMatchObject({ ok: false }); // l2 + the new one fill the board again
    bud.finish((l2 as { lease: Lease }).lease);
    expect(bud.tryStart(5, 'p', 'b2')).toMatchObject({ ok: true });
  });
});

describe('checkDeclaredSizes', () => {
  it('enforces the byte caps from the declared lengths, before buffering', () => {
    expect(checkDeclaredSizes({ bodyBytes: LIMITS.bodyBytes, headerBytes: LIMITS.headerBytes })).toEqual({ ok: true });
    expect(checkDeclaredSizes({ bodyBytes: LIMITS.bodyBytes + 1, headerBytes: 0 })).toMatchObject({ ok: false, field: 'bodyBytes' });
    expect(checkDeclaredSizes({ bodyBytes: 0, headerBytes: LIMITS.headerBytes + 1 })).toMatchObject({ ok: false, field: 'headerBytes' });
    expect(checkDeclaredSizes({ bodyBytes: 0, headerBytes: 0, responseBytes: LIMITS.responseBytes + 1 })).toMatchObject({ ok: false, field: 'responseBytes' });
  });
});

// ---- Security/QA1 review probes on f39cca9 (2026-11-29) ----

describe('GrantRegistry framing and hygiene (Security 1)', () => {
  it('framing: grant (ab,c,d) is invisible to (a,bc,d), including POST', () => {
    const reg = new GrantRegistry();
    reg.book({ projectId: 'ab', boardId: 'c', runId: 'd' }).grant(O('api.example.com'), new Set(['GET', 'POST']) as never);
    expect(reg.book({ projectId: 'a', boardId: 'bc', runId: 'd' }).isAllowed(O('api.example.com'), 'GET', 0)).toBe('blocked');
    expect(reg.book({ projectId: 'a', boardId: 'bc', runId: 'd' }).isAllowed(O('api.example.com'), 'POST', 0)).toBe('blocked');
    expect(reg.book({ projectId: 'ab', boardId: 'c', runId: 'd' }).isAllowed(O('api.example.com'), 'POST', 0)).toBe('ok');
  });
  it('identifiers are validated and bounded', () => {
    const reg = new GrantRegistry();
    for (const bad of ['', 'a b', 'a/b', 'a:b', 'x'.repeat(65), 'ünïcode']) {
      expect(() => reg.book({ projectId: bad, boardId: 'b', runId: 'r' }), bad).toThrow();
    }
    expect(() => reg.book({ projectId: 'ok-1.Project_2', boardId: 'b', runId: 'r' })).not.toThrow();
  });
  it('project flood is capped and release(projectId) drops that project only', () => {
    const reg = new GrantRegistry();
    reg.book({ projectId: 'keep', boardId: 'b', runId: 'r' }).grant(O('api.example.com'), new Set(['GET']) as never);
    let admitted = 1, refused = 0; // 'keep' already holds one slot
    for (let i = 0; i < 300; i++) {
      try { reg.book({ projectId: 'p' + i, boardId: 'b', runId: 'r' }); admitted++; } catch { refused++; }
    }
    expect(admitted).toBe(256);
    expect(refused).toBe(45); // fail closed, loudly
    expect(reg.projectCount()).toBe(256);
    reg.release('keep');
    expect(reg.book({ projectId: 'keep', boardId: 'b', runId: 'r' }).isAllowed(O('api.example.com'), 'GET', 0)).toBe('blocked'); // released: grant gone, fail closed
  });
});

describe('IPv6 positive gate (Security 2 / QA1)', () => {
  // The old desktop module's four address lists must give identical verdicts through the new engine.
  const denied4 = ['0.255.255.255', '0.128.0.1', '192.0.0.255', '192.0.0.128', '0.0.0.0', '0.1.2.3', '10.0.0.1', '10.255.255.255', '100.64.0.1', '100.127.255.255', '127.0.0.1', '127.255.255.254', '169.254.169.254', '172.16.0.1', '172.31.255.255', '192.0.0.1', '192.0.2.1', '192.88.99.1', '192.168.1.1', '198.18.0.1', '198.19.255.255', '198.51.100.7', '203.0.113.9', '224.0.0.1', '239.255.255.255', '240.0.0.1', '255.255.255.255'];
  const allowed4 = ['1.1.1.1', '8.8.8.8', '100.63.255.255', '100.128.0.1', '172.15.255.255', '172.32.0.1', '169.253.0.1', '169.255.0.1', '198.17.255.255', '198.20.0.1', '223.255.255.255', '11.0.0.1', '9.255.255.255', '126.255.255.255', '128.0.0.1', '192.0.1.1', '192.0.3.1', '192.167.255.255', '192.169.0.1'];
  const denied6 = ['::', '::1', '::ffff:8.8.8.8', '::ffff:808:808', '::8.8.8.8', '::808:808', '64:ff9b::808:808', '64:ff9b:1::1', 'fc00::1', 'fd12:3456::1', 'fe80::1', 'febf::1', 'ff02::1', '2001::1', '2001:0:4136:e378:8000:63bf:3fff:fdd2', '2001:1::1', '2001:1ff::1', '2001:db8::1', '2002:808:808::1', '2002::', '3fff::1', '3fff:fff::1', '100::1', '5f00::1', '1fff::1', '4000::1', 'fec0::1'];
  const allowed6 = ['2606:4700:4700::1111', '2001:200::1', '2001:4860:4860::8888', '2400:cb00::1', '2a00:1450::1', '3ffe::1', '3fff:1000::1', '2001:db9::1', '2001:db7::1'];
  it('the four old-module lists give the same verdicts', () => {
    for (const a of denied4) expect(classifyAddress(a).ok, a).toBe(false);
    for (const a of allowed4) expect(classifyAddress(a).ok, a).toBe(true);
    for (const a of denied6) expect(classifyAddress(a).ok, a).toBe(false);
    for (const a of allowed6) expect(classifyAddress(a).ok, a).toBe(true);
  });
  it('boundaries: 2000::/3 edges and the special-purpose blocks just inside it', () => {
    expect(classifyAddress('2000::1').ok).toBe(true);  // first address of the global-unicast allocation
    expect(classifyAddress('1fff:ffff::1').ok).toBe(false); // just below
    expect(classifyAddress('3fff:fff::1').ok).toBe(false);  // top of the 3fff::/20 documentation block
    expect(classifyAddress('3fff:1000::1').ok).toBe(true);  // just outside 3fff::/20
    expect(classifyAddress('2001:1ff:ffff::1').ok).toBe(false); // top of 2001::/23
    expect(classifyAddress('2001:200::').ok).toBe(true); // first outside 2001::/23
  });
});

describe('RequestBudget clock and lease hardening (Security 3 + extra)', () => {
  const fin = (bud: RequestBudget, r: unknown) => { if ((r as { ok: boolean }).ok) bud.finish((r as { lease: Lease }).lease); };
  it('non-finite time is refused (fail closed), never poisons the bucket', () => {
    const bud = new RequestBudget();
    expect(bud.tryStart(NaN, 'p', 'b').ok).toBe(false);
    expect(bud.tryStart(Infinity, 'p', 'b').ok).toBe(false);
    expect(bud.tryStart(-Infinity, 'p', 'b').ok).toBe(false);
    // after the NaN probes the budget is still intact: burst of 10, then refused
    for (let i = 0; i < 10; i++) fin(bud, bud.tryStart(i, 'p', 'b' + i));
    expect(bud.tryStart(10, 'p', 'bx').ok).toBe(false);
    // and a hundred back-to-back start/finish pairs cannot ride a poisoned bucket
    let ok = 0;
    for (let i = 0; i < 100; i++) { const r = bud.tryStart(20 + Math.floor(i / 10) * 1000, 'q', 'b' + (i % 2)); if (r.ok) { ok++; bud.finish((r as { lease: Lease }).lease); } }
    expect(ok).toBeLessThanOrEqual(10 + 10); // burst 10 plus ~1/s refill over 10 s
  });
  it('backwards time gives no refill and never moves the clock back', () => {
    const bud = new RequestBudget();
    for (let i = 0; i < 10; i++) fin(bud, bud.tryStart(1000, 'p', 'b' + i));
    expect(bud.tryStart(500, 'p', 'bx').ok).toBe(false); // empty bucket, backwards time adds nothing
    expect(bud.tryStart(1001, 'p', 'bx').ok).toBe(false); // 1 ms later from the true clock: still nothing
    expect(bud.tryStart(2000, 'p', 'bx').ok).toBe(true);  // 1 s of real refill
  });
  it('a fabricated or mutated lease frees nothing', () => {
    const bud = new RequestBudget();
    const l1 = bud.tryStart(0, 'p', 'b1'); const l2 = bud.tryStart(0, 'p', 'b1');
    expect(bud.tryStart(0, 'p', 'b1').ok).toBe(false); // board full
    bud.finish({ projectId: 'p', boardId: 'b1', ended: false }); // fabricated: no effect
    expect(bud.tryStart(0, 'p', 'b1').ok).toBe(false);
    const real = (l1 as { lease: Lease }).lease;
    (real as { boardId: string }).boardId = 'b2'; // mutate after issue: must still free b1
    bud.finish(real);
    expect(bud.tryStart(0, 'p', 'b1').ok).toBe(true);
    void l2;
  });
  it('project-id flood is bounded and release() never resets the rolling rate', () => {
    const bud = new RequestBudget();
    for (let i = 0; i < 300; i++) fin(bud, bud.tryStart(0, 'flood' + i, 'b' + i));
    expect(bud.debugSizes().buckets).toBeLessThanOrEqual(256);
    expect(bud.debugSizes().boards).toBe(0); // finished leases clean the per-board map
    const bud2 = new RequestBudget();
    for (let i = 0; i < 10; i++) fin(bud2, bud2.tryStart(0, 'p', 'b' + i));
    bud2.release('p'); // lifecycle release must NOT hand back the spent rate
    expect(bud2.tryStart(1, 'p', 'bx').ok).toBe(false);
  });
});

describe('redirect resolution and status rules (Security 4 / QA1)', () => {
  const base = 'https://example.com/dir/page?old=1';
  it('query-only, empty and fragment-only refs keep the base path (and match WHATWG URL)', () => {
    expect(resolveUrl(base, '?new=2')).toBe('https://example.com/dir/page?new=2');
    expect(resolveUrl(base + '#frag', '')).toBe('https://example.com/dir/page?old=1');
    expect(resolveUrl(base, '#new')).toBe('https://example.com/dir/page?old=1#new');
    for (const ref of ['?new=2', '', '#new', 'next', './next', '../up', '../../up', '/abs', 'a/b', '//other.com/x', 'https://x.example/']) {
      expect(resolveUrl(base, ref), ref).toBe(new URL(ref, base).href);
    }
  });
  const g = (host: string, methods: string[]) => [{ origin: O(host), methods: new Set(methods) as never }];
  it('303 turns every non-HEAD method into GET', () => {
    for (const m of ['POST', 'PUT', 'PATCH', 'DELETE'] as const) {
      const r = redirectPlan({ method: m, url: 'https://example.com/a' }, 303, '/b', g('example.com', ['GET']), 0);
      expect(r.ok && (r as { next: { method: string } }).next.method, m).toBe('GET');
    }
    const h = redirectPlan({ method: 'HEAD', url: 'https://example.com/a' }, 303, '/b', g('example.com', ['HEAD']), 0);
    expect(h.ok && (h as { next: { method: string } }).next.method).toBe('HEAD'); // HEAD survives a 303
  });
  it('non-redirect statuses are refused, not treated as redirects', () => {
    for (const s of [200, 201, 204, 304, 400, 404, 500]) {
      expect(redirectPlan({ method: 'GET', url: 'https://example.com/a' }, s, '/b', g('example.com', ['GET']), 0).ok, String(s)).toBe(false);
    }
    for (const s of [301, 302, 303, 307, 308]) {
      expect(redirectPlan({ method: 'GET', url: 'https://example.com/a' }, s, '/b', g('example.com', ['GET']), 0).ok, String(s)).toBe(true);
    }
  });
});

describe('wire-byte caps and path hygiene (Security 5 / QA1)', () => {
  it('the 2 KiB URL cap counts encoded bytes, not JS string length', () => {
    expect(parseHttpsUrl('https://api.example.com/' + 'é'.repeat(1100)).ok).toBe(false); // 2200 bytes on the wire
    const pad = 2048 - 'https://api.example.com/'.length;
    expect(parseHttpsUrl('https://api.example.com/' + 'a'.repeat(pad)).ok).toBe(true);  // exactly 2048 bytes
    expect(parseHttpsUrl('https://api.example.com/' + 'a'.repeat(pad + 1)).ok).toBe(false); // 2049 bytes
  });
  it('spaces, tabs and control characters never reach the path', () => {
    for (const u of ['https://api.example.com/a b', 'https://api.example.com/a\tb', 'https://api.example.com/a\nb', 'https://api.example.com/ b']) {
      expect(parseHttpsUrl(u).ok, u).toBe(false);
    }
  });
});

describe('GrantBook snapshots its inputs (Security extra)', () => {
  it('caller mutations after grant() change nothing, and junk methods are refused', () => {
    const book = new GrantBook();
    const origin = O('api.example.com');
    const methods = new Set(['GET']) as never;
    book.grant(origin, methods);
    (origin as { host: string }).host = 'evil.com';
    (methods as Set<string>).add('DELETE');
    expect(book.isAllowed(O('api.example.com'), 'GET', 0)).toBe('ok');
    expect(book.isAllowed(O('evil.com'), 'GET', 0)).toBe('blocked');
    expect(book.isAllowed(O('api.example.com'), 'DELETE', 0)).toBe('blocked');
    expect(() => book.grant(O('a.com'), new Set(['GET', 'OPTIONS']) as never)).toThrow();
    expect(() => book.grant({ scheme: 'https', host: '', port: 443 }, new Set(['GET']) as never)).toThrow();
    expect(() => book.grant({ scheme: 'https', host: 'a.com', port: 0 }, new Set(['GET']) as never)).toThrow();
  });
});

// ---- Security probes round 2 on ecab67b (2026-11-29) ----

describe('release revokes retained books; per-book origin cap (Security r2-1)', () => {
  it('a book handle cached before release() is dead after it', () => {
    const reg = new GrantRegistry();
    const book = reg.book({ projectId: 'p', boardId: 'b', runId: 'r' });
    book.grant(O('api.example.com'), new Set(['GET']) as never);
    expect(book.isAllowed(O('api.example.com'), 'GET', 0)).toBe('ok');
    reg.release('p');
    expect(book.isAllowed(O('api.example.com'), 'GET', 0)).toBe('revoked'); // the OLD handle must be dead
  });
  it('grant origins per book are capped, fail closed', () => {
    const book = new GrantBook();
    for (let i = 0; i < LIMITS.grantOriginsPerBook; i++) book.grant(O(`h${i}.example.com`), new Set(['GET']) as never);
    expect(() => book.grant(O('one-too-many.example.com'), new Set(['GET']) as never)).toThrow();
  });
});

describe('budget eviction never resets a debt (Security r2-2)', () => {
  const fin = (bud: RequestBudget, r: unknown) => { if ((r as { ok: boolean }).ok) bud.finish((r as { lease: Lease }).lease); };
  it('churn cannot evict a debt-bearing bucket; capacity fails closed; only expired debt is reclaimed', () => {
    const bud = new RequestBudget();
    for (let i = 0; i < 10; i++) fin(bud, bud.tryStart(0, 'victim', 'b' + i)); // victim spends its whole burst at t0
    expect(bud.tryStart(1, 'victim', 'bx').ok).toBe(false);
    for (let i = 0; i < 255; i++) fin(bud, bud.tryStart(0, 'filler' + i, 'b' + i)); // fill the map with small debts
    expect(bud.debugSizes().buckets).toBe(256);
    expect(bud.tryStart(1, 'newcomer', 'b').ok).toBe(false); // full and every bucket carries live debt: fail closed
    expect(bud.tryStart(500, 'victim', 'bx').ok).toBe(false); // the victim's budget SURVIVED the churn
    expect(bud.tryStart(1500, 'newcomer', 'b').ok).toBe(true); // 1.5s on: the 1-token filler debts expired, one is reclaimed
    expect(bud.tryStart(2000, 'victim', 'bx').ok).toBe(true);  // victim refilled 2 tokens by now
    expect(bud.tryStart(2001, 'victim', 'by').ok).toBe(true);
    expect(bud.tryStart(2002, 'victim', 'bz').ok).toBe(false);
  });
});

describe('the URL cap counts the serialized outbound form (Security r2-3)', () => {
  it('percent-encoding inflation is counted, and the serialized URL is what the transport sends', () => {
    const r500 = parseHttpsUrl('https://api.example.com/' + 'é'.repeat(500)); // 1000 raw bytes but ~3 KiB serialized
    expect(r500.ok).toBe(false);
    const room = 2048 - 'https://api.example.com/'.length;
    const fit = Math.floor(room / 6); // each é serializes to %C3%A9 (6 chars)
    const rFit = parseHttpsUrl('https://api.example.com/' + 'é'.repeat(fit));
    expect(rFit.ok).toBe(true);
    expect((rFit as { href: string }).href).toBe('https://api.example.com/' + '%C3%A9'.repeat(fit)); // exact outbound string
    expect((rFit as { href: string }).href.length).toBeLessThanOrEqual(2048);
    expect(parseHttpsUrl('https://api.example.com/' + 'é'.repeat(fit + 1)).ok).toBe(false);
    // reserved characters that WHATWG escapes are serialized too
    const rSp = parseHttpsUrl('https://api.example.com/a%20b');
    expect(rSp.ok && (rSp as { href: string }).href).toBe('https://api.example.com/a%20b');
  });
});

describe('authority stops at / ? # (Security r2-4)', () => {
  it('no-slash query and fragment URLs parse like WHATWG', () => {
    for (const u of ['https://example.com?x=1', 'https://example.com#f', 'https://example.com?x=1#f', 'https://example.com']) {
      const r = parseHttpsUrl(u);
      expect(r.ok, u).toBe(true);
      expect((r as { href: string }).href, u).toBe(new URL(u).href);
    }
  });
});

describe('dot segments match WHATWG, including trailing slash and encoded dots (Security r2-5)', () => {
  const base = 'https://example.com/dir/page';
  it('differential battery', () => {
    for (const ref of ['.', '..', './', '../', 'a/.', 'a/..', 'a/b/..', 'a/b/../..', '%2e', '%2e%2e', 'a/%2e%2e/b', '.%2e', '%2e./x', './%2e%2e/q', '../../../../x', './a/../b', 'a//b']) {
      expect(resolveUrl(base, ref), ref).toBe(new URL(ref, base).href);
    }
  });
});

describe('redirect hop count is a nonnegative safe integer (Security r2-6)', () => {
  const g = [{ origin: O('example.com'), methods: new Set(['GET']) as never }];
  it('NaN, negative and fractional hops are refused before the cap check', () => {
    for (const h of [NaN, -1, 1.5, Infinity]) {
      expect(redirectPlan({ method: 'GET', url: 'https://example.com/a' }, 301, '/b', g, h).ok, String(h)).toBe(false);
    }
    expect(redirectPlan({ method: 'GET', url: 'https://example.com/a' }, 301, '/b', g, 0).ok).toBe(true);
    expect(redirectPlan({ method: 'GET', url: 'https://example.com/a' }, 301, '/b', g, 3).ok).toBe(false); // the cap still bites
  });
});

// ---- QA1 notes on ecab67b (fold into this commit) ----

describe('QA1 surviving-mutant pins', () => {
  const fin = (bud: RequestBudget, r: unknown) => { if ((r as { ok: boolean }).ok) bud.finish((r as { lease: Lease }).lease); };
  it('(b) backwards time never moves the bucket clock: no double-credited refill', () => {
    const bud = new RequestBudget();
    for (let i = 0; i < 10; i++) fin(bud, bud.tryStart(1000, 'p', 'b' + i)); // burst spent, clock at 1000
    expect(bud.tryStart(500, 'p', 'bx').ok).toBe(false);  // backwards probe: refused
    expect(bud.tryStart(1500, 'p', 'bx').ok).toBe(false); // only 0.5s of refill since the TRUE clock
    expect(bud.tryStart(2000, 'p', 'bx').ok).toBe(true);  // 1 full second
  });
  it('(c) the per-project board cap holds', () => {
    const reg = new GrantRegistry();
    for (let i = 0; i < 64; i++) reg.book({ projectId: 'p', boardId: 'b' + i, runId: 'r' });
    expect(() => reg.book({ projectId: 'p', boardId: 'board-65', runId: 'r' })).toThrow();
  });
  it('(d) a grant with no methods is refused', () => {
    const book = new GrantBook();
    expect(() => book.grant(O('api.example.com'), new Set() as never)).toThrow();
  });
});

// ---- Security round 3 on fece9cd (2026-11-29) ----

describe('query apostrophes and serialization stability (Security r3-1)', () => {
  it('apostrophes in the query serialize to %27 and count against the cap', () => {
    const base = 'https://example.com/?q='; // 23 chars
    expect(base.length).toBe(23);
    const fit = Math.floor((2048 - base.length) / 3); // each ' -> %27
    const r = parseHttpsUrl(base + "'".repeat(fit));
    expect(r.ok).toBe(true);
    const href = (r as { href: string }).href;
    expect(href).toBe(base + '%27'.repeat(fit));
    expect(href.length).toBeLessThanOrEqual(2048);
    expect(parseHttpsUrl(base + "'".repeat(fit + 1)).ok).toBe(false);
    // Security's probe: 1000 apostrophes must NOT squeeze under the cap
    expect(parseHttpsUrl(base + "'".repeat(1000)).ok).toBe(false);
  });
  it('invariant: every accepted href is byte-stable under the WHATWG serializer', () => {
    const tricky = ["'", '"', '<', '>', '`', '{', '}', '|', '^', '[', ']', '\\', 'é', 'ü', '中', '%', '%20', '%2e', '%zz', '!', '$', '&', '(', ')', '*', '+', ',', ';', '=', ':', '@', '~', 'a b'.replace(' ', '%20')];
    let checked = 0;
    for (const c of tricky) {
      for (const u of [`https://example.com/a${c}b`, `https://example.com/?q=${c}&r=x${c}`, `https://example.com/#${c}f`, `https://example.com/p${c}?q${c}#f${c}`]) {
        const r = parseHttpsUrl(u);
        if (!r.ok) continue; // refusal is always allowed; acceptance must be stable
        const href = (r as { href: string }).href;
        expect(new URL(href).href, u).toBe(href); // re-serializing the accepted URL changes nothing
        expect(href.length).toBeLessThanOrEqual(2048);
        checked++;
      }
    }
    expect(checked).toBeGreaterThan(40); // the corpus actually exercised accepts, not only refusals
  });
});

describe('hostile huge inputs are refused before expensive work (Security r3-2)', () => {
  it('a 1 MiB URL is refused by the raw ceiling', () => {
    expect(parseHttpsUrl('https://example.com/' + 'a'.repeat(1_000_000)).ok).toBe(false);
  });
  it('a 1 MiB Location header never reaches the resolver', () => {
    expect(resolveUrl('https://example.com/dir/page', 'a'.repeat(1_000_000))).toBe(null);
    const g = [{ origin: O('example.com'), methods: new Set(['GET']) as never }];
    const r = redirectPlan({ method: 'GET', url: 'https://example.com/a' }, 301, 'x'.repeat(1_000_000), g, 0);
    expect(r.ok).toBe(false);
  });
  it('a raw input just past the ceiling boundary is still handled correctly', () => {
    // raw ceiling is conservative (cap + headroom): an input over cap+64 is refused even if it might have shrunk
    expect(parseHttpsUrl('https://example.com/' + 'a'.repeat(2048)).ok).toBe(false);
    // and an input under the raw ceiling but over the serialized cap is refused by the serialized cap
    expect(parseHttpsUrl('https://example.com/' + 'a'.repeat(2030)).ok).toBe(false); // 24 + 2030 = 2054 > 2048
  });
});
