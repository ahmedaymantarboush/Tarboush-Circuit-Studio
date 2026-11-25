import { describe, expect, it } from 'vitest';
import { normalizeTcsProject } from '../services/exportService';

const wire = (extra: Record<string, unknown>) => ({
  id: 'w1',
  from: { type: 'board', id: 'b1', pinId: 'a' },
  to: { type: 'board', id: 'b1', pinId: 'b' },
  ...extra,
});
const load = (wires: unknown[]) => normalizeTcsProject({ boards: [], wires });
const wp = (r: ReturnType<typeof load>) => (r.project.wires[0] as { waypoints?: { x: number; y: number }[] }).waypoints;

describe('wire waypoints are checked when a project loads', () => {
  it('keeps good waypoints unchanged', () => {
    const r = load([wire({ waypoints: [{ x: 10, y: 20 }, { x: 30.5, y: -4 }] })]);
    expect(wp(r)).toEqual([{ x: 10, y: 20 }, { x: 30.5, y: -4 }]);
    expect(r.diagnostics.filter((d) => /waypoint/i.test(d))).toHaveLength(0);
  });
  it('turns numeric strings into numbers', () => {
    expect(wp(load([wire({ waypoints: [{ x: '12', y: '7.5' }] })]))).toEqual([{ x: 12, y: 7.5 }]);
  });
  it('drops entries that are not finite numbers and says so', () => {
    const r = load([wire({ waypoints: [{ x: 1, y: 2 }, { x: NaN, y: 1 }, { x: 'abc', y: 1 }, null, 'x', { x: Infinity, y: 0 }, {}, { x: null, y: 3 }, { x: 5, y: 6 }] })]);
    expect(wp(r)).toEqual([{ x: 1, y: 2 }, { x: 5, y: 6 }]);
    expect(r.diagnostics.some((d) => /waypoint/i.test(d) && /w1/.test(d))).toBe(true);
  });
  it('keeps at most 64 per wire and says so', () => {
    const many = Array.from({ length: 100 }, (_, i) => ({ x: i, y: i }));
    const r = load([wire({ waypoints: many })]);
    expect(wp(r)).toHaveLength(64);
    expect(wp(r)![63]).toEqual({ x: 63, y: 63 });
    expect(r.diagnostics.some((d) => /64/.test(d))).toBe(true);
  });
  it('removes waypoints that are not a list, or end up empty', () => {
    expect(wp(load([wire({ waypoints: 'nope' })]))).toBeUndefined();
    expect(wp(load([wire({ waypoints: [null] })]))).toBeUndefined();
    expect(wp(load([wire({})]))).toBeUndefined();
  });
  it('keeps the rest of the wire and ignores non-object wires safely', () => {
    const r = load([wire({ color: '#f00', waypoints: [{ x: 1, y: 1 }] })]);
    expect(r.project.wires[0].color).toBe('#f00');
    expect(() => load([null, 5, wire({})])).not.toThrow();
  });
});
