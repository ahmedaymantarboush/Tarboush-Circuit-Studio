// ADXL345 (Analog Devices data sheet Rev. 0, https://www.sparkfun.com/datasheets/Sensors/Accelerometer/ADXL345.pdf): Table 1, Table 6, Table 16, the register
// definitions, FIFO and interrupt text. Notes in docs/validation/adxl345.md.
import { describe, expect, it } from 'vitest';
import { SimulationEngine } from '../simulation/simulationEngine';
import { Adxl345, adxl345Hz } from '../simulation/devices/i2c';
import type { TcsProject, TcsWire } from '../types/circuit';

type V = [number, number, number];
const mk = (o: { src?: () => V; on?: () => boolean } = {}) => new Adxl345(0x53, o.on ?? (() => true), o.src ?? (() => [0, 0, 1]));
const rd = (d: Adxl345, reg: number, n = 1) => { d.write([reg]); return d.read(n); };
const wr = (d: Adxl345, reg: number, ...v: number[]) => d.write([reg, ...v]);
const s16 = (b: number[], i: number) => { const v = b[i] | (b[i + 1] << 8); return v & 0x8000 ? v - 0x10000 : v; };
const xyz = (d: Adxl345) => { const b = rd(d, 0x32, 6); return [s16(b, 0), s16(b, 2), s16(b, 4)]; };
const start = (d: Adxl345, rate = 0x0a) => { wr(d, 0x2c, rate); wr(d, 0x2d, 0x08); };

describe('Adxl345 registers', () => {
  it('DEVID is E5h and read only; reset values follow Table 16 (BW_RATE 0Ah, INT_SOURCE 02h, the rest 0)', () => {
    const d = mk(); expect(rd(d, 0)).toEqual([0xe5]); wr(d, 0, 0x12); expect(rd(d, 0)).toEqual([0xe5]);
    expect(rd(d, 0x2c)).toEqual([0x0a]); expect(rd(d, 0x30)).toEqual([0x02]);
    for (const r of [0x1d, 0x1e, 0x21, 0x2a, 0x2d, 0x2e, 0x2f, 0x31, 0x38, 0x39, 0x2b]) expect(rd(d, r)).toEqual([0]);
  });
  it('plain R/W registers store the byte; bits the sheet shows as 0 read 0 (BW_RATE 1Fh, POWER_CTL 3Fh, DATA_FORMAT EFh, TAP_AXES 0Fh)', () => {
    const d = mk(); wr(d, 0x1d, 0xa5); expect(rd(d, 0x1d)).toEqual([0xa5]);
    wr(d, 0x2c, 0xff); expect(rd(d, 0x2c)).toEqual([0x1f]);
    wr(d, 0x2d, 0xff); expect(rd(d, 0x2d)).toEqual([0x3f]);
    wr(d, 0x31, 0xff); expect(rd(d, 0x31)).toEqual([0xef]);
    wr(d, 0x2a, 0xff); expect(rd(d, 0x2a)).toEqual([0x0f]);
    wr(d, 0x38, 0xff); expect(rd(d, 0x38)).toEqual([0xff]);
  });
  it('read only registers (ACT_TAP_STATUS, INT_SOURCE, data, FIFO_STATUS) and reserved 01h to 1Ch take no write and read 0', () => {
    const d = mk();
    for (const r of [0x01, 0x10, 0x1c, 0x2b, 0x32, 0x37, 0x39, 0x3a]) { wr(d, r, 0xff); expect(rd(d, r)).toEqual([0]); }
    wr(d, 0x30, 0xff); expect(rd(d, 0x30)).toEqual([0x02]);
  });
  it('a multi byte write and read walk the pointer up by one register', () => {
    const d = mk(); wr(d, 0x1e, 1, 2, 3); expect(rd(d, 0x1e, 3)).toEqual([1, 2, 3]);
    d.write([]); expect(rd(d, 0x1d)).toEqual([0]);
  });
});

