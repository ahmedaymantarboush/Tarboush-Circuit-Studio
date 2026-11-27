// Adafruit Feather nRF52840 Express header against the official Adafruit pinout PDF, opened and rendered 2026-11-27:
//   https://raw.githubusercontent.com/adafruit/Adafruit-nRF52-Bluefruit-Feather-PCB/master/Adafruit%20Feather%20nRF52840%20pinout.pdf
// Left header (16 pins): RESET, 3.3V, AREF (A7, P0.31), GND, A0 P0.04, A1 P0.05, A2 P0.30, A3 P0.28, A4 P0.02, A5 P0.03, SCK P0.14 (26), MOSI P0.13 (25), MISO P0.15 (24),
//   RX P0.24 (1), TX P0.25 (0), D2 P0.10 (2, NFC2).
// Right header (12 pins): VBAT, EN, VBUS, D13 P1.09, D12 P0.08, D11 P0.06, D10 P0.27, D9 P0.26, D6 P0.07, D5 P1.08, SCL P0.11 (23), SDA P0.12 (22).
// Not on a header: D3 red LED (P1.15), D4 blue LED (P1.10), D7 switch (P1.02), D8 NeoPixel (P0.16), D20 / A6 battery monitor (P0.29), NFC1 (P0.09).
// Also: Adafruit learn guide "Introducing the Adafruit nRF52840 Feather", Pinouts page (D2/NFC2 shipped as GPIO; any GPIO can be PWM; 3V, Bat, En, USB power pins).
// UNVERIFIED: no nRF52840 firmware runs on a real core here; the NFC function of D2 is not modelled.
import { readFileSync } from 'fs';
import { describe, expect, it } from 'vitest';
import { MCU_CATALOG } from '../catalog/mcuCatalog';

const b: any = MCU_CATALOG.find((x) => x.kind === 'nrf52840-feather')!;
const col = (s: 'left' | 'right') => b.pins.filter((p: any) => p.side === s).sort((x: any, y: any) => x.offset - y.offset);
const byId = (id: string) => b.pins.find((p: any) => p.id === id);
const PDF = 'https://raw.githubusercontent.com/adafruit/Adafruit-nRF52-Bluefruit-Feather-PCB/master/Adafruit%20Feather%20nRF52840%20pinout.pdf';

describe('Feather nRF52840 header against the official pinout PDF', () => {
  it('left header is 16 pins in the PDF order, ending with D2', () => {
    expect(col('left').map((p: any) => p.id)).toEqual(['RST', '3V3', 'AREF', 'GND', 'A0', 'A1', 'A2', 'A3', 'A4', 'A5', 'D26', 'D25', 'D24', 'D1', 'D0', 'D2']);
  });
  it('right header is 12 pins in the PDF order', () => {
    expect(col('right').map((p: any) => p.id)).toEqual(['VBAT', 'EN', 'USB', 'D13', 'D12', 'D11', 'D10', 'D9', 'D6', 'D5', 'D23', 'D22']);
  });
  it('D2 is nRF P0.10 (NFC2), Arduino number 2, a plain GPIO as shipped', () => {
    const p = byId('D2');
    expect([p.gpioNumber, p.type]).toEqual([2, 'gpio']);
    expect(p.label).toContain('P0.10');
    expect(p.label).toContain('NFC2');
  });
  it('the pins that are not on a header are not in the catalog (D3, D4, D7, D8, D20, D21 as ids)', () => {
    for (const id of ['D3', 'D4', 'D7', 'D8', 'D20', 'D21', 'D33']) expect(byId(id)).toBeUndefined();
  });
  it('the power pins have the right types: VBAT and USB (VBUS) are supply, 3V3 is supply, EN is passive, RST is passive, GND is ground', () => {
    expect([byId('VBAT').type, byId('USB').type, byId('3V3').type]).toEqual(['vcc', 'vcc', 'vcc']);
    expect([byId('EN').type, byId('RST').type]).toEqual(['passive', 'passive']);
    expect(byId('GND').type).toBe('gnd');
  });
  it('28 header pins in all', () => {
    expect(b.pins).toHaveLength(28);
  });
  it('AREF is A7 on P0.31 and is not an ADC pin here (the guide: AREF is not available for use with the ADC)', () => {
    expect(byId('AREF').label).toContain('P0.31');
    expect(byId('AREF').type).toBe('passive');
  });
});

describe('Feather nRF52840 card and ledger', () => {
  const card = readFileSync(`${__dirname}/../../docs/validation/boards/nrf52840-feather.md`, 'utf8');
  const ledger = readFileSync(`${__dirname}/../../docs/ledgers/sources.json`, 'utf8');
  it('the card has the seven sections, the generic-model label, UNVERIFIED notes, and the pinout PDF is in the ledger', () => {
    for (const h of ['## Part', '## Accuracy label', '## Sources', '## Model', '## Test cases', '## Known limits', '## Status']) expect(card).toContain(h);
    expect(card).toContain('`generic-model`');
    expect(card).toMatch(/UNVERIFIED/);
    expect(card).toMatch(/Windows and macOS are unverified/);
    expect(card).toContain(PDF);
    expect(ledger).toContain(PDF);
  });
  it('the Adafruit core files are recorded as LGPL idea-reference-only, not proprietary', () => {
    const entries = JSON.parse(ledger).entries as any[];
    for (const f of ['variant.h', 'variant.cpp']) {
      const e = entries.find((x) => String(x.url).endsWith(`feather_nrf52840_express/${f}`));
      expect([f, e.licence, e.use, e.allowedInRepo]).toEqual([f, 'LGPL-2.1-or-later', 'idea-reference-only', false]);
    }
  });
});
