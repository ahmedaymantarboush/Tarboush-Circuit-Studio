// VL53L0X. Datasheet ST DocID029104 Rev 2 (https://www.st.com/resource/en/datasheet/vl53l0x.pdf, read from the Pololu copy): address 0x52 write = 0x29, Table 4
// reference registers, AVDD 2.6 to 3.5 V, 33 ms typical timing budget. The ranging registers follow the Pololu vl53l0x-arduino driver
// (https://github.com/pololu/vl53l0x-arduino, MIT, master read 2026-11-28), not the sheet. Notes in docs/validation/vl53l0x.md.
import { describe, expect, it } from 'vitest';
import { SimulationEngine } from '../simulation/simulationEngine';
import { Vl53l0x } from '../simulation/devices/i2c';
import type { TcsProject, TcsWire } from '../types/circuit';

const mk = (o: { on?: () => boolean; mm?: () => number } = {}) => new Vl53l0x(0x29, o.on ?? (() => true), o.mm ?? (() => 280));
const rd = (d: Vl53l0x, reg: number, n = 1) => { d.write([reg]); return d.read(n); };
const wr = (d: Vl53l0x, reg: number, ...v: number[]) => d.write([reg, ...v]);
const status = (d: Vl53l0x) => rd(d, 0x13)[0] & 7;
const range = (d: Vl53l0x) => { const [h, l] = rd(d, 0x1e, 2); return (h << 8) | l; };
const single = (d: Vl53l0x) => { wr(d, 0x01, 0xe8); wr(d, 0x00, 0x01); };

describe('Vl53l0x reference registers (datasheet Table 4)', () => {
  it('0xC0 reads EE, 0xC1 reads AA, 0xC2 reads 10; 0x51 reads 0x0099 and 0x61 reads 0x0000, MSB first at the ascending address', () => {
    const d = mk(); expect(rd(d, 0xc0, 3)).toEqual([0xee, 0xaa, 0x10]); expect(rd(d, 0x51, 2)).toEqual([0x00, 0x99]); expect(rd(d, 0x61, 2)).toEqual([0x00, 0x00]);
  });
  it('the identification registers are read only; 0x51 and the other registers keep a written value', () => {
    const d = mk(); wr(d, 0xc0, 0x55, 0x66, 0x77); expect(rd(d, 0xc0, 3)).toEqual([0xee, 0xaa, 0x10]);
    wr(d, 0x51, 0x12, 0x34); expect(rd(d, 0x51, 2)).toEqual([0x12, 0x34]); wr(d, 0x60, 0x12); expect(rd(d, 0x60)).toEqual([0x12]);
  });
  it('registers nobody wrote read 0 (UNVERIFIED); an empty write changes nothing and keeps the pointer', () => {
    const d = mk(); expect(rd(d, 0x20)).toEqual([0]); d.write([0xc1]); d.write([]); expect(d.read(1)).toEqual([0xaa]);
  });
  it('register 0xFF selects a page: page 1 has its own 0x91 and 0x00, page 0 is untouched, and 0xFF reads back', () => {
    const d = mk(); wr(d, 0x91, 5); wr(d, 0xff, 1); expect(rd(d, 0x91)).toEqual([0]); wr(d, 0x91, 9); wr(d, 0x00, 1);
    expect(rd(d, 0xff)).toEqual([1]); expect(rd(d, 0xc0)).toEqual([0]); wr(d, 0xff, 0); expect(rd(d, 0x91)).toEqual([5]); expect(status(d)).toBe(0); expect(rd(d, 0xc0)).toEqual([0xee]);
    wr(d, 0xff, 1); expect(rd(d, 0x91)).toEqual([9]);
  });
});

