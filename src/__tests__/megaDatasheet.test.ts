// Arduino Mega 2560 Rev3 (arduino-mega) against Arduino and Microchip documents, opened 2026-11-27:
//   https://docs.arduino.cc/resources/datasheets/A000067-datasheet.pdf  (5.1 analog pins 1 to 24, 5.2 digital pins 1 to 26, 5.5 and 5.6 D22 to D53 LHS and RHS, "15 PWM Output")
//   https://docs.arduino.cc/resources/pinouts/A000067-full-pinout.pdf   (ports: D0 PE0 ... D13 PB7, D14 PJ1, A0 PF0, A8 PK0 ...)
//   https://docs.arduino.cc/resources/schematics/A000067-schematics.pdf (page 1, 18x2 header: Arduino number and port of D22 to D53)
//   https://ww1.microchip.com/downloads/en/devicedoc/atmel-2549-8-bit-avr-microcontroller-atmega640-1280-1281-2560-2561_datasheet.pdf
//     (primary for the chip: port bits PA0-7, PC0-7, PD7, PG0-2, PL0-7; SPI PB0-3 SS/SCK/MOSI/MISO; SCL PD0, SDA PD1; RXD1/TXD1 PD2/PD3; RXD2/TXD2 PH0/PH1;
//      RXD3/TXD3 PJ0/PJ1; OC0A..OC5C on PB7 PG5 PB5 PB6 PB4 PH6 PE3 PE4 PE5 PH3 PH4 PH5 PL3 PL4 PL5)
// Corroboration only (LGPL-2.1-or-later, nothing copied): ArduinoCore-avr variants/mega/pins_arduino.h agrees with every row of PORT below.
// PWM: the 15 outputs OC0A..OC5C are exactly D13 D4 D11 D12 D10 D9 D5 D2 D3 D6 D7 D8 D46 D45 D44, matching "15 PWM Output": D2 to D13 and D44 to D46.
// Judgment calls: the +5V and GND pins of the D22 to D53 header (and D20/D21 listed twice in 5.2) are the same nets as 5V, GND, SDA, SCL:
// one pin per net (GND4 for the header ground; the 5V pin of that header is not modelled, 5V is on the power header).
// KNOWN DEVIATION (verified, not modelled): the A000067 schematic (page 1, text read 2026-11-27) shows the D22 to D53 header as 2x18 rows with the odd number in the left column and the even in the right, top to bottom (53,52), (51,50), (49,48), (47,46), (45,44), (43,42), (41,40), (39,38), (37,36), (35,34), (33,32), (31,30), (29,28), (27,26), (25,24), (23,22). The catalog is a left and right stack and lists these pins in sorted numbering (D22 to D37 and D50 to D53 left, D38 to D49 right); the layout model has no double-row block, so the on-screen order differs from the board. Pin ids and numbers are unaffected.
import { readFileSync } from 'fs';
import { describe, expect, it } from 'vitest';
import { MCU_CATALOG } from '../catalog/mcuCatalog';

