// @vitest-environment node
// Poison rule (docs/notes/xtensa-s2-design.md 4.2): after any export throws, NO export is called again, cleanup included.
import { describe, expect, it } from 'vitest';
import { buildWasmEmulator, type Exports } from '../simulation/esp32sim/wasmEmu';
import { EnginePoisoned, EngineTrap } from '../simulation/esp32sim/engineGuard';
import { createPinWorkerHandler, type WorkerMsgOut } from '../simulation/esp32sim/workerCore';

/** Fake exports with a call counter per name. `failOn` throws a RuntimeError the first time that export is called. */
function fake(failOn?: string, failWith: unknown = new WebAssembly.RuntimeError('unreachable'), eventsK = 0, hooks: { load?: (kind: number, len: number) => number; trapLoadKind?: number } = {}) {
  const calls: string[] = [];
  const loads: Array<{ kind: number; len: number }> = []; const boots: number[] = [];
  const memory = new WebAssembly.Memory({ initial: 1 });
  let bump = 1024; let cyc = 0;
  const wrap = (name: string, f: (...a: number[]) => unknown) => (...a: number[]) => {
    calls.push(name);
    if (name === failOn) throw failWith;
    return f(...a);
  };
  const x = {
    memory,
    esp32sim_alloc: wrap('esp32sim_alloc', (n) => { const p = bump; bump += n + 8; return p; }),
    esp32sim_free: wrap('esp32sim_free', () => undefined),
    esp32sim_new: wrap('esp32sim_new', () => 7),
    esp32sim_delete: wrap('esp32sim_delete', () => undefined),
    esp32sim_set_jit: wrap('esp32sim_set_jit', () => undefined),
    esp32sim_cpu_hz: wrap('esp32sim_cpu_hz', () => 160_000_000),
    esp32sim_cycles: wrap('esp32sim_cycles', () => cyc),
    esp32sim_load: wrap('esp32sim_load', (_e, kind, _p, len) => {
      loads.push({ kind, len });
      if (hooks.trapLoadKind === kind) throw failWith;
      return hooks.load ? hooks.load(kind, len) : 0;
    }),
    esp32sim_boot: wrap('esp32sim_boot', (_e, direct) => { boots.push(direct); return 0; }),
    esp32sim_run: wrap('esp32sim_run', (_e, n) => { cyc += n; return 0; }),
    esp32sim_gpio_observe: wrap('esp32sim_gpio_observe', () => 0),
    esp32sim_gpio_events_take: wrap('esp32sim_gpio_events_take', () => eventsK),
    esp32sim_gpio_events_ptr: wrap('esp32sim_gpio_events_ptr', () => 64),
    esp32sim_gpio_set_input: wrap('esp32sim_gpio_set_input', () => 0),
    esp32sim_gpio_state: wrap('esp32sim_gpio_state', () => 19),
    esp32sim_gpio_pwm_duty: wrap('esp32sim_gpio_pwm_duty', () => 5),
    esp32sim_gpio_pwm_hz: wrap('esp32sim_gpio_pwm_hz', () => 1000),
    esp32sim_insns: wrap('esp32sim_insns', () => 3),
    esp32sim_out_take: wrap('esp32sim_out_take', () => 0), esp32sim_out_kind: wrap('esp32sim_out_kind', () => 0), esp32sim_out_ptr: wrap('esp32sim_out_ptr', () => 0), esp32sim_out_len: wrap('esp32sim_out_len', () => 0),
    esp32sim_in_text: wrap('esp32sim_in_text', () => undefined),
  } as unknown as Exports;
  return { x, calls, loads, boots };
}

