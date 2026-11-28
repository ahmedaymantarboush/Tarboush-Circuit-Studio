// PCA9685. Datasheet NXP Rev. 4, 16 April 2015 (https://cdn-shop.adafruit.com/datasheets/PCA9685.pdf): section 7.1 addresses, 7.2 control register, 7.3 registers
// (Tables 4 to 12), 7.3.5 PRE_SCALE, 7.6 software reset, VDD 2.3 to 5.5 V. The catalog part has no LED0 to LED15, A0 to A5 or OE pins. Notes in docs/validation/pca9685.md.
import { describe, expect, it } from 'vitest';
import { SimulationEngine } from '../simulation/simulationEngine';
import { AckDevice, I2cBus, Pca9685 } from '../simulation/devices/i2c';
import type { TcsProject, TcsWire } from '../types/circuit';

const mk = (on: () => boolean = () => true, addr = 0x40) => new Pca9685(addr, on);
const rd = (d: Pca9685, reg: number, n = 1) => { d.write([reg]); return d.read(n); };
const wr = (d: Pca9685, reg: number, ...v: number[]) => d.write([reg, ...v]);
const ai = (d: Pca9685) => wr(d, 0x00, 0x31); // AI = 1, SLEEP = 1, ALLCALL = 1

describe('Pca9685 reset values (sheet tables 4 to 12)', () => {
  it('MODE1 reads 0x11 (SLEEP = 1, ALLCALL = 1) and MODE2 reads 0x04 (OUTDRV = 1) after power-up', () => {
    const d = mk(); expect(rd(d, 0)).toEqual([0x11]); expect(rd(d, 1)).toEqual([0x04]);
  });
  it('SUBADR1 to 3 read E2, E4, E8 and ALLCALLADR reads E0 (consecutive reads move the pointer only with AI)', () => {
    const d = mk(); ai(d); expect(rd(d, 2, 4)).toEqual([0xe2, 0xe4, 0xe8, 0xe0]);
  });
  it('every LEDn_ON_L, ON_H, OFF_L reads 0 and every LEDn_OFF_H reads 0x10 (full OFF set)', () => {
    const d = mk(); ai(d); const all = rd(d, 6, 64);
    all.forEach((v, i) => expect(v, `reg ${6 + i}`).toBe(i % 4 === 3 ? 0x10 : 0));
  });
  it('PRE_SCALE reads 0x1E (200 Hz); the ALL_LED registers, TestMode and the reserved addresses read 0 (UNVERIFIED)', () => {
    const d = mk(); expect(rd(d, 0xfe)).toEqual([0x1e]); for (const r of [0xfa, 0xfb, 0xfc, 0xfd, 0xff, 0x46, 0x80]) expect(rd(d, r), String(r)).toEqual([0]);
  });
});

describe('Pca9685 control register and auto increment', () => {
  it('with AI = 0 (not set) the pointer stays: two reads give the same register', () => {
    const d = mk(); wr(d, 0x00, 0x11 & ~0x20); d.write([2]); expect(d.read(3)).toEqual([0xe2, 0xe2, 0xe2]);
  });
  it('with AI = 0 a write of several bytes keeps writing the same register', () => {
    const d = mk(); d.write([0x02, 0x10, 0x20, 0x30]); expect(rd(d, 2)).toEqual([0x30]); expect(rd(d, 3)).toEqual([0xe4]);
  });
  it('a read does not change the pointer set by the last write; the next read continues from it', () => {
    const d = mk(); ai(d); d.write([0x06]); expect(d.read(2)).toEqual([0, 0]); expect(d.read(1)).toEqual([0]); expect(d.read(1)).toEqual([0x10]);
  });
  it('AI = 1: past register 69 the pointer goes to MODE1 (register 0)', () => {
    const d = mk(); ai(d); d.write([0x45]); expect(d.read(2)).toEqual([0x10, 0x31]);
  });
  it('AI = 1: the pointer runs 250 to 254 and then rolls over to 0', () => {
    const d = mk(); ai(d); wr(d, 0xfe, 0x40); // SLEEP is 1 so PRE_SCALE takes it
    d.write([0xfe]); expect(d.read(2)).toEqual([0x40, 0x31]);
    d.write([0xfa, 1, 2, 3, 4, 0x50, 0x00]); expect(rd(d, 0xfe)).toEqual([0x50]); expect(rd(d, 0)).toEqual([0x00]);
  });
  it('the control register resets to 0: after a software reset a plain read gives MODE1', () => {
    const d = mk(); d.write([0x05]); d.generalCall(0x06); expect(d.read(1)).toEqual([0x11]);
  });
  it('an empty write changes nothing and keeps the pointer', () => {
    const d = mk(); d.write([0x05]); d.write([]); expect(d.read(1)).toEqual([0xe0]);
  });
});

