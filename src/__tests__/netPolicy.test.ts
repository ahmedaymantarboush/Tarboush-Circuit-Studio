// @vitest-environment node
// Real Wi-Fi mode, slice 1 (pure policy; nothing wired). Design: docs/notes/wifi-real-mode-design.md 4.2, 4.3, 4.8.
import { describe, expect, it } from 'vitest';
import { createRequire } from 'node:module';
const np = createRequire(import.meta.url)('../../desktop/netPolicy.cjs');

const denied4 = ['0.255.255.255', '0.128.0.1', '192.0.0.255', '192.0.0.128', '0.0.0.0', '0.1.2.3', '10.0.0.1', '10.255.255.255', '100.64.0.1', '100.127.255.255', '127.0.0.1', '127.255.255.254', '169.254.169.254', '172.16.0.1', '172.31.255.255', '192.0.0.1', '192.0.2.1', '192.88.99.1', '192.168.1.1', '198.18.0.1', '198.19.255.255', '198.51.100.7', '203.0.113.9', '224.0.0.1', '239.255.255.255', '240.0.0.1', '255.255.255.255'];
const allowed4 = ['1.1.1.1', '8.8.8.8', '100.63.255.255', '100.128.0.1', '172.15.255.255', '172.32.0.1', '169.253.0.1', '169.255.0.1', '198.17.255.255', '198.20.0.1', '223.255.255.255', '11.0.0.1', '9.255.255.255', '126.255.255.255', '128.0.0.1', '192.0.1.1', '192.0.3.1', '192.167.255.255', '192.169.0.1'];
const denied6 = ['::', '::1', '::ffff:8.8.8.8', '::ffff:808:808', '::8.8.8.8', '64:ff9b::808:808', '64:ff9b:1::1', 'fc00::1', 'fd12:3456::1', 'fe80::1', 'febf::1', 'ff02::1', '2001::1', '2001:0:4136:e378:8000:63bf:3fff:fdd2', '2001:1::1', '2001:1ff::1', '2001:db8::1', '2002:808:808::1', '2002::', '3fff::1', '3fff:fff::1', '100::1', '5f00::1', '1fff::1', '4000::1'];
const allowed6 = ['2606:4700:4700::1111', '2001:200::1', '2001:4860:4860::8888', '2400:cb00::1', '2a00:1450::1', '3ffe::1', '3fff:1000::1', '2001:db9::1', '2001:db7::1'];

describe('classifyAddress', () => {
  for (const a of denied4) it(`denies IPv4 ${a}`, () => expect(np.classifyAddress(a).ok).toBe(false));
  for (const a of allowed4) it(`allows IPv4 ${a}`, () => expect(np.classifyAddress(a).ok).toBe(true));
  for (const a of denied6) it(`denies IPv6 ${a}`, () => expect(np.classifyAddress(a).ok).toBe(false));
  for (const a of allowed6) it(`allows IPv6 ${a}`, () => expect(np.classifyAddress(a).ok).toBe(true));
  it('rejects ambiguous or malformed syntax instead of interpreting it', () => {
    for (const a of ['', '1', '1.1', '1.1.1', '01.1.1.1', '1.1.1.01', '0x7f.0.0.1', '2130706433', '1.1.1.256', '1.1.1.1.1', ' 1.1.1.1', '1.1.1.1 ', '::1%eth0', 'fe80::1%1', '2606:4700::1111%25en0', ':::', '1::2::3', '2606:4700:4700:0:0:0:0:0:1111', '12345::1', 'g::1', '::ffff:1.1.1', '::ffff:01.1.1.1', '2606::1.1.1.1.1', '2606:1:2:3:4:5:6:7::', '::2606:1:2:3:4:5:6:7', '2606:1:2:3::4:5:6:7', '2606::1::2', '2606:1::2::'])
      expect(np.classifyAddress(a).ok, a).toBe(false);
    expect(np.classifyAddress(undefined as never).ok).toBe(false);
  });
  it('a dotted IPv4 tail inside IPv6 is rejected as ambiguous mixed syntax, with global, mapped and private prefixes (Security item)', () => {
    for (const a of ['2001:4860::192.168.1.1', '2001:4860::8.8.8.8', '2606:4700:4700:0:0:0:8.8.8.8', '::ffff:8.8.8.8', '::ffff:192.168.1.1', '64:ff9b::8.8.8.8', '2002::1.2.3.4', '2606:4700::1.1.1.1'])
      expect(np.classifyAddress(a).ok, a).toBe(false);
    for (const u of ['https://[2001:4860::192.168.1.1]/', 'https://[2606:4700::1.1.1.1]/', 'https://[::ffff:8.8.8.8]/']) expect(np.parseUrl(u).ok, u).toBe(false);
    expect(np.parseIPv6Strict('2606:4700:4700:0:0:0:8.8.8.8')).toBe(null);
    expect(np.parseIPv6Strict('2606:4700:4700::1111')).toEqual([0x2606, 0x4700, 0x4700, 0, 0, 0, 0, 0x1111]);
    expect(np.checkResolved(['1.1.1.1', '2001:4860::8.8.8.8']).ok).toBe(false);
  });
});

