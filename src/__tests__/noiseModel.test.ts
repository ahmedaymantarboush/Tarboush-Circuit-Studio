// Seeded noise (N1). Golden values are closed-form: Johnson noise sqrt(4 k T R B), normal statistics, and the
// AM2302 datasheet repeatability bound (+-0.2 C, +-1 %RH). Off must be exactly clean.
import { describe, expect, it } from 'vitest';
import { seededNormal, seededUniform, thermalNoiseVoltageRms } from '../simulation/noise';
import { dhtReading } from '../simulation/sensorNoise';
import { circuit, run, wire } from './golden/harness';
import { createSpiceMemory, solveCircuitElectricalNetwork } from '../simulation/spiceSolver';
import { NAR, NEN } from '../services/noiseStrings';

describe('noise generator', () => {
  it('is a pure function of seed, key and index', () => {
    expect(seededNormal(7, 'r1', 3)).toBe(seededNormal(7, 'r1', 3));
    expect(seededNormal(7, 'r1', 3)).not.toBe(seededNormal(8, 'r1', 3));
    expect(seededNormal(7, 'r1', 3)).not.toBe(seededNormal(7, 'r2', 3));
    expect(seededNormal(7, 'r1', 3)).not.toBe(seededNormal(7, 'r1', 4));
  });
  it('uniform stays in (0,1); normal has mean 0 and standard deviation 1', () => {
    const n = 20000; let sum = 0; let sq = 0;
    for (let i = 0; i < n; i++) {
      const u = seededUniform(1, 'k', i); expect(u > 0 && u < 1).toBe(true);
      const x = seededNormal(1, 'k', i); sum += x; sq += x * x;
    }
    expect(Math.abs(sum / n)).toBeLessThan(0.03);
    expect(Math.abs(Math.sqrt(sq / n) - 1)).toBeLessThan(0.03);
  });
  it('Johnson noise of 1 kOhm is 4.07 nV per root hertz at 300 K', () => {
    expect(thermalNoiseVoltageRms(1000, 1)).toBeCloseTo(4.07e-9, 11);
    expect(thermalNoiseVoltageRms(4000, 1)).toBeCloseTo(2 * thermalNoiseVoltageRms(1000, 1), 15);
  });
});

describe('resistor thermal noise in the solver', () => {
  // 5 V across two 1 MOhm resistors: the midpoint sees sqrt(4kT (R1||R2) B), B = 1/(2 dt) = 25 Hz at dt = 0.02 s.
  const divider = (noise?: { enabled: boolean; seed: number }) => {
    const p = circuit([{ id: 'v', kind: 'power-5v' }, { id: 'g', kind: 'power-gnd' },
      { id: 'r1', kind: 'resistor', props: { resistance: 1e6 } }, { id: 'r2', kind: 'resistor', props: { resistance: 1e6 } }],
    [wire('1', ['v', 'OUT'], ['r1', 'A']), wire('2', ['r1', 'B'], ['r2', 'A']), wire('3', ['r2', 'B'], ['g', 'GND'])]);
    if (noise) (p as { simulation?: unknown }).simulation = { noise };
    return run(p, 600, 0.02).trace.map((t) => t.nodeVoltages['r1:B']);
  };

  it('off: every frame is exactly the clean divider value', () => {
    const v = divider();
    for (const x of v) expect(x).toBe(v[0]); // identical every frame (reported to 1 mV when noise is off)
    expect(Math.abs(v[0] - 2.5)).toBeLessThan(0.002);
    expect(divider({ enabled: false, seed: 5 })).toEqual(v);
  });

  it('on: scatter matches sqrt(4kT R B) for the Thevenin resistance and is centred on the clean value', () => {
    const v = divider({ enabled: true, seed: 5 });
    const mean = v.reduce((a, b) => a + b, 0) / v.length;
    const sd = Math.sqrt(v.reduce((a, b) => a + (b - mean) ** 2, 0) / v.length);
    const expected = thermalNoiseVoltageRms(5e5, 25);
    expect(Math.abs(mean - 2.5)).toBeLessThan(0.002); // clean value, within the 1 nS node leakage the solver adds on 1 MOhm
    expect(Math.abs(sd - expected) / expected).toBeLessThan(0.15);
    expect(sd).toBeLessThan(1e-5); // honest: microvolt scale, not a visible wobble
  });

  it('same seed, same trace; a different seed, a different trace', () => {
    expect(divider({ enabled: true, seed: 5 })).toEqual(divider({ enabled: true, seed: 5 }));
    expect(divider({ enabled: true, seed: 5 })).not.toEqual(divider({ enabled: true, seed: 6 }));
  });
});

