import { describe, expect, it } from 'vitest';
import { insertWaypoint, labelPoint, removeWaypoint, snapPoint, wireHandles, wirePathD, nearestSegment } from '../canvas/wireRoute';

const A = { x: 0, y: 0 };
const B = { x: 200, y: 100 };

describe('wire path', () => {
  it('with no bends it is one smooth curve from pin to pin', () => {
    const d = wirePathD(A, B, []);
    expect(d.startsWith('M 0 0')).toBe(true);
    expect(d).toMatch(/C /);
    expect(d.trim().endsWith('200 100')).toBe(true);
  });
  it('passes through every bend point', () => {
    const d = wirePathD(A, B, [{ x: 50, y: 150 }, { x: 150, y: -40 }]);
    expect(d).toContain('50 150');
    expect(d).toContain('150 -40');
    expect(d.trim().endsWith('200 100')).toBe(true);
  });
  it('is a valid path when a pin and a bend sit on the same spot', () => {
    expect(wirePathD(A, B, [A])).not.toMatch(/NaN|Infinity/);
  });
});

describe('adding bends', () => {
  it('finds the segment closest to a point', () => {
    const wps = [{ x: 100, y: 0 }];
    expect(nearestSegment(A, B, wps, { x: 40, y: 2 }).segment).toBe(0);
    expect(nearestSegment(A, B, wps, { x: 150, y: 60 }).segment).toBe(1);
  });
  it('inserts the new bend in the right order and does not change the original list', () => {
    const wps = [{ x: 100, y: 0 }];
    const r = insertWaypoint(A, B, wps, { x: 150, y: 60 });
    expect(r.index).toBe(1);
    expect(r.waypoints).toEqual([{ x: 100, y: 0 }, { x: 150, y: 60 }]);
    expect(wps).toHaveLength(1);
  });
  it('first bend on a straight wire goes at index 0', () => {
    expect(insertWaypoint(A, B, [], { x: 90, y: 90 }).index).toBe(0);
  });
});

describe('editing bends', () => {
  it('removes one bend', () => {
    expect(removeWaypoint([{ x: 1, y: 1 }, { x: 2, y: 2 }], 0)).toEqual([{ x: 2, y: 2 }]);
  });
  it('snaps to the 10px grid only when asked', () => {
    expect(snapPoint({ x: 14.6, y: 26 }, true)).toEqual({ x: 10, y: 30 });
    expect(snapPoint({ x: 14.6, y: 26 }, false)).toEqual({ x: 15, y: 26 });
  });
  it('gives one handle per bend, plus one "add a bend" handle per segment', () => {
    const h = wireHandles(A, B, [{ x: 100, y: 0 }]);
    expect(h.bends).toEqual([{ x: 100, y: 0 }]);
    expect(h.mids).toHaveLength(2);
    expect(h.mids[0]).toEqual({ x: 50, y: 0 });
  });
  it('puts the voltage label on the middle of the wire', () => {
    expect(labelPoint(A, B, [])).toEqual({ x: 100, y: 50 });
    expect(labelPoint(A, B, [{ x: 100, y: 0 }])).toEqual({ x: 100, y: 0 });
  });
});
