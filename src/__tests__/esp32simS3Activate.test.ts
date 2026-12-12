// ESP32-S3 activation of the esp32sim engine: merged flash image + pinned chip ROM, same registration path as the C3.
// Everything here runs with fakes (no wasm, no ROM file): it checks selection, validation, the init message and loud fallback.
import { afterEach, describe, expect, it } from 'vitest';
import { activateEsp32sim, C3_PINS } from '../simulation/esp32sim/register';
import { createBoardRunner } from '../simulation/mcuEmulators';
import { esp32RomFallbackReason, chooseEsp32Engine, getEsp32simFactory, registerEsp32simFactory, romChipFor, setEsp32simStatus, setEsp32simRom, getEsp32simRom, validateEsp32Image } from '../simulation/esp32sim/engineSelect';
import { KIND_TUPLES } from '../simulation/esp32sim/engineKinds';
import { WorkerSlots } from '../simulation/esp32sim/workerPool';
import { REQUIRED_EXPORTS } from '../simulation/esp32sim/moduleAbi';
import { getBoardDefinition } from '../catalog/mcuCatalog';
import { mergedImage } from './helpers/mergedFixture';

afterEach(() => { registerEsp32simFactory(null); setEsp32simStatus({ installed: false }); setEsp32simRom('esp32s3', null); setEsp32simRom('esp32', null); });

const u = (n: number): number[] => { const o: number[] = []; do { let b = n & 127; n >>>= 7; if (n) b |= 128; o.push(b); } while (n); return o; };
const sec = (id: number, body: number[]) => [id, ...u(body.length), ...body];
const str = (x: string) => [...u(x.length), ...[...x].map((c) => c.charCodeAt(0))];
function goodWasm(): Uint8Array {
  const names = [...REQUIRED_EXPORTS];
  const exp = names.map((n, i) => { const k = n === 'memory' ? 2 : n === '__indirect_function_table' ? 1 : 0; return [...str(n), k, ...u(k === 0 ? i : 0)]; });
  return new Uint8Array([0, 97, 115, 109, 1, 0, 0, 0, ...sec(1, [1, 0x60, 0, 0]), ...sec(3, [...u(names.length), ...names.map(() => 0)]), ...sec(4, [1, 0x70, 0, 1]), ...sec(5, [1, 1, 1, 16]), ...sec(7, [...u(exp.length), ...exp.flat()]), ...sec(10, [...u(names.length), ...names.flatMap(() => [2, 0, 0x0b])])]);
}
const ROM = new Uint8Array([0x7f, 0x45, 0x4c, 0x46, 1, 2, 3, 4]);
const ok = (data: unknown) => ({ ok: true, data });
const S3 = KIND_TUPLES['esp32-s3'];
const S3_IMG = mergedImage(S3);
const fb = (bytes: Uint8Array) => ({ format: 'bin', fileName: 'merged.bin', bytes: Array.from(bytes), baseAddress: 0, entryPoint: 0, totalBytes: bytes.length, blocks: [] });
const board = (kind: string, bytes: Uint8Array, id = 'b1') => ({ id, boardKind: kind, x: 0, y: 0, activeFileGroupId: 'g', languageMode: 'hex', serialBaudRate: 115200, libraries: [], firmwareBinary: fb(bytes) }) as any;
const cb = (events: any[] = []): any => ({ onRadioEvent() {}, onSerialOut() {}, onProtocolEvent: (e: any) => events.push(e) });
const fakeFb = () => ({ engineName: 'x', engineKind: 'generic-hex', step() {}, getPinDrives: () => ({}), getDebugSnapshot: () => ({}), dispose() {} }) as any;
const deps = (sent: any[], api: Record<string, unknown> = {}) => ({
  apis: [{ status: async () => ok({ installed: true, commit: 'abc', license: 'MIT', accuracyLabel: 'generic-model' }), engine: async () => ok({ wasm: goodWasm() }), romS3: async () => ok({ rom: ROM }), ...api }],
  slots: new WorkerSlots(4), createPort: () => ({ postMessage: (m: any) => sent.push(m), onmessage: null, onerror: null, terminate() {} }) as never,
  createFallback: () => fakeFb(),
}) as never;

