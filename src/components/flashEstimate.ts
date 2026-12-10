/** What a source file is estimated to take, and what share of a board's flash that is. */
export const ESTIMATED_BYTES = (contentLength: number) => Math.max(1240, contentLength * 14);

/**
 * The percentage a flash estimate would fill, or null when the board has no flash capacity to speak of.
 * A capacity of zero used to divide into a real-looking "1.2 KB / 0 KB (99%)": a number for a board that either has no
 * flash figure or does not exist. Null means the footer says it cannot be computed and prints no percentage.
 */
export function flashPercent(estimatedBytes: number, flashKb: number): number | null {
  const capacity = flashKb * 1024;
  if (!(capacity > 0)) return null;
  return Math.min(99, Math.max(1, Math.round((estimatedBytes / capacity) * 100)));
}
