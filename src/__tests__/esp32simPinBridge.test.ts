import { describe, expect, it } from 'vitest';
import { decodeUartEdges } from '../simulation/esp32sim/uartPad';
import {
  ADVANCE_MAX_MS,
  Esp32Runner,
  VIH_FRAC,
  VIL_FRAC,
  driveFromPin,
  dutyFromEdges,
  pinKey,
  voltsToAdcRaw,
  voltsToLogic,
  CHIP_INPUT_THRESHOLDS,
  type PinEmulator,
  type PinEdge,
  type PadState, UART_MAX_QUEUED_EDGES, UART_SEND_MAX_BYTES } from '../simulation/esp32sim/pinBridge';

class FakeEmu implements PinEmulator {
  hz = 1000;
  now = 0;
  inputs: Record<number, boolean> = {};
  pads: Record<number, PadState> = {};
  pwms: Record<number, { hz: number; duty: number } | null> = {};
  edges: PinEdge[] = [];
  observed = false;
  disposed = false;
  cycles() { return this.now; }
  run(n: number) { this.now += n; }
  observe(on: boolean) { this.observed = on; }
  takeEvents() { const e = this.edges; this.edges = []; return e; }
  setInput(pin: number, level: boolean) { this.inputs[pin] = level; }
  gpioState(pin: number) { return this.pads[pin]; }
  pwm(pin: number) { return this.pwms[pin] ?? null; }
  dispose() { this.disposed = true; }
}
const out = (v: boolean): PadState => ({ valid: true, out: v, oe: true, pu: false, pd: false });

class FakeEmuFault extends FakeEmu {
  /** A fault the engine would report next, or null. */
  pending: { addr: number; write: boolean; cause: 1 | 2 | 3 } | null = null;
  takeFault() { const f = this.pending; this.pending = null; return f; }
}

describe('a bus fault stops the board, with no engine build present', () => {
  it('runs no cycles after the fault, and reports it once', () => {
    // The engine test proves the fault end to end, but it skips without ESP32SIM_DIR. This one runs everywhere, because the
    // stop is the half that must never regress silently: a board that reports a fault and then keeps running is worse than
    // one that says nothing.
    const emu = new FakeEmuFault();
    const r = new Esp32Runner({ emu, boardId: 's3', outputPins: [] });
    r.step(5);
    emu.pending = { addr: 0x3c000000, write: true, cause: 1 };
    r.step(5); // this window runs, then the fault is recorded
    const atFault = emu.now;
    expect(atFault).toBe(10);
    expect(r.takeFault()).toEqual({ addr: 0x3c000000, write: true, cause: 1 });
    r.step(5); r.step(5);
    expect(emu.now, 'a faulted board runs no further cycles').toBe(atFault);
    expect(r.takeFault(), 'reported once, not every frame').toBeNull();
  });
});

