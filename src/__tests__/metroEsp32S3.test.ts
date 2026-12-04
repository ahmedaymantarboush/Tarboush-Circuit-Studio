// Adafruit Metro ESP32-S3 header, GPIOs and sketch names against two sources opened 2026-11-28:
//   https://raw.githubusercontent.com/adafruit/Adafruit-Metro-ESP32-S3-PCB/main/Adafruit%20Metro%20ESP32-S3%20Pinout.pdf  (rendered and read; left header IOREF RST 3.3 VHIGH GND GND VIN, A0 GPIO14 A1 GPIO15 A2 GPIO16 A3 GPIO17 A4 GPIO18 A5 GPIO1;
//     right header SCL GPIO48, SDA GPIO47, AREF (3.3V), GND, D13 GPIO13 down to D2 GPIO2, RX/D0 GPIO41, TX/D1 GPIO40; ICSP MISO GPIO21 SCK GPIO39 MOSI GPIO42; SD_CS GPIO45; NEOPIXEL GPIO46)
//   https://raw.githubusercontent.com/espressif/arduino-esp32/master/variants/adafruit_metro_esp32s3/pins_arduino.h  (LED_BUILTIN 13, SDA 47, SCL 48, SS 45, MOSI 42, SCK 39, MISO 21, TX 40, RX 41, A0-A4 = 14-18, A5 = 1, A6 40, A7 41, A8-A19 = 2-13)
// Judgment: the pad AREF is wired to 3.3V in the drawing, so it is typed vcc. Catalog ADC convention for the S3 is adc = gpio - 1 (GPIO1-GPIO20).
// UNVERIFIED: the NeoPixel (GPIO46), BOOT (GPIO0), VBAT, JTAG and the microSD data lines are not modelled; the A6 and A7 names (40, 41) are not ADC pins on the S3, so analogRead(A6) is not an analog input.
import { readFileSync } from 'fs';
import { describe, expect, it } from 'vitest';
import { MCU_CATALOG } from '../catalog/mcuCatalog';
import { SimulationEngine } from '../simulation/simulationEngine';

const def: any = MCU_CATALOG.find((b) => b.kind === 'metro-esp32-s3')!;
const col = (s: 'left' | 'right') => def.pins.filter((p: any) => p.side === s).sort((a: any, b: any) => a.offset - b.offset);
const byId = (id: string) => def.pins.find((p: any) => p.id === id);
const wire = (id: string, a: [string, string], c: [string, string]) => ({ id, from: { nodeId: a[0], pinId: a[1] }, to: { nodeId: c[0], pinId: c[1] } });
const ledger = readFileSync(`${__dirname}/../../docs/ledgers/sources.json`, 'utf8');
const card = readFileSync(`${__dirname}/../../docs/validation/boards/metro-esp32-s3.md`, 'utf8');
function run(code: string, comps: any[] = [], wires: any[] = []) {
  const e = new SimulationEngine({ format: 'tarboush-project', version: 1, exportedAt: '', name: 't', activeBoardId: 'b',
    boards: [{ id: 'b', boardKind: 'metro-esp32-s3', x: 0, y: 0, activeFileGroupId: 'g', languageMode: 'arduino', serialBaudRate: 9600, libraries: [] }],
    fileGroups: { g: [{ name: 'main.ino', content: code }] }, components: comps, wires } as any);
  for (let i = 0; i < 25; i++) e.step(20);
  const notices = (e.getProtocolEvents() as any[]).filter((x) => x.bus === 'Sim').map((x) => String(x.summary));
  return { out: (Object.values(e.getSerialLogs() as Record<string, string>)[0] ?? '').split(/\r?\n/).filter(Boolean), notices, e };
}
const pot = (sig: string) => ({ comps: [{ id: 'pot', kind: 'potentiometer', x: 300, y: 0, props: { position: 0.5 } }],
  wires: [wire('a', ['b', '3V3'], ['pot', 'VCC']), wire('c', ['b', 'GND'], ['pot', 'GND']), wire('d', ['b', sig], ['pot', 'SIG'])] });

