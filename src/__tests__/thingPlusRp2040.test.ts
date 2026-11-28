// SparkFun Thing Plus RP2040 header, GPIOs and sketch names against sources opened 2026-11-28:
//   https://raw.githubusercontent.com/sparkfun/SparkFun_Thing_Plus-RP2040/main/Hardware/RP2040_Thing_Plus.sch  (J7 CONN_16: 1 RESET, 2 3.3V, 3 AVDD, 4 GND, 5-8 ADC0-ADC3, 9 and 10 no net, 11 SPI0_SCK, 12 SPI0_COPI, 13 SPI0_CIPO, 14 UART0_RX, 15 UART0_TX, 16 WS2812_DO;
//     J8 CONN_12: 1 V_BATT, 2 EN, 3 V_USB, 4-10 GPIO16-GPIO22, 11 I2C1_SCL/GPIO23, 12 I2C1_SDA; U5 pins: GPIO0 UART0_TX, GPIO1 UART0_RX, GPIO2 SPI0_SCK, GPIO3 SPI0_COPI, GPIO4 SPI0_CIPO, GPIO6 I2C1_SDA, GPIO7 I2C1_SCL/GPIO23, GPIO25 LED_BUILTIN)
//   https://raw.githubusercontent.com/sparkfun/SparkFun_Thing_Plus-RP2040/main/Hardware/RP2040_Thing_Plus.brd  (J7 pad 1 at y 13.97 mm, J8 pad 1 at y 24.13 mm: the right header starts four rows lower)
//   https://raw.githubusercontent.com/earlephilhower/arduino-pico/master/variants/sparkfun_thingplusrp2040/pins_arduino.h  (PIN_LED 25, SPI0 MISO 4 MOSI 3 SCK 2 SS 31, Wire0 SDA 16 SCL 17, Wire1 SDA 6 SCL 7)
// Conflict recorded: the header pads labelled I2C1 (GPIO7 SCL, GPIO6 SDA, also the Qwiic pair) are the core's Wire1; the core's Wire and the names SDA and SCL are GPIO16 and GPIO17.
// UNVERIFIED: the two unconnected pads (the Eagle files are version v10, 2021), the NeoPixel (GPIO8), BATT_ALERT (GPIO24), the microSD and flash lines, and the fuel gauge are not modelled.
import { readFileSync } from 'fs';
import { describe, expect, it } from 'vitest';
import { MCU_CATALOG } from '../catalog/mcuCatalog';
import { SimulationEngine } from '../simulation/simulationEngine';

const def: any = MCU_CATALOG.find((b) => b.kind === 'thing-plus-rp2040')!;
const col = (s: 'left' | 'right') => def.pins.filter((p: any) => p.side === s).sort((a: any, b: any) => a.offset - b.offset);
const byId = (id: string) => def.pins.find((p: any) => p.id === id);
const wire = (id: string, a: [string, string], c: [string, string]) => ({ id, from: { nodeId: a[0], pinId: a[1] }, to: { nodeId: c[0], pinId: c[1] } });
const ledger = readFileSync(`${__dirname}/../../docs/ledgers/sources.json`, 'utf8');
const card = readFileSync(`${__dirname}/../../docs/validation/boards/thing-plus-rp2040.md`, 'utf8');
function run(code: string, comps: any[] = [], wires: any[] = []) {
  const e = new SimulationEngine({ format: 'tarboush-project', version: 1, exportedAt: '', name: 't', activeBoardId: 'b',
    boards: [{ id: 'b', boardKind: 'thing-plus-rp2040', x: 0, y: 0, activeFileGroupId: 'g', languageMode: 'arduino', serialBaudRate: 9600, libraries: [] }],
    fileGroups: { g: [{ name: 'main.ino', content: code }] }, components: comps, wires } as any);
  for (let i = 0; i < 25; i++) e.step(20);
  return { out: (Object.values(e.getSerialLogs() as Record<string, string>)[0] ?? '').split(/\r?\n/).filter(Boolean), e };
}

