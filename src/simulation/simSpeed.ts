/**
 * Simulation speed control: pure logic, no React, no DOM.
 *
 * Speed is "simulated time per wall-clock time": 1 = real time, 0.001 = very slow motion, MAX_SPEED = as fast as
 * the machine can go. The number the user sees is MEASURED (SpeedMeter), never the number they asked for.
 *
 * "Measured" means applied, not requested: a worker-backed board (esp32sim) returns from step() in microseconds
 * because it queues the advance, so the time this module asks for is not the time the board ran. SpeedMeter takes
 * both numbers and reports the applied one, which is what a person watching a blink rate is actually seeing.
 */

export const SPEED_MIN = 0.001;
/** Highest finite speed on the slider; one step further is "max". */
export const SPEED_TOP_FINITE = 10;
export const MAX_SPEED = Infinity;
/** Slider positions 0..SLIDER_MAX-1 are log-spaced finite speeds; SLIDER_MAX itself is max. */
export const SLIDER_MAX = 401;
/** The old select offered 0.5, 1, 2 and 4: they stay valid presets. */
export const SPEED_PRESETS: readonly number[] = [0.001, 0.01, 0.1, 0.5, 1, 2, 4, 10, MAX_SPEED];

/** Largest simulated step handed to the engine at once: the solver is only accurate for small dt and the MCU cores cap their steps. */
export const MAX_CHUNK_MS = 20;
/** A frame that took longer than this (background tab) is treated as this long. */
export const MAX_ELAPSED_MS = 40;
/**
 * Most simulated time a frame may carry over when it could not finish inside the frame budget. One stall is repaid
 * over the next frames instead of being lost for the rest of the run; the cap keeps a machine that is permanently
 * too slow from chasing a debt it can never pay (that would spend every frame at the budget and starve the page).
 */
export const MAX_DEBT_MS = 50;
/** Wall time one frame may spend simulating before it yields so the page can paint and take input. */
export const FRAME_BUDGET_MS = 14;
const MAX_CHUNKS_PER_FRAME = 5000;

const DECADES = Math.log10(SPEED_TOP_FINITE / SPEED_MIN);

export function sliderToSpeed(pos: number): number {
  if (!Number.isFinite(pos)) return pos > 0 ? MAX_SPEED : SPEED_MIN;
  if (pos >= SLIDER_MAX) return MAX_SPEED;
  const p = Math.max(0, Math.round(pos));
  const raw = SPEED_MIN * 10 ** ((DECADES * p) / (SLIDER_MAX - 1));
  for (const preset of SPEED_PRESETS) {
    if (Number.isFinite(preset) && Math.abs(raw / preset - 1) < 0.015) return preset;
  }
  return Number(raw.toPrecision(3));
}

export function speedToSlider(speed: number): number {
  if (speed === MAX_SPEED) return SLIDER_MAX;
  if (!Number.isFinite(speed)) speed = 1;
  if (speed <= SPEED_MIN) return 0;
  if (speed >= SPEED_TOP_FINITE) return SLIDER_MAX - 1;
  return Math.round((Math.log10(speed / SPEED_MIN) / DECADES) * (SLIDER_MAX - 1));
}

export function formatSpeed(x: number): string {
  if (x === MAX_SPEED) return 'max';
  if (!Number.isFinite(x) || x < 0) return '?';
  if (x < SPEED_MIN * 0.95) return '<0.001x';
  if (x >= 10) return `${Math.round(x)}x`;
  return `${Number(x.toPrecision(2))}x`;
}

// describeSpeed lived here with its own 10 percent threshold. The toolbar's wording now comes from describePacing
// (pacing/verdict.ts), the same state the monitor panel uses, so there is one rule and it is not in this file.

export interface FrameResult {
  /** Simulated milliseconds actually advanced this frame. */
  simMs: number;
  /** Wall milliseconds spent inside step() calls. */
  wallMs: number;
  /** True when a finite-speed frame ran out of budget and could not advance all the simulated time it asked for. */
  truncated: boolean;
  /** Simulated milliseconds this frame asked for and could not advance, carried to the next frame (bounded by MAX_DEBT_MS). */
  debtMs: number;
}

/**
 * Advance the simulation for one animation frame.
 *  finite speed: elapsed x speed of simulated time, in chunks of at most MAX_CHUNK_MS. If the machine cannot do it inside
 *    the frame budget, the rest is dropped (no catch-up spiral) and `truncated` is set. The meter then shows the truth.
 *  max: keep stepping chunks until the frame budget is used, then yield.
 */
export function advanceFrame(o: {
  speed: number;
  elapsedMs: number;
  step: (dtMs: number) => void;
  now: () => number;
  frameBudgetMs?: number;
  maxElapsedMs?: number;
  /** Simulated time a previous frame could not advance (its FrameResult.debtMs). Repaid here if the budget allows. */
  debtMs?: number;
}): FrameResult {
  const budget = o.frameBudgetMs ?? FRAME_BUDGET_MS;
  const start = o.now();
  let simMs = 0;
  let truncated = false;
  const spent = () => o.now() - start;
  if (o.speed === MAX_SPEED) {
    let n = 0;
    do {
      o.step(MAX_CHUNK_MS);
      simMs += MAX_CHUNK_MS;
      n++;
    } while (spent() < budget && n < MAX_CHUNKS_PER_FRAME);
    // "As fast as it can go" has no clock to fall behind: there is nothing to carry.
    return { simMs, wallMs: spent(), truncated: false, debtMs: 0 };
  }
  const elapsed = Math.min(o.maxElapsedMs ?? MAX_ELAPSED_MS, o.elapsedMs);
  // A pause or a frame with no time in it advances nothing and clears the debt: the run restarts from now.
  if (!(elapsed > 0) || !(o.speed > 0)) return { simMs: 0, wallMs: 0, truncated: false, debtMs: 0 };
  const owed = Number.isFinite(o.debtMs) && (o.debtMs as number) > 0 ? Math.min(MAX_DEBT_MS, o.debtMs as number) : 0;
  let remaining = elapsed * o.speed + owed;
  let n = 0;
  while (remaining > 1e-12 && n < MAX_CHUNKS_PER_FRAME) {
    if (n > 0 && spent() >= budget) { truncated = true; break; }
    const dt = Math.min(MAX_CHUNK_MS, remaining);
    o.step(dt);
    simMs += dt;
    remaining -= dt;
    n++;
  }
  // Only time the budget refused is carried: a background-tab gap was clamped on purpose and is not a debt.
  const debtMs = truncated ? Math.min(MAX_DEBT_MS, Math.max(0, remaining)) : 0;
  return { simMs, wallMs: spent(), truncated, debtMs };
}

