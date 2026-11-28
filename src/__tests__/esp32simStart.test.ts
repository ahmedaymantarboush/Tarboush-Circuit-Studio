import { describe, expect, it, afterEach } from 'vitest';
import { createBoardRunner, type BoardRunner } from '../simulation/mcuEmulators';
import { getBoardDefinition } from '../catalog/mcuCatalog';
import { sanitizeFirmwareBlocks, registerEsp32simFactory, setEsp32simStatus, validateEsp32Image, createSupervisedEsp32Runner, makeEsp32simFactory } from '../simulation/esp32sim/engineSelect';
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
    expect(s3.engineName).toMatch(/stopped/i); // engine installed but no ROM: STOPPED, and the badge name says so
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
  it('worker error after start on an S3 (ROM kind): the board stops loudly, never a generic-hex swap', () => {
    let err: Error | null = null;
    const primary: any = Object.assign(fakeRunner(), { error: () => err, ready: () => Promise.resolve() });
    const fb = fakeRunner();
    const r = createSupervisedEsp32Runner({ board: board(image({ chip: 9 }), 'esp32-s3'), def: getBoardDefinition('esp32-s3'), callbacks: cb, createPrimary: () => primary, createFallback: () => fb });
    r.step(10);
    expect(primary.steps).toBe(1);
    err = new Error('worker crashed');
    r.step(10);
    expect(fb.steps).toBe(0); // the fallback never runs
    expect(r.engineKind).toBe('stopped');
    expect(r.engineName).toMatch(/failed while running/);
    expect(r.engineName).not.toMatch(/ROM/i); // the ROM was there; the engine failed
    expect(primary.disposed).toBe(true);
    const notes = events.filter((e) => /esp32sim/i.test(e.summary));
    expect(notes).toHaveLength(1);
    expect(notes[0].summary).toMatch(/stopped/i);
    expect(notes[0].summary).not.toMatch(/built-in executor/i);
    r.step(10);
    expect(events.filter((e) => /esp32sim/i.test(e.summary))).toHaveLength(1); // one notice, not one per frame
  });
  it('createPrimary throws before anything runs on an S3 (no worker slot): start-failed, not run-failed', () => {
    const r = createSupervisedEsp32Runner({ board: board(image({ chip: 9 }), 'esp32-s3'), def: getBoardDefinition('esp32-s3'), callbacks: cb, createPrimary: () => { throw new Error('no worker slot'); }, createFallback: () => fakeRunner() });
    expect(r.engineKind).toBe('stopped');
    expect(r.engineName).toMatch(/could not start/);
    expect(r.engineName).not.toMatch(/while running/);
    r.step(10);
    expect(r.getPinDrives()).toEqual({});
    const notes = events.filter((e) => /esp32sim/i.test(e.summary));
    expect(notes).toHaveLength(1);
    expect(notes[0].summary).toMatch(/stopped/i);
  });
  it('ready() rejects before the first step on an S3: start-failed, not run-failed', async () => {
    const r = createSupervisedEsp32Runner({ board: board(image({ chip: 9 }), 'esp32-s3'), def: getBoardDefinition('esp32-s3'), callbacks: cb, createPrimary: () => Object.assign(fakeRunner(), { error: () => null, ready: () => Promise.reject(new Error('wasm instantiate failed')) }), createFallback: () => fakeRunner() });
    await new Promise((res) => setTimeout(res, 0));
    expect(r.engineKind).toBe('stopped');
    expect(r.engineName).toMatch(/could not start/);
    expect(r.engineName).not.toMatch(/while running/);
  });
  it('after dispose the terminal snapshot says pc, sp and registers are unavailable (not real zeros)', () => {
    const primary: any = Object.assign(fakeRunner(), { error: () => null, ready: () => Promise.resolve() });
    const r = createSupervisedEsp32Runner({ board: board(), def: getBoardDefinition('esp32-c3'), callbacks: cb, createPrimary: () => primary, createFallback: () => fakeRunner() });
    r.dispose?.();
    expect(r.getDebugSnapshot()).toMatchObject({ halted: true, unavailable: ['pc', 'sp', 'registers'] });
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

describe('disposal cannot be revived by a late failure', () => {
  it('ready() rejecting after dispose does not create a fallback, notice or runner', async () => {
    let rejectReady!: (e: Error) => void;
    const primary: any = Object.assign(fakeRunner(), { error: () => null, ready: () => new Promise<void>((_, rej) => { rejectReady = rej; }) });
    let fallbacks = 0;
    const r = createSupervisedEsp32Runner({ board: board(), def: getBoardDefinition('esp32-c3'), callbacks: cb, createPrimary: () => primary, createFallback: () => { fallbacks++; return fakeRunner(); } });
    r.dispose?.();
    expect(primary.disposed).toBe(true);
    rejectReady(new Error('late failure'));
    await new Promise((res) => setTimeout(res, 0));
    expect(fallbacks).toBe(0);
    expect(events).toHaveLength(0);
  });
  it('dispose is idempotent, and a step or an error after dispose does not revive execution', () => {
    let err: Error | null = null;
    let disposes = 0;
    const primary: any = Object.assign(fakeRunner(), { error: () => err, ready: () => new Promise<void>(() => undefined), dispose: () => { disposes++; } });
    let fallbacks = 0;
    const r = createSupervisedEsp32Runner({ board: board(), def: getBoardDefinition('esp32-c3'), callbacks: cb, createPrimary: () => primary, createFallback: () => { fallbacks++; return fakeRunner(); } });
    r.dispose?.(); r.dispose?.();
    expect(disposes).toBe(1);
    err = new Error('boom');
    r.step(10);
    expect(primary.steps).toBe(0);
    expect(fallbacks).toBe(0);
    expect(events).toHaveLength(0);
  });
  it('a fallback that was already running is disposed once, and not recreated afterwards', () => {
    let err: Error | null = null;
    const primary: any = Object.assign(fakeRunner(), { error: () => err, ready: () => new Promise<void>(() => undefined) });
    const fb = fakeRunner(); let made = 0;
    const r = createSupervisedEsp32Runner({ board: board(), def: getBoardDefinition('esp32-c3'), callbacks: cb, createPrimary: () => primary, createFallback: () => { made++; return fb; } });
    err = new Error('x'); r.step(1);
    r.dispose?.(); r.dispose?.(); r.step(1);
    expect(made).toBe(1);
    expect(fb.disposed).toBe(true);
    expect(fb.steps).toBe(1);
  });
});

describe('every public accessor is safe after dispose', () => {
  const touchAll = (r: BoardRunner) => {
    expect(() => r.step(5)).not.toThrow();
    expect(r.getPinDrives()).toEqual({});
    const snap = r.getDebugSnapshot();
    expect(snap.halted).toBe(true);
    expect(snap.boardId).toBe('b1');
    expect(() => r.sendSerialRx?.('x')).not.toThrow();
    expect(r.getRadio?.() ?? null).toBeNull();
    expect(typeof (r.engineName ?? '')).toBe('string');
    expect(() => r.dispose?.()).not.toThrow();
  };
  it('before any fallback', () => {
    const primary: any = Object.assign(fakeRunner(), { error: () => null, ready: () => new Promise<void>(() => undefined) });
    const r = createSupervisedEsp32Runner({ board: board(), def: getBoardDefinition('esp32-c3'), callbacks: cb, createPrimary: () => primary, createFallback: () => fakeRunner() });
    r.dispose?.();
    touchAll(r);
    expect(primary.steps).toBe(0);
  });
  it('after a fallback was running', () => {
    let err: Error | null = null;
    const primary: any = Object.assign(fakeRunner(), { error: () => err, ready: () => new Promise<void>(() => undefined) });
    const fb = fakeRunner(); let made = 0;
    const r = createSupervisedEsp32Runner({ board: board(), def: getBoardDefinition('esp32-c3'), callbacks: cb, createPrimary: () => primary, createFallback: () => { made++; return fb; } });
    err = new Error('x'); r.step(1);
    r.dispose?.();
    const stepsAtDispose = fb.steps;
    touchAll(r);
    expect(fb.steps).toBe(stepsAtDispose);
    expect(made).toBe(1);
  });
});

describe('firmware blocks are bounded before the built-in runner sees them', () => {
  const hostile = (blocks: any) => ({ ...fwOf(image()), blocks });
  it('accepts normal blocks unchanged', () => {
    const r = sanitizeFirmwareBlocks(fwOf(image()));
    expect(r.ok).toBe(true);
    if (r.ok) expect(r.firmware.blocks).toEqual(fwOf(image()).blocks);
  });
  it.each([
    ['one block of 5 million bytes', () => hostile([{ address: 0, data: new Array(5_000_000).fill(0) }])],
    ['many blocks that sum past 4 MB', () => hostile(Array.from({ length: 5 }, (_, i) => ({ address: i * 0x100000, data: new Array(1 << 20).fill(1) })))],
    ['10000 tiny blocks', () => hostile(Array.from({ length: 10000 }, (_, i) => ({ address: i, data: [1] })))],
    ['a block whose data is not an array', () => hostile([{ address: 0, data: { length: 1e9 } }])],
    ['a negative or fractional address', () => hostile([{ address: -5, data: [1] }, { address: 1.5, data: [1] }])],
    ['a block that starts in range but runs past 2^32', () => hostile([{ address: 0xfffffffe, data: [1, 2, 3, 4] }])],
    ['an address past 32 bits', () => hostile([{ address: 2 ** 40, data: [1] }])],
    ['a value that is not a byte', () => hostile([{ address: 0, data: [1, 2, 999] }])],
    ['blocks that is not an array', () => hostile('x')],
  ])('refuses %s', (_n, mk) => {
    const r = sanitizeFirmwareBlocks(mk() as any);
    expect(r.ok).toBe(false);
  });
  it('the fallback receives empty blocks and a loud notice when the blocks are hostile (never the hostile data)', () => {
    setEsp32simStatus(INSTALLED);
    let seen: any = null;
    registerEsp32simFactory(makeEsp32simFactory({ createPrimary: () => { throw new Error('no'); }, createFallback: (b) => { seen = b.firmwareBinary; return fakeRunner(); } }));
    const b = board(image({ chip: 9 }));
    (b.firmwareBinary as any).blocks = [{ address: 0, data: new Array(5_000_000).fill(0) }];
    const r = createBoardRunner(b, getBoardDefinition('esp32-c3'), '', cb);
    expect(r.engineName).toMatch(/limited|generic/i);
    expect(seen.blocks).toEqual([]);
    expect(events.some((e) => /blocks/i.test(e.summary + (e.detail ?? '')))).toBe(true);
  });
  it('the generic hex path for an ESP32 board also caps hostile blocks (constructor loop cannot run away)', () => {
    const b = board(image(), 'esp32-s3');
    (b.firmwareBinary as any).blocks = [{ address: 0, data: { length: 1e9 } }];
    const t0 = Date.now();
    const r = createBoardRunner(b, getBoardDefinition('esp32-s3'), '', cb);
    expect(Date.now() - t0).toBeLessThan(2000);
    expect(r.engineName).toMatch(/limited|generic/i);
    expect(events.some((e) => /blocks/i.test(e.summary + (e.detail ?? '')))).toBe(true);
  });
});

describe('engine kind travels with the runner', () => {
  it('each way a board can end up reports its kind and name together', () => {
    setEsp32simStatus(INSTALLED);
    const primary: any = Object.assign(fakeRunner(), { error: () => null, ready: () => new Promise<void>(() => undefined) });
    registerEsp32simFactory(makeEsp32simFactory({ createPrimary: () => primary, createFallback: () => fakeRunner() }));
    expect(createBoardRunner(board(), getBoardDefinition('esp32-c3'), '', cb).engineKind).toBe('esp32sim');
    expect(createBoardRunner(board(image(), 'esp32-s3'), getBoardDefinition('esp32-s3'), '', cb).engineKind).toBe('stopped');
    expect(createBoardRunner({ ...board(), languageMode: 'arduino', firmwareBinary: undefined } as any, getBoardDefinition('esp32-c3'), '', cb).engineKind).toBe('interpreter');
    expect(createBoardRunner(board(image({ chip: 9 })), getBoardDefinition('esp32-c3'), '', cb).engineKind).toBe('generic-hex');
  });
});

describe('badge identity: engineKind and engineName change together on fallback', () => {
  const def = getBoardDefinition('esp32-c3');
  const make = (primary: any, fb: any) => createSupervisedEsp32Runner({ board: board(), def, callbacks: cb, createPrimary: () => primary, createFallback: () => fb });
  it('primary running: kind esp32sim and the name says esp32sim', () => {
    const r = make(Object.assign(fakeRunner(), { error: () => null, ready: () => new Promise(() => undefined) }), fakeRunner());
    expect(r.engineKind).toBe('esp32sim'); expect(r.engineName).toMatch(/esp32sim/i);
  });
  it('after a crash: kind is generic-hex and the name is the limited executor, never one without the other', () => {
    let err: Error | null = null;
    const r = make(Object.assign(fakeRunner(), { error: () => err, ready: () => new Promise(() => undefined) }), fakeRunner());
    err = new Error('boom'); r.step(1);
    expect(r.engineKind).toBe('generic-hex'); expect(r.engineName).toMatch(/limited|generic/i); expect(r.engineName).not.toMatch(/esp32sim/i);
  });
  it('after ready() rejects and after a creation throw: same pair', async () => {
    const a = make(Object.assign(fakeRunner(), { error: () => null, ready: () => Promise.reject(new Error('x')) }), fakeRunner());
    await new Promise((res) => setTimeout(res, 0));
    expect(a.engineKind).toBe('generic-hex'); expect(a.engineName).not.toMatch(/esp32sim/i);
    const b = createSupervisedEsp32Runner({ board: board(), def, callbacks: cb, createPrimary: () => { throw new Error('no Worker'); }, createFallback: () => fakeRunner() });
    expect(b.engineKind).toBe('generic-hex'); expect(b.engineName).not.toMatch(/esp32sim/i);
  });
  it('a fallback runner that arrives already labelled esp32sim (stale label) is relabelled as a pair', () => {
    const stale: any = fakeRunner('esp32sim engine (generic model, not cycle-exact hardware)'); stale.engineKind = 'esp32sim';
    const r = make(Object.assign(fakeRunner(), { error: () => new Error('dead'), ready: () => new Promise(() => undefined) }), stale);
    r.step(1);
    expect(r.engineKind).toBe('generic-hex'); expect(r.engineName).toMatch(/limited|generic/i); expect(r.engineName).not.toMatch(/esp32sim/i);
  });
});

describe('badge identity on the image-refusal fallback path', () => {
  it('a fallback that arrives already labelled esp32sim is relabelled as a pair when the image is refused', () => {
    const stale: any = fakeRunner('esp32sim engine (generic model, not cycle-exact hardware)'); stale.engineKind = 'esp32sim';
    const f = makeEsp32simFactory({ createPrimary: () => { throw new Error('must not start'); }, createFallback: () => stale });
    const bad = board(image({ magic: 0x7f }));
    const r = f(bad, getBoardDefinition('esp32-c3'), cb)!;
    expect(r.engineKind).toBe('generic-hex');
    expect(r.engineName).toMatch(/limited|generic/i); expect(r.engineName).not.toMatch(/esp32sim/i);
  });
});
