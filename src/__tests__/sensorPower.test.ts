// Powered-sensor rule and the missing sensor outputs (rain, sound, ACS712, TCRT5000, open-collector Hall).
// A sensor drives its output only when VCC-GND is inside the supply range of its sheet; otherwise its output pins float.
import { describe, expect, it } from 'vitest';
import { COMPONENT_CATALOG } from '../catalog/componentCatalog';
import { circuit, run, wire } from './golden/harness';
import { probeStats, solveCircuitElectricalNetwork, createSpiceMemory } from '../simulation/spiceSolver';
import { registerBehaviorModule } from '../simulation/models/host';

const volts = (kind: string, props: Record<string, unknown>, vcc: number | null, opts: { pull?: [string, number, number] } = {}) => {
  const comps: object[] = [{ id: 'g', kind: 'power-gnd' }, { id: 's', kind, props }];
  const ws = [wire('1', ['s', 'GND'], ['g', 'GND'])];
  if (vcc !== null) { comps.push({ id: 'v', kind: 'power-5v', props: { voltage: vcc } }); ws.push(wire('2', ['v', 'OUT'], ['s', 'VCC'])); }
  if (opts.pull) { // [pin, ohm, rail volts]: resistor from the rail to the pin
    comps.push({ id: 'vp', kind: 'power-5v', props: { voltage: opts.pull[2] } }, { id: 'rp', kind: 'resistor', props: { resistance: opts.pull[1] } });
    ws.push(wire('3', ['vp', 'OUT'], ['rp', 'A']), wire('4', ['rp', 'B'], ['s', opts.pull[0]]));
  }
  const t: any = run(circuit(comps as never, ws), 5).tel;
  return { v: t.nodeVoltages as Record<string, number>, faults: (t.faults ?? []).map((f: any) => f.id) as string[] };
};
const near = (a: number, b: number, tol = 0.005) => Math.abs(a - b) < tol;

describe('unpowered rule: output only inside the sheet supply range', () => {
  const cases: Array<[string, Record<string, unknown>, string, number, number, number]> = [
    // kind, props, out pin, min V, max V, expected output when on
    ['pir-hcsr501', { motion: true }, 'OUT', 4.5, 20, 3.3],
    ['lm35', { temperatureC: 25 }, 'OUT', 4, 30, 0.25],
    ['tmp36', { temperatureC: 25 }, 'OUT', 2.7, 5.5, 0.75],
  ];
  for (const [kind, props, pin, lo, hi, on] of cases) {
    it(`${kind}: VCC unconnected gives no output`, () => { expect(volts(kind, props, null).v[`s:${pin}`]).toBeLessThan(0.05); });
    it(`${kind}: just under ${lo} V gives no output, at ${lo} V and at ${hi} V it drives ${on} V`, () => {
      expect(volts(kind, props, lo - 0.3).v[`s:${pin}`]).toBeLessThan(0.05);
      expect(near(volts(kind, props, lo).v[`s:${pin}`], on)).toBe(true);
      expect(near(volts(kind, props, hi).v[`s:${pin}`], on)).toBe(true);
      expect(volts(kind, props, hi + 0.1).v[`s:${pin}`]).toBeLessThan(0.05);
    });
  }
  it('tmp36 above 5.5 V is out of range: no output at 7 V', () => { expect(volts('tmp36', { temperatureC: 25 }, 7).v['s:OUT']).toBeLessThan(0.05); });
  it('an unpowered sensor with VCC floating reports a warning naming it', () => {
    expect(volts('pir-hcsr501', { motion: true }, null).faults).toContain('sensor-unpowered-s');
    expect(volts('pir-hcsr501', { motion: true }, 5).faults).not.toContain('sensor-unpowered-s');
  });
});

