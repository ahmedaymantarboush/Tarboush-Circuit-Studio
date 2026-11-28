// AT24C256. Atmel doc 0670T-SEEPR-3/07, AT24C128/256 (https://ww1.microchip.com/downloads/en/devicedoc/doc0670.pdf): 64 byte pages, two byte word address,
// byte and page write, write cycle, acknowledge polling, current address, random and sequential read, 1.8 V minimum supply. Notes in docs/validation/at24c256.md.
import { describe, expect, it } from 'vitest';
import { SimulationEngine } from '../simulation/simulationEngine';
import { AckDevice, At24c256, at24c256WriteMs, I2cBus } from '../simulation/devices/i2c';
import type { TcsProject, TcsWire } from '../types/circuit';

const mk = (on: () => boolean = () => true) => new At24c256(0x50, on);
const settle = (d: At24c256) => d.tick(10);
const put = (d: At24c256, addr: number, ...v: number[]) => { d.write([addr >> 8, addr & 0xff, ...v]); settle(d); };
const get = (d: At24c256, addr: number, n = 1) => { d.write([addr >> 8, addr & 0xff]); return d.read(n); };

describe('At24c256 memory', () => {
  it('a byte write stores one byte and a random read (address bytes, then read) returns it; neighbours are untouched', () => {
    const d = mk(); const before = get(d, 0x1235, 1)[0]; put(d, 0x1234, 0xab); expect(get(d, 0x1234)).toEqual([0xab]); expect(get(d, 0x1235)).toEqual([before]); expect(get(d, 0x1233)).toEqual([before]);
  });
  it('the word address is 15 bits, high byte first: 0x0100 and 0x0001 are different cells and bit 7 of the high byte is ignored', () => {
    const d = mk(); put(d, 0x0100, 1); put(d, 0x0001, 2); expect(get(d, 0x0100)).toEqual([1]); expect(get(d, 0x0001)).toEqual([2]);
    put(d, 0x7fff, 9); expect(get(d, 0x7fff)).toEqual([9]); d.write([0xff, 0xff, 7]); settle(d); expect(get(d, 0x7fff)).toEqual([7]);
    d.write([0x80, 0x01]); expect(d.read(1)).toEqual([2]);
  });
  it('the memory reads 0xFF before anything is written (an erased part; the sheet does not say: UNVERIFIED)', () => {
    const d = mk(); expect(get(d, 0)).toEqual([0xff]); expect(get(d, 0x7fff)).toEqual([0xff]); expect(get(d, 0x4000, 3)).toEqual([0xff, 0xff, 0xff]);
  });
  it('a page write of 64 bytes fills the page in order; the next byte of a longer write wraps to the start of the same page and overwrites', () => {
    const d = mk(); const page = Array.from({ length: 64 }, (_, i) => i + 1); put(d, 0x0040, ...page); expect(get(d, 0x0040, 64)).toEqual(page);
    put(d, 0x0040, ...page, 0xee); expect(get(d, 0x0040)).toEqual([0xee]); expect(get(d, 0x0041)).toEqual([2]); expect(get(d, 0x0080)).toEqual([0xff]);
  });
  it('a page write that starts inside a page wraps inside that page, not into the next one (start 0x003E, 4 bytes: 3E, 3F, 00, 01)', () => {
    const d = mk(); put(d, 0x003e, 1, 2, 3, 4);
    expect(get(d, 0x003e)).toEqual([1]); expect(get(d, 0x003f)).toEqual([2]); expect(get(d, 0x0000)).toEqual([3]); expect(get(d, 0x0001)).toEqual([4]); expect(get(d, 0x0040)).toEqual([0xff]);
  });
  it('page size is 64: the boundary at 0x00C0 is also a boundary (start 0x00FF wraps to 0x00C0)', () => {
    const d = mk(); put(d, 0x00ff, 5, 6); expect(get(d, 0x00ff)).toEqual([5]); expect(get(d, 0x00c0)).toEqual([6]); expect(get(d, 0x0100)).toEqual([0xff]);
  });
  it('the last page wraps inside itself (start 0x7FFF, 2 bytes: 7FFF then 7FC0)', () => {
    const d = mk(); put(d, 0x7fff, 1, 2); expect(get(d, 0x7fff)).toEqual([1]); expect(get(d, 0x7fc0)).toEqual([2]);
  });
  it('data bytes are stored as 8 bit values', () => {
    const d = mk(); put(d, 5, 0x1ff, 0x100, -1); expect(get(d, 5, 3)).toEqual([0xff, 0, 0xff]);
  });
});

