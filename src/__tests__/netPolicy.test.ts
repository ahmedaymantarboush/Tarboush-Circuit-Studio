// @vitest-environment node
// Pure real-mode network policy engine (docs/notes/real-mode-plan-2026-11-29.md, wifi-real-mode-design.md 4.2-4.8):
// URL/address rules, allowlist+grants, redirect policy, and budget counters. No I/O anywhere; time is injected.
// v1 is credential-free by Security's ruling (2026-11-29): no credentialed requests exist, so none are modelled.
import { describe, expect, it } from 'vitest';
import {
  LIMITS, GrantBook, GrantRegistry, RequestBudget,
  parseHttpsUrl, canonicalizeHost, classifyAddress, validateAnswerSet,
  originKey, methodAllowed, redirectPlan, checkDeclaredSizes,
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
      ['100::', 'discard-only'], ['2001:2::1', 'benchmarking'], ['2001:db8::1', 'documentation'], ['3fff::1', 'documentation'],
      ['2001:10::1', 'orchid'], ['2001:20::1', 'orchid'],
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
