// Host camera as a simulated camera sensor. The real device is always richer than the part, so the part's limits are
// applied here: size inside the sensor array, frame rate by frame size (OV2640 datasheet), video only, one explicit
// consent per start, heartbeat to the desktop main process, and an app-owned "live" record for the badge.
import { hostLive } from './hostLive';

export type Sensor = 'OV2640' | 'OV3660' | 'OV5640';

// OV2640 (OmniVision datasheet): array 1600x1200; UXGA/SXGA 15 fps, SVGA 30 fps, CIF 60 fps; scales down to 40x30.
// OV3660 / OV5640 limits are UNVERIFIED, so they use the OV2640 table (conservative, never faster than it).
const ARRAY = { width: 1600, height: 1200 };
const MIN = { width: 40, height: 30 };
const CIF_AREA = 400 * 296;
const SVGA_AREA = 800 * 600;

export function maxFpsFor(_sensor: Sensor, width: number, height: number): number {
  const area = width * height;
  if (area <= CIF_AREA) return 60;
  if (area <= SVGA_AREA) return 30;
  return 15;
}

export function clampSize(_sensor: Sensor, width: number, height: number): { width: number; height: number } {
  const scale = Math.min(1, ARRAY.width / width, ARRAY.height / height);
  const w = Math.max(MIN.width, Math.round(width * scale));
  const h = Math.max(MIN.height, Math.round(height * scale));
  return { width: w, height: h };
}

/** Delivers at most maxFps frames; extra frames are dropped, never queued. */
export function createFrameLimiter(maxFps: number) {
  const interval = 1000 / maxFps;
  let next = -Infinity;
  return {
    allow(nowMs: number): boolean {
      if (nowMs + 1e-6 < next) return false;
      next = (next === -Infinity ? nowMs : Math.max(next, nowMs - interval)) + interval;
      return true;
    },
  };
}

export function buildCameraConstraints(o: { deviceId: string; width: number; height: number; maxFps: number }): MediaStreamConstraints {
  return {
    audio: false,
    video: {
      ...(o.deviceId && o.deviceId !== 'default' ? { deviceId: { exact: o.deviceId } } : {}),
      width: { ideal: o.width, max: o.width },
      height: { ideal: o.height, max: o.height },
      frameRate: { ideal: o.maxFps, max: o.maxFps },
    },
  };
}

export class HostCameraError extends Error {}

export interface HostMediaBridge {
  request(p: { partId: string; partName: string; deviceId: string; deviceLabel: string; kind: 'video' }): Promise<{ granted: boolean }>;
  beat(p: { partId: string; kind: 'video' }): Promise<boolean>;
  revoke(p: { partId: string; kind: 'video' }): Promise<boolean>;
  onRevoked(fn: (i: { partId: string; kind: string }) => void): () => void;
}

export interface StartArgs {
  bridge?: HostMediaBridge;
  mediaDevices: Pick<MediaDevices, 'getUserMedia'>;
  part: { id: string; name: string };
  device: { id: string; label: string };
  sensor: Sensor;
  size: { width: number; height: number };
  setInterval: (fn: () => void, ms: number) => unknown;
  clearInterval: (id: unknown) => void;
}

export interface HostCameraHandle {
  stream: MediaStream;
  maxFps: number;
  size: { width: number; height: number };
  stop(): void;
  /** Called when the browser reports the track ended (camera unplugged). */
  onEnded?: () => void;
}

export async function startHostCamera(a: StartArgs): Promise<HostCameraHandle> {
  const size = clampSize(a.sensor, a.size.width, a.size.height);
  const maxFps = maxFpsFor(a.sensor, size.width, size.height);

  if (a.bridge) {
    const r = await a.bridge.request({ partId: a.part.id, partName: a.part.name, deviceId: a.device.id, deviceLabel: a.device.label, kind: 'video' });
    if (!r.granted) throw new HostCameraError('Camera access was not allowed.');
  }

  const stream = await a.mediaDevices.getUserMedia(buildCameraConstraints({ deviceId: a.device.id, ...size, maxFps }));
  if (stream.getAudioTracks().length > 0) {
    stream.getTracks().forEach((t) => t.stop());
    throw new HostCameraError('The camera stream included audio; refused.');
  }

  let stopped = false;
  let hb: unknown;
  let unsubscribe: (() => void) | undefined;
  const handle: HostCameraHandle = {
    stream, maxFps, size,
    stop() {
      if (stopped) return;
      stopped = true;
      if (hb !== undefined) a.clearInterval(hb);
      unsubscribe?.();
      stream.getTracks().forEach((t) => t.stop());
      hostLive.remove(a.part.id, 'video');
      void a.bridge?.revoke({ partId: a.part.id, kind: 'video' });
    },
  };
  handle.onEnded = () => handle.stop();
  hostLive.add({ partId: a.part.id, kind: 'video', label: a.part.name, stop: () => handle.stop() });
  if (a.bridge) {
    const bridge = a.bridge;
    hb = a.setInterval(() => { void bridge.beat({ partId: a.part.id, kind: 'video' }); }, 2000);
    unsubscribe = bridge.onRevoked((i) => { if (i.partId === a.part.id && i.kind === 'video') handle.stop(); });
  }
  return handle;
}

export interface VideoInput { id: string; label: string }

/** Cameras only. Before the first consent the browser returns empty ids/labels; those are dropped. */
export async function listVideoInputs(md: Pick<MediaDevices, 'enumerateDevices'>): Promise<VideoInput[]> {
  const all = await md.enumerateDevices();
  return all.filter((d) => d.kind === 'videoinput' && d.deviceId).map((d) => ({ id: d.deviceId, label: d.label || 'Camera' }));
}
