// MPU-6050 opt-in sensor noise. Sources (opened 2026-11-27): Product Specification rev 3.4 sections 6.1 (gyro total RMS noise 0.05 dps-rms at DLPF_CFG=2, FS_SEL=0; rate noise spectral density 0.005 dps/rtHz) and 6.2 (accel power spectral density 400 ug/rtHz, AFS_SEL=0), Register Map rev 4.2 DLPF bandwidth table.
import { describe, expect, it } from 'vitest';
import { Mpu6050, mpu6050NoiseSigma } from '../simulation/devices/i2c';
import { getPropertyFields } from '../catalog/propertySchemas';
import { getComponentDefinition } from '../catalog/componentCatalog';
import { SimulationEngine } from '../simulation/simulationEngine';
import type { TcsProject, TcsWire } from '../types/circuit';

const src = () => ({ accelG: [0, 0, 1] as [number, number, number], gyroDps: [0, 0, 0] as [number, number, number], temperatureC: 24 });
const mk = (noise: boolean, cfg = 2, addr = 0x68) => {
  const d = new Mpu6050(addr, src, () => true, () => noise);
  d.write([0x6b, 0]); d.write([0x1a, cfg]);
  return d;
};
const s16 = (h: number, l: number) => ((h << 8) | l) << 16 >> 16;
const sample = (d: Mpu6050) => { d.write([0x3b]); const b = d.read(14); return { ax: s16(b[0], b[1]), az: s16(b[4], b[5]), gx: s16(b[8], b[9]), gz: s16(b[12], b[13]), t: s16(b[6], b[7]) }; };
const std = (a: number[]) => { const m = a.reduce((x, y) => x + y, 0) / a.length; return Math.sqrt(a.reduce((x, y) => x + (y - m) ** 2, 0) / a.length); };

describe('MPU-6050 noise never touches the caller source', () => {
  it('a retained source object is unchanged after many noisy reads (no random walk into ground truth)', () => {
    const kept = { accelG: [0, 0, 1] as [number, number, number], gyroDps: [0, 0, 0] as [number, number, number], temperatureC: 24 };
    const d = new Mpu6050(0x68, () => kept, () => true, () => true); d.write([0x6b, 0]); d.write([0x1a, 0]);
    for (let i = 0; i < 500; i++) sample(d);
    expect(kept.accelG).toEqual([0, 0, 1]); expect(kept.gyroDps).toEqual([0, 0, 0]); expect(kept.temperatureC).toBe(24);
  });
  it('noise on, then off, on the same retained source: the clean readings are exactly the true values again', () => {
    const kept = { accelG: [0, 0, 1] as [number, number, number], gyroDps: [0, 0, 0] as [number, number, number], temperatureC: 24 };
    let on = true;
    const d = new Mpu6050(0x68, () => kept, () => true, () => on); d.write([0x6b, 0]); d.write([0x1a, 0]);
    for (let i = 0; i < 200; i++) sample(d);
    on = false;
    for (let i = 0; i < 5; i++) { const s = sample(d); expect(s.gx).toBe(0); expect(s.gz).toBe(0); expect(s.az).toBe(16384); expect(s.ax).toBe(0); }
  });
});