describe('checkResolved (every address in the answer must pass)', () => {
  it('passes only when all addresses are global', () => expect(np.checkResolved(['1.1.1.1', '2606:4700:4700::1111']).ok).toBe(true));
  it('one bad address anywhere fails the whole lookup', () => {
    expect(np.checkResolved(['1.1.1.1', '10.0.0.1']).ok).toBe(false);
    expect(np.checkResolved(['10.0.0.1', '1.1.1.1']).ok).toBe(false);
    expect(np.checkResolved(['1.1.1.1', '1.0.0.1', '::ffff:7f00:1']).ok).toBe(false);
  });
  it('empty, non-array and oversized answer sets fail', () => {
    expect(np.checkResolved([]).ok).toBe(false); expect(np.checkResolved(undefined as never).ok).toBe(false);
    expect(np.checkResolved(Array.from({ length: 65 }, () => '1.1.1.1')).ok).toBe(false);
    expect(np.checkResolved(Array.from({ length: 64 }, () => '1.1.1.1')).ok).toBe(true);
  });
});

describe('parseUrl', () => {
  it('accepts https, mqtts and wss with default and explicit ports, and canonicalizes host case', () => {
    expect(np.parseUrl('https://API.Example.com/a?b=1')).toMatchObject({ ok: true, scheme: 'https', host: 'api.example.com', port: 443, origin: 'https://api.example.com:443', path: '/a?b=1' });
    expect(np.parseUrl('mqtts://broker.example.com')).toMatchObject({ ok: true, port: 8883, origin: 'mqtts://broker.example.com:8883' });
    expect(np.parseUrl('wss://x.example.com:9001/ws')).toMatchObject({ ok: true, port: 9001 });
    expect(np.parseUrl('https://a.com?x=1')).toMatchObject({ ok: true, path: '/?x=1' });
    expect(np.parseUrl('HTTPS://a.com/')).toMatchObject({ ok: true, scheme: 'https' });
  });
  const refused: Array<[string, string]> = [
    ['plain http', 'http://a.com/'], ['plain ws', 'ws://a.com/'], ['plain mqtt', 'mqtt://a.com'], ['ftp', 'ftp://a.com/'], ['file', 'file:///etc/passwd'], ['javascript', 'javascript:alert(1)'], ['no scheme', 'a.com/x'], ['relative', '/x'],
    ['userinfo', 'https://user:pass@a.com/'], ['userinfo trick', 'https://allowed.com@evil.com/'], ['userinfo with encoded at', 'https://allowed.com%40evil.com/'], ['empty userinfo', 'https://@a.com/'],
    ['fragment', 'https://a.com/#x'], ['backslash', 'https://a.com\\@evil.com/'], ['space', 'https://a.com/a b'], ['tab', 'https://a.com/\t'], ['newline', 'https://a.com/\n'], ['NUL', 'https://a.com/\u0000'], ['non-ASCII host', 'https://exämple.com/'], ['non-ASCII path', 'https://a.com/é'],
    ['trailing-dot host', 'https://a.com./'], ['double dot', 'https://a..com/'], ['leading hyphen label', 'https://-a.com/'], ['trailing hyphen label', 'https://a-.com/'], ['underscore host', 'https://a_b.com/'], ['percent in host', 'https://a%2ecom/'], ['empty host', 'https:///x'], ['empty host with port', 'https://:443/'],
    ['port 0', 'https://a.com:0/'], ['port 65536', 'https://a.com:65536/'], ['port leading zero', 'https://a.com:0443/'], ['port hex', 'https://a.com:0x1bb/'], ['empty port', 'https://a.com:/'], ['port with plus', 'https://a.com:+443/'], ['port too long', 'https://a.com:000443/'],
    ['decimal IP', 'https://2130706433/'], ['hex IP', 'https://0x7f000001/'], ['hex dotted IP', 'https://0x7f.0.0.1/'], ['octal IP', 'https://0177.0.0.1/'], ['short IP', 'https://127.1/'], ['short IP 3', 'https://127.0.1/'], ['padded IP', 'https://127.000.000.001/'], ['IP with trailing dot', 'https://127.0.0.1./'], ['numeric last label', 'https://a.123/'],
    ['loopback', 'https://127.0.0.1/'], ['metadata', 'https://169.254.169.254/latest/meta-data'], ['private', 'https://10.0.0.5/'], ['v6 loopback', 'https://[::1]/'], ['v4-mapped', 'https://[::ffff:8.8.8.8]/'], ['v4-mapped hex', 'https://[::ffff:808:808]/'], ['6to4', 'https://[2002:808:808::1]/'], ['nat64', 'https://[64:ff9b::808:808]/'], ['zone id', 'https://[fe80::1%25eth0]/'], ['zone id raw', 'https://[2606:4700::1111%eth0]/'], ['ULA', 'https://[fc00::1]/'],
    ['unbracketed v6', 'https://2606:4700::1111/'], ['unclosed bracket', 'https://[2606:4700::1111/'], ['junk after bracket', 'https://[2606:4700::1111]x/'], ['dot segment', 'https://a.com/../x'], ['dot segment mid', 'https://a.com/a/./b'], ['dot segment query', 'https://a.com/a/..?x'], ['encoded dot segment', 'https://a.com/%2e%2e/x'], ['encoded dot segment upper', 'https://a.com/%2E/x'],
    ['too long', `https://a.com/${'a'.repeat(2048)}`],
  ];
  for (const [label, u] of refused) it(`refuses: ${label}`, () => expect(np.parseUrl(u).ok, u).toBe(false));
  it('url exactly at the 2 KiB limit passes and one more byte fails', () => {
    const base = 'https://a.com/'; const at = base + 'a'.repeat(2048 - base.length);
    expect(at.length).toBe(2048); expect(np.parseUrl(at).ok).toBe(true); expect(np.parseUrl(at + 'a').ok).toBe(false);
  });
  it('non-strings are refused', () => { for (const v of [undefined, null, 5, {}, ['https://a.com']]) expect(np.parseUrl(v as never).ok).toBe(false); });
  it('a global IP literal is allowed and canonical', () => {
    expect(np.parseUrl('https://1.1.1.1/')).toMatchObject({ ok: true, origin: 'https://1.1.1.1:443' });
    expect(np.parseUrl('https://[2606:4700:4700::1111]:8443/')).toMatchObject({ ok: true, origin: 'https://[2606:4700:4700::1111]:8443' });
  });
  it('an origin (allowPath false) refuses a path but accepts a bare or slash origin', () => {
    expect(np.parseUrl('https://a.com', { allowPath: false }).ok).toBe(true);
    expect(np.parseUrl('https://a.com/', { allowPath: false }).ok).toBe(true);
    expect(np.parseUrl('https://a.com/x', { allowPath: false }).ok).toBe(false);
    expect(np.parseUrl('https://a.com?x', { allowPath: false }).ok).toBe(false);
  });
});

