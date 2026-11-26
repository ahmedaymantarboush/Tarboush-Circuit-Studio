import { describe, expect, it } from 'vitest';
import { SimulationEngine } from '../simulation/simulationEngine';
import { At24c32 } from '../simulation/devices/i2c';
import type { TcsProject, TcsWire } from '../types/circuit';

const w = (id: string, a: [string, string], b: [string, string]): TcsWire => ({ id, from: { nodeId: a[0], pinId: a[1] }, to: { nodeId: b[0], pinId: b[1] } });

function project(kind: string, code: string, o: { props?: Record<string, unknown>; extraWires?: TcsWire[] } = {}): TcsProject {
  return {
    format: 'tarboush-project', version: 1, exportedAt: '', name: 't', activeBoardId: 'uno',
    boards: [{ id: 'uno', boardKind: 'arduino-uno', x: 0, y: 0, activeFileGroupId: 'g', languageMode: 'arduino', serialBaudRate: 9600, libraries: [] }],
    fileGroups: { g: [{ name: 'main.ino', content: code }] },
    components: [
      { id: 'dev', kind, x: 300, y: 0, props: o.props },
      { id: 'v5', kind: 'power-5v', x: 0, y: 300 }, { id: 'gnd', kind: 'power-gnd', x: 0, y: 340 },
    ],
    wires: [
      w('w1', ['uno', 'A4'], ['dev', 'SDA']),
      w('w2', ['uno', 'A5'], ['dev', 'SCL']),
      w('w3', ['v5', 'OUT'], ['dev', 'VCC']),
      w('w4', ['gnd', 'GND'], ['dev', 'GND']),
      ...(o.extraWires ?? []),
    ],
  };
}
const serialOf = (p: TcsProject, ms = 300) => {
  const e = new SimulationEngine(p);
  for (let i = 0; i < ms / 20; i++) e.step(20);
  return e.getSerialLogs().uno ?? '';
};

const SCAN = `#include <Wire.h>
void setup() { Serial.begin(9600); Wire.begin();
  for (int a = 1; a < 127; a++) { Wire.beginTransmission(a); if (Wire.endTransmission() == 0) { Serial.print("found 0x"); Serial.println(a, HEX); } }
  Serial.println("done"); }
void loop() {}`;

describe('AT24C32 EEPROM device (unit)', () => {
  it('writes and random-reads back', () => {
    const e = new At24c32();
    e.write([0x00, 0x05, 0xaa, 0xbb, 0xcc]); // word addr 5, 3 data bytes
    e.tick(6); // let tWR finish
    e.write([0x00, 0x05]); // dummy write sets the read pointer
    expect(e.read(3)).toEqual([0xaa, 0xbb, 0xcc]);
  });

  it('wraps inside the 32-byte page on write', () => {
    const e = new At24c32();
    // write 4 bytes starting at addr 30: bytes land at 30, 31, then wrap to 0, 1 of the same page
    e.write([0x00, 0x1e, 1, 2, 3, 4]);
    e.tick(6);
    e.write([0x00, 0x1e]);
    expect(e.read(2)).toEqual([1, 2]);
    e.write([0x00, 0x00]);
    expect(e.read(2)).toEqual([3, 4]);
  });

  it('NACKs during the ~5 ms write cycle, then ACKs again', () => {
    const e = new At24c32();
    expect(e.powered()).toBe(true);
    e.write([0x00, 0x00, 0x42]);
    expect(e.powered()).toBe(false); // busy: NACK on addressing
    e.tick(6);
    expect(e.powered()).toBe(true);
  });

  it('sequential read auto-increments and rolls over the whole array', () => {
    const e = new At24c32();
    e.write([0x0f, 0xfe, 0x11, 0x22]); // 0xffe, 0xfff (page boundary respected on write)
    e.tick(6);
    e.write([0x00, 0x00, 0x33]); // separate write to address 0
    e.tick(6);
    e.write([0x0f, 0xfe]); // read pointer back to 0xffe
    expect(e.read(3)).toEqual([0x11, 0x22, 0x33]); // 0xffe, 0xfff, rolls to 0x000
  });
});