describe('Adxl345 rates', () => {
  it('Table 6: code 0Fh 3200 Hz, 0Ah 100 Hz, 06h 6.25 Hz', () => {
    expect([adxl345Hz(0xf), adxl345Hz(0xa), adxl345Hz(0x8), adxl345Hz(6)]).toEqual([3200, 100, 25, 6.25]);
    expect([adxl345Hz(5), adxl345Hz(0)]).toEqual([6.25, 6.25]); // below the table: UNVERIFIED, held at 6.25 Hz
  });
  it('powers up in standby: no sample is taken until Measure is set, and DATA_READY stays clear', () => {
    const d = mk(); d.tick(100); expect(xyz(d)).toEqual([0, 0, 0]); expect(rd(d, 0x30)[0] & 0x80).toBe(0);
    wr(d, 0x2d, 0x08); d.tick(9); expect(rd(d, 0x30)[0] & 0x80).toBe(0); d.tick(1.5); expect(rd(d, 0x30)[0] & 0x80).toBe(0x80);
  });
  it('the sample period follows BW_RATE: 25 Hz (code 08h) gives its first sample at 40 ms and the next 40 ms later', () => {
    const d = mk(); start(d, 0x08); wr(d, 0x38, 0x40); d.tick(39); expect(rd(d, 0x39)).toEqual([0]); d.tick(1); expect(rd(d, 0x39)).toEqual([1]); d.tick(40); expect(rd(d, 0x39)).toEqual([2]);
  });
  it('Sleep stops sampling', () => {
    const d = mk(); start(d); wr(d, 0x2d, 0x0c); d.tick(100); expect(rd(d, 0x30)[0] & 0x80).toBe(0);
  });
});

describe('Adxl345 output', () => {
  it('1 g on Z is 256 counts at +-2 g in 10 bit mode, right justified (Table 1)', () => {
    const d = mk(); start(d); d.tick(10); expect(xyz(d)).toEqual([0, 0, 256]); expect(rd(d, 0x36, 2)).toEqual([0x00, 0x01]);
  });
  it('10 bit mode: +-4 g gives 128, +-8 g 64, +-16 g 32 counts per g', () => {
    for (const [r, want] of [[1, 128], [2, 64], [3, 32]]) { const d = mk(); start(d); wr(d, 0x31, r); d.tick(10); expect(xyz(d)[2]).toBe(want); }
  });
  it('FULL_RES keeps 256 counts per g at every range', () => {
    for (const r of [0, 1, 2, 3]) { const d = mk(); start(d); wr(d, 0x31, 8 | r); d.tick(10); expect(xyz(d)[2]).toBe(256); }
  });
  it('negative values are two complement with sign extension; X and Y come from their own props', () => {
    const d = mk({ src: () => [-0.5, 0.25, -1] }); start(d); d.tick(10); expect(xyz(d)).toEqual([-128, 64, -256]);
    expect(rd(d, 0x32, 2)).toEqual([0x80, 0xff]);
  });
  it('Justify = 1 left justifies: 256 counts of a 10 bit word becomes 4000h; in 13 bit full resolution at +-16 g it shifts by 3', () => {
    const d = mk(); start(d); wr(d, 0x31, 4); d.tick(10); expect(rd(d, 0x36, 2)).toEqual([0x00, 0x40]);
    const e = mk(); start(e); wr(e, 0x31, 4 | 8 | 3); e.tick(10); expect(rd(e, 0x36, 2)).toEqual([0x00, 0x08]);
  });
  it('the output clips at the width: 3 g at +-2 g in 10 bit is 511, -3 g is -512; full resolution +-16 g is 13 bit', () => {
    const d = mk({ src: () => [3, -3, 20] }); start(d); d.tick(10); expect(xyz(d)).toEqual([511, -512, 511]);
    const e = mk({ src: () => [3, -3, 20] }); start(e); wr(e, 0x31, 11); e.tick(10); expect(xyz(e)).toEqual([768, -768, 4095]);
  });
  it('OFSx is two complement at 15.6 mg per LSB and is added to the reading: OFSZ E0h (-32) takes 0.4992 g off 1 g', () => {
    const d = mk(); start(d); wr(d, 0x20, 0xe0); wr(d, 0x1e, 0x20); d.tick(10); expect(xyz(d)).toEqual([128, 0, 128]);
  });
});

