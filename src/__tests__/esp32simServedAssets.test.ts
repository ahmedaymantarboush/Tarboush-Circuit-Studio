// The served-asset path: the engine and mask ROMs published beside the page, checked against a manifest of the pinned
// SHA-256s before anything runs. Every case here uses fakes (no real engine, no real ROM), so what is pinned is the check
// and the words, not a file on disk.
// @vitest-environment node
import { afterEach, describe, expect, it, vi } from 'vitest';
import crypto from 'node:crypto';
import { buildManifest } from '../../scripts/esp32simAssets.mjs';
import { createServedBridge, fetchVerified, servedPrefix, sha256Hex } from '../simulation/esp32sim/servedAssets';
import { pickBridge } from '../simulation/esp32sim/webBridge';
import { activateEsp32sim } from '../simulation/esp32sim/register';
import { esp32RomFallbackReason, getEsp32simFactory, registerEsp32simFactory, setEsp32simRom, setEsp32simRomIssue, setEsp32simStatus } from '../simulation/esp32sim/engineSelect';
import { WorkerSlots } from '../simulation/esp32sim/workerPool';
import { REQUIRED_EXPORTS } from '../simulation/esp32sim/moduleAbi';

afterEach(() => { registerEsp32simFactory(null); setEsp32simStatus({ installed: false }); setEsp32simRom('esp32s3', null); setEsp32simRom('esp32', null); });

const sha = (b: Uint8Array) => crypto.createHash('sha256').update(b).digest('hex');
const u = (n: number): number[] => { const o: number[] = []; do { let b = n & 127; n >>>= 7; if (n) b |= 128; o.push(b); } while (n); return o; };
const sec = (id: number, body: number[]) => [id, ...u(body.length), ...body];
const str = (x: string) => [...u(x.length), ...[...x].map((c) => c.charCodeAt(0))];
/** A minimal module that passes the structural ABI check, so activation reaches the ROM step. */
function goodWasm(): Uint8Array {
  const names = [...REQUIRED_EXPORTS];
  const exp = names.map((n, i) => { const k = n === 'memory' ? 2 : n === '__indirect_function_table' ? 1 : 0; return [...str(n), k, ...u(k === 0 ? i : 0)]; });
  return new Uint8Array([0, 97, 115, 109, 1, 0, 0, 0, ...sec(1, [1, 0x60, 0, 0]), ...sec(3, [...u(names.length), ...names.map(() => 0)]), ...sec(4, [1, 0x70, 0, 1]), ...sec(5, [1, 1, 1, 16]), ...sec(7, [...u(exp.length), ...exp.flat()]), ...sec(10, [...u(names.length), ...names.flatMap(() => [2, 0, 0x0b])])]);
}

const WASM = goodWasm();
const ROM_S3 = new Uint8Array([0x7f, 0x45, 0x4c, 0x46, 1, 2, 3, 4]);
const ROM_CLASSIC = new Uint8Array([0x7f, 0x45, 0x4c, 0x46, 9, 9, 9, 9, 9]);

/** A page's asset tree: path -> bytes, with a 404 for anything absent. */
function page(files: Record<string, Uint8Array | string>) {
  const calls: string[] = [];
  const fetchFn = async (url: string) => {
    calls.push(url);
    const v = files[url];
    if (v === undefined) return { ok: false, status: 404, json: async () => ({}), arrayBuffer: async () => new ArrayBuffer(0) };
    const bytes = typeof v === 'string' ? new TextEncoder().encode(v) : v;
    return { ok: true, status: 200, json: async () => JSON.parse(new TextDecoder().decode(bytes)), arrayBuffer: async () => bytes.slice().buffer };
  };
  return { fetchFn, calls };
}

const manifestOf = (roms: Record<string, Uint8Array> = { esp32s3: ROM_S3, esp32: ROM_CLASSIC }) => ({
  pin: 'deadbeef',
  engine: { file: 'engine.wasm', sha256: sha(WASM), bytes: WASM.length },
  roms: Object.fromEntries(Object.entries(roms).map(([chip, b]) => [chip, { file: `${chip}.elf`, sha256: sha(b), bytes: b.length }])),
});
const published = (m = manifestOf()) => ({
  '/esp32sim/manifest.json': JSON.stringify(m),
  '/esp32sim/status.json': JSON.stringify({ installed: true, commit: 'deadbeef', license: 'MIT' }),
  '/esp32sim/engine.wasm': WASM,
  '/esp32sim/roms/esp32s3.elf': ROM_S3,
  '/esp32sim/roms/esp32.elf': ROM_CLASSIC,
});