describe('Metro ESP32-S3 header', () => {
  it('left header: IOREF, RESET, 3V3, VHIGH, GND, GND2, VIN, A0..A5, then MISO, SCK, MOSI, SD_CS', () => {
    expect(col('left').map((p: any) => p.id)).toEqual(['IOREF', 'RESET', '3V3', 'VHIGH', 'GND', 'GND2', 'VIN', 'A0', 'A1', 'A2', 'A3', 'A4', 'A5', 'MISO', 'SCK', 'MOSI', 'SD_CS']);
  });
  it('right header: SCL, SDA, AREF, GND3, D13 down to D2, D0 (RX), D1 (TX)', () => {
    expect(col('right').map((p: any) => p.id)).toEqual(['SCL', 'SDA', 'AREF', 'GND3', 'D13', 'D12', 'D11', 'D10', 'D9', 'D8', 'D7', 'D6', 'D5', 'D4', 'D3', 'D2', 'D0', 'D1']);
  });
  it('every pad carries the GPIO the pinout and the core agree on', () => {
    const want: Record<string, number> = { A0: 14, A1: 15, A2: 16, A3: 17, A4: 18, A5: 1, MISO: 21, SCK: 39, MOSI: 42, SD_CS: 45, SCL: 48, SDA: 47, D13: 13, D12: 12, D11: 11, D10: 10, D9: 9, D8: 8, D7: 7, D6: 6, D5: 5, D4: 4, D3: 3, D2: 2, D0: 41, D1: 40 };
    for (const [id, g] of Object.entries(want)) expect(byId(id).gpioNumber, id).toBe(g);
    expect(['IOREF', 'RESET', '3V3', 'VHIGH', 'GND', 'GND2', 'GND3', 'VIN', 'AREF'].every((i) => byId(i).gpioNumber === undefined)).toBe(true);
  });
  it('ADC channels follow gpio - 1 for GPIO1 to GPIO13 and nothing else has one', () => {
    for (const p of def.pins) {
      if (p.gpioNumber !== undefined && p.gpioNumber >= 1 && p.gpioNumber <= 20) expect(p.adcChannel, p.id).toBe(p.gpioNumber - 1);
      else expect(p.adcChannel, p.id).toBeUndefined();
    }
  });
  it('pad types: bus pads keep their role, analog and digital pads, power pads', () => {
    expect(['SCL', 'SDA', 'MISO', 'SCK', 'MOSI', 'SD_CS', 'D0', 'D1'].map((i) => byId(i).type)).toEqual(['i2c_scl', 'i2c_sda', 'spi_miso', 'spi_sck', 'spi_mosi', 'spi_cs', 'uart_rx', 'uart_tx']);
    expect(['A0', 'A5', 'D2', 'D13'].map((i) => byId(i).type)).toEqual(['adc', 'adc', 'adc', 'adc']);
    expect(['IOREF', '3V3', 'VHIGH', 'VIN', 'AREF'].every((i) => byId(i).type === 'vcc')).toBe(true);
    expect(['GND', 'GND2', 'GND3'].every((i) => byId(i).type === 'gnd')).toBe(true);
  });
  it('ESP32-S3 at its default 240 MHz (the engine rate), 3.3 V, 16 MB flash, LED on GPIO13, Wi-Fi and BLE', () => {
    expect([def.family, def.clockMhz, def.operatingVoltage, def.flashKb, def.builtInLedGpio, def.hasWifi, def.hasBle]).toEqual(['esp-xtensa', 240, 3.3, 16384, 13, true, true]);
  });
});

describe('Metro ESP32-S3 behaviour', () => {
  it('sketch names follow the core: SS 45, MOSI 42, MISO 21, SCK 39, SDA 47, SCL 48, TX 40, RX 41, LED_BUILTIN 13, A0 14, A5 1, A6 40, A7 41, A8 2, A19 13', () => {
    const names = ['SS', 'MOSI', 'MISO', 'SCK', 'SDA', 'SCL', 'TX', 'RX', 'LED_BUILTIN', 'A0', 'A5', 'A6', 'A7', 'A8', 'A19'];
    const { out } = run(`void setup(){ Serial.begin(9600); delay(30); ${names.map((n) => `Serial.println(${n});`).join(' ')} }\nvoid loop(){}`);
    expect(out.map(Number)).toEqual([45, 42, 21, 39, 47, 48, 40, 41, 13, 14, 1, 40, 41, 2, 13]);
  });
  it('analogRead of a pot on A0 (GPIO14, ADC2) and on A5 (GPIO1, ADC1) reads about half scale', () => {
    for (const [pad, n] of [['A0', 14], ['A5', 1]] as const) {
      const p = pot(pad);
      const { out } = run(`void setup(){ Serial.begin(9600); delay(30); Serial.println(analogRead(${n})); }\nvoid loop(){}`, p.comps, p.wires);
      expect(Number(out[0]), pad).toBeGreaterThan(1900); expect(Number(out[0]), pad).toBeLessThan(2200);
    }
  });
  it('an LED on D13 follows digitalWrite(LED_BUILTIN) numbers (13 is D13)', () => {
    const { out } = run('void setup(){ Serial.begin(9600); pinMode(13, OUTPUT); digitalWrite(13, HIGH); Serial.println(digitalRead(13)); }\nvoid loop(){}');
    expect(out[0]).toBe('1');
  });
});

describe('Metro ESP32-S3 sources and card', () => {
  it('ledger has the PDF (CC BY-SA 3.0, reference only) and the core variant file (LGPL-2.1, reference only)', () => {
    const entries = JSON.parse(ledger).entries as any[];
    const pdf = entries.find((e) => e.url === 'https://raw.githubusercontent.com/adafruit/Adafruit-Metro-ESP32-S3-PCB/main/Adafruit%20Metro%20ESP32-S3%20Pinout.pdf');
    const core = entries.find((e) => e.url === 'https://raw.githubusercontent.com/espressif/arduino-esp32/master/variants/adafruit_metro_esp32s3/pins_arduino.h');
    expect([pdf?.licence, pdf?.use, pdf?.allowedInRepo]).toEqual(['CC-BY-SA 3.0', 'idea-reference-only', false]);
    expect([core?.licence, core?.use, core?.allowedInRepo]).toEqual(['LGPL-2.1', 'idea-reference-only', false]);
  });
  it('card names the kind, both sources, the accuracy label and the Windows/macOS limit', () => {
    expect(card).toContain('`metro-esp32-s3`');
    expect(card).toContain('Adafruit Metro ESP32-S3 Pinout.pdf');
    expect(card).toContain('variants/adafruit_metro_esp32s3/pins_arduino.h');
    expect(card).toContain('`generic-model`');
    expect(card).toMatch(/Windows and macOS are UNVERIFIED/);
  });
});