describe('Vl53l0x ranging', () => {
  it('single shot: the start bit reads 0 at once, the interrupt status stays 0 for 33 ms and then reads non zero with the distance at 0x1E', () => {
    const d = mk(); single(d); expect(rd(d, 0x00)).toEqual([0]);
    d.tick(32.9); expect(status(d)).toBe(0); expect(range(d)).toBe(0); d.tick(0.2); expect(status(d)).toBe(4); expect(range(d)).toBe(280);
  });
  it('the distance is rounded and clipped to 0 to 65535; a non finite value reads 65535', () => {
    for (const [mm, want] of [[1000.4, 1000], [1000.6, 1001], [-5, 0], [1e9, 65535], [NaN, 65535]] as const) { const d = mk({ mm: () => mm }); single(d); d.tick(33); expect(range(d)).toBe(want); }
  });
  it('the range is taken when the measurement completes, not when it starts', () => {
    let mm = 100; const d = mk({ mm: () => mm }); single(d); mm = 700; d.tick(33); expect(range(d)).toBe(700);
  });
  it('writing 1 to SYSTEM_INTERRUPT_CLEAR (0x0B) clears the status; a single shot makes one measurement only', () => {
    const d = mk(); single(d); d.tick(33); wr(d, 0x0b, 0x01); expect(status(d)).toBe(0); d.tick(500); expect(status(d)).toBe(0);
  });
  it('back to back mode (0x02) completes every 33 ms until a 0 is written to 0x00', () => {
    const d = mk(); wr(d, 0x00, 0x02); d.tick(33); expect(status(d)).toBe(4); wr(d, 0x0b, 1); expect(status(d)).toBe(0);
    d.tick(32); expect(status(d)).toBe(0); d.tick(1); expect(status(d)).toBe(4); wr(d, 0x0b, 1); wr(d, 0x00, 0); d.tick(100); expect(status(d)).toBe(0);
  });
  it('timed mode (0x04) uses the 32 bit period at 0x04 in ms, not less than the 33 ms budget', () => {
    const d = mk(); wr(d, 0x04, 0, 0, 0, 100); wr(d, 0x00, 0x04); d.tick(99); expect(status(d)).toBe(0); d.tick(1); expect(status(d)).toBe(4);
    wr(d, 0x0b, 1); d.tick(99); expect(status(d)).toBe(0); d.tick(1); expect(status(d)).toBe(4);
    const e = mk(); wr(e, 0x04, 0, 0, 0, 5); wr(e, 0x00, 0x04); e.tick(32); expect(status(e)).toBe(0); e.tick(1); expect(status(e)).toBe(4);
  });
  it('writing single shot (0x01) while ranging continuously stops it without a further measurement (the driver stop)', () => {
    const d = mk(); wr(d, 0x00, 0x02); d.tick(33); wr(d, 0x0b, 1); wr(d, 0x00, 0x01); d.tick(200); expect(status(d)).toBe(0);
  });
  it('the calibration runs (sequence config 0x01 or 0x02, then start 0x41 or 0x01) set the status at once and leave the range alone', () => {
    for (const [cfg, start] of [[1, 0x41], [2, 0x01]]) { const d = mk(); wr(d, 0x01, cfg); wr(d, 0x00, start); expect(status(d)).toBe(4); expect(range(d)).toBe(0); wr(d, 0x0b, 1); wr(d, 0x00, 0); d.tick(100); expect(status(d)).toBe(0); }
  });
  it('getSpadInfo replayed register by register (pages 6 and 7): 0x83 on page 7 reads non zero after the 0 write, the poll ends, 0x92 reads 0 (count 0, thin type: UNVERIFIED), and the page 6 bit 2 set and clear keep their value', () => {
    const d = mk();
    wr(d, 0x80, 1); wr(d, 0xff, 1); wr(d, 0x00, 0); wr(d, 0xff, 6); wr(d, 0x83, rd(d, 0x83)[0] | 4); wr(d, 0xff, 7); wr(d, 0x81, 1); wr(d, 0x80, 1); wr(d, 0x94, 0x6b);
    wr(d, 0x83, 0); expect(rd(d, 0x83)[0]).not.toBe(0); wr(d, 0x83, 1); expect(rd(d, 0x92)).toEqual([0]); wr(d, 0x81, 0);
    wr(d, 0xff, 6); expect(rd(d, 0x83)[0]).toBe(4); wr(d, 0x83, rd(d, 0x83)[0] & ~4); expect(rd(d, 0x83)[0]).toBe(0);
    wr(d, 0xff, 1); wr(d, 0x00, 1); wr(d, 0xff, 0); wr(d, 0x80, 0); expect(rd(d, 0xff)).toEqual([0]);
  });
  it('0x83 is special on page 7 only: pages 0, 1 and 6 keep a written 0 and read it back', () => {
    for (const pg of [0, 1, 6]) { const d = mk(); wr(d, 0xff, pg); wr(d, 0x83, 0); expect(rd(d, 0x83)).toEqual([0]); }
    const e = mk(); wr(e, 0xff, 7); expect(rd(e, 0x83)[0]).not.toBe(0);
  });
  it('writing 0x01 to SYSRANGE_START in the middle of a single shot cancels it (UNVERIFIED: the driver never does this)', () => {
    const d = mk(); single(d); d.tick(10); wr(d, 0x00, 0x01); d.tick(100); expect(status(d)).toBe(0);
  });
});

