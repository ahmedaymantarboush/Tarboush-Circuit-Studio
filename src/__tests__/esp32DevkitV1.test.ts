// ESP32 DevKit V1 (DOIT, 30 pins) header against pinout pages opened 2026-11-27. No DOIT vendor pin document was found
// (the SZDOITWiKi page has no pin table), so the board layout is UNVERIFIED against a vendor document; it is cross-checked against:
//   https://chiptron.eu/pinouts/esp32-devkit-v1-pinout/ (30-pin table, third party)
//   https://www.circuitstate.com/pinouts/doit-esp32-devkit-v1-wifi-development-board-pinout-diagram-and-reference/ (drawing, third party)
// and the chip functions against the Espressif ESP32 datasheet:
//   https://documentation.espressif.com/esp32_datasheet_en.html (GPIO25 ADC2_CH8/DAC_1, GPIO26 ADC2_CH9/DAC_2, six input-only GPIOs)
// ChipTron pins 16 to 30 (EN, 36, 39, 34, 35, 32, 33, 25, 26, 27, 14, 12, 13, GND, VIN) are one header, top to bottom with the USB at the bottom;
// pins 1 to 15 (3V3, GND, 15, 2, 4, 16, 17, 5, 18, 19, 21, 3, 1, 22, 23) are the other, listed bottom to top, so the catalog column is that list reversed.
import { readFileSync } from 'fs';
import { describe, expect, it } from 'vitest';
import { MCU_CATALOG } from '../catalog/mcuCatalog';

const b = MCU_CATALOG.find((x) => x.kind === 'esp32-devkit-v1')!;
const col = (side: 'left' | 'right') => b.pins.filter((p) => p.side === side).sort((a, c) => a.offset - c.offset);
const ledger = readFileSync(`${__dirname}/../../docs/ledgers/sources.json`, 'utf8');
const card = readFileSync(`${__dirname}/../../docs/validation/boards/esp32-devkit-v1.md`, 'utf8');
const gpioOf = (side: 'left' | 'right') => col(side).map((p) => (p.type === 'gnd' ? 'GND' : p.type === 'vcc' ? 'PWR' : p.gpioNumber ?? p.id));
const byGpio = (n: number) => b.pins.find((p) => p.gpioNumber === n)!;

describe('ESP32 DevKit V1 (30-pin) against the pinout pages', () => {
  it('30 pins: 15 per side', () => {
    expect(b.pins.length).toBe(30);
    expect(col('left').length).toBe(15);
    expect(col('right').length).toBe(15);
  });
  it('left header is ChipTron pins 16 to 30 in order', () => {
    expect(col('left').map((p) => p.id)).toEqual(['EN', 'VP', 'VN', 'GPIO34', 'GPIO35', 'GPIO32', 'GPIO33', 'GPIO25', 'GPIO26', 'GPIO27', 'GPIO14', 'GPIO12', 'GPIO13', 'GND', 'VIN']);
    expect(gpioOf('left')).toEqual(['EN', 36, 39, 34, 35, 32, 33, 25, 26, 27, 14, 12, 13, 'GND', 'VIN'].map((v) => (v === 'GND' ? 'GND' : v === 'VIN' ? 'PWR' : v)));
  });
  it('right header is ChipTron pins 15 down to 1 (reversed)', () => {
    expect(col('right').map((p) => p.gpioNumber ?? p.id)).toEqual([23, 22, 1, 3, 21, 19, 18, 5, 17, 16, 4, 2, 15, 'GND2', '3V3']);
  });
  it('ids are unique, offsets do not overlap and every gpio number is unique', () => {
    expect(new Set(b.pins.map((p) => p.id)).size).toBe(30);
    for (const s of ['left', 'right'] as const) { const o = col(s).map((p) => p.offset); expect(new Set(o).size).toBe(o.length); }
    const g = b.pins.filter((p) => p.gpioNumber !== undefined).map((p) => p.gpioNumber);
    expect(new Set(g).size).toBe(g.length);
  });
  it('supply and ground pins', () => {
    expect(b.pins.find((p) => p.id === '3V3')!.type).toBe('vcc');
    expect(b.pins.find((p) => p.id === 'VIN')!.type).toBe('vcc');
    expect(b.pins.filter((p) => p.type === 'gnd').map((p) => p.id).sort()).toEqual(['GND', 'GND2']);
    expect(b.pins.find((p) => p.id === 'EN')!.type).toBe('passive');
  });
  it('input-only GPIOs are 34, 35, 36 and 39 and no others (Espressif: six input-only, 6 and 11 not on this header)', () => {
    expect(b.pins.filter((p) => p.inputOnly).map((p) => p.gpioNumber).sort((x, y) => x! - y!)).toEqual([34, 35, 36, 39]);
  });
  it('default VSPI SPI, I2C0 and UART0 pins', () => {
    expect([byGpio(23).type, byGpio(19).type, byGpio(18).type, byGpio(5).type]).toEqual(['spi_mosi', 'spi_miso', 'spi_sck', 'spi_cs']);
    expect([byGpio(21).type, byGpio(22).type]).toEqual(['i2c_sda', 'i2c_scl']);
    expect([byGpio(1).type, byGpio(3).type]).toEqual(['uart_tx', 'uart_rx']);
    expect([byGpio(17).type, byGpio(16).type]).toEqual(['uart_tx', 'uart_rx']);
  });
  it('analog-capable pins: 36, 39, 34, 35, 32, 33 are adc', () => {
    for (const n of [36, 39, 34, 35, 32, 33]) expect(byGpio(n).type, `GPIO${n}`).toBe('adc');
    const ch = [36, 39, 34, 35, 32, 33].map((n) => byGpio(n).adcChannel);
    expect(ch.every((c) => c !== undefined)).toBe(true);
    expect(new Set(ch).size).toBe(6);
  });
  it('ADC2 pins (25, 26, 27, 14, 12, 13, 15, 2, 4) keep type gpio and carry an ADC2 channel (10 plus n, see esp32ClassicAdc2.test.ts); ADC2 does not work with Wi-Fi on (Espressif datasheet, ChipTron notes)', () => {
    for (const n of [25, 26, 27, 14, 12, 13, 15, 2, 4]) {
      expect(byGpio(n).type, `GPIO${n}`).toBe('gpio');
      expect(byGpio(n).adcChannel, `GPIO${n}`).toBeGreaterThanOrEqual(10);
    }
  });
  it('strapping pins 5, 12, 15 and 2 carry a note', () => {
    for (const n of [5, 12, 15, 2]) expect(byGpio(n).strappingNote, `GPIO${n}`).toBeTruthy();
  });
  it('board LED is GPIO2 and the board is not 5 V tolerant', () => {
    expect(b.builtInLedGpio).toBe(2);
    expect(b.fiveVoltTolerantDefault).toBe(false);
    expect(b.operatingVoltage).toBe(3.3);
  });
  it('card exists with the label and the UNVERIFIED line, and all its URLs are in the ledger', () => {
    expect(card).toContain('`generic-model`');
    expect(card).toContain('UNVERIFIED');
    expect(card).toContain('Windows and macOS are unverified');
    const urls = card.match(/https:\/\/[^\s),]+/g) ?? [];
    expect(urls.length).toBeGreaterThanOrEqual(3);
    for (const u of urls) expect(ledger, u).toContain(u);
  });
});