describe('ACS712 (sheet: zero current 0.5 x VCC, 185 mV/A for the 5 A part, ratiometric, 4.5 to 5.5 V)', () => {
  for (const [a, v] of [[0, 2.5], [2, 2.87], [-2, 2.13], [5, 3.425], [-5, 1.575]] as const) {
    it(`${a} A at 5 V reads ${v} V within 5 mV`, () => { expect(near(volts('acs712', { currentAmps: a }, 5).v['s:OUT'], v)).toBe(true); });
  }
  it('ratiometric: at 4.5 V and 0 A it reads 2.25 V, at 5.5 V and 0 A 2.75 V', () => {
    expect(near(volts('acs712', { currentAmps: 0 }, 4.5).v['s:OUT'], 2.25)).toBe(true);
    expect(near(volts('acs712', { currentAmps: 0 }, 5.5).v['s:OUT'], 2.75)).toBe(true);
  });
  it('3 V is out of range: no output', () => { expect(volts('acs712', { currentAmps: 0 }, 3).v['s:OUT']).toBeLessThan(0.05); });
});

describe('A3144 Hall switch is open collector (sheet: VOUT(SAT) 175 mV at 20 mA, leakage under 1 uA)', () => {
  it('magnet present: OUT saturates low, 10 kohm pull-up to 5 V reads under 0.02 V', () => {
    expect(volts('hall-sensor', { magnetPresent: true }, 5, { pull: ['OUT', 10000, 5] }).v['s:OUT']).toBeLessThan(0.02);
  });
  it('no magnet: OUT floats up to the pull-up, 10 kohm to 5 V reads 5 V within 20 mV', () => {
    expect(near(volts('hall-sensor', { magnetPresent: false }, 5, { pull: ['OUT', 10000, 5] }).v['s:OUT'], 5, 0.02)).toBe(true);
  });
  it('no magnet with a 3.3 V pull-up reads 3.3 V (not forced to a fixed level)', () => {
    expect(near(volts('hall-sensor', { magnetPresent: false }, 5, { pull: ['OUT', 10000, 3.3] }).v['s:OUT'], 3.3, 0.02)).toBe(true);
  });
  it('powered below 4.5 V: the output does not switch (floats to the pull-up even with the magnet)', () => {
    expect(volts('hall-sensor', { magnetPresent: true }, 3, { pull: ['OUT', 10000, 5] }).v['s:OUT']).toBeGreaterThan(4.9);
  });
});

describe('rain, sound and TCRT5000 outputs (illustrative curves; DO polarity unverified)', () => {
  it('rain: AO = 3.3 V - 3.0 V x wetness; DO low at 50 percent and above', () => {
    expect(near(volts('rain-sensor', { wetnessPct: 0 }, 5).v['s:AO'], 3.3)).toBe(true);
    expect(near(volts('rain-sensor', { wetnessPct: 100 }, 5).v['s:AO'], 0.3)).toBe(true);
    expect(near(volts('rain-sensor', { wetnessPct: 49 }, 5).v['s:DO'], 3.3)).toBe(true);
    expect(near(volts('rain-sensor', { wetnessPct: 50 }, 5).v['s:DO'], 0)).toBe(true);
  });
  it('sound: AO = 0.2 V + 3.0 V x (dB - 20) / 90 (0.2 to 3.2 V); DO high at 80 dB and above', () => {
    expect(near(volts('sound-sensor', { soundDb: 20 }, 5).v['s:AO'], 0.2)).toBe(true);
    expect(near(volts('sound-sensor', { soundDb: 65 }, 5).v['s:AO'], 1.7)).toBe(true);
    expect(near(volts('sound-sensor', { soundDb: 110 }, 5).v['s:AO'], 3.2)).toBe(true);
    expect(near(volts('sound-sensor', { soundDb: 79 }, 5).v['s:DO'], 0)).toBe(true);
    expect(near(volts('sound-sensor', { soundDb: 80 }, 5).v['s:DO'], 3.3)).toBe(true);
  });
  it('tcrt5000: over a black line AO 3.0 V and DO 3.3 V; over white AO 0.4 V and DO 0 V', () => {
    expect(near(volts('tcrt5000', { onBlackLine: true }, 5).v['s:AO'], 3.0)).toBe(true);
    expect(near(volts('tcrt5000', { onBlackLine: true }, 5).v['s:DO'], 3.3)).toBe(true);
    expect(near(volts('tcrt5000', { onBlackLine: false }, 5).v['s:AO'], 0.4)).toBe(true);
    expect(near(volts('tcrt5000', { onBlackLine: false }, 5).v['s:DO'], 0)).toBe(true);
  });
  it('each of the three has no output with VCC unconnected', () => {
    expect(volts('rain-sensor', { wetnessPct: 0 }, null).v['s:AO']).toBeLessThan(0.05);
    expect(volts('sound-sensor', { soundDb: 65 }, null).v['s:AO']).toBeLessThan(0.05);
    expect(volts('tcrt5000', { onBlackLine: true }, null).v['s:AO']).toBeLessThan(0.05);
  });
});