describe('S3 engine choice needs the engine, the pinned ROM and a merged image', () => {
  it('every S3 board kind in the catalog is a ROM kind, so none of them falls back to the built-in executor', () => {
    for (const kind of ['esp32-s3', 'esp32-s3-n16r8', 'esp32-s3-cam-n16r8', 'xiao-esp32-s3', 'metro-esp32-s3', 'arduino-nano-esp32']) {
      expect(romChipFor(kind), kind).toBe('esp32s3');
      expect(KIND_TUPLES[kind], kind).toBeTruthy();
    }
  });

  it('the N16R8 board is the same chip: stopped without the S3 ROM, an esp32sim board with it', () => {
    const def = getBoardDefinition('esp32-s3-n16r8');
    const img = mergedImage(KIND_TUPLES['esp32-s3-n16r8']);
    expect(romChipFor('esp32-s3-n16r8')).toBe('esp32s3');
    setEsp32simStatus({ installed: true, accuracyLabel: 'generic-model' });
    expect(chooseEsp32Engine(board('esp32-s3-n16r8', img), def)).toBe('stopped');
    setEsp32simRom('esp32s3', ROM);
    expect(chooseEsp32Engine(board('esp32-s3-n16r8', img), def)).toBe('esp32sim');
    expect(chooseEsp32Engine({ ...board('esp32-s3-n16r8', img), languageMode: 'arduino', firmwareBinary: undefined }, def)).toBe('interpreter');
  });
  it('without a ROM the S3 is stopped; with one it is an esp32sim board; classic ESP32 follows the same rule with its own ROM', () => {
    setEsp32simStatus({ installed: true, accuracyLabel: 'generic-model' });
    const def = getBoardDefinition('esp32-s3');
    expect(chooseEsp32Engine(board('esp32-s3', S3_IMG), def)).toBe('stopped');
    setEsp32simRom('esp32s3', ROM);
    expect(chooseEsp32Engine(board('esp32-s3', S3_IMG), def)).toBe('esp32sim');
    expect(chooseEsp32Engine({ ...board('esp32-s3', S3_IMG), languageMode: 'arduino', firmwareBinary: undefined }, def)).toBe('interpreter');
    // Classic ESP32 is a ROM kind too: the S3 ROM does not serve it
    expect(chooseEsp32Engine(board('esp32-devkit-v1', S3_IMG), getBoardDefinition('esp32-devkit-v1'))).toBe('stopped');
    setEsp32simRom('esp32', ROM);
    expect(chooseEsp32Engine(board('esp32-devkit-v1', S3_IMG), getBoardDefinition('esp32-devkit-v1'))).toBe('esp32sim');
    setEsp32simStatus({ installed: false });
    expect(chooseEsp32Engine(board('esp32-s3', S3_IMG), def)).toBe('generic-hex');
  });
  it('the ROM is kept only for a known chip and only as bytes', () => {
    setEsp32simRom('esp32s3', ROM); expect(getEsp32simRom('esp32s3')).toBe(ROM);
    setEsp32simRom('esp32', ROM); expect(getEsp32simRom('esp32')).toBe(ROM);
    expect(getEsp32simRom('esp32c3')).toBeNull();
    setEsp32simRom('esp32s3', null); expect(getEsp32simRom('esp32s3')).toBeNull();
    setEsp32simRom('esp32', new Uint8Array(0)); expect(getEsp32simRom('esp32')).toBeNull();
    setEsp32simRom('esp32', 'abc' as never); expect(getEsp32simRom('esp32')).toBeNull();
  });
});

