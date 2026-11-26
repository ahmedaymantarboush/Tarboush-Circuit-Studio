// @vitest-environment node
import { describe, expect, it } from 'vitest';
import { createRequire } from 'node:module';
const require_ = createRequire(import.meta.url);
const { registerVcsIpc, CHANNELS } = require_('../../desktop/vcsIpc.cjs');

const T = ['github', 'pat_11CANARY0tokenVALUE_abcdefghijklmnop'].join('_'); // built at runtime so the secret scanner sees no literal
const GOOD = { senderFrame: { url: 'http://127.0.0.1:1/' } };

function rig(over: Record<string, unknown> = {}) {
  const handlers = new Map<string, (e: unknown, a: unknown) => Promise<any>>();
  const calls: Array<[string, unknown]> = [];
  const mk = (name: string, ret: unknown = { done: true }) => async (a: unknown) => { calls.push([name, a]); return ret; };
  const store: any = { token: null as string | null };
  const tokenStore = {
    save: (t: string) => { if (/\s/.test(t)) throw new Error(`bad token ${t}`); store.token = t; },
    clear: () => { store.token = null; },
    status: () => ({ connected: !!store.token, storage: 'session-only', ...(store.token ? { warning: 'not saved' } : {}) }),
    get: () => store.token,
  };
  const vcs: any = {};
  for (const n of ['clone', 'status', 'diff', 'commit', 'branches', 'checkout', 'pull', 'push']) vcs[n] = mk(n);
  vcs.status = async (a: unknown) => { calls.push(['status', a]); return { branch: 'main', files: [], note: 'leaks ' + (store.token ?? '') }; };
  registerVcsIpc({ ipcMain: { handle: (c: string, f: any) => handlers.set(c, f) }, isAppFrame: (e: any) => e?.senderFrame?.url?.startsWith('http://127.0.0.1:'), tokenStore, vcs, ...over });
  const call = (c: string, a?: unknown, e: unknown = GOOD) => handlers.get(c)!(e, a);
  return { handlers, call, calls, store };
}

describe('vcs IPC allowlist', () => {
  it('registers exactly the allowlisted channels, and none that can read or return a token', () => {
    const { handlers } = rig();
    expect([...handlers.keys()].sort()).toEqual([...CHANNELS].sort());
    expect([...handlers.keys()].sort()).toEqual(['github:clearToken', 'github:saveToken', 'github:status', 'vcs:branches', 'vcs:checkout', 'vcs:clone', 'vcs:commit', 'vcs:diff', 'vcs:pull', 'vcs:push', 'vcs:status']);
    expect([...handlers.keys()].some((c) => /getToken|readToken|token$/i.test(c.replace('saveToken', '').replace('clearToken', '')))).toBe(false);
  });
  it('only the app frame may call: wrong origin, no frame, or a subframe are rejected before anything runs', async () => {
    const { call, calls } = rig();
    for (const e of [{ senderFrame: { url: 'https://evil.example/' } }, {}, null, { senderFrame: null }]) {
      const r = await call('vcs:status', { rootId: 'r' }, e);
      expect(r.ok).toBe(false);
    }
    expect(calls).toEqual([]);
  });
  it('validates argument shapes: unknown keys, wrong types, missing fields, force', async () => {
    const { call, calls } = rig();
    for (const [c, a] of [
      ['vcs:status', undefined], ['vcs:status', null], ['vcs:status', 'r'], ['vcs:status', []], ['vcs:status', {}], ['vcs:status', { rootId: 5 }], ['vcs:status', { rootId: 'r', extra: 1 }],
      ['vcs:push', { rootId: 'r', force: true }], ['vcs:push', { rootId: 'r', remote: 'o' }], ['vcs:clone', { rootId: 'r' }], ['vcs:clone', { rootId: 'r', url: 5 }],
      ['vcs:commit', { rootId: 'r', message: 'm', name: 'n' }], ['vcs:checkout', { rootId: 'r', branch: 'b', create: 'yes' }], ['vcs:diff', { rootId: 'r' }],
      ['github:saveToken', {}], ['github:saveToken', { token: 5 }], ['github:saveToken', { token: 'a', other: 1 }], ['github:status', { x: 1 }],
      ['vcs:status', { rootId: '__proto__' }], ['vcs:status', JSON.parse('{"rootId":"r","__proto__":{"x":1}}')],
    ] as Array<[string, unknown]>) {
      const r = await call(c, a);
      expect(r.ok, `${c} ${JSON.stringify(a)}`).toBe(false);
    }
    expect(calls).toEqual([]);
  });
  it('passes valid calls through with only the validated fields', async () => {
    const { call, calls } = rig();
    expect((await call('vcs:push', { rootId: 'r' })).ok).toBe(true);
    expect((await call('vcs:commit', { rootId: 'r', message: 'm', name: 'n', email: 'e@x.io' })).ok).toBe(true);
    expect(calls[0]).toEqual(['push', { rootId: 'r' }]);
    expect(calls[1]).toEqual(['commit', { rootId: 'r', message: 'm', name: 'n', email: 'e@x.io' }]);
  });
});

