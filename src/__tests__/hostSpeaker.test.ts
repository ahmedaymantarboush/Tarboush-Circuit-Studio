import { describe, expect, it, vi } from 'vitest';
import { createOutputLimiter, createSpeakerPlayer, startHostSpeaker, setHostSpeakerSink, getHostSpeakerSink, HOST_CEILING_DBFS, SPEAKER_RATE_HZ, HostSpeakerError } from '../services/hostSpeaker';
import { Max98357a, type I2sFormat } from '../simulation/devices/i2s';
import { hostLive } from '../services/hostLive';

const CEIL = 10 ** (HOST_CEILING_DBFS / 20);
const peak = (a: ArrayLike<number>) => { let m = 0; for (let i = 0; i < a.length; i++) m = Math.max(m, Math.abs(a[i])); return m; };
const fs = (rate: number, bits = 16, slots: I2sFormat['slots'] = 'left'): I2sFormat => ({ sampleRate: rate, bits, slots });

describe('host output limiter (a firmware bug must not blast the user)', () => {
  it('caps the output at about -12 dBFS whatever the amp model produced, including full-scale and NaN/Infinity', () => {
    const lim = createOutputLimiter({ muted: () => false, fadeInMs: 0 });
    const out = lim.process(Float32Array.from([1, -1, 5, -9, NaN, Infinity, 0.1]), 48000);
    expect(peak(out)).toBeLessThanOrEqual(CEIL + 1e-6);
    expect(out[4]).toBe(0);
    expect(out[5]).toBeLessThanOrEqual(CEIL + 1e-6);
    expect(out[6]).toBeGreaterThan(0.09); // quiet audio is left alone
  });
  it('fades in from silence over the fade time, never starting loud', () => {
    const lim = createOutputLimiter({ muted: () => false, fadeInMs: 200 });
    const out = lim.process(new Float32Array(48000).fill(1), 48000);
    expect(out[0]).toBe(0);
    expect(out[2400]).toBeLessThan(CEIL * 0.6); // 50 ms in
    expect(out[9599]).toBeGreaterThan(CEIL * 0.95); // 200 ms in
    for (let i = 1; i < 9600; i++) expect(out[i]).toBeGreaterThanOrEqual(out[i - 1] - 1e-9);
  });
  it('mute outputs silence at once; unmuting fades in again', () => {
    let muted = false;
    const lim = createOutputLimiter({ muted: () => muted, fadeInMs: 100 });
    lim.process(new Float32Array(4800).fill(1), 48000);
    muted = true;
    expect(peak(lim.process(new Float32Array(100).fill(1), 48000))).toBe(0);
    muted = false;
    const back = lim.process(new Float32Array(4800).fill(1), 48000);
    expect(back[0]).toBe(0);
    expect(back[4799]).toBeGreaterThan(CEIL * 0.9);
  });
});

function fakeCtx() {
  const started: Array<{ at: number; len: number; rate: number; data: Float32Array }> = [];
  const ctx = {
    currentTime: 0,
    destination: {},
    createBuffer: (_c: number, len: number, rate: number) => { const data = new Float32Array(len); return { length: len, sampleRate: rate, copyToChannel: (d: Float32Array) => data.set(d), data }; },
    createBufferSource: () => { const src: Record<string, unknown> = { connect: vi.fn(), start: (at: number) => { const b = src.buffer as { length: number; sampleRate: number; data: Float32Array }; started.push({ at, len: b.length, rate: b.sampleRate, data: b.data }); } }; return src; },
    close: vi.fn(async () => {}),
    setSinkId: vi.fn(async () => {}),
  };
  return { ctx, started };
}

describe('speaker player', () => {
  it('schedules buffers back to back through the limiter', () => {
    const { ctx, started } = fakeCtx();
    const p = createSpeakerPlayer({ ctx: ctx as never, limiter: createOutputLimiter({ muted: () => false, fadeInMs: 0 }) });
    p.play(new Float32Array(4800).fill(1), 48000);
    p.play(new Float32Array(4800).fill(1), 48000);
    expect(started.map((s) => +s.at.toFixed(3))).toEqual([0, 0.1]);
    expect(peak(started[0].data)).toBeLessThanOrEqual(CEIL + 1e-6);
  });
  it('drops, never queues: audio more than 0.25 s ahead of the clock is discarded and counted', () => {
    const { ctx, started } = fakeCtx();
    const p = createSpeakerPlayer({ ctx: ctx as never, limiter: createOutputLimiter({ muted: () => false, fadeInMs: 0 }) });
    for (let i = 0; i < 10; i++) p.play(new Float32Array(4800).fill(0.1), 48000); // 1 s of audio offered at t=0
    expect(started.length).toBeLessThanOrEqual(3);
    expect(p.stats().dropped).toBeGreaterThan(0);
  });
  it('stop() closes the audio context and plays nothing more', () => {
    const { ctx, started } = fakeCtx();
    const p = createSpeakerPlayer({ ctx: ctx as never, limiter: createOutputLimiter({ muted: () => false }) });
    p.stop();
    p.play(new Float32Array(100).fill(0.1), 48000);
    expect(ctx.close).toHaveBeenCalled();
    expect(started).toHaveLength(0);
    expect(p.live()).toBe(false);
  });
});