describe('Pca9685 MODE1 and MODE2', () => {
  it('MODE1 keeps AI, SLEEP, SUB1 to 3 and ALLCALL as written; RESTART (bit 7) is not modelled and reads 0 even when 1 is written', () => {
    const d = mk(); wr(d, 0, 0xbf); expect(rd(d, 0)).toEqual([0x3f]); wr(d, 0, 0x00); expect(rd(d, 0)).toEqual([0x00]);
  });
  it('EXTCLK is set by SLEEP first and then SLEEP + EXTCLK together, and stays set when 0 is written', () => {
    const d = mk(); wr(d, 0, 0x10); wr(d, 0, 0x50); expect(rd(d, 0)).toEqual([0x50]); wr(d, 0, 0x10); expect(rd(d, 0)).toEqual([0x50]); wr(d, 0, 0x00); expect(rd(d, 0)).toEqual([0x40]);
  });
  it('EXTCLK is not set when SLEEP was 0 before the write, or when SLEEP is not written with it', () => {
    const d = mk(); wr(d, 0, 0x00); wr(d, 0, 0x50); expect(rd(d, 0)).toEqual([0x10]); wr(d, 0, 0x10); wr(d, 0, 0x40); expect(rd(d, 0)).toEqual([0x00]);
  });
  it('a power cycle and a software reset clear EXTCLK', () => {
    let on = true; const d = mk(() => on); d.powered(); wr(d, 0, 0x10); wr(d, 0, 0x50); on = false; d.tick(1); on = true; d.tick(1); expect(rd(d, 0)).toEqual([0x11]);
    const e = mk(); wr(e, 0, 0x10); wr(e, 0, 0x50); e.generalCall(0x06); expect(rd(e, 0)).toEqual([0x11]);
  });
  it('MODE2 keeps INVRT, OCH, OUTDRV and OUTNE; bits 7:5 read 0', () => {
    const d = mk(); wr(d, 1, 0xff); expect(rd(d, 1)).toEqual([0x1f]); wr(d, 1, 0x00); expect(rd(d, 1)).toEqual([0x00]);
  });
});

describe('Pca9685 LED registers', () => {
  it('LEDn registers sit at 6 + 4n and hold ON_L, ON_H (bits 4:0), OFF_L, OFF_H (bits 4:0); bits 7:5 of the high bytes read 0', () => {
    const d = mk(); ai(d);
    for (let n = 0; n < 16; n++) wr(d, 6 + 4 * n, n + 1, 0xe0 | n, 0x80 + n, 0xf0 | n);
    for (let n = 0; n < 16; n++) expect(rd(d, 6 + 4 * n, 4), `led ${n}`).toEqual([n + 1, 0x00 | n, 0x80 + n, 0x10 | n]);
  });
  it('a write to one channel leaves the others at the reset values', () => {
    const d = mk(); wr(d, 10, 0xaa); ai(d); expect(rd(d, 6, 8)).toEqual([0, 0, 0, 0x10, 0xaa, 0, 0, 0x10]);
  });
  it('the ALL_LED registers write all 16 channels (0xFA ON_L, 0xFB ON_H, 0xFC OFF_L, 0xFD OFF_H) with the same bit masks', () => {
    const d = mk(); ai(d); wr(d, 0xfa, 0x34, 0xf2, 0x56, 0xf7); // AI: the four writes go to 0xFA to 0xFD
    for (let n = 0; n < 16; n++) expect(rd(d, 6 + 4 * n, 4), `led ${n}`).toEqual([0x34, 0x12, 0x56, 0x17]);
    expect(rd(d, 0xfa, 4)).toEqual([0, 0, 0, 0]);
  });
  it('an ALL_LED write after a channel write replaces it', () => {
    const d = mk(); wr(d, 6, 0x11); wr(d, 0xfa, 0x22); expect(rd(d, 6)).toEqual([0x22]); expect(rd(d, 6 + 4 * 15)).toEqual([0x22]);
  });
  it('the PWM registers can be written while SLEEP = 1 and while SLEEP = 0', () => {
    const d = mk(); wr(d, 6, 1); wr(d, 0, 0x20); wr(d, 7, 2); expect(rd(d, 6)).toEqual([1]); expect(rd(d, 7)).toEqual([2]);
  });
});

