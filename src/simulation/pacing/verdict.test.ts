import { describe, expect, it } from 'vitest';
import { describeLatency } from '../esp32sim/latency';
import { MAX_SPEED } from '../simSpeed';
import { describePacing, pacingState, PACING_DROP_SHARE, PACING_KEEP_UP_TOLERANCE, type PacingSnapshot } from './verdict';

const base: PacingSnapshot = { running: true, target: 1, applied: 1, droppedShare: 0, lagMs: 20, stepMs: 20 };

describe('unlimited has no target, so nothing can be dropped relative to it', () => {
  // The live defect this state exists for, with the numbers the harness produced: at MAX_SPEED the app asks for as
  // much simulated time as it can and the runner's queue overflows by design, so dropped share reads 100 percent on a
  // board running at exactly 1.0x. The panel used to say "falling behind: 29,994,900 ms dropped (100 percent)".
  const atMax = { ...base, target: MAX_SPEED, applied: 1, droppedShare: 1, lagMs: 40 };

  it('reports throughput and pin lag instead of a dropped share', () => {
    const v = describePacing(atMax);
    expect(v.state).toBe('unlimited');
    expect(v.short).toContain('(max)');
    expect(v.panel).not.toMatch(/dropped|falling behind/i);
    expect(v.panel).toContain('not tied to the wall clock');
    expect(v.panel).toContain('40 ms');
  });

  it('still cannot read as fast when a max run is genuinely slow', () => {
    const v = describePacing({ ...atMax, applied: 0.4 });
    expect(v.short).toContain('0.4x');
    expect(v.panel).toContain('0.4x');
  });

  it('the same numbers with a target are a fault', () => {
    expect(pacingState({ ...atMax, target: 1 })).toBe('dropping');
  });
});

describe('one state, two lengths', () => {
  it('keeping up: the toolbar shows the rate and the panel states one solver step', () => {
    const v = describePacing(base);
    expect(v.state).toBe('keeping-up');
    expect(v.short).toBe('running 1x');
    expect(v.panel).toContain('one solver step');
  });

  it('lagging: the clock is right and the pins are late, and the toolbar says so too', () => {
    const v = describePacing({ ...base, lagMs: 120 });
    expect(v.state).toBe('lagging');
    expect(v.short).toContain('pins lagging');
    expect(v.panel).toContain('late, not lost');
  });

  it('dropping: the toolbar number and the panel number are the same number', () => {
    const v = describePacing({ ...base, applied: 0.8, droppedShare: 0.19 });
    expect(v.state).toBe('dropping');
    expect(v.short).toContain('0.8x');
    expect(v.panel).toContain('19 percent');
    expect(v.panel).toContain('0.8x');
  });

  it('paused, starting and stopped each say their own thing and none of them says fine', () => {
    expect(describePacing({ ...base, running: false })).toMatchObject({ state: 'paused', short: 'paused' });
    expect(describePacing({ ...base, applied: null })).toMatchObject({ state: 'starting', short: 'starting' });
    const stopped = describePacing({ ...base, stopped: true });
    expect(stopped.state).toBe('stopped');
    expect(stopped.panel).toContain('frozen');
  });

  it('a board with no counters is unknown for pins, never healthy', () => {
    const v = describePacing({ running: true, target: 1, applied: 1, droppedShare: null, lagMs: null });
    expect(v.state).toBe('unknown');
    expect(v.panel).toContain('not available');
    expect(v.short).toBe('running 1x');
  });
});

describe('thresholds live here, once', () => {
  // The constants above are compared with themselves, so they would pass for any value. These pin the values: the row's
  // acceptance criterion is 2 percent on the rate (it was 10 in the toolbar) and 1 percent on the dropped share.
  it('the rate tolerance is 2 percent: 0.99x is keeping up, 0.97x and the old toolbar-blind 0.95x are dropping', () => {
    expect(pacingState({ ...base, applied: 0.99 })).toBe('keeping-up');
    expect(pacingState({ ...base, applied: 0.97 })).toBe('dropping');
    expect(pacingState({ ...base, applied: 0.95 })).toBe('dropping');
  });

  it('the dropped share line is 1 percent: 0.5 percent is fine, 2 percent is dropping', () => {
    expect(pacingState({ ...base, droppedShare: 0.005 })).toBe('keeping-up');
    expect(pacingState({ ...base, droppedShare: 0.02 })).toBe('dropping');
  });

  it('the keep-up tolerance is the boundary between keeping up and dropping', () => {
    expect(pacingState({ ...base, applied: 1 - PACING_KEEP_UP_TOLERANCE / 2 })).toBe('keeping-up');
    expect(pacingState({ ...base, applied: 1 - PACING_KEEP_UP_TOLERANCE * 2 })).toBe('dropping');
  });

  it('a dropped share just over the line is dropping even if the rate looks on target', () => {
    expect(pacingState({ ...base, droppedShare: PACING_DROP_SHARE / 2 })).toBe('keeping-up');
    expect(pacingState({ ...base, droppedShare: PACING_DROP_SHARE * 5 })).toBe('dropping');
  });

  it('two solver steps of lag is healthy, more is lagging', () => {
    expect(pacingState({ ...base, lagMs: 40 })).toBe('keeping-up');
    expect(pacingState({ ...base, lagMs: 45 })).toBe('lagging');
  });

  // latency.ts delegates to this module now, so this is a guard on the adapter: a runner's counters, run through
  // describeLatency, must land on the same state pacingState gives the same numbers.
  it('agrees with describeLatency on the dropping and lagging boundaries', () => {
    const cases: Array<[number, number]> = [[0, 20], [0, 45], [0.19, 20], [0.005, 20]];
    for (const [droppedShare, lagMs] of cases) {
      const v = pacingState({ ...base, droppedShare, lagMs });
      const level = describeLatency({ lagMs, droppedMs: droppedShare * 100, droppedShare, rtf: 1 }).level;
      const expected = v === 'dropping' ? 'dropping' : v === 'lagging' ? 'lagging' : 'ok';
      expect(level, `share ${droppedShare} lag ${lagMs}`).toBe(expected);
    }
  });
});