describe('allowlist (exact scheme + host + port, no wildcards)', () => {
  const al = np.makeAllowlist(['https://api.example.com', 'mqtts://b.example.com:8883', 'https://api.example.com:8443']);
  it('matches exactly', () => {
    expect(al.check('https://api.example.com/x?y').ok).toBe(true);
    expect(al.check('https://API.EXAMPLE.COM:443/').ok).toBe(true);
    expect(al.check('https://api.example.com:8443/').ok).toBe(true);
    expect(al.check('mqtts://b.example.com/').ok).toBe(true);
  });
  it('refuses a different port, host, subdomain, parent, scheme', () => {
    for (const u of ['https://api.example.com:444/', 'https://example.com/', 'https://x.api.example.com/', 'https://api.example.com.evil.com/', 'https://evilapi.example.com/', 'wss://api.example.com/', 'https://b.example.com/', 'mqtts://api.example.com/'])
      expect(al.check(u).ok, u).toBe(false);
  });
  it('an empty list reaches nothing', () => { expect(np.makeAllowlist([]).check('https://a.com/').ok).toBe(false); });
  it('wildcards, paths, http, userinfo and non-arrays are refused at construction', () => {
    for (const o of ['https://*.example.com', 'https://example.com/x', 'http://example.com', 'https://u@example.com', '*', 'https://*']) expect(() => np.makeAllowlist([o]), o).toThrow();
    expect(() => np.makeAllowlist('https://a.com' as never)).toThrow();
    expect(() => np.makeAllowlist(Array.from({ length: 33 }, (_, i) => `https://a${i}.com`))).toThrow(/at most 32/);
    expect(() => np.makeAllowlist(Array.from({ length: 32 }, (_, i) => `https://a${i}.com`))).not.toThrow();
  });
  it('an allowlisted private literal cannot be constructed', () => { expect(() => np.makeAllowlist(['https://10.0.0.1'])).toThrow(); });
  it('check also applies the url rules (a listed origin does not excuse bad syntax)', () => { expect(al.check('https://api.example.com/../x').ok).toBe(false); expect(al.check('https://u@api.example.com/').ok).toBe(false); });
});

