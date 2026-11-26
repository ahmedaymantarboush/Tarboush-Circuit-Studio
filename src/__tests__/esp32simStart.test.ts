import { describe, expect, it, afterEach } from 'vitest';
import { createBoardRunner, type BoardRunner } from '../simulation/mcuEmulators';
import { getBoardDefinition } from '../catalog/mcuCatalog';
import { registerEsp32simFactory, setEsp32simStatus, validateEsp32Image, createSupervisedEsp32Runner, makeEsp32simFactory } from '../simulation/esp32sim/engineSelect';
import type { TcsBoard } from '../types/circuit';

/** A minimal ESP32-C3 app image: header(24) + one segment header(8) + data. chip id 5 = ESP_CHIP_ID_ESP32C3. */
function image(over: { chip?: number; entry?: number; segs?: number; dataLen?: number; magic?: number; truncate?: number } = {}): number[] {
  const dl = over.dataLen ?? 16;
  const b = new Array(24 + 8 + dl).fill(0xa5);
  b[0] = over.magic ?? 0xe9; b[1] = over.segs ?? 1;
  const entry = over.entry ?? 0x42000000;
  for (let i = 0; i < 4; i++) b[4 + i] = (entry >>> (8 * i)) & 0xff;
  b[12] = (over.chip ?? 5) & 0xff; b[13] = ((over.chip ?? 5) >> 8) & 0xff;
  for (let i = 0; i < 4; i++) { b[24 + i] = 0; b[28 + i] = (dl >>> (8 * i)) & 0xff; }
  return over.truncate ? b.slice(0, over.truncate) : b;
}
const fwOf = (bytes: number[], format = 'bin') => ({ format, fileName: 'app.bin', bytes, baseAddress: 0, entryPoint: 0, totalBytes: bytes.length, blocks: [{ address: 0, data: bytes }] }) as any;
const board = (bytes = image(), kind = 'esp32-c3', format = 'bin'): TcsBoard => ({ id: 'b1', boardKind: kind, x: 0, y: 0, activeFileGroupId: 'g', languageMode: 'hex', serialBaudRate: 115200, libraries: [], firmwareBinary: fwOf(bytes, format) } as any);
const events: any[] = [];
const cb: any = { onRadioEvent: () => undefined, onSerialOut: () => undefined, onProtocolEvent: (e: any) => events.push(e) };
const INSTALLED = { installed: true, accuracyLabel: 'generic-model' };
afterEach(() => { registerEsp32simFactory(null); setEsp32simStatus({ installed: false }); events.length = 0; });

function fakeRunner(name?: string): BoardRunner & { disposed: boolean; steps: number } {
  const r: any = { disposed: false, steps: 0, engineName: name, step() { r.steps++; }, getPinDrives: () => ({}), getDebugSnapshot: () => ({ engine: name ?? 'fake' }), dispose() { r.disposed = true; } };
  return r;
}

describe('image validation before boot', () => {
  const def = getBoardDefinition('esp32-c3');
  it('accepts a well-formed C3 app image and returns exactly those bytes', () => {
    const v = validateEsp32Image(board().firmwareBinary!, def);
    expect(v.ok).toBe(true);
    if (v.ok) expect([...v.bytes]).toEqual(image());
  });
  it.each([
    ['not an app image (hex format)', () => board(image(), 'esp32-c3', 'ihex').firmwareBinary!],
    ['wrong magic', () => fwOf(image({ magic: 0x7f }))],
    ['another chip id (ESP32-S3 = 9)', () => fwOf(image({ chip: 9 }))],
    ['entry point 0', () => fwOf(image({ entry: 0 }))],
    ['zero segments', () => fwOf(image({ segs: 0 }))],
    ['segment longer than the file', () => fwOf(image({ dataLen: 1 << 20, truncate: 60 }))],
    ['header shorter than 24 bytes', () => fwOf(image().slice(0, 20))],
    ['more segments than the file holds', () => fwOf(image({ segs: 5 }))],
    ['byte outside 0..255', () => fwOf([...image().slice(0, 30), 300, ...image().slice(31)])],
    ['totalBytes disagrees with the bytes', () => ({ ...fwOf(image()), totalBytes: 9999 })],
    ['larger than the 4 MB flash', () => fwOf(new Array(4 * 1024 * 1024 + 1).fill(0))],
  ])('refuses: %s, with a reason', (_n, mk) => {
    const v = validateEsp32Image(mk() as any, def);
    expect(v.ok).toBe(false);
    if (!v.ok) expect(v.reason.length).toBeGreaterThan(5);
  });
});

