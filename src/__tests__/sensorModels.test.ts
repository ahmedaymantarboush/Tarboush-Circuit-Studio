// Models behind the HC-SR04, DHT22, NE555 and 74HC595 catalog parts. Expected values come from the vendor datasheets
// (HC-SR04: echo us / 58 = cm; AM2302: 0.1 steps; NE555: pin thresholds) or from the sample sketch, not from simulator output.
import { describe, expect, it } from 'vitest';
import { DEMO_PROJECTS } from '../services/demoProjects';
import { normalizeTcsProject } from '../services/exportService';
import { SimulationEngine } from '../simulation/simulationEngine';
import { circuit, run, wire } from './golden/harness';
import { getComponentDefinition } from '../catalog/componentCatalog';
import { getPropertyFields } from '../catalog/propertySchemas';

const sample = (id: string) => normalizeTcsProject(JSON.parse(JSON.stringify(DEMO_PROJECTS.find((d) => d.id === id)!.project))).project;
const serialOf = (project: ReturnType<typeof sample>, board: string, frames = 40) => {
  const e = new SimulationEngine(project);
  for (let i = 0; i < frames; i++) e.step(50);
  return { serial: e.getSerialLogs()[board] ?? '', engine: e };
};

describe('HC-SR04: pulseIn returns echo microseconds, distance = us / 58 (datasheet formula)', () => {
  it.each([[35], [120], [300]])('target at %i cm: the sketch reads back %i cm', (cm) => {
    const p = sample('avr-uno-lcd-servo');
    p.components.find((c) => c.kind === 'hcsr04')!.props = { distanceCm: cm };
    const { serial } = serialOf(p, 'uno-1');
    const lines = serial.trim().split(/\r?\n/).filter(Boolean);
    expect(lines.length).toBeGreaterThan(2);
    for (const l of lines) expect(Number(l)).toBe(cm); // us = cm * 58, firmware divides by 58 again
  });
});

describe('DHT22 / AM2302: temperature and humidity reach the firmware library at 0.1 resolution', () => {
  it('readTemperature / readHumidity return the part properties', () => {
    const p = sample('avr-uno-lcd-servo');
    p.components.push({ id: 'dht1', kind: 'dht22', x: 0, y: 0, props: { temperatureC: 31.5, humidity: 64 } } as never);
    const board = p.boards[0];
    // DATA on D2, powered from 5 V: the DHT library only answers a wired and powered sensor.
    p.wires.push({ id: 'dh1', from: { nodeId: board.id, pinId: 'D2' }, to: { nodeId: 'dht1', pinId: 'SDA' } }, { id: 'dh2', from: { nodeId: board.id, pinId: '5V' }, to: { nodeId: 'dht1', pinId: 'VCC' } }, { id: 'dh3', from: { nodeId: board.id, pinId: 'GND' }, to: { nodeId: 'dht1', pinId: 'GND' } } as never);
    p.fileGroups[board.activeFileGroupId!] = [{ name: 'sketch.ino', content: `#include <DHT.h>
DHT dht(2, DHT22);
void setup() { Serial.begin(115200); dht.begin(); }
void loop() { Serial.print(dht.readTemperature()); Serial.print(" "); Serial.println(dht.readHumidity()); delay(2000); }
` }] as never;
    const { serial } = serialOf(p, board.id, 80);
    const first = serial.trim().split(/\r?\n/)[0];
    const [t, h] = first.split(' ').map(Number);
    expect(t).toBeCloseTo(31.5, 1);
    expect(h).toBeCloseTo(64, 1);
  });
});

