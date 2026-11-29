// @vitest-environment node
// Real Wi-Fi mode: the pinned-Node startup refusal (plan rev 3 slice 3/4). assertPinnedNode alone is a
// function nobody calls; createBridge must run it BEFORE binding any socket, so an unpinned runtime
// never listens. The env-proof child test already lives in bridgeTransport.test.ts.
import { describe, expect, it, vi } from 'vitest';
import { createBridge, __bridgeTest } from '../bridge/bridge';

// node:http's namespace is frozen (no spyOn): wrap it with vi.mock and count listener creation.
const created = vi.hoisted(() => ({ n: 0 }));
vi.mock('node:http', async (orig) => {
  const real = await orig<typeof import('node:http')>();
  return { ...real, default: real, createServer: ((...a: unknown[]) => { created.n++; return (real.createServer as (...x: unknown[]) => unknown)(...a); }) as typeof real.createServer };
});

const base = { token: 't'.repeat(32), assets: new Map([['/', 'x'], ['/index.html', 'x']]), alive: 'ok', consent: { ask: async () => 'deny' as const } };

describe('bridge startup refuses an unpinned Node', () => {
  it('refuses v20 and v24 with the pinned-Node message and binds nothing', async () => {
    for (const v of ['v20.11.0', 'v24.0.0', 'garbage']) {
      await expect(__bridgeTest.createBridgeWithNodeVersion(base, v)).rejects.toThrow(/pinned Node 22/);
    }
  });
  it('refuses look-alike versions: x22.0.0, 1v22.0.0, v220.0.0, empty (the regex is anchored and the major is exact)', async () => {
    for (const v of ['x22.0.0', '1v22.0.0', ' v22.0.0', 'v220.0.0', 'v2.22.0', '']) {
      await expect(__bridgeTest.createBridgeWithNodeVersion(base, v)).rejects.toThrow(/pinned Node 22/);
    }
  });
  it('accepts v22.x and a bare 22.x', async () => {
    for (const v of ['v22.0.0', '22.11.0']) { const b = await __bridgeTest.createBridgeWithNodeVersion(base, v); await b.close(); }
  });
  it('the public BridgeOptions has no version override (createBridge always checks the running Node)', async () => {
    const b = await createBridge({ ...base, nodeVersion: 'v18.0.0' } as never); // an extra field is ignored, never honoured
    expect(b.port).toBeGreaterThan(0);
    await b.close();
  });
  it('the refusal happens before any listener exists (createServer is never reached)', async () => {
    created.n = 0;
    await expect(__bridgeTest.createBridgeWithNodeVersion(base, 'v18.0.0')).rejects.toThrow(/pinned Node 22/);
    expect(created.n).toBe(0);
  });
  it('the running (pinned) Node starts normally', async () => {
    const b = await createBridge(base);
    expect(b.port).toBeGreaterThan(0);
    await b.close();
  });
});
