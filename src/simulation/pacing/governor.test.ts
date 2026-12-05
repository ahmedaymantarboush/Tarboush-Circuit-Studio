import { describe, expect, it } from 'vitest';
import { MAX_CHUNK_MS, MAX_DEBT_MS } from '../simSpeed';
import { FrameGovernor } from './governor';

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

describe('FrameGovernor debt', () => {
  it('carries what a stall frame could not advance, and repays it on the frames after', () => {
    const r = rig(1); // 1 simulated ms costs 1 wall ms, so one frame budget is about one 20 ms chunk
    const g = new FrameGovernor();
    const stall = g.frame({ speed: 1, elapsedMs: 40, step: r.step, now: r.now, frameBudgetMs: 14 });
    expect(stall.truncated).toBe(true);
    expect(stall.simMs).toBe(MAX_CHUNK_MS);
    expect(stall.debtMs).toBeGreaterThan(0);
    expect(g.debtMs()).toBe(stall.debtMs);
    let total = stall.simMs;
    for (let i = 0; i < 10; i++) {
      const f = g.frame({ speed: 1, elapsedMs: 16.67, step: r.step, now: r.now, frameBudgetMs: 14 });
      total += f.simMs;
      if (f.owedMs > 0) expect(f.simMs).toBeGreaterThan(16.67); // a frame that owed time advanced more than its own share
    }
    // Everything the clock asked for was eventually advanced: the stall cost lag, not lost time.
    expect(total).toBeCloseTo(40 + 10 * 16.67, 1);
    expect(g.debtMs()).toBe(0);
  });

  it('never owes more than MAX_DEBT_MS, and a permanently slow machine settles instead of chasing it', () => {
    const r = rig(5); // one 20 ms chunk costs 100 wall ms: far slower than real time
    const g = new FrameGovernor();
    const walls: number[] = [];
    for (let i = 0; i < 30; i++) {
      const f = g.frame({ speed: 2, elapsedMs: 16.67, step: r.step, now: r.now, frameBudgetMs: 14 });
      walls.push(f.wallMs);
      expect(g.debtMs()).toBeLessThanOrEqual(MAX_DEBT_MS);
    }
    // The debt saturates at the cap: the last frames cost the same as the middle ones, so nothing grows without bound.
    expect(walls[29]).toBeCloseTo(walls[15], 6);
    expect(g.debtMs()).toBe(MAX_DEBT_MS);
  });

  it('at 1x a frame that asks for less than one chunk never owes anything: the debt repairs a stall, it does not make a slow machine fast', () => {
    // 16.67 ms of a frame fits in one 20 ms chunk whatever it costs, so the governor completes it and the runner's own
    // queue is what absorbs a machine that is slower than real time. Saying this plainly keeps the two mechanisms apart.
    const r = rig(10);
    const g = new FrameGovernor();
    const f = g.frame({ speed: 1, elapsedMs: 16.67, step: r.step, now: r.now, frameBudgetMs: 14 });
    expect(f.simMs).toBeCloseTo(16.67, 6);
    expect(f.debtMs).toBe(0);
    expect(g.debtMs()).toBe(0);
  });

  it('a background-tab gap is clamped, not carried: coming back does not replay the gap', () => {
    const r = rig(0.01);
    const g = new FrameGovernor();
    const f = g.frame({ speed: 1, elapsedMs: 5000, step: r.step, now: r.now });
    expect(f.simMs).toBeCloseTo(40, 9);
    expect(f.debtMs).toBe(0);
    expect(g.debtMs()).toBe(0);
  });

  it('a pause clears the debt, so restarting does not fast-forward', () => {
    const r = rig(1);
    const g = new FrameGovernor();
    g.frame({ speed: 1, elapsedMs: 40, step: r.step, now: r.now, frameBudgetMs: 14 });
    expect(g.debtMs()).toBeGreaterThan(0);
    g.frame({ speed: 0, elapsedMs: 16, step: r.step, now: r.now, frameBudgetMs: 14 });
    expect(g.debtMs()).toBe(0);
    g.reset();
    expect(g.debtMs()).toBe(0);
  });

  it('max speed has no clock to fall behind, so it never owes anything', () => {
    const r = rig(5);
    const g = new FrameGovernor();
    for (let i = 0; i < 5; i++) expect(g.frame({ speed: Infinity, elapsedMs: 16, step: r.step, now: r.now, frameBudgetMs: 14 }).debtMs).toBe(0);
    expect(g.debtMs()).toBe(0);
  });
});