describe('Vl53l0x address, supply and time', () => {
  it('writing 0x8A changes the address to the low 7 bits (the driver setAddress); a supply loss restores 0x29 and the reset registers', () => {
    let on = true; const d = mk({ on: () => on }); d.powered(); wr(d, 0x8a, 0xb1); expect(d.address).toBe(0x31); wr(d, 0x60, 7);
    on = false; d.powered(); on = true; d.powered(); expect(d.address).toBe(0x29); expect(rd(d, 0x60)).toEqual([0]); expect(rd(d, 0xc0)).toEqual([0xee]);
  });
  it('a supply loss also returns the page to 0', () => {
    let on = true; const d = mk({ on: () => on }); d.powered(); wr(d, 0xff, 1); on = false; d.powered(); on = true; d.powered(); expect(rd(d, 0xc0)).toEqual([0xee]); expect(rd(d, 0xff)).toEqual([0]);
  });
  it('the 32 bit period uses all four bytes (0x00010000 ms = 65536 ms)', () => {
    const d = mk(); wr(d, 0x04, 0, 1, 0, 0); wr(d, 0x00, 0x04); d.tick(65535); expect(status(d)).toBe(0); d.tick(1); expect(status(d)).toBe(4);
  });
  it('the top period byte counts (0x01000000 ms) and 0x13 on page 1 is an ordinary register', () => {
    const d = mk(); wr(d, 0x04, 1, 0, 0, 0); wr(d, 0x00, 0x04); d.tick(16777215); expect(status(d)).toBe(0); d.tick(1); expect(status(d)).toBe(4);
    wr(d, 0xff, 1); wr(d, 0x13, 0x5a); expect(rd(d, 0x13)).toEqual([0x5a]);
  });
  it('SYSTEM_INTERRUPT_CLEAR only clears when bit 0 is written; the status register takes no host write; on page 1 0x83 is an ordinary register', () => {
    const d = mk(); single(d); d.tick(33); wr(d, 0x0b, 0x02); expect(status(d)).toBe(4); wr(d, 0x13, 0); expect(status(d)).toBe(4);
    wr(d, 0xff, 1); wr(d, 0x83, 0); expect(rd(d, 0x83)).toEqual([0]);
  });
  it('a negative step does not delay the measurement; the leftover of a long step carries into the next period (33 ms back to back: 100 ms leaves 1 ms done)', () => {
    const d = mk(); wr(d, 0x00, 0x02); d.tick(-5); d.tick(33); expect(status(d)).toBe(4);
    const e = mk(); wr(e, 0x00, 0x02); e.tick(100); expect(status(e)).toBe(4); wr(e, 0x0b, 1); e.tick(31.9); expect(status(e)).toBe(0); e.tick(0.2); expect(status(e)).toBe(4);
  });
  it('no measurement runs while the supply is off, and a supply loss stops ranging', () => {
    let on = true; const d = mk({ on: () => on }); d.powered(); wr(d, 0x00, 0x02); on = false; d.tick(100); on = true; d.tick(100); expect(status(d)).toBe(0);
  });
  it('NaN, negative, zero and infinite steps change nothing; a huge step completes once and the timer stays finite', () => {
    const d = mk(); wr(d, 0x00, 0x02);
    for (const t of [NaN, -5, 0, Infinity]) d.tick(t);
    expect(status(d)).toBe(0); d.tick(Number.MAX_VALUE); expect(status(d)).toBe(4); wr(d, 0x0b, 1); d.tick(Number.MAX_VALUE); wr(d, 0x0b, 1);
    d.tick(33); expect(status(d)).toBe(4);
  });
});

