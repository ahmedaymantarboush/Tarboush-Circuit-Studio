// micro:bit analog inputs: P0 P1 P2 P3 P4 P10 are the analog pins of the edge connector (micro:bit pins page, opened 2026-11-26; see microbitBoard.test.ts).
// They had no ADC channel in the catalog, so analogRead() read 0 on every pin whatever was wired to it.
import { describe, expect, it } from 'vitest';
import { getBoardDefinition } from '../catalog/mcuCatalog';
import { SimulationEngine } from '../simulation/simulationEngine';
import { SourceFirmwareRuntime } from '../simulation/cPythonRuntime';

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
  it('an unmodelled pin method is loud, not a silent 0 (notice names the method)', () => {
    const r = readPy(kind, 'from microbit import *\nprint(pin0.set_touch_mode(1))');
    const notes = (r.e.getProtocolEvents() as any[]).filter((x) => x.bus === 'Sim').map((x) => String(x.summary)).join('|');
    expect(notes).toMatch(/Pin\.set_touch_mode\(\): the simulator did not model this fully/);
  });
});

describe('read_analog is micro:bit only', () => {
  it('machine.Pin on another board has no read_analog(): the call is named, not a silent 0', () => {
    const e = new SimulationEngine({ format: 'tarboush-project', version: 1, exportedAt: '', name: 't', activeBoardId: 'b',
      boards: [{ id: 'b', boardKind: 'esp32-s3', x: 0, y: 0, activeFileGroupId: 'g', languageMode: 'micropython', serialBaudRate: 115200, libraries: [] }],
      fileGroups: { g: [{ name: 'main.py', content: 'from machine import Pin\np = Pin(2)\nprint(p.read_analog())' }] }, components: [], wires: [] } as any);
    for (let i = 0; i < 4; i++) e.step(20);
    expect((e.getProtocolEvents() as any[]).filter((x) => x.bus === 'Sim').map((x) => String(x.summary)).join('|')).toMatch(/Pin\.read_analog\(\): the simulator did not model this fully/);
  });
  it('a pin number the micro:bit does not have (pin30) is not turned into a pin object', () => {
    const r = readPy('microbit-v2', 'from microbit import *\nprint(pin30.read_analog())');
    expect(r.log.trim().split(/\r?\n/)[0]).not.toMatch(/^[1-9]\d*$/);
  });
});

// P1 wired to P0 and nothing else: what one pin writes the other reads (QA repro).
const loop = (kind: string, code: string) => {
  const e = new SimulationEngine({ format: 'tarboush-project', version: 1, exportedAt: '', name: 't', activeBoardId: 'b',
    boards: [{ id: 'b', boardKind: kind, x: 0, y: 0, activeFileGroupId: 'g', languageMode: 'micropython', serialBaudRate: 115200, libraries: [] }],
    fileGroups: { g: [{ name: 'main.py', content: code }] }, components: [], wires: [w('a', ['b', 'P1'], ['b', 'P0'])] } as any);
  for (let i = 0; i < 80; i++) e.step(20);
  const lines = ((Object.values(e.getSerialLogs() as Record<string, string>)[0] ?? '') as string).split(/\r?\n/).filter(Boolean);
  const notes = (e.getProtocolEvents() as any[]).filter((x) => x.bus === 'Sim').map((x) => `${x.summary} ${x.detail}`);
  return { lines, notes, e };
};

