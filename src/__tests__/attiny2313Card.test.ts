// ATtiny2313A bare chip: front-page numbers and the card, against the Microchip datasheet doc8246 (ATtiny2313A/4313), opened 2026-11-27:
//   https://ww1.microchip.com/downloads/en/DeviceDoc/doc8246.pdf
// Front page: 2/4 KB flash (ATtiny2313A is the 2 KB part), 128/256 B SRAM (128 B), 18 programmable I/O lines, 1.8 to 5.5 V, 20 MHz at 4.5 to 5.5 V, no ADC, full duplex USART, USI.
// The pin-by-pin check against Figure 1-1 is in attiny2313Pins.test.ts (it was written from the same figure). This file adds the front-page numbers, the 18 I/O count, the
// USART and PWM roles against the figure, and the card.
// UNVERIFIED: the catalog numbers (PA0..PA2 = 0..2, PB0..PB7 = 8..15, PD0..PD6 = 16..22) are a port-order convention; no ATtiny Arduino core was opened.
import { readFileSync } from 'fs';
import { describe, expect, it } from 'vitest';
import { MCU_CATALOG } from '../catalog/mcuCatalog';

const b: any = MCU_CATALOG.find((x) => x.kind === 'attiny2313-dip20')!;
const byId = (id: string) => b.pins.find((p: any) => p.id === id);
const URL = 'https://ww1.microchip.com/downloads/en/DeviceDoc/doc8246.pdf';

describe('ATtiny2313A DIP-20 front page numbers', () => {
  it('2 KB flash, 128 B SRAM, 20 MHz at 5 V, inside the 20 MHz grade', () => {
    expect([b.flashKb, b.ramKb, b.operatingVoltage]).toEqual([2, 0.125, 5]);
    expect(b.clockMhz).toBeLessThanOrEqual(20);
  });
  it('20 pins, 18 I/O pins (PA0 to PA2, PB0 to PB7, PD0 to PD6 is 18 including PA2 as RESET), no ADC pin', () => {
    expect(b.pins).toHaveLength(20);
    expect(b.pins.filter((p: any) => p.avrPort)).toHaveLength(18);
    expect(b.pins.filter((p: any) => p.adcChannel !== undefined || p.type === 'adc')).toHaveLength(0);
  });
  it('port, bit and number follow the stated convention for every I/O pin', () => {
    const base: Record<string, number> = { A: 0, B: 8, D: 16 };
    for (const p of b.pins.filter((q: any) => q.avrPort)) expect([p.id, p.gpioNumber]).toEqual([p.id, base[p.avrPort] + p.avrBit]);
  });
  it('the figure marks PD0 RXD, PD1 TXD, PB5 MOSI/SDA, PB6 MISO, PB7 SCK/SCL, OC0A PB2, OC1A PB3, OC1B PB4, OC0B PD5, PA2 RESET', () => {
    expect([byId('PD0').type, byId('PD1').type, byId('PB6').type]).toEqual(['uart_rx', 'uart_tx', 'spi_miso']);
    expect([byId('PB5').type, byId('PB7').type]).toEqual(['i2c_sda', 'i2c_scl']);
    for (const id of ['PB2', 'PB3', 'PB4', 'PD5']) expect(byId(id).type).toBe('pwm');
    expect(byId('PA2').label).toMatch(/RESET/);
  });
});

describe('ATtiny2313A card and ledger', () => {
  const card = readFileSync(`${__dirname}/../../docs/validation/boards/attiny2313-dip20.md`, 'utf8');
  const ledger = readFileSync(`${__dirname}/../../docs/ledgers/sources.json`, 'utf8');
  it('the card has the seven sections, the generic-model label, UNVERIFIED notes, and the datasheet URL is in the ledger', () => {
    for (const h of ['## Part', '## Accuracy label', '## Sources', '## Model', '## Test cases', '## Known limits', '## Status']) expect(card).toContain(h);
    expect(card).toContain('`generic-model`');
    expect(card).toMatch(/UNVERIFIED/);
    expect(card).toMatch(/Windows and macOS are unverified/);
    expect(card).toContain(URL);
    expect(ledger).toContain(URL);
  });
});