describe('Adxl345 interrupt source and FIFO', () => {
  it('DATA_READY (80h) is set by a sample whatever INT_ENABLE says and is cleared by reading the data registers; INT_SOURCE reads leave it', () => {
    const d = mk(); start(d); d.tick(10);
    expect(rd(d, 0x30)[0] & 0x80).toBe(0x80); expect(rd(d, 0x30)[0] & 0x80).toBe(0x80);
    rd(d, 0x32, 1); expect(rd(d, 0x30)[0] & 0x80).toBe(0);
  });
  it('bypass overrun (01h) is set when a new sample replaces unread data and cleared by a data read', () => {
    const d = mk(); start(d); d.tick(10); expect(rd(d, 0x30)[0] & 1).toBe(0); d.tick(10); expect(rd(d, 0x30)[0] & 1).toBe(1);
    rd(d, 0x32, 6); expect(rd(d, 0x30)[0] & 1).toBe(0);
  });
  it('FIFO mode collects 32 samples then stops (the first 32 stay) and sets overrun; FIFO_STATUS counts the entries', () => {
    let z = 0; const d = mk({ src: () => [0, 0, z++ / 256] }); start(d, 0x0f); wr(d, 0x38, 0x40);
    d.tick(5); expect(rd(d, 0x39)).toEqual([16]); d.tick(5); expect(rd(d, 0x39)).toEqual([32]); expect(rd(d, 0x30)[0] & 1).toBe(1);
    expect(xyz(d)[2]).toBe(0); expect(xyz(d)[2]).toBe(1); expect(rd(d, 0x39)).toEqual([30]);
  });
  it('FIFO mode with a step of 64 samples still holds the first 32 (the bounded step does not drop the order)', () => {
    let z = 0; const d = mk({ src: () => [0, 0, z++ / 256] }); start(d, 0x0f); wr(d, 0x38, 0x40); d.tick(20);
    expect(rd(d, 0x39)).toEqual([32]); expect(xyz(d)[2]).toBe(0);
  });
  it('stream mode keeps the newest 32: the oldest entry read after 40 samples is sample 8', () => {
    let z = 0; const d = mk({ src: () => [0, 0, z++ / 256] }); start(d, 0x0f); wr(d, 0x38, 0x80); d.tick(40 * 0.3125);
    expect(rd(d, 0x39)).toEqual([32]); expect(xyz(d)[2]).toBe(8);
  });
  it('a single byte read of a data register already takes one FIFO entry', () => {
    let z = 0; const d = mk({ src: () => [0, 0, z++ / 256] }); start(d, 0x0f); wr(d, 0x38, 0x40); d.tick(1.25); rd(d, 0x32, 1); expect(rd(d, 0x39)).toEqual([3]);
  });
  it('watermark (02h) is set once the entries reach the FIFO_CTL samples value and drops below it after reads', () => {
    const d = mk(); start(d, 0x0f); wr(d, 0x38, 0x44); d.tick(0.9); expect(rd(d, 0x30)[0] & 2).toBe(0); d.tick(0.4); expect(rd(d, 0x30)[0] & 2).toBe(2);
    rd(d, 0x32, 1); expect(rd(d, 0x30)[0] & 2).toBe(0);
  });
  it('an empty FIFO reads zeros and DATA_READY stays clear in FIFO modes', () => {
    const d = mk(); start(d); wr(d, 0x38, 0x40); expect(xyz(d)).toEqual([0, 0, 0]); expect(rd(d, 0x30)[0] & 0x80).toBe(0);
  });
});

describe('Adxl345 supply and time', () => {
  it('a supply loss restores every reset value; no sample is taken while unpowered', () => {
    let on = true; const d = mk({ on: () => on }); d.powered(); start(d); wr(d, 0x1d, 9); d.tick(10);
    on = false; d.tick(50); on = true; d.tick(0);
    expect(rd(d, 0x2d)).toEqual([0]); expect(rd(d, 0x1d)).toEqual([0]); expect(rd(d, 0x2c)).toEqual([0x0a]); expect(xyz(d)).toEqual([0, 0, 0]);
  });
  it('NaN, negative, zero and infinite steps change nothing; a huge step is bounded and ends with a full FIFO', () => {
    const d = mk(); start(d); wr(d, 0x38, 0x80);
    for (const t of [NaN, -5, 0, Infinity]) d.tick(t);
    expect(rd(d, 0x39)).toEqual([0]);
    d.tick(1e15); expect(rd(d, 0x39)).toEqual([32]);
  });
  it('a step shorter than the period keeps its remainder', () => {
    const d = mk(); start(d); wr(d, 0x38, 0x40); for (let i = 0; i < 25; i++) d.tick(1); expect(rd(d, 0x39)).toEqual([2]);
  });
});