describe('DHT22 reading noise (AM2302 repeatability)', () => {
  const proj = (noise?: { enabled: boolean; seed: number }, kind = 'dht22') => {
    const p = circuit([{ id: 'dht1', kind, props: { temperatureC: 25, humidity: 50 } }], []);
    if (noise) (p as { simulation?: unknown }).simulation = { noise };
    return p;
  };
  const series = (p: ReturnType<typeof proj>) => Array.from({ length: 300 }, (_, i) => dhtReading(p, i * 2000));

  it('off or disabled: exactly the set values', () => {
    for (const r of series(proj())) expect(r).toEqual({ tempC: 25, humidity: 50 });
    for (const r of series(proj({ enabled: false, seed: 3 }))) expect(r).toEqual({ tempC: 25, humidity: 50 });
  });
  it('on: stays inside the datasheet repeatability (plus 0.1 resolution), varies, and is not constant', () => {
    const s = series(proj({ enabled: true, seed: 3 }));
    for (const r of s) {
      expect(Math.abs(r.tempC - 25)).toBeLessThanOrEqual(0.3 + 1e-9);
      expect(Math.abs(r.humidity - 50)).toBeLessThanOrEqual(1.5 + 1e-9);
    }
    expect(new Set(s.map((r) => r.tempC)).size).toBeGreaterThan(2);
    expect(Math.abs(s.reduce((a, r) => a + r.tempC, 0) / s.length - 25)).toBeLessThan(0.05);
  });
  it('same seed same readings; one reading per 2 s sample period', () => {
    expect(series(proj({ enabled: true, seed: 3 }))).toEqual(series(proj({ enabled: true, seed: 3 })));
    const p = proj({ enabled: true, seed: 3 });
    expect(dhtReading(p, 100)).toEqual(dhtReading(p, 1900));
  });
  it('a dht11 reports whole degrees and whole percent (Aosong sheet: resolution 1), even when the part is set to fractions', () => {
    const p = proj({ enabled: false, seed: 1 }, 'dht11');
    const set = (t: number, h: number) => { p.components.find((c) => c.kind === 'dht11')!.props = { temperatureC: t, humidity: h }; return dhtReading(p, 0); };
    expect(set(23.4, 48.4)).toEqual({ tempC: 23, humidity: 48 });
    expect(set(23.6, 48.6)).toEqual({ tempC: 24, humidity: 49 });
    expect(set(30, 55)).toEqual({ tempC: 30, humidity: 55 });
  });
  it('a dht22 keeps its tenths with noise off (0.1 resolution is not applied to the set value)', () => {
    const p = proj({ enabled: false, seed: 1 }, 'dht22');
    p.components.find((c) => c.kind === 'dht22')!.props = { temperatureC: 23.46, humidity: 48.44 };
    expect(dhtReading(p, 0)).toEqual({ tempC: 23.46, humidity: 48.44 });
  });
  it('a dht11 gets no noise (no repeatability figure was read for it)', () => {
    for (const r of series(proj({ enabled: true, seed: 3 }, 'dht11'))) expect(r).toEqual({ tempC: 25, humidity: 50 });
  });
});

describe('noise guards (mutation-hardening)', () => {
  it('uniform is (hash + 0.5) / 2^32, so it can never be 0 and log(u1) in Box-Muller stays finite', () => {
    for (let i = 0; i < 2000; i++) {
      const u = seededUniform(9, 'g', i);
      const h = u * 4294967296 - 0.5;
      expect(Math.abs(h - Math.round(h))).toBeLessThan(1e-3);
      expect(u).toBeGreaterThan(0);
      expect(Number.isFinite(seededNormal(9, 'g', i))).toBe(true);
    }
  });

  const dhtProj = (temperatureC: number, humidity: number) => {
    const p = circuit([{ id: 'dht1', kind: 'dht22', props: { temperatureC, humidity } }], []);
    (p as { simulation?: unknown }).simulation = { noise: { enabled: true, seed: 11 } };
    return p;
  };

  it('humidity is clamped to 0..100 and actually reaches the clamp at both ends', () => {
    const hi = Array.from({ length: 400 }, (_, i) => dhtReading(dhtProj(25, 100), i * 2000).humidity);
    const lo = Array.from({ length: 400 }, (_, i) => dhtReading(dhtProj(25, 0), i * 2000).humidity);
    expect(Math.max(...hi)).toBe(100);
    expect(Math.min(...lo)).toBe(0);
    for (const h of [...hi, ...lo]) expect(h >= 0 && h <= 100).toBe(true);
    expect(hi.some((h) => h < 100)).toBe(true); // below the clamp it still varies
  });

  it('readings are rounded to the sensor\'s 0.1 resolution', () => {
    for (let i = 0; i < 400; i++) {
      const r = dhtReading(dhtProj(25.04, 50.03), i * 2000);
      expect(Math.abs(r.tempC * 10 - Math.round(r.tempC * 10))).toBeLessThan(1e-9);
      expect(Math.abs(r.humidity * 10 - Math.round(r.humidity * 10))).toBeLessThan(1e-9);
    }
  });

  it('the DC operating point is never noisy: noise on or off gives the same dcOp solution, bit for bit', () => {
    const base = () => circuit([{ id: 'v', kind: 'power-5v' }, { id: 'g', kind: 'power-gnd' },
      { id: 'r1', kind: 'resistor', props: { resistance: 1e6 } }, { id: 'r2', kind: 'resistor', props: { resistance: 1e6 } }],
    [wire('1', ['v', 'OUT'], ['r1', 'A']), wire('2', ['r1', 'B'], ['r2', 'A']), wire('3', ['r2', 'B'], ['g', 'GND'])]);
    const off = base();
    const on = base();
    (on as { simulation?: unknown }).simulation = { noise: { enabled: true, seed: 5 } };
    const solve = (p: ReturnType<typeof base>) => solveCircuitElectricalNetwork(p, {}, createSpiceMemory(), 0.02, [], [], { dcOp: true }).nodeVoltages;
    expect(solve(on)).toEqual(solve(off));
  });
});

describe('noise panel text is honest', () => {
  it('EN and AR say repeatability (not accuracy), give the wider accuracy, flag the 3-sigma assumption, and describe the op-amp start-up offset', () => {
    expect(NEN.notConnected).toContain('repeatability');
    expect(NEN.notConnected).toContain('0.5 °C and 2 %');
    expect(NEN.notConnected).toContain('3-sigma');
    expect(NEN.notConnected).toContain('start-up offset (up to 2 mV, different per part)');
    expect(NAR.notConnected).toContain('التكرارية');
    expect(NAR.notConnected).toContain('٣ سيجما');
    expect(NAR.notConnected).toContain('٢ ملي فولت');
    expect(NAR.notConnected).not.toContain('دقتها');
  });
});
