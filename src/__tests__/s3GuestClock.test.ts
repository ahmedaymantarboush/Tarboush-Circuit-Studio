// @vitest-environment node
// ONE configured guest CPU frequency per ESP32-S3 board. Source of the numbers: ESP-IDF components/esp32s3/Kconfig
// (prompt "CPU frequency": 80, 160 or 240 MHz, default 160) and the ESP32-S3 datasheet (240 MHz maximum). Every guest
// timer path reads the one configured value through guestClock.ts; the audit of the places that assumed 240 or 16000
// is docs/notes/s3-guest-clock.md, and the engine-fixed rate is the ledger row clock-engine-rate-fixed.
import { describe, expect, it } from 'vitest';
import {
  S3_CPU_FREQ_CHOICES_MHZ, S3_CPU_FREQ_DEFAULT_MHZ, S3_CPU_FREQ_MAX_MHZ, S3_ENGINE_CPU_MHZ,
  guestClockChip, guestCpuChoicesMhz, guestCpuDefaultMhz, resolveGuestCpuMhz, guestCpuHz,
  cyclesForMs, msForCycles, guestClockSpecText,
} from '../simulation/guestClock';
import { MCU_CATALOG, getDefaultSdkConfig } from '../catalog/mcuCatalog';
import { tupleFor } from '../simulation/esp32sim/engineKinds';
import { checkMessage } from '../simulation/esp32sim/workerEntry';
import { createPinWorkerHandler, type WorkerMsgOut } from '../simulation/esp32sim/workerCore';
import { buildWasmEmulator, type Exports } from '../simulation/esp32sim/wasmEmu';
import { Esp32Runner } from '../simulation/esp32sim/pinBridge';
import { mergedImage } from './helpers/mergedFixture';
import { appImg } from './helpers/espImage';
import { createWorkerRunnerFactory, WorkerSlots } from '../simulation/esp32sim/workerPool';
import { SimulationEngine } from '../simulation/simulationEngine';
import type { TcsProject } from '../types/circuit';

const S3_KINDS = ['esp32-s3', 'esp32-s3-n16r8', 'esp32-s3-cam-n16r8', 'xiao-esp32-s3', 'metro-esp32-s3', 'arduino-nano-esp32'];

/** A deterministic fake engine whose one rate is `hz` (esp32sim_cpu_hz), modeled on esp32simStep.test.ts. */
function fake(hz: number) {
  const runs: number[] = [];
  const memory = new WebAssembly.Memory({ initial: 4 });
  let bump = 1024; let cyc = 0;
  const w = (name: string, f: (...a: number[]) => unknown) => (...a: number[]) => f(...a);
  const x = {
    memory, esp32sim_alloc: w('alloc', (n) => { const p = bump; bump += n + 8; return p; }), esp32sim_free: w('free', () => undefined),
    esp32sim_new: w('new', () => 7), esp32sim_delete: w('delete', () => undefined), esp32sim_set_jit: w('jit', () => undefined),
    esp32sim_cpu_hz: w('hz', () => hz), esp32sim_cycles: w('cycles', () => cyc), esp32sim_load: w('load', () => 0), esp32sim_boot: w('boot', () => 0),
    esp32sim_run: w('run', (_e, n) => { runs.push(n); cyc += n; return 0; }),
    esp32sim_gpio_observe: w('observe', () => 0), esp32sim_gpio_events_take: w('take', () => 0), esp32sim_gpio_events_ptr: w('ptr', () => 64),
    esp32sim_gpio_set_input: w('set_input', () => 0), esp32sim_gpio_state: w('state', () => 19),
    esp32sim_gpio_pwm_duty: w('duty', () => -1), esp32sim_gpio_pwm_hz: w('pwmhz', () => 0), esp32sim_insns: w('insns', () => 3),
  } as unknown as Exports;
  return { x, runs, cycles: () => cyc };
}

function workerRig(hz: number) {
  const f = fake(hz);
  const em = buildWasmEmulator(f.x, { board: 'none' });
  const posted: WorkerMsgOut[] = [];
  const h = createPinWorkerHandler({ createEmu: async () => em as never });
  const init = { cmd: 'init', board: 'none', boardId: 'b', app: new Uint8Array(4), outputPins: [], inputPins: [] } as never;
  return { f, posted, send: (m: unknown) => h(m as never, (p) => posted.push(p)), init };
}

