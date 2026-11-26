// BMP280 / BME280 model. Expected values come from the datasheets (chip ids, addresses, register map, compensation formulas applied to the registers),
// not from simulator output. The trim values in the model are representative, not datasheet values (the datasheets give none).
import { describe, expect, it } from 'vitest';
import { DEMO_PROJECTS } from '../services/demoProjects';
import { normalizeTcsProject } from '../services/exportService';
import { SimulationEngine } from '../simulation/simulationEngine';
import { BOSCH_TRIM, BoschEnv, compensateH, compensateP, compensateT, rawFromEnvironment } from '../simulation/devices/bosch';

const env = (t = 24, p = 1013.25, h = 50) => () => ({ temperatureC: t, pressureHpa: p, humidity: h });
const regs = (d: BoschEnv, r: number, n: number) => { d.write([r]); return d.read(n); };

describe('Bosch device registers', () => {
  it('chip id register 0xD0: 0x58 BMP280, 0x60 BME280 (datasheet register maps)', () => {
    expect(regs(new BoschEnv(0x76, 0x58, env()), 0xd0, 1)).toEqual([0x58]);
    expect(regs(new BoschEnv(0x76, 0x60, env()), 0xd0, 1)).toEqual([0x60]);
  });
  it('reset state: sleep mode, data registers read 0x80000 / 0x8000 (measurement skipped)', () => {
    const d = new BoschEnv(0x76, 0x60, env());
    expect(regs(d, 0xf4, 1)).toEqual([0]);
    expect(regs(d, 0xf7, 8)).toEqual([0x80, 0, 0, 0x80, 0, 0, 0x80, 0]);
  });
  it('trim registers follow Table 17 (0x88.. little endian dig_T1..dig_P9)', () => {
    const b = regs(new BoschEnv(0x76, 0x58, env()), 0x88, 24);
    const u = (i: number) => b[i] | (b[i + 1] << 8);
    expect(u(0)).toBe(BOSCH_TRIM.T1);
    expect(u(6)).toBe(BOSCH_TRIM.P1);
    expect((u(2) << 16) >> 16).toBe(BOSCH_TRIM.T2);
    expect((u(22) << 16) >> 16).toBe(BOSCH_TRIM.P9);
  });
  it('round trip: the datasheet formulas applied to the registers give back the set values (0.01 degC, 1 Pa, 0.01 %RH steps)', () => {
    for (const [t, p, h] of [[24, 1013.25, 50], [-10, 950, 20], [45.5, 1080.4, 80], [0, 1100, 100]] as const) {
      const d = new BoschEnv(0x76, 0x60, env(t, p, h));
      d.write([0xf2, 0x01]);
      d.write([0xf4, 0x27 | 0x20]); // x1 / x1... normal
      const r = regs(d, 0xf7, 8);
      const adcP = (r[0] << 12) | (r[1] << 4) | (r[2] >> 4), adcT = (r[3] << 12) | (r[4] << 4) | (r[5] >> 4), adcH = (r[6] << 8) | r[7];
      const { t: tc, tFine } = compensateT(BOSCH_TRIM, adcT);
      expect(Math.abs(tc / 100 - t)).toBeLessThan(0.02);
      expect(Math.abs(compensateP(BOSCH_TRIM, adcP, tFine) / 256 / 100 - p)).toBeLessThan(0.05);
      expect(Math.abs(compensateH(BOSCH_TRIM, adcH, tFine) / 1024 - h)).toBeLessThan(0.3);
    }
  });
  it('compensation matches the datasheet integer formulas for fixed raw words (values from an independent Python transcription of the datasheet code)', () => {
    const t = compensateT(BOSCH_TRIM, 519888);
    expect(t).toEqual({ t: 2508, tFine: 128422 }); // 25.08 degC; the +128 rounding term and >>8 are part of this
    expect(compensateT(BOSCH_TRIM, 519904)).toEqual({ t: 2509, tFine: 128446 }); // without the +128 term this would be 2508
    expect(compensateP(BOSCH_TRIM, 415148, t.tFine)).toBe(25767233); // Q24.8: 100653.25 Pa
    expect(compensateH(BOSCH_TRIM, 30000, t.tFine)).toBe(56682); // Q22.10: 55.35 %RH
  });
  it('forced mode: one conversion, then mode bits return to sleep; data stays', () => {
    const d = new BoschEnv(0x76, 0x58, env(30));
    d.write([0xf4, 0x25]); // osrs_t x1, osrs_p x1, forced (01)
    expect(regs(d, 0xf4, 1)[0] & 3).toBe(0);
    const r = regs(d, 0xfa, 3);
    const adcT = (r[0] << 12) | (r[1] << 4) | (r[2] >> 4);
    expect(Math.abs(compensateT(BOSCH_TRIM, adcT).t / 100 - 30)).toBeLessThan(0.02);
  });
  it('osrs_t = 0 skips temperature: reads 0x80000; osrs_p = 0 skips pressure', () => {
    const d = new BoschEnv(0x76, 0x58, env());
    d.write([0xf4, 0x07]); // osrs_t 0, osrs_p x1, normal
    expect(regs(d, 0xfa, 3)).toEqual([0x80, 0, 0]);
    d.write([0xf4, 0x23]); // osrs_t x1, osrs_p 0, normal
    expect(regs(d, 0xf7, 3)).toEqual([0x80, 0, 0]);
  });
  it('BMP280 has no humidity: data registers 0xFD.. stay out of the map it answers with (reads 0)', () => {
    const d = new BoschEnv(0x76, 0x58, env());
    d.write([0xf4, 0x27]);
    expect(regs(d, 0xfd, 2)[0]).toBe(0x80); // reset value untouched, never converted
  });
  it('soft reset 0xB6 on 0xE0 returns to sleep; other values do nothing', () => {
    const d = new BoschEnv(0x76, 0x58, env());
    d.write([0xf4, 0x27]);
    d.write([0xe0, 0x00]);
    expect(regs(d, 0xf4, 1)[0]).toBe(0x27);
    d.write([0xe0, 0xb6]);
    expect(regs(d, 0xf4, 1)[0]).toBe(0);
  });
  it('raw words are 20 bit (T, P) and 16 bit (H)', () => {
    const r = rawFromEnvironment(BOSCH_TRIM, 24, 1013.25, 50);
    expect(r.adcT).toBeGreaterThan(0); expect(r.adcT).toBeLessThan(1 << 20);
    expect(r.adcP).toBeLessThan(1 << 20); expect(r.adcH).toBeLessThan(1 << 16);
  });
});

