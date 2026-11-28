// MCP4725 (Microchip DS22039D, https://ww1.microchip.com/downloads/aemDocuments/documents/OTH/ProductDocuments/DataSheets/22039d.pdf): write commands (Fig. 6-1, 6-2),
// read command (Fig. 6-3), Equation 5-1, Table 5-2, 5-3, EEPROM write time, general call (7.3). Notes in docs/validation/mcp4725.md.
// The analog output goes through the solver's analog drive hook (src/__tests__/analogDrive.test.ts).
import { describe, expect, it } from 'vitest';
import { SimulationEngine } from '../simulation/simulationEngine';
import { AckDevice, I2cBus, Mcp4725 } from '../simulation/devices/i2c';
import { I2cOutputs } from '../simulation/devices/factory';
import type { TcsProject, TcsWire } from '../types/circuit';

const mk = (on: () => boolean = () => true) => new Mcp4725(0x60, on);
const after = (d: Mcp4725, ms: number) => { for (let i = 0; i < ms; i++) d.tick(1); };
const rd5 = (d: Mcp4725) => d.read(5);

describe('Mcp4725 registers', () => {
  it('powers up at mid scale from the factory EEPROM (Table 5-3: PD = 00, D11 = 1, others 0): read gives status 80h (RDY), DAC 800h, EEPROM 0 08h 00h', () => {
    const d = mk();
    expect(d.output()).toEqual({ code: 0x800, pd: 0 });
    expect(rd5(d)).toEqual([0x80, 0x80, 0x00, 0x08, 0x00]);
  });
  it('the read is a 5 byte frame that repeats: status, D11-D4, D3-D0 in the high nibble, EEPROM PD and D11-D8, EEPROM D7-D0', () => {
    const d = mk(); d.write([0x40 | 0x04, 0xab, 0xc0]); // DAC 0xABC, PD = 10
    expect(d.read(10)).toEqual([0x84, 0xab, 0xc0, 0x08, 0x00, 0x84, 0xab, 0xc0, 0x08, 0x00]);
  });
  it('fast mode (C2 C1 = 00): first byte is 0 0 PD1 PD0 D11-D8, second D7-D0; the EEPROM is untouched and the first byte\'s bit 5 (C0 position) is PD1, not a command bit', () => {
    const d = mk(); d.write([0x2a, 0xbc]);
    expect(d.output()).toEqual({ code: 0xabc, pd: 2 });
    expect(rd5(d)).toEqual([0x84, 0xab, 0xc0, 0x08, 0x00]);
    d.write([0x0f, 0xff]); expect(d.output()).toEqual({ code: 0xfff, pd: 0 });
    d.write([0x30, 0x01]); expect(d.output()).toEqual({ code: 0x001, pd: 3 });
  });
  it('write DAC register (C2 C1 C0 = 010): byte 1 is 010 x x PD1 PD0 x, then D11-D4, then D3-D0 and four unused bits; the EEPROM is untouched', () => {
    const d = mk(); d.write([0x42, 0x12, 0x3f]);
    expect(d.output()).toEqual({ code: 0x123, pd: 1 });
    expect(rd5(d)).toEqual([0x82, 0x12, 0x30, 0x08, 0x00]);
  });
  it('write DAC register and EEPROM (011): the EEPROM takes the code and PD, RDY reads 0 for 25 ms (typical TWRITE) and 1 after', () => {
    const d = mk(); d.write([0x60 | 0x02, 0x34, 0x50]);
    expect(rd5(d)).toEqual([0x02, 0x34, 0x50, 0x23, 0x45]); // status: RDY 0, PD = 01; EEPROM byte 5: X PD1 PD0 X D11-D8 = 0 01 0 0011
    after(d, 24); expect(d.read(1)[0] & 0x80).toBe(0);
    after(d, 1); expect(d.read(1)[0] & 0x80).toBe(0x80);
  });
  it('any write during the EEPROM write is ignored, fast mode and repeat bytes included; it works again once RDY is 1', () => {
    const d = mk(); d.write([0x60, 0x11, 0x10]); after(d, 10);
    d.write([0x0f, 0xff]); d.write([0x40, 0xff, 0xf0]); d.write([0x60, 0xff, 0xf0]);
    expect(d.output()).toEqual({ code: 0x111, pd: 0 });
    after(d, 15); d.write([0x0f, 0xff]); expect(d.output().code).toBe(0xfff);
  });
  it('repeat bytes: the last complete group wins (fast pairs and three byte groups); a trailing partial group and a lone data byte are ignored', () => {
    const d = mk();
    d.write([0x01, 0x23, 0x04, 0x56]); expect(d.output().code).toBe(0x456);
    d.write([0x40, 0x11, 0x20, 0x40, 0x33, 0x40]); expect(d.output().code).toBe(0x334);
    d.write([0x40, 0x55, 0x60, 0x40, 0x77]); expect(d.output().code).toBe(0x556);
    d.write([0x0a]); expect(d.output().code).toBe(0x556);
    d.write([0x40, 0x99]); expect(d.output().code).toBe(0x556);
    d.write([0x09, 0x88, 0x07]); expect(d.output().code).toBe(0x988); // one complete fast pair, then a lone byte
    d.write([]); expect(d.output().code).toBe(0x988);
  });
  it('the reserved commands (C2 = 1) are ignored (and so is what follows in the same write)', () => {
    const d = mk(); d.write([0x0f, 0xff]);
    for (const c of [0x80, 0xa0, 0xc0, 0xe0]) { d.write([c, 0x12, 0x30]); expect(d.output().code).toBe(0xfff); }
    d.write([0x80, 0x12, 0x30, 0x40, 0x22, 0x20]); expect(d.output().code).toBe(0xfff);
  });
  it('the EEPROM value is what comes back after a supply loss (also on an idle bus), without EEPROM writes it is mid scale again', () => {
    let on = true; const d = mk(() => on); d.powered();
    d.write([0x60 | 0x06, 0x12, 0x30]); after(d, 30); d.write([0x0f, 0xff]);
    on = false; d.tick(20); on = true; d.tick(0);
    expect(d.output()).toEqual({ code: 0x123, pd: 3 });
    expect(rd5(d)).toEqual([0x86, 0x12, 0x30, 0x61, 0x23]);
    const e = mk(() => on); e.powered(); e.write([0x0f, 0xff]);
    on = false; e.tick(20); on = true; e.tick(0);
    expect(e.output()).toEqual({ code: 0x800, pd: 0 });
  });
  it('a supply loss during the EEPROM write completes the write (UNVERIFIED: the sheet does not say) and RDY is 1 after the loss', () => {
    let on = true; const d = mk(() => on); d.powered();
    d.write([0x60, 0x12, 0x30]); on = false; d.tick(1); on = true; d.tick(0);
    expect(d.output().code).toBe(0x123); expect(d.read(1)[0] & 0x80).toBe(0x80);
  });
  it('no time passes while unpowered: an EEPROM write started before a loss is finished at the loss', () => {
    let on = true; const d = mk(() => on); d.powered(); d.write([0x60, 0x12, 0x30]); on = false; d.tick(100); on = true; d.tick(0);
    expect(d.read(1)[0] & 0x80).toBe(0x80);
  });
  it('general call reset (second byte 06h) reloads the DAC register and PD bits from the EEPROM; wake-up (09h) clears the PD bits in the DAC register only', () => {
    const d = mk(); d.write([0x60 | 0x04, 0x12, 0x30]); after(d, 30); d.write([0x0f, 0xff]);
    d.generalCall(0x06); expect(d.output()).toEqual({ code: 0x123, pd: 2 });
    d.write([0x3a, 0xbc]); expect(d.output()).toEqual({ code: 0xabc, pd: 3 });
    d.generalCall(0x09); expect(d.output()).toEqual({ code: 0xabc, pd: 0 });
    expect(rd5(d)).toEqual([0x80, 0xab, 0xc0, 0x41, 0x23]); // EEPROM keeps PD = 10
    d.generalCall(0x04); d.generalCall(0x00); d.generalCall(0xff); expect(d.output()).toEqual({ code: 0xabc, pd: 0 }); // other second bytes do nothing
  });
  it('a general call reset does not abort an EEPROM write in progress and the write ignore rule still holds', () => {
    const d = mk(); d.write([0x60, 0x12, 0x30]); d.generalCall(0x06); expect(d.read(1)[0] & 0x80).toBe(0);
  });
});

