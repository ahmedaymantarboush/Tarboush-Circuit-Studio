// LEDC (LED PWM controller) pad edges: cycle-stamped rising/falling edges for a PWM pin,
// derived from the timer and channel configuration exactly as the ESP32-S3 TRM chapter 35
// (LED PWM Controller) states it, with integer carry so phase never drifts across windows.
// Written from the TRM and the ESP-IDF LEDC API docs only (docs/ledgers/sources.json); no
// simulator project code was opened, copied or translated. Accuracy label: generic-model.
//
// TRM facts used (chapter 35, ESP32-S3 TRM v1.8):
//  - Timer: one clock source (APB_CLK 80 MHz, RC_FAST_CLK 17.5 MHz or XTAL_CLK 40 MHz,
//    35.3.2.1), a fractional divider LEDC_CLK_DIV = A + B/256 (A = 10 msbs, B = 8 lsbs of
//    LEDC_CLK_DIV_TIMERx, 35.3.2.2) and a counter of LEDC_TIMERx_DUTY_RES bits (max 14 on
//    S3, 35.3.2.3). PWM period = divider * 2^res source clocks (f_PWM formula, 35.3.2.3).
//  - Channel: output goes high when the counter reaches Hpointn (LEDC_HPOINT_CHn) and low
//    when it reaches Lpointn = LEDC_HPOINT_CHn + LEDC_DUTY_CHn[18:4]; both are sampled on
//    every counter overflow (35.3.3). A reconfiguration takes effect on the next overflow
//    after LEDC_PARA_UP_CHn / LEDC_TIMERx_PARA_UP (35.3.2.2, 35.3.3). Duty fading moves
//    Lpointn in steps, each step landing on a counter overflow (35.3.4).
//  - Duty 0 is a steady low and duty 2^res a steady high (ESP-IDF LEDC docs: the duty range
//    is 0..2^duty_resolution). LEDC_SIG_OUT_EN_CHn = 0 holds the pad at LEDC_IDLE_LV_CHn.
//
// Two stated modelling limits, both from what the sources do not pin down:
//  - With B nonzero the hardware alternates between A and A+1 source clocks per count,
//    "evenly distributed" (35.3.2.2), without giving the distribution's phase, so counts sit
//    at the exact average interval (carry keeps the average exact long-run); a real count can
//    be up to one source clock early or late.
//  - The esp32sim engine reports a channel's effective frequency and duty as a snapshot, not
//    the register-write cycle, so a change observed after a run window is applied at the first
//    period boundary at or after the window's end (the TRM lands updates on overflow anyway).
import { ratAdd, ratCmp, ratFloorDiv, ratFloorToNumber, ratFromF64, ratFromInt, ratMul, ratNorm, type Rational } from './rational';

export interface LedcTimerConfig {
  /** LEDC_CLKx source frequency in Hz: 80e6 (APB_CLK), 17.5e6 (RC_FAST_CLK) or 40e6 (XTAL_CLK) on ESP32-S3. */
  clockSourceHz: number;
  /** Raw LEDC_CLK_DIV_TIMERx field: (A << 8) | B, divider = A + B/256 (TRM 35.3.2.2). 0 is invalid. */
  dividerFixed8: number;
  /** LEDC_TIMERx_DUTY_RES: counter width in bits (1..14 on ESP32-S3 hardware). */
  resolutionBits: number;
}

export interface LedcChannelConfig {
  /** LEDC_DUTY_CHn[18:4]: high time in timer counts. 0 = steady low, >= 2^res = steady high. */
  dutyCounts: number;
  /** LEDC_HPOINT_CHn: counter value where the output rises (phase). */
  hpointCounts: number;
  /** LEDC_SIG_OUT_EN_CHn. */
  outputEnable: boolean;
  /** LEDC_IDLE_LV_CHn: level held while outputEnable is false. Default low. */
  idleLevel?: boolean;
}

