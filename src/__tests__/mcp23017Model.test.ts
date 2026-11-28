// MCP23017 (Microchip DS20001952D, https://ww1.microchip.com/downloads/aemDocuments/documents/APID/ProductDocuments/DataSheets/MCP23017-Data-Sheet-DS20001952.pdf):
// Tables 3-2/3-3 (register maps, POR values), 3.2.1 (byte and sequential mode), 3.5 (IOCON, GPIO, OLAT, GPPU), section 1.1 (VIH/VIL). Notes in docs/validation/mcp23017.md.
import { describe, expect, it } from 'vitest';
import { SimulationEngine } from '../simulation/simulationEngine';
import { I2cBus, Mcp23017 } from '../simulation/devices/i2c';
import type { TcsProject, TcsWire } from '../types/circuit';

interface Opts { on?: () => boolean; a?: () => number; pin?: (port: number, bit: number) => number; reset?: () => boolean }
const mk = (o: Opts = {}) => new Mcp23017(o.on ?? (() => true), o.a ?? (() => 0), o.pin ?? (() => 0), () => 5, o.reset);
const wr = (d: Mcp23017, ...b: number[]) => d.write(b);
const rd = (d: Mcp23017, reg: number, n = 1) => { d.write([reg]); return d.read(n); };

describe('Mcp23017 registers', () => {
  it('POR values: IODIRA/B 0xFF, every other register 0 (Table 3-5)', () => {
    const d = mk();
    expect(rd(d, 0x00, 2)).toEqual([0xff, 0xff]);
    expect(rd(d, 0x02, 0x14)).toEqual(new Array(0x14).fill(0));
  });
  it('sequential write: the pointer increments after each byte (IODIRA then IODIRB)', () => {
    const d = mk(); wr(d, 0x00, 0x0f, 0xf0);
    expect(rd(d, 0x00, 2)).toEqual([0x0f, 0xf0]);
  });
  it('the pointer rolls over to 00h after 15h', () => {
    const d = mk(); wr(d, 0x00, 0x12);
    expect(rd(d, 0x15, 2)).toEqual([0, 0x12]);
  });
  it('Byte mode with BANK = 0 (SEQOP = 1) toggles between the A/B pair', () => {
    const d = mk(); wr(d, 0x0a, 0x20); wr(d, 0x14, 0x11); wr(d, 0x15, 0x22);
    expect(rd(d, 0x14, 4)).toEqual([0x11, 0x22, 0x11, 0x22]);
    expect(rd(d, 0x15, 3)).toEqual([0x22, 0x11, 0x22]);
  });
  it('IOCON is one register at 0Ah and 0Bh, bit 0 reads 0', () => {
    const d = mk(); wr(d, 0x0b, 0x7f);
    expect(rd(d, 0x0a)).toEqual([0x7e]);
    expect(rd(d, 0x0b)).toEqual([0x7e]);
  });
  it('BANK = 1: port A at 00h-0Ah, port B at 10h-1Ah, IOCON at 05h and 15h', () => {
    const d = mk(); wr(d, 0x0a, 0x80);
    wr(d, 0x00, 0x3c); wr(d, 0x10, 0xc3); wr(d, 0x0a, 0x55); wr(d, 0x1a, 0xaa);
    expect(rd(d, 0x00)).toEqual([0x3c]); expect(rd(d, 0x10)).toEqual([0xc3]);
    expect(rd(d, 0x0a)).toEqual([0x55]); expect(rd(d, 0x1a)).toEqual([0xaa]);
    expect(rd(d, 0x05)).toEqual([0x80]); expect(rd(d, 0x15)).toEqual([0x80]);
    expect(rd(d, 0x01)).toEqual([0]); // IPOLA
  });
  it('BANK = 1 with the pointer on 0Ah wraps to port B (10h) in sequential mode and stops moving with SEQOP = 1', () => {
    const d = mk(); wr(d, 0x0a, 0x80);
    wr(d, 0x0a, 0x01); wr(d, 0x10, 0xfd);
    expect(rd(d, 0x0a, 2)).toEqual([0x01, 0xfd]);
    wr(d, 0x05, 0xa0);
    expect(rd(d, 0x0a, 2)).toEqual([0x01, 0x01]);
  });
  it('an address with no register reads 0 and writes nothing', () => {
    const d = mk(); wr(d, 0x0a, 0x80);
    expect(rd(d, 0x0c)).toEqual([0]);
    wr(d, 0x0c, 0xff);
    expect(rd(d, 0x06)).toEqual([0]);
  });
});

