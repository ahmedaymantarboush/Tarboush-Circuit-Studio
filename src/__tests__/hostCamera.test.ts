import { describe, expect, it, vi } from 'vitest';
import { maxFpsFor, clampSize, createFrameLimiter, buildCameraConstraints, startHostCamera, HostCameraError } from '../services/hostCamera';
import { hostLive } from '../services/hostLive';

describe('OV2640 limits (datasheet: UXGA/SXGA 15 fps, SVGA 30 fps, CIF 60 fps; array 1600x1200)', () => {
  it('max fps by frame size', () => {
    expect(maxFpsFor('OV2640', 1600, 1200)).toBe(15);
    expect(maxFpsFor('OV2640', 1280, 1024)).toBe(15);
    expect(maxFpsFor('OV2640', 1280, 720)).toBe(15); // not a datasheet mode: next larger mode's rate
    expect(maxFpsFor('OV2640', 800, 600)).toBe(30);
    expect(maxFpsFor('OV2640', 640, 480)).toBe(30);
    expect(maxFpsFor('OV2640', 400, 296)).toBe(60);
    expect(maxFpsFor('OV2640', 160, 120)).toBe(60);
  });
  it('never exceeds the 1600x1200 array and never goes below 40x30', () => {
    expect(clampSize('OV2640', 1920, 1080)).toEqual({ width: 1600, height: 900 });
    expect(clampSize('OV2640', 4000, 3000)).toEqual({ width: 1600, height: 1200 });
    expect(clampSize('OV2640', 20, 10)).toEqual({ width: 40, height: 30 });
    expect(clampSize('OV2640', 640, 480)).toEqual({ width: 640, height: 480 });
  });
  it('frame limiter delivers at most maxFps and drops (does not queue) the rest', () => {
    const lim = createFrameLimiter(15);
    let delivered = 0;
    for (let t = 0; t < 1000; t += 5) if (lim.allow(t)) delivered++; // 200 offered frames in one second
    expect(delivered).toBeLessThanOrEqual(15);
    expect(delivered).toBeGreaterThanOrEqual(14);
  });
});

describe('constraints', () => {
  it('video only, exact device, capped fps and size; never audio', () => {
    const c = buildCameraConstraints({ deviceId: 'dev-A', width: 640, height: 480, maxFps: 30 });
    expect(c.audio).toBeFalsy();
    expect(c.video).toMatchObject({ deviceId: { exact: 'dev-A' }, frameRate: { max: 30 } });
  });
});

describe('default device', () => {
  it("with no usable device id (before permission) or 'default', no exact deviceId is sent", () => {
    for (const id of ['', 'default']) {
      const c = buildCameraConstraints({ deviceId: id, width: 640, height: 480, maxFps: 30 });
      expect((c.video as MediaTrackConstraints).deviceId).toBeUndefined();
    }
  });
});

function fakeTrack(kind: string) { return { kind, stop: vi.fn(), getSettings: () => ({ width: 640, height: 480, frameRate: 30 }) }; }
function fakeStream(kinds = ['video']) { const tracks = kinds.map(fakeTrack); return { tracks, getTracks: () => tracks, getVideoTracks: () => tracks.filter((t) => t.kind === 'video'), getAudioTracks: () => tracks.filter((t) => t.kind === 'audio') }; }

function env(over: { granted?: boolean; stream?: ReturnType<typeof fakeStream>; noBridge?: boolean } = {}) {
  const stream = over.stream ?? fakeStream();
  const revokedListeners: Array<(i: { partId: string; kind: string }) => void> = [];
  const bridge = {
    request: vi.fn(async () => ({ granted: over.granted ?? true })),
    beat: vi.fn(async () => true),
    revoke: vi.fn(async () => true),
    onRevoked: (fn: (i: { partId: string; kind: string }) => void) => { revokedListeners.push(fn); return () => {}; },
  };
  const mediaDevices = { getUserMedia: vi.fn(async (_c?: MediaStreamConstraints) => stream as unknown as MediaStream) };
  const timers: Array<() => void> = [];
  const args = {
    bridge: over.noBridge ? undefined : bridge,
    mediaDevices,
    part: { id: 'cam1', name: 'ESP32-CAM U1' },
    device: { id: 'dev-A', label: 'Integrated Camera' },
    sensor: 'OV2640' as const,
    size: { width: 640, height: 480 },
    setInterval: (fn: () => void) => { timers.push(fn); return timers.length; },
    clearInterval: vi.fn(),
  };
  return { args, bridge, mediaDevices, stream, timers, revokedListeners };
}

