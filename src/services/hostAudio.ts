// Host microphone samples as the audio source of a simulated I2S microphone. Samples stay in memory only: a small
// ring per mic part, newest wins, never queued beyond a short backlog, never written or sent anywhere.
// (No network, storage, recorder or encoder APIs here: this file is covered by the no-exfil test.)

/** INMP441 word-select (sample) rate range from the TDK datasheet. Outside it the part outputs nothing. */
export const INMP441_RATE_HZ = { min: 7800, max: 50000 } as const;

export interface HostAudioSource {
  /** `frames` mono samples in [-1, 1] at `sampleRate`; missing samples are zeros. */
  read(frames: number, sampleRate: number): Float32Array;
  live(): boolean;
}

export interface HostAudioBinding { source: HostAudioSource; gainDb: () => number }

const bindings = new Map<string, HostAudioBinding>();
export function setHostAudioSource(partId: string, b: HostAudioBinding | null): void {
  if (b) bindings.set(partId, b);
  else bindings.delete(partId);
}
export function getHostAudioSource(partId: string): HostAudioBinding | undefined {
  return bindings.get(partId);
}

export interface AudioRing extends HostAudioSource {
  push(samples: Float32Array, hostRate: number): void;
  stop(): void;
  stats(): { underruns: number; dropped: number };
}

export function createAudioRing(o: { maxBacklogSec?: number }): AudioRing {
  const maxBacklogSec = o.maxBacklogSec ?? 0.25;
  let buf = new Float32Array(0);
  let pos = 0; // fractional read position into buf, in host samples
  let hostRate = 0;
  let running = true;
  let underruns = 0;
  let dropped = 0;
  const trim = () => {
    const whole = Math.floor(pos);
    if (whole > 0) { buf = buf.slice(whole); pos -= whole; }
  };
  return {
    push(samples, rate) {
      if (!running) return;
      if (rate !== hostRate) { buf = new Float32Array(0); pos = 0; hostRate = rate; }
      trim();
      const merged = new Float32Array(buf.length + samples.length);
      merged.set(buf); merged.set(samples, buf.length);
      buf = merged;
      const max = Math.floor(maxBacklogSec * hostRate);
      if (buf.length - pos > max) {
        const cut = Math.floor(buf.length - pos - max);
        dropped += cut;
        buf = buf.slice(cut);
      }
    },
    read(frames, outRate) {
      const out = new Float32Array(frames);
      if (!running || hostRate <= 0 || outRate <= 0) return out;
      const step = hostRate / outRate;
      let i = 0;
      for (; i < frames; i++) {
        const p = pos + i * step;
        const idx = Math.floor(p);
        if (idx + 1 >= buf.length) break;
        const f = p - idx;
        out[i] = buf[idx] * (1 - f) + buf[idx + 1] * f;
      }
      if (i < frames) underruns++;
      pos += i * step;
      trim();
      return out;
    },
    live: () => running,
    stop() { running = false; buf = new Float32Array(0); pos = 0; },
    stats: () => ({ underruns, dropped }),
  };
}