describe('a published file is used only when it is the file the pin names', () => {
  it('accepts the pinned bytes, and refuses a same-length impostor as a failed check', async () => {
    const entry = { file: 'a.elf', sha256: sha(ROM_S3), bytes: ROM_S3.length };
    const good = page({ '/a.elf': ROM_S3 });
    const ok = await fetchVerified(good.fetchFn, '/a.elf', entry);
    expect(ok.ok).toBe(true);
    expect(Array.from((ok as { bytes: Uint8Array }).bytes)).toEqual(Array.from(ROM_S3));
    const swap = ROM_S3.slice(); swap[5] ^= 0xff;
    const bad = await fetchVerified(page({ '/a.elf': swap }).fetchFn, '/a.elf', entry);
    expect(bad.ok).toBe(false);
    expect((bad as { romIssue: string }).romIssue).toBe('missing');
  });

  it('says not-served when the server does not have the file, and failed-check when the length differs', async () => {
    const entry = { file: 'a.elf', sha256: sha(ROM_S3), bytes: ROM_S3.length };
    const absent = await fetchVerified(page({}).fetchFn, '/a.elf', entry);
    expect((absent as { romIssue: string }).romIssue).toBe('not-served');
    const short = await fetchVerified(page({ '/a.elf': ROM_S3.slice(0, 3) }).fetchFn, '/a.elf', entry);
    expect((short as { romIssue: string }).romIssue).toBe('missing');
  });

  it('computes the same SHA-256 the pin carries', async () => {
    expect(await sha256Hex(ROM_S3)).toBe(sha(ROM_S3));
  });

  it('refuses a file it cannot check when the page has no SHA-256, and says that is why', async () => {
    const entry = { file: 'a.elf', sha256: sha(ROM_S3), bytes: ROM_S3.length };
    const real = globalThis.crypto;
    vi.stubGlobal('crypto', {});
    try {
      const r = await fetchVerified(page({ '/a.elf': ROM_S3 }).fetchFn, '/a.elf', entry);
      expect(r.ok).toBe(false);
      expect((r as { romIssue: string }).romIssue).toBe('missing');
      expect((r as { message: string }).message).toContain('secure context');
    } finally { vi.stubGlobal('crypto', real); }
  });

  it('takes its prefix from the app base, so a copy served from a sub-path resolves the same files', () => {
    expect(servedPrefix('/')).toBe('/esp32sim/');
    expect(servedPrefix('./')).toBe('./esp32sim/');
    expect(servedPrefix('/studio/')).toBe('/studio/esp32sim/');
    expect(servedPrefix('')).toBe('/esp32sim/');
  });
});

describe('the served bridge resolves the engine and both ROMs from the page it came from', () => {
  it('serves status, engine bytes and each chip ROM', async () => {
    const p = page(published());
    const b = createServedBridge(p.fetchFn, '/esp32sim/')!;
    expect(await b.status()).toMatchObject({ ok: true, data: { installed: true } });
    const e = await b.engine!() as { ok: boolean; data: { wasm: Uint8Array } };
    expect(e.ok).toBe(true);
    expect(e.data.wasm.length).toBe(WASM.length);
    const s3 = await b.romS3!() as { ok: boolean; data: { rom: Uint8Array } };
    expect(Array.from(s3.data.rom)).toEqual(Array.from(ROM_S3));
    const cl = await b.romClassic!() as { ok: boolean; data: { rom: Uint8Array } };
    expect(Array.from(cl.data.rom)).toEqual(Array.from(ROM_CLASSIC));
  });

  it('says not-served for a chip the manifest does not publish, and for a page with no manifest at all', async () => {
    const partial = page(published(manifestOf({ esp32s3: ROM_S3 })));
    const b = createServedBridge(partial.fetchFn, '/esp32sim/')!;
    const cl = await b.romClassic!() as { ok: boolean; romIssue: string };
    expect(cl.ok).toBe(false);
    expect(cl.romIssue).toBe('not-served');
    const bare = createServedBridge(page({}).fetchFn, '/esp32sim/')!;
    const s3 = await bare.romS3!() as { ok: boolean; romIssue: string };
    expect(s3.romIssue).toBe('not-served');
    expect(((await bare.engine!()) as { ok: boolean }).ok).toBe(false);
  });

  it('refuses a ROM that does not match its manifest: a stale manifest beside a fresh file is a failed check, not a run', async () => {
    const files = published();
    const tampered = ROM_S3.slice(); tampered[7] = 0x42;
    files['/esp32sim/roms/esp32s3.elf'] = tampered;
    const s3 = await createServedBridge(page(files).fetchFn, '/esp32sim/')!.romS3!() as { ok: boolean; romIssue: string; error: { message: string } };
    expect(s3.ok).toBe(false);
    expect(s3.romIssue).toBe('missing');
    expect(s3.error.message).toContain('SHA-256');
  });
});