describe('esp32sim pin bridge: pure mapping', () => {
  it('keys pins like the solver', () => expect(pinKey('s3', 5)).toBe('s3:GPIO5'));
  it('applies VIH/VIL hysteresis from the datasheet fractions', () => {
    expect(VIH_FRAC).toBe(0.75);
    expect(VIL_FRAC).toBe(0.25);
    expect(voltsToLogic(3.3, false)).toBe(true);
    expect(voltsToLogic(0.2, true)).toBe(false);
    expect(voltsToLogic(1.65, true)).toBe(true);
    expect(voltsToLogic(1.65, false)).toBe(false);
    expect(voltsToLogic(2.0, false, 5)).toBe(false);
  });
  it('has a threshold entry per chip, and voltsToLogic uses the chip entry', () => {
    expect(Object.keys(CHIP_INPUT_THRESHOLDS).sort()).toEqual(['esp32', 'esp32-c3', 'esp32-s3']);
    for (const c of Object.values(CHIP_INPUT_THRESHOLDS)) expect(c).toEqual({ vih: 0.75, vil: 0.25 });
    expect(voltsToLogic(2.5, false, 3.3, 'esp32-c3')).toBe(true);
    expect(voltsToLogic(2.4, false, 3.3, 'esp32-c3')).toBe(false);
    expect(voltsToLogic(2.4, false, 3.3, 'unknown-chip')).toBe(false);
  });
  it('maps volts to a clamped 12-bit count', () => {
    expect(voltsToAdcRaw(0)).toBe(0);
    expect(voltsToAdcRaw(3.3)).toBe(4095);
    expect(voltsToAdcRaw(9)).toBe(4095);
    expect(voltsToAdcRaw(-1)).toBe(0);
    expect(voltsToAdcRaw(1.65)).toBe(2048);
  });
  it('turns pad snapshots into drive states', () => {
    expect(driveFromPin(out(true))).toEqual({ mode: 'output', digitalHigh: true, pwmDuty: 1 });
    expect(driveFromPin(out(false))).toEqual({ mode: 'output', digitalHigh: false, pwmDuty: 0 });
    expect(driveFromPin({ valid: true, out: false, oe: false, pu: true, pd: false })?.mode).toBe('input_pullup');
    expect(driveFromPin({ valid: true, out: false, oe: false, pu: false, pd: false })?.mode).toBe('input');
    const p = driveFromPin(out(false), { hz: 5000, duty: 16384 });
    expect(p?.mode).toBe('pwm');
    expect(p?.pwmDuty).toBeCloseTo(0.25, 3);
    expect(driveFromPin({ valid: false, out: false, oe: false, pu: false, pd: false })).toBeUndefined();
    expect(driveFromPin(undefined)).toBeUndefined();
  });
  it('computes time-weighted duty from edges', () => {
    const edges: PinEdge[] = [{ cycle: 0, pin: 1, level: true }, { cycle: 25, pin: 1, level: false }, { cycle: 100, pin: 1, level: true }];
    expect(dutyFromEdges(edges, 0, 200, false)).toBeCloseTo((25 + 100) / 200, 6);
    expect(dutyFromEdges([], 0, 10, true)).toBe(1);
    expect(dutyFromEdges([], 0, 10, false)).toBe(0);
    expect(dutyFromEdges([], 5, 5, true)).toBe(1);
  });
});

