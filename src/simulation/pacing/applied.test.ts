import { describe, expect, it } from 'vitest';
import { AppliedClock, readPacingCounters } from './applied';

describe('readPacingCounters', () => {
  it('accepts a well-formed triple and rejects anything else instead of reading it as zero', () => {
    expect(readPacingCounters({ requestedMs: 10, emulatedMs: 8, droppedMs: 2 })).toEqual({ requestedMs: 10, emulatedMs: 8, droppedMs: 2 });
    for (const bad of [null, undefined, {}, { requestedMs: 1, emulatedMs: 1 }, { requestedMs: -1, emulatedMs: 1, droppedMs: 0 }, { requestedMs: 1, emulatedMs: NaN, droppedMs: 0 }, 'x', 5]) {
      expect(readPacingCounters(bad)).toBeNull();
    }
  });
});

describe('AppliedClock', () => {
  it('turns cumulative counters into per-frame deltas', () => {
    const c = new AppliedClock();
    expect(c.sample('s3', { requestedMs: 100, emulatedMs: 80, droppedMs: 20 })).toMatchObject({ baseline: true, measured: true, appliedMs: 0 });
    const s = c.sample('s3', { requestedMs: 200, emulatedMs: 165, droppedMs: 35 });
    expect(s).toEqual({ appliedMs: 85, requestedMs: 100, droppedMs: 15, measured: true, baseline: false });
  });

  it('a synchronous board (no counters) is not measured, so the caller keeps the ask', () => {
    const c = new AppliedClock();
    expect(c.sample('uno', null)).toEqual({ appliedMs: 0, requestedMs: 0, droppedMs: 0, measured: false, baseline: false });
    expect(c.sample('uno', undefined)).toMatchObject({ measured: false });
  });

  it('a restarted board rebases instead of reporting a negative delta', () => {
    const c = new AppliedClock();
    c.sample('s3', { requestedMs: 1000, emulatedMs: 800, droppedMs: 200 });
    const s = c.sample('s3', { requestedMs: 20, emulatedMs: 16, droppedMs: 4 });
    expect(s).toEqual({ appliedMs: 0, requestedMs: 0, droppedMs: 0, measured: true, baseline: true });
    expect(c.sample('s3', { requestedMs: 40, emulatedMs: 33, droppedMs: 7 })).toMatchObject({ appliedMs: 17, requestedMs: 20, baseline: false });
  });

  it('sums every board and says when no board produced a delta (first frame, or all restarted)', () => {
    const c = new AppliedClock();
    const boards = { s3: { requestedMs: 50, emulatedMs: 40, droppedMs: 10 }, uno: null };
    expect(c.sampleBoards(['s3', 'uno'], (id) => boards[id as 's3'])).toMatchObject({ measured: true, baseline: true });
    boards.s3 = { requestedMs: 100, emulatedMs: 85, droppedMs: 15 };
    expect(c.sampleBoards(['s3', 'uno'], (id) => boards[id as 's3'])).toMatchObject({ appliedMs: 45, requestedMs: 50, droppedMs: 5, measured: true, baseline: false, lagMs: null });
    expect(c.sampleBoards(['uno'], (id) => boards[id as 's3'])).toMatchObject({ measured: false, baseline: false });
  });

  it('reports the worst pin lag across boards, and null when no board reports one', () => {
    const c = new AppliedClock();
    const boards: Record<string, unknown> = {
      a: { requestedMs: 10, emulatedMs: 10, droppedMs: 0, lagMs: 20 },
      b: { requestedMs: 10, emulatedMs: 10, droppedMs: 0, lagMs: 70 },
      c: { requestedMs: 10, emulatedMs: 10, droppedMs: 0, lagMs: Number.NaN },
    };
    expect(c.sampleBoards(['a', 'b', 'c'], (id) => boards[id]).lagMs).toBe(70);
    expect(c.sampleBoards(['c'], (id) => boards[id]).lagMs).toBeNull();
  });

  it('reset forgets the baselines, so a rebuilt engine starts clean', () => {
    const c = new AppliedClock();
    c.sample('s3', { requestedMs: 100, emulatedMs: 80, droppedMs: 20 });
    c.reset();
    expect(c.sample('s3', { requestedMs: 40, emulatedMs: 32, droppedMs: 8 })).toMatchObject({ baseline: true });
  });
});
