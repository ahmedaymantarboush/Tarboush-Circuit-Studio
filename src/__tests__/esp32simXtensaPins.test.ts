// Xtensa pins-to-solver glue, rebased onto develop abf8b66 (Security items 1-5 and QA1 items 1-4 on 88bee51f):
// ledger entry, threshold-chip plumbing and pin-list wiring tests. The ROM channel serves both Xtensa chips
// (S3 and classic): workerPool transports the desktop-pinned ROM and engineSelect admits merged images, so a
// kind is served while its ROM is present and STOPPED without it (design section 4).
// Deterministic fakes only; no real firmware here. The GPIO-blink image exists now (firmware/blink, compiled by the fetched
// toolchain and run on both chips in src/__tests__/xtensaBlinkFirmware.test.ts); these pin tests still boot nothing.
// Generic-model; Linux only, Windows and macOS UNVERIFIED.
import { describe, expect, it, afterEach, vi } from 'vitest';
import { getBoardDefinition } from '../catalog/mcuCatalog';
import { chooseEsp32Engine, esp32RomFallbackReason, registerEsp32simFactory, setEsp32simRom, setEsp32simStatus } from '../simulation/esp32sim/engineSelect';
import { tupleFor } from '../simulation/esp32sim/engineKinds';
import { thresholdChipFor, voltsToLogic, type PadState, type PinEdge, type PwmState } from '../simulation/esp32sim/pinBridge';

// Captures the options workerCore hands to the real Esp32Runner, so the chip threshold key is under test end to end.
const ctor = vi.hoisted(() => ({ opts: undefined as undefined | { chip?: string } }));
vi.mock('../simulation/esp32sim/pinBridge', async (importOriginal) => {
  const orig = await importOriginal<typeof import('../simulation/esp32sim/pinBridge')>();
  return { ...orig, Esp32Runner: class extends orig.Esp32Runner { constructor(opts: { chip?: string } & ConstructorParameters<typeof orig.Esp32Runner>[0]) { ctor.opts = opts; super(opts); } } };
});
import { checkMessage } from '../simulation/esp32sim/workerEntry';
import { createPinWorkerHandler, type WorkerMsgOut } from '../simulation/esp32sim/workerCore';
import type { BoardDefinition, TcsBoard } from '../types/circuit';
import { mergedImage } from './helpers/mergedFixture';
import { activateEsp32sim } from '../simulation/esp32sim/register';
import { WorkerSlots } from '../simulation/esp32sim/workerPool';
import { REQUIRED_EXPORTS } from '../simulation/esp32sim/moduleAbi';

// Captures the pinsFor and romFor the activation hands to the one worker pool, so the register wiring itself is under test.
const held = vi.hoisted(() => ({
  pinsFor: undefined as undefined | ((board: never, def: BoardDefinition) => { outputPins: number[]; inputPins: number[] }),
  romFor: undefined as undefined | ((kind: string) => Uint8Array | null),
}));
vi.mock('../simulation/esp32sim/workerPool', async (importOriginal) => {
  const orig = await importOriginal<typeof import('../simulation/esp32sim/workerPool')>();
  return { ...orig, createWorkerRunnerFactory: (d: Parameters<typeof orig.createWorkerRunnerFactory>[0]) => { held.pinsFor = d.pinsFor; held.romFor = d.romFor; return orig.createWorkerRunnerFactory(d); } };
});
const u = (n: number): number[] => { const o: number[] = []; do { let b = n & 127; n >>>= 7; if (n) b |= 128; o.push(b); } while (n); return o; };
const sec = (id: number, body: number[]) => [id, ...u(body.length), ...body];
const str = (x: string) => [...u(x.length), ...[...x].map((c) => c.charCodeAt(0))];
function goodWasm(): Uint8Array {
  const names = [...REQUIRED_EXPORTS];
  const exp = names.map((n, i) => { const k = n === 'memory' ? 2 : n === '__indirect_function_table' ? 1 : 0; return [...str(n), k, ...u(k === 0 ? i : 0)]; });
  return new Uint8Array([0, 97, 115, 109, 1, 0, 0, 0, ...sec(1, [1, 0x60, 0, 0]), ...sec(3, [...u(names.length), ...names.map(() => 0)]), ...sec(4, [1, 0x70, 0, 1]), ...sec(5, [1, 1, 1, 16]), ...sec(7, [...u(names.length), ...exp.flat()]), ...sec(10, [...u(names.length), ...names.flatMap(() => [2, 0, 0x0b])])]);
}

