// Tests for ledcPad.ts (LEDC pad edges) and its wiring through Esp32Runner, the worker and the
// proxy. Numbers come straight from the TRM chapter 35 model: 240 MHz guest cycles, APB_CLK
// 80 MHz, divider A+ B/256, period = divider * 2^res source clocks.
import { describe, expect, it } from 'vitest';
import { LedcChannelEdges, type PwmPadEdge } from '../simulation/esp32sim/ledcPad';
import { PWM_EDGES_PER_FRAME_MAX } from '../simulation/esp32sim/engineKinds';
import { Esp32Runner, type PadState, type PinEdge, type PinEmulator } from '../simulation/esp32sim/pinBridge';
import { AsyncEsp32Runner, type WorkerPort } from '../simulation/esp32sim/asyncRunner';
import { createPinWorkerHandler, type WorkerMsgOut } from '../simulation/esp32sim/workerCore';

// guestHz 240e6, APB 80 MHz, divider 4 (raw (4<<8)|0), res 10: 12 guest cycles per count, period 12288.
const T = { clockSourceHz: 80e6, dividerFixed8: 4 << 8, resolutionBits: 10 };

describe('LedcChannelEdges from timer/channel registers', () => {
  it('places exact edges for a known frequency, duty and resolution', () => {
    const g = new LedcChannelEdges(240e6);
    g.configure(T, { dutyCounts: 256, hpointCounts: 0, outputEnable: true }, 0);
    const w = g.window(0, 36864, 1000);
    expect(w.capped).toBe(false);
    expect(w.edges).toEqual([
      { cycle: 0, level: 1 }, { cycle: 3072, level: 0 },
      { cycle: 12288, level: 1 }, { cycle: 15360, level: 0 },
      { cycle: 24576, level: 1 }, { cycle: 27648, level: 0 },
    ]);
    expect(w.startLevel).toBe(false); // baseline before the rise at cycle 0
    expect(w.endLevel).toBe(false); // the rise at 36864 belongs to the next window
  });

  it('honours hpoint as the phase of the rise', () => {
    const g = new LedcChannelEdges(240e6);
    g.configure(T, { dutyCounts: 256, hpointCounts: 512, outputEnable: true }, 0);
    const w = g.window(0, 12288, 100);
    expect(w.edges).toEqual([{ cycle: 6144, level: 1 }, { cycle: 9216, level: 0 }]);
    expect(w.startLevel).toBe(false);
    expect(w.endLevel).toBe(false); // falls at 9216, low until the next rise at 18432
  });

  it('keeps the fractional divider exact over long runs (integer carry, no drift)', () => {
    // Divider 1.5 (A=1, B=128): 4.5 guest cycles per count, period 4608, high 1152.
    const g = new LedcChannelEdges(240e6);
    g.configure({ clockSourceHz: 80e6, dividerFixed8: (1 << 8) | 128, resolutionBits: 10 }, { dutyCounts: 256, hpointCounts: 0, outputEnable: true }, 0);
    const w = g.window(4608 * 1000, 4608 * 1003, 100);
    expect(w.edges).toEqual([
      { cycle: 4608000, level: 1 }, { cycle: 4609152, level: 0 },
      { cycle: 4612608, level: 1 }, { cycle: 4613760, level: 0 },
      { cycle: 4617216, level: 1 }, { cycle: 4618368, level: 0 },
    ]);
  });

  it('lands a mid-run duty change on the period boundary', () => {
    const g = new LedcChannelEdges(240e6);
    g.configure(T, { dutyCounts: 256, hpointCounts: 0, outputEnable: true }, 0);
    g.configure(T, { dutyCounts: 512, hpointCounts: 0, outputEnable: true }, 5000); // mid-period
    const w = g.window(0, 36864, 1000);
    expect(w.edges).toEqual([
      { cycle: 0, level: 1 }, { cycle: 3072, level: 0 }, // old duty until the overflow at 12288
      { cycle: 12288, level: 1 }, { cycle: 18432, level: 0 }, // new duty: high 6144 cycles
      { cycle: 24576, level: 1 }, { cycle: 30720, level: 0 },
    ]);
  });

  it('gives no edges and a steady level at 0% and 100% duty', () => {
    const lo = new LedcChannelEdges(240e6);
    lo.configure(T, { dutyCounts: 0, hpointCounts: 0, outputEnable: true }, 0);
    const wl = lo.window(0, 100000, 100);
    expect(wl.edges).toEqual([]);
    expect(wl.startLevel).toBe(false);
    expect(wl.endLevel).toBe(false);
    const hi = new LedcChannelEdges(240e6);
    hi.configure(T, { dutyCounts: 1024, hpointCounts: 0, outputEnable: true }, 0); // duty 2^res = 100%
    const wh = hi.window(0, 100000, 100);
    expect(wh.edges).toEqual([]);
    expect(wh.startLevel).toBe(true);
    expect(wh.endLevel).toBe(true);
  });

  it('holds the idle level while the output is disabled', () => {
    const g = new LedcChannelEdges(240e6);
    g.configure(T, { dutyCounts: 256, hpointCounts: 0, outputEnable: false, idleLevel: true }, 0);
    const w = g.window(0, 50000, 100);
    expect(w.edges).toEqual([]);
    expect(w.startLevel).toBe(true);
  });

  it('caps a window loudly instead of silently dropping edges', () => {
    const g = new LedcChannelEdges(240e6);
    g.configureSnapshot({ hz: 1e6, duty: 32768 }, 0); // period 240 cycles, 2 edges per period
    const w = g.window(0, 24000, 50); // 100 periods = 200 edges, room for 50
    expect(w.edges).toHaveLength(50);
    expect(w.capped).toBe(true);
    expect(w.dropped).toBe(150);
  });

  it('derives edges from an engine snapshot (hz and 16-bit duty) exactly', () => {
    const g = new LedcChannelEdges(240e6);
    g.configureSnapshot({ hz: 5000, duty: 32768 }, 0); // period 48000, high floor(48000*32768/65535) = 24000
    const w = g.window(0, 96000, 100);
    expect(w.edges).toEqual([
      { cycle: 0, level: 1 }, { cycle: 24000, level: 0 },
      { cycle: 48000, level: 1 }, { cycle: 72000, level: 0 },
    ]);
  });

  it('refuses impossible timer registers', () => {
    const g = new LedcChannelEdges(240e6);
    expect(() => g.configure({ ...T, dividerFixed8: 0 }, { dutyCounts: 1, hpointCounts: 0, outputEnable: true }, 0)).toThrow();
    expect(() => g.configure({ ...T, resolutionBits: 0 }, { dutyCounts: 1, hpointCounts: 0, outputEnable: true }, 0)).toThrow();
  });
});

