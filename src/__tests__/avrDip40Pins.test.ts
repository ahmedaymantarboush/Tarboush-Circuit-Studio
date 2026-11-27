// ATmega16A and ATmega32A DIP-40 pinout (Figure 1-1, PDIP, pins 1 to 40), opened 2026-11-27:
//  - ATmega16A: https://ww1.microchip.com/downloads/en/DeviceDoc/Atmel-8154-8-bit-AVR-ATmega16A_Datasheet.pdf
//  - ATmega32A: https://www.microchip.com/content/dam/mchp/documents/OTH/ProductDocuments/DataSheets/ATmega32A-DataSheet-Complete-DS40002072A.pdf
// Both figures list the same 40 pins in the same order, so the catalog shares one layout. This test checks every pin of each board against the figure and the
// alternate functions it names (SS, MOSI, MISO, SCK, RXD, TXD, SCL, SDA, ADC0..7, OC0, OC1B, OC1A, OC2). Green on the old code by design: the layout was already right.
// UNVERIFIED: JTAG on PC2 to PC5 is a fuse (JTAGEN) and is NOT modelled; those four pins are plain GPIO here and no test covers JTAG behaviour.
// UNVERIFIED: no ATmega16A or ATmega32A program is run against these pins here beyond the existing avr tests.
// The catalog gpio number is the AVR port index: B 0..7, A 8..15, C 16..23, D 24..31 (port base + bit). The tests below pin that numbering and check it is unique.
import { readFileSync } from 'fs';
import { describe, expect, it } from 'vitest';
import { MCU_CATALOG } from '../catalog/mcuCatalog';

const LEFT = ["PB0", "PB1", "PB2", "PB3", "PB4", "PB5", "PB6", "PB7", "RESET", "VCC", "GND", "XTAL2", "XTAL1", "PD0", "PD1", "PD2", "PD3", "PD4", "PD5", "PD6"];
const RIGHT = ["PA0", "PA1", "PA2", "PA3", "PA4", "PA5", "PA6", "PA7", "AREF", "GND", "AVCC", "PC7", "PC6", "PC5", "PC4", "PC3", "PC2", "PC1", "PC0", "PD7"];
const TYPES: Record<string, string> = { PB3: 'pwm', PB4: 'spi_cs', PB5: 'spi_mosi', PB6: 'spi_miso', PB7: 'spi_sck', PD0: 'uart_rx', PD1: 'uart_tx', PC0: 'i2c_scl', PC1: 'i2c_sda', PD4: 'pwm', PD5: 'pwm', PD7: 'pwm', RESET: 'passive', XTAL1: 'passive', XTAL2: 'passive', AREF: 'passive', VCC: 'vcc', AVCC: 'vcc', GND: 'gnd' };
const KINDS = ['atmega16a-dip40', 'atmega32a-dip40'];
const URLS = ['https://ww1.microchip.com/downloads/en/DeviceDoc/Atmel-8154-8-bit-AVR-ATmega16A_Datasheet.pdf', 'https://www.microchip.com/content/dam/mchp/documents/OTH/ProductDocuments/DataSheets/ATmega32A-DataSheet-Complete-DS40002072A.pdf'];
const ledger = readFileSync(`${__dirname}/../../docs/ledgers/sources.json`, 'utf8');
const base = (id: string) => id.replace(/\d+$/, (m) => (id.startsWith('GND') ? '' : m));

describe.each(KINDS)('%s DIP-40 against the datasheet pinout', (k) => {
  const pins = MCU_CATALOG.find((b) => b.kind === k)!.pins;
  const col = (s: 'left' | 'right') => pins.filter((p) => p.side === s).sort((a, b) => a.offset - b.offset);
  it('left column is pins 1 to 20 and right column is pins 40 down to 21, in the datasheet order', () => {
    expect(col('left').map((p) => base(p.id))).toEqual(LEFT);
    expect(col('right').map((p) => base(p.id))).toEqual(RIGHT);
    expect(col('left').map((p) => Number(p.label.split(' ')[0]))).toEqual(Array.from({ length: 20 }, (_, i) => i + 1));
    expect(col('right').map((p) => Number(p.label.split(' ')[0]))).toEqual(Array.from({ length: 20 }, (_, i) => 40 - i));
  });
  it('ids are unique and there are 40 pins', () => {
    expect(new Set(pins.map((p) => p.id)).size).toBe(40);
  });
  it('gpio indices are unique, 0 to 31, one per port pin', () => {
    const g = pins.filter((p) => (p as any).avrPort).map((p) => p.gpioNumber);
    expect(g).toHaveLength(32);
    expect(new Set(g).size).toBe(32);
    expect([...g].sort((a, b) => Number(a) - Number(b))).toEqual(Array.from({ length: 32 }, (_, i) => i));
  });
  it.each([...LEFT, ...RIGHT].filter((n) => /^P[A-D]\d$/.test(n)))('%s has its port and bit, and the type the datasheet names', (n) => {
    const p = pins.find((x) => x.id === n)! as any;
    expect([p.avrPort, p.avrBit]).toEqual([n[1], Number(n[2])]);
    expect(p.type).toBe(TYPES[n] ?? (n[1] === 'A' ? 'adc' : 'gpio'));
    expect(p.gpioNumber).toBe({ B: 0, A: 8, C: 16, D: 24 }[n[1] as 'A'] + Number(n[2]));
    if (n[1] === 'A') expect(p.adcChannel).toBe(Number(n[2]));
  });
  it.each(Object.keys(TYPES).filter((n) => !/^P[A-D]\d$/.test(n)))('%s has type %s', (n) => {
    expect(pins.filter((p) => base(p.id) === n).every((p) => p.type === TYPES[n])).toBe(true);
  });
});

describe('DIP-40 cards', () => {
  it.each(KINDS)('%s card exists, is labelled and the sources are in the ledger', (k) => {
    const card = readFileSync(`${__dirname}/../../docs/validation/boards/${k}.md`, 'utf8');
    expect(card).toContain('`generic-model`');
    for (const u of URLS) { expect(card).toContain(u); expect(ledger).toContain(u); }
  });
});
