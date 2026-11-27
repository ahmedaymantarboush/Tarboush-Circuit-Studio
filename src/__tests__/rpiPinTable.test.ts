// Raspberry Pi 40-pin header, sources opened 2026-11-27:
//  - Raspberry Pi docs source file "GPIO on Raspberry Pi" (adoc on GitHub; it holds the table "Pin names, types, and typical functions", pins 1 to 40, and says pins 27 and 28 are ID_SD and ID_SC):
//    https://github.com/raspberrypi/documentation/blob/master/documentation/asciidoc/computers/raspberry-pi/gpio-on-raspberry-pi.adoc
//    QA reports the rendered docs page shows only the figure, the counts and pins 27/28 as text, so the full pin order is NOT claimed from the rendered page.
//  - Full pin order, names and peripheral functions corroborated by pinout.xyz (third party, not Raspberry Pi): https://pi.pinout.xyz/
//  - Raspberry Pi 4 datasheet 5.1.2 GPIO alternate functions (SDA1/SCL1, SPI0, TXD0/RXD0, PWM0/PWM1):
//    https://datasheets.raspberrypi.com/rpi4/raspberry-pi-4-datasheet.pdf
// The four catalog boards (3B+, 4B, 5, Zero 2 W) share one layout. This test checks every one of the 40 pins of each board against the table, so the reuse is
// verified, not assumed. It passes on the old code too: the shared layout was already right, so no catalog change was needed.
// UNVERIFIED: the Zero 2 W header is an unpopulated footprint on the real board (product brief); the model draws it populated.
import { readFileSync } from 'fs';
import { describe, expect, it } from 'vitest';
import { MCU_CATALOG } from '../catalog/mcuCatalog';

const TABLE: [number, string][] = [[1, '3V3'], [2, '5V'], [3, 'GP2'], [4, '5V'], [5, 'GP3'], [6, 'GND'], [7, 'GP4'], [8, 'GP14'], [9, 'GND'], [10, 'GP15'], [11, 'GP17'], [12, 'GP18'], [13, 'GP27'], [14, 'GND'], [15, 'GP22'], [16, 'GP23'], [17, '3V3'], [18, 'GP24'], [19, 'GP10'], [20, 'GND'], [21, 'GP9'], [22, 'GP25'], [23, 'GP11'], [24, 'GP8'], [25, 'GND'], [26, 'GP7'], [27, 'GP0'], [28, 'GP1'], [29, 'GP5'], [30, 'GND'], [31, 'GP6'], [32, 'GP12'], [33, 'GP13'], [34, 'GND'], [35, 'GP19'], [36, 'GP16'], [37, 'GP26'], [38, 'GP20'], [39, 'GND'], [40, 'GP21']];
const KINDS = ['rpi-3b', 'rpi-4b', 'rpi-5', 'rpi-zero-2w'];
// Function column of the same table and the datasheet alternate-function table, for the pins that name one peripheral.
const TYPES: Record<string, string> = { GP2: 'i2c_sda', GP3: 'i2c_scl', GP14: 'uart_tx', GP15: 'uart_rx', GP10: 'spi_mosi', GP9: 'spi_miso', GP11: 'spi_sck', GP8: 'spi_cs', GP7: 'spi_cs', GP12: 'pwm', GP13: 'pwm', GP18: 'pwm' };
const ledger = readFileSync(`${__dirname}/../../docs/ledgers/sources.json`, 'utf8');
const URLS = ['https://github.com/raspberrypi/documentation/blob/master/documentation/asciidoc/computers/raspberry-pi/gpio-on-raspberry-pi.adoc', 'https://datasheets.raspberrypi.com/rpi4/raspberry-pi-4-datasheet.pdf', 'https://pi.pinout.xyz/'];

describe.each(KINDS)('%s 40-pin header against the Raspberry Pi pin table', (k) => {
  const pins = MCU_CATALOG.find((b) => b.kind === k)!.pins;
  const at = (n: number) => pins.find((p) => p.label.startsWith(`${n} `))!;
  it('has pins 1 to 40 and odd pins on the left, even pins on the right, in order', () => {
    expect(pins).toHaveLength(40);
    for (const side of ['left', 'right'] as const) {
      const col = pins.filter((p) => p.side === side).sort((a, b) => a.offset - b.offset);
      expect(col.map((p) => Number(p.label.split(' ')[0]))).toEqual(Array.from({ length: 20 }, (_, i) => (side === 'left' ? 2 * i + 1 : 2 * i + 2)));
    }
  });
  it.each(TABLE)('pin %i is %s', (n, name) => {
    const p = at(n);
    if (name === '3V3') { expect(p.type).toBe('vcc'); expect(p.id).toMatch(/^3V3/); }
    else if (name === '5V') { expect(p.type).toBe('vcc'); expect(p.id).toMatch(/^5V/); }
    else if (name === 'GND') expect(p.type).toBe('gnd');
    else {
      expect(p.gpioNumber).toBe(Number(name.slice(2)));
      if (TYPES[name]) expect(p.type).toBe(TYPES[name]);
    }
  });
});

describe('Raspberry Pi 40-pin cards', () => {
  it.each(KINDS)('%s card exists, is labelled and the sources are in the ledger', (k) => {
    const card = readFileSync(`${__dirname}/../../docs/validation/boards/${k}.md`, 'utf8');
    expect(card).toContain('`generic-model`');
    for (const u of URLS) { expect(card).toContain(u); expect(ledger).toContain(u); }
  });
  it('the Zero 2 W card names the unpopulated header as UNVERIFIED in the model', () => {
    expect(readFileSync(`${__dirname}/../../docs/validation/boards/rpi-zero-2w.md`, 'utf8')).toMatch(/UNVERIFIED: the Zero 2 W header is an unpopulated footprint/);
  });
});