describe('NE555: real astable from the pins (RA, RB, C, thresholds 1/3 and 2/3 VCC)', () => {
  const astable = (ra: number, rb: number, cUf: number, vcc = 5, ctrlCapNf = 0) => circuit([
    { id: 'v', kind: 'power-5v', props: { voltage: vcc } }, { id: 'g', kind: 'power-gnd' },
    { id: 't', kind: 'ne555' }, { id: 'ra', kind: 'resistor', props: { resistance: ra } }, { id: 'rb', kind: 'resistor', props: { resistance: rb } },
    { id: 'c', kind: 'capacitor-ceramic', props: { capacitanceUf: cUf } }, { id: 'rl', kind: 'resistor', props: { resistance: 1e4 } },
  ], [
    wire('1', ['v', 'OUT'], ['t', 'VCC']), wire('2', ['g', 'GND'], ['t', 'GND']), wire('3', ['v', 'OUT'], ['t', 'RESET']),
    wire('4', ['v', 'OUT'], ['ra', 'A']), wire('5', ['ra', 'B'], ['t', 'DISCH']), wire('6', ['t', 'DISCH'], ['rb', 'A']),
    wire('7', ['rb', 'B'], ['t', 'THRES']), wire('8', ['t', 'THRES'], ['t', 'TRIG']), wire('9', ['t', 'THRES'], ['c', 'A']), wire('10', ['c', 'B'], ['g', 'GND']),
    wire('11', ['t', 'OUT'], ['rl', 'A']), wire('12', ['rl', 'B'], ['g', 'GND'])]);
  const edges = (vs: number[], level: number, dt: number) => {
    const rise: number[] = []; const fall: number[] = [];
    for (let i = 1; i < vs.length; i++) { if (vs[i] > level && vs[i - 1] <= level) rise.push(i * dt); if (vs[i] <= level && vs[i - 1] > level) fall.push(i * dt); }
    return { rise, fall };
  };

  it('RA = 1k, RB = 10k, C = 10 uF: f = 1.44 / ((RA + 2 RB) C) = 6.86 Hz, high time 0.693 (RA + RB) C', () => {
    const dt = 0.002;
    const { trace } = run(astable(1e3, 1e4, 10), 400, dt);
    const out = trace.map((t) => t.nodeVoltages['t:OUT']);
    const { rise, fall } = edges(out, 2.5, dt);
    expect(rise.length).toBeGreaterThanOrEqual(4);
    const period = (rise[rise.length - 1] - rise[1]) / (rise.length - 2);
    const expected = 1 / (1.44 / ((1e3 + 2e4) * 10e-6)); // datasheet equation (4)
    expect(Math.abs(period - expected) / expected).toBeLessThan(0.07);
    // high time from rising to the next falling edge, datasheet equation (1)
    const tHigh = fall.find((f) => f > rise[1])! - rise[1];
    expect(Math.abs(tHigh - 0.693 * 11e3 * 10e-6) / (0.693 * 11e3 * 10e-6)).toBeLessThan(0.08);
    expect(Math.max(...out)).toBeGreaterThan(4.9);
    expect(Math.min(...out.slice(10))).toBeLessThan(0.1);
  });

  it('the capacitor swings between 1/3 and 2/3 of VCC', () => {
    const { trace } = run(astable(1e3, 1e4, 10), 400, 0.002);
    const vc = trace.slice(150).map((t) => t.nodeVoltages['t:THRES']);
    expect(Math.min(...vc)).toBeGreaterThan(5 / 3 - 0.1);
    expect(Math.min(...vc)).toBeLessThan(5 / 3 + 0.1);
    expect(Math.max(...vc)).toBeGreaterThan(10 / 3 - 0.1);
    expect(Math.max(...vc)).toBeLessThan(10 / 3 + 0.1);
  });

  it('the frequency follows the components: doubling C halves it', () => {
    const dt = 0.002;
    const period = (cUf: number) => {
      const out = run(astable(1e3, 1e4, cUf), 600, dt).trace.map((t) => t.nodeVoltages['t:OUT']);
      const r = edges(out, 2.5, dt).rise;
      return (r[r.length - 1] - r[1]) / (r.length - 2);
    };
    const ratio = period(20) / period(10);
    expect(ratio).toBeGreaterThan(1.85);
    expect(ratio).toBeLessThan(2.15);
  });

  it('the 555 part exposes no frequency or waveform field (the solver ignores them), siggen-node still does', () => {
    const keys = getPropertyFields(getComponentDefinition('ne555')).map((f) => f.key);
    expect(keys).not.toContain('frequencyHz');
    expect(keys).not.toContain('waveform');
    expect(getComponentDefinition('ne555').defaultProps.frequencyHz).toBeUndefined();
    const sg = getPropertyFields(getComponentDefinition('siggen-node')).map((f) => f.key);
    expect(sg).toContain('frequencyHz');
    expect(sg).toContain('waveform');
  });

  it('warns when RESET, TRIG or THRES is unwired (an old project wiring only VCC, GND, OUT)', () => {
    const p = circuit([{ id: 'v', kind: 'power-5v' }, { id: 'g', kind: 'power-gnd' }, { id: 't', kind: 'ne555' }],
      [wire('1', ['v', 'OUT'], ['t', 'VCC']), wire('2', ['g', 'GND'], ['t', 'GND'])]);
    const f = run(p, 5, 0.002).tel.faults;
    expect(f.some((x) => x.id === 'ne555-unwired-t')).toBe(true);
  });

  it('RESET held low (below 0.7 V) forces the output low', () => {
    const p = astable(1e3, 1e4, 10);
    p.wires = p.wires.filter((w) => w.id !== '3');
    p.wires.push(wire('3b', ['g', 'GND'], ['t', 'RESET']));
    const out = run(p, 200, 0.002).trace.map((t) => t.nodeVoltages['t:OUT']);
    expect(Math.max(...out.slice(5))).toBeLessThan(0.1);
  });
});