describe('Pca9685 PRE_SCALE', () => {
  it('is writable only while SLEEP = 1: the write is ignored with SLEEP = 0', () => {
    const d = mk(); wr(d, 0xfe, 0x7f); expect(rd(d, 0xfe)).toEqual([0x7f]); wr(d, 0, 0x01); wr(d, 0xfe, 0x20); expect(rd(d, 0xfe)).toEqual([0x7f]); wr(d, 0, 0x11); wr(d, 0xfe, 0x20); expect(rd(d, 0xfe)).toEqual([0x20]);
  });
  it('the hardware minimum is 3: smaller values load 3 (readback of the forced value is UNVERIFIED), 3 and 255 are kept', () => {
    const d = mk(); for (const [w, r] of [[0, 3], [1, 3], [2, 3], [3, 3], [4, 4], [0xff, 0xff]]) { wr(d, 0xfe, w); expect(rd(d, 0xfe), String(w)).toEqual([r]); }
  });
});

describe('Pca9685 addresses', () => {
  it('answers 0x40 and, with ALLCALL = 1 at power-up, the LED All Call address 0x70 (E0h >> 1); not the sub addresses', () => {
    const d = mk(); expect(d.extraAddresses()).toEqual([0x70]);
  });
  it('ALLCALL = 0 stops the 0x70 answer; SUB1, SUB2, SUB3 (MODE1 bits 3, 2, 1) enable 0x71, 0x72, 0x74', () => {
    const d = mk(); wr(d, 0, 0x10); expect(d.extraAddresses()).toEqual([]);
    wr(d, 0, 0x18); expect(d.extraAddresses()).toEqual([0x71]); wr(d, 0, 0x14); expect(d.extraAddresses()).toEqual([0x72]); wr(d, 0, 0x12); expect(d.extraAddresses()).toEqual([0x74]); wr(d, 0, 0x1f); expect(d.extraAddresses()).toEqual([0x70, 0x71, 0x72, 0x74]);
  });
  it('the sub call and All Call addresses are programmable; bit 0 of those registers reads 0 and they answer the register value >> 1', () => {
    const d = mk(); wr(d, 0, 0x1f); wr(d, 2, 0xc3); wr(d, 3, 0xd5); wr(d, 4, 0xab); wr(d, 5, 0xa1);
    expect(rd(d, 2, 1)).toEqual([0xc2]); expect(rd(d, 3)).toEqual([0xd4]); expect(rd(d, 4)).toEqual([0xaa]); expect(rd(d, 5)).toEqual([0xa0]);
    expect(d.extraAddresses()).toEqual([0x50, 0x61, 0x6a, 0x55]);
  });
  it('through the bus: the All Call address writes to every PCA9685 that answers it and the sub address only after it is enabled; a scan lists them', () => {
    const a = mk(() => true, 0x40), b = mk(() => true, 0x41), bus = new I2cBus([a, b, new AckDevice(0x29, 'x')]);
    expect(bus.write(0x70, [0x06, 0x55])).toBe(true); expect(rd(a, 6)).toEqual([0x55]); expect(rd(b, 6)).toEqual([0x55]);
    expect(bus.probe(0x71)).toBe(false); expect(bus.write(0x71, [6, 1])).toBe(false);
    bus.write(0x40, [0x00, 0x19]); expect(bus.probe(0x71)).toBe(true); expect(rd(b, 6)).toEqual([0x55]); bus.write(0x71, [6, 0x66]); expect(rd(a, 6)).toEqual([0x66]); expect(rd(b, 6)).toEqual([0x55]);
    expect(bus.scan()).toEqual([0x29, 0x40, 0x41, 0x70, 0x71]);
    wr(a, 6, 0x12); expect(bus.read(0x70, 1)).toEqual([0x12]);
  });
  it('All Call set to the part\'s own address (ALLCALLADR = 0x80, 7 bit 0x40): the part is found once, a write reaches it once and a scan lists 0x40 once', () => {
    const d = mk(); wr(d, 5, 0x80); expect(d.extraAddresses()).toEqual([0x40]);
    const bus = new I2cBus([d]); expect(bus.write(0x40, [6, 1])).toBe(true); expect(rd(d, 6)).toEqual([1]); expect(bus.scan()).toEqual([0x40]); expect(bus.read(0x40, 1)).toEqual([1]);
    const log: number[][] = []; const spy = { ...d, address: 0x40, label: 'spy', powered: () => true, write: (b: number[]) => { log.push(b); }, read: () => [0], extraAddresses: () => [0x40] };
    const bus2 = new I2cBus([spy as never]); bus2.write(0x40, [1, 2]); expect(log).toEqual([[1, 2]]);
  });
  it('an unpowered part answers none of its addresses', () => {
    const on = false; const d = mk(() => on); const bus = new I2cBus([d]); expect(bus.probe(0x40)).toBe(false); expect(bus.probe(0x70)).toBe(false); expect(bus.scan()).toEqual([]);
  });
  it('a plain device at the same address as an extra address is found first and still gets the write', () => {
    const p = mk(), x = new AckDevice(0x70, 'y'), bus = new I2cBus([p, x]); expect(bus.write(0x70, [6, 9])).toBe(true); expect(rd(p, 6)).toEqual([9]);
  });
});

