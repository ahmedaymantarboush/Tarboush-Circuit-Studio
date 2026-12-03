// PWM pad edges -> a measured pulse, the way a servo reads its own signal (a 1-2 ms high time per ~20 ms frame)
// instead of the window-averaged duty the drive path carries. This is the first consumer of takePwmPadEdges: the
// edges existed (ledcPad.ts synthesizes them, the runner and the worker collect them) with nothing reading them.
//
// Accuracy label: generic-model. The edges come from the LEDC timer/channel configuration as the TRM states it
// (ledcPad.ts), not from silicon, and the pulse is measured between synthesized edges. The averaged-duty drive path
// (driveFromPin) is untouched: a part that only needs a level still sees the same drive as before.
import type { PwmPadEdge } from './ledcPad';

/** Most edges one feed may walk. A window is capped by PWM_EDGES_PER_FRAME_MAX; over this the excess drops and counts. */
export const PWM_MEASURE_MAX_EDGES_PER_FEED = 200_000;

export interface PwmMeasure {
  /** High time of the last complete pulse, in microseconds. Null until one full pulse has been seen. */
  pulseUs: number | null;
  /** Time between the last two rising edges, in microseconds. Null until two rises have been seen. */
  periodUs: number | null;
  /** Complete pulses counted since the tap started (or since clear()). */
  pulses: number;
  /** Falling edges with no known rising edge before them (the tap started mid-pulse): never turned into a pulse. */
  incomplete: number;
}

interface PinState { level: 0 | 1; rise?: number; lastRise?: number; pulse?: number; period?: number; pulses: number; incomplete: number; lastCycle: number }

/**
 * Accumulates PWM pad edges per board and pin and measures pulses. State survives across feeds, so a pulse that
 * straddles two worker windows is measured once, from its own rising edge. Edges must arrive cycle-sorted (the
 * runner sorts them); an out-of-order edge is ignored rather than folded into the measurement.
 */
export class PwmPadTap {
  private pins = new Map<string, PinState>();
  /** Edges not walked: over the per-feed bound, or fed with no usable clock. Visible overload, never silent loss. */
  droppedEdges = 0;

  /** Feed one window's edges for a board. `hz` is the guest clock the cycles are counted in. */
  feed(boardId: string, edges: PwmPadEdge[], hz: number): void {
    if (!edges.length) return;
    if (!Number.isFinite(hz) || hz <= 0) { this.droppedEdges += edges.length; return; }
    const walk = edges.length > PWM_MEASURE_MAX_EDGES_PER_FEED ? edges.slice(0, PWM_MEASURE_MAX_EDGES_PER_FEED) : edges;
    if (edges.length > walk.length) this.droppedEdges += edges.length - walk.length;
    for (const e of walk) {
      const key = `${boardId}:${e.pin}`;
      let s = this.pins.get(key);
      // A pin's first edge is a real transition (the runner emits transitions only), so the state starts on the
      // opposite level and the edge is handled below: a first high edge is a rise, a first low edge is a fall with no
      // known rise (counted incomplete, never turned into a pulse).
      if (!s) { s = { level: e.level === 1 ? 0 : 1, rise: undefined, lastRise: undefined, pulses: 0, incomplete: 0, lastCycle: -Infinity }; this.pins.set(key, s); }
      // Per pin, not per feed: a window carries several pins whose edges interleave.
      if (!Number.isFinite(e.cycle) || e.cycle < s.lastCycle) continue; // out of order or nonsense: not part of a measurement
      s.lastCycle = e.cycle;
      const prev = s.level;
      s.level = e.level === 1 ? 1 : 0;
      if (prev === 0 && s.level === 1) {
        if (s.lastRise !== undefined) s.period = e.cycle - s.lastRise;
        s.lastRise = e.cycle;
        s.rise = e.cycle;
      } else if (prev === 1 && s.level === 0) {
        if (s.rise === undefined) { s.incomplete++; continue; }
        s.pulse = e.cycle - s.rise;
        s.pulses++;
        s.rise = undefined;
      }
    }
  }

  /** What the tap has measured for one board pin. An unmeasured pin reports nulls and zero counts. */
  measure(boardId: string, gpio: number, hz: number): PwmMeasure {
    const s = this.pins.get(`${boardId}:${gpio}`);
    if (!s || !Number.isFinite(hz) || hz <= 0) return { pulseUs: null, periodUs: null, pulses: 0, incomplete: 0 };
    const us = (cycles: number | undefined) => (cycles === undefined ? null : (cycles * 1e6) / hz);
    return { pulseUs: us(s.pulse), periodUs: us(s.period), pulses: s.pulses, incomplete: s.incomplete };
  }

  clear(): void { this.pins.clear(); this.droppedEdges = 0; }
}

/**
 * Pulse range that spans the horn's travel, from the part's own catalog spec. Only kinds whose catalog entry states a
 * pulse width get an entry: the SG90 datasheet's 500-2400 us (componentCatalog specs.PulseWidth). A kind without one
 * keeps the averaged-duty mapping and the caller says so; nothing here invents a range for it.
 */
export const SERVO_PULSE_US: Record<string, { minUs: number; maxUs: number }> = {
  'servo-sg90': { minUs: 500, maxUs: 2400 },
};

/** Angle in degrees for a measured pulse, clamped to the horn's travel; null when the kind has no stated range. */
export function servoAngleFromPulse(kind: string, pulseUs: number): number | null {
  const r = SERVO_PULSE_US[kind];
  if (!r || !Number.isFinite(pulseUs)) return null;
  const t = (pulseUs - r.minUs) / (r.maxUs - r.minUs);
  return Math.max(0, Math.min(180, t * 180));
}
