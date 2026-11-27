// micro:bit analog inputs: P0 P1 P2 P3 P4 P10 are the analog pins of the edge connector (micro:bit pins page, opened 2026-11-26; see microbitBoard.test.ts).
// They had no ADC channel in the catalog, so analogRead() read 0 on every pin whatever was wired to it.
import { describe, expect, it } from 'vitest';
import { getBoardDefinition } from '../catalog/mcuCatalog';
import { SimulationEngine } from '../simulation/simulationEngine';

const w = (id: string, a: [string, string], b: [string, string]) => ({ id, from: { nodeId: a[0], pinId: a[1] }, to: { nodeId: b[0], pinId: b[1] } });
const read = (kind: string, pin: number, pos: number) => {
  const e = new SimulationEngine({ format: 'tarboush-project', version: 1, exportedAt: '', name: 't', activeBoardId: 'b',
    boards: [{ id: 'b', boardKind: kind, x: 0, y: 0, activeFileGroupId: 'g', languageMode: 'arduino', serialBaudRate: 9600, libraries: [] }],
    fileGroups: { g: [{ name: 'main.ino', content: `void setup(){ Serial.begin(9600); delay(30); Serial.println(analogRead(${pin})); }\nvoid loop(){}` }] },
    components: [{ id: 'pot', kind: 'potentiometer', x: 300, y: 0, props: { position: pos } }],
    wires: [w('a', ['b', '3V'], ['pot', 'VCC']), w('c', ['b', 'GND'], ['pot', 'GND']), w('d', ['b', `P${pin}`], ['pot', 'SIG'])] } as any);
  for (let i = 0; i < 40; i++) e.step(20);
  return Number(((Object.values(e.getSerialLogs() as Record<string, string>)[0] ?? '') as string).split(/\r?\n/).filter(Boolean)[0]);
};

describe.each(['microbit-v2', 'microbit-v1'])('%s analogRead', (kind) => {
  it('the six analog pins carry their pin number as the ADC channel; the others have none', () => {
    const pins = getBoardDefinition(kind).pins as any[];
    for (const n of [0, 1, 2, 3, 4, 10]) expect(pins.find((p) => p.id === `P${n}`).adcChannel).toBe(n);
    for (const n of [5, 6, 7, 8, 9, 11, 12, 13, 14, 15, 16, 19, 20]) expect(pins.find((p) => p.id === `P${n}`).adcChannel).toBeUndefined();
  });
  it.each([0, 1, 2, 3, 4, 10])('P%i reads a pot as 10 bit: near zero at 0, about 512 at half, near 1023 at the top', (n) => {
    const lo = read(kind, n, 0), mid = read(kind, n, 0.5), hi = read(kind, n, 1);
    expect(lo).toBeLessThan(25); // the potentiometer model leaves about 1 percent at position 0
    expect(mid).toBeGreaterThan(500); expect(mid).toBeLessThan(524); // the nRF5 Arduino core reads 10 bit by default (readResolution = 10)
    expect(hi).toBeGreaterThan(990); expect(hi).toBeLessThanOrEqual(1023);
  });
});