class FakeEmu implements PinEmulator {
  hz = 1000;
  now = 0;
  pads: Record<number, PadState> = {};
  pwms: Record<number, { hz: number; duty: number } | null> = {};
  edges: PinEdge[] = [];
  cycles() { return this.now; }
  run(n: number) { this.now += n; }
  observe() {}
  takeEvents() { const e = this.edges; this.edges = []; return e; }
  setInput() {}
  gpioState(pin: number) { return this.pads[pin]; }
  pwm(pin: number) { return this.pwms[pin] ?? null; }
}
const out = (v: boolean): PadState => ({ valid: true, out: v, oe: true, pu: false, pd: false });

describe('Esp32Runner LEDC edges', () => {
  const mk = () => {
    const emu = new FakeEmu();
    emu.pads[2] = out(true);
    emu.pwms[2] = { hz: 100, duty: 32768 }; // period 10 cycles, high floor(10*32768/65535) = 5
    const r = new Esp32Runner({ emu, boardId: 's3', outputPins: [2] });
    return { emu, r };
  };

  it('emits cycle-stamped per-pin edges for a run window', () => {
    const { r } = mk();
    r.step(10); // 10 cycles at hz 1000
    expect(r.takePwmPadEdges()).toEqual([
      { cycle: 0, pin: 2, level: 1 },
      { cycle: 5, pin: 2, level: 0 },
    ]);
    expect(r.takePwmPadEdges()).toEqual([]); // drained
    expect(r.pwmDroppedEdges).toBe(0);
  });

  it('applies a duty change at the next period boundary after the window that saw it', () => {
    const { emu, r } = mk();
    r.step(10); // window [0, 10) with the old duty
    emu.pwms[2] = { hz: 100, duty: 16384 };
    r.step(10); // change seen before [10, 20): boundary 10, high floor(10*16384/65535) = 2
    expect(r.takePwmPadEdges()).toEqual([
      { cycle: 10, pin: 2, level: 1 },
      { cycle: 12, pin: 2, level: 0 },
    ]);
  });

  it('stops the edges when the pin leaves PWM, from the next boundary', () => {
    const { emu, r } = mk();
    r.step(10);
    emu.pwms[2] = null;
    r.step(10);
    expect(r.takePwmPadEdges()).toEqual([]);
  });

  it('regression: the averaged-duty drive path is unchanged by edge generation', () => {
    const { r } = mk();
    r.step(10);
    r.takePwmPadEdges();
    expect(r.getPinDrives()['s3:GPIO2']).toEqual({ mode: 'pwm', digitalHigh: true, pwmDuty: 32768 / 65535 });
  });

  it('regression: 0% and 100% duty keep their steady averaged drives and emit no edges', () => {
    const { emu, r } = mk();
    emu.pwms[2] = { hz: 100, duty: 0 };
    r.step(10);
    emu.pwms[2] = { hz: 100, duty: 65535 };
    r.step(10);
    expect(r.takePwmPadEdges()).toEqual([]); // 0% then 100%: steady both windows
    expect(r.getPinDrives()['s3:GPIO2']).toEqual({ mode: 'pwm', digitalHigh: true, pwmDuty: 1 });
  });

  it('skips a pin whose snapshot frequency is not finite instead of throwing', () => {
    const { emu, r } = mk();
    emu.pwms[2] = { hz: Infinity, duty: 100 };
    expect(() => { r.step(10); r.step(10); }).not.toThrow();
    expect(r.takePwmPadEdges()).toEqual([]);
    expect(r.pwmDroppedEdges).toBe(0);
  });

  it('bounds one frame: 64 pins at 2 MHz share the frame budget, the rest is counted dropped, in bounded time', () => {
    const emu = new FakeEmu();
    emu.hz = 240e6;
    const pins = Array.from({ length: 64 }, (_, i) => i);
    for (const p of pins) { emu.pads[p] = out(true); emu.pwms[p] = { hz: 2e6, duty: 32768 }; }
    const r = new Esp32Runner({ emu, boardId: 's3', outputPins: pins });
    const t0 = Date.now();
    r.step(100); // one maximum advance: 24M cycles, 200k periods per pin
    const elapsed = Date.now() - t0;
    const edges = r.takePwmPadEdges();
    expect(edges.length).toBeLessThanOrEqual(PWM_EDGES_PER_FRAME_MAX);
    expect(edges.length).toBe(PWM_EDGES_PER_FRAME_MAX); // two pins fill the budget at the per-pin cap
    expect(r.pwmDroppedEdges).toBeGreaterThan(0);
    expect(Number.isSafeInteger(r.pwmDroppedEdges)).toBe(true);
    expect(elapsed).toBeLessThan(5000); // unbounded generation would take tens of seconds here
    r.step(100); // still bounded and consistent after skipped frames
    expect(r.takePwmPadEdges().length).toBe(PWM_EDGES_PER_FRAME_MAX);
  });
});

