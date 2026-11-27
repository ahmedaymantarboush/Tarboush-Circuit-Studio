// Arduino UNO R3 header against the Arduino datasheet A000066, opened 2026-11-27:
//   https://docs.arduino.cc/resources/datasheets/A000066-datasheet.pdf  (section 5 Connector Pinouts: 5.1 JANALOG pins 1 to 14, 5.2 JDIGITAL pins 1 to 18)
// and the ATmega328P datasheet figure and port names (PDIP-28: PD0 RXD, PD1 TXD, PD3 OC2B, PD5 OC0B, PC4 ADC4/SDA, PC5 ADC5/SCL, PB5 SCK ...):
//   https://ww1.microchip.com/downloads/en/DeviceDoc/ATmega48A-PA-88A-PA-168A-PA-328-P-DS-DS40002061B.pdf
// JANALOG (power and analog header): 1 NC, 2 IOREF, 3 Reset, 4 +3V3, 5 +5V, 6 GND, 7 GND, 8 VIN, 9 A0 ... 12 A3, 13 A4/SDA, 14 A5/SCL.
// JDIGITAL: 1 D0 ... 10 D9, 11 SS (D10), 12 MOSI (D11), 13 MISO (D12), 14 SCK (D13), 15 GND, 16 AREF, 17 A4/SD4 and 18 A5/SD5 ("duplicated").
// Judgment call: JDIGITAL 17 and 18 carry the same nets as A4 and A5, so the catalog keeps ONE pin per net (A4, A5), as for the morpho positions on the Nucleo.
// The JDIGITAL GND (pin 15) is a third ground pin on the same net as GND and GND2 (id GND3, which the solver already joins to GND).
// UNVERIFIED: the datasheet calls D0/D1 plain digital pins; UART types come from the ATmega328P port names RXD/TXD. Windows/macOS unverified.
import { readFileSync } from 'fs';
import { describe, expect, it } from 'vitest';
import { MCU_CATALOG } from '../catalog/mcuCatalog';

const uno = MCU_CATALOG.find((b) => b.kind === 'arduino-uno')!;
const col = (side: 'left' | 'right') => uno.pins.filter((p) => p.side === side).sort((a, b) => a.offset - b.offset);
const ledger = readFileSync(`${__dirname}/../../docs/ledgers/sources.json`, 'utf8');
const URLS = ['https://docs.arduino.cc/resources/datasheets/A000066-datasheet.pdf', 'https://ww1.microchip.com/downloads/en/DeviceDoc/ATmega48A-PA-88A-PA-168A-PA-328-P-DS-DS40002061B.pdf'];
const byId = (id: string) => uno.pins.find((p) => p.id === id)!;