describe('Pca9685 software reset', () => {
  it('general call byte 0x06 returns every register to the power-up value', () => {
    const d = mk(); wr(d, 0, 0x1f); wr(d, 1, 0x1f); wr(d, 2, 0x44); wr(d, 5, 0x66); wr(d, 6, 9, 9, 9, 9); wr(d, 0xfe, 0x55); d.generalCall(0x06);
    expect(rd(d, 0)).toEqual([0x11]); expect(rd(d, 1)).toEqual([0x04]); expect(rd(d, 2)).toEqual([0xe2]); expect(rd(d, 5)).toEqual([0xe0]); expect(rd(d, 6)).toEqual([0]); expect(rd(d, 9)).toEqual([0x10]); expect(rd(d, 0xfe)).toEqual([0x1e]); expect(d.extraAddresses()).toEqual([0x70]);
  });
  it('any other byte does nothing; through the bus 0x00 then 0x06 resets and other bytes leave the part alone', () => {
    const d = mk(); const bus = new I2cBus([d]); wr(d, 6, 7);
    for (const b of [0x00, 0x04, 0x07, 0x09, 0xff]) { bus.write(0, [b]); expect(rd(d, 6)).toEqual([7]); }
    expect(bus.write(0, [0x06])).toBe(true); expect(rd(d, 6)).toEqual([0]);
  });
});

describe('Pca9685 supply and ticks', () => {
  it('losing the supply restores the power-up values, found on the next tick even with no I2C access; nothing is kept from before', () => {
    let on = true; const d = mk(() => on); d.powered(); wr(d, 6, 5); wr(d, 0, 0x1f); on = false; d.tick(1); on = true; d.tick(1);
    expect(rd(d, 6)).toEqual([0]); expect(rd(d, 0)).toEqual([0x11]);
  });
  it('registers written while the supply is off are not reachable through the bus', () => {
    let on = false; const d = mk(() => on); const bus = new I2cBus([d]); expect(bus.write(0x40, [6, 1])).toBe(false); on = true; expect(rd(d, 6)).toEqual([0]);
  });
  it('non finite, negative and huge tick steps change nothing', () => {
    const d = mk(); wr(d, 6, 3); for (const t of [NaN, -1, 0, Infinity, Number.MAX_VALUE]) d.tick(t); expect(rd(d, 6)).toEqual([3]);
  });
});