export interface LedcPadEdge { cycle: number; level: 0 | 1 }

/** A pad edge tagged with its GPIO number, as the runner hands it to edge consumers. */
export interface PwmPadEdge extends LedcPadEdge { pin: number }

export interface LedcWindow {
  edges: LedcPadEdge[];
  /** Level at the window's first and last cycle, so an edge consumer knows the starting level. */
  startLevel: boolean;
  endLevel: boolean;
  /** Edges not emitted because maxEdges cut the window short (arithmetic count, not a walk). */
  dropped: number;
  /** True whenever dropped > 0: a truncated edge list is always loud, never silent. */
  capped: boolean;
}

/** Everything the waveform walk needs, in guest cycles. Built from registers or an engine snapshot. */
interface ActiveConfig {
  /** Guest cycles per timer count (exact rational average; carry keeps it exact long-run). */
  cyclesPerCount: Rational;
  /** Timer counts per period: 2^resolutionBits. */
  countsPerPeriod: number;
  dutyCounts: number;
  hpointCounts: number;
  outputEnable: boolean;
  idleLevel: boolean;
}

/** Comparator events of one period, in counter order. A comparison against a value at or beyond
    2^res never fires: the counter never reaches it (TRM 35.3.3, counter range 0..2^res-1). */
function periodEvents(c: ActiveConfig): Array<{ pos: number; level: 0 | 1 }> {
  if (!c.outputEnable || c.dutyCounts <= 0 || c.dutyCounts >= c.countsPerPeriod) return [];
  const ev: Array<{ pos: number; level: 0 | 1 }> = [];
  if (c.hpointCounts < c.countsPerPeriod) ev.push({ pos: c.hpointCounts, level: 1 });
  const lpoint = c.hpointCounts + c.dutyCounts;
  if (lpoint < c.countsPerPeriod) ev.push({ pos: lpoint, level: 0 });
  return ev;
}

/** Level a config holds without any edges, or undefined when it is a real waveform. */
function steadyLevel(c: ActiveConfig): boolean | undefined {
  if (!c.outputEnable) return c.idleLevel;
  if (c.dutyCounts <= 0) return false;
  if (c.dutyCounts >= c.countsPerPeriod && c.hpointCounts === 0) return true;
  return undefined;
}

/**
 * One LEDC channel's pad waveform in guest cycles. The period anchor is an exact rational kept
 * across windows, so chunked observation cannot drift the phase. The time base is the board's
 * single CPU frequency (the engine's hz), what "guest cycles" means across this bridge.
 */
export class LedcChannelEdges {
  private readonly guestHz: number;
  private active: ActiveConfig | null = null;
  private pending: { cfg: ActiveConfig; atCycle: number } | null = null;
  /** Guest-cycle instant the current period began (counter == 0), exact. */
  private periodStart: Rational;
  private level = false;

  constructor(guestHz: number, startCycle = 0) {
    if (!Number.isFinite(guestHz) || guestHz <= 0) throw new Error('LedcChannelEdges needs a positive guest frequency');
    this.guestHz = guestHz;
    this.periodStart = ratFromInt(startCycle);
  }

  /** Guest cycles per timer count from timer registers: guestHz * (256A + B) / (clockSourceHz * 256). */
  private cyclesPerCount(t: LedcTimerConfig): Rational {
    if (!Number.isInteger(t.dividerFixed8) || t.dividerFixed8 < 1 || t.dividerFixed8 > 0x3ffff) {
      throw new Error('LEDC divider field out of range (1..0x3FFFF)');
    }
    if (!Number.isInteger(t.resolutionBits) || t.resolutionBits < 1 || t.resolutionBits > 20) {
      throw new Error('LEDC duty resolution out of range (1..20 bits; S3 hardware is 1..14)');
    }
    if (!Number.isFinite(t.clockSourceHz) || t.clockSourceHz <= 0) throw new Error('LEDC clock source must be positive');
    const src = ratFromF64(t.clockSourceHz);
    return ratNorm({ n: BigInt(Math.round(this.guestHz)) * BigInt(t.dividerFixed8) * src.d, d: src.n * 256n });
  }

