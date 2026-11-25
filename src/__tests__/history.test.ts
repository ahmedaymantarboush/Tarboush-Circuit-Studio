import { describe, expect, it } from 'vitest';
import { HISTORY_LIMIT, pushHistory, type HistoryState } from '../canvas/history';

describe('pushHistory (one undo step per drag)', () => {
  it('adds the snapshot and clears redo', () => {
    const h: HistoryState<string> = { past: ['a'], future: ['z'] };
    expect(pushHistory(h, 'b')).toEqual({ past: ['a', 'b'], future: [] });
  });
  it('keeps at most HISTORY_LIMIT steps, dropping the oldest', () => {
    let h: HistoryState<number> = { past: [], future: [] };
    for (let i = 0; i < HISTORY_LIMIT + 10; i++) h = pushHistory(h, i);
    expect(h.past.length).toBe(HISTORY_LIMIT);
    expect(h.past[0]).toBe(10);
    expect(h.past.at(-1)).toBe(HISTORY_LIMIT + 9);
  });
  it('a drag = one begin + many unrecorded moves = exactly one undo step', () => {
    let h: HistoryState<{ x: number }> = { past: [], future: [] };
    let project = { x: 0 };
    h = pushHistory(h, project); // onBeginGesture
    for (let x = 1; x <= 50; x++) project = { x }; // moves are not recorded
    expect(h.past.length).toBe(1);
    expect(h.past[0]).toEqual({ x: 0 });
  });
  it('does not mutate the old state', () => {
    const h: HistoryState<string> = { past: ['a'], future: [] };
    pushHistory(h, 'b');
    expect(h.past).toEqual(['a']);
  });
});