describe('through a sketch: Adafruit_BMP280 / Adafruit_BME280 over the wired I2C bus', () => {
  const run = (code: string, mutate?: (p: ReturnType<typeof sample>) => void) => {
    const p = sample();
    mutate?.(p);
    const board = p.boards[0];
    p.fileGroups[board.activeFileGroupId!] = [{ name: 'sketch.ino', content: code }] as never;
    const e = new SimulationEngine(p);
    for (let i = 0; i < 60; i++) e.step(50);
    return e.getSerialLogs()[board.id] ?? '';
  };
  const sample = () => normalizeTcsProject(JSON.parse(JSON.stringify(DEMO_PROJECTS.find((d) => d.id === 'esp32-weather-station')!.project))).project;
  const bmpSketch = (cls: string, extra = '') => `#include <Wire.h>
#include <${cls}.h>
${cls} s;
void setup() { Serial.begin(115200); Wire.begin(21, 22); bool ok = s.begin(0x76); Serial.print("begin="); Serial.println(ok ? 1 : 0);
  if (ok) { Serial.print("T="); Serial.println(s.readTemperature()); Serial.print("P="); Serial.println(s.readPressure()); ${extra} } }
void loop() {}
`;
  it('BMP280 library reads the temperature and pressure set on the part', () => {
    const out = run(bmpSketch('Adafruit_BMP280'), (p) => { p.components.find((c) => c.id === 'bmp1')!.props = { temperatureC: 31.25, pressureHpa: 1000 }; });
    expect(out).toContain('begin=1');
    expect(Number(/T=(-?[\d.]+)/.exec(out)![1])).toBeCloseTo(31.25, 1);
    expect(Number(/P=([\d.]+)/.exec(out)![1])).toBeCloseTo(100000, -1);
  });
  it('begin() fails when SDA is unwired, or at the wrong address', () => {
    expect(run(bmpSketch('Adafruit_BMP280'), (p) => { p.wires = p.wires.filter((w) => !(w.id === 'wx3')); })).toContain('begin=0');
    expect(run(bmpSketch('Adafruit_BMP280').replace('0x76', '0x77'))).toContain('begin=0');
  });
  it('unpowered sensor: begin() fails', () => {
    expect(run(bmpSketch('Adafruit_BMP280'), (p) => { p.wires = p.wires.filter((w) => w.id !== 'wx1'); })).toContain('begin=0');
  });
  it('readAltitude follows the Adafruit formula 44330 (1 - (P/sea)^0.1903)', () => {
    const out = run(bmpSketch('Adafruit_BMP280', 'Serial.print("A="); Serial.println(s.readAltitude(1013.25));'), (p) => { p.components.find((c) => c.id === 'bmp1')!.props = { temperatureC: 20, pressureHpa: 900 }; });
    const a = Number(/A=(-?[\d.]+)/.exec(out)![1]);
    expect(a).toBeCloseTo(44330 * (1 - Math.pow(900 / 1013.25, 0.1903)), 0);
  });
  it('BME280 library also reads humidity', () => {
    const out = run(bmpSketch('Adafruit_BME280', 'Serial.print("H="); Serial.println(s.readHumidity());').replace('bmp1', 'bme1'), (p) => {
      const c = p.components.find((x) => x.id === 'bmp1')!; c.kind = 'bme280' as never; c.props = { temperatureC: 22, pressureHpa: 1005, humidity: 63 };
    });
    expect(out).toContain('begin=1');
    expect(Number(/H=([\d.]+)/.exec(out)![1])).toBeCloseTo(63, 0);
  });
});
