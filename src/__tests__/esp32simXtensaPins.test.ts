// S3 slice: pins-to-solver glue for the Xtensa runner (plan docs/notes/xtensa-real-firmware-plan.md, S3; design xtensa-s2-design.md
// section 2). Deterministic fakes only; no real firmware here (the GPIO-blink image is an open ledger gap, see sources.json).
// Generic-model; Linux only, Windows and macOS UNVERIFIED.
import { describe, expect, it, afterEach, vi } from 'vitest';
import { getBoardDefinition } from '../catalog/mcuCatalog';
import { chooseEsp32Engine, registerEsp32simFactory, setEsp32simStatus } from '../simulation/esp32sim/engineSelect';
import { pinsForKind, tupleFor } from '../simulation/esp32sim/engineKinds';
import { thresholdChipFor, type PadState, type PinEdge, type PwmState } from '../simulation/esp32sim/pinBridge';
import { checkMessage } from '../simulation/esp32sim/workerEntry';
import { createPinWorkerHandler, type WorkerMsgOut } from '../simulation/esp32sim/workerCore';
import type { BoardDefinition, TcsBoard } from '../types/circuit';
import { mergedImage } from './helpers/mergedFixture';
import { activateEsp32sim } from '../simulation/esp32sim/register';
import { WorkerSlots } from '../simulation/esp32sim/workerPool';
import { REQUIRED_EXPORTS } from '../simulation/esp32sim/moduleAbi';

// Captures the pinsFor the activation hands to the worker pool, so the register wiring itself is under test (not only pinsForKind).
const held = vi.hoisted(() => ({ pinsFor: undefined as undefined | ((board: never, def: BoardDefinition) => { outputPins: number[]; inputPins: number[] }) }));
vi.mock('../simulation/esp32sim/workerPool', async (importOriginal) => {
  const orig = await importOriginal<typeof import('../simulation/esp32sim/workerPool')>();
  return { ...orig, createWorkerRunnerFactory: (d: Parameters<typeof orig.createWorkerRunnerFactory>[0]) => { held.pinsFor = d.pinsFor; return orig.createWorkerRunnerFactory(d); } };
});
const u = (n: number): number[] => { const o: number[] = []; do { let b = n & 127; n >>>= 7; if (n) b |= 128; o.push(b); } while (n); return o; };
const sec = (id: number, body: number[]) => [id, ...u(body.length), ...body];
const str = (x: string) => [...u(x.length), ...[...x].map((c) => c.charCodeAt(0))];
function goodWasm(): Uint8Array {
  const names = [...REQUIRED_EXPORTS];
  const exp = names.map((n, i) => { const k = n === 'memory' ? 2 : n === '__indirect_function_table' ? 1 : 0; return [...str(n), k, ...u(k === 0 ? i : 0)]; });
  return new Uint8Array([0, 97, 115, 109, 1, 0, 0, 0, ...sec(1, [1, 0x60, 0, 0]), ...sec(3, [...u(names.length), ...names.map(() => 0)]), ...sec(4, [1, 0x70, 0, 1]), ...sec(5, [1, 1, 1, 16]), ...sec(7, [...u(names.length), ...exp.flat()]), ...sec(10, [...u(names.length), ...names.flatMap(() => [2, 0, 0x0b])])]);
}

const fw = { format: 'bin', fileName: 'app.bin', bytes: [1, 2, 3, 4], baseAddress: 0, entryPoint: 0, totalBytes: 4, blocks: [{ address: 0, data: [1, 2, 3, 4] }] };
const board = (kind: string, over: Partial<TcsBoard> = {}): TcsBoard => ({ id: 'b1', boardKind: kind, x: 0, y: 0, activeFileGroupId: 'g', languageMode: 'hex', serialBaudRate: 115200, libraries: [], firmwareBinary: fw, ...over } as any);
const INSTALLED = { installed: true, commit: 'b27f72a', accuracyLabel: 'generic-model' };
afterEach(() => { registerEsp32simFactory(null); setEsp32simStatus({ installed: false }); });

