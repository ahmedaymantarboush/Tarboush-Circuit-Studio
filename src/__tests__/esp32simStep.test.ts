// @vitest-environment node
// S4 slice B: debug step (exactly N cycles while the host is paused). Pause and speed already live in the host frame loop (simSpeed.ts):
// a paused host sends no advance, so the engine cannot move; these tests prove that from the worker side and bound the step.
import { describe, expect, it } from 'vitest';
import { buildWasmEmulator, type Exports } from '../simulation/esp32sim/wasmEmu';
import { createPinWorkerHandler, type WorkerMsgOut } from '../simulation/esp32sim/workerCore';
import { checkMessage } from '../simulation/esp32sim/workerEntry';
import { Esp32Runner, STEP_MAX_CYCLES } from '../simulation/esp32sim/pinBridge';

function fake() {
  const calls: string[] = []; const runs: number[] = []; const inputs: Array<[number, number]> = [];
  const memory = new WebAssembly.Memory({ initial: 4 }); let bump = 1024; let cyc = 0;
  const w = (name: string, f: (...a: number[]) => unknown) => (...a: number[]) => { calls.push(name); return f(...a); };
  const x = {
    memory, esp32sim_alloc: w('alloc', (n) => { const p = bump; bump += n + 8; return p; }), esp32sim_free: w('free', () => undefined),
    esp32sim_new: w('new', () => 7), esp32sim_delete: w('delete', () => undefined), esp32sim_set_jit: w('jit', () => undefined),
    esp32sim_cpu_hz: w('hz', () => 160_000_000), esp32sim_cycles: w('cycles', () => cyc), esp32sim_load: w('load', () => 0), esp32sim_boot: w('boot', () => 0),
    esp32sim_run: w('run', (_e, n) => { runs.push(n); cyc += n; return 0; }),
    esp32sim_gpio_observe: w('observe', () => 0), esp32sim_gpio_events_take: w('take', () => 0), esp32sim_gpio_events_ptr: w('ptr', () => 64),
    esp32sim_gpio_set_input: w('set_input', (_e, p, l) => { inputs.push([p, l]); return 0; }), esp32sim_gpio_state: w('state', () => 19),
    esp32sim_gpio_pwm_duty: w('duty', () => -1), esp32sim_gpio_pwm_hz: w('pwmhz', () => 0), esp32sim_insns: w('insns', () => 3),
  } as unknown as Exports;
  return { x, calls, runs, inputs, cycles: () => cyc };
}
function rig(inputPins: number[] = []) {
  const f = fake(); const em = buildWasmEmulator(f.x, { board: 'esp32c3' }); const posted: WorkerMsgOut[] = [];
  const h = createPinWorkerHandler({ createEmu: async () => em as never });
  const post = (m: WorkerMsgOut) => posted.push(m);
  const init = { cmd: 'init', board: 'esp32c3', boardId: 'b', app: new Uint8Array(4), outputPins: [], inputPins } as never;
  return { f, posted, send: (m: unknown) => h(m as never, post), init };
}
const drives = (r: ReturnType<typeof rig>) => r.posted.filter((m) => m.t === 'drives') as Array<Extract<WorkerMsgOut, { t: 'drives' }>>;

describe('worker step: exactly N cycles', () => {
  for (const n of [1, 2, 1_999_999, STEP_MAX_CYCLES]) {
    it(`step of ${n} runs exactly ${n} cycles and reports them`, async () => {
      const r = rig(); await r.send(r.init); const before = r.f.cycles();
      await r.send({ cmd: 'step', seq: 1, cycles: n });
      expect(r.f.cycles() - before).toBe(n); expect(r.f.runs.reduce((a, b) => a + b, 0)).toBe(n);
      const d = drives(r)[0]; expect(d.cycles).toBe(before + n); expect(d.emuMs).toBeCloseTo((n / 160_000_000) * 1000, 9); expect(d.seq).toBe(1);
    });
  }
  it('consecutive steps add up exactly, and the cycle counter is the sum', async () => {
    const r = rig(); await r.send(r.init); const b = r.f.cycles();
    await r.send({ cmd: 'step', seq: 1, cycles: 7 }); await r.send({ cmd: 'step', seq: 2, cycles: 11 });
    expect(r.f.cycles() - b).toBe(18); expect(drives(r).map((d) => d.cycles - b)).toEqual([7, 18]);
  });
  it('a step above the bound, zero, negative, fractional or non-integer is refused with an error and the engine does not run', async () => {
    for (const cycles of [STEP_MAX_CYCLES + 1, 0, -1, 1.5, NaN, Infinity, '5']) {
      const r = rig(); await r.send(r.init); const k = r.f.runs.length;
      await r.send({ cmd: 'step', seq: 1, cycles } as never);
      expect(r.f.runs.length, String(cycles)).toBe(k); expect(r.posted.some((m) => m.t === 'error')).toBe(true); expect(drives(r)).toHaveLength(0);
    }
  });
  it('step before init is a loud error', async () => {
    const r = rig(); await r.send({ cmd: 'step', seq: 1, cycles: 5 }); expect(r.posted).toEqual([{ t: 'error', message: expect.stringMatching(/before init/) }]);
  });
  it('input voltages: a step without volts keeps the last ones, with volts replaces them', async () => {
    const r = rig([3]); await r.send(r.init);
    await r.send({ cmd: 'advance', seq: 1, dtMs: 1, volts: { 3: 3.3 } }); const n1 = r.f.inputs.length;
    await r.send({ cmd: 'step', seq: 2, cycles: 5 }); expect(r.f.inputs.length).toBe(n1); // still high: no new edge written
    await r.send({ cmd: 'step', seq: 3, cycles: 5, volts: { 3: 0 } }); expect(r.f.inputs.at(-1)).toEqual([3, 0]);
  });
  it('pause: with no message from the host the cycle counter does not move, however long it waits', async () => {
    const r = rig(); await r.send(r.init); await r.send({ cmd: 'advance', seq: 1, dtMs: 2, volts: {} });
    const c = r.f.cycles(); await new Promise((res) => setTimeout(res, 30)); expect(r.f.cycles()).toBe(c);
  });
  it('advance behaves as before: dtMs is converted with the engine clock and runs at least one cycle', async () => {
    const r = rig(); await r.send(r.init); const b = r.f.cycles();
    await r.send({ cmd: 'advance', seq: 1, dtMs: 2, volts: {} }); expect(r.f.cycles() - b).toBe(320_000);
  });
  it('advance carries sub-cycle fractions across messages: chunking cannot change the total', async () => {
    const r = rig(); await r.send(r.init); const b = r.f.cycles();
    await r.send({ cmd: 'advance', seq: 1, dtMs: 0.00001, volts: {} }); // 1.6 cycles at 160 MHz
    expect(r.f.cycles() - b).toBe(1);
    await r.send({ cmd: 'advance', seq: 2, dtMs: 0.00001, volts: {} });
    expect(r.f.cycles() - b).toBe(3); // 3.2 floored across both calls, never 2 + 2 or 0
    const one = rig(); await one.send(one.init); const b1 = one.f.cycles();
    await one.send({ cmd: 'advance', seq: 1, dtMs: 0.00002, volts: {} });
    expect(one.f.cycles() - b1).toBe(3);
  });
  it('one advance is capped at ADVANCE_MAX_MS of emulated time and reports the capped emuMs', async () => {
    const r = rig(); await r.send(r.init); const b = r.f.cycles();
    await r.send({ cmd: 'advance', seq: 1, dtMs: 500, volts: {} });
    expect(r.f.cycles() - b).toBe(16_000_000); // 100 ms at 160 MHz, not 500 ms
    expect(drives(r)[0].emuMs).toBe(100); // emulated time is reported honestly, not the requested 500
    await r.send({ cmd: 'advance', seq: 2, dtMs: 1, volts: {} });
    expect(r.f.cycles() - b).toBe(16_160_000); // the dropped 400 ms is not carried as debt
  });
});

