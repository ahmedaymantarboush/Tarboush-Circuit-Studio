// Adafruit Feather M0 Express (feather-m0) against Adafruit's own pinout diagram, the Adafruit SAMD core and the CircuitPython board
// definition, all opened 2026-11-27 (every one is listed in docs/ledgers/sources.json):
//   https://raw.githubusercontent.com/adafruit/Adafruit-Feather-M0-Express-PCB/master/Adafruit%20Feather%20M0%20Express%20pinout.pdf
//     Licence: license.txt in that repo is the Creative Commons Attribution-ShareAlike 3.0 Unported legal code, and the README says
//     "Creative Commons Attribution/Share-Alike"; read as an image at 300 dpi and as text, idea-reference only, nothing copied.
//     Left header, 16 pads top to bottom: RST, 3V, AREF, GND, A0, A1, A2, A3, A4, A5, SCK, MOSI, MISO, RX, TX, GND.
//     Right header, 12 pads and starting four rows lower than the left top: VBAT, EN, VBUS, D13, D12, D11, D10, D9, D6, D5, SCL, SDA.
//     Port line and number for each pad, from the diagram: AREF PA03 (41/A12), A0 PA02 (14/A0, AIN0), A1 PB08 (15/A1, AIN2),
//     A2 PB09 (16/A2, AIN3), A3 PA04 (17/A3, AIN4), A4 PA05 (18/A4, AIN5), A5 PB02 (19/A5, AIN10), SCK PB11 (30), MOSI PB10 (29),
//     MISO PA12 (28), RX PA11 (0/A10), TX PA10 (1/A11), D13 PA17 (13), D12 PA19 (12), D11 PA16 (11), D10 PA18 (10),
//     D9 PA07 (9/A7, AIN7), D6 PA20 (6), D5 PA15 (5), SCL PA23 (27), SDA PA22 (26). The bottom edge also has a GND pad and a 3.3V pad,
//     and the D8/A6 pad (PA06, AIN6) carries the NeoPixel data line and is not on either header.
//   https://raw.githubusercontent.com/adafruit/ArduinoCore-samd/master/variants/feather_m0/variant.h and variant.cpp
//     (LGPL-2.1 file headers, idea-reference only): PIN_A0 14 .. PIN_A5 19, PIN_A6 44, PIN_A7 45, PIN_WIRE_SDA 20 / SCL 21,
//     PIN_SPI_MISO 22 / MOSI 23 / SCK 24, PIN_SERIAL1_RX 0 / TX 1, PIN_SERIAL_RX 31 / TX 30, LED_BUILTIN 13 (PA17),
//     PIN_LED_RXL 25, PIN_LED_TXL 26, PIN_ATN 38, PIN_DAC0 14. g_APinDescription: 0 PA11, 1 PA10, 2 PA14, 3 PA09, 4 PA08, 5 PA15,
//     6 PA20, 7 PA21, 8 PA06, 9 PA07, 10 PA18, 11 PA16, 12 PA19, 13 PA17, 14 PA02 (channel 0), 15 PB08 (2), 16 PB09 (3),
//     17 PA04 (4), 18 PA05 (5), 19 PB02 (10), 20 PA22 SDA, 21 PA23 SCL, 22 PA12 MISO, 23 PB10 MOSI, 24 PB11 SCK, 25 PB03 (RX LED),
//     26 PA27 (TX LED), 42 AREF PA03, 43 A0 as the DAC output, 44 PA06 (channel 6, "A6 ... same as D8") and 45 PA07 (channel 7, "A7 ... same as D9").
//   https://raw.githubusercontent.com/adafruit/ArduinoCore-samd/master/cores/arduino/wiring_analog.c (LGPL-2.1, idea-reference only):
//     'static int _readResolution = 10' (10-bit reads by default from the 12-bit ADC), and analogRead() remaps its argument with
//     'if (pin == 6) pin = PIN_A6; else if (pin == 7) pin = PIN_A7; else if (pin <= 5) pin += A0;' — so analogRead(0..5) reads A0..A5,
//     analogRead(6) reads A6 (the D8 pad) and analogRead(7) reads A7 (the D9 pad), while a pin number of 8 or more is used as it is.
//   https://raw.githubusercontent.com/adafruit/circuitpython/main/ports/atmel-samd/boards/feather_m0_express/pins.c (MIT, read as text):
//     A0 PA02, A1 PB08, A2 PB09, A3 PA04, A4 PA05, A5 PB02, SCK PB11, MOSI PB10, MISO PA12, D0/RX PA11, D1/TX PA10, SDA PA22,
//     SCL PA23, D5 PA15, D6 PA20, D9 PA07 (also the battery monitor), D10 PA18, D11 PA16, D12 PA19, LED/D13 PA17, NEOPIXEL PA06.
//   Microchip SAM D21/DA1 family datasheet DS40001882H (proprietary-own): Cortex-M0+ at up to 48 MHz, up to 256 KB flash,
//     32 KB SRAM, one 12-bit ADC, one 10-bit DAC.
// Judgment calls recorded in the card: the bottom-edge GND and 3.3V pads are not side-header pads, so they are not modelled; A6 is the
// D8 pad behind the NeoPixel data line, so analogRead(6) has no header pad to read; D9 carries A7 in its label and is ADC channel 7;
// the diagram's "USB" pad is the VBUS pad; the SWD pads, the SPI flash chip and the charge LED are not modelled.
// UNVERIFIED: the current limits of the header pins and the exact charge/indicator LED wiring.
import { readFileSync } from 'fs';
import { describe, expect, it } from 'vitest';
import { MCU_CATALOG } from '../catalog/mcuCatalog';
import { SimulationEngine } from '../simulation/simulationEngine';