const b = MCU_CATALOG.find((x) => x.kind === 'arduino-mega')!;
const col = (side: 'left' | 'right') => b.pins.filter((p) => p.side === side).sort((a, c) => a.offset - c.offset);
const id = (i: string) => b.pins.find((p) => p.id === i)!;
const ledger = readFileSync(`${__dirname}/../../docs/ledgers/sources.json`, 'utf8');
const card = readFileSync(`${__dirname}/../../docs/validation/boards/arduino-mega.md`, 'utf8');
const URLS = [
  'https://docs.arduino.cc/resources/datasheets/A000067-datasheet.pdf',
  'https://docs.arduino.cc/resources/pinouts/A000067-full-pinout.pdf',
  'https://docs.arduino.cc/resources/schematics/A000067-schematics.pdf',
  'https://ww1.microchip.com/downloads/en/devicedoc/atmel-2549-8-bit-avr-microcontroller-atmega640-1280-1281-2560-2561_datasheet.pdf',
  'https://raw.githubusercontent.com/arduino/ArduinoCore-avr/master/variants/mega/pins_arduino.h',
];
// Arduino number -> [port, bit] from pins_arduino.h and the drawing
const PORT: Record<number, [string, number]> = {
  0: ['E', 0], 1: ['E', 1], 2: ['E', 4], 3: ['E', 5], 4: ['G', 5], 5: ['E', 3], 6: ['H', 3], 7: ['H', 4], 8: ['H', 5], 9: ['H', 6],
  10: ['B', 4], 11: ['B', 5], 12: ['B', 6], 13: ['B', 7], 14: ['J', 1], 15: ['J', 0], 16: ['H', 1], 17: ['H', 0], 18: ['D', 3], 19: ['D', 2], 20: ['D', 1], 21: ['D', 0],
  22: ['A', 0], 23: ['A', 1], 24: ['A', 2], 25: ['A', 3], 26: ['A', 4], 27: ['A', 5], 28: ['A', 6], 29: ['A', 7],
  30: ['C', 7], 31: ['C', 6], 32: ['C', 5], 33: ['C', 4], 34: ['C', 3], 35: ['C', 2], 36: ['C', 1], 37: ['C', 0],
  38: ['D', 7], 39: ['G', 2], 40: ['G', 1], 41: ['G', 0],
  42: ['L', 7], 43: ['L', 6], 44: ['L', 5], 45: ['L', 4], 46: ['L', 3], 47: ['L', 2], 48: ['L', 1], 49: ['L', 0],
  50: ['B', 3], 51: ['B', 2], 52: ['B', 1], 53: ['B', 0],
};

