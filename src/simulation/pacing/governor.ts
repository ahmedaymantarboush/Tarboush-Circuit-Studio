// Frame pacing for the simulation: one object that keeps the time a frame could not advance, so a stall is repaid
// over the next frames instead of being lost for the rest of the run.
//
// advanceFrame (simSpeed.ts) is a pure function: it advances what fits in the frame budget and reports what it could
// not do as `debtMs`. Somebody has to hold that number between frames, which is this class. The debt is bounded by
// MAX_DEBT_MS, so a machine that is permanently slower than real time settles at a small fixed lag instead of
// spending every frame at the budget (the catch-up spiral the frame budget exists to prevent).
import { advanceFrame, type FrameResult } from '../simSpeed';

export interface GovernedFrame extends FrameResult {
  /** The debt handed to this frame (repaid from an earlier stall). */
  owedMs: number;
}

export class FrameGovernor {
  private owed = 0;

  /** One animation frame. Same contract as advanceFrame, plus debt carried from the frames before it. */
  frame(o: {
    speed: number;
    elapsedMs: number;
    step: (dtMs: number) => void;
    now: () => number;
    frameBudgetMs?: number;
    maxElapsedMs?: number;
  }): GovernedFrame {
    const owedMs = this.owed;
    const r = advanceFrame({ ...o, debtMs: owedMs });
    this.owed = r.debtMs;
    return { ...r, owedMs };
  }

  /** Simulated ms currently owed to the clock. */
  debtMs(): number {
    return this.owed;
  }

  /** Pause, stop, or a project rebuild: nothing is owed across it. */
  reset(): void {
    this.owed = 0;
  }
}
