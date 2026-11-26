// Seeded noise (N1). Golden values are closed-form: Johnson noise sqrt(4 k T R B), normal statistics, and the
// AM2302 datasheet repeatability bound (+-0.2 C, +-1 %RH). Off must be exactly clean.
import { describe, expect, it } from 'vitest';
import { seededNormal, seededUniform, thermalNoiseVoltageRms } from '../simulation/noise';
import { dhtReading } from '../simulation/sensorNoise';
import { circuit, run, wire } from './golden/harness';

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
  it('a dht11 gets no noise (no repeatability figure was read for it)', () => {
    for (const r of series(proj({ enabled: true, seed: 3 }, 'dht11'))) expect(r).toEqual({ tempC: 25, humidity: 50 });
  });
});
