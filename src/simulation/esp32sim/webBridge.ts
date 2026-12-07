// Browser-side bridge to the loopback web endpoints (server/esp32simWeb.mjs). Same shape as the Electron bridge, so
// activateEsp32sim does not know the difference. Used ONLY when the page is served from a loopback host and the desktop
// bridge is absent; any failure answers { ok: false } and the board stays on the built-in executor.
import type { Esp32simBridge } from './register';

const LOOPBACK = new Set(['localhost', '127.0.0.1', '[::1]', '::1']);
type FetchLike = (url: string, init?: { cache?: 'no-store'; credentials?: 'omit'; method?: 'POST' }) => Promise<{ ok: boolean; json(): Promise<unknown>; arrayBuffer(): Promise<ArrayBuffer> }>;
const PREFIX = '/__esp32sim/';

export function createWebBridge(loc: { protocol: string; hostname: string } | undefined, fetchFn: FetchLike | undefined): Esp32simBridge | undefined {
  if (!loc || !fetchFn || !(loc.protocol === 'http:' || loc.protocol === 'https:') || !LOOPBACK.has(loc.hostname)) return undefined;
  const get = (name: string) => fetchFn(`${PREFIX}${name}`, { cache: 'no-store', credentials: 'omit' });
  // The in-app ROM download: a state read is a GET, a start or resume is a POST to a fixed name the page cannot vary.
  const json = async (r: { ok: boolean; json(): Promise<unknown> }) => {
    try { return r.ok ? { ok: true as const, data: await r.json() } : { ok: false as const }; } catch { return { ok: false as const }; }
  };
  const fetchRom = async (name: 'rom-esp32s3' | 'rom-esp32', start: boolean) => {
    try {
      const r = await fetchFn(`${PREFIX}${name}-${start ? 'fetch' : 'state'}`, start ? { method: 'POST', cache: 'no-store', credentials: 'omit' } : { cache: 'no-store', credentials: 'omit' });
      return json(r);
    } catch { return { ok: false as const }; }
  };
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
    romFetchState: (name) => fetchRom(name, false),
    romFetchStart: (name) => fetchRom(name, true),
  };
}

/** Desktop bridge first (it is the verified Electron path); otherwise the loopback web bridge; otherwise none. */
export function pickBridge(g: { tarboushDesktop?: { esp32sim?: Esp32simBridge }; location?: { protocol: string; hostname: string }; fetch?: FetchLike }): Esp32simBridge | undefined {
  return g.tarboushDesktop?.esp32sim ?? createWebBridge(g.location, g.fetch);
}
