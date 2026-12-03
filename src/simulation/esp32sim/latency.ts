// Plain-language pin latency for the monitor, from a runner's stats(). Pins are always at least one solver step old
// (the worker produces drives for the step that already ran, and the engine applies them in the next one); this says when
// it is worse: the worker cannot keep up (lagging) or simulated time was thrown away (dropping). generic-model label.
export interface PinLatencyStats {
  lagMs?: number;
  droppedMs?: number;
  droppedShare?: number;
  rtf?: number;
}

export interface PinLatency {
  level: 'ok' | 'lagging' | 'dropping';
  label: 'generic-model';
  text: string;
}

export function describeLatency(st: PinLatencyStats, { lagWarnMs = 16 } = {}): PinLatency {
  const lag = Number(st.lagMs ?? 0);
  const dropped = Number(st.droppedMs ?? 0);
  const share = Number(st.droppedShare ?? 0);
  const rtf = Number(st.rtf ?? 0);
  const rate = rtf.toFixed(1);
  if (share > 0.01) {
    return { level: 'dropping', label: 'generic-model', text: `Simulated time is falling behind: ${Math.round(dropped)} ms dropped (${Math.round(share * 100)} percent), running at ${rate}x real time. Pin timing is approximate.` };
  }
  if (lag > lagWarnMs || (rtf > 0 && rtf < 1)) {
    return { level: 'lagging', label: 'generic-model', text: `Pins are ${Math.round(lag)} ms behind the circuit, running at ${rate}x real time.` };
  }
  return { level: 'ok', label: 'generic-model', text: 'Pins are up to 20 ms of simulated time behind the circuit, one solver step. Sub-step timing is averaged.' };
}
