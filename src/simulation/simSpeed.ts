/**
 * Simulation speed control: pure logic, no React, no DOM.
 *
 * Speed is "simulated time per wall-clock time": 1 = real time, 0.001 = very slow motion, MAX_SPEED = as fast as
 * the machine can go. The number the user sees is MEASURED (SpeedMeter), never the number they asked for.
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

/** `say` turns a message key into text so the UI can show it in its language; without it the English wording is used. */
export type SpeedSay = (key: 'spPaused' | 'spStarting' | 'spRunning' | 'spRunningMax' | 'spRunningTarget' | 'spLimit' | 'spAhead', ...v: string[]) => string;
const EN_SAY: SpeedSay = (k, ...v) => ({ spPaused: 'paused', spStarting: 'starting', spRunning: `running ${v[0]}`, spRunningMax: `running ${v[0]} (max)`, spRunningTarget: `running ${v[0]} (target ${v[1]}, ${v[2]})`, spLimit: 'machine limit', spAhead: 'ahead of target' })[k];
export function describeSpeed(o: { running: boolean; target: number; achieved: number | null }, say: SpeedSay = EN_SAY): string {
  if (!o.running) return say('spPaused');
  if (o.achieved === null) return say('spStarting');
  if (o.target === MAX_SPEED) return say('spRunningMax', formatSpeed(o.achieved));
  if (Math.abs(o.achieved / o.target - 1) <= 0.1) return say('spRunning', formatSpeed(o.achieved));
  return say('spRunningTarget', formatSpeed(o.achieved), formatSpeed(o.target), say(o.achieved < o.target ? 'spLimit' : 'spAhead'));
}

export interface FrameResult {
  /** Simulated milliseconds actually advanced this frame. */
  simMs: number;
  /** Wall milliseconds spent inside step() calls. */
  wallMs: number;
  /** True when a finite-speed frame ran out of budget and dropped the remaining simulated time. */
  truncated: boolean;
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
    return { simMs, wallMs: spent(), truncated: false };
  }
  const elapsed = Math.min(o.maxElapsedMs ?? MAX_ELAPSED_MS, o.elapsedMs);
  if (!(elapsed > 0) || !(o.speed > 0)) return { simMs: 0, wallMs: 0, truncated: false };
  let remaining = elapsed * o.speed;
  let n = 0;
  while (remaining > 1e-12 && n < MAX_CHUNKS_PER_FRAME) {
    if (n > 0 && spent() >= budget) { truncated = true; break; }
    const dt = Math.min(MAX_CHUNK_MS, remaining);
    o.step(dt);
    simMs += dt;
    remaining -= dt;
    n++;
  }
  return { simMs, wallMs: spent(), truncated };
}

/** Rolling measurement of simulated ms per wall ms over the last `windowMs` of wall time. */
export class SpeedMeter {
  private frames: Array<{ sim: number; wall: number }> = [];
  private sumSim = 0;
  private sumWall = 0;
  constructor(private windowMs = 500) {}
  record(simMs: number, wallMs: number): void {
    if (!(wallMs > 0)) return;
    this.frames.push({ sim: simMs, wall: wallMs });
    this.sumSim += simMs;
    this.sumWall += wallMs;
    while (this.frames.length > 1 && this.sumWall - this.frames[0].wall >= this.windowMs) {
      const f = this.frames.shift()!;
      this.sumSim -= f.sim;
      this.sumWall -= f.wall;
    }
  }
  value(): number | null {
    return this.sumWall > 0 ? Math.max(0, this.sumSim) / this.sumWall : null;
  }
  reset(): void {
    this.frames = [];
    this.sumSim = 0;
    this.sumWall = 0;
  }
}
