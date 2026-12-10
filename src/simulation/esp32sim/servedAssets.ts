// The served-asset bridge: the engine and the mask ROMs published under the app's base by scripts/esp32simAssets.mjs,
// resolved from the origin that served this page. This is what makes the engine reachable on a host that is not loopback,
// which is where a built copy of the app runs. Same shape as the other bridges, so activateEsp32sim does not know the
// difference.
//
// The page checks each file's length and SHA-256 against manifest.json from the same origin. That catches a truncated,
// corrupted or partially deployed file; it does not authenticate the origin, which already controls the page's own code.
// The pin's hashes are enforced at publish time, not in the page.
import type { Esp32simBridge } from './register';

type FetchLike = (url: string, init?: { cache?: 'no-store'; credentials?: 'omit' }) => Promise<{ ok: boolean; status?: number; json(): Promise<unknown>; arrayBuffer(): Promise<ArrayBuffer> }>;

/**
 * Where the published files sit under the app's base. Vite's base is `./`, so a copy served from a sub-path resolves its
 * assets the way every other asset in the build does, and a root-only deployment gets the same string it had before.
 */
export function servedPrefix(base?: string): string {
  const b = base ?? (import.meta as unknown as { env?: { BASE_URL?: string } }).env?.BASE_URL ?? '/';
  const root = typeof b === 'string' && b.length > 0 ? b : '/';
  return `${root.endsWith('/') ? root : `${root}/`}esp32sim/`;
}
export const SERVED_PREFIX = servedPrefix();
export interface ServedEntry { file: string; sha256: string; bytes: number }
export interface ServedManifest { engine?: ServedEntry; roms?: Record<string, ServedEntry> }

/** Why a served file was refused. 'not-served': the server does not have it. 'missing': it is there but not the pinned file. */
export type ServedFault = 'not-served' | 'missing';
export type ServedResult<T> = { ok: true; bytes: Uint8Array } | { ok: false; romIssue: ServedFault; message: string };

const isRec = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);
const isEntry = (v: unknown): v is ServedEntry => isRec(v) && typeof v.file === 'string' && typeof v.sha256 === 'string' && typeof v.bytes === 'number';

function readManifest(v: unknown): ServedManifest | null {
  if (!isRec(v) || !isEntry(v.engine)) return null;
  const roms: Record<string, ServedEntry> = {};
  if (isRec(v.roms)) for (const [chip, e] of Object.entries(v.roms)) if (isEntry(e)) roms[chip] = e;
  return { engine: v.engine, roms };
}

/** SHA-256 of bytes as lowercase hex, or null where the page cannot compute one (crypto.subtle is missing outside a secure context). */
export async function sha256Hex(bytes: Uint8Array): Promise<string | null> {
  const subtle = (globalThis as { crypto?: { subtle?: { digest(algo: string, data: Uint8Array): Promise<ArrayBuffer> } } }).crypto?.subtle;
  if (!subtle) return null;
  try {
    const d = new Uint8Array(await subtle.digest('SHA-256', bytes));
    return Array.from(d, (b) => b.toString(16).padStart(2, '0')).join('');
  } catch { return null; }
}

/** One published file, fetched and checked against its manifest entry. A 404 means the server does not have it. */
export async function fetchVerified(fetchFn: FetchLike, url: string, entry: ServedEntry): Promise<ServedResult<never>> {
  let r: Awaited<ReturnType<FetchLike>>;
  try { r = await fetchFn(url, { cache: 'no-store', credentials: 'omit' }); }
  catch (e) { return { ok: false, romIssue: 'not-served', message: `${entry.file} could not be fetched (${e instanceof Error ? e.message : 'network error'})` }; }
  if (!r.ok) return { ok: false, romIssue: r.status === 404 ? 'not-served' : 'missing', message: `${entry.file} answered ${r.status ?? 'not ok'}` };
  const bytes = new Uint8Array(await r.arrayBuffer());
  if (bytes.length !== entry.bytes) return { ok: false, romIssue: 'missing', message: `${entry.file} is ${bytes.length} bytes, the pin says ${entry.bytes}` };
  const h = await sha256Hex(bytes);
  if (h === null) return { ok: false, romIssue: 'missing', message: `${entry.file} cannot be checked on this page: no SHA-256 available outside a secure context` };
  if (h !== entry.sha256) return { ok: false, romIssue: 'missing', message: `${entry.file} does not match the pinned SHA-256` };
  return { ok: true, bytes };
}

/** The bridge over the published assets. Undefined where there is no fetch: a caller without one has no page to read. */
export function createServedBridge(fetchFn: FetchLike | undefined, prefix: string = SERVED_PREFIX): Esp32simBridge | undefined {
  if (!fetchFn) return undefined;
  const get = (name: string) => fetchFn(`${prefix}${name}`, { cache: 'no-store', credentials: 'omit' });
  let loaded: Promise<ServedManifest | null> | null = null;
  const manifest = () => (loaded ??= (async () => {
    try { const r = await get('manifest.json'); return r.ok ? readManifest(await r.json()) : null; } catch { return null; }
  })());
  const rom = async (chip: string) => {
    const m = await manifest();
    const entry = m?.roms?.[chip];
    if (!entry) return { ok: false, romIssue: 'not-served' as const, error: { message: `the ${chip} ROM is not published with this page` } };
    const v = await fetchVerified(fetchFn, `${prefix}roms/${entry.file}`, entry);
    return v.ok ? { ok: true, data: { rom: v.bytes } } : { ok: false, romIssue: v.romIssue, error: { message: v.message } };
  };
  return {
    status: async () => {
      try { const r = await get('status.json'); return r.ok ? { ok: true, data: await r.json() } : { ok: false }; } catch { return { ok: false }; }
    },
    engine: async () => {
      const m = await manifest();
      if (!m?.engine) return { ok: false, error: { message: 'no engine is published with this page' } };
      const v = await fetchVerified(fetchFn, `${prefix}engine.wasm`, m.engine);
      return v.ok ? { ok: true, data: { wasm: v.bytes } } : { ok: false, error: { message: v.message } };
    },
    romS3: () => rom('esp32s3'),
    romClassic: () => rom('esp32'),
  };
}
