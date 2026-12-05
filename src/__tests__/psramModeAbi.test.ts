// @vitest-environment node
// Slice 1 of docs/notes/s3-psram-abi-slice-plan.md: one PSRAM chip type per board (psramMode), from the board card to the engine.
// The 0xff a foreign command gets is the model's answer, not a measurement of any part. The octal command table defines no quad
// opcodes (APS6408L Rev 4.0 Sec 8.4); what a quad part does with octal words is UNKNOWN. The engine side is tested in Rust
// (esp-periph spi_mem.rs, wasm s3.rs); this file covers the app side and runs without the engine.
import { describe, expect, it } from 'vitest';
import { FAULT_CAUSES, checkFault, faultLine, faultReason, faultStops } from '../simulation/esp32sim/faultReport';
import { MCU_CATALOG } from '../catalog/mcuCatalog';
import { KIND_TUPLES, tupleFor } from '../simulation/esp32sim/engineKinds';
import { checkMessage } from '../simulation/esp32sim/workerEntry';
import { createWorkerRunnerFactory, WorkerSlots } from '../simulation/esp32sim/workerPool';
import { buildWasmEmulator, type Exports } from '../simulation/esp32sim/wasmEmu';
import { appImg } from './helpers/espImage';
import { mergedImage } from './helpers/mergedFixture';

const WASM = new Uint8Array([0, 97, 115, 109]);
const OCTAL_KINDS = ['esp32-s3-n16r8', 'esp32-s3-cam-n16r8', 'arduino-nano-esp32', 'metro-esp32-s3'];

describe('cause 8: a PSRAM command of the other chip family', () => {
  it('is a known cause, stops the board, and is worded as the model\'s answer', () => {
    expect(FAULT_CAUSES).toContain(8);
    expect(checkFault({ addr: 0x8080, write: true, cause: 8 })).toEqual({ addr: 0x8080, write: true, cause: 8 });
    expect(faultStops(8)).toBe(true);
    const line = faultLine({ addr: 0x8080, write: true, cause: 8 });
    expect(line).toContain('PSRAM command 0x8080 (write)');
    expect(line).toContain('the board stopped there');
    expect(faultReason(8)).toMatch(/other chip type/);
    expect(faultReason(8)).toMatch(/model/);
    expect(faultReason(8)).toMatch(/not a measurement/);
    expect(faultReason(8)).not.toBe(faultReason(4));
    expect(checkFault({ addr: 1, write: false, cause: 9 }), 'a cause the engine does not define is still refused').toBeNull();
  });
});

describe('the catalog states a PSRAM mode only where the board card does', () => {
  it('octal for N16R8, S3-CAM N16R8, Nano ESP32 and Metro ESP32-S3 (Adafruit guide); nothing for the cards that do not say', () => {
    for (const k of OCTAL_KINDS) expect(MCU_CATALOG.find((d) => d.kind === k)?.psramMode, k).toBe('octal');
    // No value is inferred from the size: every other board stays unspecified (undefined) until its own card or datasheet says.
    const others = MCU_CATALOG.filter((d) => !OCTAL_KINDS.includes(d.kind));
    for (const d of others) expect(d.psramMode, `${d.kind} must not carry a mode its card does not state`).toBeUndefined();
  });
});

describe('XIAO ESP32-S3 mode stays unset: Seeed does not state the PSRAM interface', () => {
  it('has 8 MB and no psramMode', () => {
    const d = MCU_CATALOG.find((b) => b.kind === 'xiao-esp32-s3')!;
    expect(d.psramKb).toBe(8192);
    expect(d.psramMode).toBeUndefined();
  });
});

describe('the worker pool and the worker entry carry the mode to the engine', () => {
  const mk = () => {
    const posted: Array<Record<string, unknown>> = [];
    const rom = new Uint8Array(0x100); rom.set([0x7f, 0x45, 0x4c, 0x46]);
    const f = createWorkerRunnerFactory({
      slots: new WorkerSlots(4), getWasm: () => WASM,
      createPort: () => ({ postMessage: (m: Record<string, unknown>) => posted.push(m), onmessage: null, onerror: null, terminate: () => {} }),
      pinsFor: () => ({ outputPins: [2], inputPins: [] }), romFor: () => rom,
    } as never);
    return { f, posted };
  };
  const run = (kind: string, sdkConfig?: Record<string, unknown>) => {
    const def = MCU_CATALOG.find((b) => b.kind === kind)!; const t = mk();
    const runner = t.f({ id: `b-${kind}`, boardKind: kind, sdkConfig } as never, def, mergedImage(tupleFor(kind)!));
    return { ...t, runner, init: t.posted[0] as Record<string, unknown> | undefined };
  };
  it('an octal board sends mode 2; a board with no stated mode sends none; PSRAM switched off sends none', () => {
    for (const k of OCTAL_KINDS) { const r = run(k); expect(r.runner, k).not.toBeNull(); expect(r.init!.psramMode, k).toBe(2); }
    const n8 = run('esp32-s3'); expect(n8.runner).not.toBeNull(); expect('psramMode' in n8.init!).toBe(false);
    const off = run('esp32-s3-n16r8', { psramEnabled: false }); expect(off.runner).not.toBeNull(); expect('psramMode' in off.init!).toBe(false);
  });
  const msg = (kind: string, over: Record<string, unknown> = {}) => {
    const t = KIND_TUPLES[kind];
    const merged = t.image === 'merged';
    return { cmd: 'init', kind, board: t.engineBoard, boardId: 'b', app: merged ? mergedImage(t) : appImg(t.chipId), ...(merged ? { rom: new Uint8Array([0x7f, 0x45, 0x4c, 0x46, 1, 1, 1, 0]) } : {}), outputPins: [t.outputs[0]], inputPins: [t.outputs[0]], wasm: WASM, ...over };
  };
  it('the gate passes 1 and 2 through, and refuses anything else, including on a kind with no S3 PSRAM', () => {
    for (const m of [1, 2]) expect((checkMessage(msg('esp32-s3-n16r8', { psramMode: m })).msg as { psramMode?: number } | null)?.psramMode, `mode ${m}`).toBe(m);
    expect((checkMessage(msg('esp32-s3-n16r8')).msg as { psramMode?: number } | null)?.psramMode, 'absent stays absent').toBeUndefined();
    for (const bad of [0, 3, -1, 1.5, '2', 'octal', null, NaN]) {
      const r = checkMessage(msg('esp32-s3-n16r8', { psramMode: bad }));
      expect(r.msg, `mode ${String(bad)}`).toBeNull(); expect(r.refuse, `mode ${String(bad)}`).toMatch(/PSRAM mode/);
    }
    for (const k of ['esp32-devkit-v1', 'esp32-c3']) expect(checkMessage(msg(k, { psramMode: 2 })).msg, k).toBeNull();
  });
});