describe('Thing Plus RP2040 header', () => {
  it('left header (J7, 16 pads): RESET, 3V3, AVDD, GND, A0..A3, NC1, NC2, SCK, MOSI, MISO, RX, TX, WS2812_DO', () => {
    expect(col('left').map((p: any) => p.id)).toEqual(['RESET', '3V3', 'AVDD', 'GND', 'A0', 'A1', 'A2', 'A3', 'NC1', 'NC2', 'SCK', 'MOSI', 'MISO', 'RX', 'TX', 'WS2812_DO']);
  });
  it('right header (J8, 12 pads): VBAT, EN, VBUS, D16..D22, SCL1, SDA1, starting four rows below the left header and ending on the same row', () => {
    const r = col('right'); const l = col('left');
    expect(r.map((p: any) => p.id)).toEqual(['VBAT', 'EN', 'VBUS', 'D16', 'D17', 'D18', 'D19', 'D20', 'D21', 'D22', 'SCL1', 'SDA1']);
    expect(r[0].offset - l[0].offset).toBe(4 * 16);
    expect(r[r.length - 1].offset).toBe(l[l.length - 1].offset);
  });
  it('every I/O pad carries its GPIO (RP2040 pins from the schematic, the core agrees)', () => {
    const want: Record<string, number> = { A0: 26, A1: 27, A2: 28, A3: 29, SCK: 2, MOSI: 3, MISO: 4, RX: 1, TX: 0, D16: 16, D17: 17, D18: 18, D19: 19, D20: 20, D21: 21, D22: 22, SCL1: 7, SDA1: 6 };
    for (const [id, g] of Object.entries(want)) expect([id, byId(id).gpioNumber]).toEqual([id, g]);
    expect(def.pins.filter((p: any) => p.gpioNumber !== undefined).length).toBe(18);
  });
  it('ADC channels: A0..A3 are 0..3 and nothing else has one', () => {
    for (let n = 0; n < 4; n++) expect(byId(`A${n}`).adcChannel).toBe(n);
    expect(def.pins.filter((p: any) => p.adcChannel !== undefined).length).toBe(4);
  });
  it('pad types: SPI0, UART0, the core Wire pair D16 and D17, power and ground', () => {
    expect(['SCK', 'MOSI', 'MISO', 'RX', 'TX', 'D16', 'D17'].map((i) => byId(i).type)).toEqual(['spi_sck', 'spi_mosi', 'spi_miso', 'uart_rx', 'uart_tx', 'i2c_sda', 'i2c_scl']);
    expect(['3V3', 'VBAT', 'VBUS'].every((i) => byId(i).type === 'vcc')).toBe(true);
    expect(byId('GND').type).toBe('gnd');
    expect(['RESET', 'AVDD', 'EN', 'NC1', 'NC2', 'WS2812_DO'].every((i) => byId(i).type === 'passive' && byId(i).gpioNumber === undefined)).toBe(true);
  });
  it('RP2040 at 133 MHz, 3.3 V, 16 MB flash, LED on GPIO25', () => {
    expect([def.clockMhz, def.operatingVoltage, def.flashKb, def.builtInLedGpio, def.hasUsb]).toEqual([133, 3.3, 16384, 25, true]);
  });
});

