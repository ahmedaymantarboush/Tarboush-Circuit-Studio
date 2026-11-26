// Unknown or unmodelled calls on OLED, MPU6050, RTC, DateTime, HTTPClient, WiFiClient and BLE objects are loud, never a silent 0.
import { describe, expect, it } from 'vitest';
import { SimulationEngine } from '../simulation/simulationEngine';

function notices(board: string, body: string, inc = '', globals = '') {
  const e = new SimulationEngine({ format: 'tarboush-project', version: 1, exportedAt: '', name: 'Method check', activeBoardId: 'b',
    boards: [{ id: 'b', boardKind: board, x: 0, y: 0, activeFileGroupId: 'g', languageMode: 'arduino', serialBaudRate: 115200, libraries: [] }],
    fileGroups: { g: [{ name: 'main.ino', content: `${inc}\n${globals}\nvoid setup(){ Serial.begin(9600); ${body} }\nvoid loop(){ delay(1000); }` }] }, components: [], wires: [] } as any);
  for (let i = 0; i < 4; i++) e.step(20);
  return (e.getProtocolEvents() as any[]).filter((x) => x.bus === 'Sim').map((x) => String(x.summary));
}
const has = (n: string[], re: RegExp) => n.some((x) => re.test(x));

describe('unknown methods on library objects are loud', () => {
  it('MPU6050', () => {
    const inc = '#include <MPU6050.h>';
    expect(has(notices('arduino-uno', 'Wire.begin(); mpu.initialize(); mpu.foo();', inc, 'MPU6050 mpu;'), /MPU6050\.foo\(\) is not implemented/)).toBe(true);
    expect(has(notices('arduino-uno', 'Wire.begin(); mpu.initialize(); mpu.getAccelerationX();', inc, 'MPU6050 mpu;'), /MPU6050\./)).toBe(false);
  });
  it('RTC and DateTime', () => {
    const inc = '#include <RTClib.h>';
    expect(has(notices('arduino-uno', 'Wire.begin(); rtc.begin(); rtc.disable32K();', inc, 'RTC_DS3231 rtc;'), /RTC\.disable32K\(\) is not implemented/)).toBe(true);
    expect(has(notices('arduino-uno', 'Wire.begin(); rtc.begin(); DateTime n = rtc.now(); Serial.println(n.year());', inc, 'RTC_DS3231 rtc;'), /RTC\.|DateTime\./)).toBe(false);
    expect(has(notices('arduino-uno', 'DateTime d(2020, 1, 2, 3, 4, 5); d.foo();', inc), /DateTime\.foo\(\) is not implemented/)).toBe(true);
  });
  it('HTTPClient and WiFiClient', () => {
    const inc = '#include <WiFi.h>\n#include <HTTPClient.h>';
    expect(has(notices('esp32-s3', 'HTTPClient http; http.foo();', inc), /HTTPClient\.foo\(\) is not implemented/)).toBe(true);
    expect(has(notices('esp32-s3', 'HTTPClient http; http.setTimeout(100); http.end();', inc), /HTTPClient\./)).toBe(false);
    expect(has(notices('esp32-s3', 'WiFiClient c; c.foo();', inc), /WiFiClient\.foo\(\) is not implemented/)).toBe(true);
    expect(has(notices('esp32-s3', 'WiFiClient c; c.setTimeout(100); c.flush(); c.stop();', inc), /WiFiClient\./)).toBe(false);
  });
  it('BLE scan objects', () => {
    const inc = '#include <BLEDevice.h>\n#include <BLEScan.h>';
    expect(has(notices('esp32-s3', 'BLEDevice::init(""); BLEScan* s = BLEDevice::getScan(); s->foo();', inc), /BLE\.foo\(\) is not implemented/)).toBe(true);
    expect(has(notices('esp32-s3', 'BLEDevice::init(""); BLEScan* s = BLEDevice::getScan(); s->start(1);', inc), /BLE\./)).toBe(false);
    // scan tuning does not change the simulated results, so these are quiet no-ops
    expect(has(notices('esp32-s3', 'BLEDevice::init(""); BLEScan* s = BLEDevice::getScan(); s->setActiveScan(true); s->setInterval(100); s->setWindow(99); s->clearResults();', inc), /BLE\./)).toBe(false);
    expect(has(notices('esp32-s3', 'BLEDevice::init(""); BLEDevice::foo();', inc), /BLE\.foo\(\) is not implemented/)).toBe(true);
    expect(has(notices('esp32-s3', 'BLEDevice::init(""); BLEScan* s = BLEDevice::getScan(); BLEScanResults r = s->start(1, false); r.foo();', inc), /BLE\.foo\(\) is not implemented/)).toBe(true);
  });
  it('BLE advertised device, address and UUID objects', () => {
    const inc = '#include <BLEDevice.h>\n#include <BLEScan.h>\n#include <BLEAdvertisedDevice.h>';
    const pre = 'BLEDevice::init(""); BLEScan* s = BLEDevice::getScan(); BLEScanResults r = s->start(1, false); BLEAdvertisedDevice d = r.getDevice(0);';
    expect(has(notices('esp32-s3', `${pre} d.foo();`, inc), /BLE\.foo\(\) is not implemented/)).toBe(true);
    expect(has(notices('esp32-s3', `${pre} d.getAddress().foo();`, inc), /BLE\.foo\(\) is not implemented/)).toBe(true);
    expect(has(notices('esp32-s3', `${pre} d.getServiceUUID().foo();`, inc), /BLE\.foo\(\) is not implemented/)).toBe(true);
    expect(has(notices('esp32-s3', `${pre} Serial.println(d.getName().c_str()); Serial.println(d.getRSSI()); Serial.println(d.getAddress().toString().c_str()); Serial.println(d.getServiceUUID().toString().c_str());`, inc), /BLE\./)).toBe(false);
  });
  it('OLED: an unhandled method on a wired display is loud; drawing calls stay quiet', () => {
    const w = (id: string, a: [string, string], b: [string, string]) => ({ id, from: { nodeId: a[0], pinId: a[1] }, to: { nodeId: b[0], pinId: b[1] } });
    const run = (body: string) => {
      const code = `#include <Wire.h>\n#include <Adafruit_SSD1306.h>\nAdafruit_SSD1306 display(128, 64, &Wire, -1);\nvoid setup(){ Wire.begin(); display.begin(SSD1306_SWITCHCAPVCC, 0x3C); ${body} }\nvoid loop(){}`;
      const e = new SimulationEngine({ format: 'tarboush-project', version: 1, exportedAt: '', name: 't', activeBoardId: 'uno',
        boards: [{ id: 'uno', boardKind: 'arduino-uno', x: 0, y: 0, activeFileGroupId: 'g', languageMode: 'arduino', serialBaudRate: 9600, libraries: [] }],
        fileGroups: { g: [{ name: 'main.ino', content: code }] },
        components: [{ id: 'dev', kind: 'oled-ssd1306-i2c', x: 300, y: 0 }, { id: 'v5', kind: 'power-5v', x: 0, y: 300 }, { id: 'gnd', kind: 'power-gnd', x: 0, y: 340 }],
        wires: [w('w1', ['uno', 'A4'], ['dev', 'SDA']), w('w2', ['uno', 'A5'], ['dev', 'SCL']), w('w3', ['v5', 'OUT'], ['dev', 'VCC']), w('w4', ['gnd', 'GND'], ['dev', 'GND'])] } as any);
      for (let i = 0; i < 10; i++) e.step(20);
      return (e.getProtocolEvents() as any[]).filter((x) => x.bus === 'Sim').map((x) => String(x.summary));
    };
    expect(has(run('display.foo();'), /OLED\.foo\(\) is not implemented/)).toBe(true);
    expect(run('display.clearDisplay(); display.setTextSize(1); display.setTextColor(1); display.setCursor(0, 0); display.print("H"); display.drawPixel(1, 1, 1); display.display();')).toEqual([]);
  });
  it('Serial.availableForWrite is loud (not modelled)', () => {
    expect(has(notices('arduino-uno', 'Serial.println(Serial.availableForWrite());'), /Serial\.availableForWrite\(\) is not implemented/)).toBe(true);
  });
});