describe('Adxl345 mode transitions and huge steps', () => {
  const stamped = () => { let z = 0; return mk({ src: () => [0, 0, z++ / 256] }); };
  it('writing FIFO_CTL with bypass clears the FIFO: FIFO_STATUS 0, no entries come back when FIFO mode is selected again, and DATAx shows live data', () => {
    for (const mode of [0x40, 0x80]) {
      const d = stamped(); start(d, 0x0f); wr(d, 0x38, mode); d.tick(2.5); expect(rd(d, 0x39)[0]).toBeGreaterThan(0);
      wr(d, 0x38, 0x00); expect(rd(d, 0x39)).toEqual([0]);
      d.tick(0.35); const live = xyz(d)[2]; expect(live).toBeGreaterThanOrEqual(8); // the newest sample, not an old FIFO entry
      wr(d, 0x38, mode); expect(rd(d, 0x39)).toEqual([0]); expect(rd(d, 0x30)[0] & 0x80).toBe(0);
    }
  });
  it('a FIFO_CTL write that keeps bypass also leaves the FIFO empty', () => {
    const d = stamped(); start(d, 0x0f); wr(d, 0x38, 0x40); d.tick(1); wr(d, 0x38, 0x05); expect(rd(d, 0x39)).toEqual([0]);
  });
  it('setting Sleep drops a pending DATA_READY in bypass mode', () => {
    const d = mk(); start(d); d.tick(10); expect(rd(d, 0x30)[0] & 0x80).toBe(0x80); wr(d, 0x2d, 0x0c); expect(rd(d, 0x30)[0] & 0x80).toBe(0); d.tick(100); expect(rd(d, 0x30)[0] & 0x80).toBe(0);
  });
  it('with entries in the FIFO, Sleep keeps DATA_READY clear and the entries stay; leaving Sleep shows DATA_READY again', () => {
    const d = mk(); start(d, 0x0f); wr(d, 0x38, 0x40); d.tick(1); const n = rd(d, 0x39)[0]; expect(n).toBeGreaterThan(0);
    wr(d, 0x2d, 0x0c); expect(rd(d, 0x30)[0] & 0x80).toBe(0); expect(rd(d, 0x39)).toEqual([n]);
    wr(d, 0x2d, 0x08); expect(rd(d, 0x30)[0] & 0x80).toBe(0x80);
  });
  it('data that was pending when Sleep was set does not come back after Sleep is cleared; rewriting POWER_CTL without Sleep keeps pending data', () => {
    const d = mk(); start(d); d.tick(10); wr(d, 0x2d, 0x08); expect(rd(d, 0x30)[0] & 0x80).toBe(0x80);
    wr(d, 0x2d, 0x0c); wr(d, 0x2d, 0x08); expect(rd(d, 0x30)[0] & 0x80).toBe(0);
  });
  it('a FIFO_CTL bypass write also clears the FIFO overrun flag (UNVERIFIED: the sheet clears the FIFO on bypass and says nothing of overrun)', () => {
    const d = stamped(); start(d, 0x0f); wr(d, 0x38, 0x80); d.tick(20); expect(rd(d, 0x30)[0] & 1).toBe(1);
    wr(d, 0x38, 0x00); expect(rd(d, 0x30)[0] & 1).toBe(0);
  });
  it('Number.MAX_VALUE steps at the fastest rate keep the timer finite: sampling resumes with a normal 1 ms step', () => {
    const d = mk(); start(d, 0x0f); wr(d, 0x38, 0x80);
    d.tick(Number.MAX_VALUE); d.tick(Number.MAX_VALUE); expect(rd(d, 0x39)).toEqual([32]);
    for (let i = 0; i < 32; i++) rd(d, 0x32, 1); expect(rd(d, 0x39)).toEqual([0]);
    d.tick(1); expect(rd(d, 0x39)[0]).toBeGreaterThanOrEqual(3);
  });
  it('a huge step then a 1 ms step in bypass mode still produces a sample', () => {
    const d = mk(); start(d, 0x0f); d.tick(Number.MAX_VALUE); rd(d, 0x32, 6); d.tick(1); expect(rd(d, 0x30)[0] & 0x80).toBe(0x80);
  });
});

