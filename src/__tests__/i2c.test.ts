import { describe, expect, it } from 'vitest';
import { SimulationEngine } from '../simulation/simulationEngine';
import { Ds3231, Mpu6050, Pn532, Sh1106, Ssd1306, ntag215Memory, parseUid } from '../simulation/devices/i2c';
import type { TcsProject, TcsWire } from '../types/circuit';

const w = (id: string, a: [string, string], b: [string, string]): TcsWire => ({ id, from: { nodeId: a[0], pinId: a[1] }, to: { nodeId: b[0], pinId: b[1] } });

/** Uno + one I2C part. Options let each test break the wiring or the power. */
function project(kind: string, code: string, o: { sda?: boolean; scl?: boolean; power?: boolean; props?: Record<string, unknown>; extra?: TcsProject['components'] } = {}): TcsProject {
  const { sda = true, scl = true, power = true } = o;
  return {
    format: 'tarboush-project', version: 1, exportedAt: '', name: 't', activeBoardId: 'uno',
    boards: [{ id: 'uno', boardKind: 'arduino-uno', x: 0, y: 0, activeFileGroupId: 'g', languageMode: 'arduino', serialBaudRate: 9600, libraries: [] }],
    fileGroups: { g: [{ name: 'main.ino', content: code }] },
    components: [
      { id: 'dev', kind, x: 300, y: 0, props: o.props },
      { id: 'v5', kind: 'power-5v', x: 0, y: 300 }, { id: 'gnd', kind: 'power-gnd', x: 0, y: 340 },
      ...(o.extra ?? []),
    ],
    wires: [
      ...(sda ? [w('w1', ['uno', 'A4'], ['dev', 'SDA'])] : []),
      ...(scl ? [w('w2', ['uno', 'A5'], ['dev', 'SCL'])] : []),
      ...(power ? [w('w3', ['v5', 'OUT'], ['dev', 'VCC'])] : []),
      w('w4', ['gnd', 'GND'], ['dev', 'GND']),
    ],
  };
}
const serialOf = (p: TcsProject, ms = 300) => {
  const e = new SimulationEngine(p);
  for (let i = 0; i < ms / 20; i++) e.step(20);
  return e.getSerialLogs().uno ?? '';
};