describe('guestClock: the one source of the S3 guest CPU frequency', () => {
  it('every S3 catalog kind, including the Arduino Nano ESP32, runs at the engine rate by default and can be set to 80, 160 or 240', () => {
    for (const kind of S3_KINDS) {
      expect(guestClockChip(kind), kind).toBe('esp32-s3');
      expect(guestCpuChoicesMhz(kind), kind).toEqual([80, 160, 240]);
      expect(guestCpuDefaultMhz(kind), kind).toBe(240);
      expect(guestClockSpecText(kind), kind).toBe('240 MHz (the rate this engine executes; the chip also runs 80 and 160 MHz)');
    }
    expect(S3_CPU_FREQ_CHOICES_MHZ).toEqual([80, 160, 240]);
    expect(S3_CPU_FREQ_DEFAULT_MHZ).toBe(S3_ENGINE_CPU_MHZ); expect(S3_ENGINE_CPU_MHZ).toBe(240);
    expect(S3_CPU_FREQ_MAX_MHZ).toBe(240);
  });
  it('a kind the module does not describe has no clock of its own and keeps a given value untouched', () => {
    for (const kind of ['esp32-c3', 'esp32-devkit-v1', 'uno']) {
      expect(guestClockChip(kind), kind).toBeNull();
      expect(guestCpuChoicesMhz(kind), kind).toBeNull();
      expect(guestCpuDefaultMhz(kind), kind).toBeNull();
      expect(guestClockSpecText(kind), kind).toBeNull();
      expect(resolveGuestCpuMhz(kind, 96), kind).toBe(96);
      expect(resolveGuestCpuMhz(kind), kind).toBeNull();
    }
  });
  it('the default is 240 MHz (the engine rate), 160 and 80 stay valid chip rates, and a frequency the chip cannot run is refused, never clamped', () => {
    expect(resolveGuestCpuMhz('esp32-s3')).toBe(240);
    expect(resolveGuestCpuMhz('esp32-s3', null)).toBe(240);
    expect(resolveGuestCpuMhz('esp32-s3', 160)).toBe(160);
    expect(resolveGuestCpuMhz('esp32-s3', 240)).toBe(240);
    expect(resolveGuestCpuMhz('esp32-s3', 80)).toBe(80);
    for (const bad of [96, 400, 159, 0, -160, NaN, Infinity]) {
      expect(() => resolveGuestCpuMhz('esp32-s3', bad), String(bad)).toThrow(/not a CPU frequency/);
    }
    expect(guestCpuHz('esp32-s3', 240)).toBe(240_000_000);
    expect(guestCpuHz('esp32-s3')).toBe(240_000_000);
  });
});

describe('the catalog and the defaults read that one frequency', () => {
  it('every S3 board says 240 MHz by default in clockMhz and in the Clock spec', () => {
    for (const kind of S3_KINDS) {
      const def = MCU_CATALOG.find((b) => b.kind === kind)!;
      expect(def.clockMhz, kind).toBe(240);
      expect(def.specs?.Clock, kind).toBe(guestClockSpecText(kind));
      expect(getDefaultSdkConfig(def).cpuFreqMhz, kind).toBe(240);
    }
  });
  it('a configured 240 MHz sdkconfig flows into the default-driven paths', () => {
    const def = MCU_CATALOG.find((b) => b.kind === 'esp32-s3')!;
    const cfg = { ...getDefaultSdkConfig(def), cpuFreqMhz: 240 };
    expect(cfg.cpuFreqMhz).toBe(240);
    expect(resolveGuestCpuMhz(def.kind, cfg.cpuFreqMhz)).toBe(240);
  });
  it('the engine kind row defaults to the rate the engine executes, and keeps the chip rates as its choices', () => {
    const row = tupleFor('esp32-s3')!;
    // The engine executes 240 MHz and refuses any other rate (pinBridge.ts:168), so the row's default is that rate:
    // the number shown is the number executed. The choice list stays the chip's three real rates; the picker marks the
    // ones this engine cannot execute instead of the data deleting them.
    expect(row.cpuMhz).toBe(S3_ENGINE_CPU_MHZ);
    expect(row.cpuMhzChoices).toEqual([80, 160, 240]);
    expect(tupleFor('esp32-c3')!.cpuMhzChoices).toBeUndefined();
  });
});