const b = MCU_CATALOG.find((x) => x.kind === 'feather-m0')!;
const col = (side: 'left' | 'right') => b.pins.filter((p) => p.side === side).sort((a, c) => a.offset - c.offset);
const id = (i: string) => b.pins.find((p) => p.id === i)!;
const wire = (w: string, a: [string, string], c: [string, string]) => ({ id: w, from: { nodeId: a[0], pinId: a[1] }, to: { nodeId: c[0], pinId: c[1] } });
const ledger = readFileSync(`${__dirname}/../../docs/ledgers/sources.json`, 'utf8');
const card = readFileSync(`${__dirname}/../../docs/validation/boards/feather-m0.md`, 'utf8');

function run(code: string, comps: any[] = [], wires: any[] = []) {
  const e = new SimulationEngine({ format: 'tarboush-project', version: 1, exportedAt: '', name: 't', activeBoardId: 'b',
    boards: [{ id: 'b', boardKind: 'feather-m0', x: 0, y: 0, activeFileGroupId: 'g', languageMode: 'arduino', serialBaudRate: 9600, libraries: [] }],
    fileGroups: { g: [{ name: 'main.ino', content: code }] }, components: comps, wires } as any);
  for (let i = 0; i < 25; i++) e.step(20);
  return { out: Object.values(e.getSerialLogs() as Record<string, string>)[0] ?? '', e };
}