describe('Mcp4725 hardening', () => {
  it('fast mode pairs advance by two bytes: [01 23] [02 34] [05 67] leaves code 567h, and an odd tail does not move the pair boundary', () => {
    const d = mk(); d.write([0x01, 0x23, 0x02, 0x34, 0x05, 0x67]); expect(d.output()).toEqual({ code: 0x567, pd: 0 });
    d.write([0x01, 0x23, 0x02, 0x34, 0x05]); expect(d.output()).toEqual({ code: 0x234, pd: 0 });
  });
  it('bytes after an EEPROM write group in the same transmission fall in the busy window and are ignored', () => {
    const d = mk(); d.write([0x60, 0x12, 0x30, 0x0f, 0xff]);
    expect(d.output()).toEqual({ code: 0x123, pd: 0 }); expect(d.read(5).slice(3)).toEqual([0x01, 0x23]);
  });
  it('the read frame shows the EEPROM PD bits in bits 6 and 5 and D11 to D8 in the low nibble: PD 11, code ABCh gives 6Ah BCh; the DAC byte 0 has PD in bits 2 and 1', () => {
    const d = mk(); d.write([0x60 | 0x06, 0xab, 0xc0]);
    expect(d.read(5)).toEqual([0x06, 0xab, 0xc0, 0x6a, 0xbc]); // RDY 0 while the EEPROM is written
    after(d, 30); expect(d.read(1)[0]).toBe(0x86);
  });
  it('general call bytes other than 06h and 09h change nothing (04h and 00h and 08h, 07h, 0Ah)', () => {
    for (const g of [0x00, 0x04, 0x05, 0x07, 0x08, 0x0a, 0xff]) {
      const d = mk(); d.write([0x2a, 0xbc]); d.generalCall(g); expect(d.output()).toEqual({ code: 0xabc, pd: 2 });
    }
  });
  it('tick ignores NaN, negative and zero steps; an infinite step ends the EEPROM write; a step shorter than 25 ms leaves it busy', () => {
    const d = mk(); d.write([0x60, 0x12, 0x30]);
    d.tick(NaN); d.tick(-100); d.tick(0); expect(d.read(1)[0] & 0x80).toBe(0);
    d.tick(24); expect(d.read(1)[0] & 0x80).toBe(0); d.tick(0.9); expect(d.read(1)[0] & 0x80).toBe(0); d.tick(0.2); expect(d.read(1)[0] & 0x80).toBe(0x80);
    const e = mk(); e.write([0x60, 0x12, 0x30]); e.tick(Infinity); expect(e.read(1)[0] & 0x80).toBe(0x80);
  });
});