describe('MAX98357A feeding the host speaker', () => {
  const amp = (sink: { play: ReturnType<typeof vi.fn>; live: () => boolean } | undefined, gainDb = 9, mode: 'mix' | 'left' | 'right' | 'shutdown' = 'mix', vdd = 3.3) =>
    new Max98357a({ mode: () => mode, gainDb: () => gainDb, vdd: () => vdd }, () => sink);
  const sink = () => ({ play: vi.fn(), live: () => true });
  /** Past the datasheet turn-on time (7 ms typ): feed silence for ceil(0.007 x rate) frames, then forget the sink calls. */
  const warm = <T extends Max98357a>(a: T, s: { play: ReturnType<typeof vi.fn> } | undefined, rate: number): T => {
    a.consume(new Array(Math.ceil(0.007 * rate)).fill(0), fs(rate));
    s?.play.mockClear();
    return a;
  };
  it('sends the amp output (mix of the slots) to the sink at the firmware sample rate', () => {
    const s = sink();
    warm(amp(s), s, 16000).consume([16384, 16384, 16384, 16384], fs(16000, 16, 'stereo'));
    expect(s.play).toHaveBeenCalledTimes(1);
    const [data, rate] = s.play.mock.calls[0];
    expect(rate).toBe(16000);
    expect(data).toHaveLength(2);
    expect(data[0]).toBeGreaterThan(0.4);
  });
  it('applies the GAIN setting (generic-model, relative to the 3 dB setting) and clips at full scale', () => {
    const lo = sink(), hi = sink();
    warm(amp(lo, 3), lo, 16000).consume([3000, 3000], fs(16000));
    warm(amp(hi, 15), hi, 16000).consume([3000, 3000], fs(16000));
    expect(hi.play.mock.calls[0][0][0] / lo.play.mock.calls[0][0][0]).toBeCloseTo(10 ** (12 / 20), 2);
    const loud = sink();
    warm(amp(loud, 15), loud, 16000).consume([32767, 32767], fs(16000));
    expect(peak(loud.play.mock.calls[0][0])).toBeLessThanOrEqual(1);
  });
  it.each([[8000, true], [96000, true], [7999, false], [97000, false], [4000, false]])('sample rate %i Hz plays: %s (8-96 kHz; outside, silence and a flag)', (rate, ok) => {
    const s = sink();
    const a = warm(amp(s), s, rate);
    a.consume([1000, 1000, 1000, 1000], fs(rate));
    expect(s.play.mock.calls.length > 0 && peak(s.play.mock.calls[0][0]) > 0).toBe(ok);
    expect(a.state.rateOutOfRange).toBe(!ok);
  });
  it('shutdown or unpowered (VDD outside 2.5-5.5 V) plays nothing', () => {
    for (const [mode, vdd] of [['shutdown', 3.3], ['mix', 1.0], ['mix', 6.5]] as const) {
      const s = sink();
      amp(s, 9, mode, vdd).consume([1000, 1000], fs(16000));
      expect(s.play).not.toHaveBeenCalled();
    }
  });
  it('without a sink the model behaves exactly as before', () => {
    const a = warm(amp(undefined, 9, 'left'), undefined, 16000);
    a.consume([32767, 32767], fs(16000));
    expect(a.state.clipping).toBe(true);
  });
  it('registry: a sink is bound per amp part and can be removed', () => {
    setHostSpeakerSink('amp1', sink());
    expect(getHostSpeakerSink('amp1')).toBeDefined();
    expect(getHostSpeakerSink('amp2')).toBeUndefined();
    setHostSpeakerSink('amp1', null);
    expect(getHostSpeakerSink('amp1')).toBeUndefined();
  });
});

describe('startHostSpeaker', () => {
  const bridge = () => ({ request: vi.fn(async () => ({ granted: true })), beat: vi.fn(async () => true), revoke: vi.fn(async () => true), onRevoked: vi.fn(() => () => {}) });
  it('asks for kind speaker first, shows the live record, beats, and revokes on stop', async () => {
    const b = bridge();
    let tick: (() => void) | undefined;
    const h = await startHostSpeaker({ bridge: b, part: { id: 'amp1', name: 'MAX98357A' }, device: { id: 'default', label: 'Default speaker' }, setInterval: (fn: () => void) => { tick = fn; return 1; }, clearInterval: vi.fn() });
    expect(b.request).toHaveBeenCalledWith({ partId: 'amp1', partName: 'MAX98357A', deviceId: 'default', deviceLabel: 'Default speaker', kind: 'speaker' });
    expect(hostLive.list()).toEqual([expect.objectContaining({ partId: 'amp1', kind: 'speaker' })]);
    tick?.();
    expect(b.beat).toHaveBeenCalledWith({ partId: 'amp1', kind: 'speaker' });
    h.stop();
    expect(b.revoke).toHaveBeenCalledWith({ partId: 'amp1', kind: 'speaker' });
    expect(hostLive.list()).toEqual([]);
  });
  it('denied consent throws and never goes live', async () => {
    const b = bridge();
    b.request.mockResolvedValue({ granted: false });
    await expect(startHostSpeaker({ bridge: b, part: { id: 'a', name: 'A' }, device: { id: 'd', label: 'L' }, setInterval: () => 1, clearInterval: () => {} })).rejects.toBeInstanceOf(HostSpeakerError);
    expect(hostLive.list()).toEqual([]);
  });
  it('exports the MAX98357A rate range', () => { expect(SPEAKER_RATE_HZ).toEqual({ min: 8000, max: 96000 }); });
});