describe('Feather M0 Express: the 28 header pads against the Adafruit pinout diagram', () => {
  it('left column is RST to the second GND', () => {
    expect(col('left').map((p) => p.id)).toEqual(['RST', '3V3', 'AREF', 'GND', 'A0', 'A1', 'A2', 'A3', 'A4', 'A5', 'SCK', 'MOSI', 'MISO', 'RX', 'TX', 'GND2']);
  });
  it('right column is VBAT to SDA, with no GND pad', () => {
    expect(col('right').map((p) => p.id)).toEqual(['VBAT', 'EN', 'VBUS', 'D13', 'D12', 'D11', 'D10', 'D9', 'D6', 'D5', 'SCL', 'SDA']);
    expect(col('right').some((p) => p.type === 'gnd')).toBe(false);
  });
  it('28 pads, and the right header starts four rows lower than the left top', () => {
    expect(b.pins).toHaveLength(28);
    expect(col('right')[0].offset - col('left')[0].offset).toBe(4 * 16);
    expect(col('left')[1].offset - col('left')[0].offset).toBe(16);
    // The board height covers the lower column: the right header ends at 100 + 11 * 16 = 276, the left at 36 + 15 * 16 = 276, plus 24.
    expect(b.height).toBe(300);
  });
  it('power and control pads carry the diagram types, and AREF names its port pin with no Arduino number', () => {
    expect([id('RST').type, id('3V3').type, id('AREF').type, id('GND').type, id('GND2').type]).toEqual(['passive', 'vcc', 'passive', 'gnd', 'gnd']);
    // variant.cpp puts AREF at index 42 while the diagram prints "41/A12", so the pad carries PA03 and no number.
    expect(id('AREF').label).toBe('AREF/PA03');
    expect(id('AREF').gpioNumber).toBeUndefined();
    expect([id('VBAT').type, id('EN').type, id('VBUS').type]).toEqual(['vcc', 'passive', 'vcc']);
    expect(b.pins.filter((p) => p.type === 'gnd')).toHaveLength(2);
  });
  it('A0 to A5 are Arduino 14 to 19 with the channels the diagram prints (0, 2, 3, 4, 5, 10)', () => {
    expect(['A0', 'A1', 'A2', 'A3', 'A4', 'A5'].map((i) => id(i).gpioNumber)).toEqual([14, 15, 16, 17, 18, 19]);
    expect(['A0', 'A1', 'A2', 'A3', 'A4', 'A5'].map((i) => id(i).adcChannel)).toEqual([0, 2, 3, 4, 5, 10]);
    expect(['A0', 'A1', 'A2', 'A3', 'A4', 'A5'].every((i) => id(i).type === 'adc')).toBe(true);
  });
  it('SPI, UART and I2C pads use the core numbering, not the numbers the diagram prints', () => {
    // variant.h: PIN_SPI_MISO 22, PIN_SPI_MOSI 23, PIN_SPI_SCK 24, PIN_WIRE_SDA 20, PIN_WIRE_SCL 21. The diagram prints 28/29/30 and 26/27.
    expect([id('SCK').gpioNumber, id('MOSI').gpioNumber, id('MISO').gpioNumber]).toEqual([24, 23, 22]);
    expect([id('SCK').type, id('MOSI').type, id('MISO').type]).toEqual(['spi_sck', 'spi_mosi', 'spi_miso']);
    expect([id('RX').gpioNumber, id('TX').gpioNumber, id('RX').type, id('TX').type]).toEqual([0, 1, 'uart_rx', 'uart_tx']);
    expect([id('SDA').gpioNumber, id('SCL').gpioNumber, id('SDA').type, id('SCL').type]).toEqual([20, 21, 'i2c_sda', 'i2c_scl']);
    // The diagram's numbers would address other pads in the core's table, so they must not appear as pin numbers anywhere.
    const numbers = b.pins.map((p) => p.gpioNumber).filter((n) => n !== undefined);
    expect(numbers).not.toContain(30);
    expect(numbers).not.toContain(29);
    expect(numbers).not.toContain(28);
    expect(numbers).not.toContain(27);
    expect(numbers).not.toContain(26);
  });
  it('the digital pads are D5 to D13 with the numbers on the diagram, and D9 carries A7', () => {
    expect(['D13', 'D12', 'D11', 'D10', 'D9', 'D6', 'D5'].map((i) => id(i).gpioNumber)).toEqual([13, 12, 11, 10, 9, 6, 5]);
    expect(id('D9').label).toContain('A7');
    expect(id('D9').adcChannel).toBe(7);
    expect(['D13', 'D12', 'D11', 'D10', 'D9', 'D6', 'D5'].every((i) => id(i).type === 'gpio')).toBe(true);
  });
  it('board facts: 48 MHz, 256 KB flash, 32 KB SRAM, LED on D13, 3.3 V and not 5 V tolerant', () => {
    expect([b.clockMhz, b.flashKb, b.ramKb]).toEqual([48, 256, 32]);
    expect(b.builtInLedGpio).toBe(13);
    expect(b.operatingVoltage).toBe(3.3);
    expect(b.fiveVoltTolerantDefault).toBe(false);
    expect(b.pins.some((p) => p.fiveVoltTolerant === true)).toBe(false);
  });
});