describe.each(['microbit-v2', 'microbit-v1'])('%s MicroPython pin loop-back P1 to P0', (kind) => {
  it('write_digital(1) then read_digital on the wired pin reads 1; write_digital(0) reads 0 (read puts the pin in input mode)', () => {
    expect(loop(kind, 'from microbit import *\npin1.write_digital(1)\nsleep(30)\nprint(pin0.read_digital())').lines).toEqual(['1']);
    expect(loop(kind, 'from microbit import *\npin1.write_digital(0)\nsleep(30)\nprint(pin0.read_digital())').lines).toEqual(['0']);
    expect(loop(kind, 'from microbit import *\npin1.write_digital(True)\nsleep(30)\nprint(pin0.read_digital())').lines).toEqual(['1']);
  });
  it.each([[512, 505, 519], [1023, 1020, 1023], [0, 0, 4]])('write_analog(%i) then read_analog on the wired pin reads about that', (v, lo, hi) => {
    const r = loop(kind, `from microbit import *\npin1.write_analog(${v})\nsleep(100)\nprint(pin0.read_analog())`);
    const got = Number(r.lines[0]);
    expect(got).toBeGreaterThanOrEqual(lo); expect(got).toBeLessThanOrEqual(hi);
    expect(r.notes).toEqual([]);
  });
  it('sleep(ms) is modelled (time passes) and running_time() follows it', () => {
    const r = loop(kind, 'from microbit import *\nt0 = running_time()\nsleep(100)\nprint(running_time() - t0)');
    const dt = Number(r.lines[0]);
    expect(dt).toBeGreaterThanOrEqual(100); expect(dt).toBeLessThan(140);
    expect(r.notes).toEqual([]);
  });
  it.each([
    ['no args', 'pin1.write_analog()'], ['a string', "pin1.write_analog('bad')"],
['negative', 'pin1.write_analog(-5)'], ['above 1023', 'pin1.write_analog(2000)'],
    ['two args', 'pin1.write_analog(1, 2)'],
  ])('write_analog with %s is refused: pin unchanged, precise notice, the solver is not fed a non-finite duty', (_n, call) => {
    const r = loop(kind, `from microbit import *\npin1.write_digital(1)\nsleep(30)\n${call}\nsleep(100)\nprint(pin0.read_digital())`);
    expect(r.lines).toEqual(['1']); // pin1 still drives high: the bad call changed nothing
    expect(r.notes.join('|')).toMatch(/pin1\.write_analog\(\) was refused/);
  });
  it.each([['text', "pin1.write_digital('x')"], ['2', 'pin1.write_digital(2)'], ['no args', 'pin1.write_digital()'], ['a float', 'pin1.write_digital(0.5)']])('write_digital with %s is refused and leaves the pin as it was', (_n, call) => {
    const r = loop(kind, `from microbit import *\npin1.write_digital(0)\nsleep(30)\n${call}\nsleep(30)\nprint(pin0.read_digital())`);
    expect(r.lines).toEqual(['0']);
    expect(r.notes.join('|')).toMatch(/pin1\.write_digital\(\) was refused/);
  });
  it('read_digital switches an output pin to input first: it reads the wire, not its own old drive', () => {
    const r = loop(kind, 'from microbit import *\npin0.write_digital(1)\nsleep(30)\nprint(pin0.read_digital())\nsleep(30)\nprint(pin0.read_digital())');
    expect(r.lines[1]).toBe('0'); // the first read made P0 an input; nothing drives it any more (P1 is an unconfigured input)
  });
  it('write_digital and write_analog with the wrong number of arguments name the arity', () => {
    expect(loop(kind, 'from microbit import *\npin1.write_digital()').notes.join('|')).toMatch(/takes 1 argument, 0 given/);
    expect(loop(kind, 'from microbit import *\npin1.write_digital(1, 1)').notes.join('|')).toMatch(/takes 1 argument, 2 given/);
  });
  it('digital-only pins refuse read_analog; is_touched and pin99 are loud, not a silent 0', () => {
    const a = loop(kind, 'from microbit import *\nprint(pin5.read_analog())');
    expect(a.lines).toEqual(['0']); expect(a.notes.join('|')).toMatch(/pin5\.read_analog\(\) was refused.*no analog input/);
    expect(loop(kind, 'from microbit import *\nprint(pin0.is_touched())').notes.join('|')).toMatch(/pin0\.is_touched\(\) was refused.*not modelled/);
    expect(loop(kind, 'from microbit import *\nprint(pin99.read_analog())').notes.join('|')).toMatch(/pin99\.read_analog\(\) was refused.*not an edge-connector pin/);
  });
  it('read_analog and read_digital take no arguments', () => {
    expect(loop(kind, 'from microbit import *\nprint(pin0.read_analog(1))').notes.join('|')).toMatch(/takes 0 arguments, 1 given/);
  });
});

