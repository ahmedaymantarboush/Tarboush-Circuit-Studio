// @vitest-environment node
import { describe, expect, it, vi } from 'vitest';
import { createRequire } from 'node:module';
import { EventEmitter } from 'node:events';
import nodeHttp from 'node:http';
import nodeNet from 'node:net';
const req = createRequire(import.meta.url);
const { createPinnedFetch, isPrivateIp, isPrivateHost, parseIp } = req('../../desktop/aiIpc.cjs');

// A fake http(s) module: request() records its options and answers with a chosen status/body.
const fakeMod = (status = 200, body: string | null = '{"ok":true}') => {
  const calls: Array<{ url: unknown; opts: Record<string, unknown> }> = [];
  const mod = {
    request: (url: unknown, opts: Record<string, unknown>, cb: (res: unknown) => void) => {
      calls.push({ url, opts });
      const res = new EventEmitter() as EventEmitter & { statusCode: number; headers: Record<string, string> };
      res.statusCode = status; res.headers = {};
      const r = new EventEmitter() as EventEmitter & { write: (b: unknown) => void; end: () => void; destroy: (e?: unknown) => void };
      r.write = () => {};
      r.end = () => { queueMicrotask(() => { cb(res); if (body !== null) (res as EventEmitter).emit('data', Buffer.from(body)); (res as EventEmitter).emit('end'); }); };
      r.destroy = () => {};
      return r;
    },
  };
  return { mod, calls };
};

describe('parseIp / isPrivateIp', () => {
  it.each(['10.0.0.5', '127.0.0.1', '169.254.1.1', '172.16.0.1', '172.31.1.1', '192.168.1.1', '100.64.0.1', '100.127.1.1', '0.0.0.1', '224.0.0.1',
    '192.0.0.1', '192.0.0.255', '198.18.0.1', '198.19.255.1', '255.255.255.255', '255.255.255.254', '240.0.0.1', // 240/4 reserved, a >= 224
    '::1', '::', '::8.8.8.8', '::127.0.0.1', 'fc00::1', 'fd12::9', 'fe80::1', 'feab::2', 'fec0::1', 'fef0::1', 'ff02::1',
    '64:ff9b::1', '0064:ff9b::1', '2002::1', '2002:0808::1',
    '::ffff:10.0.0.1', '0:0:0:0:0:ffff:7f00:1', '::ffff:192.168.0.1', '::ffff:100.64.0.1'])('refuses %s', (ip) => {
    expect(isPrivateIp(ip)).toBe(true);
  });
  it.each(['8.8.8.8', '93.184.216.34', '1.1.1.1', '172.15.0.1', '172.32.0.1', '100.63.0.1', '100.128.0.1', '192.0.1.1', '198.17.0.1', '198.20.0.1',
    '2606:4700:4700::1111', '2001:4860:4860::8888', '::ffff:8.8.8.8'])('allows %s', (ip) => {
    expect(isPrivateIp(ip)).toBe(false);
  });
  it('unparseable input is not a public IP', () => {
    for (const bad of ['', 'not-an-ip', '1.2.3.256', '1.2.3.4.5', ':::1', 'gg::1', '::ffff:999.1.1.1', '12345::1', '1:', ':1', '1::2::3', '1:2:3:4:5:6:7', '1:2:3:4:5:6:7:8:9', '::1::']) expect(isPrivateIp(bad)).toBe(true);
    expect(parseIp('not-an-ip')).toBe(null);
    expect(parseIp('1:')).toBe(null);
    expect(parseIp(':1')).toBe(null);
  });
  it('isPrivateHost routes IP literals through the same rules, brackets or not', () => {
    expect(isPrivateHost('[64:ff9b::1]')).toBe(true);
    expect(isPrivateHost('[2002::1]')).toBe(true);
    expect(isPrivateHost('192.0.0.9')).toBe(true);
    expect(isPrivateHost('198.18.1.1')).toBe(true);
    expect(isPrivateHost('[2606:4700:4700::1111]')).toBe(false);
    expect(isPrivateHost('api.openai.com')).toBe(false);
    expect(isPrivateHost('foo.local')).toBe(true);
  });
});