describe('rain-sensor and sound-sensor pins', () => {
  it('rain-sensor and sound-sensor pins: pin order matches the opened page for rain, KY-037 order unverified', () => {
    const ids = (k: string) => (COMPONENT_CATALOG.find((c) => c.kind === k) as any).pins.map((p: any) => p.id);
    expect(ids('rain-sensor')).toEqual(['VCC', 'GND', 'DO', 'AO']);
    expect(ids('sound-sensor').sort()).toEqual(['AO', 'DO', 'GND', 'VCC']);
  });
});

describe('conditioning: sensor supply sweep', () => {
  it('sweeping VCC 0 to 30 V in 0.5 V steps keeps every sensor output finite and bounded for all powered sensors', () => {
    for (const kind of ['pir-hcsr501', 'lm35', 'tmp36', 'acs712', 'hall-sensor', 'soil-moisture', 'rain-sensor', 'sound-sensor', 'tcrt5000', 'mq2-gas', 'mq135-air']) {
      for (let v = 0; v <= 30; v += 0.5) {
        const r = volts(kind, {}, v);
        for (const x of Object.values(r.v)) { expect(Number.isFinite(x as number)).toBe(true); expect(Math.abs(x as number)).toBeLessThan(40); }
      }
    }
  });
});

describe('mutation survivors: scaling, saturation resistance and the Hall upper bound', () => {
  it('acs712 is ratiometric in sensitivity too: +2 A at 4.5 V reads 2.25 V + 2 x 0.185 x 0.9 = 2.583 V', () => {
    expect(near(volts('acs712', { currentAmps: 2 }, 4.5).v['s:OUT'], 2.583)).toBe(true);
  });
  it('acs712 below 4.5 V is out of range: no output at 4.0 V and 4.4 V, output at 4.5 V', () => {
    expect(volts('acs712', { currentAmps: 0 }, 4.0).v['s:OUT']).toBeLessThan(0.05);
    expect(volts('acs712', { currentAmps: 0 }, 4.4).v['s:OUT']).toBeLessThan(0.05);
    expect(volts('acs712', { currentAmps: 0 }, 4.5).v['s:OUT']).toBeGreaterThan(2);
  });
  it('acs712 above 5.5 V is out of range: no output at 6 V', () => { expect(volts('acs712', { currentAmps: 0 }, 6).v['s:OUT']).toBeLessThan(0.05); });
  it('hall magnet saturation is 175 mV at 20 mA: 5 V through 225 ohm reads about 0.175 V', () => {
    const v = volts('hall-sensor', { magnetPresent: true }, 5, { pull: ['OUT', 225, 5] }).v['s:OUT'];
    expect(near(v, 0.1875, 0.01)).toBe(true);
  });
  it('hall above 24 V is out of range: with the magnet and a 10 kohm pull-up to 5 V the output does not switch at 25 V', () => {
    expect(volts('hall-sensor', { magnetPresent: true }, 25, { pull: ['OUT', 10000, 5] }).v['s:OUT']).toBeGreaterThan(4.9);
  });
});

