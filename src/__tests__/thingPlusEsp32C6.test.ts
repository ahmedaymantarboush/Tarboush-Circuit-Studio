// SparkFun Thing Plus ESP32-C6 header, chip pins and sketch names against sources opened 2026-11-28:
//   https://raw.githubusercontent.com/sparkfun/SparkFun_Thing_Plus_ESP32_C6/main/Hardware/Thing_Plus_ESP32_C6.sch  (J1 THING_PLUS_LOGICAL: pad to signal, see the ledger entry)
//   https://raw.githubusercontent.com/sparkfun/SparkFun_Thing_Plus_ESP32_C6/main/Hardware/Thing_Plus_ESP32_C6.brd  (28 pads, the 12-pad header and the 16-pad header end on the same row)
//   https://raw.githubusercontent.com/espressif/arduino-esp32/master/variants/sparkfun_esp32c6_thing_plus/pins_arduino.h  (SS 5, MOSI 20, MISO 21, SCK 19, SDA 6, SCL 7, TX 16, RX 17, LED_BUILTIN 31 + 23)
// Conflict recorded: the core's SS (5) is the A5 pad; the pad the schematic calls !CS! is IO18 (the microSD chip select, pad GPIO0).
// UNVERIFIED: the strapping roles of IO4, IO5, IO8, IO9 and IO15, the WS2812 on IO23, the microSD, the charger and the fuel gauge are not modelled.
import { readFileSync } from 'fs';
import { describe, expect, it } from 'vitest';
import { MCU_CATALOG } from '../catalog/mcuCatalog';
import { SimulationEngine } from '../simulation/simulationEngine';

const def: any = MCU_CATALOG.find((b) => b.kind === 'thing-plus-esp32-c6')!;
const col = (s: 'left' | 'right') => def.pins.filter((p: any) => p.side === s).sort((a: any, b: any) => a.offset - b.offset);
const byId = (id: string) => def.pins.find((p: any) => p.id === id);
const wire = (id: string, a: [string, string], c: [string, string]) => ({ id, from: { nodeId: a[0], pinId: a[1] }, to: { nodeId: c[0], pinId: c[1] } });
const ledger = readFileSync(`${__dirname}/../../docs/ledgers/sources.json`, 'utf8');
const card = readFileSync(`${__dirname}/../../docs/validation/boards/thing-plus-esp32-c6.md`, 'utf8');
function run(code: string, comps: any[] = [], wires: any[] = []) {
  const e = new SimulationEngine({ format: 'tarboush-project', version: 1, exportedAt: '', name: 't', activeBoardId: 'b',
    boards: [{ id: 'b', boardKind: 'thing-plus-esp32-c6', x: 0, y: 0, activeFileGroupId: 'g', languageMode: 'arduino', serialBaudRate: 9600, libraries: [] }],
    fileGroups: { g: [{ name: 'main.ino', content: code }] }, components: comps, wires } as any);
  for (let i = 0; i < 25; i++) e.step(20);
  return { out: (Object.values(e.getSerialLogs() as Record<string, string>)[0] ?? '').split(/\r?\n/).filter(Boolean), e };
}

describe('Thing Plus ESP32-C6 header', () => {
  it('left header (16 pads): RESET, 3V3, LED_DO, GND, A0..A5, SCK, MOSI, MISO, RX, TX, IO9', () => {
    expect(col('left').map((p: any) => p.id)).toEqual(['RESET', '3V3', 'LED_DO', 'GND', 'A0', 'A1', 'A2', 'A3', 'A4', 'A5', 'SCK', 'MOSI', 'MISO', 'RX', 'TX', 'IO9']);
  });
  it('right header (12 pads): VBAT, EN, VBUS, IO18, IO22, IO11, IO10, IO8, IO23, IO15, SCL, SDA, four rows below the left top and ending on the same row', () => {
    const r = col('right'); const l = col('left');
    expect(r.map((p: any) => p.id)).toEqual(['VBAT', 'EN', 'VBUS', 'IO18', 'IO22', 'IO11', 'IO10', 'IO8', 'IO23', 'IO15', 'SCL', 'SDA']);
    expect(r[0].offset - l[0].offset).toBe(4 * 16);
    expect(r[r.length - 1].offset).toBe(l[l.length - 1].offset);
  });
  it('every I/O pad carries its chip GPIO number (schematic, the core agrees)', () => {
    const want: Record<string, number> = { A0: 0, A1: 1, A2: 2, A3: 3, A4: 4, A5: 5, SCK: 19, MOSI: 20, MISO: 21, RX: 17, TX: 16, IO9: 9,
      IO18: 18, IO22: 22, IO11: 11, IO10: 10, IO8: 8, IO23: 23, IO15: 15, SCL: 7, SDA: 6 };
    for (const [id, g] of Object.entries(want)) expect([id, byId(id).gpioNumber]).toEqual([id, g]);
    expect(def.pins.filter((p: any) => p.gpioNumber !== undefined).length).toBe(21);
  });
  it('ADC1 channels: A0..A5 are 0..5 and nothing else has one', () => {
    for (let n = 0; n < 6; n++) expect(byId(`A${n}`).adcChannel).toBe(n);
    expect(def.pins.filter((p: any) => p.adcChannel !== undefined).length).toBe(6);
  });
  it('pad types: SPI, UART0, I2C, power and ground; reset, enable and LED_DO are passive without a GPIO', () => {
    expect(['SCK', 'MOSI', 'MISO', 'RX', 'TX', 'SDA', 'SCL'].map((i) => byId(i).type)).toEqual(['spi_sck', 'spi_mosi', 'spi_miso', 'uart_rx', 'uart_tx', 'i2c_sda', 'i2c_scl']);
    expect(['3V3', 'VBAT', 'VBUS'].every((i) => byId(i).type === 'vcc')).toBe(true);
    expect(byId('GND').type).toBe('gnd');
    expect(['RESET', 'EN', 'LED_DO'].every((i) => byId(i).type === 'passive' && byId(i).gpioNumber === undefined)).toBe(true);
  });
  it('ESP32-C6 RISC-V at 160 MHz, 3.3 V, 16 MB flash, RGB LED data pin IO23', () => {
    expect([def.family, def.clockMhz, def.operatingVoltage, def.flashKb, def.builtInLedGpio, def.hasUsb, def.hasWifi, def.hasBle, def.fiveVoltTolerantDefault]).toEqual(['esp-riscv', 160, 3.3, 16384, 23, true, true, true, false]);
  });
});