describe('the token never comes back over IPC', () => {
  it('saveToken replies with status only, and an error for a bad token does not echo it', async () => {
    const { call, store } = rig();
    const ok = await call('github:saveToken', { token: T });
    expect(JSON.stringify(ok)).not.toContain(T);
    expect(ok.data).toEqual({ connected: true, storage: 'session-only', warning: 'not saved' });
    expect(store.token).toBe(T);
    const bad = await call('github:saveToken', { token: 'has space ' + T });
    expect(bad.ok).toBe(false);
    expect(JSON.stringify(bad)).not.toContain(T);
    expect(JSON.stringify(await call('github:status'))).not.toContain(T);
  });
  it('every reply is scrubbed, even if a service leaks the token into its result or error', async () => {
    const { call } = rig();
    await call('github:saveToken', { token: T });
    expect(JSON.stringify(await call('vcs:status', { rootId: 'r' }))).not.toContain(T);
    const { call: c2 } = rig({ vcs: { clone: async () => { throw Object.assign(new Error(`auth failed for ${T}`), { stack: `at ${T}`, code: 'X' }); } } });
    // a different rig has its own token store, so register the canary through the scrubber by saving first
    await c2('github:saveToken', { token: T });
    const r = await c2('vcs:clone', { rootId: 'r', url: 'https://github.com/a/b' });
    expect(r.ok).toBe(false);
    expect(JSON.stringify(r)).not.toContain(T);
    expect(Object.keys(r.error).sort()).toEqual(['code', 'message']);
  });
  it('scrubs a token that has no recognisable shape, using the stored value', async () => {
    const OPAQUE = 'opaque-secret-VALUE-1234567890';
    const { call } = rig();
    await call('github:saveToken', { token: OPAQUE });
    expect(JSON.stringify(await call('vcs:status', { rootId: 'r' }))).not.toContain(OPAQUE);
  });
  it('clearToken disconnects', async () => {
    const { call, store } = rig();
    await call('github:saveToken', { token: T });
    const r = await call('github:clearToken');
    expect(r.data.connected).toBe(false);
    expect(store.token).toBeNull();
  });
});

describe('preload exposes fixed calls only', () => {
  it('has github and vcs methods, no token getter and no generic invoke', () => {
    const Module = require_('node:module');
    const exposed: Record<string, any> = {};
    const orig = Module._load;
    Module._load = function (req: string, ...rest: unknown[]) {
      if (req === 'electron') return { contextBridge: { exposeInMainWorld: (n: string, v: unknown) => { exposed[n] = v; } }, ipcRenderer: { invoke: () => 0, on: () => 0, removeListener: () => 0 } };
      return orig.call(this, req, ...rest);
    };
    try { delete require_.cache[require_.resolve('../../desktop/preload.cjs')]; require_('../../desktop/preload.cjs'); } finally { Module._load = orig; }
    const api = exposed.tarboushDesktop;
    expect(Object.keys(api.github).sort()).toEqual(['clearToken', 'saveToken', 'status']);
    expect(Object.keys(api.vcs).sort()).toEqual(['branches', 'checkout', 'clone', 'commit', 'diff', 'pull', 'push', 'status']);
    const all = JSON.stringify(Object.keys(api)) + Object.keys(api.github) + Object.keys(api.vcs);
    expect(all).not.toMatch(/invoke|getToken|readToken|send/i);
  });
});
