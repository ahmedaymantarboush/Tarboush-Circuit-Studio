// ADS1115 (TI, https://www.ti.com/lit/ds/symlink/ads1115.pdf; Rev. B copy https://cdn-shop.adafruit.com/datasheets/ads1115.pdf): registers, Config bits, Table 7-1 LSB sizes.
// Notes in docs/validation/ads1115.md. Every expected code below is worked by hand from volts / LSB.
import { describe, expect, it } from 'vitest';
import { SimulationEngine } from '../simulation/simulationEngine';
import { Ads1115 } from '../simulation/devices/i2c';
import type { TcsProject, TcsWire } from '../types/circuit';

const mk = (o: { v?: number[]; on?: () => boolean } = {}) => new Ads1115(0x48, o.on ?? (() => true), (i) => (o.v ?? [1, 0, 0, 0])[i]);
const wr = (d: Ads1115, ptr: number, v: number) => d.write([ptr, v >> 8, v & 0xff]);
const rd = (d: Ads1115, ptr: number) => { d.write([ptr]); const [h, l] = d.read(2); return (h << 8) | l; };
const after = (d: Ads1115, ms: number) => { for (let i = 0; i < ms; i++) d.tick(1); };
const signed = (n: number) => (n > 32767 ? n - 65536 : n);

describe('Ads1115 registers', () => {
  it('power-on values: Conversion 0000h, Config 8583h, Lo_thresh 8000h, Hi_thresh 7FFFh, pointer on Conversion', () => {
    const d = mk();
    expect(d.read(2)).toEqual([0, 0]);
    expect(rd(d, 1)).toBe(0x8583);
    expect(rd(d, 2)).toBe(0x8000);
    expect(rd(d, 3)).toBe(0x7fff);
  });
  it('thresholds round-trip MSB first, the Conversion register is read only, a pointer byte alone changes no data', () => {
    const d = mk();
    wr(d, 2, 0x1234); wr(d, 3, 0xabcd);
    expect(rd(d, 2)).toBe(0x1234); expect(rd(d, 3)).toBe(0xabcd);
    wr(d, 0, 0xffff); expect(rd(d, 0)).toBe(0);
    d.write([2, 0x55]); expect(rd(d, 2)).toBe(0x1234); // one data byte is ignored (UNVERIFIED in the sheet)
    d.write([]); expect(rd(d, 2)).toBe(0x1234);
  });
  it('reads past the second byte repeat MSB, LSB (UNVERIFIED in the sheet)', () => {
    const d = mk(); wr(d, 2, 0x1234); d.write([2]);
    expect(d.read(4)).toEqual([0x12, 0x34, 0x12, 0x34]);
  });
  it('the pointer takes only its low two bits', () => {
    const d = mk(); wr(d, 2, 0x1234); d.write([0x06]); expect(d.read(2)).toEqual([0x12, 0x34]);
  });
});

