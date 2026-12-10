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
 * Desktop bridge first (it is the verified Electron path); otherwise the loopback web bridge; otherwise the assets this
 * page's own server publishes under /esp32sim/. The third is what a built copy of the app has: no Electron, no loopback,
 * and the engine and ROMs served beside the page. Each bridge checks its own files before anything runs.
 */
export function pickBridge(g: { tarboushDesktop?: { esp32sim?: Esp32simBridge }; location?: { protocol: string; hostname: string }; fetch?: FetchLike }): Esp32simBridge | undefined {
  return g.tarboushDesktop?.esp32sim ?? createWebBridge(g.location, g.fetch) ?? createServedBridge(g.fetch);
}
