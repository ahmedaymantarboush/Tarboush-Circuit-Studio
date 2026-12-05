// Plain-language pin latency for the monitor, from a runner's stats(). The sentence itself comes from describePacing
// (src/simulation/pacing/verdict.ts), the same state the toolbar's speed readout is built from, so the two cannot
// disagree about whether the board is keeping up. This file only adapts a runner's counters to that module's snapshot.
// generic-model label.
import { MAX_CHUNK_MS } from '../simSpeed';
import { describePacing, type PacingSnapshot, type PacingState } from '../pacing/verdict';

export interface PinLatencyStats {
  lagMs?: number;
  droppedMs?: number;
  droppedShare?: number;
  /** Kept for callers that still pass it. The worker's compute rate is not the rate the board ran at, so nothing reads it. */
  rtf?: number;
}

export interface PinLatency {
  level: 'ok' | 'lagging' | 'dropping' | 'stopped' | 'unknown' | 'paused' | 'starting' | 'unlimited';
  label: 'generic-model';
  text: string;
}

const finite = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);

const LEVEL: Record<PacingState, PinLatency['level']> = {
  'keeping-up': 'ok', lagging: 'lagging', dropping: 'dropping', stopped: 'stopped', unknown: 'unknown',
  paused: 'paused', starting: 'starting', unlimited: 'unlimited',
};

/**
 * @param stepMs the solver step the baseline sentence quotes; defaults to the engine's own chunk (MAX_CHUNK_MS).
 * @param stopped the worker failed or was disposed: it produces no pins, so no latency sentence is true any more.
 * @param pacing what the app measured this frame (target, applied rate, windowed dropped share). Without it there is no
 *   target and no rate, so only this runner's own dropped share and lag are judged and the unlimited state cannot arise.
 */
export function describeLatency(st: PinLatencyStats, { stepMs = MAX_CHUNK_MS, stopped = false, pacing }: { stepMs?: number; stopped?: boolean; pacing?: PacingSnapshot } = {}): PinLatency {
  // A healthy claim needs a measurement behind it: a missing or non-finite field is "not available", never "fine".
  const measured = finite(st.lagMs) && finite(st.droppedMs) && finite(st.droppedShare);
  const recent = finite(pacing?.droppedShare);
  const snapshot: PacingSnapshot = {
    running: true,
    ...pacing,
    stepMs,
    stopped,
    lagMs: measured ? st.lagMs : null,
    // The app's windowed share wins when it has one; the runner's own is cumulative since the worker started.
    droppedShare: measured ? (recent ? pacing!.droppedShare : st.droppedShare) : null,
    shareBasis: recent ? 'recent' : 'since-start',
    droppedMs: measured ? st.droppedMs : null,
  };
  const v = describePacing(snapshot);
  return { level: LEVEL[v.state], label: 'generic-model', text: v.panel };
}