describe('Arduino UNO R3 against the Arduino datasheet', () => {
  it('JANALOG pins 2 to 14 in order (pin 1 is NC: no pin)', () => {
    expect(col('left').map((p) => p.id)).toEqual(['IOREF', 'RESET', '3V3', '5V', 'GND', 'GND2', 'VIN', 'A0', 'A1', 'A2', 'A3', 'A4', 'A5']);
  });
  it('JDIGITAL from AREF down: AREF, GND (pin 15), D13 SCK, D12 MISO, D11 MOSI, D10 SS, D9 ... D0', () => {
    expect(col('right').map((p) => p.id)).toEqual(['AREF', 'GND3', 'D13', 'D12', 'D11', 'D10', 'D9', 'D8', 'D7', 'D6', 'D5', 'D4', 'D3', 'D2', 'D1', 'D0']);
  });
  it('ids are unique and pin offsets do not overlap', () => {
    expect(new Set(uno.pins.map((p) => p.id)).size).toBe(uno.pins.length);
    for (const side of ['left', 'right'] as const) { const o = col(side).map((p) => p.offset); expect(new Set(o).size).toBe(o.length); }
  });
  it('power pins: 3V3, 5V, VIN are supplies, IOREF is a supply, the three GND are ground, RESET and AREF are passive', () => {
    for (const id of ['3V3', '5V', 'VIN', 'IOREF']) expect(byId(id).type).toBe('vcc');
    for (const id of ['GND', 'GND2', 'GND3']) expect(byId(id).type).toBe('gnd');
    for (const id of ['RESET', 'AREF']) expect(byId(id).type).toBe('passive');
  });
  it('SPI names: SS D10, MOSI D11, MISO D12, SCK D13; I2C: A4 SDA, A5 SCL; analog A0..A5 are ADC channels 0..5', () => {
    expect(['D10', 'D11', 'D12', 'D13'].map((i) => byId(i).type)).toEqual(['spi_cs', 'spi_mosi', 'spi_miso', 'spi_sck']);
    expect([byId('A4').type, byId('A5').type]).toEqual(['i2c_sda', 'i2c_scl']);
    for (let n = 0; n < 6; n++) expect(byId(`A${n}`).adcChannel).toBe(n);
  });
  it('port and bit of every digital and analog pin (ATmega328P: D0-D7 PD0-7, D8-D13 PB0-5, A0-A5 PC0-5), gpio = Arduino number', () => {
    const want: Record<string, [string, number, number]> = {};
    for (let n = 0; n <= 7; n++) want[`D${n}`] = ['D', n, n];
    for (let n = 8; n <= 13; n++) want[`D${n}`] = ['B', n - 8, n];
    for (let n = 0; n <= 5; n++) want[`A${n}`] = ['C', n, 14 + n];
    for (const [id, [port, bit, gpio]] of Object.entries(want)) { const p = byId(id); expect([id, p.avrPort, p.avrBit, p.gpioNumber]).toEqual([id, port, bit, gpio]); }
    expect(new Set(Object.values(want).map((w) => w[2])).size).toBe(20);
  });
  it('UART D0 RX / D1 TX and PWM on D3, D5, D6, D9, D10 (D10 and D11 are typed by their SPI role), the others plain gpio', () => {
    expect([byId('D0').type, byId('D1').type]).toEqual(['uart_rx', 'uart_tx']);
    for (const d of ['D3', 'D5', 'D6', 'D9']) expect(byId(d).type).toBe('pwm');
    for (const d of ['D2', 'D4', 'D7', 'D8']) expect(byId(d).type).toBe('gpio');
  });
  it('the LED is D13 and every pin is 5 V tolerant (a 5 V board)', () => {
    expect(uno.builtInLedGpio).toBe(13);
    for (const p of uno.pins.filter((q) => q.avrPort)) expect([p.id, p.fiveVoltTolerant]).toEqual([p.id, true]);
  });
  it('scope guard: the digital-header GND is opt-in, so the Uno-form-factor boards not yet checked against their own documents keep their pins', () => {
    // arduino-due left this list when its own card replaced the Uno-shaped layout: its 26-pin digital header has a GND (datasheet 6.2.2 pin 4).
    // arduino-zero left it the same way: its digital header has a GND below AREF (pinout ABX00003), so the card keeps it as GND3.
    // arduino-uno-r4-wifi left it with its card: ABX00087 section 12.2 JDIGITAL pin 4 is GND.
    // The list is now empty (due, zero and uno-r4-wifi all left it); the loop is kept so a future Uno-shaped board can opt in.
    for (const k of [] as string[]) expect(MCU_CATALOG.find((b) => b.kind === k)!.pins.some((p) => p.id === 'GND3'), k).toBe(false);
  });
  it('card exists, is labelled, cites both sources, and the ledger has them', () => {
    const card = readFileSync(`${__dirname}/../../docs/validation/boards/arduino-uno.md`, 'utf8');
    expect(card).toContain('`generic-model`');
    expect(card).toContain('UNVERIFIED');
    for (const u of URLS) { expect(card).toContain(u); expect(ledger).toContain(u); }
  });
});
