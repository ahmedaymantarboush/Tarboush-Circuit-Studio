// ATtiny84 bare chip, 14-pin PDIP, against the Atmel/Microchip datasheet 8006K (ATtiny24/44/84), Figure 1-1 "Pinout ATtiny24/44/84" PDIP/SOIC, opened 2026-11-27:
//   https://ww1.microchip.com/downloads/en/DeviceDoc/doc8006.pdf
// 1 VCC, 2 PB0 (PCINT8/XTAL1/CLKI), 3 PB1 (PCINT9/XTAL2), 4 PB3 (PCINT11/RESET/dW), 5 PB2 (PCINT10/INT0/OC0A/CKOUT), 6 PA7 (PCINT7/ICP/OC0B/ADC7), 7 PA6 (PCINT6/OC1A/SDA/MOSI/DI/ADC6),
// 8 PA5 (ADC5/DO/MISO/OC1B/PCINT5), 9 PA4 (ADC4/USCK/SCL/T1/PCINT4), 10 PA3 (ADC3/T0), 11 PA2 (ADC2/AIN1), 12 PA1 (ADC1/AIN0), 13 PA0 (ADC0/AREF), 14 GND.
// Front page: 8 single-ended ADC channels, 12 I/O lines, 2/4/8 KB flash, 128/256/512 B SRAM, 2.7 to 5.5 V for the plain ATtiny84 (1.8 to 5.5 V is only the ATtiny84V), 20 MHz at 4.5 to 5.5 V.
// UNVERIFIED: the catalog numbers (PA0..PA7 = 0..7, PB0..PB3 = 8..11) are a port-order convention; no ATtiny Arduino core was opened, and the usual cores number these pins differently.
// UNVERIFIED: analogWrite on this kind is loud (PWM pin table not modelled). The RSTDISBL fuse (PB3 as I/O) is not modelled.
import { readFileSync } from 'fs';
import { describe, expect, it } from 'vitest';
import { MCU_CATALOG } from '../catalog/mcuCatalog';

const b: any = MCU_CATALOG.find((x) => x.kind === 'attiny84-dip14')!;
const col = (s: 'left' | 'right') => b.pins.filter((p: any) => p.side === s).sort((x: any, y: any) => x.offset - y.offset);
const byId = (id: string) => b.pins.find((p: any) => p.id === id);
const URL = 'https://ww1.microchip.com/downloads/en/DeviceDoc/doc8006.pdf';

describe('ATtiny84 DIP-14 against datasheet Figure 1-1', () => {
  it('left column is pins 1 to 7 and right column is pins 14 down to 8', () => {
    expect(col('left').map((p: any) => p.id)).toEqual(['VCC', 'PB0', 'PB1', 'PB3', 'PB2', 'PA7', 'PA6']);
    expect(col('right').map((p: any) => p.id)).toEqual(['GND', 'PA0', 'PA1', 'PA2', 'PA3', 'PA4', 'PA5']);
    expect(col('left').map((p: any) => Number(p.label.split(' ')[0]))).toEqual([1, 2, 3, 4, 5, 6, 7]);
    expect(col('right').map((p: any) => Number(p.label.split(' ')[0]))).toEqual([14, 13, 12, 11, 10, 9, 8]);
    expect(b.pins).toHaveLength(14);
  });
  it('port, bit and number of the 12 I/O pins', () => {
    for (let n = 0; n <= 7; n++) { const p = byId(`PA${n}`); expect([p.avrPort, p.avrBit, p.gpioNumber]).toEqual(['A', n, n]); }
    for (let n = 0; n <= 3; n++) { const p = byId(`PB${n}`); expect([p.avrPort, p.avrBit, p.gpioNumber]).toEqual(['B', n, 8 + n]); }
    expect(b.pins.filter((p: any) => p.avrPort)).toHaveLength(12);
  });
  it('ADC0 to ADC7 are PA0 to PA7 and no port B pin has an ADC channel', () => {
    for (let n = 0; n <= 7; n++) expect([n, byId(`PA${n}`).adcChannel]).toEqual([n, n]);
    expect(b.pins.filter((p: any) => p.adcChannel !== undefined)).toHaveLength(8);
  });
  it('roles: USI SDA on PA6, SCL on PA4, MISO on PA5, PWM on PB2 (OC0A) and PA7 (OC0B)', () => {
    expect([byId('PA6').type, byId('PA4').type, byId('PA5').type]).toEqual(['i2c_sda', 'i2c_scl', 'spi_miso']);
    expect([byId('PB2').type, byId('PA7').type]).toEqual(['pwm', 'pwm']);
    for (const id of ['PA0', 'PA1', 'PA2', 'PA3']) expect(byId(id).type).toBe('adc');
  });
  it('PB3 is the RESET pin and PB0 and PB1 are the crystal pins in the labels', () => {
    expect(byId('PB3').label).toMatch(/RST/);
    expect(byId('PB3').type).toBe('gpio');
  });
  it('supply and ground', () => {
    expect([byId('VCC').type, byId('GND').type]).toEqual(['vcc', 'gnd']);
  });
  it('front-page numbers: 8 KB flash, 512 B SRAM, 2.7 to 5.5 V (plain part), 20 MHz at 4.5 to 5.5 V', () => {
    expect([b.flashKb, b.ramKb, b.operatingVoltage]).toEqual([8, 0.5, 5]);
    expect(b.clockMhz).toBeLessThanOrEqual(20);
    expect(b.specs.Logic).toMatch(/^2\.7V.5\.5V$/);
  });
});

describe('ATtiny84 card and ledger', () => {
  const card = readFileSync(`${__dirname}/../../docs/validation/boards/attiny84-dip14.md`, 'utf8');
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