describe('I2C devices on the wired bus', () => {
  const SCAN = `#include <Wire.h>
void setup() { Serial.begin(9600); Wire.begin();
  for (int a = 1; a < 127; a++) { Wire.beginTransmission(a); if (Wire.endTransmission() == 0) { Serial.print("found 0x"); Serial.println(a, HEX); } }
  Serial.println("done"); }
void loop() {}`;

  it('an I2C scanner finds only wired AND powered devices', () => {
    expect(serialOf(project('mpu6050', SCAN))).toContain('found 0x68');
    expect(serialOf(project('mpu6050', SCAN, { sda: false }))).not.toContain('found');
    expect(serialOf(project('mpu6050', SCAN, { scl: false }))).not.toContain('found');
    expect(serialOf(project('mpu6050', SCAN, { power: false }))).not.toContain('found');
    expect(serialOf(project('mpu6050', SCAN))).toContain('done');
  });

  it('MPU-6050 library reads real registers: WHO_AM_I, gravity on Z, user-set tilt', () => {
    const code = `#include <MPU6050.h>
MPU6050 mpu;
void setup() { Serial.begin(9600); Wire.begin(); mpu.initialize();
  Serial.print("ok="); Serial.println(mpu.testConnection());
  Serial.print("az="); Serial.println(mpu.getAccelerationZ());
  Serial.print("ax="); Serial.println(mpu.getAccelerationX()); }
void loop() {}`;
    const out = serialOf(project('mpu6050', code));
    expect(out).toContain('ok=1');
    expect(out).toContain('az=16384'); // 1 g at ±2 g full scale
    expect(out).toContain('ax=0');
    const tilted = serialOf(project('mpu6050', code, { props: { accelX: 0.5, accelZ: 0.866 } }));
    expect(tilted).toContain('ax=8192');
    expect(tilted).toContain('az=14189');
    expect(serialOf(project('mpu6050', code, { sda: false }))).toContain('ok=0'); // unwired: library reports no sensor
  });

  it('Adafruit_MPU6050 getEvent converts to m/s² and °C', () => {
    const code = `#include <Adafruit_MPU6050.h>
Adafruit_MPU6050 mpu;
void setup() { Serial.begin(9600);
  if (!mpu.begin()) { Serial.println("Failed to find MPU6050 chip"); return; }
  mpu.setAccelerometerRange(MPU6050_RANGE_8_G);
  sensors_event_t a, g, temp;
  mpu.getEvent(&a, &g, &temp);
  Serial.print("z="); Serial.println(a.acceleration.z);
  Serial.print("t="); Serial.println(temp.temperature); }
void loop() {}`;
    const out = serialOf(project('mpu6050', code, { props: { temperatureC: 30 } }));
    expect(out).toMatch(/z=9\.8/); // 1 g
    expect(out).toMatch(/t=(29\.9|30)/);
    expect(serialOf(project('mpu6050', code, { power: false }))).toContain('Failed to find MPU6050 chip');
  });

  it('DS3231 keeps time via RTClib, flags lost power until set, and reports temperature', () => {
    const code = `#include <RTClib.h>
RTC_DS3231 rtc;
void setup() { Serial.begin(9600);
  if (!rtc.begin()) { Serial.println("Couldn't find RTC"); return; }
  Serial.print("lost="); Serial.println(rtc.lostPower());
  rtc.adjust(DateTime(2026, 11, 22, 23, 59, 58));
  Serial.print("lost2="); Serial.println(rtc.lostPower());
  Serial.print("temp="); Serial.println(rtc.getTemperature());
  DateTime n = rtc.now();
  Serial.print(n.year()); Serial.print("-"); Serial.print(n.month()); Serial.print("-"); Serial.println(n.day()); }
void loop() {}`;
    const out = serialOf(project('ds3231-rtc', code, { props: { temperatureC: 25.25 } }));
    expect(out).toContain('lost=1');
    expect(out).toContain('lost2=0');
    expect(out).toContain('temp=25.25');
    expect(out).toContain('2026-11-22');
    expect(serialOf(project('ds3231-rtc', code, { scl: false }))).toContain("Couldn't find RTC");
  });

  it('SH1106 / SSD1306 begin() fails when the display is not wired or powered', () => {
    const code = `#include <Adafruit_SH110X.h>
Adafruit_SH1106G display(128, 64, &Wire, -1);
void setup() { Serial.begin(9600); Wire.begin();
  if (!display.begin(0x3C, true)) { Serial.println("SH1106 allocation failed"); return; }
  Serial.println("display ready"); }
void loop() {}`;
    expect(serialOf(project('oled-sh1106-i2c', code))).toContain('display ready');
    expect(serialOf(project('oled-sh1106-i2c', code, { sda: false }))).toContain('SH1106 allocation failed');
    expect(serialOf(project('oled-sh1106-i2c', code, { power: false }))).toContain('SH1106 allocation failed');
  });
});

