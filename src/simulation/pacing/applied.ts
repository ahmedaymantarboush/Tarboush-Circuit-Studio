// What a board ACTUALLY ran, as opposed to what the frame loop asked it for.
//
// A worker-backed board (esp32sim) answers step() in microseconds because it queues the advance, so the frame loop's
// own clock cannot tell a board that kept up from one that dropped a fifth of its time. The runner's counters can:
// it reports requestedMs, emulatedMs (applied) and droppedMs, cumulative since the worker started. This module turns
// those cumulative numbers into a per-frame delta so the speed readout can show the applied rate.
//
// A synchronous board (the source interpreter, AVR, STM32) has no counters and applies exactly what it is asked for;
// `measured: false` says so, and the caller keeps using the ask for those frames.

/** A runner's cumulative pacing counters. Field names are the runner's own (AsyncEsp32Runner.stats()). */
export interface PacingCounters {
  requestedMs: number;
  emulatedMs: number;
  droppedMs: number;
}

/** Pin lag (queued plus in flight emulated ms) when a runner reports it; null otherwise. Not part of the counter triple. */
export function readLagMs(c: unknown): number | null {
  const v = typeof c === 'object' && c !== null ? (c as Record<string, unknown>).lagMs : undefined;
  return typeof v === 'number' && Number.isFinite(v) && v >= 0 ? v : null;
}

export interface PacingFrameSample {
  /** Simulated ms this board applied since the previous sample. */
  appliedMs: number;
  /** Simulated ms this board was asked for since the previous sample. */
  requestedMs: number;
  /** Simulated ms this board threw away since the previous sample. */
  droppedMs: number;
  /** False when this board has no counters (a synchronous engine): the caller uses the ask instead. */
  measured: boolean;
  /** True on the first sight of a board and after its counters restart: there is no delta yet, so the ask is used. */
  baseline: boolean;
}

const isCounter = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v) && v >= 0;

/** A well-formed counter triple, or null. A runner that reports nonsense is not measured rather than measured wrong. */
export function readPacingCounters(c: unknown): PacingCounters | null {
  if (typeof c !== 'object' || c === null) return null;
  const o = c as Record<string, unknown>;
  if (!isCounter(o.requestedMs) || !isCounter(o.emulatedMs) || !isCounter(o.droppedMs)) return null;
  return { requestedMs: o.requestedMs, emulatedMs: o.emulatedMs, droppedMs: o.droppedMs };
}

/** Per-board deltas of a runner's cumulative counters, for the frame loop's speed meter. */
export class AppliedClock {
  private prev = new Map<string, PacingCounters>();

  /** One board's delta since the last call. Unknown or malformed counters read as not measured, never as zero applied. */
  sample(boardId: string, counters: unknown): PacingFrameSample {
    const c = readPacingCounters(counters);
    if (c === null) {
      this.prev.delete(boardId);
      return { appliedMs: 0, requestedMs: 0, droppedMs: 0, measured: false, baseline: false };
    }
    const p = this.prev.get(boardId);
    this.prev.set(boardId, c);
    // A board that restarted (counters lower than last time) has no delta to report: rebase and fall back for one frame.
    if (!p || c.emulatedMs < p.emulatedMs || c.requestedMs < p.requestedMs) {
      return { appliedMs: 0, requestedMs: 0, droppedMs: 0, measured: true, baseline: true };
    }
    return {
      appliedMs: c.emulatedMs - p.emulatedMs,
      requestedMs: c.requestedMs - p.requestedMs,
      droppedMs: Math.max(0, c.droppedMs - p.droppedMs),
      measured: true,
      baseline: false,
    };
  }

  /**
   * Every board at once. `appliedMs`, `requestedMs` and `droppedMs` are SUMS, for diagnostics only: boards run side by side on
   * one clock, so a sum is never a rate (two boards that each ran half their time sum to a full frame). The rate is built
   * from `boards`, one entry per board, and the readout takes the worst.
   *
   * Summed. `baseline` is true when no board produced a delta this frame (first frame after
   * start, or every board just restarted), so the caller can show the ask for that one frame instead of a false 0.
   */
  sampleBoards(boardIds: readonly string[], read: (boardId: string) => unknown): { appliedMs: number; requestedMs: number; droppedMs: number; measured: boolean; baseline: boolean; lagMs: number | null; boards: Array<{ id: string } & PacingFrameSample> } {
    const boards: Array<{ id: string } & PacingFrameSample> = [];
    let lagMs: number | null = null;
    let appliedMs = 0;
    let requestedMs = 0;
    let droppedMs = 0;
    let measured = false;
    let delta = false;
    for (const id of boardIds) {
      const raw = read(id);
      const s = this.sample(id, raw);
      boards.push({ id, ...s });
      if (!s.measured) continue;
      const lag = readLagMs(raw);
      if (lag !== null) lagMs = Math.max(lagMs ?? 0, lag); // the toolbar speaks for the worst board
      measured = true;
      if (s.baseline) continue;
      delta = true;
      appliedMs += s.appliedMs;
      requestedMs += s.requestedMs;
      droppedMs += s.droppedMs;
    }
    return { appliedMs, requestedMs, droppedMs, measured, baseline: measured && !delta, lagMs, boards };
  }

  reset(): void {
    this.prev.clear();
  }
}
