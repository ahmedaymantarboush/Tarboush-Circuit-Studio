// Host microphone as a simulated I2S microphone's source. Mirrors hostCamera: audio only, one explicit native consent
// per start (kind 'audio'), heartbeat to the desktop main process, app-owned live record for the badge.
import { hostLive } from './hostLive';

export class HostMicError extends Error {}

export function buildMicConstraints(o: { deviceId: string; echoCancellation: boolean }): MediaStreamConstraints {
  return {
    video: false,
    audio: {
      ...(o.deviceId && o.deviceId !== 'default' ? { deviceId: { exact: o.deviceId } } : {}),
      echoCancellation: o.echoCancellation,
      // A MEMS mic has no auto gain or noise suppression; the part model adds its own noise floor.
      noiseSuppression: false,
      autoGainControl: false,
      channelCount: { ideal: 1, max: 1 },
    },
  };
}

export interface MicBridge {
  request(p: { partId: string; partName: string; deviceId: string; deviceLabel: string; kind: 'audio' }): Promise<{ granted: boolean }>;
  beat(p: { partId: string; kind: 'audio' }): Promise<boolean>;
  revoke(p: { partId: string; kind: 'audio' }): Promise<boolean>;
  onRevoked(fn: (i: { partId: string; kind: string }) => void): () => void;
}

export interface StartMicArgs {
  bridge?: MicBridge;
  mediaDevices: Pick<MediaDevices, 'getUserMedia'>;
  part: { id: string; name: string };
  device: { id: string; label: string };
  echoCancellation?: boolean;
  setInterval: (fn: () => void, ms: number) => unknown;
  clearInterval: (id: unknown) => void;
}

export interface HostMicHandle {
  stream: MediaStream;
  stop(): void;
  onEnded?: () => void;
}

export async function startHostMic(a: StartMicArgs): Promise<HostMicHandle> {
  if (a.bridge) {
    const r = await a.bridge.request({ partId: a.part.id, partName: a.part.name, deviceId: a.device.id, deviceLabel: a.device.label, kind: 'audio' });
    if (!r.granted) throw new HostMicError('Microphone access was not allowed.');
  }
  const stream = await a.mediaDevices.getUserMedia(buildMicConstraints({ deviceId: a.device.id, echoCancellation: a.echoCancellation ?? true }));
  if (stream.getVideoTracks().length > 0) {
    stream.getTracks().forEach((t) => t.stop());
    throw new HostMicError('The microphone stream included video; refused.');
  }
  let stopped = false;
  let hb: unknown;
  let unsubscribe: (() => void) | undefined;
  const handle: HostMicHandle = {
    stream,
    stop() {
      if (stopped) return;
      stopped = true;
      if (hb !== undefined) a.clearInterval(hb);
      unsubscribe?.();
      stream.getTracks().forEach((t) => t.stop());
      hostLive.remove(a.part.id, 'audio');
      void a.bridge?.revoke({ partId: a.part.id, kind: 'audio' });
    },
  };
  handle.onEnded = () => handle.stop();
  hostLive.add({ partId: a.part.id, kind: 'audio', label: a.part.name, stop: () => handle.stop() });
  if (a.bridge) {
    const bridge = a.bridge;
    hb = a.setInterval(() => { void bridge.beat({ partId: a.part.id, kind: 'audio' }); }, 2000);
    unsubscribe = bridge.onRevoked((i) => { if (i.partId === a.part.id && i.kind === 'audio') handle.stop(); });
  }
  return handle;
}

export interface AudioInput { id: string; label: string }

/** Microphones only. Before the first consent the browser returns empty ids; those are dropped. */
export async function listAudioInputs(md: Pick<MediaDevices, 'enumerateDevices'>): Promise<AudioInput[]> {
  const all = await md.enumerateDevices();
  return all.filter((d) => d.kind === 'audioinput' && d.deviceId).map((d) => ({ id: d.deviceId, label: d.label || 'Microphone' }));
}