describe('power qualification uses the real transient state with every gated sensor off (Security regressions)', () => {
  it('a sensor cannot power itself: rain AO wired to its own VCC with only GND connected stays off, with a warning', () => {
    const comps = [{ id: 'g', kind: 'power-gnd' }, { id: 's', kind: 'rain-sensor', props: { wetnessPct: 0 } }];
    const ws = [wire('1', ['s', 'GND'], ['g', 'GND']), wire('2', ['s', 'AO'], ['s', 'VCC'])];
    const t: any = run(circuit(comps as never, ws), 5).tel;
    expect(t.nodeVoltages['s:VCC']).toBeLessThan(0.05);
    expect(t.nodeVoltages['s:AO']).toBeLessThan(0.05);
    expect((t.faults ?? []).map((f: any) => f.id)).toContain('sensor-unpowered-s');
  });
  it('a sensor cannot power itself through DO either, or through a second sensor loop', () => {
    const comps = [{ id: 'g', kind: 'power-gnd' }, { id: 'a', kind: 'mq2-gas', props: { ppm: 1000 } }, { id: 'b', kind: 'rain-sensor', props: { wetnessPct: 0 } }];
    const ws = [wire('1', ['a', 'GND'], ['g', 'GND']), wire('2', ['b', 'GND'], ['g', 'GND']), wire('3', ['a', 'DO'], ['b', 'VCC']), wire('4', ['b', 'AO'], ['a', 'VCC'])];
    const t: any = run(circuit(comps as never, ws), 5).tel;
    expect(t.nodeVoltages['a:VCC']).toBeLessThan(0.05);
    expect(t.nodeVoltages['b:VCC']).toBeLessThan(0.05);
  });
  it('PIR on a slowly charging capacitor (5 V, 1 kohm, 1000 uF): OUT follows the real VCC, not the future steady state', () => {
    const comps = [{ id: 'g', kind: 'power-gnd' }, { id: 'v', kind: 'power-5v', props: { voltage: 5 } }, { id: 'r', kind: 'resistor', props: { resistance: 1000 } },
      { id: 'c', kind: 'capacitor-ceramic', props: { capacitanceUf: 1000 } }, { id: 's', kind: 'pir-hcsr501', props: { motion: true } }];
    const ws = [wire('1', ['v', 'OUT'], ['r', 'A']), wire('2', ['r', 'B'], ['c', 'A']), wire('3', ['c', 'B'], ['g', 'GND']), wire('4', ['c', 'A'], ['s', 'VCC']), wire('5', ['s', 'GND'], ['g', 'GND'])];
    const first: any = run(circuit(comps as never, ws), 1, 0.001).tel;
    expect(first.nodeVoltages['s:VCC']).toBeLessThan(0.5);
    expect(first.nodeVoltages['s:OUT']).toBeLessThan(0.05);
    // after several time constants (1 s each) VCC is above 4.5 V and OUT is on
    const late: any = run(circuit(comps as never, ws), 5000, 0.001).tel;
    expect(late.nodeVoltages['s:VCC']).toBeGreaterThan(4.5);
    expect(near(late.nodeVoltages['s:OUT'], 3.3)).toBe(true);
  });
});

