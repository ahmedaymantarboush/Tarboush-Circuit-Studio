// BH1750FVI (ROHM, https://www.mouser.com/datasheet/2/348/bh1750fvi-e-186247.pdf): instruction set, I2C bus access, "adjust measurement result" pages.
// Notes in docs/validation/bh1750.md.
import { describe, expect, it } from 'vitest';
import { SimulationEngine } from '../simulation/simulationEngine';
import { Bh1750 } from '../simulation/devices/i2c';
import type { TcsProject, TcsWire } from '../types/circuit';

const mk = (o: { lux?: () => number; on?: () => boolean } = {}) => new Bh1750(0x23, o.lux ?? (() => 100), o.on ?? (() => true));
const cmd = (d: Bh1750, op: number) => d.write([op]);
const word = (d: Bh1750) => { const [h, l] = d.read(2); return (h << 8) | l; };
const after = (d: Bh1750, ms: number) => { for (let i = 0; i < ms; i++) d.tick(1); };

describe('Bh1750 commands and data', () => {
  it('powers up in Power Down with a zero data register and an idle bus', () => {
    const d = mk();
    expect(word(d)).toBe(0);
    after(d, 500);
    expect(word(d)).toBe(0);
  });
  it('H mode: 100 lx counts 120 (lux x 1.2), ready after 120 ms and not 119 ms; high byte first', () => {
    const d = mk(); cmd(d, 0x10);
    after(d, 119); expect(word(d)).toBe(0);
    after(d, 1); expect(word(d)).toBe(120);
    const hi = mk({ lux: () => 28067 }); cmd(hi, 0x10); after(hi, 120);
    expect(hi.read(2)).toEqual([0x83, 0x90]); // the sheet's worked example: 0x8390 = 33680, / 1.2 = 28067
  });
  it('H2 mode counts twice as much (0.5 lx per count): 100 lx gives 240', () => {
    const d = mk(); cmd(d, 0x11); after(d, 120); expect(word(d)).toBe(240);
  });
  it('L mode is ready after 16 ms and counts like H mode', () => {
    const d = mk(); cmd(d, 0x13);
    after(d, 15); expect(word(d)).toBe(0);
    after(d, 1); expect(word(d)).toBe(120);
  });
  it('one time modes (20h, 21h, 23h) give the same counts, then go to Power Down: the result stays and no new measurement runs', () => {
    for (const [op, ms, want] of [[0x20, 120, 120], [0x21, 120, 240], [0x23, 16, 120]] as const) {
      let lux = 100; const d = mk({ lux: () => lux }); cmd(d, op); after(d, ms);
      expect(word(d)).toBe(want);
      lux = 200; after(d, 500);
      expect(word(d)).toBe(want);
    }
  });
  it('continuous mode keeps updating with the live illuminance', () => {
    let lux = 100; const d = mk({ lux: () => lux }); cmd(d, 0x10); after(d, 120);
    expect(word(d)).toBe(120);
    lux = 50; after(d, 120); expect(word(d)).toBe(60);
  });
  it('measurement time carries over between updates (50 ms ticks: updates at 150 ms and 240 ms of simulated time, not 150 and 270)', () => {
    let lux = 100; const d = mk({ lux: () => lux }); cmd(d, 0x10);
    for (let i = 0; i < 3; i++) d.tick(50); // 150 ms: first update at 120 ms
    expect(word(d)).toBe(120);
    lux = 50;
    d.tick(50); d.tick(50); // 250 ms: second update was due at 240 ms
    expect(word(d)).toBe(60);
  });
  it('the count saturates at 65535 and 0 lx reads 0', () => {
    let lux = 100000; const d = mk({ lux: () => lux }); cmd(d, 0x10); after(d, 120);
    expect(word(d)).toBe(0xffff);
    lux = 0; after(d, 120); expect(word(d)).toBe(0);
  });
  it('MTreg: 01000_MT[7:5] then 011_MT[4:0] set 138 (1000_1010) and double both the count and the measurement time', () => {
    const d = mk(); cmd(d, 0x44); cmd(d, 0x6a); cmd(d, 0x10);
    after(d, 239); expect(word(d)).toBe(0);
    after(d, 1); expect(word(d)).toBe(240);
  });
  it('MTreg range 31..254 (sheet): 31 counts 0.45 times as much in 0.45 times the time (100 lx gives 54), 254 gives 3.68 times (the 255 the bits would give is clamped)', () => {
    const lo = mk(); cmd(lo, 0x40); cmd(lo, 0x7f); cmd(lo, 0x10); after(lo, 60); expect(word(lo)).toBe(54);
    const hi = mk(); cmd(hi, 0x47); cmd(hi, 0x7f); cmd(hi, 0x10); after(hi, 600); expect(word(hi)).toBe(Math.round(100 * 1.2 * 254 / 69));
  });
  it('the MTreg low bits can be written before the high bits: 0x6a then 0x44 is 138 as well', () => {
    const d = mk(); cmd(d, 0x6a); cmd(d, 0x44); cmd(d, 0x10);
    after(d, 239); expect(word(d)).toBe(0);
    after(d, 1); expect(word(d)).toBe(240);
    const e = mk(); cmd(e, 0x7a); cmd(e, 0x44); cmd(e, 0x10); after(e, 400); // low bits 11010 (bit 4 set) kept: MTreg 100_11010 = 154
    expect(word(e)).toBe(Math.round(100 * 1.2 * 154 / 69));
  });
  it('MTreg values outside 31..254 are clamped (UNVERIFIED in the sheet): MT = 0 behaves as 31', () => {
    const d = mk(); cmd(d, 0x40); cmd(d, 0x60); cmd(d, 0x10); after(d, 60); expect(word(d)).toBe(54);
  });
  it('Reset (07h) clears the data register only in Power On; in Power Down it does nothing', () => {
    const d = mk(); cmd(d, 0x20); after(d, 120); expect(word(d)).toBe(120);
    cmd(d, 0x07); expect(word(d)).toBe(120); // one time mode left it in Power Down
    cmd(d, 0x01); cmd(d, 0x07); expect(word(d)).toBe(0);
  });
  it('Power Down (00h) stops a running continuous measurement and keeps the result', () => {
    let lux = 100; const d = mk({ lux: () => lux }); cmd(d, 0x10); after(d, 120); cmd(d, 0x00);
    lux = 50; after(d, 500); expect(word(d)).toBe(120);
    cmd(d, 0x10); after(d, 119); expect(word(d)).toBe(120); // the restart takes a full period
  });
  it('a measurement command alone is Power On: Reset (07h) right after it, with no 01h, clears the data register', () => {
    const d = mk(); cmd(d, 0x10); after(d, 120); expect(word(d)).toBe(120);
    cmd(d, 0x07); expect(word(d)).toBe(0);
  });
  it('Power On (01h) alone starts no measurement', () => {
    const d = mk(); cmd(d, 0x01); after(d, 500); expect(word(d)).toBe(0);
  });
  it('an unknown opcode and an empty write change nothing; only the first byte of a write is an opcode', () => {
    const d = mk(); cmd(d, 0x10); after(d, 120);
    cmd(d, 0xff); cmd(d, 0x05); after(d, 120); expect(word(d)).toBe(120);
    let lux = 100; const f = mk({ lux: () => lux }); cmd(f, 0x10); after(f, 120); f.write([]); lux = 50; after(f, 120);
    expect(word(f)).toBe(60); // an address probe (no data) does not stop the measurement
    const e = mk(); e.write([0x01, 0x10]); after(e, 500); expect(word(e)).toBe(0);
  });
  it('bytes after the two data bytes read 0', () => {
    const d = mk(); cmd(d, 0x10); after(d, 120);
    expect(d.read(4)).toEqual([0, 120, 0, 0]);
  });
  it('a supply loss on an idle bus (no transaction, one 20 ms tick) resets data, MTreg and mode, and the conversion does not resume', () => {
    let on = true; const d = mk({ on: () => on });
    d.powered(); cmd(d, 0x44); cmd(d, 0x6a); cmd(d, 0x10); after(d, 240); expect(word(d)).toBe(240);
    on = false; d.tick(20); on = true; d.tick(1);
    expect(word(d)).toBe(0);
    after(d, 500); expect(word(d)).toBe(0); // continuous mode did not survive
    cmd(d, 0x10); after(d, 119); expect(word(d)).toBe(0); after(d, 1); expect(word(d)).toBe(120); // MTreg is 69 again
  });
  it('no conversion advances while the supply is off', () => {
    let on = true; const d = mk({ on: () => on });
    d.powered(); cmd(d, 0x10); after(d, 60); on = false; after(d, 500);
    expect(word(d)).toBe(0);
  });
  it('a supply loss resets everything: data, MTreg and mode', () => {
    let on = true; const d = mk({ on: () => on });
    d.powered(); cmd(d, 0x44); cmd(d, 0x6a); cmd(d, 0x10); after(d, 240); expect(word(d)).toBe(240);
    on = false; d.powered(); on = true; d.powered();
    expect(word(d)).toBe(0); after(d, 500); expect(word(d)).toBe(0);
    cmd(d, 0x10); after(d, 120); expect(word(d)).toBe(120); // MTreg back to 69
  });
});