const w = (id: string, a: [string, string], b: [string, string]): TcsWire => ({ id, from: { nodeId: a[0], pinId: a[1] }, to: { nodeId: b[0], pinId: b[1] } });
const rig = (code: string, vcc: number, props: object = {}, wired = true): TcsProject => ({
  format: 'tarboush-project', version: 1, exportedAt: '', name: 't', activeBoardId: 'uno',
  boards: [{ id: 'uno', boardKind: 'arduino-uno', x: 0, y: 0, activeFileGroupId: 'g', languageMode: 'arduino', serialBaudRate: 9600, libraries: [] }],
  fileGroups: { g: [{ name: 'main.ino', content: code }] },
  components: [{ id: 'x', kind: 'vl53l0x', x: 300, y: 0, props }, { id: 'v', kind: 'power-5v', x: 0, y: 300, props: { voltage: vcc } }, { id: 'gnd', kind: 'power-gnd', x: 0, y: 340 }],
  wires: [w('1', ['uno', 'A4'], ['x', 'SDA']), w('2', ['uno', 'A5'], ['x', 'SCL']), w('3', ['v', 'OUT'], ['x', 'VCC']), w('4', ['gnd', 'GND'], ['x', 'GND'])].slice(0, wired ? 4 : 2),
}) as unknown as TcsProject;
const run = (p: TcsProject, ms = 800) => { const e = new SimulationEngine(p); for (let i = 0; i < ms / 20; i++) e.step(20); return (e.getSerialLogs().uno ?? '').trim().split('\n').pop() ?? ''; };

// The register sequences of the driver's init start, readRangeSingleMillimeters and setAddress, written out with Wire.
const SK = (addr: string, extra = '') => `#include <Wire.h>
byte A = ${addr};
void wreg(byte r, byte v) { Wire.beginTransmission(A); Wire.write(r); Wire.write(v); Wire.endTransmission(); }
byte rreg(byte r) { Wire.beginTransmission(A); Wire.write(r); Wire.endTransmission(); Wire.requestFrom((int)A, 1); return Wire.read(); }
void setup() { Serial.begin(9600); Wire.begin(); }
void loop() {
  Wire.beginTransmission(A); Wire.write(0xC0); int e = Wire.endTransmission(); Serial.print("e="); Serial.print(e);
  Serial.print(" id="); Serial.print(rreg(0xC0));
  ${extra}
  wreg(0x80, 1); wreg(0xFF, 1); wreg(0x00, 0); byte sv = rreg(0x91); wreg(0x00, 1); wreg(0xFF, 0); wreg(0x80, 0);
  wreg(0x01, 0xE8);
  wreg(0x80, 1); wreg(0xFF, 1); wreg(0x00, 0); wreg(0x91, sv); wreg(0x00, 1); wreg(0xFF, 0); wreg(0x80, 0);
  wreg(0x00, 0x01);
  int n = 0; while ((rreg(0x00) & 1) && n < 100) n++;
  n = 0; while ((rreg(0x13) & 7) == 0 && n < 400) { n++; delay(1); }
  Wire.beginTransmission(A); Wire.write(0x1E); Wire.endTransmission(); Wire.requestFrom((int)A, 2); int h = Wire.read(); int l = Wire.read();
  wreg(0x0B, 1);
  Serial.print(" r="); Serial.println(h * 256 + l); delay(100); }`;