describe('DHT22 noise reaches the firmware through the wired, powered sensor (merge of dht-wiring and noise)', () => {
  const dhtSketch = (noise: boolean, wired = true) => {
    const p = sample('avr-uno-lcd-servo');
    p.components.push({ id: 'dht1', kind: 'dht22', x: 0, y: 0, props: { temperatureC: 31.5, humidity: 64 } } as never);
    const board = p.boards[0];
    if (wired) p.wires.push({ id: 'dh1', from: { nodeId: board.id, pinId: 'D2' }, to: { nodeId: 'dht1', pinId: 'SDA' } }, { id: 'dh2', from: { nodeId: board.id, pinId: '5V' }, to: { nodeId: 'dht1', pinId: 'VCC' } }, { id: 'dh3', from: { nodeId: board.id, pinId: 'GND' }, to: { nodeId: 'dht1', pinId: 'GND' } } as never);
    p.simulation = { ...(p.simulation ?? {}), noise: { enabled: noise, seed: 7 } } as never;
    p.fileGroups[board.activeFileGroupId!] = [{ name: 'sketch.ino', content: `#include <DHT.h>
DHT dht(2, DHT22);
void setup() { Serial.begin(115200); dht.begin(); }
void loop() { Serial.print(dht.readTemperature()); Serial.print(" "); Serial.println(dht.readHumidity()); delay(2000); }
` }] as never;
    return serialOf(p, board.id, 400).serial.trim().split(/\r?\n/).map((l) => l.split(' ').map(Number));
  };
  it('noise off: exactly the set values every sample', () => {
    for (const [t, h] of dhtSketch(false)) { expect(t).toBe(31.5); expect(h).toBe(64); }
  });
  it('noise on: readings vary, stay within repeatability, 0.1 resolution', () => {
    const rows = dhtSketch(true);
    expect(rows.length).toBeGreaterThan(5);
    expect(new Set(rows.map((r) => r[1])).size).toBeGreaterThan(1); // humidity scatter (sigma 0.33) is wider than the 0.1 step; temperature (sigma 0.067) mostly rounds back
    for (const [t, h] of rows) {
      expect(Math.abs(t - 31.5)).toBeLessThanOrEqual(0.2 + 0.1 + 1e-9);
      expect(Math.abs(h - 64)).toBeLessThanOrEqual(1 + 0.1 + 1e-9);
      expect(Math.abs(t * 10 - Math.round(t * 10))).toBeLessThan(1e-6);
    }
  });
  it('noise on but sensor not wired: still NaN, never a noisy value', () => {
    for (const [t, h] of dhtSketch(true, false)) { expect(Number.isNaN(t)).toBe(true); expect(Number.isNaN(h)).toBe(true); }
  });
});