describe('Esp32Runner', () => {
  it('reports output pads and enables edge observation', () => {
    const emu = new FakeEmu();
    emu.pads[2] = out(true);
    const r = new Esp32Runner({ emu, boardId: 's3', outputPins: [2] });
    expect(emu.observed).toBe(true);
    expect(r.getPinDrives()['s3:GPIO2']).toEqual({ mode: 'output', digitalHigh: true, pwmDuty: 1 });
  });
  it('advances emulated time by dt and never without it', () => {
    const emu = new FakeEmu();
    const r = new Esp32Runner({ emu, boardId: 's3', outputPins: [] });
    r.step(50);
    expect(emu.now).toBe(50);
    r.step(0);
    r.step(-3);
    expect(emu.now).toBe(50); // no minimum cycle per call: zero and negative dt move nothing
  });
  it('the same total dt runs the same cycles however it is chunked', () => {
    const totals = [[96], [32, 32, 32], Array(192).fill(0.5), Array(384).fill(0.25), [1, 0.5, 94.5]];
    const runs = totals.map((chunks) => { const emu = new FakeEmu(); const r = new Esp32Runner({ emu, boardId: 's3', outputPins: [] }); for (const dt of chunks) r.step(dt); return emu.now; });
    expect(runs).toEqual([96, 96, 96, 96, 96]);
  });
  it('a non-dyadic dt (0.1 ms is not exactly representable) drifts less than one cycle in total, never one per call', () => {
    const emu = new FakeEmu(); const r = new Esp32Runner({ emu, boardId: 's3', outputPins: [] });
    for (let i = 0; i < 960; i++) r.step(0.1);
    expect(Math.abs(emu.now - 96)).toBeLessThanOrEqual(1); // the old per-call round ran 960 cycles here
  });
  it('a fraction of a cycle carries into the next step instead of rounding per call', () => {
    const emu = new FakeEmu(); const r = new Esp32Runner({ emu, boardId: 's3', outputPins: [] }); // hz 1000: 0.4 ms is 0.4 of a cycle
    r.step(0.4); expect(emu.now).toBe(0);
    r.step(0.4); expect(emu.now).toBe(0);
    r.step(0.4); expect(emu.now).toBe(1);
    for (let i = 0; i < 7; i++) r.step(0.4);
    expect(emu.now).toBe(4); // ten 0.4 ms steps are exactly 4 cycles, never 10 or 0
  });
  it('zero and negative dt run nothing and do not touch the carried fraction', () => {
    const emu = new FakeEmu(); const r = new Esp32Runner({ emu, boardId: 's3', outputPins: [] });
    r.step(0.4); r.step(0); r.step(-2);
    expect(emu.now).toBe(0);
    r.step(0.7); expect(emu.now).toBe(1); // 0.4 + 0.7 = 1.1
  });
  it('one call is capped at ADVANCE_MAX_MS of emulated time and the excess is dropped, not carried', () => {
    const emu = new FakeEmu(); const r = new Esp32Runner({ emu, boardId: 's3', outputPins: [] }); // cap at hz 1000 is 100 cycles
    r.step(250); expect(emu.now).toBe(100);
    r.step(10); expect(emu.now).toBe(110); // no debt from the capped call
    r.step(100); expect(emu.now).toBe(210); // exactly at the cap still caps, carry stays clean
    r.step(0.9); r.step(0.9); expect(emu.now).toBe(211); // the fraction still carries after a capped call
  });
  it('a non-finite dt runs nothing and leaves the cycle carry untouched', () => {
    const emu = new FakeEmu(); // hz 1000: 1 ms is 1 cycle
    const r = new Esp32Runner({ emu, boardId: 's3', outputPins: [] });
    r.step(2.5); // 2 cycles run, 0.5 carries
    expect(emu.now).toBe(2);
    r.step(Number.NaN); r.step(Number.POSITIVE_INFINITY); r.step(Number.NEGATIVE_INFINITY);
    expect(emu.now).toBe(2); // nothing ran
    r.step(0.5); // the untouched 0.5 carry completes the third cycle
    expect(emu.now).toBe(3);
  });
  it('sendUart is loud without a configured TX pad', () => {
    const r = new Esp32Runner({ emu: new FakeEmu(), boardId: 's3', outputPins: [] });
    expect(() => r.sendUart([0x35], 9_600)).toThrow(/no UART TX pad/);
  });
  it('sendUart plays the synthesized TX edges out as emulated time passes, window by window', () => {
    const emu = new FakeEmu(); // hz 1000: 100 baud is 10 cycles per bit, a frame is 100 cycles
    const r = new Esp32Runner({ emu, boardId: 's3', outputPins: [2], uartTxPin: 2 });
    r.sendUart([0x35], 100);
    r.step(50); // old step: 50 cycles at hz 1000
    expect(r.takeUartPadEdges()).toEqual([
      { cycle: 0, level: 0 }, { cycle: 10, level: 1 }, { cycle: 20, level: 0 }, { cycle: 30, level: 1 }, { cycle: 40, level: 0 },
    ]);
    expect(r.takeUartPadEdges()).toEqual([]); // taken means taken
    r.step(60); // window 50..110: the rest of the frame
    expect(r.takeUartPadEdges()).toEqual([{ cycle: 50, level: 1 }, { cycle: 70, level: 0 }, { cycle: 90, level: 1 }]);
    r.step(50);
    expect(r.takeUartPadEdges()).toEqual([]); // nothing queued past the frame
  });
  it('queued UART frames follow each other with no idle gap', () => {
    const emu = new FakeEmu();
    const r = new Esp32Runner({ emu, boardId: 's3', outputPins: [2], uartTxPin: 2 });
    r.sendUart([0xff], 100); // 100 cycles: start low at 0, rising at 10 (data+stop all ones)
    r.sendUart([0x00], 100); // starts right after frame 1: at cycle 100
    r.step(100); const e1 = r.takeUartPadEdges(); // S4: one advance caps at ADVANCE_MAX_MS (100 ms = 100 cycles at hz 1000)
    r.step(100); const e2 = r.takeUartPadEdges();
    r.step(50); const e3 = r.takeUartPadEdges();
    const edges = [...e1, ...e2, ...e3];
    expect(edges[0]).toEqual({ cycle: 0, level: 0 });
    expect(edges).toContainEqual({ cycle: 100, level: 0 }); // frame 2 start bit
    expect(edges).toContainEqual({ cycle: 190, level: 1 }); // frame 2 stop bit
  });
  it('the TX pad drive during a burst is the window average, like any fast bit-bang', () => {
    const emu = new FakeEmu();
    emu.pads[2] = out(true); // firmware routed U0TXD to the pad: it reads as an output, just without edges
    const r = new Esp32Runner({ emu, boardId: 's3', outputPins: [2], uartTxPin: 2 });
    r.sendUart([0x55], 100); // alternating bits: a dense burst of 10 edges inside one 100-cycle window
    r.step(100);
    const d = r.getPinDrives()['s3:GPIO2'];
    expect(d.mode).toBe('pwm');
    expect(d.pwmDuty).toBeGreaterThan(0.4); expect(d.pwmDuty).toBeLessThan(0.6); // roughly half the window high
  });
  it('a sparse synthesized frame still reports its window duty: 0x00 is mostly low and 0x80 is distinct', () => {
    const r = new Esp32Runner({ emu: new FakeEmu(), boardId: 's3', outputPins: [2], uartTxPin: 2 });
    r.sendUart([0x00], 100);
    r.step(100); // one capped window holds the whole frame: only 2 edges, and a static level would lie (pad high)
    const d0 = r.getPinDrives()['s3:GPIO2'];
    expect(d0.mode).toBe('pwm');
    expect(d0.pwmDuty).toBeCloseTo(0.1, 5); // start bit + 8 zero data bits hold the line low for 90 of 100 cycles
    expect(d0.digitalHigh).toBe(false);
    const r2 = new Esp32Runner({ emu: new FakeEmu(), boardId: 's3', outputPins: [2], uartTxPin: 2 });
    r2.sendUart([0x80], 100);
    r2.step(100);
    expect(r2.getPinDrives()['s3:GPIO2'].pwmDuty).toBeCloseTo(0.2, 5); // only bit 0 and the stop bit are high
  });
  it('an edge-free window on the TX pad holds the last level, high at idle like hardware', () => {
    const r = new Esp32Runner({ emu: new FakeEmu(), boardId: 's3', outputPins: [2], uartTxPin: 2 });
    r.sendUart([0x00], 100);
    r.step(100); r.takeUartPadEdges();
    r.step(100); // quiet window after the frame
    const d = r.getPinDrives()['s3:GPIO2'];
    expect(d.mode).toBe('output'); expect(d.digitalHigh).toBe(true); expect(d.pwmDuty).toBe(1);
  });
  it('window edges from the engine and the UART are averaged in cycle order', () => {
    const emu = new FakeEmu();
    emu.edges = [{ pin: 2, cycle: 50, level: true }]; // the engine toggles the same pad mid-window
    const r = new Esp32Runner({ emu, boardId: 's3', outputPins: [2], uartTxPin: 2 });
    r.sendUart([0x00], 100); // UART edges at 0 (fall) and 90 (rise); sorted with the engine edge: low 0-50, high 50-100
    r.step(100);
    expect(r.getPinDrives()['s3:GPIO2'].pwmDuty).toBeCloseTo(0.5, 5); // an unsorted merge computes 0
  });
  it('sendUart admits one max-size chunk with no stack overflow, and drops and counts the excess byte', () => {
    const r = new Esp32Runner({ emu: new FakeEmu(), boardId: 's3', outputPins: [2], uartTxPin: 2 });
    r.sendUart(new Array(UART_SEND_MAX_BYTES).fill(0x55), 115200); // 655,360 edges: a spread append would RangeError here
    expect(r.uartDroppedBytes).toBe(0);
    r.sendUart(new Array(UART_SEND_MAX_BYTES + 1).fill(0x55), 115200);
    expect(r.uartDroppedBytes).toBe(1);
  });
  it('the edge queue is bounded: repeated unconsumed frames drop and count instead of growing forever', () => {
    const r = new Esp32Runner({ emu: new FakeEmu(), boardId: 's3', outputPins: [2], uartTxPin: 2 });
    const chunk = new Array(UART_SEND_MAX_BYTES).fill(0x55); // 10 edges per 0x55 byte at 8N1
    r.sendUart(chunk, 115200); r.sendUart(chunk, 115200);
    expect(r.uartDroppedEdges).toBe(2 * UART_SEND_MAX_BYTES * 10 - UART_MAX_QUEUED_EDGES);
  });
  it('a second send starts after the whole first send, per byte count and frame format', () => {
    const take3 = (r: Esp32Runner) => { r.step(100); const a = r.takeUartPadEdges(); r.step(100); const b = r.takeUartPadEdges(); r.step(100); const c = r.takeUartPadEdges(); return [...a, ...b, ...c]; };
    const r = new Esp32Runner({ emu: new FakeEmu(), boardId: 's3', outputPins: [2], uartTxPin: 2 });
    r.sendUart([0xff, 0xff], 100); // two 8N1 frames: 200 cycles
    r.sendUart([0x00], 100); // starts at 200 only when uartEnd counts every byte
    expect(take3(r)).toContainEqual({ cycle: 200, level: 0 });
    const r2 = new Esp32Runner({ emu: new FakeEmu(), boardId: 's3', outputPins: [2], uartTxPin: 2 });
    r2.sendUart([0xff], 100, { parity: 'even', stopBits: 2 }); // 12 bits: 120 cycles
    r2.sendUart([0x00], 100); // starts at 120 only when parity and stop bits count
    expect(take3(r2)).toContainEqual({ cycle: 120, level: 0 });
  });
  it('a window that starts mid-low-bit averages from the carried level, not from idle high', () => {
    const r = new Esp32Runner({ emu: new FakeEmu(), boardId: 's3', outputPins: [2], uartTxPin: 2 });
    r.sendUart([0x00], 100); // fall at 0, rise at 90
    r.step(50); // window 0-50: the line fell at 0 and stays low
    const d1 = r.getPinDrives()['s3:GPIO2'];
    expect(d1.mode).toBe('pwm'); expect(d1.pwmDuty).toBe(0); expect(d1.digitalHigh).toBe(false);
    r.step(60); // window 50-110 starts LOW (carried level): low 50-90, high 90-110
    expect(r.getPinDrives()['s3:GPIO2'].pwmDuty).toBeCloseTo(20 / 60, 5);
  });
  it('a TX pad outside outputPins yields edges through takeUartPadEdges but no pad drive', () => {
    const r = new Esp32Runner({ emu: new FakeEmu(), boardId: 's3', outputPins: [], uartTxPin: 2 });
    r.sendUart([0x35], 100);
    r.step(100);
    expect(r.takeUartPadEdges().length).toBeGreaterThan(0); // the waveform exists
    expect(r.getPinDrives()).not.toHaveProperty('s3:GPIO2'); // but no configured output pin carries it
  });
  it('odd parity frames round-trip and fail loudly under the wrong parity', () => {
    const r = new Esp32Runner({ emu: new FakeEmu(), boardId: 's3', outputPins: [2], uartTxPin: 2 });
    r.sendUart([0x41], 100, { parity: 'odd' });
    r.step(100);
    const edges = r.takeUartPadEdges();
    expect(decodeUartEdges(edges, 100, { hz: 1000, parity: 'odd' })).toEqual({ bytes: [0x41], framingErrors: 0, parityErrors: 0 });
    expect(decodeUartEdges(edges, 100, { hz: 1000, parity: 'even' }).parityErrors).toBe(1);
  });
  it('applies input with hysteresis and only on change', () => {
    const emu = new FakeEmu();
    let v = 0;
    const calls: boolean[] = [];
    emu.setInput = (_p, l) => { calls.push(l); };
    const r = new Esp32Runner({ emu, boardId: 's3', inputPins: [4], readPinVoltage: () => v });
    r.step(1); v = 1.65; r.step(1); v = 3.3; r.step(1); r.step(1); v = 1.65; r.step(1); v = 0; r.step(1);
    expect(calls).toEqual([false, true, false]);
  });
  it('the runner uses the thresholds of its chip id (a test-only chip with stricter limits)', () => {
    CHIP_INPUT_THRESHOLDS['test-strict'] = { vih: 0.9, vil: 0.1 };
    try {
      const levels = (chip?: string) => {
        const emu = new FakeEmu();
        const calls: boolean[] = [];
        emu.setInput = (_p, l) => { calls.push(l); };
        const r = new Esp32Runner({ emu, boardId: 'x', inputPins: [4], readPinVoltage: () => 2.5, chip });
        r.step(1);
        return calls;
      };
      expect(levels()).toEqual([true]);               // 2.5 V is above 0.75 x 3.3 V
      expect(levels('esp32-c3')).toEqual([true]);
      expect(levels('test-strict')).toEqual([false]); // below 0.9 x 3.3 V, so not high
    } finally { delete CHIP_INPUT_THRESHOLDS['test-strict']; }
  });
  it('reports a fast bit-banged output as its window-average duty', () => {
    const emu = new FakeEmu();
    emu.pads[2] = out(false);
    const r = new Esp32Runner({ emu, boardId: 's3', outputPins: [2] });
    const orig = emu.run.bind(emu);
    emu.run = (n: number) => {
      const t = emu.now;
      emu.edges = [
        { cycle: t + 10, pin: 2, level: true }, { cycle: t + 20, pin: 2, level: false },
        { cycle: t + 30, pin: 2, level: true }, { cycle: t + 40, pin: 2, level: false },
      ];
      orig(n);
    };
    r.step(100);
    const d = r.getPinDrives()['s3:GPIO2'];
    expect(d.mode).toBe('pwm');
    expect(d.pwmDuty).toBeCloseTo(0.2, 6);
    expect(d.digitalHigh).toBe(false);
  });
  it('uses hardware PWM when the chip reports it', () => {
    const emu = new FakeEmu();
    emu.pads[2] = out(false);
    emu.pwms[2] = { hz: 1000, duty: 32768 };
    const r = new Esp32Runner({ emu, boardId: 's3', outputPins: [2] });
    expect(r.getPinDrives()['s3:GPIO2'].mode).toBe('pwm');
  });
  it('exposes a debug snapshot and disposes the emulator', () => {
    const emu = new FakeEmu();
    const r = new Esp32Runner({ emu, boardId: 's3', outputPins: [] });
    r.step(10);
    const s = r.getDebugSnapshot();
    expect(s.boardId).toBe('s3');
    expect(s.cycles).toBe(10);
    expect(s.halted).toBe(false);
    r.dispose();
    expect(emu.disposed).toBe(true);
  });
});