// The driver's init() in its register order: model id check, 0x88, stop variable, MSRC and signal rate limit, sequence config, getSpadInfo (pages 6 and 7), the
// reference SPAD map, the tuning table, the GPIO config, the two reference calibrations. The timing budget get and set (reads and writes of the timeout
// and VCSEL registers) are not replayed. The SPAD loop runs with the count 0 the model returns.
const INIT = `#include <Wire.h>
byte A = 0x29;
byte TUNING[] = {0xFF, 0x01, 0x00, 0x00, 0xFF, 0x00, 0x09, 0x00, 0x10, 0x00, 0x11, 0x00, 0x24, 0x01, 0x25, 0xFF, 0x75, 0x00, 0xFF, 0x01, 0x4E, 0x2C, 0x48, 0x00, 0x30, 0x20, 0xFF, 0x00, 0x30, 0x09, 0x54, 0x00, 0x31, 0x04, 0x32, 0x03, 0x40, 0x83, 0x46, 0x25, 0x60, 0x00, 0x27, 0x00, 0x50, 0x06, 0x51, 0x00, 0x52, 0x96, 0x56, 0x08, 0x57, 0x30, 0x61, 0x00, 0x62, 0x00, 0x64, 0x00, 0x65, 0x00, 0x66, 0xA0, 0xFF, 0x01, 0x22, 0x32, 0x47, 0x14, 0x49, 0xFF, 0x4A, 0x00, 0xFF, 0x00, 0x7A, 0x0A, 0x7B, 0x00, 0x78, 0x21, 0xFF, 0x01, 0x23, 0x34, 0x42, 0x00, 0x44, 0xFF, 0x45, 0x26, 0x46, 0x05, 0x40, 0x40, 0x0E, 0x06, 0x20, 0x1A, 0x43, 0x40, 0xFF, 0x00, 0x34, 0x03, 0x35, 0x44, 0xFF, 0x01, 0x31, 0x04, 0x4B, 0x09, 0x4C, 0x05, 0x4D, 0x04, 0xFF, 0x00, 0x44, 0x00, 0x45, 0x20, 0x47, 0x08, 0x48, 0x28, 0x67, 0x00, 0x70, 0x04, 0x71, 0x01, 0x72, 0xFE, 0x76, 0x00, 0x77, 0x00, 0xFF, 0x01, 0x0D, 0x01, 0xFF, 0x00, 0x80, 0x01, 0x01, 0xF8, 0xFF, 0x01, 0x8E, 0x01, 0x00, 0x01, 0xFF, 0x00, 0x80, 0x00};
void wreg(byte r, byte v) { Wire.beginTransmission(A); Wire.write(r); Wire.write(v); Wire.endTransmission(); }
byte rreg(byte r) { Wire.beginTransmission(A); Wire.write(r); Wire.endTransmission(); Wire.requestFrom((int)A, 1); return Wire.read(); }
bool cal(byte vhv) {
  wreg(0x00, 0x01 | vhv); int n = 0; while ((rreg(0x13) & 7) == 0) { if (++n > 400) return false; delay(1); }
  wreg(0x0B, 0x01); wreg(0x00, 0x00); return true; }
bool initSensor() {
  if (rreg(0xC0) != 0xEE) return false;
  wreg(0x88, 0x00);
  wreg(0x80, 1); wreg(0xFF, 1); wreg(0x00, 0); byte sv = rreg(0x91); wreg(0x00, 1); wreg(0xFF, 0); wreg(0x80, 0);
  wreg(0x60, rreg(0x60) | 0x12);
  wreg(0x44, 0x00); wreg(0x45, 0x20);
  wreg(0x01, 0xFF);
  wreg(0x80, 1); wreg(0xFF, 1); wreg(0x00, 0);
  wreg(0xFF, 6); wreg(0x83, rreg(0x83) | 4); wreg(0xFF, 7); wreg(0x81, 1); wreg(0x80, 1);
  wreg(0x94, 0x6b); wreg(0x83, 0);
  int n = 0; while (rreg(0x83) == 0) { if (++n > 400) return false; delay(1); }
  wreg(0x83, 1); byte tmp = rreg(0x92); byte cnt = tmp & 0x7f; bool ap = (tmp >> 7) & 1;
  wreg(0x81, 0); wreg(0xFF, 6); wreg(0x83, rreg(0x83) & ~4); wreg(0xFF, 1); wreg(0x00, 1); wreg(0xFF, 0); wreg(0x80, 0);
  byte map[6];
  Wire.beginTransmission(A); Wire.write(0xB0); Wire.endTransmission(); Wire.requestFrom((int)A, 6); for (int i = 0; i < 6; i++) map[i] = Wire.read();
  wreg(0xFF, 1); wreg(0x4F, 0x00); wreg(0x4E, 0x2C); wreg(0xFF, 0); wreg(0xB6, 0xB4);
  byte first = ap ? 12 : 0; byte en = 0;
  for (byte i = 0; i < 48; i++) {
    if (i < first || en == cnt) map[i / 8] &= ~(1 << (i % 8));
    else if ((map[i / 8] >> (i % 8)) & 1) en++;
  }
  Wire.beginTransmission(A); Wire.write(0xB0); for (int i = 0; i < 6; i++) Wire.write(map[i]); Wire.endTransmission();
  for (int i = 0; i < sizeof(TUNING); i += 2) wreg(TUNING[i], TUNING[i + 1]);
  wreg(0x80, 1); wreg(0x01, 0xF8);
  wreg(0xFF, 1); wreg(0x8E, 1); wreg(0x00, 1); wreg(0xFF, 0); wreg(0x80, 0);
  wreg(0x0A, 0x04); wreg(0x84, rreg(0x84) & ~0x10); wreg(0x0B, 0x01);
  wreg(0x01, 0xE8);
  wreg(0x01, 0x01); if (!cal(0x40)) return false;
  wreg(0x01, 0x02); if (!cal(0x00)) return false;
  wreg(0x01, 0xE8);
  wreg(0x80, 1); wreg(0xFF, 1); wreg(0x00, 0); wreg(0x91, sv); wreg(0x00, 1); wreg(0xFF, 0); wreg(0x80, 0);
  return true; }
void setup() { Serial.begin(9600); Wire.begin(); }
void loop() {
  bool ok = initSensor(); Serial.print("init="); Serial.print(ok ? 1 : 0);
  wreg(0x00, 0x01); int n = 0; while ((rreg(0x00) & 1) && n < 100) n++;
  n = 0; while ((rreg(0x13) & 7) == 0 && n < 400) { n++; delay(1); }
  Wire.beginTransmission(A); Wire.write(0x1E); Wire.endTransmission(); Wire.requestFrom((int)A, 2); int h = Wire.read(); int l = Wire.read();
  wreg(0x0B, 1); Serial.print(" r="); Serial.println(h * 256 + l); delay(100); }`;