const w = (id: string, a: [string, string], b: [string, string]): TcsWire => ({ id, from: { nodeId: a[0], pinId: a[1] }, to: { nodeId: b[0], pinId: b[1] } });
const rig = (code: string, vcc: number, props: object = {}, extra: TcsWire[] = []): TcsProject => ({
  format: 'tarboush-project', version: 1, exportedAt: '', name: 't', activeBoardId: 'uno',
  boards: [{ id: 'uno', boardKind: 'arduino-uno', x: 0, y: 0, activeFileGroupId: 'g', languageMode: 'arduino', serialBaudRate: 9600, libraries: [] }],
  fileGroups: { g: [{ name: 'main.ino', content: code }] },
  components: [{ id: 'x', kind: 'bh1750', x: 300, y: 0, props }, { id: 'v', kind: 'power-5v', x: 0, y: 300, props: { voltage: vcc } }, { id: 'gnd', kind: 'power-gnd', x: 0, y: 340 }],
  wires: [w('1', ['uno', 'A4'], ['x', 'SDA']), w('2', ['uno', 'A5'], ['x', 'SCL']), w('3', ['v', 'OUT'], ['x', 'VCC']), w('4', ['gnd', 'GND'], ['x', 'GND']), ...extra],
}) as unknown as TcsProject;
const run = (p: TcsProject, ms = 600) => { const e = new SimulationEngine(p); for (let i = 0; i < ms / 20; i++) e.step(20); return e.getSerialLogs().uno ?? ''; };
const last = (log: string) => log.trim().split('\n').pop() ?? '';

