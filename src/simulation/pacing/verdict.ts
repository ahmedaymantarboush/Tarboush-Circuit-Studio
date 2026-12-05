// One verdict for the two surfaces that talk about pacing: the toolbar's speed readout and the monitor panel's pin
// latency row. They used to be two independent programs with two thresholds (latency.ts calls it dropping above 1
// percent share, describeSpeed calls it on target within 10 percent), so a board dropping 5 percent read "running
// 1.00x" in the toolbar and "falling behind" in the panel.
//
// Rules this module exists to keep:
//  - one snapshot in, one state out, and both sentences are lengths of that state;
//  - thresholds live here and nowhere else;
//  - dropping is a fault only when there is a target to drop relative to. At MAX_SPEED the app asks for as much
//    simulated time as the machine will take and the runner's queue overflows by design, so the dropped share is
//    measured against an ask that has no meaning: it reported "100 percent of the time the engine asked for" on a
//    board running at exactly 1.0x. Unlimited therefore reports throughput and pin lag, never a dropped share;
//  - a state that cannot be measured says so. Unknown and starting never render as fine.
import { MAX_CHUNK_MS, MAX_SPEED, formatSpeed } from '../simSpeed';

/** Above this share of requested time thrown away, time is being lost: the same 1 percent latency.ts has always used. */
export const PACING_DROP_SHARE = 0.01;
/** Applied rate within this fraction of the target counts as keeping up. The meter averages two seconds and measures to about 1 percent, so this cannot be won by noise. */
export const PACING_KEEP_UP_TOLERANCE = 0.02;
/** More than this many solver steps of pin lag is lagging: the same two-step rule latency.ts has always used. */
export const PACING_LAG_STEPS = 2;

export type PacingState = 'paused' | 'starting' | 'stopped' | 'unknown' | 'keeping-up' | 'lagging' | 'dropping' | 'unlimited';

export interface PacingSnapshot {
  running: boolean;
  /** The speed the user asked for; MAX_SPEED for unlimited. Omitted when the caller has no target to judge against. */
  target?: number;
  /**
   * Measured applied rate (applied simulated ms per wall ms), null before the first timed frame. `undefined` (the field
   * left out) means this caller has no rate source at all, so only the dropped share and the pin lag are judged;
   * null means a rate source exists and has not produced a number yet, which is 'starting'.
   */
  applied?: number | null;
  /** Share of requested simulated time thrown away, 0..1; null when the board reports no counters. */
  droppedShare?: number | null;
  /**
   * What `droppedShare` is measured over. 'recent' is the app's windowed figure (the meter's couple of seconds);
   * 'since-start' (the default) is a runner's cumulative figure, which only ever says what has happened since the worker
   * started and is the only share a caller without the frame loop has. The sentence says which one it is quoting.
   */
  shareBasis?: 'recent' | 'since-start';
  /** Cumulative simulated ms dropped since the worker started; quoted only with a since-start share. */
  droppedMs?: number | null;
  /** Pin lag in simulated ms; null when the board reports no counters. */
  lagMs?: number | null;
  /** One solver step, for the healthy sentence; defaults to the engine's chunk. */
  stepMs?: number;
  /** The worker failed or was disposed. */
  stopped?: boolean;
}

export interface PacingVerdict {
  state: PacingState;
  /** Toolbar readout: short, one clause, no numbers invented. */
  short: string;
  /** Monitor panel: one sentence, the detail behind the short form. */
  panel: string;
}

/** Turns a message key into text so the toolbar can show the short form in its language; without it the English wording is used. */
export type SpeedSay = (key: 'spPaused' | 'spStarting' | 'spRunning' | 'spRunningMax' | 'spRunningTarget' | 'spLimit' | 'spLagging', ...v: string[]) => string;
export const EN_SAY: SpeedSay = (k, ...v) => ({
  spPaused: 'paused', spStarting: 'starting', spRunning: `running ${v[0]}`, spRunningMax: `running ${v[0]} (max)`,
  spRunningTarget: `running ${v[0]} (target ${v[1]}, ${v[2]})`, spLimit: 'machine limit', spLagging: `running ${v[0]}, pins lagging`,
})[k];

const finite = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);

