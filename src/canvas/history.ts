export interface HistoryState<T> {
  past: T[];
  future: T[];
}

/** Matches the editor's existing undo depth (the last 24 plus the new one). */
export const HISTORY_LIMIT = 25;

/** Record `snapshot` as one undo step and clear redo. Pure. */
export function pushHistory<T>(h: HistoryState<T>, snapshot: T): HistoryState<T> {
  return { past: [...h.past.slice(-(HISTORY_LIMIT - 1)), snapshot], future: [] };
}