describe('cycles and time at the configured clock, integer carry exact', () => {
  it('N ms is exactly hz*N/1000 cycles at 160 and at 240 MHz, and back', () => {
    expect(cyclesForMs(160_000_000, 1)).toBe(160_000);
    expect(cyclesForMs(160_000_000, 7)).toBe(1_120_000);
    expect(cyclesForMs(240_000_000, 1)).toBe(240_000);
    expect(cyclesForMs(240_000_000, 7)).toBe(1_680_000);
    expect(msForCycles(160_000_000, 160_000)).toBe(1);
    expect(msForCycles(240_000_000, 240_000)).toBe(1);
    expect(() => cyclesForMs(0, 1)).toThrow();
    expect(() => msForCycles(NaN, 1)).toThrow();
  });
  it('chunking cannot change the total at either rate: the sub-cycle fraction carries over', () => {
    for (const hz of [160_000_000, 240_000_000]) {
      // 0.00001 ms is 1.6 cycles at 160 MHz and 2.4 at 240 MHz: below one cycle per call at some chunkings
      const dt = 0.00001;
      const one = cyclesForMs(hz, dt) + cyclesForMs(hz, dt);
      const two = cyclesForMs(hz, dt * 2);
      expect(one).toBe(two);
      expect(Math.floor(two)).toBe(hz === 160_000_000 ? 3 : 4);
    }
  });
  it('the runner advances exactly N ms of simulated time for a guest delay of N ms, at 160 and at 240 MHz', () => {
    for (const [hz, ms, want] of [[160_000_000, 5, 800_000], [240_000_000, 5, 1_200_000], [240_000_000, 3, 720_000]] as const) {
      const f = fake(hz);
      const emu = buildWasmEmulator(f.x, { board: 'none' });
      const r = new Esp32Runner({ emu, boardId: 'b', outputPins: [], inputPins: [], guestCpuHz: hz });
      const b = f.cycles();
      r.step(ms);
      expect(f.cycles() - b, `${hz} Hz ${ms} ms`).toBe(want);
      expect(msForCycles(r.clockHz, f.cycles() - b)).toBe(ms);
    }
  });
  it('the runner carries sub-cycle fractions across calls, at 160 and at 240 MHz', () => {
    for (const [hz, a, b2] of [[160_000_000, 1, 3], [240_000_000, 2, 4]] as const) {
      const f = fake(hz);
      const emu = buildWasmEmulator(f.x, { board: 'none' });
      const r = new Esp32Runner({ emu, boardId: 'b', outputPins: [], inputPins: [], guestCpuHz: hz });
      const base = f.cycles();
      r.step(0.00001); expect(f.cycles() - base, `${hz} first`).toBe(a);
      r.step(0.00001); expect(f.cycles() - base, `${hz} second`).toBe(b2);
    }
  });
});

describe('one clock, never two: the runner and the worker refuse a mismatch loudly', () => {
  it('a configured frequency that is not the rate the engine executes at is refused before any cycle runs', () => {
    const f = fake(160_000_000);
    const emu = buildWasmEmulator(f.x, { board: 'none' });
    expect(() => new Esp32Runner({ emu, boardId: 'b', outputPins: [], inputPins: [], guestCpuHz: 240_000_000 })).toThrow(/is not the rate this engine executes at/);
    expect(f.runs).toHaveLength(0);
  });
  it('with no configured frequency the runner runs at the engine rate and reports both', () => {
    const f = fake(160_000_000);
    const emu = buildWasmEmulator(f.x, { board: 'none' });
    const r = new Esp32Runner({ emu, boardId: 'b', outputPins: [], inputPins: [] });
    expect(r.clockHz).toBe(160_000_000);
    expect(r.engineHz).toBe(160_000_000);
  });
  it('the worker reports the one clock in ready, and advances at it', async () => {
    const r = workerRig(160_000_000);
    await r.send({ ...(r.init as object), cpuMhz: 160 });
    expect(r.posted[0]).toEqual({ t: 'ready', hz: 160_000_000, engineHz: 160_000_000 });
    const b = r.f.cycles();
    await r.send({ cmd: 'advance', seq: 1, dtMs: 2, volts: {} });
    expect(r.f.cycles() - b).toBe(320_000);
  });
  it('the worker stops loudly when the configured frequency is not the engine rate', async () => {
    const r = workerRig(160_000_000);
    await r.send({ ...(r.init as object), cpuMhz: 240 });
    expect(r.posted.some((m) => m.t === 'ready')).toBe(false);
    const err = r.posted.find((m) => m.t === 'error');
    expect(err && err.t === 'error' && err.message).toMatch(/is not the rate this engine executes at/);
  });
});