const ROM_BYTES = new Uint8Array([0x7f, 0x45, 0x4c, 0x46, 1, 2, 3, 4]);
const CLASSIC_ROM = new Uint8Array([0x7f, 0x45, 0x4c, 0x46, 5, 6, 7, 8]);
const fw = { format: 'bin', fileName: 'app.bin', bytes: [1, 2, 3, 4], baseAddress: 0, entryPoint: 0, totalBytes: 4, blocks: [{ address: 0, data: [1, 2, 3, 4] }] };
const board = (kind: string, over: Partial<TcsBoard> = {}): TcsBoard => ({ id: 'b1', boardKind: kind, x: 0, y: 0, activeFileGroupId: 'g', languageMode: 'hex', serialBaudRate: 115200, libraries: [], firmwareBinary: fw, ...over } as any);
const INSTALLED = { installed: true, commit: 'b27f72a', accuracyLabel: 'generic-model' };
afterEach(() => { registerEsp32simFactory(null); setEsp32simStatus({ installed: false }); setEsp32simRom('esp32s3', null); setEsp32simRom('esp32', null); });

describe('Xtensa pins plumbing and ROM-aware selection', () => {
  it('selector: each Xtensa kind is served only while its own ROM is present, and is stopped without it; C3 unchanged', () => {
    setEsp32simStatus(INSTALLED);
    expect(chooseEsp32Engine(board('esp32-c3'), getBoardDefinition('esp32-c3'))).toBe('esp32sim');
    // S3 without a ROM: STOPPED (design section 4), and the reason is worded for the loud Sim notice
    expect(chooseEsp32Engine(board('esp32-s3'), getBoardDefinition('esp32-s3'))).toBe('stopped');
    expect(esp32RomFallbackReason('esp32-s3')).toBe('the pinned ESP32-S3 ROM is missing or failed its check');
    // With the desktop-supplied ROM the S3 is served
    setEsp32simRom('esp32s3', ROM_BYTES);
    expect(chooseEsp32Engine(board('esp32-s3'), getBoardDefinition('esp32-s3'))).toBe('esp32sim');
    expect(esp32RomFallbackReason('esp32-s3')).toBeNull();
    // Classic ESP32 has its own ROM channel now: stopped without its ROM, served with it
    expect(chooseEsp32Engine(board('esp32-devkit-v1'), getBoardDefinition('esp32-devkit-v1'))).toBe('stopped');
    expect(esp32RomFallbackReason('esp32-devkit-v1')).toMatch(/classic ESP32 ROM/);
    setEsp32simRom('esp32', ROM_BYTES);
    expect(chooseEsp32Engine(board('esp32-devkit-v1'), getBoardDefinition('esp32-devkit-v1'))).toBe('esp32sim');
    expect(esp32RomFallbackReason('esp32-devkit-v1')).toBeNull();
  });

  it('thresholdChipFor maps the tuple chip to the pinBridge threshold key', () => {
    expect(thresholdChipFor('esp32c3')).toBe('esp32-c3');
    expect(thresholdChipFor('esp32s3')).toBe('esp32-s3');
    expect(thresholdChipFor('esp32')).toBe('esp32');
    expect(thresholdChipFor('something-else')).toBeUndefined();
  });

  it('voltsToLogic: datasheet thresholds with hysteresis, same numbers for the chip key and the default', () => {
    expect(voltsToLogic(0.75 * 3.3, false, 3.3, 'esp32')).toBe(true); // at VIH the level is high
    expect(voltsToLogic(0.25 * 3.3, true, 3.3, 'esp32')).toBe(false); // at VIL the level is low
    expect(voltsToLogic(0.5 * 3.3, true, 3.3, 'esp32')).toBe(true); // between the two the previous level holds
    expect(voltsToLogic(0.5 * 3.3, false, 3.3, 'esp32')).toBe(false);
    // All three chips read 0.75/0.25 in their datasheets, equal to the default fractions, so no voltage can tell the
    // chip path from the default. The constructor spy in the runner test is what pins the chip field; this pins the numbers.
    expect(voltsToLogic(0.8 * 3.3, false, 3.3, 'esp32-s3')).toBe(true);
    expect(voltsToLogic(0.8 * 3.3, false)).toBe(true);
  });

  it('checkMessage: a classic merged init carries the chip threshold key from the tuple', () => {
    const t = tupleFor('esp32-devkit-v1')!;
    const rom = new Uint8Array(0x100); rom.set([0x7f, 0x45, 0x4c, 0x46]);
    const r = checkMessage({ cmd: 'init', kind: 'esp32-devkit-v1', board: 'esp32', boardId: 'b1', app: mergedImage(t), rom, outputPins: [2], inputPins: [36], wasm: new Uint8Array(8) });
    expect(r.refuse).toBeUndefined();
    expect(r.msg && r.msg.cmd === 'init' && r.msg.chip).toBe('esp32');
  });

  it('checkMessage: the UART TX pad config is a pin in range, a sane baud, and always both together', () => {
    const t = tupleFor('esp32-devkit-v1')!;
    const rom = new Uint8Array(0x100); rom.set([0x7f, 0x45, 0x4c, 0x46]);
    const base = { cmd: 'init', kind: 'esp32-devkit-v1', board: 'esp32', boardId: 'b1', app: mergedImage(t), rom, outputPins: [2], inputPins: [36], wasm: new Uint8Array(8) };
    const ok = checkMessage({ ...base, uartTxPin: 2, uartBaud: 115200 });
    expect(ok.refuse).toBeUndefined();
    expect(ok.msg && ok.msg.cmd === 'init' && ok.msg.uartTxPin).toBe(2);
    expect(ok.msg && ok.msg.cmd === 'init' && ok.msg.uartBaud).toBe(115200);
    expect(checkMessage({ ...base, uartTxPin: 2 }).refuse).toMatch(/together/);
    expect(checkMessage({ ...base, uartBaud: 115200 }).refuse).toMatch(/together/);
    expect(checkMessage({ ...base, uartTxPin: 200, uartBaud: 115200 }).refuse).toMatch(/UART TX pin/);
    expect(checkMessage({ ...base, uartTxPin: 2, uartBaud: 9600.5 }).refuse).toMatch(/UART baud/);
    expect(checkMessage({ ...base, uartTxPin: 2, uartBaud: 50 }).refuse).toMatch(/UART baud/);
    expect(checkMessage({ ...base, uartTxPin: 2, uartBaud: 4_000_001 }).refuse).toMatch(/UART baud/);
  });

  it('checkMessage: the UART TX pin must be a real output of the kind and a configured output pin', () => {
    const t = tupleFor('esp32-devkit-v1')!;
    const rom = new Uint8Array(0x100); rom.set([0x7f, 0x45, 0x4c, 0x46]);
    const base = { cmd: 'init', kind: 'esp32-devkit-v1', board: 'esp32', boardId: 'b1', app: mergedImage(t), rom, outputPins: [2], inputPins: [], wasm: new Uint8Array(8) };
    expect(checkMessage({ ...base, uartTxPin: 34, uartBaud: 115200 }).refuse).toMatch(/UART TX pin/); // GPIO34 is input-only on classic
    expect(checkMessage({ ...base, uartTxPin: 4, uartBaud: 115200 }).refuse).toMatch(/UART TX pin/); // a real classic output, but not configured
    expect(checkMessage({ ...base, outputPins: [2, 4], uartTxPin: 4, uartBaud: 115200 }).refuse).toBeUndefined();
    const ts3 = tupleFor('esp32-s3')!;
    const s3 = { ...base, kind: 'esp32-s3', board: 'none', app: mergedImage(ts3) };
    expect(checkMessage({ ...s3, outputPins: [2, 26], uartTxPin: 26, uartBaud: 115200 }).refuse).toMatch(/UART TX pin|not allowed/); // GPIO26 is a flash pin on S3
  });

  it('runner: an input pad change on a classic input-only pin reaches the engine; an output toggle is visible to the solver; the chip key reaches the runner', async () => {
    const inputs: Array<[number, boolean]> = [];
    let cycles = 0; let level = false;
    const emu = {
      hz: 240_000_000,
      cycles: () => cycles,
      run: (n: number) => { cycles += n; },
      observe: () => undefined,
      takeEvents: (): PinEdge[] => [],
      setInput: (pin: number, lv: boolean) => { inputs.push([pin, lv]); },
      gpioState: (pin: number): PadState | undefined => (pin === 2 ? { valid: true, out: level, oe: true, pu: false, pd: false } : undefined),
      pwm: (): PwmState | null => null,
      loadApp: () => undefined,
      boot: () => undefined,
      dispose: () => undefined,
    };
    const handler = createPinWorkerHandler({ createEmu: async () => emu });
    const posts: WorkerMsgOut[] = [];
    await handler({ cmd: 'init', board: 'esp32', kind: 'esp32-devkit-v1', boardId: 'b1', app: new Uint8Array([0xe9]), outputPins: [2], inputPins: [36], chip: 'esp32' }, (m) => posts.push(m));
    expect(posts.some((m) => m.t === 'ready')).toBe(true);
    expect(ctor.opts?.chip).toBe('esp32'); // the threshold key from the init message reaches the runner
    await handler({ cmd: 'advance', seq: 1, dtMs: 4, volts: { 36: 3.3 } }, (m) => posts.push(m));
    await handler({ cmd: 'advance', seq: 2, dtMs: 4, volts: { 36: 0 } }, (m) => posts.push(m));
    expect(inputs).toEqual([[36, true], [36, false]]);
    level = true;
    await handler({ cmd: 'advance', seq: 3, dtMs: 4, volts: { 36: 0 } }, (m) => posts.push(m));
    const drives = posts.filter((m) => m.t === 'drives').map((m) => (m as Extract<WorkerMsgOut, { t: 'drives' }>).drives);
    expect(drives[drives.length - 1]['b1:GPIO2']).toMatchObject({ mode: 'output', digitalHigh: true });
  });

  it('activation wires the ROM channel and a per-kind pinsFor to the one worker pool (flash pins excluded on C3 and S3)', async () => {
    held.pinsFor = undefined; held.romFor = undefined;
    const okR = (data: unknown) => ({ ok: true, data });
    const deps = {
      apis: [{ status: async () => okR({ installed: true, commit: 'abc', license: 'MIT', accuracyLabel: 'generic-model' }), engine: async () => okR({ wasm: goodWasm() }), romS3: async () => okR({ rom: ROM_BYTES }), romClassic: async () => okR({ rom: CLASSIC_ROM }) }],
      slots: new WorkerSlots(4), createPort: () => ({ postMessage() {}, onmessage: null, onerror: null }),
      createFallback: () => { throw new Error('unused'); },
    } as never;
    expect(await activateEsp32sim(deps)).toBe('active');
    // ROM channel, no bypass: the pool gets the desktop-supplied ROM for each Xtensa kind through romFor
    expect(held.romFor!('esp32-s3')).toEqual(ROM_BYTES);
    expect(held.romFor!('esp32-devkit-v1')).toEqual(CLASSIC_ROM);
    expect(held.romFor!('esp32-c3')).toBeNull(); // the C3 needs no ROM
    expect(held.pinsFor).toBeDefined();
    const classic = held.pinsFor!(null as never, { kind: 'esp32-devkit-v1' } as BoardDefinition);
    expect(classic.outputPins).toContain(2);
    for (const p of [34, 35, 36, 37, 38, 39]) expect(classic.outputPins).not.toContain(p);
    expect(classic.inputPins).toContain(36);
    const s3 = held.pinsFor!(null as never, { kind: 'esp32-s3' } as BoardDefinition);
    expect(Math.max(...s3.outputPins)).toBe(48);
    for (const p of [22, 23, 24, 25, 26, 27, 28, 29, 30, 31, 32]) expect(s3.outputPins).not.toContain(p); // 22..25 do not exist; 26..32 are flash/PSRAM
    expect(s3.outputPins).toContain(35);
    for (const p of [33, 34]) expect(s3.outputPins).not.toContain(p); // not pins on this board's card
    // C3: GPIO12..17 are the SPI flash pins and are never driven (develop abf8b66 reviewed exclusion)
    expect(held.pinsFor!(null as never, { kind: 'esp32-c3' } as BoardDefinition).outputPins).toEqual([...Array.from({ length: 12 }, (_, i) => i), 18, 19, 20, 21]);
  });
});