describe('S3 image validation is the merged-image check, not the app-image check', () => {
  const def = getBoardDefinition('esp32-s3');
  it('accepts a merged flash image', () => { expect(validateEsp32Image(fb(S3_IMG) as any, def).ok).toBe(true); });
  it('refuses a bare app image with the merged-image reason, and a wrong-chip merged image', () => {
    const app = new Uint8Array(64); app[0] = 0xe9; app[1] = 1; app[7] = 0x40; app[12] = 9;
    const r = validateEsp32Image(fb(app) as any, def); expect(r.ok).toBe(false);
    const wrong = mergedImage(KIND_TUPLES['esp32-c3']);
    const w = validateEsp32Image(fb(wrong) as any, def); expect(w.ok).toBe(false);
  });
  it('accepts an image over 4 MB up to the 8 MB flash of the DevKitC-1, and refuses larger', () => {
    expect(validateEsp32Image(fb(mergedImage(S3, { length: 5 * 1024 * 1024 })) as any, def).ok).toBe(true);
    expect(validateEsp32Image(fb(mergedImage(S3, { length: 8 * 1024 * 1024 })) as any, def).ok).toBe(true);
    const r = validateEsp32Image(fb(new Uint8Array(8 * 1024 * 1024 + 1)) as any, def);
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.reason).toMatch(/larger than the flash/);
  });
  it('C3 still takes a raw app image', () => {
    const app = new Array(32).fill(0); app[0] = 0xe9; app[1] = 1; app[7] = 0x42; app[12] = 5;
    expect(validateEsp32Image({ format: 'bin', fileName: 'a', bytes: app, baseAddress: 0, entryPoint: 0, totalBytes: 32, blocks: [] } as any, getBoardDefinition('esp32-c3')).ok).toBe(true);
  });
});