  /** Register-shaped configuration (TRM chapter 35). Takes effect at the first period boundary
      at or after atCycle, exactly like a reconfiguration latched by LEDC_PARA_UP_CHn /
      LEDC_TIMERx_PARA_UP on the next counter overflow. The first configuration starts a fresh
      period at atCycle. */
  configure(timer: LedcTimerConfig, channel: LedcChannelConfig, atCycle: number): void {
    this.configureDerived({
      cyclesPerCount: this.cyclesPerCount(timer),
      countsPerPeriod: 2 ** timer.resolutionBits,
      dutyCounts: channel.dutyCounts,
      hpointCounts: channel.hpointCounts,
      outputEnable: channel.outputEnable,
      idleLevel: !!channel.idleLevel,
    }, atCycle);
  }

  /** Snapshot-shaped configuration from the engine's effective PWM state: hz (f64) and duty
      0..65535. Modelled as a 65535-count period with hpoint 0: the engine already folded the
      real timer registers into hz, so period and high time match exactly, but the hardware
      phase (hpoint) is unobservable here and rises sit at the period start. A duty change
      between snapshots lands on a period boundary, which is also how hardware duty fading
      steps land (TRM 35.3.4), so a fading channel stays boundary-aligned. */
  configureSnapshot(pwm: { hz: number; duty: number }, atCycle: number): void {
    if (!Number.isFinite(pwm.hz) || pwm.hz <= 0) throw new Error('PWM snapshot frequency must be positive');
    const duty = Math.max(0, Math.min(65535, Math.round(pwm.duty)));
    const hz = ratFromF64(pwm.hz);
    const cyclesPerCount = ratNorm({ n: BigInt(Math.round(this.guestHz)) * hz.d, d: hz.n * 65535n });
    this.configureDerived({
      cyclesPerCount,
      countsPerPeriod: 65535,
      dutyCounts: duty,
      hpointCounts: 0,
      outputEnable: true,
      idleLevel: false,
    }, atCycle);
  }

  /** Take the channel's edges off (PWM left the pin): steady idle level at the next boundary. */
  configureOff(atCycle: number, idleLevel = false): void {
    const base = this.active ?? {
      cyclesPerCount: ratFromInt(1), countsPerPeriod: 2, dutyCounts: 0, hpointCounts: 0, outputEnable: false, idleLevel,
    };
    this.configureDerived({ ...base, outputEnable: false, idleLevel }, atCycle);
  }

  private configureDerived(cfg: ActiveConfig, atCycle: number): void {
    if (!this.active) {
      this.active = cfg;
      this.periodStart = ratFromInt(atCycle);
      this.level = steadyLevel(cfg) ?? false;
      return;
    }
    this.pending = { cfg, atCycle };
  }

  private periodRat(): Rational {
    const a = this.active!;
    return ratMul(a.cyclesPerCount, ratFromInt(a.countsPerPeriod));
  }

  /** Whole periods in (from, to]: how far the anchor can skip. Exact floor division. */
  private periodsUpTo(from: Rational, to: Rational, P: Rational): bigint {
    const dn = to.n * from.d - from.n * to.d;
    const dd = to.d * from.d;
    if (dn <= 0n) return 0n;
    return ratFloorDiv({ n: dn * P.d, d: dd * P.n });
  }

  /** First period boundary at or after an integer cycle. */
  private boundaryAtOrAfter(cycle: number): Rational {
    const c = ratFromInt(cycle);
    if (ratCmp(this.periodStart, c) >= 0) return this.periodStart;
    const P = this.periodRat();
    let k = this.periodsUpTo(this.periodStart, c, P);
    let b = ratAdd(this.periodStart, ratMul(P, { n: k, d: 1n }));
    while (ratCmp(b, c) < 0) { k += 1n; b = ratAdd(this.periodStart, ratMul(P, { n: k, d: 1n })); }
    return b;
  }