const w = (id: string, a: [string, string], b: [string, string]): TcsWire => ({ id, from: { nodeId: a[0], pinId: a[1] }, to: { nodeId: b[0], pinId: b[1] } });
const rig = (code: string, vcc: number, props: object = {}, wired = true): TcsProject => ({
  format: 'tarboush-project', version: 1, exportedAt: '', name: 't', activeBoardId: 'uno',
  boards: [{ id: 'uno', boardKind: 'arduino-uno', x: 0, y: 0, activeFileGroupId: 'g', languageMode: 'arduino', serialBaudRate: 9600, libraries: [] }],
  fileGroups: { g: [{ name: 'main.ino', content: code }] },
  components: [{ id: 'x', kind: 'pca9685', x: 300, y: 0, props }, { id: 'v', kind: 'power-5v', x: 0, y: 300, props: { voltage: vcc } }, { id: 'gnd', kind: 'power-gnd', x: 0, y: 340 }],
  wires: [w('1', ['uno', 'A4'], ['x', 'SDA']), w('2', ['uno', 'A5'], ['x', 'SCL']), w('3', ['v', 'OUT'], ['x', 'VCC']), w('4', ['gnd', 'GND'], ['x', 'GND'])].slice(0, wired ? 4 : 2),
}) as unknown as TcsProject;
const run = (p: TcsProject, ms = 800) => { const e = new SimulationEngine(p); for (let i = 0; i < ms / 20; i++) e.step(20); return (e.getSerialLogs().uno ?? '').trim().split('\n').pop() ?? ''; };

// What the Adafruit PWM servo library does: reset, set the prescale in sleep, wake, set a channel with AI, and read back.
const SK = `#include <Wire.h>
byte A = 0x40;
void wreg(byte r, byte v) { Wire.beginTransmission(A); Wire.write(r); Wire.write(v); Wire.endTransmission(); }
byte rreg(byte r) { Wire.beginTransmission(A); Wire.write(r); Wire.endTransmission(); Wire.requestFrom((int)A, 1); return Wire.read(); }
void setup() { Serial.begin(9600); Wire.begin(); }
void loop() {
  Wire.beginTransmission(0); Wire.write(0x06); int g = Wire.endTransmission();
  wreg(0x00, 0x10); wreg(0xFE, 121); wreg(0x00, 0x20); delay(5); wreg(0x00, 0xA0);
  Wire.beginTransmission(A); Wire.write(0x06 + 4 * 3); Wire.write(0); Wire.write(0); Wire.write(0x99); Wire.write(0x01); int e = Wire.endTransmission();
  Serial.print("g="); Serial.print(g); Serial.print(" e="); Serial.print(e);
  Serial.print(" m1="); Serial.print(rreg(0x00)); Serial.print(" pre="); Serial.print(rreg(0xFE));
  Wire.beginTransmission(A); Wire.write(0x06 + 4 * 3); Wire.endTransmission(); Wire.requestFrom((int)A, 4); int a = Wire.read(); int b = Wire.read(); int c = Wire.read(); int d = Wire.read();
  Serial.print(" led3="); Serial.print(c + 256 * (d & 15)); Serial.print(" off="); Serial.println(rreg(0x06 + 4 * 3 + 3));
  delay(100); }`;
describe('Pca9685 through the real engine', () => {
  it('a sketch doing the Adafruit PWM driver sequence: the prescale 121 is taken in sleep, MODE1 reads 0x20 (SLEEP cleared, AI on; the sketch wrote 0xA0 but RESTART is not stored), channel 3 reads back 0x199', () => {
    expect(run(rig(SK, 5))).toBe('g=0 e=0 m1=32 pre=121 led3=409 off=1');
  });
  it('3.3 V answers; 2.0 V (below the 2.3 V minimum) and a part without SDA and SCL wires do not', () => {
    expect(run(rig(SK, 3.3)).startsWith('g=0 e=0')).toBe(true);
    expect(run(rig(SK, 2.0)).startsWith('g=0 e=0')).toBe(false);
    expect(run(rig(SK, 5, {}, false)).startsWith('g=0 e=0')).toBe(false);
  });
});