// The interpreter turns 1e999 and float('nan') into 0 with a notice, so a non-finite number cannot be typed in a sketch today.
// The guard is tested on the pin method itself so a future float() cannot feed NaN or Infinity into the solver.
describe('micro:bit write_analog guard on non-finite numbers (pin method called directly)', () => {
  it.each([[NaN], [Infinity], [-Infinity]])('%s is refused: the pin drive is untouched and a notice is raised', (bad) => {
    const events: any[] = [];
    const def = getBoardDefinition('microbit-v2');
    const cb: any = new Proxy({}, { get: (_t, k) => (k === 'onProtocolEvent' ? (x: any) => events.push(x) : () => 0) });
    const rt: any = new SourceFirmwareRuntime({ id: 'b', boardKind: 'microbit-v2' } as any, def as any, 'x = 1', 'micropython', cb);
    const before = JSON.stringify(rt.getPinDrives());
    expect(rt.microbitPinMethod({ __pyPin: 1, __mbPin: true }, 'write_analog', [bad])).toBe(0);
    expect(JSON.stringify(rt.getPinDrives())).toBe(before);
    expect(events.map((x) => x.summary).join('|')).toMatch(/pin1\.write_analog\(\) was refused/);
    expect(events.map((x) => x.detail).join('|')).toMatch(/not finite/);
  });
});

describe.each(['microbit-v2', 'microbit-v1'])('%s write_analog follows the MicroPython docs (MicroBitDigitalPin: every pin, integer or float 0..1023)', (kind) => {
  it('a float is accepted and gives the proportional duty (511.5 reads about 512)', () => {
    const r = loop(kind, 'from microbit import *\npin1.write_analog(511.5)\nsleep(100)\nprint(pin0.read_analog())');
    expect(Number(r.lines[0])).toBeGreaterThanOrEqual(508); expect(Number(r.lines[0])).toBeLessThanOrEqual(516);
    expect(r.notes).toEqual([]);
  });
  it('a digital-only pin takes write_analog without a notice (PWM works on every pin)', () => {
    expect(loop(kind, 'from microbit import *\npin5.write_analog(100)').notes).toEqual([]);
  });
});

// QA follow-up: exact duty, 511.5 not rounded, 1023.5 refused. The pin method is called on a runtime so the stored duty is read exactly, not through the ADC.
describe.each(['microbit-v2', 'microbit-v1'])('%s write_analog exact duty and bounds', (kind) => {
  const call = (v: number) => {
    const events: any[] = [];
    const cb: any = new Proxy({}, { get: (_t, k) => (k === 'onProtocolEvent' ? (x: any) => events.push(x) : () => 0) });
    const rt: any = new SourceFirmwareRuntime({ id: 'b', boardKind: kind } as any, getBoardDefinition(kind) as any, 'x = 1', 'micropython', cb);
    rt.microbitPinMethod({ __pyPin: 1, __mbPin: true }, 'write_analog', [v]);
    const drives = Object.values(rt.getPinDrives() as Record<string, any>).filter((d) => d.mode === 'pwm');
    return { drives, events };
  };
  it.each([[0, 0], [1, 1 / 1023], [511.5, 511.5 / 1023], [512, 512 / 1023], [1023, 1]])('write_analog(%s) stores duty exactly value/1023', (v, duty) => {
    const { drives, events } = call(v);
    expect(drives.length).toBeGreaterThan(0); // the pin is stored under more than one key, every one must carry the exact duty
    for (const d of drives) expect(d.pwmDuty).toBe(duty); // exact: kills a /1024 or a rounded value
    expect(events).toEqual([]);
  });
  it('511.5 is not rounded to 511 or 512', () => {
    for (const x of call(511.5).drives) { expect(x.pwmDuty).not.toBe(511 / 1023); expect(x.pwmDuty).not.toBe(512 / 1023); }
  });
  it('write_analog(1023.5) is refused: no drive is stored and the notice names the call', () => {
    const { drives, events } = call(1023.5);
    expect(drives).toHaveLength(0);
    expect(events.map((x) => x.summary).join('|')).toMatch(/pin1\.write_analog\(\) was refused/);
  });
  it('write_analog(1023.5) in a sketch leaves the pin as it was', () => {
    const r = loop(kind, 'from microbit import *\npin1.write_digital(1)\nsleep(30)\npin1.write_analog(1023.5)\nsleep(100)\nprint(pin0.read_digital())');
    expect(r.lines).toEqual(['1']);
    expect(r.notes.join('|')).toMatch(/pin1\.write_analog\(\) was refused/);
  });
});