describe('Security round 2: local GND, bounded probes, side-effect-free probes', () => {
  const shifted = (kind: string, props: Record<string, unknown>, vcc: number, gnd: number) => {
    const comps = [{ id: 'g', kind: 'power-gnd' }, { id: 'v', kind: 'power-5v', props: { voltage: vcc } }, { id: 'u', kind: 'power-5v', props: { voltage: gnd } }, { id: 's', kind, props }];
    const ws = [wire('1', ['v', 'OUT'], ['s', 'VCC']), wire('2', ['u', 'OUT'], ['s', 'GND'])];
    return (run(circuit(comps as never, ws), 5).tel as any).nodeVoltages as Record<string, number>;
  };
  it('ACS712 with VCC 7 V and its GND at 2 V (supply 5 V, in range) reads 2 V + 2.5 V = 4.5 V at 0 A', () => {
    expect(near(shifted('acs712', { currentAmps: 0 }, 7, 2)['s:OUT'], 4.5)).toBe(true);
  });
  it('LM35 and PIR outputs are also referenced to the sensor GND: 2 V + 0.25 V and 2 V + 3.3 V', () => {
    expect(near(shifted('lm35', { temperatureC: 25 }, 7, 2)['s:OUT'], 2.25)).toBe(true);
    expect(near(shifted('pir-hcsr501', { motion: true }, 7, 2)['s:OUT'], 5.3)).toBe(true);
  });
  it('shifted supply out of range (VCC 7 V, GND 5 V: 2 V across the part) leaves the output off', () => {
    expect(shifted('lm35', { temperatureC: 25 }, 7, 5)['s:OUT']).toBeLessThan(0.05);
  });
  const relayRig = (withSensor: boolean) => {
    const comps: object[] = [{ id: 'v', kind: 'power-5v', props: { voltage: 5 } }, { id: 'g', kind: 'power-gnd' }, { id: 'ry', kind: 'relay-1ch', props: { activeLow: true } }];
    const ws = [wire('1', ['v', 'OUT'], ['ry', 'VCC']), wire('2', ['g', 'GND'], ['ry', 'GND'])];
    if (withSensor) { comps.push({ id: 's', kind: 'lm35', props: { temperatureC: 25 } }); ws.push(wire('3', ['v', 'OUT'], ['s', 'VCC']), wire('4', ['s', 'GND'], ['g', 'GND']), wire('5', ['s', 'OUT'], ['ry', 'IN'])); }
    else ws.push(wire('3', ['g', 'GND'], ['ry', 'IN']));
    return circuit(comps as never, ws);
  };
  it('a relay fed by a sensor costs at most two probe solves per frame (was 5)', () => {
    const before = probeStats.solves;
    run(relayRig(true), 1);
    expect(probeStats.solves - before).toBeLessThanOrEqual(2);
    const b2 = probeStats.solves;
    run(relayRig(false), 1);
    expect(probeStats.solves - b2).toBeLessThanOrEqual(1);
  });
  it('a project with no gated sensor and no relay starts no probe', () => {
    const b = probeStats.solves;
    run(circuit([{ id: 'g', kind: 'power-gnd' }, { id: 'v', kind: 'power-5v' }, { id: 'r', kind: 'resistor', props: { resistance: 1000 } }] as never, [wire('1', ['v', 'OUT'], ['r', 'A']), wire('2', ['r', 'B'], ['g', 'GND'])]), 3);
    expect(probeStats.solves).toBe(b);
  });
  it('a relay input driven by a powered sensor still follows it (probe B has the sensor on)', () => {
    const t: any = run(relayRig(true), 3).tel;
    expect(t.nodeVoltages['s:OUT']).toBeGreaterThan(0.2);
  });
  it('probes are side-effect free: a behavioural part is created once and the neopixel callback is not called by probes', () => {
    let creates = 0;
    registerBehaviorModule('mpu6050-gy521', { create: () => { creates++; return { step() {} }; } } as never);
    const comps: object[] = [{ id: 'g', kind: 'power-gnd' }, { id: 'v', kind: 'power-5v' }, { id: 'm', kind: 'mpu6050-gy521' }, { id: 's', kind: 'lm35', props: { temperatureC: 25 } }, { id: 'ry', kind: 'relay-1ch', props: { activeLow: true } }];
    const ws = [wire('1', ['v', 'OUT'], ['m', 'VCC']), wire('2', ['g', 'GND'], ['m', 'GND']), wire('3', ['v', 'OUT'], ['s', 'VCC']), wire('4', ['s', 'GND'], ['g', 'GND']),
      wire('5', ['v', 'OUT'], ['ry', 'VCC']), wire('6', ['g', 'GND'], ['ry', 'GND']), wire('7', ['s', 'OUT'], ['ry', 'IN'])];
    const before = probeStats.solves;
    run(circuit(comps as never, ws), 1);
    expect(probeStats.solves - before).toBeGreaterThan(0);
    expect(creates).toBe(1);
  });
  it('a probe that does not converge turns every gated sensor off with a warning instead of trusting it', () => {
    const comps = [{ id: 'g', kind: 'power-gnd' }, { id: 'v', kind: 'power-5v' }, { id: 's', kind: 'lm35', props: { temperatureC: 25 } }];
    const ws = [wire('1', ['v', 'OUT'], ['s', 'VCC']), wire('2', ['s', 'GND'], ['g', 'GND'])];
    const t: any = solveCircuitElectricalNetwork(circuit(comps as never, ws), {}, createSpiceMemory(), 0.02, [], [], { maxIterations: 0 });
    expect((t.faults ?? []).map((f: any) => f.id)).toContain('sensor-unpowered-s');
  });
});

