// Browser-side bridge to the loopback web endpoints (server/esp32simWeb.mjs). Same shape as the Electron bridge, so
// activateEsp32sim does not know the difference. Used ONLY when the page is served from a loopback host and the desktop
// bridge is absent; any failure answers { ok: false } and the board stays on the built-in executor.
import type { Esp32simBridge } from './register';
import { createServedBridge } from './servedAssets';

const LOOPBACK = new Set(['localhost', '127.0.0.1', '[::1]', '::1']);
type FetchLike = (url: string, init?: { cache?: 'no-store'; credentials?: 'omit' }) => Promise<{ ok: boolean; json(): Promise<unknown>; arrayBuffer(): Promise<ArrayBuffer> }>;
const PREFIX = '/__esp32sim/';

export function createWebBridge(loc: { protocol: string; hostname: string } | undefined, fetchFn: FetchLike | undefined): Esp32simBridge | undefined {
  if (!loc || !fetchFn || !(loc.protocol === 'http:' || loc.protocol === 'https:') || !LOOPBACK.has(loc.hostname)) return undefined;
  const get = (name: string) => fetchFn(`${PREFIX}${name}`, { cache: 'no-store', credentials: 'omit' });
  const bytes = async (name: string, key: 'wasm' | 'rom') => {
    try {
      const r = await get(name);
      if (!r.ok) return { ok: false, error: { message: 'not available' } };
      const buf = await r.arrayBuffer();
      return { ok: true, data: { [key]: new Uint8Array(buf) } };
    } catch { return { ok: false, error: { message: 'not available' } }; }
  };
  return {
    status: async () => {
      try { const r = await get('status'); return r.ok ? { ok: true, data: await r.json() } : { ok: false }; } catch { return { ok: false }; }
    },
    engine: () => bytes('engine', 'wasm'),
    romS3: () => bytes('rom-esp32s3', 'rom'),
    romClassic: () => bytes('rom-esp32', 'rom'),
  };
}

/**
 * Every bridge this page can reach, in the order to try them: the desktop bridge (the verified Electron path), else the
 * loopback web endpoint, else the assets the page's own server publishes under /esp32sim/. It is a LIST and not one winner
 * because the loopback bridge exists on every loopback origin whether or not that endpoint is there: a static build served
 * on 127.0.0.1 has no /__esp32sim/, so the bridge answers not-ok, and picking it alone hid the ROMs the same server was
 * publishing. Activation takes the first bridge that reports the engine installed; each bridge checks its own files first.
 */
export function pickBridges(g: { tarboushDesktop?: { esp32sim?: Esp32simBridge }; location?: { protocol: string; hostname: string }; fetch?: FetchLike }): Esp32simBridge[] {
  const desktop = g.tarboushDesktop?.esp32sim;
  if (desktop) return [desktop];
  const out: Esp32simBridge[] = [];
  const dev = createWebBridge(g.location, g.fetch);
  if (dev) out.push(dev);
  const served = createServedBridge(g.fetch);
  if (served) out.push(served);
  return out;
}

/** The first candidate, for a caller that wants one bridge. Activation asks for the list. */
export function pickBridge(g: { tarboushDesktop?: { esp32sim?: Esp32simBridge }; location?: { protocol: string; hostname: string }; fetch?: FetchLike }): Esp32simBridge | undefined {
  return pickBridges(g)[0];
}