describe('registered factory on an S3 board', () => {
  it('init carries kind esp32-s3, engine board none, the ROM and the S3 pin ranges; C3 init carries no ROM', async () => {
    const sent: any[] = [];
    expect(await activateEsp32sim(deps(sent))).toBe('active');
    const r: any = getEsp32simFactory()!(board('esp32-s3', S3_IMG), getBoardDefinition('esp32-s3'), cb());
    expect(r.engineKind).toBe('esp32sim');
    const init = sent.find((m) => m.cmd === 'init');
    expect(init.kind).toBe('esp32-s3'); expect(init.board).toBe('none');
    expect(init.rom).toBeInstanceOf(Uint8Array); expect([...init.rom]).toEqual([...ROM]);
    expect(init.outputPins).toContain(48); expect(init.outputPins).toContain(35); expect(init.outputPins).not.toContain(33); expect(init.outputPins).not.toContain(34); for (const p of [26, 27, 28, 29, 30, 31, 32]) expect(init.outputPins).not.toContain(p); expect(init.outputPins).not.toContain(22);
    const c3img = new Array(32).fill(0); c3img[0] = 0xe9; c3img[1] = 1; c3img[7] = 0x42; c3img[12] = 5;
    const c3: any = { ...board('esp32-c3', S3_IMG, 'c3'), firmwareBinary: { format: 'bin', fileName: 'a', bytes: c3img, baseAddress: 0, entryPoint: 0, totalBytes: 32, blocks: [] } };
    getEsp32simFactory()!(c3, getBoardDefinition('esp32-c3'), cb());
    const initC3 = sent.filter((m) => m.cmd === 'init')[1];
    expect(initC3.rom).toBeUndefined(); expect(initC3.outputPins).toEqual(C3_PINS);
    r.dispose?.();
  });
  it('an 8 MB S3 image passes activation and reaches the worker through the pool', async () => {
    const sent: any[] = [];
    expect(await activateEsp32sim(deps(sent))).toBe('active');
    const big = mergedImage(S3, { length: 8 * 1024 * 1024 });
    const r: any = getEsp32simFactory()!(board('esp32-s3', big), getBoardDefinition('esp32-s3'), cb());
    expect(r.engineKind).toBe('esp32sim');
    const initMsg = sent.find((m) => m.cmd === 'init');
    expect(initMsg.app.length).toBe(8 * 1024 * 1024);
    r.dispose?.();
  });
  it('a bare app image on an S3 is refused loudly and the board is stopped (never the built-in executor)', async () => {
    const sent: any[] = []; const events: any[] = [];
    await activateEsp32sim(deps(sent));
    const app = new Uint8Array(64); app[0] = 0xe9; app[1] = 1; app[7] = 0x40; app[12] = 9;
    const r: any = getEsp32simFactory()!(board('esp32-s3', app), getBoardDefinition('esp32-s3'), cb(events));
    expect(sent.some((m) => m.cmd === 'init')).toBe(false);
    expect(r.engineKind).toBe('stopped');
    expect(r.engineName).toMatch(/refused/);
    r.step(16);
    expect(r.getPinDrives()).toEqual({});
    expect(events.some((e) => /stopped/i.test(e.summary) && /refused/i.test(e.summary))).toBe(true);
  });
  it('no ROM from the desktop: S3 never reaches the worker, the C3 still activates', async () => {
    const sent: any[] = [];
    for (const romS3 of [async () => ({ ok: false, error: { message: 'missing' } }), async () => ok({ rom: 'abc' }), async () => ok({ rom: new Uint8Array(0) }), async () => { throw new Error('ipc'); }]) {
      expect(await activateEsp32sim(deps(sent, { romS3 }))).toBe('active');
      expect(getEsp32simRom('esp32s3')).toBeNull();
      expect(chooseEsp32Engine(board('esp32-s3', S3_IMG), getBoardDefinition('esp32-s3'))).toBe('stopped');
      registerEsp32simFactory(null); setEsp32simStatus({ installed: false });
    }
    expect(sent).toHaveLength(0);
  });
  it('each chip keeps its own absence reason: a failing call is "missing", a missing call is "old-desktop", per chip', async () => {
    await activateEsp32sim(deps([], { romS3: async () => ({ ok: false, error: { message: 'x' } }) })); // S3 fails, classic call absent
    expect(esp32RomFallbackReason('esp32-s3')).toBe('the pinned ESP32-S3 ROM is missing or failed its check');
    expect(esp32RomFallbackReason('esp32-devkit-v1')).toBe('this desktop build cannot supply the classic ESP32 ROM');
    registerEsp32simFactory(null); setEsp32simStatus({ installed: false }); // reset the once-guard so the reverse case activates too
    await activateEsp32sim(deps([], { romS3: undefined, romClassic: async () => ({ ok: false, error: { message: 'x' } }) })); // reverse
    expect(esp32RomFallbackReason('esp32-s3')).toBe('this desktop build cannot supply the ESP32-S3 ROM');
    expect(esp32RomFallbackReason('esp32-devkit-v1')).toBe('the pinned classic ESP32 ROM is missing or failed its check');
  });
  it('a ROM from an earlier activation is not kept when the next activation gets none', async () => {
    await activateEsp32sim(deps([])); expect(getEsp32simRom('esp32s3')).not.toBeNull();
    registerEsp32simFactory(null); // a fresh activation, e.g. after the engine was reinstalled
    await activateEsp32sim(deps([], { romS3: async () => ({ ok: false }) }));
    expect(getEsp32simRom('esp32s3')).toBeNull();
  });
  it('the pool never makes a worker or holds a slot for an S3 board with no ROM', async () => {
    const { createWorkerRunnerFactory } = await import('../simulation/esp32sim/workerPool');
    const sent: any[] = []; const slots = new WorkerSlots(1);
    const mk = (rom: Uint8Array | null) => createWorkerRunnerFactory({ slots, getWasm: () => goodWasm(), romFor: () => rom, createPort: () => ({ postMessage: (m: any) => sent.push(m), onmessage: null, onerror: null, terminate() {} }) as never, pinsFor: () => ({ outputPins: [0], inputPins: [] }) });
    expect(mk(null)(board('esp32-s3', S3_IMG) , getBoardDefinition('esp32-s3'), S3_IMG)).toBeNull();
    expect(sent).toHaveLength(0); expect(slots.live()).toBe(0);
    expect(mk(ROM)(board('esp32-s3', S3_IMG), getBoardDefinition('esp32-s3'), S3_IMG)).not.toBeNull();
    expect(slots.live()).toBe(1);
  });
  it('a bridge without a ROM call (older desktop) leaves the S3 without a ROM', async () => {
    const d: any = deps([], { romS3: undefined });
    expect(await activateEsp32sim(d)).toBe('active');
    expect(getEsp32simRom('esp32s3')).toBeNull();
  });
});

