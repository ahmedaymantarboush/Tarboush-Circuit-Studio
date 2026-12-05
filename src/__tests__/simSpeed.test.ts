import { describe, expect, it } from 'vitest';
import {
  MAX_CHUNK_MS, MAX_SPEED, SPEED_MIN, SPEED_PRESETS, SpeedMeter, advanceFrame, formatSpeed,
  sliderToSpeed, speedToSlider, SLIDER_MAX,
} from '../simulation/simSpeed';
import { describePacing } from '../simulation/pacing/verdict';
import { Avr8HexRunner, GenericArmRiscvHexRunner } from '../simulation/mcuEmulators';
import { getBoardDefinition } from '../catalog/mcuCatalog';
import type { FirmwareBinaryInfo } from '../types/circuit';

/** A fake clock plus a fake engine whose step() costs `wallPerSimMs` wall ms per simulated ms. */
function rig(wallPerSimMs: number) {
  let t = 1000;
  const calls: number[] = [];
  return {
    now: () => t,
    step: (dt: number) => { calls.push(dt); t += dt * wallPerSimMs; },
    calls,
    sim: () => calls.reduce((a, b) => a + b, 0),
  };
}

describe('speed scale', () => {
  it('slider is logarithmic from 0.001x to 10x, with the top stop meaning max', () => {
    expect(sliderToSpeed(0)).toBeCloseTo(0.001, 6);
    expect(sliderToSpeed(SLIDER_MAX - 1)).toBeCloseTo(10, 6);
    expect(sliderToSpeed(SLIDER_MAX)).toBe(MAX_SPEED);
    expect(speedToSlider(MAX_SPEED)).toBe(SLIDER_MAX);
    expect(speedToSlider(1)).toBeGreaterThan(speedToSlider(0.1));
  });
  it('slider and speed round-trip for every preset (old 0.5/1/2/4 stay valid)', () => {
    for (const p of SPEED_PRESETS) expect(sliderToSpeed(speedToSlider(p))).toBe(p);
    for (const old of [0.5, 1, 2, 4]) expect(SPEED_PRESETS).toContain(old);
  });
  it('is monotonic and clamps out-of-range input', () => {
    let prev = 0;
    for (let i = 0; i <= SLIDER_MAX; i++) { const s = sliderToSpeed(i); expect(s).toBeGreaterThan(prev); prev = s; }
    expect(sliderToSpeed(-5)).toBeCloseTo(SPEED_MIN, 6);
    expect(sliderToSpeed(9999)).toBe(MAX_SPEED);
    expect(speedToSlider(0)).toBe(0);
    expect(speedToSlider(NaN)).toBe(speedToSlider(1));
  });
});

describe('advanceFrame (fixed speed)', () => {
  it('advances elapsed x speed of simulated time, split into chunks the solver and MCU can take', () => {
    const r = rig(0.01);
    const f = advanceFrame({ speed: 4, elapsedMs: 40, step: r.step, now: r.now });
    expect(f.simMs).toBeCloseTo(160, 9);
    expect(r.sim()).toBeCloseTo(160, 9);
    expect(Math.max(...r.calls)).toBeLessThanOrEqual(MAX_CHUNK_MS);
  });
  it('slow motion: 0.001x of a 16 ms frame is 0.016 ms, in one step, no rounding up', () => {
    const r = rig(0.01);
    const f = advanceFrame({ speed: 0.001, elapsedMs: 16, step: r.step, now: r.now });
    expect(f.simMs).toBeCloseTo(0.016, 9);
    expect(r.calls).toEqual([expect.closeTo(0.016, 9)]);
  });
  it('uses the real elapsed time (no minimum clamp that would overstate speed) and caps a background-tab gap', () => {
    const a = rig(0.01);
    expect(advanceFrame({ speed: 1, elapsedMs: 4, step: a.step, now: a.now }).simMs).toBeCloseTo(4, 9);
    const b = rig(0.01);
    expect(advanceFrame({ speed: 1, elapsedMs: 5000, step: b.step, now: b.now }).simMs).toBeCloseTo(40, 9);
  });
  it('when the machine cannot keep up it stops at the frame budget and drops the rest instead of spiralling', () => {
    const r = rig(2); // each simulated ms costs 2 wall ms: 10x needs 20 ms wall per wall ms
    const f = advanceFrame({ speed: 10, elapsedMs: 16, step: r.step, now: r.now, frameBudgetMs: 14 });
    expect(f.truncated).toBe(true);
    expect(f.simMs).toBeLessThan(160);
    expect(f.simMs).toBeGreaterThan(0);
    expect(f.wallMs).toBeLessThan(14 + MAX_CHUNK_MS * 2 + 1);
  });
  it('does nothing for zero or negative elapsed time', () => {
    const r = rig(0.01);
    expect(advanceFrame({ speed: 1, elapsedMs: 0, step: r.step, now: r.now }).simMs).toBe(0);
    expect(r.calls.length).toBe(0);
  });
});