describe('74HC595: clocked shift register driving the Q pins (datasheet function table)', () => {
  // Sketch value sequence 1, 2, 4 ... 128 is shifted MSB first, so QA is bit 0 and QH is bit 7 of the latched value.
  const qBits = (e: SimulationEngine, id = 'sr1') => {
    const n = e.getTelemetry().nodeVoltages;
    return 'ABCDEFGH'.split('').map((c) => (n[`${id}:Q${c}`] ?? 0) > 2.5 ? 1 : 0);
  };
  const value = (bits: number[]) => bits.reduce((a, b, i) => a | (b << i), 0);

  it('the counter sample puts 1, 2, 4 ... 128 on QA..QH as real voltages after each RCLK rising edge', () => {
    const e = new SimulationEngine(sample('avr-74hc595-counter'));
    const seen = new Set<number>();
    for (let i = 0; i < 60; i++) { e.step(50); seen.add(value(qBits(e))); }
    for (const b of [1, 2, 4, 8, 16, 32, 64, 128]) expect(seen.has(b), `QA..QH = ${b}`).toBe(true);
    // register contents mirrored for the UI readout
    expect([1, 2, 4, 8, 16, 32, 64, 128]).toContain(e.getPeripheralState().shiftRegisterBits.sr1);
  });

  it('Q high is the part VCC, not a fixed level', () => {
    const p = sample('avr-74hc595-counter');
    const e = new SimulationEngine(p);
    for (let i = 0; i < 30; i++) e.step(50);
    const n = e.getTelemetry().nodeVoltages;
    const hi = Math.max(...'ABCDEFGH'.split('').map((c) => n[`sr1:Q${c}`] ?? 0));
    expect(hi).toBeGreaterThan(4.9);
  });

  it('a 595 whose SER is not wired to the sketch data pin never sees the bits', () => {
    const p = sample('avr-74hc595-counter');
    p.wires = p.wires.filter((w) => !(w.to.pinId === 'SER' || w.from.pinId === 'SER'));
    const e = new SimulationEngine(p);
    for (let i = 0; i < 40; i++) e.step(50);
    expect(value(qBits(e))).toBe(0);
  });

  it('OE high floats the outputs (no drive)', () => {
    const p = sample('avr-74hc595-counter');
    p.wires = p.wires.filter((w) => !(w.to.pinId === 'OE' || w.from.pinId === 'OE'));
    p.wires.push({ id: 'oe-hi', from: { nodeId: 'uno-sr', pinId: '5V' }, to: { nodeId: 'sr1', pinId: 'OE' }, color: '#ef4444', signalType: 'power' } as never);
    const e = new SimulationEngine(p);
    for (let i = 0; i < 40; i++) e.step(50);
    expect(value(qBits(e))).toBe(0);
    // with LEDs on the outputs and OE released, nothing lights; compare with the driven case in the first test
  });

  it('without power (VCC unwired) the part does nothing', () => {
    const p = sample('avr-74hc595-counter');
    p.wires = p.wires.filter((w) => !(w.to.pinId === 'VCC' && w.to.nodeId === 'sr1'));
    const e = new SimulationEngine(p);
    for (let i = 0; i < 40; i++) e.step(50);
    expect(value(qBits(e))).toBe(0);
  });

  it('SRCLR held low clears the shift register so the latch loads zero', () => {
    const p = sample('avr-74hc595-counter');
    p.wires = p.wires.filter((w) => !(w.to.pinId === 'SRCLR' || w.from.pinId === 'SRCLR'));
    p.wires.push({ id: 'clr-lo', from: { nodeId: 'uno-sr', pinId: 'GND' }, to: { nodeId: 'sr1', pinId: 'SRCLR' }, color: '#334155', signalType: 'ground' } as never);
    const e = new SimulationEngine(p);
    for (let i = 0; i < 40; i++) e.step(50);
    expect(value(qBits(e))).toBe(0);
  });

  it('RCLK latches on the rising edge only: lowering RCLK or shifting while it is high changes nothing', () => {
    const p = sample('avr-74hc595-counter');
    const board = p.boards[0];
    // Each pass: RCLK high (rising edge loads the storage register from the shift register), shift the next value in
    // while RCLK is high, then lower RCLK. So the outputs lag the shifted value by exactly one pass.
    p.fileGroups[board.activeFileGroupId!] = [{ name: 'sketch.ino', content: `int n = 1;
void setup() { pinMode(11, OUTPUT); pinMode(10, OUTPUT); pinMode(13, OUTPUT); }
void loop() {
  digitalWrite(10, HIGH);
  shiftOut(11, 13, 1, n);
  digitalWrite(10, LOW);
  n = n + 1;
  delay(1000);
}
` }] as never;
    const e = new SimulationEngine(p);
    const passes = (n: number) => { for (let i = 0; i < n; i++) e.step(50); };
    passes(1); // pass 1: latch loads the empty shift register (0), then 1 is shifted in
    expect(value(qBits(e))).toBe(0);
    expect(e.getPeripheralState().shiftRegisterBits.sr1).toBe(0);
    passes(30); // pass 2: rising edge latches 1, then 2 is shifted in and RCLK goes low: outputs stay 1
    expect(value(qBits(e))).toBe(1);
    passes(30); // pass 3: latches 2
    expect(value(qBits(e))).toBe(2);
  });

  // Bit-banged shifting: digitalWrite on SER and SRCLK (no shiftOut), then RCLK. Data goes in MSB first here.
  const bitBang = (byte: number, msbFirst: boolean) => `void setup() { pinMode(11, OUTPUT); pinMode(10, OUTPUT); pinMode(13, OUTPUT); }
void loop() {
  digitalWrite(10, LOW);
  for (int i = 0; i < 8; i++) {
    int b = ${msbFirst ? `(${byte} >> (7 - i)) & 1` : `(${byte} >> i) & 1`};
    digitalWrite(11, b ? HIGH : LOW);
    digitalWrite(13, HIGH);
    digitalWrite(13, LOW);
  }
  digitalWrite(10, HIGH);
  delay(100000);
}
`;
  const withSketch = (code: string, tweak?: (p: ReturnType<typeof sample>) => void) => {
    const p = sample('avr-74hc595-counter');
    p.fileGroups[p.boards[0].activeFileGroupId!] = [{ name: 'sketch.ino', content: code }] as never;
    tweak?.(p);
    const e = new SimulationEngine(p);
    for (let i = 0; i < 5; i++) e.step(50);
    return e;
  };

  it('bit-banged 0xA5 (digitalWrite SER + SRCLK pulses, then RCLK) reaches QA..QH, not 00000000', () => {
    const e = withSketch(bitBang(0xa5, true));
    expect(value(qBits(e))).toBe(0xa5);
    expect(e.getPeripheralState().shiftRegisterBits.sr1).toBe(0xa5);
  });

  it('bit order follows what the sketch sends: LSB-first 0xC4 lands as 0x23 on QA..QH', () => {
    expect(value(qBits(withSketch(bitBang(0xc4, false))))).toBe(0x23);
    expect(value(qBits(withSketch(bitBang(0xc4, true))))).toBe(0xc4);
  });

  it('SRCLK pulses with SRCLK not wired to the sketch pin shift nothing', () => {
    const e = withSketch(bitBang(0xa5, true), (p) => { p.wires = p.wires.filter((w) => !(w.to.pinId === 'SRCLK' || w.from.pinId === 'SRCLK')); });
    expect(value(qBits(e))).toBe(0);
  });

  it('data is sampled on the SRCLK rising edge: changing SER while SRCLK is high or after it falls does not matter', () => {
    const code = `void setup() { pinMode(11, OUTPUT); pinMode(10, OUTPUT); pinMode(13, OUTPUT); }
void loop() {
  for (int i = 0; i < 8; i++) {
    digitalWrite(11, HIGH);
    digitalWrite(13, HIGH);
    digitalWrite(11, LOW);
    digitalWrite(13, LOW);
  }
  digitalWrite(10, HIGH);
  delay(100000);
}
`;
    expect(value(qBits(withSketch(code)))).toBe(0xff);
  });

  it('SRCLR is active low: a falling edge clears the shift register, so the next RCLK latches 0', () => {
    // SRCLR wired to D8. Shift 0xFF, pull SRCLR low (and keep it low), then pulse RCLK in the same frame.
    const code = `void setup() { pinMode(11, OUTPUT); pinMode(10, OUTPUT); pinMode(13, OUTPUT); pinMode(8, OUTPUT); digitalWrite(8, HIGH); }
void loop() {
  digitalWrite(11, HIGH);
  for (int i = 0; i < 8; i++) { digitalWrite(13, HIGH); digitalWrite(13, LOW); }
  digitalWrite(8, LOW);
  digitalWrite(10, HIGH);
  delay(100000);
}
`;
    const e = withSketch(code, (p) => {
      p.wires = p.wires.filter((w) => !(w.to.pinId === 'SRCLR' || w.from.pinId === 'SRCLR'));
      p.wires.push({ id: 'clr-d8', from: { nodeId: 'uno-sr', pinId: 'D8' }, to: { nodeId: 'sr1', pinId: 'SRCLR' }, color: '#334155', signalType: 'signal' } as never);
    });
    expect(value(qBits(e))).toBe(0);
    // control: same sketch with SRCLR left high loads all ones
    const ctl = withSketch(code.replace('digitalWrite(8, LOW);', ''), (p) => {
      p.wires = p.wires.filter((w) => !(w.to.pinId === 'SRCLR' || w.from.pinId === 'SRCLR'));
      p.wires.push({ id: 'clr-d8', from: { nodeId: 'uno-sr', pinId: 'D8' }, to: { nodeId: 'sr1', pinId: 'SRCLR' }, color: '#334155', signalType: 'signal' } as never);
    });
    expect(value(qBits(ctl))).toBe(0xff);
  });

  it('SRCLR rising does not clear: data shifted while SRCLR is high survives SRCLR going high again', () => {
    const code = `void setup() { pinMode(11, OUTPUT); pinMode(10, OUTPUT); pinMode(13, OUTPUT); pinMode(8, OUTPUT); digitalWrite(8, LOW); }
void loop() {
  digitalWrite(8, HIGH);
  digitalWrite(11, HIGH);
  for (int i = 0; i < 8; i++) { digitalWrite(13, HIGH); digitalWrite(13, LOW); }
  digitalWrite(8, LOW);
  digitalWrite(8, HIGH);
  digitalWrite(10, HIGH);
  delay(100000);
}
`;
    // low then high is a clear pulse (falling edge clears), so the register is empty: 0. A clear on the rising edge alone would also give 0, so
    // the discriminating case is the one above; this one pins that the pulse really clears.
    const e = withSketch(code, (p) => {
      p.wires = p.wires.filter((w) => !(w.to.pinId === 'SRCLR' || w.from.pinId === 'SRCLR'));
      p.wires.push({ id: 'clr-d8', from: { nodeId: 'uno-sr', pinId: 'D8' }, to: { nodeId: 'sr1', pinId: 'SRCLR' }, color: '#334155', signalType: 'signal' } as never);
    });
    expect(value(qBits(e))).toBe(0);
  });

  // --- Mutation-killing tests for the bit-bang path (QA follow-up) ---
  const w = (id: string, from: [string, string], to: [string, string]) => ({ id, from: { nodeId: from[0], pinId: from[1] }, to: { nodeId: to[0], pinId: to[1] }, color: '#888', signalType: 'digital' }) as never;
  const dropPin = (p: ReturnType<typeof sample>, pin: string) => { p.wires = p.wires.filter((x) => !(x.to.pinId === pin || x.from.pinId === pin)); };
  const clockOnly = `void setup() { pinMode(10, OUTPUT); pinMode(13, OUTPUT); }
void loop() {
  digitalWrite(10, LOW);
  for (int i = 0; i < 8; i++) { digitalWrite(13, HIGH); digitalWrite(13, LOW); }
  digitalWrite(10, HIGH);
  delay(100000);
}
`;
  const divider = (p: ReturnType<typeof sample>, topOhm: number, bottomOhm: number) => {
    dropPin(p, 'SER');
    p.components.push({ id: 'rdt', kind: 'resistor', x: 0, y: 0, props: { resistance: topOhm } } as never, { id: 'rdb', kind: 'resistor', x: 0, y: 0, props: { resistance: bottomOhm } } as never);
    p.wires.push(w('d1', ['uno-sr', '5V'], ['rdt', 'A']), w('d2', ['rdt', 'B'], ['sr1', 'SER']), w('d3', ['rdt', 'B'], ['rdb', 'A']), w('d4', ['rdb', 'B'], ['uno-sr', 'GND']));
  };

  it('SRCLR held low by a rail blocks bit-banged shifting (solved-voltage fallback), and held high lets it through', () => {
    const lowRail = withSketch(bitBang(0xff, true), (p) => { dropPin(p, 'SRCLR'); p.wires.push(w('c1', ['uno-sr', 'GND'], ['sr1', 'SRCLR'])); });
    expect(value(qBits(lowRail))).toBe(0);
    expect(value(qBits(withSketch(bitBang(0xff, true))))).toBe(0xff); // sample wiring: SRCLR on 5 V
  });

  it('SRCLR driven low by a GPIO blocks bit-banged shifting after the clear (no data enters while it is low)', () => {
    const code = `void setup() { pinMode(11, OUTPUT); pinMode(10, OUTPUT); pinMode(13, OUTPUT); pinMode(8, OUTPUT); digitalWrite(8, HIGH); }
void loop() {
  digitalWrite(8, LOW);
  digitalWrite(11, HIGH);
  for (int i = 0; i < 8; i++) { digitalWrite(13, HIGH); digitalWrite(13, LOW); }
  digitalWrite(10, HIGH);
  delay(100000);
}
`;
    const e = withSketch(code, (p) => { dropPin(p, 'SRCLR'); p.wires.push(w('c2', ['uno-sr', 'D8'], ['sr1', 'SRCLR'])); });
    expect(value(qBits(e))).toBe(0);
  });

  it('SER with no GPIO on it is read from the solved voltage against 0.5 x VCC: 3 V of 5 V is a 1, 2 V is a 0', () => {
    expect(value(qBits(withSketch(clockOnly, (p) => divider(p, 2000, 3000))))).toBe(0xff); // SER = 3.0 V
    expect(value(qBits(withSketch(clockOnly, (p) => divider(p, 3000, 2000))))).toBe(0); // SER = 2.0 V
    expect(value(qBits(withSketch(clockOnly, (p) => { dropPin(p, 'SER'); p.wires.push(w('s1', ['uno-sr', '5V'], ['sr1', 'SER'])); })))).toBe(0xff);
  });

  it('a board reset forgets the pin levels it wrote: nothing leaks into the next run', () => {
    // Run 1 writes SER high and shifts it in. The sketch is then swapped for one that never writes SER and the board is reset:
    // the net is undriven (0 V), so run 2 must shift zeros, not the stale high from run 1.
    const sketch = (writeSer: boolean) => `void setup() { pinMode(11, OUTPUT); pinMode(10, OUTPUT); pinMode(13, OUTPUT); }
void loop() {
  ${writeSer ? 'digitalWrite(11, HIGH);' : ''}
  delay(500);
  for (int i = 0; i < 8; i++) { digitalWrite(13, HIGH); digitalWrite(13, LOW); }
  digitalWrite(10, LOW);
  digitalWrite(10, HIGH);
}
`;
    const p = sample('avr-74hc595-counter');
    const group = p.boards[0].activeFileGroupId!;
    p.fileGroups[group] = [{ name: 'sketch.ino', content: sketch(true) }] as never;
    const e = new SimulationEngine(p);
    for (let i = 0; i < 60; i++) e.step(50);
    expect(value(qBits(e))).toBe(0xff); // SER high was shifted in
    p.fileGroups[group] = [{ name: 'sketch.ino', content: sketch(false) }] as never;
    e.resetBoard('uno-sr');
    for (let i = 0; i < 60; i++) e.step(50);
    expect(value(qBits(e))).toBe(0); // run 2 shifts the undriven (low) SER, not the stale high from run 1
  });

  it('the power gate matters: an unpowered 595 never latches (register readout stays 0 as well as the pins)', () => {
    const p = sample('avr-74hc595-counter');
    p.wires = p.wires.filter((w) => !(w.to.pinId === 'VCC' && w.to.nodeId === 'sr1'));
    const e = new SimulationEngine(p);
    for (let i = 0; i < 40; i++) { e.step(50); expect(e.getPeripheralState().shiftRegisterBits.sr1 ?? 0).toBe(0); }
  });

  describe.each([['MSBFIRST', 1], ['LSBFIRST', 128]])('shiftOut with %s', (order, expected) => {
    it(`shifting 0x01 with ${order} lights the right output (value ${expected})`, () => {
      const p = sample('avr-74hc595-counter');
      const board = p.boards[0];
      p.fileGroups[board.activeFileGroupId!] = [{ name: 'sketch.ino', content: `void setup() { pinMode(11, OUTPUT); pinMode(10, OUTPUT); pinMode(13, OUTPUT); }
void loop() {
  digitalWrite(10, HIGH);
  shiftOut(11, 13, ${order}, 0x01);
  digitalWrite(10, LOW);
  delay(1000);
}
` }] as never;
      const e = new SimulationEngine(p);
      for (let i = 0; i < 70; i++) e.step(50);
      expect(value(qBits(e))).toBe(expected);
    });
  });
});

