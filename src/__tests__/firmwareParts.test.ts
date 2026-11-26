// Evidence for the validation cards of the firmware-API parts and for the four parts that share a behavior
// but have no firmware path (ds18b20, ic-74hc165, oled-ssd1306-spi, epaper-ssd1680), which are visual-only.
import { describe, expect, it } from 'vitest';
import { COMPONENT_CATALOG } from '../catalog/componentCatalog';
import { partCoverage } from '../catalog/partCoverage';
import { DEMO_PROJECTS } from '../services/demoProjects';
import { normalizeTcsProject } from '../services/exportService';
import { SimulationEngine } from '../simulation/simulationEngine';

const sample = (id: string) => normalizeTcsProject(JSON.parse(JSON.stringify(DEMO_PROJECTS.find((d) => d.id === id)!.project))).project;
const go = (parts: Array<[string, Record<string, unknown>]>, code: string, wireToD2 = false) => {
  const p = sample('avr-uno-lcd-servo');
  p.components = p.components.filter((c) => c.id !== 'lcd1' && c.id !== 'srv1');
  p.wires = p.wires.filter((w) => w.from.nodeId !== 'lcd1' && w.to.nodeId !== 'lcd1' && w.from.nodeId !== 'srv1' && w.to.nodeId !== 'srv1');
  for (const [k, props] of parts) p.components.push({ id: k, kind: k, x: 0, y: 0, props } as never);
  if (wireToD2) {
    const b = p.boards[0].id, k = parts[0][0];
    p.wires.push({ id: 'w1', from: { nodeId: b, pinId: 'D2' }, to: { nodeId: k, pinId: 'SDA' } }, { id: 'w2', from: { nodeId: b, pinId: '5V' }, to: { nodeId: k, pinId: 'VCC' } }, { id: 'w3', from: { nodeId: b, pinId: 'GND' }, to: { nodeId: k, pinId: 'GND' } } as never);
  }
  p.fileGroups[p.boards[0].activeFileGroupId!] = [{ name: 'sketch.ino', content: code }] as never;
  const e = new SimulationEngine(p);
  for (let i = 0; i < 30; i++) e.step(50);
  return { state: e.getPeripheralState(), serial: (e.getSerialLogs()[p.boards[0].id] ?? '').trim().split(/\r?\n/) };
};

describe('firmware-API parts: what reaches the part', () => {
  it('dht11: DHT library returns the part temperature and humidity in whole units', () => {
    const { serial } = go([['dht11', { temperatureC: 12.4, humidity: 33 }]], `#include <DHT.h>
DHT d(2, DHT11);
void setup(){ Serial.begin(9600); d.begin(); Serial.println(d.readTemperature()); Serial.println(d.readHumidity()); }
void loop(){}`, true);
    expect(serial.slice(0, 2)).toEqual(['12.00', '33.00']);
  });
  it('lcd-1602-parallel and lcd-2004-i2c: LiquidCrystal print lands at the cursor in each part buffer (16x2 and 20x4)', () => {
    const { state } = go([['lcd-1602-parallel', {}], ['lcd-2004-i2c', {}]], `#include <LiquidCrystal.h>
LiquidCrystal lcd(12,11,5,4,3,2);
void setup(){ lcd.begin(16,2); lcd.setCursor(1,1); lcd.print("AB"); }
void loop(){}`);
    expect(state.lcdLines['lcd-1602-parallel'].length).toBe(2);
    expect(state.lcdLines['lcd-1602-parallel'][1]).toBe(' AB'.padEnd(16, ' '));
    expect(state.lcdLines['lcd-2004-i2c'].length).toBe(4);
    expect(state.lcdLines['lcd-2004-i2c'][1]).toBe(' AB'.padEnd(20, ' '));
  });
  it('neopixel-ring-16 and neopixel-single: show() publishes the library pixels to every neopixel part', () => {
    const { state } = go([['neopixel-ring-16', {}], ['neopixel-single', {}]], `#include <Adafruit_NeoPixel.h>
Adafruit_NeoPixel px(16, 6, NEO_GRB + NEO_KHZ800);
void setup(){ px.begin(); px.setPixelColor(3, 1, 2, 3); px.show(); }
void loop(){}`);
    expect(state.neopixels['neopixel-ring-16'].length).toBe(16);
    expect(state.neopixels['neopixel-ring-16'][3]).toEqual([1, 2, 3]);
    expect(state.neopixels['neopixel-single'][3]).toEqual([1, 2, 3]); // no DIN wiring check
  });
  it('servo-mg996r: Servo.write sets the angle, clamped to 0..180', () => {
    const angle = (a: number) => go([['servo-mg996r', {}]], `#include <Servo.h>
Servo s;
void setup(){ s.attach(9); s.write(${a}); }
void loop(){}`).state.servoAngles['servo-mg996r'];
    // write(120) -> map() to 1780 us (integer truncation) -> back to degrees: 119.97 (hardware-like, not a 4 us quantisation effect)
    expect(angle(120)).toBeCloseTo(120, 1);
    expect([angle(300), angle(-5)]).toEqual([180, 0]);
  });
});

describe('parts with no firmware path are visual-only', () => {
  const kinds = ['ds18b20', 'ic-74hc165', 'oled-ssd1306-spi', 'epaper-ssd1680'];
  it.each(kinds)('%s is classified visual', (kind) => {
    const c = COMPONENT_CATALOG.find((p) => p.kind === kind)!;
    expect(partCoverage(c as never).level).toBe('visual');
  });
  it('ds18b20: OneWire / DallasTemperature read 0, the DHT library does not see the part (reads nan, the 31 set on it never arrives)', () => {
    const dallas = go([['ds18b20', { temperatureC: 31 }]], `#include <OneWire.h>
#include <DallasTemperature.h>
OneWire ow(2); DallasTemperature s(&ow);
void setup(){ Serial.begin(9600); s.begin(); s.requestTemperatures(); Serial.println(s.getTempCByIndex(0)); }
void loop(){}`);
    expect(dallas.serial[0]).toBe('0');
    const dht = go([['ds18b20', { temperatureC: 31 }]], `#include <DHT.h>
DHT d(2, DHT11);
void setup(){ Serial.begin(9600); d.begin(); Serial.println(d.readTemperature()); }
void loop(){}`);
    expect(dht.serial[0]).toBe('nan');
  });
  it('ic-74hc165: shiftIn returns 0 whatever the part holds', () => {
    expect(go([['ic-74hc165', {}]], `void setup(){ Serial.begin(9600); pinMode(2,INPUT); Serial.println(shiftIn(2,3,MSBFIRST)); }
void loop(){}`).serial[0]).toBe('0');
  });
  it('oled-ssd1306-spi: Adafruit_SSD1306 begin() on the SPI constructor returns false and nothing is drawn', () => {
    const { state, serial } = go([['oled-ssd1306-spi', {}]], `#include <Adafruit_SSD1306.h>
Adafruit_SSD1306 display(128, 64, &SPI, 9, 8, 10);
void setup(){ Serial.begin(9600); Serial.println(display.begin(SSD1306_SWITCHCAPVCC)); display.clearDisplay(); display.setCursor(0,0); display.print("HI"); display.display(); }
void loop(){}`);
    expect(serial[0]).toBe('0');
    expect(state.oledText['oled-ssd1306-spi'] ?? []).toEqual([]);
    expect(Object.keys(state.oledFrames)).toEqual([]);
  });
});