describe('runner.stepCycles guard (the innermost check, before the engine is touched)', () => {
  const mk = () => { const f = fake(); const emu = buildWasmEmulator(f.x, { board: 'esp32c3' }); return { f, runner: new Esp32Runner({ emu, boardId: 'b', outputPins: [], inputPins: [] }) }; };
  it('accepts 1 and the maximum, refuses 0, negative, fractional, NaN and one above the maximum with no engine run', () => {
    const { f, runner } = mk(); runner.stepCycles(1); runner.stepCycles(STEP_MAX_CYCLES); expect(f.runs.reduce((a, b) => a + b, 0)).toBe(1 + STEP_MAX_CYCLES);
    const k = f.runs.length;
    for (const c of [0, -1, 1.5, NaN, Infinity, STEP_MAX_CYCLES + 1]) expect(() => runner.stepCycles(c), String(c)).toThrow(/step refused/);
    expect(f.runs.length).toBe(k);
  });
});

describe('worker: a refused step changes nothing', () => {
  it('a step refused for its cycle count does not replace the stored input voltages', async () => {
    const r = rig([3]); await r.send(r.init);
    await r.send({ cmd: 'advance', seq: 1, dtMs: 1, volts: { 3: 3.3 } }); const n = r.f.inputs.length;
    await r.send({ cmd: 'step', seq: 2, cycles: STEP_MAX_CYCLES + 1, volts: { 3: 0 } });
    await r.send({ cmd: 'step', seq: 3, cycles: 5 }); expect(r.f.inputs.length).toBe(n); // 3.3 V is still the stored level: no falling edge written
  });
});

describe('entry schema for step', () => {
  it('rebuilds {cmd, seq, cycles[, volts]} from checked fields only', () => {
    expect(checkMessage({ cmd: 'step', seq: 4, cycles: 100, junk: 1 }).msg).toEqual({ cmd: 'step', seq: 4, cycles: 100 });
    expect(checkMessage({ cmd: 'step', seq: 4, cycles: 100, volts: { 3: 1.5 } }).msg).toEqual({ cmd: 'step', seq: 4, cycles: 100, volts: { 3: 1.5 } });
  });
  it('refuses a bad seq, bad cycles (with a reason) and bad volts', () => {
    expect(checkMessage({ cmd: 'step', seq: -1, cycles: 5 }).msg).toBeNull();
    for (const cycles of [0, STEP_MAX_CYCLES + 1, 1.5, '5', undefined]) { const r = checkMessage({ cmd: 'step', seq: 1, cycles }); expect(r.msg).toBeNull(); expect(r.refuse).toMatch(/^step/); }
    for (const volts of [{ 99: 1 }, { 3: 99 }, { 3: NaN }, [1], null, 5]) expect(checkMessage({ cmd: 'step', seq: 1, cycles: 5, volts }).msg).toBeNull();
  });
  it('advance still needs volts and a bounded dtMs', () => {
    expect(checkMessage({ cmd: 'advance', seq: 1, dtMs: 1 }).msg).toBeNull();
    expect(checkMessage({ cmd: 'advance', seq: 1, dtMs: 1001, volts: {} }).msg).toBeNull();
    expect(checkMessage({ cmd: 'advance', seq: 1, dtMs: 1, volts: {} }).msg).toEqual({ cmd: 'advance', seq: 1, dtMs: 1, volts: {} });
  });
});
