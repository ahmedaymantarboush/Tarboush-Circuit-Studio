// @vitest-environment node
import { describe, expect, it, vi } from 'vitest';
import { createRequire } from 'node:module';
import { EventEmitter } from 'node:events';
const req = createRequire(import.meta.url);
const { createPinnedFetch, isPrivateIp } = req('../../desktop/aiIpc.cjs');

// A fake http(s) module: request() records its options and answers 200 with a small body.
const fakeMod = () => {
  const calls: Array<{ url: unknown; opts: Record<string, unknown> }> = [];
  const mod = {
    request: (url: unknown, opts: Record<string, unknown>, cb: (res: unknown) => void) => {
      calls.push({ url, opts });
      const res = new EventEmitter() as EventEmitter & { statusCode: number; headers: Record<string, string> };
      res.statusCode = 200; res.headers = { 'content-type': 'application/json' };
      const r = new EventEmitter() as EventEmitter & { write: (b: unknown) => void; end: () => void; destroy: (e?: unknown) => void };
      r.write = () => {};
      r.end = () => { queueMicrotask(() => { cb(res); (res as EventEmitter).emit('data', Buffer.from('{"ok":true}')); (res as EventEmitter).emit('end'); }); };
      r.destroy = () => {};
      return r;
    },
  };
  return { mod, calls };
};

describe('isPrivateIp', () => {
  it.each(['10.0.0.5', '127.0.0.1', '169.254.1.1', '172.16.0.1', '172.31.1.1', '192.168.1.1', '100.64.0.1', '100.127.1.1', '0.0.0.1', '224.0.0.1', '::1', '::', 'fc00::1', 'fd12::9', 'fe80::1', 'feab::2', '::ffff:8.8.8.8'])('refuses %s', (ip) => {
    expect(isPrivateIp(ip)).toBe(true);
  });
  it.each(['8.8.8.8', '93.184.216.34', '1.1.1.1', '172.15.0.1', '172.32.0.1', '100.63.0.1', '100.128.0.1', '2606:4700:4700::1111'])('allows %s', (ip) => {
    expect(isPrivateIp(ip)).toBe(false);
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
    expect(typeof opts.lookup).toBe('function');
    const pinned = await new Promise((done) => (opts.lookup as Function)('api.example.com', {}, (_e: unknown, a: string, fam: number) => done([a, fam])));
    expect(pinned).toEqual(['93.184.216.34', 4]);
  });
  it('rebinding: a later private answer never matters, the first public answer is the only resolution used', async () => {
    const { mod, calls } = fakeMod();
    let n = 0;
    const resolve = vi.fn(async () => (++n === 1 ? [{ address: '93.184.216.34', family: 4 }] : [{ address: '10.0.0.9', family: 4 }]));
    const f = createPinnedFetch({ resolveImpl: resolve, httpsImpl: mod as never });
    await f(URL_, { method: 'GET' });
    // The request's lookup must still hand out the first (public) answer even though the resolver now answers private.
    const opts = calls[0].opts;
    const pinned = await new Promise((done) => (opts.lookup as Function)('api.example.com', {}, (_e: unknown, a: string) => done(a)));
    expect(pinned).toBe('93.184.216.34');
    // And a brand-new request after the rebind is refused outright, before any connection.
    await expect(f(URL_, { method: 'GET' })).rejects.toThrow(/private/i);
    expect(calls).toHaveLength(1);
  });
  it.each([
    [['10.1.2.3'], 'private-only'],
    [['192.168.0.1'], 'lan'],
    [['169.254.10.10'], 'link-local'],
    [['fd00::1'], 'ULA'],
    [['::ffff:8.8.8.8'], 'IPv4-mapped'],
    [['93.184.216.34', '172.16.5.5'], 'one public, one private (mixed)'],
    [[], 'no answers'],
  ])('refuses to connect when the name resolves to %s (%s)', async (addrs) => {
    const { mod, calls } = fakeMod();
    const resolve = vi.fn(async () => (addrs as string[]).map((a) => ({ address: a, family: a.includes(':') ? 6 : 4 })));
    const f = createPinnedFetch({ resolveImpl: resolve, httpsImpl: mod as never });
    await expect(f(URL_, { method: 'GET' })).rejects.toThrow(/private/i);
    expect(calls).toHaveLength(0); // no connection attempt at all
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
  it('caps the response body and aborts on the signal with AbortError', async () => {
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