const w = (id: string, a: [string, string], b: [string, string]): TcsWire => ({ id, from: { nodeId: a[0], pinId: a[1] }, to: { nodeId: b[0], pinId: b[1] } });
const rig = (code: string, vcc: number, props: object = {}, wired = true): TcsProject => ({
  format: 'tarboush-project', version: 1, exportedAt: '', name: 't', activeBoardId: 'uno',
  boards: [{ id: 'uno', boardKind: 'arduino-uno', x: 0, y: 0, activeFileGroupId: 'g', languageMode: 'arduino', serialBaudRate: 9600, libraries: [] }],
  fileGroups: { g: [{ name: 'main.ino', content: code }] },
  components: [{ id: 'x', kind: 'adxl345', x: 300, y: 0, props }, { id: 'v', kind: 'power-5v', x: 0, y: 300, props: { voltage: vcc } }, { id: 'gnd', kind: 'power-gnd', x: 0, y: 340 }],
  wires: [w('1', ['uno', 'A4'], ['x', 'SDA']), w('2', ['uno', 'A5'], ['x', 'SCL']), w('3', ['v', 'OUT'], ['x', 'VCC']), w('4', ['gnd', 'GND'], ['x', 'GND'])].slice(0, wired ? 4 : 2),
}) as unknown as TcsProject;
const run = (p: TcsProject, ms = 600) => { const e = new SimulationEngine(p); for (let i = 0; i < ms / 20; i++) e.step(20); return e.getSerialLogs().uno ?? ''; };
const last = (log: string) => log.trim().split('\n').pop() ?? '';

const SK = `#include <Wire.h>
void setup() { Serial.begin(9600); Wire.begin(); Wire.beginTransmission(0x53); Wire.write(0x2D); Wire.write(0x08); Wire.endTransmission(); }
void loop() { Wire.beginTransmission(0x53); Wire.write(0x00); Serial.print("e="); Serial.print(Wire.endTransmission()); Wire.requestFrom(0x53, 1); Serial.print(" id="); Serial.print(Wire.read());
  Wire.beginTransmission(0x53); Wire.write(0x32); Wire.endTransmission(); Wire.requestFrom(0x53, 6); int xl = Wire.read(); int xh = Wire.read(); int yl = Wire.read(); int yh = Wire.read(); int zl = Wire.read(); int zh = Wire.read();
  Serial.print(" x="); Serial.print((int)(xh * 256 + xl)); Serial.print(" y="); Serial.print((int)(yh * 256 + yl)); Serial.print(" z="); Serial.println((int)(zh * 256 + zl)); delay(100); }`;

describe('Adxl345 through the real engine', () => {
  it('a sketch sees DEVID 229 and 1 g on Z (256) with the default props at 3.3 V', () => {
    expect(last(run(rig(SK, 3.3)))).toBe('e=0 id=229 x=0 y=0 z=256');
  });
  it('the ax, ay and az props reach the data registers', () => {
    expect(last(run(rig(SK, 3.3, { ax: 0.5, ay: -0.25, az: 0 })))).toBe('e=0 id=229 x=128 y=-64 z=0');
  });
  it('without power the part does not ACK (1 V is below the 2 V minimum)', () => {
    expect(last(run(rig(SK, 1.0))).startsWith('e=0')).toBe(false);
  });
  it('a project with the part and no wires to the bus does not ACK', () => {
    expect(last(run(rig(SK, 3.3, {}, false))).startsWith('e=0')).toBe(false);
  });
});