/** Every public method of the emulator, each with its own arguments. */
const methods = (e: ReturnType<typeof buildWasmEmulator>): Array<[string, () => unknown]> => [
  ['loadApp', () => e.loadApp(new Uint8Array([1, 2, 3]))],
  ['loadMerged', () => e.loadMerged!(new Uint8Array([0x7f, 0x45, 0x4c, 0x46]), new Uint8Array([1, 2, 3, 4, 5]))],
  ['takeSerial', () => e.takeSerial!()],
  ['sendSerial', () => e.sendSerial!('usb', 'x')],
  ['boot', () => e.boot()],
  ['run', () => e.run(100)],
  ['cycles', () => e.cycles()],
  ['insns', () => e.insns()],
  ['observe', () => e.observe(true)],
  ['takeEvents', () => e.takeEvents()],
  ['setInput', () => e.setInput(2, true)],
  ['gpioState', () => e.gpioState(2)],
  ['pwm', () => e.pwm(2)],
];
const opts = { board: 'esp32c3' };

describe('engine poison: no export call after a trap', () => {
  it('sanity: with nothing failing every method works and cleanup runs', () => {
    const { x, calls } = fake();
    const e = buildWasmEmulator(x, opts);
    for (const [, f] of methods(e)) f();
    e.dispose?.();
    expect(e.poisoned()).toBe(false);
    expect(calls).toContain('esp32sim_free'); expect(calls).toContain('esp32sim_delete');
  });

  // Each case: [export that throws, the method that reaches it]. Order matters little; every method is tried after the trap.
  const cases: Array<[string, string]> = [
    ['esp32sim_load', 'loadApp'], ['esp32sim_out_take', 'takeSerial'], ['esp32sim_in_text', 'sendSerial'], ['esp32sim_load', 'loadMerged'], ['esp32sim_boot', 'boot'], ['esp32sim_run', 'run'], ['esp32sim_cycles', 'cycles'],
    ['esp32sim_insns', 'insns'], ['esp32sim_gpio_observe', 'observe'], ['esp32sim_gpio_events_take', 'takeEvents'],
    ['esp32sim_gpio_set_input', 'setInput'], ['esp32sim_gpio_state', 'gpioState'], ['esp32sim_gpio_pwm_duty', 'pwm'],
    ['esp32sim_gpio_events_ptr', 'takeEvents'], ['esp32sim_gpio_pwm_hz', 'pwm'], ['esp32sim_delete', 'dispose'],
  ];
  for (const [exp, method] of cases) {
    it(`a trap in ${exp} freezes the call count: every method, free and delete included`, () => {
      const { x, calls } = fake(exp, undefined, exp === 'esp32sim_gpio_events_ptr' ? 2 : 0);
      const e = buildWasmEmulator(x, opts);
      const m = methods(e);
      const first = method === 'dispose' ? () => e.dispose?.() : m.find(([n]) => n === method)![1];
      if (method === 'dispose') first(); else expect(first).toThrow(EngineTrap); // a trap in delete is swallowed by cleanup, but poisons
      expect(e.poisoned()).toBe(true);
      const frozen = calls.length;
      for (const [n, f] of m) expect(f, n).toThrow(EnginePoisoned);
      expect(() => e.dispose?.()).not.toThrow();
      expect(calls.length).toBe(frozen);
    });
  }

  for (const exp of ['esp32sim_set_jit', 'esp32sim_cpu_hz']) {
    it(`a trap in ${exp} during creation: construction throws EngineTrap and nothing is called after it`, () => {
      const { x, calls } = fake(exp);
      expect(() => buildWasmEmulator(x, opts)).toThrow(EngineTrap);
      expect(calls[calls.length - 1]).toBe(exp);
      expect(calls.filter((c) => c === exp)).toHaveLength(1);
    });
  }

  it('the free after a failing load is NOT called (the finally block must not call a poisoned instance)', () => {
    const { x, calls } = fake('esp32sim_load');
    const e = buildWasmEmulator(x, opts);
    const before = calls.filter((c) => c === 'esp32sim_free').length;
    expect(() => e.loadApp(new Uint8Array([1]))).toThrow(EngineTrap);
    expect(calls.filter((c) => c === 'esp32sim_free').length).toBe(before);
  });

  it('a trap in esp32sim_new during creation: construction throws EngineTrap and free is never called', () => {
    const { x, calls } = fake('esp32sim_new');
    expect(() => buildWasmEmulator(x, opts)).toThrow(EngineTrap);
    expect(calls).not.toContain('esp32sim_free');
    expect(calls.filter((c) => c === 'esp32sim_new')).toHaveLength(1);
  });

  it('a trap in esp32sim_alloc during creation: nothing else is called', () => {
    const { x, calls } = fake('esp32sim_alloc');
    expect(() => buildWasmEmulator(x, opts)).toThrow(EngineTrap);
    expect(calls).toEqual(['esp32sim_alloc']);
  });

  it('a plain exception thrown back through an export poisons too (not only RuntimeError)', () => {
    const { x, calls } = fake('esp32sim_boot', new Error('host import threw'));
    const e = buildWasmEmulator(x, opts);
    expect(() => e.boot()).toThrow(EngineTrap);
    const frozen = calls.length;
    expect(() => e.run(10)).toThrow(EnginePoisoned);
    e.dispose?.();
    expect(calls.length).toBe(frozen);
  });

  it('a trap inside cleanup (free) poisons: creation stops at the next call and nothing is called after it', () => {
    const { x, calls } = fake('esp32sim_free');
    expect(() => buildWasmEmulator(x, opts)).toThrow(EnginePoisoned); // the swallowed cleanup trap did not mask: the next call is refused
    expect(calls).toEqual(['esp32sim_alloc', 'esp32sim_new', 'esp32sim_free']);
  });
  it('an ordinary nonzero return (load) is NOT a trap: not poisoned, free and delete still run once', () => {
    const { x, calls } = fake();
    (x as unknown as Record<string, unknown>).esp32sim_load = (..._a: number[]) => { calls.push('esp32sim_load'); return 1; };
    const e = buildWasmEmulator(x, opts);
    expect(() => e.loadApp(new Uint8Array([1]))).toThrow(/load failed/);
    expect(e.poisoned()).toBe(false);
    e.dispose?.();
    expect(calls.filter((c) => c === 'esp32sim_delete')).toHaveLength(1);
    expect(calls.filter((c) => c === 'esp32sim_free').length).toBeGreaterThanOrEqual(2);
  });
});