class WEmu extends FakeEmu {
  app: Uint8Array | null = null;
  loadApp(a: Uint8Array) { this.app = a; }
  boot() {}
}

describe('LEDC edges across the worker boundary', () => {
  it('the worker forwards pwmEdges on the drives message', async () => {
    const emu = new WEmu();
    emu.pads[2] = out(true);
    emu.pwms[2] = { hz: 100, duty: 32768 };
    const outMsg: WorkerMsgOut[] = [];
    const h = createPinWorkerHandler({ createEmu: async () => emu });
    await h({ cmd: 'init', board: 'esp32s3', boardId: 's3', app: new Uint8Array([9]), outputPins: [2], inputPins: [], vdd: 3.3 } as never, (o) => outMsg.push(o));
    await h({ cmd: 'advance', seq: 1, dtMs: 10, volts: {} } as never, (o) => outMsg.push(o));
    const d = outMsg.find((m) => m.t === 'drives') as Extract<WorkerMsgOut, { t: 'drives' }>;
    expect(d.pwmEdges).toEqual([
      { cycle: 0, pin: 2, level: 1 },
      { cycle: 5, pin: 2, level: 0 },
    ]);
  });

  class FakePort implements WorkerPort {
    sent: Record<string, unknown>[] = [];
    onmessage: ((m: { data: WorkerMsgOut } | WorkerMsgOut) => void) | null = null;
    onerror: ((e: unknown) => void) | null = null;
    postMessage(m: Record<string, unknown>) { this.sent.push(m); }
    reply(m: WorkerMsgOut) { this.onmessage?.({ data: m }); }
  }
  const mkProxy = () => {
    const port = new FakePort();
    const runner = new AsyncEsp32Runner({ port, boardId: 's3', board: 'esp32s3', app: new Uint8Array([1]), outputPins: [2], inputPins: [] });
    return { port, runner };
  };

  it('the proxy validates, queues and drains pwmEdges, and surfaces worker loss', () => {
    const { port, runner } = mkProxy();
    port.reply({ t: 'ready', hz: 160_000_000, engineHz: 160_000_000 });
    runner.step(5);
    const edges: PwmPadEdge[] = [{ cycle: 4, pin: 2, level: 1 }, { cycle: 9, pin: 2, level: 0 }];
    port.reply({ t: 'drives', seq: 1, drives: {}, cycles: 10, emuMs: 5, wallMs: 1, pwmEdges: edges, pwmDropped: { edges: 7 } });
    expect(runner.takePwmPadEdges()).toEqual(edges);
    expect(runner.takePwmPadEdges()).toEqual([]);
    expect(runner.stats().workerPwmDroppedEdges).toBe(7);
  });

  it('the proxy fails loudly on malformed pwmEdges', () => {
    const { port, runner } = mkProxy();
    port.reply({ t: 'ready', hz: 160_000_000, engineHz: 160_000_000 });
    runner.step(5);
    port.reply({ t: 'drives', seq: 1, drives: {}, cycles: 10, emuMs: 5, wallMs: 1, pwmEdges: [{ cycle: 4, pin: 999, level: 1 }] });
    expect(runner.error()?.message).toMatch(/invalid content/);
  });
});