describe('an S3 firmware image loaded without the ROM says so (a Sim notice, not only a badge)', () => {
  const sim = (events: any[]) => events.filter((e) => e.bus === 'Sim' && /ROM/.test(e.summary));
  const load = (events: any[]) => createBoardRunner(board('esp32-s3', S3_IMG), getBoardDefinition('esp32-s3'), '', cb(events)) as any;
  it('ROM call failed: one bounded notice naming the S3 ROM, and the board is stopped (never the built-in executor)', async () => {
    await activateEsp32sim(deps([], { romS3: async () => ({ ok: false, error: { message: 'The ESP32-S3 ROM is not installed.' } }) }));
    const events: any[] = []; const r = load(events);
    expect(r.engineKind).toBe('stopped');
    const n = sim(events); expect(n).toHaveLength(1);
    expect(n[0].boardId).toBe('b1'); expect(n[0].detail).toMatch(/missing or failed/); expect(n[0].summary).toMatch(/ESP32-S3/); expect(n[0].summary).toMatch(/stopped/);
    expect(n[0].summary.length).toBeLessThan(220); expect(String(n[0].detail ?? '').length).toBeLessThan(220);
    expect(JSON.stringify(n[0])).not.toMatch(/[\\/]/);
    r.dispose?.();
  });
  it('older desktop (no ROM call) gets its own reason', async () => {
    await activateEsp32sim(deps([], { romS3: undefined }));
    const events: any[] = []; load(events)?.dispose?.();
    expect(sim(events)).toHaveLength(1); expect(sim(events)[0].detail).toMatch(/desktop build/i);
  });
  it('with the ROM there is no such notice; with no engine installed there is none either (the badge already says so)', async () => {
    await activateEsp32sim(deps([]));
    const a: any[] = []; load(a)?.dispose?.(); expect(sim(a)).toHaveLength(0);
    registerEsp32simFactory(null); setEsp32simStatus({ installed: false }); setEsp32simRom('esp32s3', null);
    const b: any[] = []; load(b)?.dispose?.(); expect(sim(b)).toHaveLength(0);
  });
  it('the reason is null while the ROM is present and for the C3; a classic ESP32 without its ROM gets its own wording', async () => {
    await activateEsp32sim(deps([]));
    expect(esp32RomFallbackReason('esp32-s3')).toBeNull();
    setEsp32simRom('esp32s3', null);
    expect(esp32RomFallbackReason('esp32-s3')).toMatch(/ROM/);
    expect(esp32RomFallbackReason('esp32-c3')).toBeNull(); expect(esp32RomFallbackReason('esp32-devkit-v1')).toMatch(/classic ESP32 ROM/);
  });
  it('the stopped board never runs: no steps, no pin drives, a halted snapshot that claims no registers', async () => {
    await activateEsp32sim(deps([], { romS3: async () => ({ ok: false }) }));
    const events: any[] = []; const r = load(events);
    expect(r.engineKind).toBe('stopped');
    r.step(16); r.step(16);
    expect(r.getPinDrives()).toEqual({});
    const snap = r.getDebugSnapshot();
    expect(snap.halted).toBe(true);
    expect(snap.cycles).toBe(0);
    expect(snap.unavailable).toEqual(['pc', 'sp', 'registers']);
    expect(sim(events)).toHaveLength(1); // the loud notice, once
  });
  it('with no engine installed at all the S3 keeps the labelled generic-hex runner (design section 4 carve-out)', () => {
    registerEsp32simFactory(null); setEsp32simStatus({ installed: false });
    const r: any = createBoardRunner(board('esp32-s3', S3_IMG), getBoardDefinition('esp32-s3'), '', cb());
    expect(r.getDebugSnapshot().engine).toMatch(/Binary Executor/);
    expect(r.engineKind).toBe('generic-hex');
  });
  it('a C3 or a source-mode S3 never gets it', async () => {
    await activateEsp32sim(deps([], { romS3: async () => ({ ok: false }) }));
    const a: any[] = []; createBoardRunner(board('esp32-c3', S3_IMG), getBoardDefinition('esp32-c3'), '', cb(a));
    expect(sim(a)).toHaveLength(0);
  });
});