describe('device register models follow the datasheets', () => {
  it('MPU-6050: reset values, scale factors, sleep gating, temperature formula', () => {
    const d = new Mpu6050(0x68, () => ({ accelG: [0, 0, 1], gyroDps: [10, 0, 0], temperatureC: 36.53 }));
    d.write([0x75]); expect(d.read(1)).toEqual([0x68]);
    d.write([0x6b]); expect(d.read(1)).toEqual([0x40]); // SLEEP=1 at reset
    d.write([0x3b]); expect(d.read(14).every((b) => b === 0)).toBe(true); // frozen while asleep
    d.write([0x6b, 0x01]); // wake
    d.write([0x1c, 0x08]); // ±4 g
    d.write([0x1b, 0x08]); // ±500 °/s
    d.write([0x3b]);
    const r = d.read(14);
    expect(((r[4] << 8) | r[5])).toBe(8192); // 1 g @ 8192 LSB/g
    expect(((r[6] << 8) | r[7])).toBe(0); // 36.53 °C → raw 0
    expect(((r[8] << 8) | r[9])).toBe(655); // 10 °/s * 65.5
    d.write([0x6b, 0x80]); // DEVICE_RESET
    d.write([0x6b]); expect(d.read(1)).toEqual([0x40]);
  });

  it('DS3231: BCD time, rollover, century, status flags', () => {
    const d = new Ds3231(new Date(Date.UTC(2026, 11, 31, 23, 59, 59)), () => -3.25);
    d.write([0x00]);
    expect(d.read(7)).toEqual([0x59, 0x59, 0x23, 0x5, 0x31, 0x12, 0x26]); // Thu(5) 31 Dec 26
    d.tick(1000);
    d.write([0x00]);
    expect(d.read(7)).toEqual([0x00, 0x00, 0x00, 0x6, 0x01, 0x01, 0x27]); // rolled into 2027
    d.write([0x0f]); expect(d.read(1)[0] & 0x80).toBe(0x80); // OSF until set
    d.write([0x00, 0x30, 0x15, 0x08]); // set 08:15:30
    d.write([0x0f]); expect(d.read(1)[0] & 0x80).toBe(0);
    d.write([0x11]); expect(d.read(2)).toEqual([0xfd, 0xc0]); // -3.25 °C → -3 + .75 (two's complement, .25 steps)
  });

  it('SH1106: page addressing, 2-column offset, no auto page advance', () => {
    const d = new Sh1106(0x3c);
    d.write([0x00, 0xa1, 0xc8, 0xaf]); // vendor init: segment remap + COM reverse, display on
    d.write([0x00, 0xb1, 0x02, 0x10]); // page 1, column 2
    d.write([0x40, 0xff, 0x01]); // data bytes
    const f = d.frame();
    expect(f[8 * 128 + 0]).toBe(1); // column 2 is visible column 0
    expect(f[15 * 128 + 0]).toBe(1); // 0xFF fills page 1 (rows 8..15)
    expect(f[8 * 128 + 1]).toBe(1); // 0x01 lights the top row of page 1
    expect(f[9 * 128 + 1]).toBe(0);
    d.write([0x00, 0xb0, 0x00, 0x10]); // page 0 col 0 (hidden margin)
    d.write([0x40, 0xaa]);
    expect(d.frame()[0]).toBe(0); // columns 0-1 are outside the visible 128
    d.write([0x00, 0xa7]); // inverse
    expect(d.frame()[0]).toBe(1);
  });

  it('PN532 + NTAG215: ACK, firmware version, tag discovery, page read/write', () => {
    let tag: { uid: string; ndefText: string } | null = { uid: '04:5B:2C:6A:91:4E:80', ndefText: 'Hello' };
    const d = new Pn532(() => tag);
    const cmd = (...body: number[]) => {
      const data = [0xd4, ...body];
      const len = data.length, sum = data.reduce((a, b) => (a + b) & 0xff, 0);
      d.write([0x00, 0x00, 0x00, 0xff, len, (0x100 - len) & 0xff, ...data, (0x100 - sum) & 0xff, 0x00]);
    };
    expect(d.read(2)[0]).toBe(0); // nothing pending: not ready
    cmd(0x02); // GetFirmwareVersion
    const r = d.read(24);
    expect(r[0]).toBe(1); // ready
    expect(r.slice(1, 7)).toEqual([0, 0, 0xff, 0, 0xff, 0]); // ACK frame first
    expect(r.slice(7, 20)).toEqual([0, 0, 0xff, 6, 0xfa, 0xd5, 0x03, 0x32, 0x01, 0x06, 0x07, 0xe8, 0]);
    cmd(0x4a, 0x01, 0x00); // InListPassiveTarget
    const t = d.read(32);
    const uidAt = t.indexOf(0x04, 12);
    expect(t.slice(uidAt, uidAt + 7)).toEqual(parseUid('04:5B:2C:6A:91:4E:80'));
    cmd(0x40, 0x01, 0x30, 0x03); // read page 3: capability container
    const pg = d.read(40);
    expect(pg.join(',')).toContain('225,16,62,0'); // E1 10 3E 00
    tag = null;
    cmd(0x4a, 0x01, 0x00);
    expect(d.read(24).join(',')).toContain('213,75,0'); // D5 4B 00 → no target
    expect(ntag215Memory(parseUid('04:5B:2C:6A:91:4E:80'), 'x')[3]).toBe(0x88 ^ 0x04 ^ 0x5b ^ 0x2c); // BCC0
  });
});