describe('Mcp23017 port behaviour', () => {
  it('writing GPIO changes OLAT; reading OLAT returns the latch; outputs drive their latch level', () => {
    const d = mk(); wr(d, 0x00, 0x00); wr(d, 0x12, 0x02);
    expect(rd(d, 0x14)).toEqual([0x02]);
    expect(d.drives().GPA1).toBe('high'); expect(d.drives().GPA0).toBe('low');
  });
  it('a GPIO read of an input pin returns the pin; of an output the latch level', () => {
    const d = mk({ pin: (_p, b) => (b === 1 ? 5 : 0) });
    expect(rd(d, 0x12)).toEqual([0x02]);
    wr(d, 0x00, 0xfe); wr(d, 0x14, 0x01);
    expect(rd(d, 0x12)).toEqual([0x03]);
  });
  it('inputs read high at 0.8 VDD (4 V at 5 V), low at 0.2 VDD (1 V) and hold between', () => {
    let v = 5; const d = mk({ pin: (p, b) => (p === 0 && b === 0 ? v : 0) });
    expect(rd(d, 0x12)[0] & 1).toBe(1);
    v = 2.5; expect(rd(d, 0x12)[0] & 1).toBe(1);
    v = 1; expect(rd(d, 0x12)[0] & 1).toBe(0);
    v = 2.5; expect(rd(d, 0x12)[0] & 1).toBe(0);
    v = 4; expect(rd(d, 0x12)[0] & 1).toBe(1);
    v = 3.99; expect(rd(d, 0x12)[0] & 1).toBe(1);
  });
  it('IPOL inverts what GPIO reflects: pins 0-6 high read 0x7F, IPOL 0x0F gives 0x70 (bit 7 is an output with latch 0)', () => {
    const d = mk({ pin: () => 5 }); wr(d, 0x02, 0x0f);
    expect(rd(d, 0x12)[0]).toBe(0x70);
  });
  it('GPPU releases to the weak pull-up only for inputs; an output with GPPU set drives', () => {
    const d = mk(); wr(d, 0x0c, 0x03);
    expect(d.drives().GPA0).toBe('pullup'); expect(d.drives().GPA2).toBeUndefined();
    wr(d, 0x00, 0xfe);
    expect(d.drives().GPA0).toBe('low'); expect(d.drives().GPA1).toBe('pullup');
  });
  it('GPA7 and GPB7 are output only: they drive their latch even with IODIR bit 7 set', () => {
    const d = mk(); wr(d, 0x14, 0x80, 0x80);
    expect(d.drives().GPA7).toBe('high'); expect(d.drives().GPB7).toBe('high');
    expect(d.drives().GPA6).toBeUndefined();
  });
  it('INTF and INTCAP are read-only; GPINTEN, DEFVAL and INTCON store what is written (no interrupt behaviour)', () => {
    const d = mk(); wr(d, 0x0e, 0xff, 0xff, 0xff, 0xff);
    expect(rd(d, 0x0e, 4)).toEqual([0, 0, 0, 0]);
    wr(d, 0x04, 0x11, 0x22, 0x33, 0x44, 0x55, 0x66);
    expect(rd(d, 0x04, 6)).toEqual([0x11, 0x22, 0x33, 0x44, 0x55, 0x66]);
  });
});

describe('Mcp23017 bus, address and reset', () => {
  it('the hardware address is 0x20 | A2A1A0', () => {
    for (const a of [0, 1, 5, 7]) expect(mk({ a: () => a }).address).toBe(0x20 | a);
    expect(new I2cBus([mk({ a: () => 5 })]).probe(0x25)).toBe(true);
    expect(new I2cBus([mk({ a: () => 5 })]).probe(0x20)).toBe(false);
  });
  it('a supply loss on an idle bus (no transaction, one tick) returns every register to its POR value and the held input level to 0', () => {
    let on = true; const d = mk({ on: () => on });
    d.powered(); wr(d, 0x00, 0x00, 0x00); wr(d, 0x14, 0xff);
    on = false; d.tick(); on = true; d.tick();
    expect(rd(d, 0x00, 2)).toEqual([0xff, 0xff]);
    expect(rd(d, 0x14, 2)).toEqual([0, 0]);
  });
  it('unpowered: no ACK; a power cycle returns every register to its POR value', () => {
    let on = true; const d = mk({ on: () => on });
    wr(d, 0x00, 0x00, 0x00); d.powered(); on = false; d.powered(); on = true; d.powered();
    expect(rd(d, 0x00, 2)).toEqual([0xff, 0xff]);
    expect(new I2cBus([mk({ on: () => false })]).probe(0x20)).toBe(false);
  });
  it('a reset also clears the held input level: a pin in the hold band reads 0 afterwards, not its pre-reset level', () => {
    let v = 5; let r = false; const d = mk({ pin: (p, b) => (p === 0 && b === 0 ? v : 0), reset: () => r });
    expect(rd(d, 0x12)[0] & 1).toBe(1);
    v = 2.5; r = true; d.drives(); r = false;
    expect(rd(d, 0x12)[0] & 1).toBe(0);
  });
  it('RESET held low returns the registers to POR values and releases every pin', () => {
    let r = false; const d = mk({ reset: () => r });
    wr(d, 0x00, 0x00, 0x00); wr(d, 0x14, 0xff);
    expect(d.drives().GPA0).toBe('high');
    r = true;
    expect(d.drives()).toEqual({});
    r = false;
    expect(rd(d, 0x00, 2)).toEqual([0xff, 0xff]);
  });
});

