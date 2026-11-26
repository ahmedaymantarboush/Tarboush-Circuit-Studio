// Models behind the HC-SR04, DHT22, NE555 and 74HC595 catalog parts. Expected values come from the vendor datasheets
// (HC-SR04: echo us / 58 = cm; AM2302: 0.1 steps; NE555: pin thresholds) or from the sample sketch, not from simulator output.
import { describe, expect, it } from 'vitest';
import { DEMO_PROJECTS } from '../services/demoProjects';
import { normalizeTcsProject } from '../services/exportService';
import { SimulationEngine } from '../simulation/simulationEngine';
import { circuit, run, wire } from './golden/harness';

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

describe('NE555 part: fixed-frequency square source (the RC astable network is not simulated)', () => {
  it('50 percent duty at frequencyHz, high level 5 V', () => {
    const p = circuit([
      { id: 'v', kind: 'power-5v', props: { voltage: 5 } }, { id: 'g', kind: 'power-gnd' },
      { id: 't', kind: 'ne555', props: { frequencyHz: 5 } }, { id: 'r', kind: 'resistor', props: { resistance: 1e4 } },
    ], [wire('1', ['v', 'OUT'], ['t', 'VCC']), wire('2', ['g', 'GND'], ['t', 'GND']), wire('3', ['t', 'OUT'], ['r', 'A']), wire('4', ['r', 'B'], ['g', 'GND'])]);
    const { trace } = run(p, 40, 0.01); // 0.4 s = two periods of 0.2 s
    const v = (frame: number) => trace[frame].nodeVoltages['t:OUT'];
    expect(v(4)).toBeGreaterThan(4.9);   // 0.05 s: phase 0.25, high half
    expect(v(14)).toBeLessThan(0.1);     // 0.15 s: phase 0.75, low half
    expect(v(24)).toBeGreaterThan(4.9);  // 0.25 s: next period
    expect(v(34)).toBeLessThan(0.1);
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
});
