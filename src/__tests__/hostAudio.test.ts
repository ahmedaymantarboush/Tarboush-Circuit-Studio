import { describe, expect, it } from 'vitest';
import { Inmp441, INMP441_STARTUP_FRAMES, type I2sFormat } from '../simulation/devices/i2s';
import { SimulationEngine } from '../simulation/simulationEngine';
import { createAudioRing, setHostAudioSource, getHostAudioSource, INMP441_RATE_HZ } from '../services/hostAudio';
import type { TcsProject, TcsWire, TcsComponent } from '../types/circuit';

const FS24 = 2 ** 23 - 1;
const tone = (hz: number, amp: number, rate: number, n: number, phase0 = 0) => Float32Array.from({ length: n }, (_, i) => amp * Math.sin((2 * Math.PI * hz * (i + phase0)) / rate));
const fmt = (sampleRate: number, slots: I2sFormat['slots'] = 'left', bits = 24): I2sFormat => ({ sampleRate, bits, slots });
const peak = (a: number[]) => a.reduce((m, v) => Math.max(m, Math.abs(v)), 0);
const noProps = () => ({ toneHz: 440, soundLevelDbSpl: 70 });

function hostMic(opts: { gainDb?: number; channel?: 'left' | 'right' } = {}) {
  const ring = createAudioRing({});
  const mic = new Inmp441(noProps, opts.channel ?? 'left', () => ({ source: ring, gainDb: opts.gainDb ?? 0 }));
  mic.read(INMP441_STARTUP_FRAMES, { sampleRate: 16000, bits: 24, slots: 'left' }); // past the datasheet startup (zero output for the first 4096 frames)
  return { ring, mic };
}

describe('audio ring (host samples, in memory only)', () => {
  it('resamples from the host rate to the rate the firmware asked for', () => {
    const ring = createAudioRing({});
    ring.push(tone(1000, 0.5, 48000, 4800), 48000);
    const out = ring.read(1600, 16000); // 0.1 s
    expect(out).toHaveLength(1600);
    expect(Math.max(...out)).toBeGreaterThan(0.48);
    expect(Math.max(...out)).toBeLessThan(0.52);
  });
  it('an underrun yields silence for the missing part and is counted, not faked', () => {
    const ring = createAudioRing({});
    ring.push(new Float32Array(480).fill(0.5), 48000); // 10 ms
    const out = ring.read(1600, 16000); // wants 100 ms
    expect(out[0]).toBeCloseTo(0.5, 2);
    expect(out[1599]).toBe(0);
    expect(ring.stats().underruns).toBe(1);
  });
  it('drops, never queues: a long backlog is cut to the newest samples so latency stays bounded', () => {
    const ring = createAudioRing({ maxBacklogSec: 0.25 });
    const ramp = Float32Array.from({ length: 96000 }, (_, i) => i / 96000); // 2 s ramp 0..1
    ring.push(ramp, 48000);
    const out = ring.read(160, 16000);
    expect(out[0]).toBeGreaterThan(0.85); // oldest 1.75 s dropped
    expect(ring.stats().dropped).toBeGreaterThan(80000);
  });
  it('stop() empties it and nothing more is served', () => {
    const ring = createAudioRing({});
    ring.push(new Float32Array(480).fill(0.5), 48000);
    ring.stop();
    expect(ring.read(10, 16000)).toHaveLength(10);
    expect(Math.max(...ring.read(10, 16000))).toBe(0);
    expect(ring.live()).toBe(false);
  });
});

describe('INMP441 fed by the host microphone (limits of the real part)', () => {
  const feedAndRead = (hz: number, amp: number, rate: number, o: { gainDb?: number } = {}) => {
    const { ring, mic } = hostMic(o);
    ring.push(tone(hz, amp, 48000, 48000), 48000);
    return mic.read(Math.round(rate / 5), fmt(rate));
  };
  it('24-bit MSB-first samples, scaled by the user-set gain (generic-model: host full scale = mic full scale at 0 dB)', () => {
    const p = peak(feedAndRead(1000, 0.5, 16000));
    expect(p).toBeGreaterThan(0.47 * FS24);
    expect(p).toBeLessThan(0.53 * FS24);
    expect(peak(feedAndRead(1000, 0.25, 16000, { gainDb: 6 }))).toBeGreaterThan(0.47 * FS24);
  });
  it('clips at digital full scale instead of wrapping', () => {
    expect(peak(feedAndRead(1000, 0.9, 16000, { gainDb: 12 }))).toBeLessThanOrEqual(FS24);
  });
  it('low-pass: a 1 kHz tone passes, a 20 kHz tone (above the 15 kHz point) is attenuated by at least half', () => {
    const lo = peak(feedAndRead(1000, 0.5, 48000));
    const hi = peak(feedAndRead(20000, 0.5, 48000));
    expect(lo).toBeGreaterThan(0.45 * FS24);
    expect(hi).toBeLessThan(0.5 * lo);
  });
  it('has the mic noise floor (about -87 dBFS) even for silence, never exact zero or loud', () => {
    const { ring, mic } = hostMic();
    ring.push(new Float32Array(48000), 48000);
    const out = mic.read(3200, fmt(16000));
    const p = peak(out);
    expect(p).toBeGreaterThan(0);
    expect(p).toBeLessThan(10 ** (-80 / 20) * FS24);
  });
  it.each([[7800, true], [16000, true], [50000, true], [7000, false], [51000, false], [96000, false]])(
    'word-select rate %i Hz is %s (accepted only 7.8-50 kHz; outside, the part outputs nothing)',
    (rate, ok) => {
      const { ring, mic } = hostMic();
      ring.push(tone(1000, 0.5, 48000, 48000), 48000);
      const out = mic.read(Math.round(rate / 5), fmt(rate));
      expect(peak(out) > 0).toBe(ok);
    },
  );
  it('mono: only the chip\'s own slot carries data (L/R at VDD = right)', () => {
    const { ring, mic } = hostMic({ channel: 'right' });
    ring.push(tone(1000, 0.5, 48000, 48000), 48000);
    const out = mic.read(200, fmt(16000, 'stereo'));
    const left = out.filter((_, i) => i % 2 === 0);
    const right = out.filter((_, i) => i % 2 === 1);
    expect(peak(left)).toBe(0);
    expect(peak(right)).toBeGreaterThan(0.4 * FS24);
  });
  it('shows its level and whether it is on host audio', () => {
    const { ring, mic } = hostMic();
    ring.push(tone(1000, 0.5, 48000, 48000), 48000);
    mic.read(3200, fmt(16000));
    expect(mic.lastLevelDbfs).toBeGreaterThan(-12);
    expect(mic.hostActive).toBe(true);
  });
  it('without a host source it behaves exactly as before (synthetic tone)', () => {
    const mic = new Inmp441(() => ({ toneHz: 440, soundLevelDbSpl: 94 }), 'left');
    mic.read(INMP441_STARTUP_FRAMES, fmt(16000));
    expect(peak(mic.read(256, fmt(16000)))).toBeGreaterThan(0.04 * FS24);
    expect(mic.hostActive).toBe(false);
  });
  it('when the host source stops being live, the part goes back to its simulated sound', () => {
    const ring = createAudioRing({});
    ring.stop();
    const mic = new Inmp441(() => ({ toneHz: 440, soundLevelDbSpl: 94 }), 'left', () => (ring.live() ? { source: ring, gainDb: 0 } : undefined));
    mic.read(INMP441_STARTUP_FRAMES, fmt(16000));
    expect(peak(mic.read(256, fmt(16000)))).toBeGreaterThan(0.04 * FS24);
  });
});

