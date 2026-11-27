import { describe, expect, it } from 'vitest';
import { Inmp441, Max98357a, I2sRouter, type AmpMode } from '../simulation/devices/i2s';
import { getBoardDefinition } from '../catalog/mcuCatalog';
import { createAudioRing } from '../services/hostAudio';
import type { TcsProject, TcsWire } from '../types/circuit';

// INMP441 datasheet (https://www.mouser.com/datasheet/2/400/INMP441-1112508.pdf, Startup): zero output for the first 2^18 SCK cycles
// after power-up (85 ms at SCK = 3.072 MHz). 64 SCK cycles per stereo WS frame, so that is 2^18 / 64 = 4096 frames at any sample rate.
// MAX98357A datasheet (https://www.analog.com/media/en/technical-documentation/data-sheets/MAX98357A-MAX98357B.pdf, Electrical Characteristics):
// turn-on time 7 ms typ (7.5 ms max) before the output follows the input.
const FMT = { sampleRate: 48000, bits: 24 as const, slots: 'stereo' as const };

describe('INMP441 startup: zero output for the first 2^18 SCK cycles', () => {
  const peak = (words: number[]) => words.reduce((m, v) => Math.max(m, Math.abs(v)), 0);
  it('the first 4096 frames are exactly zero, the next frames carry the tone', () => {
    const m = new Inmp441(() => ({ toneHz: 1000, soundLevelDbSpl: 94 }), 'left');
    const first = m.read(2 * 4096, FMT); // stereo: 2 words per frame
    expect(first.every((v) => v === 0)).toBe(true);
    expect(m.lastLevelDbfs).toBeLessThan(-100);
    const next = m.read(2 * 480, FMT);
    expect(peak(next)).toBeGreaterThan(2 ** 23 * 0.04); // -26 dBFS is 0.05 of full scale
  });
  it('the boundary is frame 4096, not 4095 or 4097', () => {
    const m = new Inmp441(() => ({ toneHz: 1000, soundLevelDbSpl: 94 }), 'left');
    m.read(2 * 4095, FMT);
    const edge = m.read(2 * 4, { ...FMT, slots: 'stereo' }); // frames 4095..4098
    expect(edge[0]).toBe(0); // frame 4095 (the last startup frame) is still zero
    // later frames of this read are sine samples; the sine at frame 4096 onward is not all zero
    expect(edge[2]).not.toBe(0); // frame 4096, the first frame after startup, is already a sample (left slot)
  });
  it('startup counts frames, so it is the same at 16 kHz (256 ms) as at 48 kHz (85 ms)', () => {
    const m = new Inmp441(() => ({ toneHz: 1000, soundLevelDbSpl: 94 }), 'left');
    expect(peak(m.read(2 * 4096, { sampleRate: 16000, bits: 24, slots: 'stereo' }))).toBe(0);
    expect(peak(m.read(2 * 200, { sampleRate: 16000, bits: 24, slots: 'stereo' }))).toBeGreaterThan(0);
  });
  it('a mono left-only read counts one frame per word', () => {
    const m = new Inmp441(() => ({ toneHz: 1000, soundLevelDbSpl: 94 }), 'left');
    expect(peak(m.read(4096, { sampleRate: 16000, bits: 24, slots: 'left' }))).toBe(0);
    expect(peak(m.read(200, { sampleRate: 16000, bits: 24, slots: 'left' }))).toBeGreaterThan(0);
  });
});