describe('Ads1115 conversions', () => {
  it('single shot: 1.0 V at +-2.048 V (62.5 uV per count) is 16000, ready at 1000/128 = 7.8125 ms and not before; OS reads 0 while converting', () => {
    const d = mk(); wr(d, 1, 0xc583);
    expect(rd(d, 1) & 0x8000).toBe(0);
    d.tick(7.8124); expect(rd(d, 0)).toBe(0); expect(rd(d, 1) & 0x8000).toBe(0);
    d.tick(0.0002); expect(rd(d, 0)).toBe(16000); expect(rd(d, 1)).toBe(0xc583);
  });
  it('single shot does not convert again until OS is written; the result stays', () => {
    const v = [1, 0, 0, 0]; const d = new Ads1115(0x48, () => true, (i) => v[i]);
    wr(d, 1, 0xc583); after(d, 8); v[0] = 0.5; after(d, 100);
    expect(rd(d, 0)).toBe(16000);
    wr(d, 1, 0xc583); after(d, 8); expect(rd(d, 0)).toBe(8000);
  });
  it('writing OS = 0 in single-shot starts nothing; OS = 1 while converting has no effect on the running one', () => {
    const d = mk(); wr(d, 1, 0x4583); after(d, 50); expect(rd(d, 0)).toBe(0);
    wr(d, 1, 0xc583); after(d, 4); wr(d, 1, 0xc583); after(d, 4); expect(rd(d, 0)).toBe(16000); // the second write did not restart the 7.8125 ms
  });
  it('every PGA range at 0.1 V: 533, 800, 1600, 3200, 6400, 12800 (LSB 187.5, 125, 62.5, 31.25, 15.625, 7.8125 uV; 110 and 111 are the 0.256 V range)', () => {
    const want = [533, 800, 1600, 3200, 6400, 12800, 12800, 12800];
    want.forEach((n, pga) => {
      const d = mk({ v: [0.1, 0, 0, 0] }); wr(d, 1, 0xc183 | (pga << 9)); after(d, 9);
      expect(rd(d, 0)).toBe(n);
    });
  });
  it('clamps at 7FFFh and 8000h; a differential 1.0 V - 1.5 V at +-2.048 V is -8000 = E0C0h', () => {
    const d = mk({ v: [3, 0, 0, 0] }); wr(d, 1, 0xc583); after(d, 9); expect(rd(d, 0)).toBe(0x7fff);
    const e = mk({ v: [-3, 0, 0, 0] }); wr(e, 1, 0xc583); after(e, 9); expect(rd(e, 0)).toBe(0x8000);
    const f = mk({ v: [1, 1.5, 0, 0] }); wr(f, 1, 0x8583); after(f, 9); expect(rd(f, 0)).toBe(0xe0c0);
  });
  it('MUX picks the pair: pins 0.1, 0.2, 0.4, 0.8 V at 62.5 uV give -1600, -11200, -9600, -6400 (differential) and 1600, 3200, 6400, 12800 (against GND)', () => {
    const want = [-1600, -11200, -9600, -6400, 1600, 3200, 6400, 12800];
    want.forEach((n, mux) => {
      const d = mk({ v: [0.1, 0.2, 0.4, 0.8] }); wr(d, 1, 0x8583 | (mux << 12)); after(d, 9);
      expect(signed(rd(d, 0))).toBe(n);
    });
  });
  it('data rates: ready at 1000/DR ms and not 0.01 ms before (8, 16, 32, 64, 128, 250, 475, 860 SPS)', () => {
    [8, 16, 32, 64, 128, 250, 475, 860].forEach((sps, i) => {
      const d = mk(); wr(d, 1, 0xc503 | (i << 5)); d.tick(1000 / sps - 0.01);
      expect(rd(d, 0)).toBe(0); d.tick(0.02); expect(rd(d, 0)).toBe(16000);
    });
  });
  it('continuous mode (4483h) follows the live pin; the time carries over between ticks (7.8125 ms conversions: 20 ms holds two)', () => {
    const v = [1, 0, 0, 0]; const d = new Ads1115(0x48, () => true, (i) => v[i]);
    wr(d, 1, 0x4483);
    d.tick(20); expect(rd(d, 0)).toBe(16000);
    v[0] = 0.5; d.tick(3); expect(rd(d, 0)).toBe(16000); // third conversion ends at 23.4375 ms
    d.tick(1); expect(rd(d, 0)).toBe(8000);
    expect(rd(d, 1) & 0x8000).toBe(0); // OS reads 0 while a conversion runs, and in continuous mode one always does (sheet: 0 = performing a conversion)
    wr(d, 1, 0x4583); after(d, 8); expect(rd(d, 1) & 0x8000).toBe(0x8000); // back in single-shot the last conversion ends and OS reads 1
  });
  it('a Config write during a conversion applies to the next one: 0xC583 then 0xC783 (+-1.024 V) still ends with 16000 (62.5 uV), and a fresh shot at +-1.024 V reads 0.5 V as 16000 (31.25 uV)', () => {
    const d = mk(); wr(d, 1, 0xc583); after(d, 3); wr(d, 1, 0xc783); after(d, 5);
    expect(rd(d, 0)).toBe(16000);
    const e = mk({ v: [0.5, 0, 0, 0] }); wr(e, 1, 0xc783); after(e, 8); expect(rd(e, 0)).toBe(16000); // 0.5 V / 31.25 uV
  });
  it('MODE back to 1 stops continuous conversions after the running one', () => {
    const v = [1, 0, 0, 0]; const d = new Ads1115(0x48, () => true, (i) => v[i]);
    wr(d, 1, 0x4483); after(d, 8); expect(rd(d, 0)).toBe(16000);
    wr(d, 1, 0x4583); v[0] = 0.5; after(d, 8); expect(rd(d, 0)).toBe(8000); // the running conversion finished
    v[0] = 0.25; after(d, 100); expect(rd(d, 0)).toBe(8000); // and no further one ran
  });
});

