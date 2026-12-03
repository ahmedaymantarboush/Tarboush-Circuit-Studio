// Plain-language pin latency for the monitor, from a runner's stats(). Pins are always at least one solver step old
// (the worker produces drives for the step that already ran, and the engine applies them in the next one); this says when
// it is worse: the worker cannot keep up (lagging) or simulated time was thrown away (dropping). generic-model label.
import { MAX_CHUNK_MS } from '../simSpeed';

export interface PinLatencyStats {
  lagMs?: number;
  droppedMs?: number;
  droppedShare?: number;
  rtf?: number;
}

export interface PinLatency {
  level: 'ok' | 'lagging' | 'dropping' | 'stopped';
  label: 'generic-model';
  text: string;
}

/**
 * @param stepMs the solver step the sentence quotes; defaults to the engine's own chunk (MAX_CHUNK_MS) so the number in the
 *   text cannot drift from the engine without this module being touched.
 * @param stopped the worker failed or was disposed: it produces no pins, so no latency sentence is true any more.
 */
export function describeLatency(st: PinLatencyStats, { stepMs = MAX_CHUNK_MS, stopped = false } = {}): PinLatency {
  if (stopped) return { level: 'stopped', label: 'generic-model', text: 'The pin worker stopped: the pins are frozen at their last state.' };
  const lag = Number(st.lagMs ?? 0);
  const dropped = Number(st.droppedMs ?? 0);
  const share = Number(st.droppedShare ?? 0);
  const rtf = Number(st.rtf ?? 0);
  const measured = rtf > 0; // rtf is 0 until a frame has been timed; a rate is only quoted once it has been measured
  const rate = measured ? `, running at ${rtf.toFixed(1)}x real time since start` : '';
  if (share > 0.01) {
    return { level: 'dropping', label: 'generic-model', text: `Simulated time is falling behind: ${Math.round(dropped)} ms dropped since the worker started (${Math.round(share * 100)} percent of the time the engine asked for)${rate}. Pin timing is approximate.` };
  }
  // One in-flight chunk is the healthy baseline, not lag: only more than a step of queue on top of it counts as lagging.
  if (lag > 2 * stepMs || (measured && rtf < 1)) {
    return { level: 'lagging', label: 'generic-model', text: `Pins are ${Math.round(lag)} ms behind the circuit${rate}.` };
  }
  return { level: 'ok', label: 'generic-model', text: `Pins are up to ${stepMs} ms of simulated time behind the circuit, one solver step. Sub-step timing is averaged.` };
}