describe('checkHeaders (4.8)', () => {
  it('accepts the allowlist, lowercases names', () => expect(np.checkHeaders({ Accept: 'application/json', 'Content-Type': 'text/plain', 'If-None-Match': '"x"' })).toEqual({ ok: true, headers: { accept: 'application/json', 'content-type': 'text/plain', 'if-none-match': '"x"' } }));
  for (const h of ['Host', 'Connection', 'Upgrade', 'Transfer-Encoding', 'Content-Length', 'Proxy-Authorization', 'Proxy-Connection', 'Expect', 'TE', 'Trailer', 'Keep-Alive', 'Cookie', 'Set-Cookie', 'Forwarded', 'Via', 'Origin', 'Referer', 'Content-Encoding', 'Accept-Encoding', 'Range', 'If-Range', 'Sec-Fetch-Mode', 'X-Forwarded-For', 'X-Anything'])
    it(`refuses ${h}`, () => expect(np.checkHeaders({ [h]: 'x' }, { credentialsGranted: true }).ok).toBe(false));
  it('credential headers need the credentials grant', () => {
    expect(np.checkHeaders({ Authorization: 'Bearer abc' }).ok).toBe(false);
    expect(np.checkHeaders({ 'X-Api-Key': 'abc' }).ok).toBe(false);
    expect(np.checkHeaders({ Authorization: 'Bearer abc' }, { credentialsGranted: true }).ok).toBe(true);
    expect(np.checkHeaders({ 'X-Api-Key': 'abc' }, { credentialsGranted: true }).ok).toBe(true);
  });
  it('refuses duplicates differing only in case, bad names, CR/LF/NUL/non-ASCII values and non-strings', () => {
    expect(np.checkHeaders({ Accept: 'a', accept: 'b' }).ok).toBe(false);
    for (const n of ['', 'a b', 'a:b', 'é', 'a'.repeat(65)]) expect(np.checkHeaders({ [n]: 'x' }).ok, n).toBe(false);
    for (const v of ['a\r\nHost: evil', 'a\nb', 'a\u0000b', 'é', 5, null]) expect(np.checkHeaders({ Accept: v as never }).ok, String(v)).toBe(false);
    for (const h of [null, [], 'x', 5]) expect(np.checkHeaders(h as never).ok).toBe(false);
  });
  it('size limits: one value at 8 KiB passes and over fails; total over 16 KiB fails', () => {
    expect(np.checkHeaders({ Accept: 'a'.repeat(8192) }).ok).toBe(true);
    expect(np.checkHeaders({ Accept: 'a'.repeat(8193) }).ok).toBe(false);
    expect(np.checkHeaders({ Accept: 'a'.repeat(8000), 'Accept-Language': 'a'.repeat(8000), 'Cache-Control': 'a'.repeat(1000) }).ok).toBe(false);
  });
});

describe('methods and redirects', () => {
  it('GET is allowed by default; mutating methods need the change grant; everything else is refused', () => {
    expect(np.checkMethod('GET').ok).toBe(true);
    for (const m of ['POST', 'PUT', 'PATCH', 'DELETE']) { expect(np.checkMethod(m).ok).toBe(false); expect(np.checkMethod(m, { mutateGranted: true }).ok).toBe(true); }
    for (const m of ['HEAD', 'OPTIONS', 'CONNECT', 'TRACE', 'get', 'Get', 'PROPFIND', '', 5]) expect(np.checkMethod(m as never, { mutateGranted: true }).ok, String(m)).toBe(false);
  });
  it('307 and 308 keep the method; 301, 302 and 303 only follow a GET as a GET; other statuses stop', () => {
    expect(np.redirectMethod(307, 'POST')).toEqual({ ok: true, method: 'POST' });
    expect(np.redirectMethod(308, 'PUT')).toEqual({ ok: true, method: 'PUT' });
    for (const s of [301, 302, 303]) { expect(np.redirectMethod(s, 'GET')).toEqual({ ok: true, method: 'GET' }); expect(np.redirectMethod(s, 'POST').ok).toBe(false); expect(np.redirectMethod(s, 'DELETE').ok).toBe(false); }
    for (const s of [300, 304, 305, 306, 309, 200, 0]) expect(np.redirectMethod(s, 'GET').ok, String(s)).toBe(false);
  });
});