describe('MPU-6050 noise (opt-in)', () => {
  it('off by default: repeated reads are identical', () => {
    const d = mk(false); const a = sample(d);
    for (let i = 0; i < 20; i++) expect(sample(d)).toEqual(a);
    expect(a.gx).toBe(0); expect(a.az).toBe(16384);
  });
  it('a device built without the noise argument is noise-free', () => {
    const d = new Mpu6050(0x68, src); d.write([0x6b, 0]);
    expect(sample(d)).toEqual(sample(d));
  });
  it('gyro sigma at DLPF_CFG 2 is 0.005 x sqrt(98) = 0.0495 dps, matching the sheet total RMS noise of 0.05 dps-rms', () => {
    expect(mpu6050NoiseSigma(2).gyroDps).toBeCloseTo(0.0495, 4);
    expect(Math.abs(mpu6050NoiseSigma(2).gyroDps - 0.05)).toBeLessThan(0.001);
  });
  it('accel sigma is 400 ug x sqrt(94 Hz) at DLPF_CFG 2 (about 3.9 mg)', () => {
    expect(mpu6050NoiseSigma(2).accelG).toBeCloseTo(400e-6 * Math.sqrt(94), 8);
  });
  it('bandwidth table: sigma grows with bandwidth (cfg 6 < 5 < 4 < 3 < 2 < 1 < 0) and cfg 7 (reserved) reads like 0', () => {
    for (let c = 1; c <= 6; c++) {
      expect(mpu6050NoiseSigma(c).gyroDps).toBeLessThan(mpu6050NoiseSigma(c - 1).gyroDps);
      expect(mpu6050NoiseSigma(c).accelG).toBeLessThan(mpu6050NoiseSigma(c - 1).accelG);
    }
    expect(mpu6050NoiseSigma(7)).toEqual(mpu6050NoiseSigma(0));
    expect(mpu6050NoiseSigma(6).gyroDps).toBeCloseTo(0.005 * Math.sqrt(5), 8);
  });
  it('on: the measured gyro and accel standard deviation over 4000 reads matches sigma x LSB within 8 percent (FS 0: 131 LSB/dps, 16384 LSB/g)', () => {
    const d = mk(true); const xs: number[] = [], zs: number[] = [];
    for (let i = 0; i < 4000; i++) { const s = sample(d); xs.push(s.gx); zs.push(s.az); }
    const sg = mpu6050NoiseSigma(2);
    expect(std(xs) / (sg.gyroDps * 131)).toBeGreaterThan(0.92); expect(std(xs) / (sg.gyroDps * 131)).toBeLessThan(1.08);
    expect(std(zs) / (sg.accelG * 16384)).toBeGreaterThan(0.92); expect(std(zs) / (sg.accelG * 16384)).toBeLessThan(1.08);
    expect(Math.abs(xs.reduce((a, b) => a + b, 0) / xs.length)).toBeLessThan(0.5); // zero mean
  });
  it('on: the mean stays at the true value (1 g on Z)', () => {
    const d = mk(true); let sum = 0; for (let i = 0; i < 4000; i++) sum += sample(d).az;
    expect(Math.abs(sum / 4000 - 16384)).toBeLessThan(2);
  });
  it('a wider DLPF (cfg 0) is noisier than a narrow one (cfg 6) in the register output', () => {
    const run = (cfg: number) => { const d = mk(true, cfg); const v: number[] = []; for (let i = 0; i < 2000; i++) v.push(sample(d).gx); return std(v); };
    expect(run(0)).toBeGreaterThan(run(6) * 2);
  });
  it('seeded: two devices with the same address give the same sequence, so a run is repeatable', () => {
    const a = mk(true), b = mk(true); const sa: number[] = [], sb: number[] = [];
    for (let i = 0; i < 50; i++) { sa.push(sample(a).gx); sb.push(sample(b).gx); }
    expect(sa).toEqual(sb); expect(new Set(sa).size).toBeGreaterThan(5);
  });
  it('no temperature noise (the sheet gives no number), and sleeping reads stay zero', () => {
    const d = mk(true); const t = sample(d).t; for (let i = 0; i < 50; i++) expect(sample(d).t).toBe(t);
    const z = new Mpu6050(0x68, src, () => true, () => true); expect(sample(z)).toEqual({ ax: 0, az: 0, gx: 0, gz: 0, t: 0 });
  });
  it('the toggle is in the property schema and defaults to off on the GY-521 part', () => {
    const def = getComponentDefinition('mpu6050-gy521')!;
    expect(def.defaultProps.noise).toBe(false);
    expect(getPropertyFields(def).some((f) => f.key === 'noise' && f.kind === 'toggle')).toBe(true);
  });
});

const w = (id: string, a: [string, string], b: [string, string]): TcsWire => ({ id, from: { nodeId: a[0], pinId: a[1] }, to: { nodeId: b[0], pinId: b[1] } });
const SK = `#include <Wire.h>
void setup() { Serial.begin(9600); Wire.begin(); Wire.beginTransmission(0x68); Wire.write(0x6B); Wire.write(0); Wire.endTransmission(); }
void loop() { Wire.beginTransmission(0x68); Wire.write(0x43); Wire.endTransmission(false); Wire.requestFrom(0x68, 2); int h = Wire.read(); int l = Wire.read(); Serial.print("g="); Serial.println((int16_t)((h << 8) | l)); delay(20); }`;
const rig = (props: Record<string, unknown>, kind = 'mpu6050-gy521'): TcsProject => ({
  format: 'tarboush-project', version: 1, exportedAt: '', name: 't', activeBoardId: 'uno',
  boards: [{ id: 'uno', boardKind: 'arduino-uno', x: 0, y: 0, activeFileGroupId: 'g', languageMode: 'arduino', serialBaudRate: 9600, libraries: [] }],
  fileGroups: { g: [{ name: 'main.ino', content: SK }] },
  components: [{ id: 'm', kind, x: 300, y: 0, props }, { id: 'v', kind: 'power-3v3', x: 0, y: 300 }, { id: 'gnd', kind: 'power-gnd', x: 0, y: 340 }],
  wires: [w('1', ['uno', 'A4'], ['m', 'SDA']), w('2', ['uno', 'A5'], ['m', 'SCL']), w('3', ['v', 'OUT'], ['m', 'VCC']), w('4', ['gnd', 'GND'], ['m', 'GND'])],
}) as unknown as TcsProject;
const gyroReads = (props: Record<string, unknown>, kind = 'mpu6050-gy521') => {
  const e = new SimulationEngine(rig(props, kind)); for (let i = 0; i < 60; i++) e.step(20);
  return [...(e.getSerialLogs().uno ?? '').matchAll(/g=(-?\d+)/g)].map((m) => Number(m[1]));
};
describe('noise through the real engine (GY-521 on a Uno)', () => {
  it('noise off (the default): the sketch reads one constant gyro value', () => {
    const v = gyroReads({}); expect(v.length).toBeGreaterThan(10); expect(new Set(v).size).toBe(1);
  });
  it('noise on: the sketch reads varying gyro values around zero within a few sigma (about 6.5 LSB at 131 LSB/dps)', () => {
    const v = gyroReads({ noise: true }); expect(v.length).toBeGreaterThan(10);
    expect(new Set(v).size).toBeGreaterThan(3); expect(Math.max(...v.map(Math.abs))).toBeLessThan(40);
  });
  it('the basic MPU6050 breakout honours the toggle too: off constant, on varying', () => {
    expect(new Set(gyroReads({}, 'mpu6050')).size).toBe(1);
    expect(new Set(gyroReads({ noise: true }, 'mpu6050')).size).toBeGreaterThan(3);
  });
});
