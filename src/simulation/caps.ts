/** Bounds for sizes a sketch controls. A sketch can pass any number (1e9, NaN, Infinity, negative); none of them may hang or exhaust the tab. */

/** Integer count clamped to 0..max; NaN becomes 0. */
export function capCount(v: unknown, max: number): number {
  const n = Number(v);
  if (Number.isNaN(n)) return 0;
  return Math.max(0, Math.min(max, Math.trunc(n)));
}

/** Milliseconds for a sleep: a non-finite value (NaN, Infinity) becomes 1 ms so the task still yields. */
export function cleanMs(v: number): number {
  return Number.isFinite(v) ? v : 1;
}