describe('the worker entry admits only a frequency the kind can run', () => {
  const rom = (() => { const b = new Uint8Array(0x100); b.set([0x7f, 0x45, 0x4c, 0x46]); return b; })();
  const s3Init = (cpuMhz?: number) => ({
    cmd: 'init', kind: 'esp32-s3', board: 'none', boardId: 'b1',
    app: mergedImage(tupleFor('esp32-s3')!), rom, outputPins: [2], inputPins: [], wasm: new Uint8Array(8),
    ...(cpuMhz !== undefined ? { cpuMhz } : {}),
  });
  it('160 and 240 MHz pass and reach the worker; no cpuMhz also passes (the default applies)', () => {
    for (const mhz of [undefined, 80, 160, 240]) {
      const r = checkMessage(s3Init(mhz));
      expect(r.refuse, String(mhz)).toBeUndefined();
      expect(r.msg && r.msg.cmd === 'init' && r.msg.cpuMhz, String(mhz)).toBe(mhz);
    }
  });
  it('a frequency outside the S3 list is refused with a reason', () => {
    for (const mhz of [96, 400, 161, 0, NaN]) {
      const r = checkMessage(s3Init(mhz));
      expect(r.msg, String(mhz)).toBeNull();
      expect(r.refuse, String(mhz)).toMatch(/CPU frequency/);
    }
  });
  it('a kind with no configurable clock refuses any cpuMhz in the message', () => {
    const r = checkMessage({ cmd: 'init', kind: 'esp32-c3', board: 'esp32c3', boardId: 'b1', app: appImg(5), outputPins: [], inputPins: [], wasm: new Uint8Array(8), cpuMhz: 160 });
    expect(r.msg).toBeNull();
    expect(r.refuse).toMatch(/CPU frequency/);
  });
});

describe('the factory sends cpuMhz only for kinds with a configurable clock', () => {
  const mkFactory = () => {
    const posted: Array<Record<string, unknown>> = [];
    const rom = new Uint8Array(0x100); rom.set([0x7f, 0x45, 0x4c, 0x46]);
    const deps = {
      slots: new WorkerSlots(4),
      getWasm: () => new Uint8Array([0, 97, 115, 109]),
      createPort: () => ({ postMessage: (m: Record<string, unknown>) => posted.push(m), onmessage: null, onerror: null, terminate: () => {} }),
      pinsFor: () => ({ outputPins: [2], inputPins: [3] }),
      romFor: () => rom,
    };
    return { f: createWorkerRunnerFactory(deps as never), posted };
  };
  it('a C3 or classic ESP32 with a saved sdkConfig passes the worker gate: no cpuMhz is sent, the engine rate applies', () => {
    for (const kind of ['esp32-c3', 'esp32-devkit-v1']) {
      const def = MCU_CATALOG.find((b) => b.kind === kind)!;
      const row = tupleFor(kind)!;
      const board = { id: `b-${kind}`, boardKind: kind, sdkConfig: getDefaultSdkConfig(def) };
      const app = row.image === 'merged' ? mergedImage(row) : appImg(row.chipId);
      const t = mkFactory();
      expect(t.f(board as never, def, app), kind).not.toBeNull();
      const init = t.posted[0];
      expect('cpuMhz' in init, kind).toBe(false);
      const chk = checkMessage(init);
      expect(chk.refuse, kind).toBeUndefined();
      expect(chk.msg, kind).not.toBeNull();
    }
  });
  it('an S3 at a configured 240 MHz sends cpuMhz and passes the gate; an out-of-list saved value stops the board before a worker exists', () => {
    const def = MCU_CATALOG.find((b) => b.kind === 'esp32-s3')!;
    const row = tupleFor('esp32-s3')!;
    const good = mkFactory();
    const b240 = { id: 's3-240', boardKind: 'esp32-s3', sdkConfig: { ...getDefaultSdkConfig(def), cpuFreqMhz: 240 } };
    expect(good.f(b240 as never, def, mergedImage(row))).not.toBeNull();
    expect(good.posted[0].cpuMhz).toBe(240);
    expect(checkMessage(good.posted[0]).msg).not.toBeNull();
    for (const mhz of [96, 400, 0]) {
      const bad = mkFactory();
      const board = { id: `s3-${mhz}`, boardKind: 'esp32-s3', sdkConfig: { ...getDefaultSdkConfig(def), cpuFreqMhz: mhz } };
      expect(bad.f(board as never, def, mergedImage(row)), String(mhz)).toBeNull();
      expect(bad.posted, String(mhz)).toHaveLength(0);
    }
  });
});