describe('Thing Plus ESP32-C6 behaviour', () => {
  it('sketch names follow the core: SS 5, MOSI 20, MISO 21, SCK 19, SDA 6, SCL 7, LED_BUILTIN 54, A0 0, A5 5, A6 6', () => {
    const names = ['SS', 'MOSI', 'MISO', 'SCK', 'SDA', 'SCL', 'LED_BUILTIN', 'A0', 'A5', 'A6'];
    const { out } = run(`void setup(){ Serial.begin(9600); delay(30); ${names.map((n) => `Serial.println(${n});`).join(' ')} }\nvoid loop(){}`);
    expect(out.map(Number)).toEqual([5, 20, 21, 19, 6, 7, 54, 0, 5, 6]);
  });
  it('analogRead on a pot at A0 and A5 reads about half scale', () => {
    for (const [pad, n] of [['A0', 0], ['A5', 5]] as const) {
      const { out } = run(`void setup(){ Serial.begin(9600); delay(30); Serial.println(analogRead(${n})); }\nvoid loop(){}`,
        [{ id: 'pot', kind: 'potentiometer', x: 300, y: 0, props: { position: 0.5 } }],
        [wire('a', ['b', '3V3'], ['pot', 'VCC']), wire('c', ['b', 'GND'], ['pot', 'GND']), wire('d', ['b', pad], ['pot', 'SIG'])]);
      expect(Number(out[0]), pad).toBeGreaterThan(1800); expect(Number(out[0]), pad).toBeLessThan(2300);
    }
  });
  it('an I2C scan finds a DS3231 on SDA and SCL', () => {
    const r = run('#include <Wire.h>\nvoid setup() { Serial.begin(9600); Wire.begin(); for (int a = 1; a < 127; a++) { Wire.beginTransmission(a); if (Wire.endTransmission() == 0) { Serial.print("found 0x"); Serial.println(a, HEX); } } }\nvoid loop() {}',
      [{ id: 'dev', kind: 'ds3231-rtc', x: 300, y: 0 }, { id: 'v', kind: 'power-5v', x: 0, y: 300 }, { id: 'g', kind: 'power-gnd', x: 0, y: 340 }],
      [wire('w1', ['b', 'SDA'], ['dev', 'SDA']), wire('w2', ['b', 'SCL'], ['dev', 'SCL']), wire('w3', ['v', 'OUT'], ['dev', 'VCC']), wire('w4', ['g', 'GND'], ['dev', 'GND'])]);
    expect(r.out).toContain('found 0x68');
  });
});

describe('Thing Plus ESP32-C6 sources and card', () => {
  it('ledger has the schematic and board files (CC-BY-SA-4.0), the core variant (LGPL-2.1), the README and soc_caps, all reference only', () => {
    const entries = JSON.parse(ledger).entries as any[];
    const B = 'https://raw.githubusercontent.com/sparkfun/SparkFun_Thing_Plus_ESP32_C6/main/';
    const want: Record<string, string> = {
      [B + 'Hardware/Thing_Plus_ESP32_C6.sch']: 'CC-BY-SA-4.0',
      [B + 'Hardware/Thing_Plus_ESP32_C6.brd']: 'CC-BY-SA-4.0',
      [B + 'README.md']: 'no open grant found',
      'https://raw.githubusercontent.com/espressif/arduino-esp32/master/variants/sparkfun_esp32c6_thing_plus/pins_arduino.h': 'LGPL-2.1',
      'https://raw.githubusercontent.com/espressif/esp-idf/master/components/soc/esp32c6/include/soc/soc_caps.h': 'Apache-2.0 OR MIT',
    };
    for (const [u, lic] of Object.entries(want)) { const e = entries.find((x) => x.url === u); expect([u, e?.licence, e?.use, e?.allowedInRepo]).toEqual([u, lic, 'idea-reference-only', false]); }
  });
  it('card names the kind, the sources, the label, the SS conflict and the Windows/macOS limit', () => {
    expect(card).toContain('`thing-plus-esp32-c6`');
    expect(card).toContain('Thing_Plus_ESP32_C6.sch');
    expect(card).toContain('variants/sparkfun_esp32c6_thing_plus/pins_arduino.h');
    expect(card).toContain('`generic-model`');
    expect(card).toMatch(/SS is 5, which is the A5 pad/);
    expect(card).toMatch(/IO18 \(pad GPIO0, the microSD chip select\)/);
    expect(card).toMatch(/Windows and macOS are UNVERIFIED/);
  });
});
