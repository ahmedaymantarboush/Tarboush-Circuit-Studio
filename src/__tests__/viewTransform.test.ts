import { describe, expect, it } from 'vitest';
import { MAX_ZOOM, MIN_ZOOM, pinchView, screenToWorld, zoomAt, type View } from '../canvas/viewTransform';

const v: View = { zoom: 1, panX: 24, panY: 20 };

describe('viewTransform', () => {
  it('uses one zoom range everywhere', () => {
    expect(MIN_ZOOM).toBe(0.35);
    expect(MAX_ZOOM).toBe(2.4);
  });
  it('zoomAt keeps the world point under the cursor fixed', () => {
    const cx = 300, cy = 200;
    const before = screenToWorld(v, cx, cy);
    const next = zoomAt(v, 1.5, cx, cy);
    const after = screenToWorld(next, cx, cy);
    expect(after.x).toBeCloseTo(before.x, 9);
    expect(after.y).toBeCloseTo(before.y, 9);
    expect(next.zoom).toBeCloseTo(1.5, 9);
  });
  it('zoomAt clamps to the range and then still keeps the point fixed', () => {
    const before = screenToWorld(v, 100, 100);
    const big = zoomAt(v, 100, 100, 100);
    expect(big.zoom).toBe(MAX_ZOOM);
    const a = screenToWorld(big, 100, 100);
    expect(a.x).toBeCloseTo(before.x, 9);
    const small = zoomAt(v, 0.0001, 100, 100);
    expect(small.zoom).toBe(MIN_ZOOM);
  });
  it('zoomAt at the limit is a no-op (no drift)', () => {
    const atMax: View = { zoom: MAX_ZOOM, panX: 10, panY: 10 };
    expect(zoomAt(atMax, 1.2, 50, 50)).toEqual(atMax);
  });
  it('pinch: fingers spreading 2x doubles zoom around the midpoint', () => {
    const start = { view: v, dist: 100, midX: 200, midY: 150 };
    const before = screenToWorld(v, 200, 150);
    const next = pinchView(start, 200, 200, 150);
    expect(next.zoom).toBeCloseTo(2, 9);
    const after = screenToWorld(next, 200, 150);
    expect(after.x).toBeCloseTo(before.x, 9);
    expect(after.y).toBeCloseTo(before.y, 9);
  });
  it('pinch: moving both fingers together pans, keeping the same world point under the midpoint', () => {
    const start = { view: v, dist: 100, midX: 200, midY: 150 };
    const before = screenToWorld(v, 200, 150);
    const next = pinchView(start, 100, 260, 190);
    expect(next.zoom).toBeCloseTo(1, 9);
    const after = screenToWorld(next, 260, 190);
    expect(after.x).toBeCloseTo(before.x, 9);
    expect(after.y).toBeCloseTo(before.y, 9);
  });
  it('pinch: ignores a zero start distance', () => {
    const next = pinchView({ view: v, dist: 0, midX: 0, midY: 0 }, 50, 0, 0);
    expect(Number.isFinite(next.zoom)).toBe(true);
  });
});