describe('a saved frequency the chip cannot run cannot break engine construction', () => {
  const proj = (mhz: number, mode: 'arduino' | 'espidf', code: string): TcsProject => ({
    format: 'tarboush-project', version: 1, exportedAt: '', name: 'clock fallback', activeBoardId: 'esp',
    boards: [{ id: 'esp', boardKind: 'esp32-s3', x: 0, y: 0, activeFileGroupId: 'g', languageMode: mode, serialBaudRate: 115200, libraries: [],
      sdkConfig: { target: 'esp32s3', cpuFreqMhz: mhz, flashSizeMb: 8, freeRtosHz: 1000, logLevel: 'INFO', wifiEnabled: true } }],
    fileGroups: { g: [{ name: mode === 'arduino' ? 'main.ino' : 'main.c', content: code }] }, components: [], wires: [],
  } as unknown as TcsProject);
  it('96, 400 and 0 on an S3 fall back to the 240 MHz default (the engine rate) with a loud Sim notice (Arduino mode)', () => {
    for (const mhz of [96, 400, 0]) {
      const e = new SimulationEngine(proj(mhz, 'arduino', 'void setup(){ Serial.begin(115200); Serial.println(getCpuFrequencyMhz()); Serial.println(ESP.getCpuFreqMHz()); } void loop(){}'));
      for (let i = 0; i < 5; i++) e.step(20);
      const log = e.getSerialLogs().esp ?? '';
      expect(log.split(/\r?\n/).filter(Boolean), String(mhz)).toEqual(['240', '240']);
      expect(e.getProtocolEvents().some((ev) => /CPU frequency/.test(ev.summary)), String(mhz)).toBe(true);
    }
  });
  it('the ESP-IDF boot banner prints the default and the engine still builds (the old throw path)', () => {
    for (const mhz of [96, 400, 0]) {
      const e = new SimulationEngine(proj(mhz, 'espidf', 'extern "C" void app_main(){}'));
      const log = e.getSerialLogs().esp ?? '';
      expect(log, String(mhz)).toContain('cpu_start: Pro cpu up @ 240 MHz');
      expect(e.getProtocolEvents().some((ev) => /CPU frequency/.test(ev.summary)), String(mhz)).toBe(true);
    }
  });
  it('a configured 240 MHz on an S3 is a real choice and runs as 240 in the interpreter', () => {
    const e = new SimulationEngine(proj(240, 'arduino', 'void setup(){ Serial.begin(115200); Serial.println(getCpuFrequencyMhz()); } void loop(){}'));
    for (let i = 0; i < 5; i++) e.step(20);
    expect((e.getSerialLogs().esp ?? '').split(/\r?\n/).filter(Boolean)).toEqual(['240']);
  });
  it('a non-S3 kind ignores a garbage configured frequency instead of reporting it', () => {
    const p = proj(0, 'arduino', 'void setup(){ Serial.begin(115200); Serial.println(getCpuFrequencyMhz()); } void loop(){}');
    (p.boards[0] as { boardKind: string }).boardKind = 'esp32-c3';
    (p.boards[0] as { sdkConfig: { target: string } }).sdkConfig.target = 'esp32c3';
    const e = new SimulationEngine(p);
    for (let i = 0; i < 5; i++) e.step(20);
    expect((e.getSerialLogs().esp ?? '').split(/\r?\n/).filter(Boolean)).toEqual(['160']); // the C3 catalog clock, not 0
  });
});