describe('the badge names the runner that actually started', () => {
  it('a healthy esp32sim runner says esp32sim', () => {
    setEsp32simStatus(INSTALLED);
    const primary: any = Object.assign(fakeRunner(), { error: () => null, ready: () => Promise.resolve() });
    registerEsp32simFactory(makeEsp32simFactory({ createPrimary: () => primary as any, createFallback: () => fakeRunner('x') }));
    const r = createBoardRunner(board(), getBoardDefinition('esp32-c3'), '', cb);
    expect(r.engineName).toMatch(/esp32sim/i);
  });
  it('an invalid image falls back at once, loudly, and the name is the fallback, not esp32sim', () => {
    setEsp32simStatus(INSTALLED);
    registerEsp32simFactory(makeEsp32simFactory({ createPrimary: () => { throw new Error('must not start'); }, createFallback: () => fakeRunner() }));
    const r = createBoardRunner(board(image({ chip: 9 })), getBoardDefinition('esp32-c3'), '', cb);
    expect(r.engineName).not.toMatch(/esp32sim/i);
    expect(r.engineName).toMatch(/limited|generic/i);
    expect(events.some((e) => e.bus === 'Sim' && /esp32sim/i.test(e.summary) && /chip|image|refus/i.test(e.summary + (e.detail ?? '')))).toBe(true);
  });
  it('a board that never used esp32sim is named for what it runs (interpreter / generic), even with the engine installed', () => {
    setEsp32simStatus(INSTALLED);
    const src = createBoardRunner({ ...board(), languageMode: 'arduino', firmwareBinary: undefined } as any, getBoardDefinition('esp32-c3'), '', cb);
    expect(src.engineName).toMatch(/interpreter/i);
    const s3 = createBoardRunner(board(image(), 'esp32-s3'), getBoardDefinition('esp32-s3'), '', cb);
    expect(s3.engineName).toMatch(/limited|generic/i);
  });
});

describe('async worker failure falls back loudly', () => {
  it('worker error after start: a loud notice, the fallback takes over, the name changes, the worker is disposed', () => {
    let err: Error | null = null;
    const primary: any = Object.assign(fakeRunner(), { error: () => err, ready: () => Promise.resolve() });
    const fb = fakeRunner();
    const r = createSupervisedEsp32Runner({ board: board(), def: getBoardDefinition('esp32-c3'), callbacks: cb, createPrimary: () => primary, createFallback: () => fb });
    expect(r.engineName).toMatch(/esp32sim/i);
    r.step(10);
    expect(primary.steps).toBe(1);
    err = new Error('worker crashed');
    r.step(10);
    expect(fb.steps).toBe(1);
    expect(r.engineName).not.toMatch(/esp32sim/i);
    expect(primary.disposed).toBe(true);
    expect(events.filter((e) => /esp32sim/i.test(e.summary))).toHaveLength(1); // one notice, not one per frame
    r.step(10);
    expect(events.filter((e) => /esp32sim/i.test(e.summary))).toHaveLength(1);
  });
  it('worker that never becomes ready (ready() rejects) falls back loudly without a step', async () => {
    const primary: any = Object.assign(fakeRunner(), { error: () => null, ready: () => Promise.reject(new Error('wasm instantiate failed')) });
    const fb = fakeRunner();
    const r = createSupervisedEsp32Runner({ board: board(), def: getBoardDefinition('esp32-c3'), callbacks: cb, createPrimary: () => primary, createFallback: () => fb });
    await new Promise((res) => setTimeout(res, 0));
    expect(r.engineName).not.toMatch(/esp32sim/i);
    expect(events.some((e) => /esp32sim/i.test(e.summary) && /wasm instantiate failed/.test(e.summary + (e.detail ?? '')))).toBe(true);
    r.step(5);
    expect(fb.steps).toBe(1);
  });
  it('a primary that throws on creation falls back loudly, never leaves the board without a runner', () => {
    const fb = fakeRunner();
    const r = createSupervisedEsp32Runner({ board: board(), def: getBoardDefinition('esp32-c3'), callbacks: cb, createPrimary: () => { throw new Error('Worker is not defined'); }, createFallback: () => fb });
    expect(r.engineName).not.toMatch(/esp32sim/i);
    r.step(5);
    expect(fb.steps).toBe(1);
    expect(events.some((e) => /esp32sim/i.test(e.summary))).toBe(true);
  });
});