describe('Vl53l0x through the real engine', () => {
  it('a sketch running the driver single shot sequence reads 280 mm by default and the distanceMm prop otherwise, with id 238', () => {
    expect(run(rig(SK('0x29'), 3.3))).toBe('e=0 id=238 r=280');
    expect(run(rig(SK('0x29'), 3.3, { distanceMm: 1000 }))).toBe('e=0 id=238 r=1000');
  });
  it('2.8 V answers; 2.5 V (below the 2.6 V minimum) and a part with no SDA and SCL wires do not', () => {
    expect(run(rig(SK('0x29'), 2.8))).toBe('e=0 id=238 r=280');
    expect(run(rig(SK('0x29'), 2.5)).startsWith('e=0')).toBe(false);
    expect(run(rig(SK('0x29'), 3.3, {}, false)).startsWith('e=0')).toBe(false);
  });
  it('after the driver setAddress write (0x8A = 0x30) the part answers at 0x30 and no longer at 0x29', () => {
    const code = `#include <Wire.h>
void setup() { Serial.begin(9600); Wire.begin(); Wire.beginTransmission(0x29); Wire.write(0x8A); Wire.write(0x30); Wire.endTransmission(); }
void loop() { Wire.beginTransmission(0x30); int a = Wire.endTransmission(); Wire.beginTransmission(0x29); int b = Wire.endTransmission(); Serial.print("a="); Serial.print(a); Serial.print(" b="); Serial.println(b); delay(100); }`;
    const out = run(rig(code, 3.3));
    expect(out.startsWith('a=0 b=')).toBe(true); expect(out).not.toBe('a=0 b=0');
  });
  it('the whole driver init() sequence completes (init=1) and the first range after it reads 280 mm, then the distanceMm prop; a model that did not answer the page 7 SPAD poll would stall it', () => {
    expect(run(rig(INIT, 3.3), 3000)).toBe('init=1 r=280');
    expect(run(rig(INIT, 3.3, { distanceMm: 640 }), 3000)).toBe('init=1 r=640');
  });
});