describe('ZS-042 module (DS3231 + AT24C32 on one board)', () => {
  it('scanner finds BOTH the RTC at 0x68 and the EEPROM at 0x57', () => {
    const out = serialOf(project('ds3231-zs042', SCAN));
    expect(out).toContain('found 0x68');
    expect(out).toContain('found 0x57');
  });

  it('EEPROM roundtrips over Wire from the sketch', () => {
    const code = `#include <Wire.h>
void setup() { Serial.begin(9600); Wire.begin();
  Wire.beginTransmission(0x57); Wire.write(0); Wire.write(5); Wire.write('a'); Wire.write('b'); Wire.write('c'); Wire.endTransmission();
  delay(10);
  Wire.beginTransmission(0x57); Wire.write(0); Wire.write(5); Wire.endTransmission();
  Wire.requestFrom(0x57, 3);
  while (Wire.available()) { Serial.print((char)Wire.read()); }
  Serial.println(); }
void loop() {}`;
    expect(serialOf(project('ds3231-zs042', code))).toContain('abc'); // (char) is now a real cast: Serial.print((char)b) prints the character, as on hardware
  });
});

describe('GY-521 module (MPU-6050 + LDO + AD0)', () => {
  it('answers 0x68 with AD0 floating (module pulldown), 0x69 with AD0 wired high', () => {
    expect(serialOf(project('mpu6050-gy521', SCAN))).toContain('found 0x68');
    expect(serialOf(project('mpu6050-gy521', SCAN))).not.toContain('found 0x69');
    const hi = serialOf(project('mpu6050-gy521', SCAN, { extraWires: [w('w5', ['v5', 'OUT'], ['dev', 'AD0'])] }));
    expect(hi).toContain('found 0x69');
    expect(hi).not.toContain('found 0x68');
  });

  it('WHO_AM_I still reads through the module', () => {
    const code = `#include <MPU6050.h>
MPU6050 mpu;
void setup() { Serial.begin(9600); Wire.begin(); mpu.initialize();
  Serial.print("ok="); Serial.println(mpu.testConnection()); }
void loop() {}`;
    expect(serialOf(project('mpu6050-gy521', code))).toContain('ok=1');
  });
});

describe('Elechouse PN532 module (DIP-selectable transport)', () => {
  it('factory default (HSU) is NOT on the I2C bus; DIP I2C mode answers 0x24', () => {
    const silent = serialOf(project('pn532-elechouse', SCAN));
    expect(silent).not.toContain('found');
    expect(silent).toContain('done');
    expect(serialOf(project('pn532-elechouse', SCAN, { props: { interfaceMode: 'i2c' } }))).toContain('found 0x24');
  });
});

describe('Wire buffer API on a real device (ZS-042 EEPROM, Uno)', () => {
  it('write(buffer, length) sends exactly length bytes (the length is not a data byte)', () => {
    const code = `#include <Wire.h>
void setup() { Serial.begin(9600); Wire.begin();
  uint8_t buf[5] = {0, 5, 'x', 'y', 'z'};
  Wire.beginTransmission(0x57); Wire.write(buf, 5); Wire.endTransmission();
  delay(10);
  Wire.beginTransmission(0x57); Wire.write(0); Wire.write(5); Wire.endTransmission();
  Wire.requestFrom(0x57, 4);
  while (Wire.available()) { Serial.print(Wire.read()); Serial.print(","); }
  Serial.println(); }
void loop() {}`;
    expect(serialOf(project('ds3231-zs042', code))).toContain('120,121,122,0,');
  });
  it('requestFrom is clamped to the 32-byte AVR buffer', () => {
    const code = `#include <Wire.h>
void setup() { Serial.begin(9600); Wire.begin();
  Wire.beginTransmission(0x57); Wire.write(0); Wire.write(0); Wire.endTransmission();
  Serial.println(Wire.requestFrom(0x57, 40)); Serial.println(Wire.available()); }
void loop() {}`;
    const out = serialOf(project('ds3231-zs042', code));
    expect(out).toContain('32');
    expect(out).not.toContain('40');
  });
});

describe('Wire.write(buf, len) sends only len bytes', () => {
  it('a length shorter than the array slices it', () => {
    const code = `#include <Wire.h>
void setup() { Serial.begin(9600); Wire.begin();
  uint8_t buf[5] = {0, 5, 'x', 'y', 'z'};
  Wire.beginTransmission(0x57); Wire.write(buf, 3); Wire.endTransmission();
  delay(10);
  Wire.beginTransmission(0x57); Wire.write(0); Wire.write(5); Wire.endTransmission();
  Wire.requestFrom(0x57, 4);
  while (Wire.available()) { Serial.print(Wire.read()); Serial.print(","); }
  Serial.println(); }
void loop() {}`;
    expect(serialOf(project('ds3231-zs042', code))).toContain('120,0,0,0,');
  });
});