describe('wasmEmu calls esp32sim_set_psram_mode before boot, when the engine has it', () => {
  function fake(withSetter: boolean, setterRc = 0) {
    const calls: string[] = []; const memory = new WebAssembly.Memory({ initial: 1 }); let bump = 1024;
    const w = (n: string, f: (...a: number[]) => unknown) => (...a: number[]) => { calls.push(n === 'esp32sim_set_psram_mode' ? `${n}(${a[1]})` : n); return f(...a); };
    const x: Record<string, unknown> = {
      memory, esp32sim_alloc: w('esp32sim_alloc', (n) => { const p = bump; bump += n + 8; return p; }), esp32sim_free: w('esp32sim_free', () => undefined),
      esp32sim_new: w('esp32sim_new', () => 7), esp32sim_delete: w('esp32sim_delete', () => undefined), esp32sim_set_jit: w('esp32sim_set_jit', () => undefined),
      esp32sim_cpu_hz: w('esp32sim_cpu_hz', () => 240_000_000), esp32sim_cycles: w('esp32sim_cycles', () => 0), esp32sim_load: w('esp32sim_load', () => 0),
      esp32sim_boot: w('esp32sim_boot', () => 0), esp32sim_run: w('esp32sim_run', () => 0), esp32sim_gpio_observe: w('esp32sim_gpio_observe', () => 0),
      esp32sim_gpio_events_take: w('esp32sim_gpio_events_take', () => 0), esp32sim_gpio_events_ptr: w('esp32sim_gpio_events_ptr', () => 0),
      esp32sim_gpio_set_input: w('esp32sim_gpio_set_input', () => 0), esp32sim_gpio_state: w('esp32sim_gpio_state', () => 0),
      esp32sim_gpio_pwm_duty: w('esp32sim_gpio_pwm_duty', () => 0), esp32sim_gpio_pwm_hz: w('esp32sim_gpio_pwm_hz', () => 0),
    };
    if (withSetter) x.esp32sim_set_psram_mode = w('esp32sim_set_psram_mode', () => setterRc);
    return { x: x as unknown as Exports, calls };
  }
  it('calls it once with the mode, right after creation and before any load or boot', () => {
    const { x, calls } = fake(true); const logs: string[] = [];
    const emu = buildWasmEmulator(x, { board: 'none', flashMb: 8, psramMb: 8, psramMode: 2 }, logs);
    expect(calls.filter((c) => c.startsWith('esp32sim_set_psram_mode'))).toEqual(['esp32sim_set_psram_mode(2)']);
    expect(calls.indexOf('esp32sim_set_psram_mode(2)')).toBeGreaterThan(calls.indexOf('esp32sim_new'));
    emu.loadApp?.(new Uint8Array([1]));
    expect(calls.indexOf('esp32sim_set_psram_mode(2)')).toBeLessThan(calls.indexOf('esp32sim_load'));
  });
  it('is not called with no mode (control)', () => {
    const { x, calls } = fake(true);
    buildWasmEmulator(x, { board: 'none', flashMb: 8, psramMb: 8 }, []);
    expect(calls.some((c) => c.startsWith('esp32sim_set_psram_mode'))).toBe(false);
  });
  it('an engine without the export still runs, and says once that the mode was not applied', () => {
    const { x } = fake(false); const logs: string[] = [];
    expect(() => buildWasmEmulator(x, { board: 'none', flashMb: 8, psramMb: 8, psramMode: 2 }, logs)).not.toThrow();
    expect(logs.filter((l) => /PSRAM mode/.test(l))).toHaveLength(1);
  });
  it('an engine that refuses the mode (nonzero) throws at creation, so the board never runs with a mode the engine did not take', () => {
    const { x } = fake(true, 1);
    expect(() => buildWasmEmulator(x, { board: 'none', flashMb: 8, psramMb: 8, psramMode: 2 }, [])).toThrow(/PSRAM mode/);
  });
});
