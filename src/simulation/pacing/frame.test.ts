import { describe, expect, it } from 'vitest';
import { SpeedMeter } from '../simSpeed';
import { AppliedClock } from './applied';
import { paceFrame } from './frame';
import { FrameGovernor } from './governor';

// The mutation this file exists to kill: `appliedMs` falling back to the ask unconditionally (or to the ask always)
// makes the toolbar report 1.00x on a board that dropped time, and every other test in the repo stays green.
function parts(readBoardPacing: (id: string) => unknown) {
  return {
    meter: new SpeedMeter(),
    governor: new FrameGovernor(),
    applied: new AppliedClock(),
    boardIds: ['s3'],
    readBoardPacing,
  };
}

/** A fast machine: a simulated ms costs a hundredth of a wall ms, so step() is never the limiting factor. */
function fastRig() {
  let t = 0;
  return { now: () => t, step: (dt: number) => { t += dt * 0.01; } };
}

describe('paceFrame', () => {
  it('feeds the meter the applied time, not the ask, once a board reports a delta', () => {
    const counters = { requestedMs: 100, emulatedMs: 80, droppedMs: 20 };
    const p = parts(() => counters);
    const r = fastRig();

    // First frame is the baseline: no delta exists yet, so the ask is the only honest number.
    const first = paceFrame({ ...p, speed: 1, elapsedMs: 16, step: r.step, now: r.now });
    expect(first.appliedMs).toBeCloseTo(first.simMs, 9);

    // The board applied 10 of the 16 ms it was asked for.
    counters.requestedMs += 16; counters.emulatedMs += 10; counters.droppedMs += 6;
    const second = paceFrame({ ...p, speed: 1, elapsedMs: 16, step: r.step, now: r.now });
    expect(second.appliedMs).toBe(10);
    // The readout now shows the board, not the ask: 26 applied over 32 wall ms, while 32 was asked.
    expect(p.meter.value()).toBeCloseTo(26 / 32, 6);
    expect(p.meter.requested()).toBeCloseTo(1, 6);
  });

  it('a synchronous board has no counters, so the ask is the truth and the readout says 1x', () => {
    const p = parts(() => null);
    const r = fastRig();
    for (let i = 0; i < 30; i++) paceFrame({ ...p, speed: 1, elapsedMs: 16, step: r.step, now: r.now });
    expect(p.meter.value()).toBeCloseTo(1, 6);
    expect(p.meter.requested()).toBeCloseTo(1, 6);
  });

  it('a board that restarted rebases to the ask for one frame instead of reporting a negative delta', () => {
    const counters = { requestedMs: 5000, emulatedMs: 4000, droppedMs: 1000 };
    const p = parts(() => counters);
    const r = fastRig();
    paceFrame({ ...p, speed: 1, elapsedMs: 16, step: r.step, now: r.now });
    counters.requestedMs += 16; counters.emulatedMs += 16;
    expect(paceFrame({ ...p, speed: 1, elapsedMs: 16, step: r.step, now: r.now }).appliedMs).toBe(16);
    counters.requestedMs = 16; counters.emulatedMs = 8; counters.droppedMs = 8; // engine rebuilt
    const afterRestart = paceFrame({ ...p, speed: 1, elapsedMs: 16, step: r.step, now: r.now });
    expect(afterRestart.appliedMs).toBeCloseTo(afterRestart.simMs, 9);
  });

  it('records the wall time the frame really took when step() is slow', () => {
    const p = parts(() => null);
    let t = 0;
    const slow = (dt: number) => { t += dt * 2; }; // 2 wall ms per simulated ms
    const f = paceFrame({ ...p, speed: 1, elapsedMs: 16, step: slow, now: () => t, frameBudgetMs: 14 });
    expect(f.wallMs).toBeGreaterThan(16);
    // 20 ms of simulated time in 40 wall ms: the readout must not claim 1x.
    expect(p.meter.value()!).toBeLessThan(0.6);
  });

  it('publishes the one snapshot it returns: windowed rate, windowed dropped share, worst pin lag', () => {
    const counters = { requestedMs: 100, emulatedMs: 80, droppedMs: 20, lagMs: 70 };
    const p = parts(() => counters);
    const r = fastRig();
    const seen: unknown[] = [];
    paceFrame({ ...p, speed: 1, elapsedMs: 16, step: r.step, now: r.now, publishPacing: (s) => seen.push(s) });
    counters.requestedMs += 16; counters.emulatedMs += 8; counters.droppedMs += 8;
    const f = paceFrame({ ...p, speed: 1, elapsedMs: 16, step: r.step, now: r.now, publishPacing: (s) => seen.push(s) });
    expect(seen).toHaveLength(2);
    expect(seen[1]).toBe(f.pacing);
    expect(f.pacing).toMatchObject({ running: true, target: 1, lagMs: 70 });
    expect(f.pacing.applied).toBeCloseTo(p.meter.value() as number, 9);
    expect(f.pacing.droppedShare).toBeCloseTo(1 - (p.meter.appliedShare() as number), 9);
  });
});