describe('which bridge a page picks', () => {
  it('desktop first, then the loopback endpoint, then the published assets', () => {
    const desktop = { status: async () => ({ ok: false }), engine: async () => ({ ok: false }) };
    const g = { fetch: page({}).fetchFn };
    expect(pickBridge({ ...g, tarboushDesktop: { esp32sim: desktop }, location: { protocol: 'https:', hostname: 'studio.example' } })).toBe(desktop);
    const loop = pickBridge({ ...g, location: { protocol: 'http:', hostname: 'localhost' } });
    expect(loop).not.toBe(desktop);
    expect(loop).toBeTruthy();
    // A page served from anywhere else still gets a bridge: the assets it was served with.
    expect(pickBridge({ ...g, location: { protocol: 'https:', hostname: 'studio.example' } })).toBeTruthy();
    expect(pickBridge({})).toBeUndefined();
  });
});

describe('a missing served ROM is a deployment fault, worded differently from a bad file or an old desktop', () => {
  it('activation reports the deployment sentence when the page does not publish the S3 ROM', async () => {
    const m = manifestOf({ esp32: ROM_CLASSIC });
    const files = published(m);
    delete (files as Record<string, unknown>)['/esp32sim/roms/esp32s3.elf'];
    const api = createServedBridge(page(files).fetchFn, '/esp32sim/');
    const act = await activateEsp32sim({
      apis: api ? [api] : [], slots: new WorkerSlots(4), createPort: () => ({ postMessage() {}, onmessage: null, onerror: null, terminate() {} }) as never,
      createFallback: () => ({ engineName: 'x', engineKind: 'generic-hex', step() {}, getPinDrives: () => ({}), getDebugSnapshot: () => ({}), dispose() {} }) as never,
    });
    expect(act).toBe('active');
    expect(getEsp32simFactory()).toBeTruthy();
    expect(esp32RomFallbackReason('esp32-s3')).toBe('the ESP32-S3 ROM for this board is not on the server that served this page');
  });

  it('keeps the other two sentences for the other two faults', () => {
    setEsp32simStatus({ installed: true });
    setEsp32simRom('esp32s3', null);
    setEsp32simRomIssue('esp32s3', 'missing');
    expect(esp32RomFallbackReason('esp32-s3')).toBe('the pinned ESP32-S3 ROM is missing or failed its check');
    setEsp32simRomIssue('esp32s3', 'old-desktop');
    expect(esp32RomFallbackReason('esp32-s3')).toBe('this desktop build cannot supply the ESP32-S3 ROM');
    setEsp32simRomIssue('esp32s3', 'not-served');
    expect(esp32RomFallbackReason('esp32-s3')).toBe('the ESP32-S3 ROM for this board is not on the server that served this page');
  });
});

describe('the manifest is built from the pin, never from whatever the download claimed', () => {
  const policy = { release: '20260528', license: 'Apache-2.0', files: { 'a.elf': { chip: 'esp32', size: 3, sha256: sha(Buffer.from('abc')) } } };
  it('records the hash of the bytes it is publishing, and the chip the pin names', () => {
    const m = buildManifest({ pin: { commit: 'c0ffee' }, policy, engine: { bytes: Buffer.from('wasm') }, roms: new Map([['a.elf', Buffer.from('abc')]]) });
    expect(m.pin).toBe('c0ffee');
    expect(m.engine).toEqual({ file: 'engine.wasm', sha256: sha(Buffer.from('wasm')), bytes: 4 });
    expect(m.roms).toEqual({ esp32: { file: 'a.elf', sha256: sha(Buffer.from('abc')), bytes: 3 } });
  });
  it('refuses a byte that differs from the pin, and a file the pin does not name', () => {
    expect(() => buildManifest({ pin: { commit: 'c0ffee' }, policy, engine: { bytes: Buffer.from('wasm') }, roms: new Map([['a.elf', Buffer.from('abd')]]) })).toThrow(/SHA-256 differs/);
    expect(() => buildManifest({ pin: { commit: 'c0ffee' }, policy, engine: { bytes: Buffer.from('wasm') }, roms: new Map([['b.elf', Buffer.from('abc')]]) })).toThrow(/not a pinned ROM/);
  });
});
