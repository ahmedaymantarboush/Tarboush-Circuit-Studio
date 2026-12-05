// The frame loop's pacing step, in one place so the app and the tests cannot drift apart.
//
// This exists because of a review finding: the harness drove the real runner, the real meter and the real governor but
// re-implemented App's frame loop by hand, so it proved the meter reports applied time when someone hands it applied
// time, not that the app hands it applied time. Reverting App's line to the ask left every test green. Now App calls
// this function and the harness calls this function, so the wiring itself is under test.
import { SpeedMeter } from '../simSpeed';
import { AppliedClock } from './applied';
import { FrameGovernor, type GovernedFrame } from './governor';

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
}

export interface PacedFrame extends GovernedFrame {
  /** Simulated ms the boards actually applied this frame: what the meter was given. */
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
  const pacing = o.applied.sampleBoards(o.boardIds, o.readBoardPacing);
  const frame = o.governor.frame({
    speed: o.speed,
    elapsedMs: o.elapsedMs,
    step: o.step,
    now: o.now,
    frameBudgetMs: o.frameBudgetMs,
    maxElapsedMs: o.maxElapsedMs,
  });
  const appliedMs = pacing.measured && !pacing.baseline ? pacing.appliedMs : frame.simMs;
  o.meter.record(frame.simMs, Math.max(o.elapsedMs, frame.wallMs), appliedMs);
  return { ...frame, appliedMs };
}