const readPy = (kind: string, code: string, pos = 0.5) => {
  const e = new SimulationEngine({ format: 'tarboush-project', version: 1, exportedAt: '', name: 't', activeBoardId: 'b',
    boards: [{ id: 'b', boardKind: kind, x: 0, y: 0, activeFileGroupId: 'g', languageMode: 'micropython', serialBaudRate: 115200, libraries: [] }],
    fileGroups: { g: [{ name: 'main.py', content: code }] },
    components: [{ id: 'pot', kind: 'potentiometer', x: 300, y: 0, props: { position: pos } }],
    wires: [w('a', ['b', '3V'], ['pot', 'VCC']), w('c', ['b', 'GND'], ['pot', 'GND']), w('d', ['b', 'P0'], ['pot', 'SIG'])] } as any);
  for (let i = 0; i < 60; i++) e.step(20);
  return { log: (Object.values(e.getSerialLogs() as Record<string, string>)[0] ?? '') as string, e };
};
describe.each(['microbit-v2', 'microbit-v1'])('%s MicroPython (from microbit import *)', (kind) => {
  it('pin0.read_analog() gives 0..1023 from the same ADC: about 512 at half, near 1023 at the top', () => {
    const mid = Number(readPy(kind, 'from microbit import *\nprint(pin0.read_analog())', 0.5).log.trim().split(/\r?\n/)[0]);
    const hi = Number(readPy(kind, 'from microbit import *\nprint(pin0.read_analog())', 1).log.trim().split(/\r?\n/)[0]);
    expect(mid).toBeGreaterThan(500); expect(mid).toBeLessThan(524);
    expect(hi).toBeGreaterThan(990); expect(hi).toBeLessThanOrEqual(1023);
  });
  it('machine.ADC(Pin(0)).read_u16() still works (0..65535)', () => {
    const v = Number(readPy(kind, 'from machine import Pin, ADC\nprint(ADC(Pin(0)).read_u16())').log.trim().split(/\r?\n/)[0]);
    expect(v).toBeGreaterThan(30000); expect(v).toBeLessThan(35500);
  });
  it('pin0.read_digital() reads the wired level and write_digital drives it', () => {
    const hi = readPy(kind, 'from microbit import *\nprint(pin0.read_digital())', 1).log.trim().split(/\r?\n/)[0];
    const lo = readPy(kind, 'from microbit import *\nprint(pin0.read_digital())', 0).log.trim().split(/\r?\n/)[0];
    expect([hi, lo]).toEqual(['1', '0']);
  });
  it('pin1.write_digital(1) drives the pin high and it reads back; write_analog is accepted without a notice', () => {
    const r = readPy(kind, 'from microbit import *\npin1.write_digital(1)\nprint(pin1.read_digital())\npin2.write_analog(512)\nprint(1)');
    expect(r.log.trim().split(/\r?\n/)).toEqual(['1', '1']);
    expect((r.e.getProtocolEvents() as any[]).filter((x) => x.bus === 'Sim')).toEqual([]);
  });
  it('an unmodelled pin method is loud, not a silent 0 (notice names the method)', () => {
    const r = readPy(kind, 'from microbit import *\nprint(pin0.set_touch_mode(1))');
    const notes = (r.e.getProtocolEvents() as any[]).filter((x) => x.bus === 'Sim').map((x) => String(x.summary)).join('|');
    expect(notes).toMatch(/Pin\.set_touch_mode\(\) could not run/);
  });
});

describe('read_analog is micro:bit only', () => {
  it('machine.Pin on another board has no read_analog(): the call is named, not a silent 0', () => {
    const e = new SimulationEngine({ format: 'tarboush-project', version: 1, exportedAt: '', name: 't', activeBoardId: 'b',
      boards: [{ id: 'b', boardKind: 'esp32-s3', x: 0, y: 0, activeFileGroupId: 'g', languageMode: 'micropython', serialBaudRate: 115200, libraries: [] }],
      fileGroups: { g: [{ name: 'main.py', content: 'from machine import Pin\np = Pin(2)\nprint(p.read_analog())' }] }, components: [], wires: [] } as any);
    for (let i = 0; i < 4; i++) e.step(20);
    expect((e.getProtocolEvents() as any[]).filter((x) => x.bus === 'Sim').map((x) => String(x.summary)).join('|')).toMatch(/Pin\.read_analog\(\) could not run/);
  });
  it('a pin number the micro:bit does not have (pin30) is not turned into a pin object', () => {
    const r = readPy('microbit-v2', 'from microbit import *\nprint(pin30.read_analog())');
    expect(r.log.trim().split(/\r?\n/)[0]).not.toMatch(/^[1-9]\d*$/);
  });
});
