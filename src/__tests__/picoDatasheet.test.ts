// Raspberry Pi Pico (rp2040-pico) header against the Raspberry Pi Pico datasheet, opened 2026-11-27:
//   https://datasheets.raspberrypi.com/pico/pico-datasheet.pdf  (Figure 2 pinout with physical pins 1 to 40; section 2.1 text)
// Physical pins 1 to 20 run down the left edge, pins 21 to 40 up the right edge (40 is VBUS at the top right), so the catalog right column
// from the top is pins 40 down to 21. Only the Pico board is checked here; Pico W and Pico 2 share the layout object but have their own datasheets (not covered).
// UNVERIFIED: the figure was read as an image; function names in the figure beyond the defaults are not modelled (one type per pin).
import { readFileSync } from 'fs';
import { describe, expect, it } from 'vitest';
import { MCU_CATALOG } from '../catalog/mcuCatalog';

const b = MCU_CATALOG.find((x) => x.kind === 'rp2040-pico')!;
const col = (side: 'left' | 'right') => b.pins.filter((p) => p.side === side).sort((a, c) => a.offset - c.offset);
const physical = (n: number) => (n <= 20 ? col('left')[n - 1] : col('right')[40 - n]);
const ledger = readFileSync(`${__dirname}/../../docs/ledgers/sources.json`, 'utf8');
const card = readFileSync(`${__dirname}/../../docs/validation/boards/rp2040-pico.md`, 'utf8');
const URL = 'https://datasheets.raspberrypi.com/pico/pico-datasheet.pdf';

// Figure 2: physical pin -> label
const FIG: Record<number, string> = {
  1: 'GP0', 2: 'GP1', 3: 'GND', 4: 'GP2', 5: 'GP3', 6: 'GP4', 7: 'GP5', 8: 'GND', 9: 'GP6', 10: 'GP7',
  11: 'GP8', 12: 'GP9', 13: 'GND', 14: 'GP10', 15: 'GP11', 16: 'GP12', 17: 'GP13', 18: 'GND', 19: 'GP14', 20: 'GP15',
  21: 'GP16', 22: 'GP17', 23: 'GND', 24: 'GP18', 25: 'GP19', 26: 'GP20', 27: 'GP21', 28: 'GND', 29: 'GP22', 30: 'RUN',
  31: 'GP26', 32: 'GP27', 33: 'AGND', 34: 'GP28', 35: 'ADC_VREF', 36: '3V3', 37: '3V3_EN', 38: 'GND', 39: 'VSYS', 40: 'VBUS',
};

describe('Raspberry Pi Pico against the Pico datasheet Figure 2', () => {
  it('40 pins, 20 per side, unique ids and offsets', () => {
    expect(b.pins.length).toBe(40);
    expect(col('left').length).toBe(20);
    expect(col('right').length).toBe(20);
    expect(new Set(b.pins.map((p) => p.id)).size).toBe(40);
    for (const s of ['left', 'right'] as const) { const o = col(s).map((p) => p.offset); expect(new Set(o).size).toBe(o.length); }
  });
  it('every physical pin 1 to 40 has the figure label (GP pins by gpio number, ground pins by type)', () => {
    for (let n = 1; n <= 40; n++) {
      const p = physical(n);
      const want = FIG[n];
      if (want.startsWith('GP')) expect(p.gpioNumber, `pin ${n}`).toBe(Number(want.slice(2)));
      else if (want === 'GND' || want === 'AGND') expect(p.type, `pin ${n}`).toBe('gnd');
      else expect(p.id, `pin ${n}`).toBe(want);
    }
    expect(physical(33).id).toBe('AGND');
  });
  it('GPIO numbers are unique, GP0 to GP22 and GP26 to GP28 only', () => {
    const g = b.pins.filter((p) => p.gpioNumber !== undefined).map((p) => p.gpioNumber!).sort((x, y) => x - y);
    expect(new Set(g).size).toBe(g.length);
    expect(g).toEqual([...Array(23).keys(), 26, 27, 28]);
  });
  it('on-board GPIO23, 24, 25 and 29 are not on the header; the LED is GPIO25', () => {
    for (const n of [23, 24, 25, 29]) expect(b.pins.some((p) => p.gpioNumber === n), `GPIO${n}`).toBe(false);
    expect(b.builtInLedGpio).toBe(25);
  });
  it('power and control pins', () => {
    for (const id of ['VBUS', 'VSYS', '3V3']) expect(b.pins.find((p) => p.id === id)!.type, id).toBe('vcc');
    for (const id of ['3V3_EN', 'ADC_VREF', 'RUN']) expect(b.pins.find((p) => p.id === id)!.type, id).toBe('passive');
    expect(b.pins.filter((p) => p.type === 'gnd').length).toBe(8);
  });
  it('ADC0 to ADC2 on GP26 to GP28', () => {
    expect([26, 27, 28].map((n) => b.pins.find((p) => p.gpioNumber === n)!.type)).toEqual(['adc', 'adc', 'adc']);
    expect([26, 27, 28].map((n) => b.pins.find((p) => p.gpioNumber === n)!.adcChannel)).toEqual([0, 1, 2]);
  });
  it('default functions in the figure: UART0 GP0/GP1, I2C0 GP4/GP5, SPI0 GP16 RX, GP17 CSn, GP18 SCK, GP19 TX', () => {
    const t = (n: number) => b.pins.find((p) => p.gpioNumber === n)!.type;
    expect([t(0), t(1)]).toEqual(['uart_tx', 'uart_rx']);
    expect([t(4), t(5)]).toEqual(['i2c_sda', 'i2c_scl']);
    expect([t(16), t(17), t(18), t(19)]).toEqual(['spi_miso', 'spi_cs', 'spi_sck', 'spi_mosi']);
  });
  it('3.3 V logic, not 5 V tolerant', () => {
    expect(b.operatingVoltage).toBe(3.3);
    expect(b.fiveVoltTolerantDefault).toBe(false);
  });
  it('card exists with label and UNVERIFIED lines, and its datasheet URL is in the ledger', () => {
    expect(card).toContain('`generic-model`');
    expect(card).toContain('UNVERIFIED');
    expect(card).toContain('Windows and macOS are unverified');
    expect(card).toContain(URL);
    expect(ledger).toContain(URL);
  });
});