describe('At24c256 reads', () => {
  it('current address read returns the byte after the last one accessed and moves on; sequential read is the same stream', () => {
    const d = mk(); put(d, 0x0010, 1, 2, 3, 4); d.write([0x00, 0x10]); expect(d.read(1)).toEqual([1]); expect(d.read(1)).toEqual([2]); expect(d.read(2)).toEqual([3, 4]);
  });
  it('after a write the current address is the byte after the last one written, inside the page', () => {
    const d = mk(); put(d, 0x0000, 0x55); put(d, 0x0010, 7, 8); expect(d.read(1)).toEqual([0xff]); put(d, 0x003f, 1); expect(d.read(1)).toEqual([0x55]); expect(d.read(1)).toEqual([0xff]);
  });
  it('a sequential read crosses page boundaries and rolls over from the last byte of the array to address 0', () => {
    const d = mk(); put(d, 0x7fff, 0xaa); put(d, 0x0000, 0xbb); expect(get(d, 0x7ffe, 4)).toEqual([0xff, 0xaa, 0xbb, 0xff]);
    put(d, 0x003f, 1); put(d, 0x0040, 2); expect(get(d, 0x003f, 2)).toEqual([1, 2]);
  });
  it('a read of any length is bounded: 100000 bytes returns two passes of the array, not more', () => {
    const d = mk(); expect(d.read(100000).length).toBe(65536); expect(d.read(0)).toEqual([]);
  });
});

describe('At24c256 write cycle', () => {
  it('after a data write the part does not answer for 10 ms (tWR) and answers again after; an address only write starts no cycle', () => {
    const d = mk(); d.write([0, 1, 5]); expect(d.powered()).toBe(false); d.tick(9.9); expect(d.powered()).toBe(false); d.tick(0.1); expect(d.powered()).toBe(true);
    d.write([0, 1]); expect(d.powered()).toBe(true);
  });
  it('tWR follows the Table 4 column of the supply: 20 ms at 1.8 V, 10 ms at 2.5 V and 5 V; below 2.5 V is the 1.8 V column, 2.5 V and up the 10 ms ones', () => {
    expect([1.8, 2.0, 2.49].map(at24c256WriteMs)).toEqual([20, 20, 20]); expect([2.5, 3.3, 5, 5.5].map(at24c256WriteMs)).toEqual([10, 10, 10, 10]);
  });
  it('the device uses the 20 ms time at 1.8 V and the 10 ms time at 3.3 V, read when the write starts', () => {
    let v = 1.8; const d = new At24c256(0x50, () => true, () => v); d.write([0, 1, 5]); d.tick(19); expect(d.powered()).toBe(false); d.tick(1); expect(d.powered()).toBe(true);
    v = 3.3; d.write([0, 1, 5]); d.tick(9); expect(d.powered()).toBe(false); d.tick(1); expect(d.powered()).toBe(true);
    v = 1.8; d.write([0, 1, 5]); v = 5; d.tick(10); expect(d.powered()).toBe(false); // the cycle keeps the time it started with
  });
  it('a nonfinite supply reading falls back to the 10 ms time', () => {
    const d = new At24c256(0x50, () => true, () => NaN); d.write([0, 1, 5]); d.tick(10); expect(d.powered()).toBe(true);
  });
  it('writes and address changes sent during the write cycle are ignored', () => {
    const d = mk(); d.write([0, 1, 5]); d.write([0, 2, 6]); d.write([0, 1, 9]); settle(d); expect(get(d, 1)).toEqual([5]); expect(get(d, 2)).toEqual([0xff]);
  });
  it('through the bus the address is NACKed during the cycle (acknowledge polling) and ACKed after it', () => {
    const d = mk(), bus = new I2cBus([d]); expect(bus.write(0x50, [0, 0, 1])).toBe(true); expect(bus.probe(0x50)).toBe(false); expect(bus.write(0x50, [0, 0, 2])).toBe(false); expect(bus.read(0x50, 1)).toBeNull();
    bus.tick(10); expect(bus.probe(0x50)).toBe(true); bus.write(0x50, [0, 0]); expect(bus.read(0x50, 1)).toEqual([1]); expect(bus.scan()).toEqual([0x50]);
  });
  it('a write of only the high address byte changes nothing: no cycle, address kept (UNVERIFIED)', () => {
    const d = mk(); put(d, 0x0102, 3); d.write([0x01, 0x02]); d.write([0x7f]); expect(d.powered()).toBe(true); expect(d.read(1)).toEqual([3]);
    d.write([]); expect(d.powered()).toBe(true);
  });
  it('non finite, negative and zero steps do not shorten the cycle; an infinite step ends it', () => {
    const d = mk(); d.write([0, 0, 1]); for (const t of [NaN, -5, 0]) d.tick(t); expect(d.powered()).toBe(false); d.tick(Infinity); expect(d.powered()).toBe(true);
    const e = mk(); e.write([0, 0, 1]); e.tick(Number.MAX_VALUE); expect(e.powered()).toBe(true);
  });
});

describe('At24c256 supply', () => {
  it('the memory is kept over a supply loss; the address counter and a running write cycle are not (the cycle is taken as finished: UNVERIFIED)', () => {
    let on = true; const d = mk(() => on); d.powered(); put(d, 0x0000, 0x77); put(d, 0x0200, 0x42, 0x43); d.write([0x02, 0x00]); expect(d.read(1)).toEqual([0x42]);
    d.write([0x00, 0x09, 1]); on = false; d.tick(1); on = true; d.tick(1);
    expect(d.powered()).toBe(true); expect(d.read(1)).toEqual([0x77]); expect(get(d, 0x0200, 2)).toEqual([0x42, 0x43]); expect(get(d, 9)).toEqual([1]);
  });
  it('the loss is found on a tick with no bus access and the part does not answer while the supply is off', () => {
    let on = true; const d = mk(() => on); d.powered(); d.write([0, 3, 1]); on = false; d.tick(1); expect(d.powered()).toBe(false); on = true; expect(d.powered()).toBe(true);
    const bus = new I2cBus([mk(() => false)]); expect(bus.probe(0x50)).toBe(false);
  });
});