  /** Apply the pending config if the current anchor is at or past its boundary. */
  private applyPendingDue(): void {
    const p = this.pending;
    if (p && ratCmp(this.periodStart, ratFromInt(p.atCycle)) >= 0) {
      this.active = p.cfg;
      this.pending = null;
    }
  }

  /** Advance the anchor to the last period boundary <= cycle (applying a due pending config on
      the way) and set `level` to the level at `cycle`. Arithmetic skip, never a per-period loop. */
  private seek(cycle: number): void {
    if (!this.active) return;
    const c = ratFromInt(cycle);
    if (ratCmp(this.periodStart, c) > 0) return; // anchor ahead of the point: the channel starts later
    if (this.pending) {
      const b = this.boundaryAtOrAfter(this.pending.atCycle);
      if (ratCmp(b, c) <= 0) {
        this.periodStart = b;
        this.applyPendingDue();
      }
    }
    const P = this.periodRat();
    const k = this.periodsUpTo(this.periodStart, c, P);
    if (k > 0n) this.periodStart = ratAdd(this.periodStart, ratMul(P, { n: k, d: 1n }));
    this.level = this.levelBefore(cycle);
  }

  /** Level at an integer cycle under the active config and the current anchor, including an
      event that fires exactly at that cycle. */
  levelAt(cycle: number): boolean {
    return this.levelAtCounts(cycle, false);
  }

  /** Level strictly before an integer cycle: an event firing exactly at `cycle` is excluded.
      Window baselines use this so an edge at the window's first cycle is still emitted. */
  private levelBefore(cycle: number): boolean {
    return this.levelAtCounts(cycle, true);
  }

  private levelAtCounts(cycle: number, strictBefore: boolean): boolean {
    const a = this.active;
    if (!a) return false;
    const s = steadyLevel(a);
    if (s !== undefined) return s;
    const c = ratFromInt(cycle);
    if (ratCmp(c, this.periodStart) < 0) return this.level;
    // Timer counts into the period at (or strictly before) the cycle.
    const dn = c.n * this.periodStart.d - this.periodStart.n * c.d;
    const dd = c.d * this.periodStart.d;
    const x: Rational = { n: dn * a.cyclesPerCount.d, d: dd * a.cyclesPerCount.n };
    let counts = ratFloorDiv(x);
    if (strictBefore && ratCmp(x, { n: counts, d: 1n }) === 0) counts -= 1n;
    const lpoint = a.hpointCounts + a.dutyCounts;
    if (counts < BigInt(a.hpointCounts)) return false;
    if (lpoint >= a.countsPerPeriod) return true; // the fall comparator never fires: high to the period end
    return counts < BigInt(lpoint);
  }