describe('MAX98357A turn-on time: 7 ms before the output follows the input', () => {
  const tone = (frames: number, fs: number) => {
    const out: number[] = [];
    for (let i = 0; i < frames; i++) { const s = Math.round(16000 * Math.sin((2 * Math.PI * 440 * i) / fs)); out.push(s, s); }
    return out;
  };
  const amp = (mode: () => AmpMode = () => 'mix', vdd: () => number = () => 5) => new Max98357a({ mode, gainDb: () => 9, vdd });
  it('a buffer shorter than 7 ms is silent; the first buffer after 7 ms is audible', () => {
    const a = amp();
    const fmt = { sampleRate: 48000, bits: 16 as const, slots: 'stereo' as const };
    a.consume(tone(336, 48000), fmt); // 7 ms at 48 kHz is exactly 336 frames
    expect(a.state.rmsDbfs).toBe(-120);
    expect(a.state.active).toBe(false);
    a.consume(tone(480, 48000), fmt);
    expect(a.state.active).toBe(true);
    expect(a.state.rmsDbfs).toBeGreaterThan(-20);
  });
  it('a buffer that straddles the turn-on only measures the part after 7 ms', () => {
    const a = amp();
    a.consume(tone(480, 48000), { sampleRate: 48000, bits: 16, slots: 'stereo' }); // 336 silent + 144 audible frames
    expect(a.state.active).toBe(true);
    expect(a.state.rmsDbfs).toBeGreaterThan(-20);
  });
  it('the 7 ms is counted across buffers: 200 + 200 frames leaves 64 audible frames', () => {
    const a = amp();
    const fmt = { sampleRate: 48000, bits: 16 as const, slots: 'stereo' as const };
    a.consume(tone(200, 48000), fmt);
    expect(a.state.active).toBe(false);
    a.consume(tone(200, 48000), fmt);
    expect(a.state.active).toBe(true);
  });
  it('the level of a straddling buffer is measured on the audible part only', () => {
    const a = amp();
    const dc = new Array(2 * 480).fill(16384); // constant 0.5 FS: exactly -6.02 dBFS when only audible frames count
    a.consume(dc, { sampleRate: 48000, bits: 16, slots: 'stereo' });
    expect(a.state.rmsDbfs).toBeCloseTo(-6.02, 1);
    expect(a.state.peakDbfs).toBeCloseTo(-6.02, 1);
  });
  it('the 7 ms scales with the sample rate (16 kHz: 112 frames)', () => {
    const a = amp();
    const fmt = { sampleRate: 16000, bits: 16 as const, slots: 'stereo' as const };
    a.consume(tone(112, 16000), fmt);
    expect(a.state.active).toBe(false);
    a.consume(tone(200, 16000), fmt);
    expect(a.state.active).toBe(true);
  });
  it('shutdown or power loss restarts the 7 ms', () => {
    let mode: AmpMode = 'mix', vdd = 5;
    const a = amp(() => mode, () => vdd);
    const fmt = { sampleRate: 48000, bits: 16 as const, slots: 'stereo' as const };
    a.consume(tone(480, 48000), fmt);
    expect(a.state.active).toBe(true);
    mode = 'shutdown';
    a.consume(tone(480, 48000), fmt);
    mode = 'mix';
    a.consume(tone(100, 48000), fmt);
    expect(a.state.active).toBe(false); // just out of shutdown: inside the 7 ms again
    vdd = 0;
    a.consume(tone(480, 48000), fmt);
    vdd = 5;
    a.consume(tone(100, 48000), fmt);
    expect(a.state.active).toBe(false);
  });
});

describe('INMP441 startup through the router and the host microphone path', () => {
  const w = (id: string, a: [string, string], b: [string, string]): TcsWire => ({ id, from: { nodeId: a[0], pinId: a[1] }, to: { nodeId: b[0], pinId: b[1] } });
  const proj = (): TcsProject => ({
    format: 'tarboush-project', version: 1, exportedAt: '', name: 't', activeBoardId: 'esp',
    boards: [{ id: 'esp', boardKind: 'esp32-devkit-v1', x: 0, y: 0, activeFileGroupId: 'g', languageMode: 'arduino', serialBaudRate: 115200, libraries: [] }],
    fileGroups: { g: [{ name: 'main.ino', content: '' }] },
    components: [{ id: 'v3', kind: 'power-3v3', x: 0, y: 300 }, { id: 'gnd', kind: 'power-gnd', x: 0, y: 380 }, { id: 'mic', kind: 'inmp441', x: 300, y: 0, props: { soundLevelDbSpl: 94, toneHz: 1000 } }],
    wires: [w('a', ['esp', 'GPIO26'], ['mic', 'SCK']), w('b', ['esp', 'GPIO25'], ['mic', 'WS']), w('c', ['esp', 'GPIO33'], ['mic', 'SD']), w('d', ['gnd', 'GND'], ['mic', 'L/R']), w('e', ['v3', 'OUT'], ['mic', 'VDD']), w('f', ['gnd', 'GND'], ['mic', 'GND'])],
  } as any);
  const fmt = { sampleRate: 16000, bits: 24 as const, slots: 'left' as const };
  const pins = { bclk: 26, ws: 25, din: 33 };
  const peak = (a: number[] | null) => (a ?? []).reduce((m, v) => Math.max(m, Math.abs(v)), 0);

  it('losing VDD restarts the startup: the next power-up is silent for 4096 frames again', () => {
    let vdd = 3.3;
    const p = proj();
    const r = new I2sRouter({ project: () => p, voltage: () => vdd, customComponents: [] }, 'esp', getBoardDefinition('esp32-devkit-v1'));
    expect(peak(r.read(pins, 4096, fmt))).toBe(0);
    expect(peak(r.read(pins, 100, fmt))).toBeGreaterThan(0);
    vdd = 0;
    expect(peak(r.read(pins, 100, fmt))).toBe(0); // unpowered
    vdd = 3.3;
    expect(peak(r.read(pins, 4096, fmt))).toBe(0); // starting up again
    expect(peak(r.read(pins, 100, fmt))).toBeGreaterThan(0);
  });

  it('host microphone: zero for the first 4096 frames, and the startup does not drain the host ring', () => {
    const ring = createAudioRing({ maxBacklogSec: 1 });
    ring.push(Float32Array.from({ length: 16000 }, (_, i) => 0.5 * Math.sin((2 * Math.PI * 1000 * i) / 16000)), 16000);
    const m = new Inmp441(() => ({ toneHz: 440, soundLevelDbSpl: 30 }), 'left', () => ({ source: ring, gainDb: 0 }));
    expect(peak(m.read(4096, fmt))).toBe(0);
    expect(peak(m.read(256, fmt))).toBeGreaterThan(2 ** 23 * 0.4); // the 0.5 amplitude tone is still all there
  });
});