const w = (id: string, a: [string, string], b: [string, string]): TcsWire => ({ id, from: { nodeId: a[0], pinId: a[1] }, to: { nodeId: b[0], pinId: b[1] } });
const rig = (code: string, vcc: number, extra: TcsWire[] = [], more: object[] = []): TcsProject => ({
  format: 'tarboush-project', version: 1, exportedAt: '', name: 't', activeBoardId: 'uno',
  boards: [{ id: 'uno', boardKind: 'arduino-uno', x: 0, y: 0, activeFileGroupId: 'g', languageMode: 'arduino', serialBaudRate: 9600, libraries: [] }],
  fileGroups: { g: [{ name: 'main.ino', content: code }] },
  components: [{ id: 'x', kind: 'mcp23017', x: 300, y: 0 }, { id: 'v', kind: 'power-5v', x: 0, y: 300, props: { voltage: vcc } }, { id: 'gnd', kind: 'power-gnd', x: 0, y: 340 }, ...more],
  wires: [w('1', ['uno', 'A4'], ['x', 'SDA']), w('2', ['uno', 'A5'], ['x', 'SCL']), w('3', ['v', 'OUT'], ['x', 'VDD']), w('4', ['gnd', 'GND'], ['x', 'VSS']), ...extra],
}) as unknown as TcsProject;
/** The last serial line: the first read of a sketch is a stale one-step read, so a pass on any line proves little. */
const last = (log: string) => log.trim().split('\n').pop() ?? '';
const run = (p: TcsProject, ms = 400) => { const e = new SimulationEngine(p); for (let i = 0; i < ms / 20; i++) e.step(20); return e.getSerialLogs().uno ?? ''; };

const SK = (setup: string, addr = '0x20') => `#include <Wire.h>
void wr(int r, int v) { Wire.beginTransmission(${addr}); Wire.write(r); Wire.write(v); Serial.print("e="); Serial.println(Wire.endTransmission()); }
int rd(int r) { Wire.beginTransmission(${addr}); Wire.write(r); Wire.endTransmission(false); Wire.requestFrom(${addr}, 1); return Wire.read(); }
void setup() { Serial.begin(9600); pinMode(2, INPUT); Wire.begin(); ${setup} }
void loop() { Serial.print("a="); Serial.print(rd(0x12), HEX); Serial.print(" d2="); Serial.println(digitalRead(2)); delay(100); }`;