  /**
   * Edges in [startCycle, endCycle). `maxEdges` caps the list; when the cap cuts the window
   * short, `dropped` counts what was not emitted and `capped` is true: loud, never silent.
   */
  window(startCycle: number, endCycle: number, maxEdges: number): LedcWindow {
    if (!this.active || !Number.isSafeInteger(startCycle) || !Number.isSafeInteger(endCycle) || endCycle <= startCycle) {
      return { edges: [], startLevel: this.level, endLevel: this.level, dropped: 0, capped: false };
    }
    const startLevel = this.levelBefore(startCycle); // baseline: edges at startCycle itself are included
    const edges: LedcPadEdge[] = [];
    let dropped = 0;
    let capped = false;
    this.seek(startCycle);
    const end = ratFromInt(endCycle);
    let guard = 0;
    while (ratCmp(this.periodStart, end) < 0) {
      this.applyPendingDue();
      const a = this.active!;
      const P = this.periodRat();
      const evs = periodEvents(a);
      if (evs.length === 0) {
        // Steady period(s): skip arithmetically, there is nothing to emit under this config.
        const stop = this.pending ? this.boundaryAtOrAfter(this.pending.atCycle) : end;
        const target = ratCmp(stop, end) < 0 ? stop : end;
        const k = this.periodsUpTo(this.periodStart, target, P);
        if (k > 0n) this.periodStart = ratAdd(this.periodStart, ratMul(P, { n: k, d: 1n }));
        else this.periodStart = ratAdd(this.periodStart, P); // boundary just past target: advance one period
        if (ratCmp(this.periodStart, end) >= 0) break;
        continue;
      }
      for (const ev of evs) {
        const at = ratFloorToNumber(ratAdd(this.periodStart, ratMul(a.cyclesPerCount, ratFromInt(ev.pos))));
        if (ev.level === (this.level ? 1 : 0)) { this.level = ev.level === 1; continue; } // no change, no edge
        this.level = ev.level === 1;
        if (at < startCycle || at >= endCycle) continue;
        if (edges.length >= maxEdges) { capped = true; break; }
        edges.push({ cycle: at, level: ev.level });
      }
      if (capped) {
        dropped = this.countRemaining(endCycle);
        break;
      }
      this.periodStart = ratAdd(this.periodStart, P);
      if (++guard > 1_000_000) { // a pathological window/config: stop rather than spin, and say so
        capped = true;
        dropped = this.countRemaining(endCycle);
        break;
      }
    }
    this.seek(endCycle);
    return { edges, startLevel, endLevel: this.levelBefore(endCycle), dropped, capped };
  }

  /** Advance over [startCycle, endCycle) without emitting edges; returns an upper bound on how
      many a window() call would have emitted. Used when a frame budget is spent: the phase and
      level still advance, and the unemitted edges are counted, never silently dropped. */
  skipWindow(startCycle: number, endCycle: number): number {
    if (!this.active || !Number.isSafeInteger(startCycle) || !Number.isSafeInteger(endCycle) || endCycle <= startCycle) return 0;
    this.seek(startCycle);
    const n = this.countRemaining(endCycle);
    this.seek(endCycle);
    return n;
  }

  /** Count of the edges a capped window did not emit, computed arithmetically (never a walk).
      Over-counts for a high-tail config whose rise does not toggle (high into the period end):
      over-reporting loss is the safe direction. */
  private countRemaining(endCycle: number): number {
    if (!this.active) return 0;
    const end = ratFromInt(endCycle);
    let total = 0n;
    const spans: Array<{ cfg: ActiveConfig; from: Rational }> = [{ cfg: this.active, from: this.periodStart }];
    if (this.pending) {
      const b = this.boundaryAtOrAfter(this.pending.atCycle);
      if (ratCmp(b, end) < 0 && ratCmp(b, this.periodStart) >= 0) spans.push({ cfg: this.pending.cfg, from: b });
    }
    for (let i = 0; i < spans.length; i++) {
      const from = spans[i].from;
      const to = i + 1 < spans.length ? spans[i + 1].from : end;
      if (ratCmp(to, from) <= 0) continue;
      const P = ratMul(spans[i].cfg.cyclesPerCount, ratFromInt(spans[i].cfg.countsPerPeriod));
      const dn = to.n * from.d - from.n * to.d;
      const dd = to.d * from.d;
      if (dn <= 0n) continue;
      // Periods starting in [from, to): floor((to - from - epsilon) / P) + 1 (strict: a period
      // starting exactly at `to` is outside the window).
      const periods = ratFloorDiv({ n: dn * P.d - 1n, d: dd * P.n }) + 1n;
      total += periods * BigInt(periodEvents(spans[i].cfg).length);
    }
    return total > BigInt(Number.MAX_SAFE_INTEGER) ? Number.MAX_SAFE_INTEGER : Number(total);
  }
}