describe('registry and the simulator', () => {
  const w = (id: string, a: [string, string], b: [string, string]): TcsWire => ({ id, from: { nodeId: a[0], pinId: a[1] }, to: { nodeId: b[0], pinId: b[1] } });
  const SKETCH = `#include <driver/i2s.h>
void setup() {
  Serial.begin(115200);
  i2s_config_t cfg = { .mode = (i2s_mode_t)(I2S_MODE_MASTER | I2S_MODE_RX), .sample_rate = 16000, .bits_per_sample = I2S_BITS_PER_SAMPLE_32BIT,
    .channel_format = I2S_CHANNEL_FMT_ONLY_LEFT, .communication_format = I2S_COMM_FORMAT_STAND_I2S };
  i2s_pin_config_t pins = { .bck_io_num = 26, .ws_io_num = 25, .data_out_num = I2S_PIN_NO_CHANGE, .data_in_num = 33 };
  i2s_driver_install(I2S_NUM_0, &cfg, 0, NULL);
  i2s_set_pin(I2S_NUM_0, &pins);
  int32_t buf[256]; size_t got = 0;
  for (int k = 0; k < 16; k++) i2s_read(I2S_NUM_0, buf, 1024, &got, portMAX_DELAY); // startup: zero output for the first 4096 frames
  i2s_read(I2S_NUM_0, buf, 1024, &got, portMAX_DELAY);
  int peak = 0;
  for (int i = 0; i < 256; i++) { int v = buf[i] >> 8; if (v < 0) v = -v; if (v > peak) peak = v; }
  Serial.print("peak="); Serial.println(peak);
}
void loop() {}`;
  const project = (): TcsProject => ({
    format: 'tarboush-project', version: 1, exportedAt: '', name: 't', activeBoardId: 'esp',
    boards: [{ id: 'esp', boardKind: 'esp32-devkit-v1', x: 0, y: 0, activeFileGroupId: 'g', languageMode: 'arduino', serialBaudRate: 115200, libraries: [] }],
    fileGroups: { g: [{ name: 'main.ino', content: SKETCH }] },
    components: [{ id: 'v3', kind: 'power-3v3', x: 0, y: 300 }, { id: 'gnd', kind: 'power-gnd', x: 0, y: 380 }, { id: 'mic', kind: 'inmp441', x: 300, y: 0, props: { soundLevelDbSpl: 30 } } as TcsComponent],
    wires: [w('a', ['esp', 'GPIO26'], ['mic', 'SCK']), w('b', ['esp', 'GPIO25'], ['mic', 'WS']), w('c', ['esp', 'GPIO33'], ['mic', 'SD']), w('d', ['gnd', 'GND'], ['mic', 'L/R']), w('e', ['v3', 'OUT'], ['mic', 'VDD']), w('f', ['gnd', 'GND'], ['mic', 'GND'])],
  });
  const run = () => { const e = new SimulationEngine(project()); for (let i = 0; i < 10; i++) e.step(20); return Number(/peak=(\d+)/.exec(e.getSerialLogs().esp ?? '')?.[1] ?? -1); };

  it('exports the INMP441 range', () => { expect(INMP441_RATE_HZ).toEqual({ min: 7800, max: 50000 }); });
  it('a registered host source for the mic part replaces the simulated sound; removing it restores it', () => {
    const quiet = run(); // 30 dB SPL synthetic
    const ring = createAudioRing({});
    ring.push(tone(1000, 0.5, 48000, 48000), 48000);
    setHostAudioSource('mic', { source: ring, gainDb: () => 0 });
    expect(getHostAudioSource('mic')).toBeDefined();
    expect(getHostAudioSource('other')).toBeUndefined();
    const loud = run();
    expect(loud).toBeGreaterThan(0.4 * 2 ** 23);
    setHostAudioSource('mic', null);
    expect(run()).toBe(quiet);
  });
});