const w = (id: string, a: [string, string], b: [string, string]): TcsWire => ({ id, from: { nodeId: a[0], pinId: a[1] }, to: { nodeId: b[0], pinId: b[1] } });
const rig = (code: string, vcc: number, wired = true): TcsProject => ({
  format: 'tarboush-project', version: 1, exportedAt: '', name: 't', activeBoardId: 'uno',
  boards: [{ id: 'uno', boardKind: 'arduino-uno', x: 0, y: 0, activeFileGroupId: 'g', languageMode: 'arduino', serialBaudRate: 9600, libraries: [] }],
  fileGroups: { g: [{ name: 'main.ino', content: code }] },
  components: [{ id: 'x', kind: 'at24c256', x: 300, y: 0, props: {} }, { id: 'v', kind: 'power-5v', x: 0, y: 300, props: { voltage: vcc } }, { id: 'gnd', kind: 'power-gnd', x: 0, y: 340 }],
  wires: [w('1', ['uno', 'A4'], ['x', 'SDA']), w('2', ['uno', 'A5'], ['x', 'SCL']), w('3', ['v', 'OUT'], ['x', 'VCC']), w('4', ['gnd', 'GND'], ['x', 'GND'])].slice(0, wired ? 4 : 2),
}) as unknown as TcsProject;
const run = (p: TcsProject, ms = 1000) => { const e = new SimulationEngine(p); for (let i = 0; i < ms / 20; i++) e.step(20); return (e.getSerialLogs().uno ?? '').trim().split('\n').pop() ?? ''; };

// What the common Arduino EEPROM code does: a page write, acknowledge polling until the part answers, a random read of a block.
const SK = `#include <Wire.h>
void setup() { Serial.begin(9600); Wire.begin(); }
void loop() {
  Wire.beginTransmission(0x50); Wire.write(0x01); Wire.write(0x3E); Wire.write(11); Wire.write(22); Wire.write(33); Wire.write(44); int w = Wire.endTransmission();
  Wire.beginTransmission(0x50); int busy = Wire.endTransmission();
  int polls = 0; while (polls < 200) { Wire.beginTransmission(0x50); if (Wire.endTransmission() == 0) break; polls++; delay(1); }
  Wire.beginTransmission(0x50); Wire.write(0x01); Wire.write(0x3E); Wire.endTransmission(); Wire.requestFrom(0x50, 4);
  int a = Wire.read(); int b = Wire.read(); int c = Wire.read(); int d = Wire.read();
  Wire.beginTransmission(0x50); Wire.write(0x01); Wire.write(0x40); Wire.endTransmission(); Wire.requestFrom(0x50, 1); int e = Wire.read();
  Serial.print("w="); Serial.print(w); Serial.print(" busy="); Serial.print(busy != 0 ? 1 : 0); Serial.print(" polled="); Serial.print(polls > 0 && polls < 200 ? 1 : 0);
  Serial.print(" "); Serial.print(a); Serial.print(","); Serial.print(b); Serial.print(","); Serial.print(c); Serial.print(","); Serial.print(d); Serial.print(" next="); Serial.print(e);
  Wire.beginTransmission(0x50); Wire.write(0x01); Wire.write(0x00); Wire.endTransmission(); Wire.requestFrom(0x50, 2); int f = Wire.read(); int g = Wire.read();
  Serial.print(" wrap="); Serial.print(f); Serial.print(","); Serial.println(g);
  delay(100); }`;
describe('At24c256 through the real engine', () => {
  it('a sketch writing 4 bytes across a page edge: the part NACKs while writing and acknowledge polling ends; 11 and 22 are at 0x013E and 0x013F, 33 and 44 wrapped to 0x0100 and 0x0101, and 0x0140 was not written', () => {
    const out = run(rig(SK, 5));
    expect(out).toBe('w=0 busy=1 polled=1 11,22,255,255 next=255 wrap=33,44');
  });
  it('3.3 V and 1.8 V answer; 1.5 V (below the 1.8 V minimum) and a part with no SDA and SCL wires do not', () => {
    const probe = `#include <Wire.h>
void setup() { Serial.begin(9600); Wire.begin(); }
void loop() { Wire.beginTransmission(0x50); int e = Wire.endTransmission(); Serial.print("e="); Serial.println(e); delay(100); }`;
    expect(run(rig(probe, 3.3))).toBe('e=0'); expect(run(rig(probe, 1.8))).toBe('e=0'); expect(run(rig(probe, 1.5))).not.toBe('e=0'); expect(run(rig(probe, 5, false))).not.toBe('e=0');
  });
});
