/** Wire shape helpers: a wire runs pin to pin and can have any number of bend points ("waypoints") that the user drags freely. */
export interface Pt { x: number; y: number }

const r2 = (n: number) => Math.round(n * 100) / 100;
const num = (n: number) => (Number.isFinite(n) ? r2(n) : 0);

/** SVG path for a wire. No bends: one smooth S curve. With bends: a smooth curve that passes through every bend. */
export function wirePathD(p1: Pt, p2: Pt, waypoints: Pt[]): string {
  if (waypoints.length === 0) {
    const mx = (p1.x + p2.x) / 2;
    return `M ${num(p1.x)} ${num(p1.y)} C ${num(mx)} ${num(p1.y)}, ${num(mx)} ${num(p2.y)}, ${num(p2.x)} ${num(p2.y)}`;
  }
  const pts = [p1, ...waypoints, p2];
  const k = 1 / 6; // Catmull-Rom tension: smooth, no overshoot loops
  let d = `M ${num(p1.x)} ${num(p1.y)}`;
  for (let i = 0; i < pts.length - 1; i++) {
    const a = pts[Math.max(0, i - 1)];
    const b = pts[i];
    const c = pts[i + 1];
    const e = pts[Math.min(pts.length - 1, i + 2)];
    const c1 = { x: b.x + (c.x - a.x) * k, y: b.y + (c.y - a.y) * k };
    const c2 = { x: c.x - (e.x - b.x) * k, y: c.y - (e.y - b.y) * k };
    d += ` C ${num(c1.x)} ${num(c1.y)}, ${num(c2.x)} ${num(c2.y)}, ${num(c.x)} ${num(c.y)}`;
  }
  return d;
}

function distToSegment(p: Pt, a: Pt, b: Pt): number {
  const vx = b.x - a.x, vy = b.y - a.y;
  const len2 = vx * vx + vy * vy;
  const t = len2 === 0 ? 0 : Math.max(0, Math.min(1, ((p.x - a.x) * vx + (p.y - a.y) * vy) / len2));
  return Math.hypot(p.x - (a.x + t * vx), p.y - (a.y + t * vy));
}

/** Which straight piece between pin/bend points is closest to p (0 = first piece). */
export function nearestSegment(p1: Pt, p2: Pt, waypoints: Pt[], p: Pt): { segment: number; distance: number } {
  const pts = [p1, ...waypoints, p2];
  let best = { segment: 0, distance: Infinity };
  for (let i = 0; i < pts.length - 1; i++) {
    const d = distToSegment(p, pts[i], pts[i + 1]);
    if (d < best.distance) best = { segment: i, distance: d };
  }
  return best;
}

/** New bend at p, put in the right place along the wire. Returns the new list and the index of the new bend. */
export function insertWaypoint(p1: Pt, p2: Pt, waypoints: Pt[], p: Pt): { waypoints: Pt[]; index: number } {
  const { segment } = nearestSegment(p1, p2, waypoints, p);
  const next = waypoints.slice();
  next.splice(segment, 0, { x: p.x, y: p.y });
  return { waypoints: next, index: segment };
}

export function removeWaypoint(waypoints: Pt[], index: number): Pt[] {
  return waypoints.filter((_, i) => i !== index);
}

export function snapPoint(p: Pt, snap: boolean, grid = 10): Pt {
  return snap ? { x: Math.round(p.x / grid) * grid, y: Math.round(p.y / grid) * grid } : { x: Math.round(p.x), y: Math.round(p.y) };
}

/** Handles shown on a selected wire: the bends themselves, and a midpoint on each piece for adding a new bend. */
export function wireHandles(p1: Pt, p2: Pt, waypoints: Pt[]): { bends: Pt[]; mids: Pt[] } {
  const pts = [p1, ...waypoints, p2];
  const mids: Pt[] = [];
  for (let i = 0; i < pts.length - 1; i++) mids.push({ x: (pts[i].x + pts[i + 1].x) / 2, y: (pts[i].y + pts[i + 1].y) / 2 });
  return { bends: waypoints.map((w) => ({ ...w })), mids };
}

/** Where the voltage tag sits: the middle bend, or the middle of the wire when there are none. */
export function labelPoint(p1: Pt, p2: Pt, waypoints: Pt[]): Pt {
  if (waypoints.length === 0) return { x: (p1.x + p2.x) / 2, y: (p1.y + p2.y) / 2 };
  if (waypoints.length % 2 === 1) return { ...waypoints[(waypoints.length - 1) / 2] };
  const a = waypoints[waypoints.length / 2 - 1], b = waypoints[waypoints.length / 2];
  return { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
}