describe('Xtensa kinds on the esp32sim path (S3 pins glue)', () => {
  it('selector: esp32-devkit-v1 and esp32-s3 use esp32sim in binary mode when installed; source mode stays the interpreter', () => {
    setEsp32simStatus(INSTALLED);
    expect(chooseEsp32Engine(board('esp32-devkit-v1'), getBoardDefinition('esp32-devkit-v1'))).toBe('esp32sim');
    expect(chooseEsp32Engine(board('esp32-s3'), getBoardDefinition('esp32-s3'))).toBe('esp32sim');
    expect(chooseEsp32Engine(board('esp32-s3', { languageMode: 'arduino', firmwareBinary: undefined }), getBoardDefinition('esp32-s3'))).toBe('interpreter');
    expect(chooseEsp32Engine(board('esp32-s2'), getBoardDefinition('esp32-s2'))).toBe('generic-hex'); // no tuple row
  });

  it('pinsForKind: per-kind lists from the tuple; classic outputs exclude the input-only pins 34..39', () => {
    const c = pinsForKind('esp32-devkit-v1')!;
    expect(c.outputPins).toContain(2); expect(c.outputPins).toContain(33);
    for (const p of [34, 35, 36, 37, 38, 39]) expect(c.outputPins).not.toContain(p);
    for (const p of [34, 35, 36, 37, 38, 39]) expect(c.inputPins).toContain(p);
    expect(c.inputPins).toContain(2); // an output pin is also observable
    const s = pinsForKind('esp32-s3')!;
    expect(Math.max(...s.outputPins)).toBe(48);
    for (const p of [22, 23, 24, 25]) expect(s.outputPins).not.toContain(p); // S3 has no GPIO22..25
    expect(pinsForKind('esp32-c3')!.outputPins).toEqual(Array.from({ length: 22 }, (_, i) => i)); // C3 unchanged
    expect(pinsForKind('arduino-uno')).toBeNull();
  });

  it('thresholdChipFor maps the tuple chip to the pinBridge threshold key', () => {
    expect(thresholdChipFor('esp32c3')).toBe('esp32-c3');
    expect(thresholdChipFor('esp32s3')).toBe('esp32-s3');
    expect(thresholdChipFor('esp32')).toBe('esp32');
    expect(thresholdChipFor('something-else')).toBeUndefined();
  });

  it('checkMessage: a classic merged init carries the chip threshold key from the tuple', () => {
    const t = tupleFor('esp32-devkit-v1')!;
    const rom = new Uint8Array(0x100); rom.set([0x7f, 0x45, 0x4c, 0x46]);
    const r = checkMessage({ cmd: 'init', kind: 'esp32-devkit-v1', board: 'esp32', boardId: 'b1', app: mergedImage(t), rom, outputPins: [2], inputPins: [36], wasm: new Uint8Array(8) });
    expect(r.refuse).toBeUndefined();
    expect(r.msg && r.msg.cmd === 'init' && r.msg.chip).toBe('esp32');
  });

  it('runner: an input pad change on a classic input-only pin reaches the engine; an output toggle is visible to the solver', async () => {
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
    // solver drives the pad high, then low: the firmware input follows, in order
    await handler({ cmd: 'advance', seq: 1, dtMs: 4, volts: { 36: 3.3 } }, (m) => posts.push(m));
    await handler({ cmd: 'advance', seq: 2, dtMs: 4, volts: { 36: 0 } }, (m) => posts.push(m));
    expect(inputs).toEqual([[36, true], [36, false]]);
    // firmware lights the LED on GPIO2: the solver sees the drive under the board's pin key
    level = true;
    await handler({ cmd: 'advance', seq: 3, dtMs: 4, volts: { 36: 0 } }, (m) => posts.push(m));
    const drives = posts.filter((m) => m.t === 'drives').map((m) => (m as Extract<WorkerMsgOut, { t: 'drives' }>).drives);
    expect(drives[drives.length - 1]['b1:GPIO2']).toMatchObject({ mode: 'output', digitalHigh: true });
  });
});

describe('activation wiring (register.ts)', () => {
  it('hands a per-kind pinsFor to the one worker pool: classic outputs exclude the input-only pads', async () => {
    held.pinsFor = undefined;
    const okR = (data: unknown) => ({ ok: true, data });
    const deps = {
      api: { status: async () => okR({ installed: true, commit: 'abc', license: 'MIT', accuracyLabel: 'generic-model' }), engine: async () => okR({ wasm: goodWasm() }) },
      slots: new WorkerSlots(4), createPort: () => ({ postMessage() {}, onmessage: null, onerror: null }),
      createFallback: () => { throw new Error('unused'); },
    } as never;
    expect(await activateEsp32sim(deps)).toBe('active');
    expect(held.pinsFor).toBeDefined();
    const classic = held.pinsFor!(null as never, { kind: 'esp32-devkit-v1' } as BoardDefinition);
    expect(classic.outputPins).toContain(2);
    for (const p of [34, 35, 36, 37, 38, 39]) expect(classic.outputPins).not.toContain(p);
    expect(classic.inputPins).toContain(36);
    expect(Math.max(...held.pinsFor!(null as never, { kind: 'esp32-s3' } as BoardDefinition).outputPins)).toBe(48);
    expect(held.pinsFor!(null as never, { kind: 'esp32-c3' } as BoardDefinition).outputPins).toEqual(Array.from({ length: 22 }, (_, i) => i));
  });
});
