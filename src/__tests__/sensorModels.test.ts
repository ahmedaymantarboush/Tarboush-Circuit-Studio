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

describe('74HC595: firmware shiftOut value is held as the register contents', () => {
  it('the counter sample walks the single set bit 1, 2, 4 ... 128 on sr1', () => {
    const p = sample('avr-74hc595-counter');
    const e = new SimulationEngine(p);
    const seen = new Set<number>();
    for (let i = 0; i < 60; i++) { e.step(50); seen.add(e.getPeripheralState().shiftRegisterBits.sr1); }
    for (const b of [1, 2, 4, 8, 16, 32, 64, 128]) expect(seen.has(b), `bit value ${b}`).toBe(true);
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