describe('Ads1115 supply', () => {
  it('a supply loss on an idle bus (one 20 ms tick) resets Config, thresholds and the conversion, and continuous mode does not resume', () => {
    let on = true; const d = mk({ on: () => on });
    d.powered(); wr(d, 2, 0x1234); wr(d, 1, 0x4483); after(d, 20); expect(rd(d, 0)).toBe(16000);
    on = false; d.tick(20); on = true; d.tick(1);
    d.write([2]); on = false; d.tick(20); on = true; d.tick(1); // pointer on Lo_thresh, then a supply loss
    expect(d.read(2)).toEqual([0x00, 0x00]); // the pointer is back on Conversion (UNVERIFIED in the sheet)
    expect(rd(d, 1)).toBe(0x8583); expect(rd(d, 2)).toBe(0x8000); expect(rd(d, 0)).toBe(0);
    after(d, 50); expect(rd(d, 0)).toBe(0);
  });
  it('no conversion advances while the supply is off', () => {
    let on = true; const d = mk({ on: () => on });
    d.powered(); wr(d, 1, 0xc583); d.tick(3); on = false; after(d, 100); on = true; d.powered();
    expect(rd(d, 0)).toBe(0);
  });
});

const w = (id: string, a: [string, string], b: [string, string]): TcsWire => ({ id, from: { nodeId: a[0], pinId: a[1] }, to: { nodeId: b[0], pinId: b[1] } });
const rig = (code: string, vdd: number, vin: number, props: object = {}): TcsProject => ({
  format: 'tarboush-project', version: 1, exportedAt: '', name: 't', activeBoardId: 'uno',
  boards: [{ id: 'uno', boardKind: 'arduino-uno', x: 0, y: 0, activeFileGroupId: 'g', languageMode: 'arduino', serialBaudRate: 9600, libraries: [] }],
  fileGroups: { g: [{ name: 'main.ino', content: code }] },
  components: [{ id: 'x', kind: 'ads1115', x: 300, y: 0, props }, { id: 'v', kind: 'power-5v', x: 0, y: 300, props: { voltage: vdd } }, { id: 's', kind: 'power-5v', x: 0, y: 360, props: { voltage: vin } }, { id: 'gnd', kind: 'power-gnd', x: 0, y: 340 }],
  wires: [w('1', ['uno', 'A4'], ['x', 'SDA']), w('2', ['uno', 'A5'], ['x', 'SCL']), w('3', ['v', 'OUT'], ['x', 'VDD']), w('4', ['gnd', 'GND'], ['x', 'GND']), w('5', ['s', 'OUT'], ['x', 'A0'])],
}) as unknown as TcsProject;
const run = (p: TcsProject, ms = 600) => { const e = new SimulationEngine(p); for (let i = 0; i < ms / 20; i++) e.step(20); return e.getSerialLogs().uno ?? ''; };
const last = (log: string) => log.trim().split('\n').pop() ?? '';
const SK = (cfg: string, addr = '0x48') => `#include <Wire.h>
void setup() { Serial.begin(9600); Wire.begin(); Wire.beginTransmission(${addr}); Wire.write(1); Wire.write(${cfg} >> 8); Wire.write(${cfg} & 255); Serial.print("e="); Serial.println(Wire.endTransmission()); }
void loop() { Wire.beginTransmission(${addr}); Wire.write(0); Wire.endTransmission(); Wire.requestFrom(${addr}, 2); int h = Wire.read(); int l = Wire.read(); Serial.print("n="); Serial.println((int)((h << 8) | l)); delay(100); }`;

describe('Ads1115 through the real engine', () => {
  it('a sketch reading AIN0 vs GND: 3.3 V at +-4.096 V (config C383h) gives 26400, 1.0 V gives 8000', () => {
    expect(last(run(rig(SK('0xC383'), 3.3, 3.3)))).toBe('n=26400');
    expect(last(run(rig(SK('0xC383'), 3.3, 1)))).toBe('n=8000');
  });
  it('it needs a supply of 2.0 V (1.9 V: no ACK, 2.0 V: ACK)', () => {
    expect(run(rig(SK('0xC383'), 1.9, 1), 200)).toContain('e=2');
    expect(run(rig(SK('0xC383'), 2.0, 1), 200)).toContain('e=0');
  });
  it('props.i2cAddress overrides the default 0x48', () => {
    expect(run(rig(SK('0xC383', '0x49'), 3.3, 1, { i2cAddress: 0x49 }), 200)).toContain('e=0');
    expect(run(rig(SK('0xC383', '0x49'), 3.3, 1), 200)).toContain('e=2');
  });
});