const SK = (addr = '0x23') => `#include <Wire.h>
void setup() { Serial.begin(9600); Wire.begin(); Wire.beginTransmission(${addr}); Wire.write(0x10); Serial.print("e="); Serial.println(Wire.endTransmission()); }
void loop() { Wire.requestFrom(${addr}, 2); int h = Wire.read(); int l = Wire.read(); Serial.print("n="); Serial.println(h * 256 + l); delay(100); }`;

describe('Bh1750 through the real engine', () => {
  it('a sketch reading 0x23 gets lux x 1.2 counts for the lux property (350 lx default gives 420, 1000 lx gives 1200)', () => {
    expect(last(run(rig(SK(), 3.3)))).toBe('n=420');
    expect(last(run(rig(SK(), 3.3, { lux: 1000 })))).toBe('n=1200');
  });
  it('the first read right after the command is still 0 (the measurement takes 120 ms)', () => {
    const lines = run(rig(SK(), 3.3), 200).trim().split('\n');
    expect(lines[1].trim()).toBe('n=0');
  });
  it('it needs a supply of 2.4 V (2.3 V: no ACK, 2.4 V: ACK)', () => {
    expect(run(rig(SK(), 2.3), 200)).toContain('e=2');
    expect(run(rig(SK(), 2.4), 200)).toContain('e=0');
  });
  it('props.i2cAddress overrides the default 0x23 (0x5C is the sheet\'s other address)', () => {
    expect(run(rig(SK('0x5C'), 3.3, { i2cAddress: 0x5c }), 200)).toContain('e=0');
    expect(run(rig(SK('0x5C'), 3.3), 200)).toContain('e=2');
  });
});