/**
 * Rolling measurement of simulated ms per wall ms over the last `windowMs` of wall time.
 *
 * Two numbers go in per frame: what the frame asked for (`simMs`) and what the boards actually applied
 * (`appliedMs`, from a worker-backed runner's own counters). `value()` reports the applied one, because that is the
 * rate a person sees on the board; `requested()` reports the ask, and the two are equal on a synchronous engine.
 * A frame that asks for 16.7 ms and applies 13 is a board running at 0.8x, and the readout must say 0.8x.
 */
export class SpeedMeter {
  private frames: Array<{ sim: number; applied: number; wall: number; boards?: Record<string, number> }> = [];
  /** Per-board applied ms over the window, when frames were recorded with recordBoards. */
  private sumBoards: Record<string, number> = {};
  private sumSim = 0;
  private sumApplied = 0;
  private sumWall = 0;
  /**
   * Two seconds by default: a worker-backed board applies simulated time in quanta of up to 100 ms (the runner's
   * queue cap), so a window shorter than a couple of seconds cannot resolve the rate to better than tens of percent.
   * Measured on a virtual clock, a 500 ms window reports 0.60x for a board running 0.50x and 0.20x for one running
   * 0.25x; at 2 s every case is within about one percent. The readout updates every 250 ms; this is how far back
   * each update looks.
   */
  constructor(private windowMs = 2000) {}
  /** @param appliedMs simulated ms the boards applied this frame; omit it on a synchronous engine, where the ask is the truth. */
  record(simMs: number, wallMs: number, appliedMs: number = simMs): void {
    this.push(simMs, wallMs, appliedMs);
  }
  /**
   * One frame with one applied figure PER BOARD. Boards run side by side on the same clock, so their applied times are
   * not added: two boards that each ran half their time ran at 0.5x, not 1x. The readout then speaks for the worst
   * board (a healthy board must not hide a starving one). Pass every board, every frame.
   */
  recordBoards(simMs: number, wallMs: number, appliedByBoard: Record<string, number>): void {
    const ids = Object.keys(appliedByBoard);
    if (ids.length === 0) return this.push(simMs, wallMs, simMs);
    const clean: Record<string, number> = {};
    for (const id of ids) clean[id] = Number.isFinite(appliedByBoard[id]) ? Math.max(0, appliedByBoard[id]) : Math.max(0, Number.isFinite(simMs) ? simMs : 0);
    this.push(simMs, wallMs, Math.min(...ids.map((id) => clean[id])), clean);
  }
  private push(simMs: number, wallMs: number, appliedMs: number, boards?: Record<string, number>): void {
    if (!(wallMs > 0)) return;
    const applied = Number.isFinite(appliedMs) ? Math.max(0, appliedMs) : Math.max(0, simMs);
    const sim = Number.isFinite(simMs) ? Math.max(0, simMs) : 0;
    this.frames.push({ sim, applied, wall: wallMs, boards });
    this.sumSim += sim;
    this.sumApplied += applied;
    this.sumWall += wallMs;
    if (boards) for (const id of Object.keys(boards)) this.sumBoards[id] = (this.sumBoards[id] ?? 0) + boards[id];
    while (this.frames.length > 1 && this.sumWall - this.frames[0].wall >= this.windowMs) {
      const f = this.frames.shift()!;
      this.sumSim -= f.sim;
      this.sumApplied -= f.applied;
      this.sumWall -= f.wall;
      if (f.boards) for (const id of Object.keys(f.boards)) this.sumBoards[id] -= f.boards[id];
    }
  }
  /** The least applied ms over the window among recorded boards, or the single-figure sum when no frame had boards. */
  private worstApplied(): number {
    const ids = Object.keys(this.sumBoards);
    return ids.length > 0 ? Math.max(0, Math.min(...ids.map((id) => this.sumBoards[id]))) : Math.max(0, this.sumApplied);
  }
  /** Applied simulated ms per wall ms: the rate the board actually ran at (the worst board's, with several). */
  value(): number | null {
    return this.sumWall > 0 ? this.worstApplied() / this.sumWall : null;
  }
  /** Requested simulated ms per wall ms: what the app asked for, which overstates the rate when a board drops time. */
  requested(): number | null {
    return this.sumWall > 0 ? Math.max(0, this.sumSim) / this.sumWall : null;
  }
  /** Applied share of what was requested over the window (1 = everything ran, 0.8 = a fifth was dropped). */
  appliedShare(): number | null {
    return this.sumSim > 0 ? this.worstApplied() / this.sumSim : null;
  }
  reset(): void {
    this.frames = [];
    this.sumSim = 0;
    this.sumApplied = 0;
    this.sumBoards = {};
    this.sumWall = 0;
  }
}