describe('createPinnedFetch (DNS pinning against rebinding)', () => {
  const URL_ = 'https://api.example.com/v1/models';
  it('resolves once, connects to the pinned IP via lookup, keeps SNI/Host on the hostname', async () => {
    const { mod, calls } = fakeMod();
    const resolve = vi.fn(async () => [{ address: '93.184.216.34', family: 4 }]);
    const f = createPinnedFetch({ resolveImpl: resolve, httpsImpl: mod as never });
    const res = await f(URL_, { method: 'GET', headers: { authorization: 'Bearer x' } });
    expect(res.status).toBe(200);
    expect(await res.text()).toBe('{"ok":true}');
    expect(resolve).toHaveBeenCalledTimes(1);
    expect(resolve).toHaveBeenCalledWith('api.example.com');
    const opts = calls[0].opts;
    expect(opts.servername).toBe('api.example.com');
    // The lookup honours both shapes: all:false -> (address, family); all:true (Node 20+) -> [{address, family}]
    const single = await new Promise((done) => (opts.lookup as Function)('api.example.com', {}, (_e: unknown, a: string, fam: number) => done([a, fam])));
    expect(single).toEqual(['93.184.216.34', 4]);
    const all = await new Promise((done) => (opts.lookup as Function)('api.example.com', { all: true }, (_e: unknown, addrs: unknown) => done(addrs)));
    expect(all).toEqual([{ address: '93.184.216.34', family: 4 }]);
  });
  it('rebinding: a later private answer never matters, the first public answer is the only resolution used', async () => {
    const { mod, calls } = fakeMod();
    let n = 0;
    const resolve = vi.fn(async () => (++n === 1 ? [{ address: '93.184.216.34', family: 4 }] : [{ address: '10.0.0.9', family: 4 }]));
    const f = createPinnedFetch({ resolveImpl: resolve, httpsImpl: mod as never });
    await f(URL_, { method: 'GET' });
    const opts = calls[0].opts;
    const pinned = await new Promise((done) => (opts.lookup as Function)('api.example.com', {}, (_e: unknown, a: string) => done(a)));
    expect(pinned).toBe('93.184.216.34');
    await expect(f(URL_, { method: 'GET' })).rejects.toThrow(/private/i);
    expect(calls).toHaveLength(1);
  });
  it.each([
    [['10.1.2.3'], 'private-only'],
    [['192.168.0.1'], 'lan'],
    [['169.254.10.10'], 'link-local'],
    [['fd00::1'], 'ULA'],
    [['::ffff:10.0.0.1'], 'IPv4-mapped private'],
    [['93.184.216.34', '172.16.5.5'], 'one public, one private (mixed)'],
    [[], 'no answers'],
  ])('refuses to connect when the name resolves to %s (%s)', async (addrs) => {
    const { mod, calls } = fakeMod();
    const resolve = vi.fn(async () => (addrs as string[]).map((a) => ({ address: a, family: a.includes(':') ? 6 : 4 })));
    const f = createPinnedFetch({ resolveImpl: resolve, httpsImpl: mod as never });
    await expect(f(URL_, { method: 'GET' })).rejects.toThrow(/private/i);
    expect(calls).toHaveLength(0);
  });
  it('https to a public IP literal connects without resolving; loopback http is allowed without pinning', async () => {
    const { mod, calls } = fakeMod();
    const resolve = vi.fn();
    const f = createPinnedFetch({ resolveImpl: resolve, httpsImpl: mod as never, httpImpl: mod as never });
    await f('https://8.8.8.8/dns', { method: 'GET' });
    await f('http://localhost:11434/api', { method: 'GET' });
    expect(resolve).not.toHaveBeenCalled();
    expect(calls).toHaveLength(2);
    expect((calls[0].opts as Record<string, unknown>).lookup).toBeUndefined();
  });
  it.each([204, 205, 304])('status %i: a null-body Response is built (Node throws for a body on these), no uncaught throw in main', async (status) => {
    const { mod } = fakeMod(status, null);
    const f = createPinnedFetch({ resolveImpl: async () => [{ address: '93.184.216.34', family: 4 }], httpsImpl: mod as never });
    const res = await f(URL_, { method: 'GET' });
    expect(res.status).toBe(status);
    expect(await res.text()).toBe('');
  });
  it('caps the response body', async () => {
    const big = {
      request: (_u: unknown, _o: unknown, cb: (res: unknown) => void) => {
        const res = new EventEmitter() as EventEmitter & { statusCode: number; headers: Record<string, string> };
        res.statusCode = 200; res.headers = {};
        const r = new EventEmitter() as EventEmitter & { write: () => void; end: () => void; destroy: (e?: unknown) => void };
        let destroyed: unknown = null;
        r.write = () => {};
        r.end = () => {
          queueMicrotask(() => {
            cb(res);
            (res as EventEmitter).emit('data', Buffer.alloc(8 * 1024 * 1024 + 1, 65));
            if (destroyed) (r as EventEmitter).emit('error', destroyed); else (res as EventEmitter).emit('end');
          });
        };
        r.destroy = (e?: unknown) => { destroyed = e; };
        return r;
      },
    };
    const f = createPinnedFetch({ resolveImpl: async () => [{ address: '93.184.216.34', family: 4 }], httpsImpl: big as never });
    await expect(f('https://api.example.com/x', { method: 'GET' })).rejects.toThrow(/too large/i);
  });
});