describe('I2cBus general call', () => {
  it('address 0 is acknowledged when a powered device handles general calls, and delivers the second byte to each; other devices do not take it', () => {
    const d = mk(); const bus = new I2cBus([d, new AckDevice(0x20, 'x')]);
    d.write([0x0f, 0xff]);
    expect(bus.write(0, [0x06])).toBe(true);
    expect(d.output().code).toBe(0x800);
    expect(new I2cBus([new AckDevice(0x20, 'x')]).write(0, [0x06])).toBe(false);
    expect(new I2cBus([mk(() => false)]).write(0, [0x06])).toBe(false);
    expect(bus.scan()).toEqual([0x20, 0x60]); // a scan does not list address 0
  });
});

const w = (id: string, a: [string, string], b: [string, string]): TcsWire => ({ id, from: { nodeId: a[0], pinId: a[1] }, to: { nodeId: b[0], pinId: b[1] } });
const rig = (code: string, vcc: number, extraComps: object[] = [], extraWires: TcsWire[] = [], props: object = {}): TcsProject => ({
  format: 'tarboush-project', version: 1, exportedAt: '', name: 't', activeBoardId: 'uno',
  boards: [{ id: 'uno', boardKind: 'arduino-uno', x: 0, y: 0, activeFileGroupId: 'g', languageMode: 'arduino', serialBaudRate: 9600, libraries: [] }],
  fileGroups: { g: [{ name: 'main.ino', content: code }] },
  components: [{ id: 'x', kind: 'mcp4725', x: 300, y: 0, props }, { id: 'v', kind: 'power-5v', x: 0, y: 300, props: { voltage: vcc } }, { id: 'gnd', kind: 'power-gnd', x: 0, y: 340 }, ...extraComps],
  wires: [w('1', ['uno', 'A4'], ['x', 'SDA']), w('2', ['uno', 'A5'], ['x', 'SCL']), w('3', ['v', 'OUT'], ['x', 'VCC']), w('4', ['gnd', 'GND'], ['x', 'GND']), ...extraWires],
}) as unknown as TcsProject;
const run = (p: TcsProject, ms = 400) => { const e = new SimulationEngine(p); for (let i = 0; i < ms / 20; i++) e.step(20); return { log: e.getSerialLogs().uno ?? '', v: (pin: string) => e.getTelemetry().nodeVoltages[`x:${pin}`] ?? 0 }; };
const R = (id: string, ohms: number) => ({ id, kind: 'resistor', x: 0, y: 0, props: { resistance: ohms } });
const toGnd = (ohms = 1e4): [object[], TcsWire[]] => [[R('rl', ohms)], [w('5', ['x', 'OUT'], ['rl', 'A']), w('6', ['rl', 'B'], ['gnd', 'GND'])]];
const toVcc = (ohms: number): [object[], TcsWire[]] => [[R('rp', ohms)], [w('5', ['x', 'OUT'], ['rp', 'A']), w('6', ['rp', 'B'], ['v', 'OUT'])]];
const SK = (bytes: number[], addr = '0x60') => `#include <Wire.h>
void setup() { Serial.begin(9600); Wire.begin(); Wire.beginTransmission(${addr}); ${bytes.map((b) => `Wire.write(${b});`).join(' ')} Serial.print("e="); Serial.println(Wire.endTransmission()); }
void loop() {}`;
const near = (a: number, b: number, tol = 0.002) => Math.abs(a - b) <= tol;

