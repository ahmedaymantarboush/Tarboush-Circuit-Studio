// Host speaker as the output of a simulated I2S amplifier. Output safety is enforced here, on the host side, after the
// amp model: hard ceiling, fade-in, mute, and a drop-not-queue schedule. No network, storage or recording APIs.
import { hostLive } from './hostLive';
import { hostPrefs } from './hostPrefs';

/** MAX98357A sample-rate range (datasheet). Outside it the part plays silence. */
export const SPEAKER_RATE_HZ = { min: 8000, max: 96000 } as const;
/** Host output never exceeds this, whatever the amp model produced (a firmware bug must not blast the user). */
export const HOST_CEILING_DBFS = -12;

export class HostSpeakerError extends Error {}

export interface HostSpeakerSink {
  play(samples: Float32Array, sampleRate: number): void;
  live(): boolean;
}

const sinks = new Map<string, HostSpeakerSink>();
export function setHostSpeakerSink(partId: string, s: HostSpeakerSink | null): void {
  if (s) sinks.set(partId, s);
  else sinks.delete(partId);
}
export function getHostSpeakerSink(partId: string): HostSpeakerSink | undefined {
  return sinks.get(partId);
}

export function createOutputLimiter(o: { muted: () => boolean; fadeInMs?: number; ceilingDbfs?: number }) {
  const ceil = 10 ** ((o.ceilingDbfs ?? HOST_CEILING_DBFS) / 20);
  const fadeMs = o.fadeInMs ?? 200;
  let played = 0; // samples since the last silence / mute / start, drives the fade-in
  return {
    process(samples: Float32Array, rate: number): Float32Array {
      const out = new Float32Array(samples.length);
      if (o.muted()) { played = 0; return out; }
      const fadeSamples = (fadeMs / 1000) * rate;
      for (let i = 0; i < samples.length; i++) {
        const x = samples[i];
        const g = fadeSamples > 0 ? Math.min(1, played / fadeSamples) : 1;
        played++;
        out[i] = Number.isNaN(x) ? 0 : g * ceil * Math.tanh(x / ceil);
      }
      return out;
    },
    reset() { played = 0; },
  };
}

type Limiter = ReturnType<typeof createOutputLimiter>;

export function createSpeakerPlayer(o: { ctx: AudioContext; limiter: Limiter; maxQueueSec?: number }) {
  const maxQueue = o.maxQueueSec ?? 0.25;
  let next = 0;
  let running = true;
  let dropped = 0;
  return {
    play(samples: Float32Array, rate: number) {
      if (!running || samples.length === 0) return;
      const now = o.ctx.currentTime;
      if (now > next + 0.1) o.limiter.reset(); // after a gap, fade in again
      const at = Math.max(now, next);
      if (at - now > maxQueue) { dropped++; return; }
      const data = o.limiter.process(samples, rate);
      const buf = o.ctx.createBuffer(1, data.length, rate);
      buf.copyToChannel(data as Float32Array<ArrayBuffer>, 0);
      const src = o.ctx.createBufferSource();
      src.buffer = buf;
      src.connect(o.ctx.destination);
      src.start(at);
      next = at + data.length / rate;
    },
    live: () => running,
    stop() { if (!running) return; running = false; void o.ctx.close(); },
    stats: () => ({ dropped }),
    setSink: (id: string) => { const c = o.ctx as AudioContext & { setSinkId?: (id: string) => Promise<void> }; return c.setSinkId ? c.setSinkId(id) : Promise.resolve(); },
  };
}

export interface SpeakerBridge {
  request(p: { partId: string; partName: string; deviceId: string; deviceLabel: string; kind: 'speaker' }): Promise<{ granted: boolean }>;
  beat(p: { partId: string; kind: 'speaker' }): Promise<boolean>;
  revoke(p: { partId: string; kind: 'speaker' }): Promise<boolean>;
  onRevoked(fn: (i: { partId: string; kind: string }) => void): () => void;
}

export interface StartSpeakerArgs {
  bridge?: SpeakerBridge;
  part: { id: string; name: string };
  device: { id: string; label: string };
  setInterval: (fn: () => void, ms: number) => unknown;
  clearInterval: (id: unknown) => void;
  onStop?: () => void;
}

/** Native consent first, then app-owned live record, heartbeat and revoke, like the camera and microphone. */
export async function startHostSpeaker(a: StartSpeakerArgs): Promise<{ stop(): void }> {
  if (a.bridge) {
    const r = await a.bridge.request({ partId: a.part.id, partName: a.part.name, deviceId: a.device.id, deviceLabel: a.device.label, kind: 'speaker' });
    if (!r.granted) throw new HostSpeakerError('Speaker access was not allowed.');
  }
  let stopped = false;
  let hb: unknown;
  let unsubscribe: (() => void) | undefined;
  const handle = {
    stop() {
      if (stopped) return;
      stopped = true;
      if (hb !== undefined) a.clearInterval(hb);
      unsubscribe?.();
      hostLive.remove(a.part.id, 'speaker');
      void a.bridge?.revoke({ partId: a.part.id, kind: 'speaker' });
      a.onStop?.();
    },
  };
  hostLive.add({ partId: a.part.id, kind: 'speaker', label: a.part.name, stop: () => handle.stop() });
  if (a.bridge) {
    const bridge = a.bridge;
    hb = a.setInterval(() => { void bridge.beat({ partId: a.part.id, kind: 'speaker' }); }, 2000);
    unsubscribe = bridge.onRevoked((i) => { if (i.partId === a.part.id && i.kind === 'speaker') handle.stop(); });
  }
  return handle;
}

export interface AudioOutput { id: string; label: string }
export async function listAudioOutputs(md: Pick<MediaDevices, 'enumerateDevices'>): Promise<AudioOutput[]> {
  const all = await md.enumerateDevices();
  return all.filter((d) => d.kind === 'audiooutput' && d.deviceId).map((d, i) => ({ id: d.deviceId, label: d.label || `Speaker ${i + 1}` }));
}
export const speakerMuted = () => hostPrefs.speakerMuted;