describe('Feather M0 Express: analogRead follows the Adafruit SAMD core', () => {
  const pot = () => ({ id: 'pot', kind: 'potentiometer', x: 300, y: 0, props: { position: 0.5 } });
  const potWires = (pin: string) => [wire('a', ['b', '3V3'], ['pot', 'VCC']), wire('c', ['b', 'GND'], ['pot', 'GND']), wire('d', ['b', pin], ['pot', 'SIG'])];
  const value = (out: string) => Number(out.split(/\r?\n/).filter(Boolean)[0]);

  it('analogRead(0) reads A0 and returns 10 bits by default', () => {
    const { out } = run('void setup(){ Serial.begin(9600); delay(30); Serial.println(analogRead(0)); }\nvoid loop(){}', [pot()], potWires('A0'));
    const v = value(out);
    expect(v).toBeGreaterThan(470); expect(v).toBeLessThan(550);
  });
  it('analogRead(7) is A7, which is the D9 pad', () => {
    const { out } = run('void setup(){ Serial.begin(9600); delay(30); Serial.println(analogRead(7)); }\nvoid loop(){}', [pot()], potWires('D9'));
    const v = value(out);
    expect(v).toBeGreaterThan(470); expect(v).toBeLessThan(550);
  });
  it('analogRead(9) reads the D9 pad itself (its variant entry carries ADC channel 7)', () => {
    const { out } = run('void setup(){ Serial.begin(9600); delay(30); Serial.println(analogRead(9)); }\nvoid loop(){}', [pot()], potWires('D9'));
    const v = value(out);
    expect(v).toBeGreaterThan(470); expect(v).toBeLessThan(550);
  });
  it('A6 and A7 exist as constants (44 and 45), and A6 is the D8 pad so it reads nothing', () => {
    const { out } = run('void setup(){ Serial.begin(9600); delay(30); Serial.println(A6); Serial.println(A7); Serial.println(analogRead(A7)); Serial.println(analogRead(A6)); }\nvoid loop(){}', [pot()], potWires('D9'));
    const lines = out.trim().split(/\r?\n/);
    expect(lines[0]).toBe('44');
    expect(lines[1]).toBe('45');
    expect(Number(lines[2])).toBeGreaterThan(470);
    expect(Number(lines[2])).toBeLessThan(550);
    expect(lines[3]).toBe('0');
  });
  it('analogReadResolution(12) gives the 12 bits of the SAMD21 ADC', () => {
    const { out } = run('void setup(){ Serial.begin(9600); delay(30); analogReadResolution(12); Serial.println(analogRead(A1)); }\nvoid loop(){}', [pot()], potWires('A1'));
    const v = value(out);
    expect(v).toBeGreaterThan(1900); expect(v).toBeLessThan(2200);
  });
  it('LED_BUILTIN is D13 and drives the on-board LED', () => {
    const { out } = run('void setup(){ Serial.begin(9600); pinMode(LED_BUILTIN, OUTPUT); digitalWrite(LED_BUILTIN, HIGH); Serial.println(digitalRead(LED_BUILTIN)); Serial.println(LED_BUILTIN); }\nvoid loop(){}');
    expect(out.trim().split(/\r?\n/)).toEqual(['1', '13']);
  });
});

describe('Feather M0 Express: card and ledger', () => {
  it('the card records the 28 pads, the four-row offset and the licence of the pinout', () => {
    expect(card).toContain('28');
    expect(card).toMatch(/four rows lower/);
    expect(card).toContain('CC BY-SA 3.0');
  });
  it('the card records the diagram-versus-core numbering conflict', () => {
    expect(card).toMatch(/SDA 20/);
    expect(card).toMatch(/diagram prints SDA 26/);
    expect(card).toMatch(/AREF at index 42|index 42/);
  });
  it('every source the card rests on is in the ledger with its licence', () => {
    const urls = [
      'https://raw.githubusercontent.com/adafruit/Adafruit-Feather-M0-Express-PCB/master/Adafruit%20Feather%20M0%20Express%20pinout.pdf',
      'https://raw.githubusercontent.com/adafruit/ArduinoCore-samd/master/variants/feather_m0/variant.cpp',
      'https://raw.githubusercontent.com/adafruit/ArduinoCore-samd/master/cores/arduino/wiring_analog.c',
      'https://raw.githubusercontent.com/adafruit/circuitpython/main/ports/atmel-samd/boards/feather_m0_express/pins.c',
      'https://learn.adafruit.com/adafruit-feather-m0-express-designed-for-circuit-python-circuitpython/pinouts',
      'https://www.adafruit.com/product/3403',
    ];
    for (const u of urls) expect(ledger).toContain(u);
  });
});