describe('Security round 2: extra coverage for probe sharing', () => {
  it('a 2-channel relay with both inputs fed by sensors still costs at most two probe solves per frame', () => {
    const comps: object[] = [{ id: 'v', kind: 'power-5v', props: { voltage: 5 } }, { id: 'g', kind: 'power-gnd' }, { id: 'ry', kind: 'relay-2ch', props: { activeLow: true } },
      { id: 's1', kind: 'lm35' }, { id: 's2', kind: 'tmp36' }];
    const ws = [wire('1', ['v', 'OUT'], ['ry', 'VCC']), wire('2', ['g', 'GND'], ['ry', 'GND']), wire('3', ['v', 'OUT'], ['s1', 'VCC']), wire('4', ['s1', 'GND'], ['g', 'GND']),
      wire('5', ['v', 'OUT'], ['s2', 'VCC']), wire('6', ['s2', 'GND'], ['g', 'GND']), wire('7', ['s1', 'OUT'], ['ry', 'IN1']), wire('8', ['s2', 'OUT'], ['ry', 'IN2'])];
    const b = probeStats.solves;
    run(circuit(comps as never, ws), 1);
    expect(probeStats.solves - b).toBeLessThanOrEqual(2);
    expect(probeStats.solves - b).toBeGreaterThanOrEqual(1);
  });
  it('the neopixel current callback is called by the real solve only, not by the probes', () => {
    const calls = { n: 0 };
    const cb = () => { calls.n++; return [[255, 255, 255]] as Array<[number, number, number]>; };
    const base: object[] = [{ id: 'v', kind: 'power-5v' }, { id: 'g', kind: 'power-gnd' }, { id: 'n', kind: 'neopixel-single' }];
    const bw = [wire('1', ['v', 'OUT'], ['n', 'VDD']), wire('2', ['g', 'GND'], ['n', 'GND'])];
    solveCircuitElectricalNetwork(circuit(base as never, bw), {}, createSpiceMemory(), 0.02, [], [], { neopixelPixels: cb });
    const plain = calls.n;
    calls.n = 0;
    const comps = [...base, { id: 's', kind: 'lm35' }];
    const ws = [...bw, wire('3', ['v', 'OUT'], ['s', 'VCC']), wire('4', ['s', 'GND'], ['g', 'GND'])];
    const b = probeStats.solves;
    solveCircuitElectricalNetwork(circuit(comps as never, ws), {}, createSpiceMemory(), 0.02, [], [], { neopixelPixels: cb });
    expect(probeStats.solves - b).toBeGreaterThan(0);
    expect(plain).toBeGreaterThan(0);
    expect(calls.n).toBe(plain);
  });
});

