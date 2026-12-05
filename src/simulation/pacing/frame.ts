// The frame loop's pacing step, in one place so the app and the tests cannot drift apart.
//
// This exists because of a review finding: the harness drove the real runner, the real meter and the real governor but
// re-implemented App's frame loop by hand, so it proved the meter reports applied time when someone hands it applied
// time, not that the app hands it applied time. Reverting App's line to the ask left every test green. Now App calls
// this function and the harness calls this function, so the wiring itself is under test.
import { SpeedMeter } from '../simSpeed';
import { AppliedClock } from './applied';
import { FrameGovernor, type GovernedFrame } from './governor';
import type { PacingSnapshot } from './verdict';

export interface FramePacingParts {
  /** The readout's rolling meter; it is fed here, never by the caller. */
  meter: SpeedMeter;
  /** Holds the time a frame could not advance between frames. */
  governor: FrameGovernor;
  /** Per-board deltas of each runner's cumulative counters. */
  applied: AppliedClock;
  /** Every board in the project, in the order the engine reports them. */
  boardIds: readonly string[];
  /** A board's cumulative pacing counters, or null/undefined for a synchronous board. */
  readBoardPacing: (boardId: string) => unknown;
  /** The speed the user asked for (1 = real time, Infinity = as fast as the machine goes). */
  speed: number;
  /** Wall ms since the previous frame. */
  elapsedMs: number;
  step: (dtMs: number) => void;
  now: () => number;
  frameBudgetMs?: number;
  maxElapsedMs?: number;
  /**
   * Receives the frame's aggregate snapshot (the worst board, for the toolbar) and each board's own. App hands each board
   * its own, so a panel judges the board it is printed under; the aggregate is also on the return value for the toolbar.
   */
  publishPacing?: (snapshot: PacingSnapshot, boards: Record<string, PacingSnapshot>) => void;
}

export interface PacedFrame extends GovernedFrame {
  /** What both surfaces judge: the toolbar and every board's monitor panel. Windowed, measured, one object. */
  pacing: PacingSnapshot;
  /** Simulated ms the worst board applied this frame: what the meter was given as the frame's figure. */
  appliedMs: number;
}

/**
 * Advance one animation frame and record what it did.
 *
 * The meter gets three numbers: what the frame asked for, the wall time between frames, and what the boards applied.
 * The third is the whole point. A worker-backed board answers step() in microseconds because it queues the advance, so
 * the ask alone reports 1.00x while the board runs at 0.79x; a synchronous board has no counters and applies exactly
 * what it is asked for, and the first frame after a start or a restart has no delta yet, so both of those fall back to
 * the ask. Removing that fallback distinction is the mutation the tests below are built to catch.
 */
export function paceFrame(o: FramePacingParts): PacedFrame {
  const sampled = o.applied.sampleBoards(o.boardIds, o.readBoardPacing);
  const frame = o.governor.frame({
    speed: o.speed,
    elapsedMs: o.elapsedMs,
    step: o.step,
    now: o.now,
    frameBudgetMs: o.frameBudgetMs,
    maxElapsedMs: o.maxElapsedMs,
  });
  // One applied figure per board, never their sum: boards share the clock, so two that each ran half their time ran at 0.5x.
  // A board with no counters (synchronous) or no delta yet (first frame, restart) applied exactly what it was asked for.
  const byBoard: Record<string, number> = {};
  for (const b of sampled.boards) byBoard[b.id] = b.measured && !b.baseline ? b.appliedMs : frame.simMs;
  o.meter.recordBoards(frame.simMs, Math.max(o.elapsedMs, frame.wallMs), byBoard);
  const appliedMs = Object.keys(byBoard).length > 0 ? Math.min(...Object.values(byBoard)) : frame.simMs;
  // Windowed like the rate (the meter's 2 s), so a stall that was repaid stops reading as a fault; the runner's own
  // dropped share is cumulative since the worker started and would keep a recovered board "falling behind" for minutes.
  const share = o.meter.appliedShare();
  const snapshot: PacingSnapshot = {
    running: true,
    target: o.speed,
    applied: o.meter.value(),
    shareBasis: 'recent',
    droppedShare: share === null ? null : Math.min(1, Math.max(0, 1 - share)),
    lagMs: sampled.measured ? sampled.lagMs : null,
  };
  // Each board's own windowed figures for its own panel: workers are independent, so a starving board does not slow a
  // healthy one and the sentence under the healthy board must not say it is dropping. The toolbar keeps the worst.
  const boards: Record<string, PacingSnapshot> = {};
  for (const b of sampled.boards) {
    const bs = o.meter.boardAppliedShare(b.id);
    boards[b.id] = {
      ...snapshot,
      applied: o.meter.boardValue(b.id),
      droppedShare: bs === null ? null : Math.min(1, Math.max(0, 1 - bs)),
    };
  }
  o.publishPacing?.(snapshot, boards);
  return { ...frame, appliedMs, pacing: snapshot };
}
