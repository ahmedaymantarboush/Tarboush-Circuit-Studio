import { describe, expect, it, vi } from 'vitest';
import { buildMicConstraints, startHostMic, listAudioInputs, HostMicError } from '../services/hostMic';
import { captureToRing } from '../services/hostAudioCapture';
import { createAudioRing } from '../services/hostAudio';
import { hostLive } from '../services/hostLive';
import { hostPrefs, resetHostPrefs } from '../services/hostPrefs';

const stream = (kinds: string[]) => {
  const tracks = kinds.map((kind) => ({ kind, stop: vi.fn() }));
  return { tracks, s: { getTracks: () => tracks, getAudioTracks: () => tracks.filter((t) => t.kind === 'audio'), getVideoTracks: () => tracks.filter((t) => t.kind === 'video') } as unknown as MediaStream };
};
const bridge = () => ({ request: vi.fn(async () => ({ granted: true })), beat: vi.fn(async () => true), revoke: vi.fn(async () => true), onRevoked: vi.fn(() => () => {}) });
const base = (extra = {}) => {
  const st = stream(['audio']);
  const b = bridge();
  let tick: (() => void) | undefined;
  return { st, b, args: { bridge: b, mediaDevices: { getUserMedia: vi.fn(async () => st.s) }, part: { id: 'mic1', name: 'INMP441' }, device: { id: 'm1', label: 'USB mic' }, setInterval: (fn: () => void) => { tick = fn; return 1; }, clearInterval: vi.fn(), ...extra }, tick: () => tick?.() };
};

describe('microphone constraints', () => {
  it('audio only, mono, a real mic has no auto gain or noise suppression, echo cancellation follows the pref (default on)', () => {
    resetHostPrefs();
    const c = buildMicConstraints({ deviceId: 'm1', echoCancellation: hostPrefs.micEchoCancellation });
    expect(c.video).toBe(false);
    expect(c.audio).toMatchObject({ deviceId: { exact: 'm1' }, echoCancellation: true, noiseSuppression: false, autoGainControl: false, channelCount: { ideal: 1, max: 1 } });
  });
  it('echo cancellation can be turned off, default device sends no deviceId', () => {
    const c = buildMicConstraints({ deviceId: 'default', echoCancellation: false });
    expect((c.audio as MediaTrackConstraints).echoCancellation).toBe(false);
    expect((c.audio as MediaTrackConstraints).deviceId).toBeUndefined();
  });
});

describe('startHostMic', () => {
  it('asks the native consent for kind audio first, then opens an audio-only stream, shows the live record, beats', async () => {
    const { b, args, tick } = base();
    const order: string[] = [];
    b.request.mockImplementation(async () => { order.push('request'); return { granted: true }; });
    (args.mediaDevices.getUserMedia as ReturnType<typeof vi.fn>).mockImplementation(async () => { order.push('gum'); return stream(['audio']).s; });
    const h = await startHostMic(args as never);
    expect(order).toEqual(['request', 'gum']);
    expect(b.request).toHaveBeenCalledWith({ partId: 'mic1', partName: 'INMP441', deviceId: 'm1', deviceLabel: 'USB mic', kind: 'audio' });
    expect(hostLive.list()).toEqual([expect.objectContaining({ partId: 'mic1', kind: 'audio' })]);
    tick();
    expect(b.beat).toHaveBeenCalledWith({ partId: 'mic1', kind: 'audio' });
    h.stop();
    expect(b.revoke).toHaveBeenCalledWith({ partId: 'mic1', kind: 'audio' });
    expect(hostLive.list()).toEqual([]);
  });
  it('a denied consent never reaches getUserMedia', async () => {
    const { b, args } = base();
    b.request.mockResolvedValue({ granted: false });
    await expect(startHostMic(args as never)).rejects.toBeInstanceOf(HostMicError);
    expect(args.mediaDevices.getUserMedia).not.toHaveBeenCalled();
  });
  it('refuses and stops a stream that carries video', async () => {
    const st = stream(['audio', 'video']);
    const { args } = base({ mediaDevices: { getUserMedia: vi.fn(async () => st.s) } });
    await expect(startHostMic(args as never)).rejects.toBeInstanceOf(HostMicError);
    expect(st.tracks.every((t) => t.stop.mock.calls.length > 0)).toBe(true);
  });
  it('stop() stops every track, and revoke from the desktop stops it too', async () => {
    const { st, b, args } = base();
    let revoked: ((i: { partId: string; kind: string }) => void) | undefined;
    b.onRevoked.mockImplementation(((fn: never) => { revoked = fn; return () => {}; }) as never);
    await startHostMic(args as never);
    revoked?.({ partId: 'mic1', kind: 'audio' });
    expect(st.tracks[0].stop).toHaveBeenCalled();
    expect(hostLive.list()).toEqual([]);
  });
});

describe('listAudioInputs', () => {
  it('microphones only (not cameras or speakers), without entries that have no id yet', async () => {
    const r = await listAudioInputs({ enumerateDevices: async () => [
      { kind: 'audioinput', deviceId: 'a1', label: 'Built-in' }, { kind: 'audioinput', deviceId: 'a2', label: '' }, { kind: 'videoinput', deviceId: 'v', label: 'Cam' },
      { kind: 'audiooutput', deviceId: 'o', label: 'Spk' }, { kind: 'audioinput', deviceId: '', label: '' },
    ] as never });
    expect(r).toEqual([{ id: 'a1', label: 'Built-in' }, { id: 'a2', label: 'Microphone' }]);
  });
});

describe('captureToRing', () => {
  it('feeds mono samples into the in-memory ring and disconnects on stop; output is never written (no playback)', () => {
    let onp: ((e: unknown) => void) | undefined;
    const proc = { connect: vi.fn(), disconnect: vi.fn(), set onaudioprocess(f: (e: unknown) => void) { onp = f; } };
    const src = { connect: vi.fn(), disconnect: vi.fn() };
    const ctx = { sampleRate: 48000, createMediaStreamSource: vi.fn(() => src), createScriptProcessor: vi.fn(() => proc), destination: {}, close: vi.fn(async () => {}) };
    const ring = createAudioRing({});
    const stop = captureToRing({} as MediaStream, ring, ctx as never);
    const data = new Float32Array(2048).fill(0.25);
    const outData = new Float32Array(2048);
    onp?.({ inputBuffer: { getChannelData: (c: number) => (c === 0 ? data : new Float32Array(2048)), numberOfChannels: 2 }, outputBuffer: { getChannelData: () => outData } });
    expect(ring.read(10, 48000)[0]).toBeCloseTo(0.25, 3);
    expect(outData.every((v) => v === 0)).toBe(true);
    stop();
    expect(src.disconnect).toHaveBeenCalled();
    expect(ctx.close).toHaveBeenCalled();
    expect(ring.live()).toBe(false);
  });
});