describe('LCD 1602 I2C and SG90 servo: what the model really does (cards say ideal)', () => {
  const lcdProject = (code: string, mutate?: (p: ReturnType<typeof sample>) => void) => {
    const p = sample('avr-uno-lcd-servo');
    p.fileGroups[p.boards[0].activeFileGroupId!] = [{ name: 'sketch.ino', content: code }] as never;
    mutate?.(p);
    const e = new SimulationEngine(p);
    for (let i = 0; i < 20; i++) e.step(50);
    return { e, p };
  };
  it('LCD 1602 I2C: print reaches the text buffer, wiring is not checked', () => {
    const code = `#include <LiquidCrystal_I2C.h>
LiquidCrystal_I2C lcd(0x27, 16, 2);
void setup() { lcd.init(); lcd.setCursor(2, 1); lcd.print("HI"); }
void loop() {}
`;
    const { e, p } = lcdProject(code);
    const lines = e.getPeripheralState().lcdLines.lcd1;
    expect(lines[1].slice(0, 4)).toBe('  HI');
    expect(lines[0].trim()).toBe('');
    // Known limit stated in the card: with SDA and SCL unwired the text still appears.
    const { e: e2 } = lcdProject(code, (q) => { q.wires = q.wires.filter((w) => !(w.to.nodeId === 'lcd1' || w.from.nodeId === 'lcd1')); });
    expect(e2.getPeripheralState().lcdLines.lcd1[1].slice(0, 4)).toBe('  HI');
    expect(p.components.find((c) => c.id === 'lcd1')!.kind).toBe('lcd-1602-i2c');
  });
  it('SG90: Servo.write sets the horn angle, clamped to 0..180', () => {
    const run = (angle: number) => lcdProject(`#include <Servo.h>
Servo s;
void setup() { s.attach(9); s.write(${angle}); }
void loop() {}
`).e.getPeripheralState().servoAngles.srv1;
    expect(run(45)).toBe(45);
    expect(run(200)).toBe(180);
    expect(run(-30)).toBe(0);
  });
});