describe('Thing Plus RP2040 behaviour', () => {
  it('sketch names follow the core: SS 31, MOSI 3, MISO 4, SCK 2, SDA 16, SCL 17, LED_BUILTIN 25, A0 26, A3 29', () => {
    const names = ['SS', 'MOSI', 'MISO', 'SCK', 'SDA', 'SCL', 'LED_BUILTIN', 'A0', 'A3'];
    const { out } = run(`void setup(){ Serial.begin(9600); delay(30); ${names.map((n) => `Serial.println(${n});`).join(' ')} }\nvoid loop(){}`);
    expect(out.map(Number)).toEqual([31, 3, 4, 2, 16, 17, 25, 26, 29]);
  });
  it('analogRead(A0), analogRead(26) and analogRead(29) read the pot on the pad (12-bit chip, 10-bit read by default)', () => {
    for (const [pad, n] of [['A0', 26], ['A3', 29]] as const) {
      const { out } = run(`void setup(){ Serial.begin(9600); delay(30); Serial.println(analogRead(${n})); }\nvoid loop(){}`,
        [{ id: 'pot', kind: 'potentiometer', x: 300, y: 0, props: { position: 0.5 } }],
        [wire('a', ['b', '3V3'], ['pot', 'VCC']), wire('c', ['b', 'GND'], ['pot', 'GND']), wire('d', ['b', pad], ['pot', 'SIG'])]);
      expect(Number(out[0]), pad).toBeGreaterThan(470); expect(Number(out[0]), pad).toBeLessThan(550);
    }
  });
  it('an I2C scan finds a DS3231 on D16 (SDA) and D17 (SCL), the core Wire pins', () => {
    const r = run('#include <Wire.h>\nvoid setup() { Serial.begin(9600); Wire.begin(); for (int a = 1; a < 127; a++) { Wire.beginTransmission(a); if (Wire.endTransmission() == 0) { Serial.print("found 0x"); Serial.println(a, HEX); } } }\nvoid loop() {}',
      [{ id: 'dev', kind: 'ds3231-rtc', x: 300, y: 0 }, { id: 'v', kind: 'power-5v', x: 0, y: 300 }, { id: 'g', kind: 'power-gnd', x: 0, y: 340 }],
      [wire('w1', ['b', 'D16'], ['dev', 'SDA']), wire('w2', ['b', 'D17'], ['dev', 'SCL']), wire('w3', ['v', 'OUT'], ['dev', 'VCC']), wire('w4', ['g', 'GND'], ['dev', 'GND'])]);
    expect(r.out).toContain('found 0x68');
  });
  it('round() compiles like the other arduino-pico boards', () => {
    const { out } = run('void setup(){ Serial.begin(9600); Serial.println(round(2.5)); }\nvoid loop(){}');
    expect(out[0]).toBe('3.00');
  });
});

describe('Thing Plus RP2040 sources and card', () => {
  it('ledger has the schematic and board files (CC-BY-SA-4.0) and the core variant file (LGPL-2.1), all reference only', () => {
    const entries = JSON.parse(ledger).entries as any[];
    const want: Record<string, string> = {
      'https://raw.githubusercontent.com/sparkfun/SparkFun_Thing_Plus-RP2040/main/Hardware/RP2040_Thing_Plus.sch': 'CC-BY-SA-4.0',
      'https://raw.githubusercontent.com/sparkfun/SparkFun_Thing_Plus-RP2040/main/Hardware/RP2040_Thing_Plus.brd': 'CC-BY-SA-4.0',
      'https://raw.githubusercontent.com/earlephilhower/arduino-pico/master/variants/sparkfun_thingplusrp2040/pins_arduino.h': 'LGPL-2.1',
    };
    for (const [u, lic] of Object.entries(want)) { const e = entries.find((x) => x.url === u); expect([u, e?.licence, e?.use, e?.allowedInRepo]).toEqual([u, lic, 'idea-reference-only', false]); }
  });
  it('card names the kind, the sources, the label, the Wire conflict and the Windows/macOS limit', () => {
    expect(card).toContain('`thing-plus-rp2040`');
    expect(card).toContain('RP2040_Thing_Plus.sch');
    expect(card).toContain('variants/sparkfun_thingplusrp2040/pins_arduino.h');
    expect(card).toContain('`generic-model`');
    expect(card).toContain('Wire1');
    expect(card).toMatch(/Windows and macOS are UNVERIFIED/);
  });
});