describe('real net, no fake transport', () => {
  it('real Node accepts the pinned lookup: connecting to the pinned IP fails at the network layer, never with ERR_INVALID_IP_ADDRESS', async () => {
    // Pin "api.example.com" to an unroutable documentation address (192.0.2.x TEST-NET-1). With a 2 s abort the
    // outcome is a network-level error or our abort; the contract under test is that Node consumed the lookup result.
    const ctl = new AbortController();
    const timer = setTimeout(() => ctl.abort(), 2000);
    const f = createPinnedFetch({ resolveImpl: async () => [{ address: '192.0.2.10', family: 4 }] }); // real node:dns shape, real node:https
    let err: (Error & { code?: string }) | null = null;
    try { await f('https://api.example.com/', { method: 'GET', signal: ctl.signal }); } catch (e) { err = e as Error & { code?: string }; }
    clearTimeout(timer);
    expect(err).not.toBe(null);
    expect(String(err!.message)).not.toMatch(/invalid ip address/i);
    expect(err!.code).not.toBe('ERR_INVALID_IP_ADDRESS');
  }, 10000);
  it('real local HTTP server end-to-end: GET and a 204 come back as fetch-shaped Responses', async () => {
    const server = nodeHttp.createServer((rq, rs) => {
      if (rq.url === '/empty') { rs.writeHead(204); rs.end(); return; }
      rs.writeHead(200, { 'content-type': 'application/json' }); rs.end('{"real":true}');
    });
    await new Promise<void>((done) => server.listen(0, '127.0.0.1', () => done()));
    try {
      const port = (server.address() as nodeNet.AddressInfo).port;
      const f = createPinnedFetch({ resolveImpl: async () => [{ address: '127.0.0.1', family: 4 }] });
      // Loopback http needs no resolver; the resolver above is only to prove it is not called for IP literals.
      const r1 = await f(`http://127.0.0.1:${port}/ok`, { method: 'GET' });
      expect(r1.status).toBe(200);
      expect(await r1.text()).toBe('{"real":true}');
      const r2 = await f(`http://127.0.0.1:${port}/empty`, { method: 'GET' });
      expect(r2.status).toBe(204);
      expect(await r2.text()).toBe('');
    } finally {
      await new Promise<void>((done) => server.close(() => done()));
    }
  });
});
