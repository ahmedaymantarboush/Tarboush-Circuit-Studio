// Arduino Nano (arduino-nano) header against the Arduino Nano full pinout drawing A000005, opened 2026-11-27:
//   https://docs.arduino.cc/resources/pinouts/A000005-full-pinout.pdf  (both columns with D/A numbers and ATmega328P port names)
// and the datasheet A000005 section 5:
//   https://docs.arduino.cc/resources/datasheets/A000005-datasheet.pdf  (its tables omit AREF and put Reset and GND at other positions than the drawing: used for names only, the drawing for order)
// Drawing, column with D13 at the top: D13 (PB5), 3V3, AREF, A0 (PC0, D14) ... A5 (PC5, D19), A6, A7 (ADC6, ADC7 only), +5V, RESET, GND, VIN.
// Drawing, other column: D12 (PB4), D11 (PB3), D10 (PB2), D9 (PB1), D8 (PB0), D7 (PD7), D6 ... D2 (PD2), GND, RESET (PC6), D0/RX (PD0), D1/TX (PD1).
// The catalog names the D12 column 'left' and the D13 column 'right'.
// A6 and A7 are digital numbers 20 and 21: the drawing gives none, the Arduino AVR core confirms them (variants/standard/pins_arduino.h PIN_A6 (20), PIN_A7 (21); the Nano's eightanaloginputs variant includes it; LGPL-2.1-or-later, idea reference only, nothing copied, opened 2026-11-27).
// UNVERIFIED: I2C on A4 (SDA, PC4) and A5 (SCL, PC5) is shown on drawing page 2.
import { readFileSync } from 'fs';
import { describe, expect, it } from 'vitest';
import { MCU_CATALOG } from '../catalog/mcuCatalog';

const b = MCU_CATALOG.find((x) => x.kind === 'arduino-nano')!;
const col = (side: 'left' | 'right') => b.pins.filter((p) => p.side === side).sort((a, c) => a.offset - c.offset);
const id = (i: string) => b.pins.find((p) => p.id === i)!;
const ledger = readFileSync(`${__dirname}/../../docs/ledgers/sources.json`, 'utf8');
const card = readFileSync(`${__dirname}/../../docs/validation/boards/arduino-nano.md`, 'utf8');
const URLS = ['https://docs.arduino.cc/resources/pinouts/A000005-full-pinout.pdf', 'https://docs.arduino.cc/resources/datasheets/A000005-datasheet.pdf'];

describe('Arduino Nano against the Arduino Nano pinout drawing', () => {
  it('D12 column: D12 down to D2, GND, RESET, D0, D1', () => {
    expect(col('left').map((p) => p.id)).toEqual(['D12', 'D11', 'D10', 'D9', 'D8', 'D7', 'D6', 'D5', 'D4', 'D3', 'D2', 'GND', 'RST', 'D0', 'D1']);
  });
  it('D13 column: D13, 3V3, AREF, A0 to A7, 5V, RESET, GND, VIN', () => {
    expect(col('right').map((p) => p.id)).toEqual(['D13', '3V3', 'AREF', 'A0', 'A1', 'A2', 'A3', 'A4', 'A5', 'A6', 'A7', '5V', 'RST2', 'GND2', 'VIN']);
  });
  it('ids and offsets unique, gpio numbers unique', () => {
    expect(new Set(b.pins.map((p) => p.id)).size).toBe(b.pins.length);
    for (const s of ['left', 'right'] as const) { const o = col(s).map((p) => p.offset); expect(new Set(o).size).toBe(o.length); }
    const g = b.pins.filter((p) => p.gpioNumber !== undefined).map((p) => p.gpioNumber);
    expect(new Set(g).size).toBe(g.length);
  });
  it('port and bit of every digital and analog pin', () => {
    const want: Record<string, [string, number]> = {
      D0: ['D', 0], D1: ['D', 1], D2: ['D', 2], D3: ['D', 3], D4: ['D', 4], D5: ['D', 5], D6: ['D', 6], D7: ['D', 7],
      D8: ['B', 0], D9: ['B', 1], D10: ['B', 2], D11: ['B', 3], D12: ['B', 4], D13: ['B', 5],
      A0: ['C', 0], A1: ['C', 1], A2: ['C', 2], A3: ['C', 3], A4: ['C', 4], A5: ['C', 5],
    };
    for (const [k, [port, bit]] of Object.entries(want)) { expect([id(k).avrPort, id(k).avrBit], k).toEqual([port, bit]); }
  });
  it('Arduino numbers: D0 to D13 are gpio 0 to 13, A0 to A5 are 14 to 19', () => {
    for (let n = 0; n <= 13; n++) expect(id(`D${n}`).gpioNumber, `D${n}`).toBe(n);
    for (let n = 0; n <= 5; n++) { expect(id(`A${n}`).gpioNumber, `A${n}`).toBe(14 + n); expect(id(`A${n}`).adcChannel, `A${n}`).toBe(n); }
  });
  it('A6 and A7 carry the core numbers 20 and 21 (ArduinoCore-avr standard pins_arduino.h)', () => {
    expect([id('A6').gpioNumber, id('A7').gpioNumber]).toEqual([20, 21]);
    expect(ledger).toContain('variants/standard/pins_arduino.h');
    expect(card).toContain('variants/standard/pins_arduino.h');
    expect(card).not.toMatch(/UNVERIFIED: the drawing gives no digital number/);
  });
  it('A6 and A7 are analog only (ADC6, ADC7): adc type, input only, no port', () => {
    for (const [k, c] of [['A6', 6], ['A7', 7]] as const) {
      expect(id(k).type).toBe('adc');
      expect(id(k).inputOnly).toBe(true);
      expect(id(k).adcChannel).toBe(c);
      expect(id(k).avrPort).toBeUndefined();
    }
  });
  it('roles: SPI on D10 to D13, UART on D0/D1, I2C on A4/A5, PWM on D3 D5 D6 D9', () => {
    expect([id('D10').type, id('D11').type, id('D12').type, id('D13').type]).toEqual(['spi_cs', 'spi_mosi', 'spi_miso', 'spi_sck']);
    expect([id('D0').type, id('D1').type]).toEqual(['uart_rx', 'uart_tx']);
    expect([id('A4').type, id('A5').type]).toEqual(['i2c_sda', 'i2c_scl']);
    for (const k of ['D3', 'D5', 'D6', 'D9']) expect(id(k).type, k).toBe('pwm');
    for (const k of ['D2', 'D4', 'D7', 'D8']) expect(id(k).type, k).toBe('gpio');
  });
  it('supply, ground and reset pins; AREF is passive', () => {
    for (const k of ['3V3', '5V', 'VIN']) expect(id(k).type, k).toBe('vcc');
    for (const k of ['GND', 'GND2']) expect(id(k).type, k).toBe('gnd');
    for (const k of ['RST', 'RST2', 'AREF']) expect(id(k).type, k).toBe('passive');
  });
  it('LED_BUILTIN is D13 (PB5) and the logic level is 5 V', () => {
    expect(b.builtInLedGpio).toBe(13);
    expect(b.operatingVoltage).toBe(5);
  });
  it('card exists with label and UNVERIFIED lines; its URLs are in the ledger', () => {
    expect(card).toContain('`generic-model`');
    expect(card).toContain('UNVERIFIED');
    expect(card).toContain('Windows and macOS are unverified');
    for (const u of URLS) { expect(card).toContain(u); expect(ledger).toContain(u); }
  });
});