describe('Security round 3: the probe uses the full real state, startup cost is pinned, probes never touch real memory', () => {
  const timerRig = (trig: number) => circuit([
    { id: 'g', kind: 'power-gnd' }, { id: 'v', kind: 'power-5v', props: { voltage: 5 } }, { id: 'x', kind: 'power-5v', props: { voltage: trig } },
    { id: 't', kind: 'ne555' }, { id: 's', kind: 'lm35', props: { temperatureC: 25 } },
  ] as never, [
    wire('1', ['v', 'OUT'], ['t', 'VCC']), wire('2', ['v', 'OUT'], ['t', 'RESET']), wire('3', ['g', 'GND'], ['t', 'GND']),
    wire('4', ['x', 'OUT'], ['t', 'TRIG']), wire('5', ['x', 'OUT'], ['t', 'THRES']),
    wire('6', ['t', 'OUT'], ['s', 'VCC']), wire('7', ['s', 'GND'], ['g', 'GND']),
  ]);
  it('a 555 latched high by TRIG low keeps powering an LM35 from OUT when TRIG/THRES sit at 2.5 V (latch is cloned into the probe)', () => {
    const mem = createSpiceMemory();
    const t1: any = solveCircuitElectricalNetwork(timerRig(0), {}, mem, 0.02, [], []);
    expect(t1.nodeVoltages['t:OUT']).toBeGreaterThan(3.5);
    const t2: any = solveCircuitElectricalNetwork(timerRig(2.5), {}, mem, 0.02, [], []);
    expect(t2.nodeVoltages['t:OUT']).toBeGreaterThan(3.5);
    expect(near(t2.nodeVoltages['s:OUT'], 0.25, 0.02)).toBe(true);
    expect((t2.faults ?? []).map((f: any) => f.id)).not.toContain('sensor-unpowered-s');
  });
  it('a Schmitt-trigger op-amp output that stays high on its hysteresis keeps powering an LM35 across frames (opamp rails are cloned)', () => {
    const rig = (inp: number) => circuit([
      { id: 'g', kind: 'power-gnd' }, { id: 'v', kind: 'power-5v', props: { voltage: 5 } }, { id: 'x', kind: 'power-5v', props: { voltage: inp } }, { id: 'rf', kind: 'power-5v', props: { voltage: 2.5 } },
      { id: 'o', kind: 'lm358' }, { id: 'r1', kind: 'resistor', props: { resistance: 10000 } }, { id: 'r2', kind: 'resistor', props: { resistance: 100000 } }, { id: 's', kind: 'tmp36', props: { temperatureC: 25 } },
    ] as never, [
      wire('1', ['v', 'OUT'], ['o', 'VCC']), wire('2', ['g', 'GND'], ['o', 'GND']), wire('3', ['x', 'OUT'], ['r1', 'A']), wire('4', ['r1', 'B'], ['o', 'IN1+']), wire('5', ['o', 'OUT1'], ['r2', 'A']), wire('6', ['r2', 'B'], ['o', 'IN1+']),
      wire('7', ['rf', 'OUT'], ['o', 'IN1-']), wire('8', ['o', 'OUT1'], ['s', 'VCC']), wire('9', ['s', 'GND'], ['g', 'GND']),
    ]);
    const mem = createSpiceMemory();
    let t: any;
    for (let i = 0; i < 4; i++) t = solveCircuitElectricalNetwork(rig(3), {}, mem, 0.02, [], []);
    expect(t.nodeVoltages['o:OUT1']).toBeGreaterThan(3.4);
    for (let i = 0; i < 4; i++) t = solveCircuitElectricalNetwork(rig(2.45), {}, mem, 0.02, [], []);
    expect(t.nodeVoltages['o:OUT1']).toBeGreaterThan(3.4);
    expect(near(t.nodeVoltages['s:OUT'], 0.75, 0.02)).toBe(true);
  });
  const withDcStart = (p: any) => { p.simulation = { ...(p.simulation ?? {}), startFromDcOperatingPoint: true }; return p; };
  it('pinned exception: with startFromDcOperatingPoint the first public solve qualifies power twice (DC pass, then transient pass), 4 probes; later frames 2', () => {
    const proj = withDcStart(relayRigForCount());
    const mem = createSpiceMemory();
    const b = probeStats.solves;
    solveCircuitElectricalNetwork(proj, {}, mem, 0.02, [], []);
    expect(probeStats.solves - b).toBe(4);
    const b2 = probeStats.solves;
    solveCircuitElectricalNetwork(proj, {}, mem, 0.02, [], []);
    expect(probeStats.solves - b2).toBe(2);
  });
  it('pinned exception: reinitFromDcOp costs the same 4 probes on that frame', () => {
    const proj = relayRigForCount();
    const mem = createSpiceMemory();
    solveCircuitElectricalNetwork(proj, {}, mem, 0.02, [], []);
    const b = probeStats.solves;
    solveCircuitElectricalNetwork(proj, {}, mem, 0.02, [], [], { reinitFromDcOp: true });
    expect(probeStats.solves - b).toBe(4);
  });
  it('a powered sensor never changes the rest of the circuit: RC charge curve and a free-running 555 match the same circuit without the sensor, frame by frame', () => {
    const rc = (withSensor: boolean) => {
      const comps: object[] = [{ id: 'g', kind: 'power-gnd' }, { id: 'v', kind: 'power-5v' }, { id: 'r', kind: 'resistor', props: { resistance: 1000 } }, { id: 'c', kind: 'capacitor-ceramic', props: { capacitanceUf: 100 } }, { id: 'l', kind: 'resistor', props: { resistance: 100 } }];
      const ws = [wire('1', ['v', 'OUT'], ['r', 'A']), wire('2', ['r', 'B'], ['c', 'A']), wire('3', ['c', 'B'], ['g', 'GND']), wire('4', ['r', 'B'], ['l', 'A']), wire('5', ['l', 'B'], ['g', 'GND'])];
      if (withSensor) { comps.push({ id: 's', kind: 'lm35' }); ws.push(wire('6', ['v', 'OUT'], ['s', 'VCC']), wire('7', ['s', 'GND'], ['g', 'GND'])); }
      return circuit(comps as never, ws);
    };
    const a = run(rc(false), 30, 0.01).trace, b = run(rc(true), 30, 0.01).trace;
    for (let i = 0; i < a.length; i++) expect(Math.abs((a[i] as any).nodeVoltages['c:A'] - (b[i] as any).nodeVoltages['c:A'])).toBeLessThan(1e-6);
    const osc = (withSensor: boolean) => {
      const comps: object[] = [{ id: 'g', kind: 'power-gnd' }, { id: 'v', kind: 'power-5v' }, { id: 't', kind: 'ne555' }, { id: 'ra', kind: 'resistor', props: { resistance: 1000 } }, { id: 'rb', kind: 'resistor', props: { resistance: 10000 } }, { id: 'c', kind: 'capacitor-ceramic', props: { capacitanceUf: 10 } }];
      const ws = [wire('1', ['v', 'OUT'], ['t', 'VCC']), wire('2', ['v', 'OUT'], ['t', 'RESET']), wire('3', ['g', 'GND'], ['t', 'GND']), wire('4', ['v', 'OUT'], ['ra', 'A']), wire('5', ['ra', 'B'], ['t', 'DISCH']), wire('6', ['t', 'DISCH'], ['rb', 'A']), wire('7', ['rb', 'B'], ['t', 'THRES']), wire('8', ['t', 'THRES'], ['t', 'TRIG']), wire('9', ['t', 'TRIG'], ['c', 'A']), wire('10', ['c', 'B'], ['g', 'GND'])];
      if (withSensor) { comps.push({ id: 's', kind: 'lm35' }); ws.push(wire('11', ['v', 'OUT'], ['s', 'VCC']), wire('12', ['s', 'GND'], ['g', 'GND'])); }
      return circuit(comps as never, ws);
    };
    const oa = run(osc(false), 300, 0.01).trace, ob = run(osc(true), 300, 0.01).trace;
    for (let i = 0; i < oa.length; i++) {
      expect(Math.abs((oa[i] as any).nodeVoltages['t:OUT'] - (ob[i] as any).nodeVoltages['t:OUT'])).toBeLessThan(1e-6);
      expect(Math.abs((oa[i] as any).nodeVoltages['c:A'] - (ob[i] as any).nodeVoltages['c:A'])).toBeLessThan(1e-6);
    }
  });
});
function relayRigForCount() {
  const comps: object[] = [{ id: 'v', kind: 'power-5v', props: { voltage: 5 } }, { id: 'g', kind: 'power-gnd' }, { id: 'ry', kind: 'relay-1ch', props: { activeLow: true } }, { id: 's', kind: 'lm35', props: { temperatureC: 25 } }];
  const ws = [wire('1', ['v', 'OUT'], ['ry', 'VCC']), wire('2', ['g', 'GND'], ['ry', 'GND']), wire('3', ['v', 'OUT'], ['s', 'VCC']), wire('4', ['s', 'GND'], ['g', 'GND']), wire('5', ['s', 'OUT'], ['ry', 'IN'])];
  return circuit(comps as never, ws);
}