describe('Mcp23017 through the real engine', () => {
  it('IODIRA = 0xFE and OLATA = 1 drive GPA0 high: Uno D2 reads 1 and GPIOA bit 0 reads 1; OLATA = 0 reads 0', () => {
    const hi = run(rig(SK('wr(0, 0xFE); wr(0x14, 1);'), 5, [w('5', ['x', 'GPA0'], ['uno', 'D2'])]));
    expect(last(hi)).toMatch(/a=1 d2=1/);
    const lo = run(rig(SK('wr(0, 0xFE); wr(0x14, 0);'), 5, [w('5', ['x', 'GPA0'], ['uno', 'D2'])]));
    expect(last(lo)).toMatch(/a=0 d2=0/);
  });
  it('GPPU on an input: the 100 kohm pull-up lifts an unwired pin to 1; with GPPU clear an unwired pin reads 0', () => {
    expect(last(run(rig(SK('wr(0x0C, 1);'), 5)))).toMatch(/a=1 /);
    expect(last(run(rig(SK(''), 5)))).toMatch(/a=0 /);
  });
  it('an input held low by 1 kohm to ground reads 0 even with GPPU set; held high through 1 kohm to VDD reads 1', () => {
    const p = rig(SK('wr(0x0C, 3);'), 5, [w('5', ['x', 'GPA0'], ['r', 'A']), w('6', ['r', 'B'], ['gnd', 'GND']), w('7', ['x', 'GPA1'], ['s', 'A']), w('8', ['s', 'B'], ['v', 'OUT'])],
      [{ id: 'r', kind: 'resistor', x: 0, y: 0, props: { resistance: 1000 } }, { id: 's', kind: 'resistor', x: 0, y: 0, props: { resistance: 1000 } }]);
    expect(run(p)).toMatch(/a=2 /);
  });
  it('A0 wired to VDD moves the part to 0x21: a sketch at 0x20 gets e=2, at 0x21 e=0', () => {
    const base = [w('5', ['x', 'A0'], ['v', 'OUT'])];
    expect(run(rig(SK('wr(0, 0xFE);', '0x20'), 5, base))).toContain('e=2');
    expect(run(rig(SK('wr(0, 0xFE);', '0x21'), 5, base))).toContain('e=0');
  });
  it('the supply must be 1.8 V or more (1.7 V: address NACK, 1.8 V: ACK)', () => {
    expect(run(rig(SK('wr(0, 0xFE);'), 1.7))).toContain('e=2');
    expect(run(rig(SK('wr(0, 0xFE);'), 1.8))).toContain('e=0');
  });
  it('RESET wired to ground holds the part in reset: an output set high does not appear on D2; RESET wired to VDD runs', () => {
    const sk = SK('wr(0, 0xFE); wr(0x14, 1);');
    expect(last(run(rig(sk, 5, [w('5', ['x', 'GPA0'], ['uno', 'D2']), w('6', ['x', 'RESET'], ['gnd', 'GND'])])))).toMatch(/a=0 d2=0/);
    expect(last(run(rig(sk, 5, [w('5', ['x', 'GPA0'], ['uno', 'D2']), w('6', ['x', 'RESET'], ['v', 'OUT'])])))).toMatch(/a=1 d2=1/);
  });
  const R = (id: string, ohm: number) => ({ id, kind: 'resistor', x: 0, y: 0, props: { resistance: ohm } });
  it('the 100 kohm pull-up reads high against 500 kohm to ground (4.17 V, above 0.8 VDD) and low against 20 kohm (0.83 V, below 0.2 VDD)', () => {
    const one = (ohm: number) => run(rig(SK('wr(0x0C, 1);'), 5, [w('5', ['x', 'GPA0'], ['r', 'A']), w('6', ['r', 'B'], ['gnd', 'GND'])], [R('r', ohm)]));
    expect(last(one(500000))).toMatch(/a=1 /);
    expect(last(one(20000))).toMatch(/a=0 /);
  });
  it('against 47 kohm to ground the 100 kohm pull-up gives 1.6 V, in the hold band, so the pin keeps its low level (a 10 kohm pull-up would give 4.1 V and read high)', () => {
    const r = run(rig(SK('wr(0x0C, 1);'), 5, [w('5', ['x', 'GPA0'], ['r', 'A']), w('6', ['r', 'B'], ['gnd', 'GND'])], [R('r', 47000)]));
    expect(last(r)).toMatch(/a=0 /);
  });
  it('A0 at 0.5 V (below 0.25 VDD + 0.8 V) is low: address 0x20; A0 at 2.5 V is high: address 0x21', () => {
    const div = (top: number, bot: number, addr: string) => run(rig(SK('wr(0, 0xFE);', addr), 5, [w('5', ['x', 'A0'], ['t', 'A']), w('6', ['t', 'B'], ['v', 'OUT']), w('7', ['x', 'A0'], ['b', 'A']), w('8', ['b', 'B'], ['gnd', 'GND'])], [R('t', top), R('b', bot)]));
    expect(div(9000, 1000, '0x20')).toContain('e=0');
    expect(div(5000, 5000, '0x21')).toContain('e=0');
    expect(div(5000, 5000, '0x20')).toContain('e=2');
  });
  it('RESET at 2.5 V (above 0.2 VDD) is not a reset: the part runs', () => {
    const p = rig(SK('wr(0, 0xFE); wr(0x14, 1);'), 5, [w('5', ['x', 'GPA0'], ['uno', 'D2']), w('6', ['x', 'RESET'], ['t', 'A']), w('7', ['t', 'B'], ['v', 'OUT']), w('8', ['x', 'RESET'], ['b', 'A']), w('9', ['b', 'B'], ['gnd', 'GND'])], [R('t', 1000), R('b', 1000)]);
    expect(last(run(p))).toMatch(/a=1 d2=1/);
  });
});
