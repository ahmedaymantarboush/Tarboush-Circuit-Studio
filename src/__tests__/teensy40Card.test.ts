// Teensy 4.0 against the two official PJRC cards, opened and rendered 2026-11-27:
//   front: https://www.pjrc.com/teensy/card10a_rev2_web.pdf   back: https://www.pjrc.com/teensy/card10b_rev2_web.pdf
// Front card, bottom edge left to right: GND, 0 (RX1, CRX2, PWM), 1 (TX1, CTX2, PWM), 2 to 9 (PWM), 10 (CS, MQSR, PWM), 11 (MOSI, CTX1, PWM), 12 (MISO, MQSL, PWM).
// Top edge left to right: Vin, GND, 3.3V, 23 (A9, CRX1, MCLK1, PWM), 22 (A8, CTX1, PWM), 21 (A7, RX5, BCLK1, no PWM badge), 20 (A6, TX5, LRCLK1, no PWM badge), 19 (A5, SCL0, PWM), 18 (A4, SDA0, PWM),
//   (PWM badges on the top row: 23, 22, 19, 18, 15, 14, 13 only)
//   17 (A3, TX4, SDA1, no PWM badge), 16 (A2, RX4, SCL1, no PWM badge), 15 (A1, RX3, S/PDIF IN, PWM), 14 (A0, TX3, S/PDIF OUT, PWM), 13 (LED, SCK, PWM).
// Back card: 24 (A10, SCL2, TX6, PWM), 25 (A11, RX6, SDA2, PWM), 26 (A12, MOSI1), 27 (A13, SCK1), 28 (RX7, PWM), 29 (TX7, PWM), 30 (CRX3), 31 (CTX3), 32 (OUT1B), 33 (MCLK2, PWM),
//   34 to 39 (PWM); "Teensy 4.0 signal pins are not 5V tolerant".
// The catalog holds one type per pin, so a pin with several roles shows its first role (Serial1, Wire, SPI and the PWM pins that have no other role); the rest are in the card.
// UNVERIFIED: the on-screen order of the bottom pads 24 to 39, Serial1 behaviour (labels only), Wire1/Wire2 and the other serial ports, CAN, I2S and the pins' alternate functions.
import { readFileSync } from 'fs';
import { describe, expect, it } from 'vitest';
import { MCU_CATALOG } from '../catalog/mcuCatalog';

const t: any = MCU_CATALOG.find((x) => x.kind === 'teensy-40')!;
const byNum = (n: number) => t.pins.find((p: any) => p.gpioNumber === n);
const FRONT = 'https://www.pjrc.com/teensy/card10a_rev2_web.pdf';
const BACK = 'https://www.pjrc.com/teensy/card10b_rev2_web.pdf';

describe('Teensy 4.0 against the PJRC cards', () => {
  it('the board states that its edge order and functions come from the official cards', () => {
    expect(String(t.specs['Pinout source'])).toContain('card10a_rev2_web.pdf');
    expect(String(t.specs['Pinout source'])).toContain('card10b_rev2_web.pdf');
  });
  it('Wire is pin 18 (SDA0) and 19 (SCL0), which are A4 and A5', () => {
    expect([byNum(18).id, byNum(18).type, byNum(19).id, byNum(19).type]).toEqual(['A4', 'i2c_sda', 'A5', 'i2c_scl']);
  });
  it('SPI is 10 CS, 11 MOSI, 12 MISO, 13 SCK; Serial1 is 0 RX1 and 1 TX1', () => {
    expect([10, 11, 12, 13].map((n) => byNum(n).type)).toEqual(['spi_cs', 'spi_mosi', 'spi_miso', 'spi_sck']);
    expect([byNum(0).type, byNum(1).type]).toEqual(['uart_rx', 'uart_tx']);
  });
  it('pins 2 to 9 and the pads 28, 29, 33 to 39 are PWM; pads 30, 31, 32 are plain', () => {
    for (const n of [2, 3, 4, 5, 6, 7, 8, 9, 28, 29, 33, 34, 35, 36, 37, 38, 39]) expect([n, byNum(n).type]).toEqual([n, 'pwm']);
    for (const n of [30, 31, 32]) expect([n, byNum(n).type]).toEqual([n, 'gpio']);
  });
  it('pins 20, 21 and 16, 17 have no PWM badge on the front card, so they are not PWM', () => {
    for (const n of [16, 17, 20, 21]) expect([n, byNum(n).type]).not.toEqual([n, 'pwm']);
  });
  it('the back-side pads 24 to 27 are the analog inputs A10 to A13', () => {
    for (const [n, a] of [[24, 10], [25, 11], [26, 12], [27, 13]]) expect([byNum(n).id, byNum(n).adcChannel]).toEqual([`A${a}`, a]);
  });
  it('3.3 V logic, not 5 V tolerant, 600 MHz, 2 MB flash, 1024 KB RAM (product page)', () => {
    expect([t.operatingVoltage, t.fiveVoltTolerantDefault, t.clockMhz, t.flashKb, t.ramKb]).toEqual([3.3, false, 600, 2048, 1024]);
  });
});

describe('Teensy 4.0 card and ledger', () => {
  const card = readFileSync(`${__dirname}/../../docs/validation/boards/teensy-40.md`, 'utf8');
  const ledger = readFileSync(`${__dirname}/../../docs/ledgers/sources.json`, 'utf8');
  it('the card has the seven sections, the generic-model label, UNVERIFIED notes, and both PJRC card URLs are in the ledger', () => {
    for (const h of ['## Part', '## Accuracy label', '## Sources', '## Model', '## Test cases', '## Known limits', '## Status']) expect(card).toContain(h);
    expect(card).toContain('`generic-model`');
    expect(card).toMatch(/UNVERIFIED/);
    expect(card).toMatch(/Windows and macOS are unverified/);
    for (const u of [FRONT, BACK]) { expect(card).toContain(u); expect(ledger).toContain(u); }
  });
});