describe('worker handler after an engine trap', () => {
  const init = { cmd: 'init' as const, board: 'esp32c3', boardId: 'b', app: new Uint8Array([1]), outputPins: [2], inputPins: [3] };
  it('posts one error, then ignores advance and dispose: zero emulator calls, no dispose', async () => {
    const { x, calls } = fake('esp32sim_run');
    const posted: WorkerMsgOut[] = [];
    const handle = createPinWorkerHandler({ createEmu: async () => buildWasmEmulator(x, opts) });
    await handle(init, (m) => posted.push(m));
    expect(posted.map((m) => m.t)).toEqual(['ready']);
    await handle({ cmd: 'advance', seq: 1, dtMs: 10, volts: {} }, (m) => posted.push(m));
    expect(posted.map((m) => m.t)).toEqual(['ready', 'error']);
    const frozen = calls.length;
    await handle({ cmd: 'advance', seq: 2, dtMs: 10, volts: {} }, (m) => posted.push(m));
    await handle({ cmd: 'dispose' }, (m) => posted.push(m));
    expect(posted).toHaveLength(2);
    expect(calls.length).toBe(frozen);
    expect(calls).not.toContain('esp32sim_delete');
  });
  it('dispose while createEmu is pending, then createEmu rejects with an EngineTrap: nothing is posted after the dispose', async () => {
    const posted: WorkerMsgOut[] = [];
    let reject!: (e: unknown) => void;
    const pending = new Promise<never>((_, r) => { reject = r; });
    const handle = createPinWorkerHandler({ createEmu: () => pending });
    const initDone = handle(init, (m) => posted.push(m));
    await handle({ cmd: 'dispose' }, (m) => posted.push(m));
    reject(new EngineTrap('esp32sim_new', new WebAssembly.RuntimeError('unreachable')));
    await initDone;
    expect(posted).toHaveLength(0);
  });
  it('dispose while createEmu is pending, then it resolves with a poisoned emulator: no post and no export call', async () => {
    const { x, calls } = fake('esp32sim_delete');
    const emu = buildWasmEmulator(x, opts); emu.dispose?.(); // poisons through a swallowed cleanup trap
    expect(emu.poisoned()).toBe(true);
    const frozen = calls.length;
    const posted: WorkerMsgOut[] = [];
    let resolve!: (e: typeof emu) => void;
    const pending = new Promise<typeof emu>((r) => { resolve = r; });
    const handle = createPinWorkerHandler({ createEmu: () => pending });
    const initDone = handle(init, (m) => posted.push(m));
    await handle({ cmd: 'dispose' }, (m) => posted.push(m));
    resolve(emu); await initDone;
    expect(posted).toHaveLength(0); expect(calls.length).toBe(frozen);
  });
  it('a trap during init (boot) posts one error and calls no export afterwards, not even delete', async () => {
    const { x, calls } = fake('esp32sim_boot');
    const posted: WorkerMsgOut[] = [];
    const handle = createPinWorkerHandler({ createEmu: async () => buildWasmEmulator(x, opts) });
    await handle(init, (m) => posted.push(m));
    expect(posted.map((m) => m.t)).toEqual(['error']);
    expect(calls).not.toContain('esp32sim_delete');
    const frozen = calls.length;
    await handle({ cmd: 'dispose' }, () => undefined);
    expect(calls.length).toBe(frozen);
  });
});