describe('Mcp4725 output through the real engine', () => {
  it('with no write the pin holds mid scale (EEPROM default): 5 V x 2048 / 4096 = 2.5 V behind 1 ohm (ROUT) into 10k reads 2.5 x 10000 / 10001 = 2.49975 V', () => {
    const [c, wr] = toGnd();
    const r = run(rig('void setup() {} void loop() {}', 5, c, wr));
    expect(near(r.v('OUT'), 2.49975, 0.0005)).toBe(true);
  });
  it('Equation 5-1: code x VDD / 4096. 0x400 at 5 V is 1.25 V, 0xFFF is 4.99878 V (10k load: x 0.9999), 0 is 0 V; 3.3 V supply, 0x800 is 1.65 V', () => {
    const [c, wr] = toGnd();
    expect(near(run(rig(SK([0x04, 0x00]), 5, c, wr)).v('OUT'), 1.25 * 0.9999, 0.0005)).toBe(true);
    expect(near(run(rig(SK([0x0f, 0xff]), 5, c, wr)).v('OUT'), 5 * 4095 / 4096 * 0.9999, 0.0005)).toBe(true);
    expect(near(run(rig(SK([0x00, 0x00]), 5, c, wr)).v('OUT'), 0, 0.0005)).toBe(true);
    expect(near(run(rig(SK([0x08, 0x00]), 3.3, c, wr)).v('OUT'), 1.65 * 0.9999, 0.0005)).toBe(true);
  });
  it('the three byte write gives the same level: 0x40, 0x40, 0x00 is code 0x400', () => {
    const [c, wr] = toGnd();
    expect(near(run(rig(SK([0x40, 0x40, 0x00]), 5, c, wr)).v('OUT'), 1.25 * 0.9999, 0.0005)).toBe(true);
  });
  it('ROUT of 1 ohm: a 1 ohm load halves the level (2.5 V x 1 / (1 + 1) = 1.25 V)', () => {
    const [c, wr] = toGnd(1);
    expect(near(run(rig('void setup() {} void loop() {}', 5, c, wr)).v('OUT'), 1.25, 0.0005)).toBe(true);
  });
  it('power-down loads (Table 5-2) with a 9k pull-up to 5 V: PD = 01 (1k to ground) gives 5 x 1k / 10k = 0.5 V, PD = 10 (100k) 5 x 100k / 109k = 4.58716 V, PD = 11 (500k) 5 x 500k / 509k = 4.91159 V', () => {
    const [c, wr] = toVcc(9000);
    expect(near(run(rig(SK([0x10, 0x00]), 5, c, wr)).v('OUT'), 0.5)).toBe(true);
    expect(near(run(rig(SK([0x20, 0x00]), 5, c, wr)).v('OUT'), 4.58716)).toBe(true);
    expect(near(run(rig(SK([0x30, 0x00]), 5, c, wr)).v('OUT'), 4.91159)).toBe(true);
  });
  it('normal mode with the same pull-up: 2.5 V behind 1 ohm and 5 V behind 9k meet at (2.5 / 1 + 5 / 9000) / (1 + 1 / 9000) = 2.50028 V', () => {
    const [c, wr] = toVcc(9000);
    expect(near(run(rig(SK([0x08, 0x00]), 5, c, wr)).v('OUT'), 2.50028, 0.0005)).toBe(true);
  });
  it('a general call reset sent by the sketch returns the output to the EEPROM level, and wake-up (09h) leaves power-down', () => {
    const [c, wr] = toGnd();
    const sk = (g: number) => `#include <Wire.h>
void setup() { Serial.begin(9600); Wire.begin(); Wire.beginTransmission(0x60); Wire.write(0x0f); Wire.write(0xff); Wire.endTransmission();
 Wire.beginTransmission(0); Wire.write(${g}); Serial.print("g="); Serial.println(Wire.endTransmission()); } void loop() {}`;
    const r = run(rig(sk(6), 5, c, wr)); expect(r.log).toContain('g=0'); expect(near(r.v('OUT'), 2.49975, 0.0005)).toBe(true);
    const [c2, w2] = toVcc(9000);
    const p = `#include <Wire.h>
void setup() { Wire.begin(); Wire.beginTransmission(0x60); Wire.write(0x18); Wire.write(0x00); Wire.endTransmission();
 Wire.beginTransmission(0); Wire.write(9); Wire.endTransmission(); } void loop() {}`;
    expect(near(run(rig(p, 5, c2, w2)).v('OUT'), 2.50028, 0.0005)).toBe(true);
  });
  it('below 2.7 V the part is off: no ACK and the pin floats (the 9k pull-up to the 2.6 V supply reads 2.6 V, not a DAC level of 1.3 V); at 2.7 V it drives 1.35 V', () => {
    const [c, wr] = toVcc(9000);
    const off = run(rig(SK([0x08, 0x00]), 2.6, c, wr));
    expect(off.log).toContain('e=2'); expect(near(off.v('OUT'), 2.6, 0.001)).toBe(true);
    const [c2, w2] = toGnd();
    const on = run(rig(SK([0x08, 0x00]), 2.7, c2, w2));
    expect(on.log).toContain('e=0'); expect(near(on.v('OUT'), 1.35 * 0.9999, 0.0005)).toBe(true);
  });
  it('props.i2cAddress moves the part (0x61 is the sheet\'s A0 = 1 address; the catalog has no A0 pin)', () => {
    expect(run(rig(SK([0x08, 0x00], '0x61'), 5, [], [], { i2cAddress: 0x61 }), 200).log).toContain('e=0');
    expect(run(rig(SK([0x08, 0x00], '0x61'), 5), 200).log).toContain('e=2');
  });
  it('the pin has no drive before anything powers the part: with the supply wire gone the pin floats', () => {
    const p = rig('void setup() {} void loop() {}', 5, ...toVcc(9000)); p.wires = p.wires.filter((x) => x.id !== '3');
    expect(near(run(p).v('OUT'), 5, 0.001)).toBe(true);
  });
  it('the output is referenced to the part\'s own GND pin, and VDD is VCC minus GND: 5 V on VCC with GND on a 2 V rail is VDD 3 V, so code 0x800 gives 2 + 1.5 = 3.5 V', () => {
    const p = rig('void setup() {} void loop() {}', 5, [{ id: 'v2', kind: 'power-5v', x: 0, y: 380, props: { voltage: 2 } }], [w('9', ['v2', 'OUT'], ['x', 'GND'])]);
    p.wires = p.wires.filter((x) => x.id !== '4');
    expect(near(run(p).v('OUT'), 3.5, 0.001)).toBe(true);
  });
  it('eligibility uses the same differential supply as the amplitude: VCC 5 V with GND on 3 V is VDD 2 V, below 2.7 V, so no ACK and the pin floats (9k pull-up to VCC reads 5 V, not 4 V); GND on 2 V (VDD 3 V) drives 2 + 1.5 V', () => {
    const lift = (v: number, code: string, loadKind: 'toVcc' | 'toGnd') => {
      const p = rig(code, 5, [{ id: 'v2', kind: 'power-5v', x: 0, y: 380, props: { voltage: v } }, ...(loadKind === 'toVcc' ? toVcc(9000)[0] : [])], [w('9', ['v2', 'OUT'], ['x', 'GND']), ...(loadKind === 'toVcc' ? toVcc(9000)[1] : [])]);
      p.wires = p.wires.filter((x) => x.id !== '4'); return p;
    };
    const off = run(lift(3, SK([0x08, 0x00]), 'toVcc')); expect(off.log).toContain('e=2'); expect(near(off.v('OUT'), 5, 0.001)).toBe(true);
    const on = run(lift(2, SK([0x08, 0x00]), 'toVcc')); expect(on.log).toContain('e=0'); expect(near(on.v('OUT'), 3.5, 0.02)).toBe(true); // 9k pull-up to 5 V pulls the 1 ohm output up by about 0.0004 V
  });
  it('a powered part holds its level with SDA and SCL unwired (EEPROM mid scale 2.49975 V through 10k) and does not ACK; with only one of the two unwired the same', () => {
    const [c, wr] = toGnd();
    for (const gone of [['1', '2'], ['1'], ['2']]) {
      const p = rig(SK([0x0f, 0xff]), 5, c, wr); p.wires = p.wires.filter((x) => !gone.includes(x.id));
      const r = run(p); expect(r.log).toContain('e=2'); expect(near(r.v('OUT'), 2.49975, 0.0005)).toBe(true);
    }
  });
  it('a project without any controller board still drives the pin (mid scale 2.49975 V into 10k), and an unpowered part does not', () => {
    const [c, wr] = toGnd();
    const p = rig('void setup() {} void loop() {}', 5, c, wr); p.boards = []; p.fileGroups = {}; p.wires = p.wires.filter((x) => x.id !== '1' && x.id !== '2');
    expect(near(run(p).v('OUT'), 2.49975, 0.0005)).toBe(true);
    const q = rig('void setup() {} void loop() {}', 5, c, wr); q.boards = []; q.fileGroups = {}; q.wires = q.wires.filter((x) => !['1', '2', '3'].includes(x.id));
    expect(near(run(q).v('OUT'), 0, 0.001)).toBe(true);
  });
  it('the engine advances the EEPROM write time: a fast write 100 ms after a DAC and EEPROM write is accepted (0xFFF), one issued right after it is not', () => {
    const [c, wr] = toGnd();
    const sk = (wait: number) => `#include <Wire.h>
void setup() { Wire.begin(); Wire.beginTransmission(0x60); Wire.write(0x60); Wire.write(0x40); Wire.write(0x00); Wire.endTransmission(); delay(${wait});
 Wire.beginTransmission(0x60); Wire.write(0x0f); Wire.write(0xff); Wire.endTransmission(); } void loop() {}`;
    expect(near(run(rig(sk(100), 5, c, wr), 400).v('OUT'), 5 * 4095 / 4096 * 0.9999, 0.0005)).toBe(true);
    expect(near(run(rig(sk(1), 5, c, wr), 400).v('OUT'), 1.25 * 0.9999, 0.0005)).toBe(true);
  });
  it('a non finite supply difference (infinite or NaN VCC) is not a powered part: no drive', () => {
    const comp = { id: 'x', kind: 'mcp4725', x: 0, y: 0, props: {} };
    const proj = { components: [comp], wires: [], boards: [] } as unknown as TcsProject;
    const mkOut = (vcc: number, gnd: number) => new I2cOutputs({ project: () => proj, voltage: (_c, p) => (p === 'VCC' ? vcc : gnd), nfcTag: () => null, customComponents: [], startTime: new Date() });
    expect(Object.keys(mkOut(5, 0).drives())).toEqual(['x:OUT']);
    expect(mkOut(Infinity, 0).drives()).toEqual({}); expect(mkOut(NaN, 0).drives()).toEqual({}); expect(mkOut(5, -Infinity).drives()).toEqual({});
    expect(mkOut(2.69, 0).drives()).toEqual({}); expect(Object.keys(mkOut(2.7, 0).drives())).toEqual(['x:OUT']);
  });
});