/** The state alone, so tests and other callers can assert it without parsing sentences. */
export function pacingState(s: PacingSnapshot): PacingState {
  if (s.stopped) return 'stopped';
  if (!s.running) return 'paused';
  if (s.applied === null || (s.applied !== undefined && !finite(s.applied))) return 'starting';
  if (s.target === MAX_SPEED) return finite(s.applied) ? 'unlimited' : 'starting';
  const share = finite(s.droppedShare) ? s.droppedShare : null;
  const lag = finite(s.lagMs) ? s.lagMs : null;
  const step = finite(s.stepMs) ? s.stepMs : MAX_CHUNK_MS;
  if (share !== null && share > PACING_DROP_SHARE) return 'dropping';
  if (finite(s.target) && s.target > 0 && finite(s.applied) && s.applied < s.target * (1 - PACING_KEEP_UP_TOLERANCE)) return 'dropping';
  if (lag !== null && lag > PACING_LAG_STEPS * step) return 'lagging';
  if (share === null && lag === null) return 'unknown';
  return 'keeping-up';
}

const pct = (x: number): string => String(Math.round(x * 100));

/**
 * The two sentences, from one state. `format` and `say` are injectable so the toolbar keeps its own number formatting
 * and its own language; the panel sentence stays English.
 */
export function describePacing(s: PacingSnapshot, format: (x: number) => string = formatSpeed, say: SpeedSay = EN_SAY): PacingVerdict {
  const state = pacingState(s);
  const step = finite(s.stepMs) ? s.stepMs : MAX_CHUNK_MS;
  const bound = Math.max(step, Math.ceil(finite(s.lagMs) ? s.lagMs : 0));
  const rate = finite(s.applied) ? format(s.applied) : '';
  const target = finite(s.target) ? format(s.target) : '';
  switch (state) {
    case 'stopped':
      return { state, short: 'stopped', panel: 'The pin worker stopped: the pins are frozen at their last state.' };
    case 'paused':
      return { state, short: say('spPaused'), panel: 'The simulation is paused: there is no pin timing to report.' };
    case 'starting':
      return { state, short: say('spStarting'), panel: 'Pin latency is not available: the worker has not reported a measurement.' };
    case 'unknown':
      return { state, short: rate ? say('spRunning', rate) : 'running', panel: 'Pin latency is not available: this board reports no pin measurements.' };
    case 'unlimited':
      // No target, so no drop can be a fault: report what it did and how far behind the pins are.
      return {
        state,
        short: say('spRunningMax', rate),
        panel: `Running flat out at ${rate} real time: simulated time is not tied to the wall clock, so there is no clock to keep. Pins are ${Math.round(finite(s.lagMs) ? s.lagMs : 0)} ms behind the circuit.`,
      };
    case 'dropping': {
      // Short form without a target or a rate (no caller of the toolbar reaches this) still says the one true thing.
      const short = rate && target ? say('spRunningTarget', rate, target, say('spLimit')) : 'falling behind';
      const over = finite(s.droppedShare) && s.droppedShare > PACING_DROP_SHARE;
      const since = s.shareBasis !== 'recent';
      const shareText = !over
        ? 'the board is running slower than the speed asked for'
        : since
          ? `${finite(s.droppedMs) ? `${Math.round(s.droppedMs)} ms dropped since the worker started (${pct(s.droppedShare as number)} percent of the time the engine asked for)` : `${pct(s.droppedShare as number)} percent of the time the engine asked for was dropped since the worker started`}`
          : `${pct(s.droppedShare as number)} percent of the time the engine asked for was dropped over the last couple of seconds`;
      return {
        state,
        short,
        panel: `Simulated time is falling behind: ${shareText}${rate ? `, running at ${rate} real time` : ''}. Pin timing is approximate.`,
      };
    }
    case 'lagging':
      return {
        state,
        short: rate ? say('spLagging', rate) : 'pins lagging',
        panel: `Pins are ${Math.round(finite(s.lagMs) ? s.lagMs : 0)} ms behind the circuit. The clock is keeping up; the pins are late, not lost.`,
      };
    case 'keeping-up':
    default:
      return {
        state: 'keeping-up',
        short: say('spRunning', rate),
        // Never understate the lag it holds: the sentence quotes whichever is larger, the step or the measurement.
        panel: `Pins are up to ${bound} ms of simulated time behind the circuit${bound === step ? ', one solver step' : ''}. Sub-step timing is averaged.`,
      };
  }
}