describe('loadMerged and boot(false) through fake exports (no private fixtures needed)', () => {
  const rom = new Uint8Array([0x7f, 0x45, 0x4c, 0x46, 9]); const flash = new Uint8Array(64).fill(1);
  it('calls esp32sim_load kind 0 (ROM) then kind 5 (flash) with the right lengths, in that order', () => {
    const { x, loads } = fake(); const e = buildWasmEmulator(x, opts);
    e.loadMerged!(rom, flash);
    expect(loads).toEqual([{ kind: 0, len: rom.length }, { kind: 5, len: flash.length }]);
  });
  it('boot(false) passes 0 to esp32sim_boot; the default and boot(true) pass 1', () => {
    const { x, boots } = fake(); const e = buildWasmEmulator(x, opts);
    e.boot(false); e.boot(); e.boot(true);
    expect(boots).toEqual([0, 1, 1]);
  });
  it('a nonzero ROM load return throws "rom load rejected" and the flash is NEVER loaded', () => {
    const { x, loads } = fake(undefined, undefined, 0, { load: (k) => (k === 0 ? 1 : 0) }); const e = buildWasmEmulator(x, opts, ['why']);
    expect(() => e.loadMerged!(rom, flash)).toThrow(/rom load rejected: why/);
    expect(loads).toEqual([{ kind: 0, len: rom.length }]); expect(e.poisoned()).toBe(false);
  });
  it('a nonzero flash load return throws "flash load failed" (ROM was loaded first)', () => {
    const { x, loads } = fake(undefined, undefined, 0, { load: (k) => (k === 5 ? 2 : 0) }); const e = buildWasmEmulator(x, opts);
    expect(() => e.loadMerged!(rom, flash)).toThrow(/flash load failed/);
    expect(loads.map((l) => l.kind)).toEqual([0, 5]);
  });
  for (const [label, kind] of [['ROM', 0], ['flash', 5]] as const) {
    it(`a trap during the ${label} load poisons the engine: no later export call of any kind, free and delete included`, () => {
      const f = fake(undefined, undefined, 0, { trapLoadKind: kind }); const e2 = buildWasmEmulator(f.x, opts);
      expect(() => e2.loadMerged!(rom, flash)).toThrow(EngineTrap);
      expect(e2.poisoned()).toBe(true);
      const frozen = f.calls.length;
      for (const [, m] of methods(e2)) { try { m(); } catch { /* poisoned */ } }
      e2.dispose?.();
      expect(f.calls.length).toBe(frozen);
      if (kind === 0) expect(f.loads).toEqual([{ kind: 0, len: rom.length }]); // a ROM trap means the flash is never loaded
      else expect(f.loads.map((l) => l.kind)).toEqual([0, 5]);
    });
  }
});