describe('OLED: libraries draw → I2C → controller RAM → pixels', () => {
  const px = (frame: Uint8Array, x: number, y: number) => frame[y * 128 + x];
  const DRAW = (lib: string, cls: string, begin: string) => `#include <${lib}>
${cls} display(128, 64, &Wire, -1);
void setup() { Wire.begin();
  if (!${begin}) { return; }
  display.clearDisplay();
  display.setTextSize(1); display.setTextColor(1); display.setCursor(0, 0);
  display.print("H");
  display.drawRect(10, 20, 20, 10, 1);
  display.fillCircle(100, 40, 5, 1);
  display.drawPixel(127, 63, 1);
  display.display(); }
void loop() {}`;
  const frameOf = (kind: string, code: string, o: { power?: boolean } = {}) => {
    const e = new SimulationEngine(project(kind, code, o));
    for (let i = 0; i < 10; i++) e.step(20);
    return e.getPeripheralState().oledFrames.dev?.pixels;
  };

  for (const [kind, lib, cls, begin] of [
    ['oled-ssd1306-i2c', 'Adafruit_SSD1306.h', 'Adafruit_SSD1306', 'display.begin(SSD1306_SWITCHCAPVCC, 0x3C)'],
    ['oled-sh1106-i2c', 'Adafruit_SH110X.h', 'Adafruit_SH1106G', 'display.begin(0x3C, true)'],
  ] as const) {
    it(`${kind}: text, shapes and corner pixels land on the right pixels`, () => {
      const f = frameOf(kind, DRAW(lib, cls, begin))!;
      expect(f).toBeTruthy();
      // 'H' in the 5x7 font: columns 0 and 4 are full-height stems, column 2 has the crossbar at row 3
      for (let y = 0; y < 7; y++) { expect(px(f, 0, y), `stem x=0 y=${y}`).toBe(1); expect(px(f, 4, y)).toBe(1); }
      expect(px(f, 2, 3)).toBe(1);
      expect(px(f, 2, 0)).toBe(0);
      // rectangle outline 20x10 at (10,20)
      expect(px(f, 10, 20)).toBe(1); expect(px(f, 29, 29)).toBe(1); expect(px(f, 20, 20)).toBe(1);
      expect(px(f, 20, 25)).toBe(0); // hollow
      // filled circle and the very last pixel (checks the SH1106 2-column window and page maths)
      expect(px(f, 100, 40)).toBe(1); expect(px(f, 100, 35)).toBe(1); expect(px(f, 100, 46)).toBe(0);
      expect(px(f, 127, 63)).toBe(1);
      expect(px(f, 126, 63)).toBe(0);
    });
  }

  it('nothing is drawn when the display is not powered (begin fails)', () => {
    const f = frameOf('oled-ssd1306-i2c', DRAW('Adafruit_SSD1306.h', 'Adafruit_SSD1306', 'display.begin(SSD1306_SWITCHCAPVCC, 0x3C)'), { power: false });
    expect(f === undefined || f.every((v) => v === 0)).toBe(true);
  });

  it('SSD1306 controller: horizontal addressing wraps columns then pages', () => {
    const d = new Ssd1306();
    d.write([0x00, 0xa1, 0xc8, 0xaf, 0x20, 0x00, 0x21, 0, 127, 0x22, 0, 7]);
    d.write([0x40, ...new Array(130).fill(0xff)]); // 128 bytes fill page 0, 2 more spill into page 1
    const f = d.frame();
    expect(f[0]).toBe(1); expect(f[7 * 128 + 127]).toBe(1); // page 0 full
    expect(f[8 * 128 + 0]).toBe(1); expect(f[8 * 128 + 1]).toBe(1); expect(f[8 * 128 + 2]).toBe(0); // page 1: 2 columns
  });

  it('MPU6050 getMotion6 fills ax..gz by reference from one burst read (raw counts)', () => {
    const code = `#include <MPU6050.h>
MPU6050 mpu;
void setup() { Serial.begin(9600); Wire.begin(); mpu.initialize();
  int16_t ax, ay, az, gx, gy, gz; mpu.getMotion6(&ax, &ay, &az, &gx, &gy, &gz);
  Serial.print("a="); Serial.print(ax); Serial.print(","); Serial.print(ay); Serial.print(","); Serial.println(az);
  Serial.print("g="); Serial.print(gx); Serial.print(","); Serial.print(gy); Serial.print(","); Serial.println(gz); }
void loop() {}`;
    const out = serialOf(project('mpu6050', code, { props: { accelX: 0.5, accelY: -0.25, accelZ: 0.866, gyroX: 10, gyroY: -20, gyroZ: 30 } }));
    expect(out).toContain('a=8192,-4096,14189'); // 16384 LSB/g at +-2 g
    expect(out).toContain('g=1310,-2620,3930'); // 131 LSB/(deg/s) at +-250 deg/s
  });
});