describe('Arduino Mega 2560 against the Arduino datasheet A000067', () => {
  it('power and analog header: IOREF, Reset, 3V3, 5V, GND, GND, VIN, A0 to A15 (5.1 pins 2 to 24; pin 1 is NC)', () => {
    const left = col('left').map((p) => p.id);
    expect(left.slice(0, 7 + 16)).toEqual(['IOREF', 'RESET', '3V3', '5V', 'GND', 'GND2', 'VIN', ...Array.from({ length: 16 }, (_, i) => `A${i}`)]);
  });
  it('digital header (5.2): AREF and GND before D13 down to D0, then D14 to D19 (D20, D21 are on the other column)', () => {
    const right = col('right').map((p) => p.id);
    expect(right.slice(0, 22)).toEqual(['AREF', 'GND3', 'D13', 'D12', 'D11', 'D10', 'D9', 'D8', 'D7', 'D6', 'D5', 'D4', 'D3', 'D2', 'D1', 'D0', 'D14', 'D15', 'D16', 'D17', 'D18', 'D19']);
  });
  it('every Arduino digital pin D0 to D53 exists exactly once with its gpio number, port and bit', () => {
    for (let n = 0; n <= 53; n++) {
      const p = id(`D${n}`);
      expect(p, `D${n}`).toBeTruthy();
      expect(p.gpioNumber, `D${n} gpio`).toBe(n);
      expect([p.avrPort, p.avrBit], `D${n} port`).toEqual(PORT[n]);
    }
    for (let n = 0; n <= 15; n++) {
      const p = id(`A${n}`);
      expect([p.gpioNumber, p.adcChannel, p.avrPort, p.avrBit], `A${n}`).toEqual([54 + n, n, n < 8 ? 'F' : 'K', n % 8]);
      expect(p.type).toBe('adc');
    }
  });
  it('ids, offsets and gpio numbers are unique; 80 pins: 7 power, 16 analog, 54 digital, AREF, 2 more grounds', () => {
    expect(new Set(b.pins.map((p) => p.id)).size).toBe(b.pins.length);
    for (const s of ['left', 'right'] as const) { const o = col(s).map((p) => p.offset); expect(new Set(o).size).toBe(o.length); }
    const g = b.pins.filter((p) => p.gpioNumber !== undefined).map((p) => p.gpioNumber);
    expect(new Set(g).size).toBe(g.length);
    expect(b.pins.length).toBe(7 + 16 + 54 + 1 + 2);
  });
  it('supply, ground, reference and reset types', () => {
    for (const k of ['IOREF', '3V3', '5V', 'VIN']) expect(id(k).type, k).toBe('vcc');
    for (const k of ['GND', 'GND2', 'GND3', 'GND4']) expect(id(k).type, k).toBe('gnd');
    for (const k of ['RESET', 'AREF']) expect(id(k).type, k).toBe('passive');
  });
  it('roles: I2C D20/D21, UART0 D0/D1, UART1 D18/D19, UART2 D16/D17, UART3 D14/D15, SPI D50 to D53, PWM D2 to D13', () => {
    expect([id('D20').type, id('D21').type]).toEqual(['i2c_sda', 'i2c_scl']);
    expect([id('D1').type, id('D0').type]).toEqual(['uart_tx', 'uart_rx']);
    expect([id('D18').type, id('D19').type]).toEqual(['uart_tx', 'uart_rx']);
    expect([id('D16').type, id('D17').type]).toEqual(['uart_tx', 'uart_rx']);
    expect([id('D14').type, id('D15').type]).toEqual(['uart_tx', 'uart_rx']);
    expect([id('D50').type, id('D51').type, id('D52').type, id('D53').type]).toEqual(['spi_miso', 'spi_mosi', 'spi_sck', 'spi_cs']);
    for (let n = 22; n <= 43; n++) expect(id(`D${n}`).type, `D${n}`).toBe('gpio');
    for (let n = 47; n <= 49; n++) expect(id(`D${n}`).type, `D${n}`).toBe('gpio');
  });
  it('15 PWM pins: D2 to D13 and D44 to D46 (OC0A..OC5C on PB7 PG5 PB5 PB6 PB4 PH6 PE3 PE4 PE5 PH3 PH4 PH5 PL3 PL4 PL5), no others', () => {
    const OC = ['B7', 'G5', 'B5', 'B6', 'B4', 'H6', 'E3', 'E4', 'E5', 'H3', 'H4', 'H5', 'L3', 'L4', 'L5'];
    const pwm = b.pins.filter((p) => p.type === 'pwm');
    expect(pwm.length).toBe(15);
    expect(pwm.map((p) => `${p.avrPort}${p.avrBit}`).sort()).toEqual([...OC].sort());
    expect(pwm.map((p) => p.gpioNumber).sort((x, y) => x! - y!)).toEqual([2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 44, 45, 46]);
  });
  it('ids that saved projects can already use are all still there (5V, 3V3, GND, VIN, A0 to A15, D0 to D25, D50 to D53)', () => {
    const old = ['5V', '3V3', 'GND', 'VIN', ...Array.from({ length: 16 }, (_, i) => `A${i}`), ...Array.from({ length: 26 }, (_, i) => `D${i}`), 'D50', 'D51', 'D52', 'D53'];
    for (const k of old) expect(b.pins.some((p) => p.id === k), k).toBe(true);
  });
  it('LED_BUILTIN is D13 (PB7) and the logic level is 5 V', () => {
    expect(b.builtInLedGpio).toBe(13);
    expect(b.operatingVoltage).toBe(5);
  });
  it('the card records the real 2x18 row order as a known deviation, not as unverified', () => {
    expect(card).toContain('(53,52), (51,50)');
    expect(card).not.toMatch(/UNVERIFIED: the catalog places D22 to D53/);
  });
  it('card exists with the label and UNVERIFIED lines; its URLs are in the ledger', () => {
    expect(card).toContain('`generic-model`');
    expect(card).toContain('UNVERIFIED');
    expect(card).toContain('Windows and macOS are unverified');
    for (const u of URLS) { expect(card).toContain(u); expect(ledger).toContain(u); }
  });
});