describe('startHostCamera', () => {
  it('asks consent first, then opens a video-only stream with the limited constraints, and shows the live badge', async () => {
    const e = env();
    const h = await startHostCamera(e.args);
    expect(e.bridge.request).toHaveBeenCalledWith(expect.objectContaining({ partId: 'cam1', deviceId: 'dev-A', kind: 'video', partName: 'ESP32-CAM U1', deviceLabel: 'Integrated Camera' }));
    const constraints = (e.mediaDevices.getUserMedia.mock.calls[0] as unknown[])[0] as { audio?: unknown; video: { frameRate: { max: number } } };
    expect(constraints.audio).toBeFalsy();
    expect(constraints.video.frameRate.max).toBe(30);
    expect(hostLive.list()).toEqual([expect.objectContaining({ partId: 'cam1', kind: 'video', label: 'ESP32-CAM U1' })]);
    expect(h.maxFps).toBe(30);
    h.stop();
    expect(hostLive.list()).toEqual([]);
  });
  it('denied consent opens nothing', async () => {
    const e = env({ granted: false });
    await expect(startHostCamera(e.args)).rejects.toBeInstanceOf(HostCameraError);
    expect(e.mediaDevices.getUserMedia).not.toHaveBeenCalled();
    expect(hostLive.list()).toEqual([]);
  });
  it('a stream that comes back with an audio track is stopped and refused', async () => {
    const e = env({ stream: fakeStream(['video', 'audio']) });
    await expect(startHostCamera(e.args)).rejects.toBeInstanceOf(HostCameraError);
    expect(e.stream.tracks.every((t) => t.stop.mock.calls.length === 1)).toBe(true);
    expect(hostLive.list()).toEqual([]);
  });
  it('sends heartbeats while live and stops them on stop()', async () => {
    const e = env();
    const h = await startHostCamera(e.args);
    e.timers[0]();
    expect(e.bridge.beat).toHaveBeenCalledWith({ partId: 'cam1', kind: 'video' });
    h.stop();
    expect(e.args.clearInterval).toHaveBeenCalled();
    expect(e.bridge.revoke).toHaveBeenCalledWith({ partId: 'cam1', kind: 'video' });
    expect(e.stream.tracks[0].stop).toHaveBeenCalled();
  });
  it('stops when the main process revokes (heartbeat lost, window hidden)', async () => {
    const e = env();
    await startHostCamera(e.args);
    e.revokedListeners[0]({ partId: 'cam1', kind: 'video' });
    expect(e.stream.tracks[0].stop).toHaveBeenCalled();
    expect(hostLive.list()).toEqual([]);
  });
  it('a revoke for another part does not stop this one', async () => {
    const e = env();
    const h = await startHostCamera(e.args);
    e.revokedListeners[0]({ partId: 'other', kind: 'video' });
    expect(e.stream.tracks[0].stop).not.toHaveBeenCalled();
    h.stop();
  });
  it('stops when the track ends (camera unplugged)', async () => {
    const e = env();
    const h = await startHostCamera(e.args);
    h.onEnded?.();
    expect(hostLive.list()).toEqual([]);
  });
  it('stop() is idempotent', async () => {
    const e = env();
    const h = await startHostCamera(e.args);
    h.stop(); h.stop();
    expect(e.bridge.revoke).toHaveBeenCalledTimes(1);
  });
  it('works in the web build (no desktop bridge): still video-only, still badged, still explicit', async () => {
    const e = env({ noBridge: true });
    const h = await startHostCamera(e.args);
    expect(hostLive.list()).toHaveLength(1);
    h.stop();
    expect(hostLive.list()).toHaveLength(0);
  });
});