describe('advanceFrame (max)', () => {
  it('runs as much as fits in the frame budget, then yields so the UI can paint', () => {
    const r = rig(0.05); // 1 sim ms costs 0.05 wall ms, so 14 ms budget is about 280 sim ms
    const f = advanceFrame({ speed: MAX_SPEED, elapsedMs: 16, step: r.step, now: r.now, frameBudgetMs: 14 });
    expect(f.truncated).toBe(false);
    expect(f.wallMs).toBeGreaterThanOrEqual(14);
    expect(f.wallMs).toBeLessThan(14 + MAX_CHUNK_MS * 0.05 + 0.001);
    expect(f.simMs).toBeGreaterThan(250);
    expect(Math.max(...r.calls)).toBeLessThanOrEqual(MAX_CHUNK_MS);
  });
  it('a slow machine still makes progress (at least one chunk) and never loops forever', () => {
    const r = rig(5);
    const f = advanceFrame({ speed: MAX_SPEED, elapsedMs: 16, step: r.step, now: r.now, frameBudgetMs: 14 });
    expect(f.simMs).toBeGreaterThan(0);
    expect(r.calls.length).toBeLessThan(5);
  });
  it('a stalled clock cannot hang the loop (hard chunk cap)', () => {
    const calls: number[] = [];
    advanceFrame({ speed: MAX_SPEED, elapsedMs: 16, step: (d) => calls.push(d), now: () => 5, frameBudgetMs: 14 });
    expect(calls.length).toBeLessThanOrEqual(5000);
    expect(calls.length).toBeGreaterThan(0);
  });
});

describe('SpeedMeter reports what actually happened', () => {
  it('equals simulated ms divided by wall ms over its window', () => {
    const m = new SpeedMeter(500);
    for (let i = 0; i < 10; i++) m.record(1.6, 16);
    expect(m.value()).toBeCloseTo(0.1, 9);
  });
  it('forgets old frames, so it follows a speed change', () => {
    const m = new SpeedMeter(500);
    for (let i = 0; i < 40; i++) m.record(16, 16);
    for (let i = 0; i < 40; i++) m.record(0.016, 16);
    expect(m.value()).toBeCloseTo(0.001, 4);
  });
  it('is null before any frame and after reset (paused), never a made-up number', () => {
    const m = new SpeedMeter();
    expect(m.value()).toBeNull();
    m.record(10, 10); m.reset();
    expect(m.value()).toBeNull();
  });
});

describe('labels', () => {
  it('formatSpeed keeps useful digits at every scale', () => {
    expect(formatSpeed(0.001)).toBe('0.001x');
    expect(formatSpeed(0.05)).toBe('0.05x');
    expect(formatSpeed(0.45)).toBe('0.45x');
    expect(formatSpeed(1)).toBe('1x');
    expect(formatSpeed(3.84)).toBe('3.8x');
    expect(formatSpeed(26.4)).toBe('26x');
    expect(formatSpeed(1234)).toBe('1234x');
    expect(formatSpeed(MAX_SPEED)).toBe('max');
  });
  it('the toolbar wording never claims the target when the machine is slower', () => {
    const say = (o: { running: boolean; target: number; achieved: number | null }) => describePacing({ running: o.running, target: o.target, applied: o.achieved }).short;
    expect(say({ running: false, target: 1, achieved: null })).toBe('paused');
    expect(say({ running: true, target: 1, achieved: null })).toBe('starting');
    expect(say({ running: true, target: 0.05, achieved: 0.05 })).toBe('running 0.05x');
    expect(say({ running: true, target: 10, achieved: 3.8 })).toBe('running 3.8x (target 10x, machine limit)');
    expect(say({ running: true, target: MAX_SPEED, achieved: 26.4 })).toBe('running 26x (max)');
    expect(say({ running: true, target: 1, achieved: 0.99 })).toBe('running 0.99x');
  });
});

/** The firmware runners must follow dt exactly in slow motion (older ones had a minimum step count). */
describe('MCU runners keep time in slow motion', () => {
  const avr = (): Avr8HexRunner => {
    const bytes = [0x00, 0xc0]; // rjmp .-0 (spin)
    const fw = { format: 'ihex', fileName: 't.hex', bytes, baseAddress: 0, entryPoint: 0, totalBytes: 2, blocks: [{ address: 0, data: bytes }], checksumValid: true } as FirmwareBinaryInfo;
    return new Avr8HexRunner({ id: 'b' } as never, getBoardDefinition('arduino-uno'), fw, { onSerialOut: () => {}, onProtocolEvent: () => {}, readPinVoltage: () => 0 } as never);
  };
  it('AVR: 1000 frames of 0.016 ms equal 16 ms of cycles (within one frame of rounding)', () => {
    const r = avr(); const c0 = r.getDebugSnapshot().cycles;
    for (let i = 0; i < 1000; i++) r.step(0.016);
    expect(Math.abs(r.getDebugSnapshot().cycles - c0 - 16 * 16000)).toBeLessThan(1000 * 2);
  });
  it('generic ESP/ARM executor: 1000 frames of 0.016 ms stay near 16 ms of its 2000 steps/ms, not a 400-step-per-frame floor', () => {
    const bytes = new Array(64).fill(0);
    const fw = { format: 'ihex', fileName: 't.hex', bytes, baseAddress: 0, entryPoint: 0, totalBytes: 64, blocks: [{ address: 0, data: bytes }], checksumValid: true } as FirmwareBinaryInfo;
    const r = new GenericArmRiscvHexRunner({ id: 'b' } as never, getBoardDefinition('esp32-devkit-v1'), fw, { onSerialOut: () => {}, onProtocolEvent: () => {}, readPinVoltage: () => 0 } as never);
    const c0 = r.getDebugSnapshot().cycles;
    for (let i = 0; i < 1000; i++) r.step(0.016);
    expect(Math.abs(r.getDebugSnapshot().cycles - c0 - 16 * 2000)).toBeLessThan(5);
  });
});

describe('SpeedMeter per board', () => {
  it('a board that leaves the window stops being the worst board', () => {
    const m = new SpeedMeter(1000);
    for (let i = 0; i < 10; i++) m.recordBoards(16, 16, { a: 16, gone: 4 });
    expect(m.value()).toBeCloseTo(0.25, 6);
    for (let i = 0; i < 100; i++) m.recordBoards(16, 16, { a: 16 });
    expect(m.boardIds()).toEqual(['a']);
    expect(m.value()).toBeCloseTo(1, 6);
  });
});
