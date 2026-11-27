// ATmega328P bare chip, 28-pin SPDIP, against the Microchip datasheet DS40002061B, Figure 1-1 "Pinout ATmega48A/PA/88A/PA/168A/PA/328/P" (28 SPDIP view), opened 2026-11-27:
//   https://ww1.microchip.com/downloads/en/DeviceDoc/ATmega48A-PA-88A-PA-168A-PA-328-P-DS-DS40002061B.pdf
// Left column pins 1 to 14: PC6/RESET PD0/RXD PD1/TXD PD2/INT0 PD3/INT1/OC2B PD4/XCK/T0 VCC GND PB6/XTAL1 PB7/XTAL2 PD5/OC0B/T1 PD6/OC0A/AIN0 PD7/AIN1 PB0/CLKO/ICP1.
// Right column pins 28 down to 15: PC5/ADC5/SCL PC4/ADC4/SDA PC3/ADC3 PC2/ADC2 PC1/ADC1 PC0/ADC0 GND AREF AVCC PB5/SCK PB4/MISO PB3/MOSI/OC2A PB2/SS/OC1B PB1/OC1A.
// The SPDIP has no ADC6 and ADC7 (datasheet 1.1.9; the figure shows them only on the 32-pin TQFP and 32-pin VQFN, not on the 28-pin VQFN).
// The catalog gpio number is the Arduino Uno number (PD0..PD7 = 0..7, PB0..PB5 = 8..13, PC0..PC5 = 14..19).
// UNVERIFIED: the numbers 20 (PB6), 21 (PB7) and 22 (PC6) are this simulator's convention. The Uno has no Arduino number for those pins and no Arduino core was opened for the bare chip.
// UNVERIFIED: analogWrite on this board is loud ("PWM pin table not modelled"), see the card; no timer behaviour is tested here.
import { readFileSync } from 'fs';
import { describe, expect, it } from 'vitest';
import { MCU_CATALOG } from '../catalog/mcuCatalog';

const b: any = MCU_CATALOG.find((x) => x.kind === 'atmega328p-dip28')!;
const col = (s: 'left' | 'right') => b.pins.filter((p: any) => p.side === s).sort((x: any, y: any) => x.offset - y.offset);
const byId = (id: string) => b.pins.find((p: any) => p.id === id);
const URL = 'https://ww1.microchip.com/downloads/en/DeviceDoc/ATmega48A-PA-88A-PA-168A-PA-328-P-DS-DS40002061B.pdf';

const LEFT = ['PC6', 'PD0', 'PD1', 'PD2', 'PD3', 'PD4', 'VCC', 'GND', 'PB6', 'PB7', 'PD5', 'PD6', 'PD7', 'PB0'];
const RIGHT = ['PC5', 'PC4', 'PC3', 'PC2', 'PC1', 'PC0', 'GND2', 'AREF', 'AVCC', 'PB5', 'PB4', 'PB3', 'PB2', 'PB1'];
// [port, bit, Uno number, type]
const IO: Record<string, [string, number, number, string]> = {
  PD0: ['D', 0, 0, 'uart_rx'], PD1: ['D', 1, 1, 'uart_tx'], PD2: ['D', 2, 2, 'gpio'], PD3: ['D', 3, 3, 'pwm'], PD4: ['D', 4, 4, 'gpio'],
  PD5: ['D', 5, 5, 'pwm'], PD6: ['D', 6, 6, 'pwm'], PD7: ['D', 7, 7, 'gpio'],
  PB0: ['B', 0, 8, 'gpio'], PB1: ['B', 1, 9, 'pwm'], PB2: ['B', 2, 10, 'spi_cs'], PB3: ['B', 3, 11, 'spi_mosi'], PB4: ['B', 4, 12, 'spi_miso'], PB5: ['B', 5, 13, 'spi_sck'],
  PB6: ['B', 6, 20, 'gpio'], PB7: ['B', 7, 21, 'gpio'],
  PC0: ['C', 0, 14, 'adc'], PC1: ['C', 1, 15, 'adc'], PC2: ['C', 2, 16, 'adc'], PC3: ['C', 3, 17, 'adc'], PC4: ['C', 4, 18, 'i2c_sda'], PC5: ['C', 5, 19, 'i2c_scl'],
};

describe('ATmega328P DIP-28 against datasheet Figure 1-1 (SPDIP)', () => {
  it('left column is pins 1 to 14 and right column is pins 28 down to 15, in the datasheet order', () => {
    expect(col('left').map((p: any) => p.id)).toEqual(LEFT);
    expect(col('right').map((p: any) => p.id)).toEqual(RIGHT);
    expect(col('left').map((p: any) => Number(p.label.split(' ')[0]))).toEqual(Array.from({ length: 14 }, (_, i) => i + 1));
    expect(col('right').map((p: any) => Number(p.label.split(' ')[0]))).toEqual(Array.from({ length: 14 }, (_, i) => 28 - i));
  });
  it('28 pins, unique ids, and no ADC6 or ADC7 (not on the SPDIP)', () => {
    expect(b.pins).toHaveLength(28);
    expect(new Set(b.pins.map((p: any) => p.id)).size).toBe(28);
    expect(b.pins.some((p: any) => p.adcChannel !== undefined && p.adcChannel > 5)).toBe(false);
  });
  it('the label of each pin names the datasheet function', () => {
    const want: Record<string, RegExp> = { PC6: /RST|RESET/, PD0: /RXD/, PD1: /TXD/, PD2: /INT0/, PB6: /XT/, PB7: /XT/, PC5: /SCL/, PC4: /SDA/, PB5: /SCK/, PB4: /MISO/, PB3: /MOSI/, PB2: /SS/, AREF: /AREF/, AVCC: /AVCC/ };
    for (const [id, re] of Object.entries(want)) expect([id, byId(id).label]).toEqual([id, expect.stringMatching(re)]);
  });
  it.each(Object.entries(IO))('%s: port, bit, Uno number and type', (id, [port, bit, num, type]) => {
    const p = byId(id);
    expect([p.avrPort, p.avrBit, p.gpioNumber, p.type]).toEqual([port, bit, num, type]);
  });
  it('22 I/O pins plus PC6, which is the RESET pin as shipped (the datasheet counts 23 programmable I/O lines with PC6)', () => {
    expect(b.pins.filter((p: any) => p.avrPort)).toHaveLength(22);
    expect(byId('PC6').type).toBe('passive');
    expect(byId('PC6').avrPort).toBeUndefined();
  });
  it('PC6 (the RESET pin) keeps simulator number 22 (convention, UNVERIFIED), after PC0 to PC5 = 14 to 19 and PB6, PB7 = 20, 21', () => {
    expect(byId('PC6').gpioNumber).toBe(22);
    expect([byId('PB6').gpioNumber, byId('PB7').gpioNumber]).toEqual([20, 21]);
  });
  it('ADC0 to ADC5 are PC0 to PC5', () => {
    for (let n = 0; n < 6; n++) expect([n, byId(`PC${n}`).adcChannel]).toEqual([n, n]);
    expect(b.pins.filter((p: any) => p.adcChannel !== undefined)).toHaveLength(6);
  });
  it('supply, ground and reference types', () => {
    for (const id of ['VCC', 'AVCC']) expect(byId(id).type).toBe('vcc');
    for (const id of ['GND', 'GND2']) expect(byId(id).type).toBe('gnd');
    expect(byId('AREF').type).toBe('passive');
  });
  it('catalog numbers from the datasheet front page: 1.8 to 5.5 V, 32 KB flash, 2 KB SRAM, 20 MHz at 4.5 to 5.5 V', () => {
    expect([b.flashKb, b.ramKb, b.operatingVoltage]).toEqual([32, 2, 5]);
    expect(b.clockMhz).toBeLessThanOrEqual(20);
    expect(b.specs.Logic).toMatch(/1\.8V.5\.5V/);
  });
});

describe('ATmega328P DIP-28 card and ledger', () => {
  const card = readFileSync(`${__dirname}/../../docs/validation/boards/atmega328p-dip28.md`, 'utf8');
  const ledger = readFileSync(`${__dirname}/../../docs/ledgers/sources.json`, 'utf8');
  it('the card has the seven sections, the generic-model label, the UNVERIFIED notes, and the datasheet URL is in the ledger', () => {
    for (const h of ['## Part', '## Accuracy label', '## Sources', '## Model', '## Test cases', '## Known limits', '## Status']) expect(card).toContain(h);
    expect(card).toContain('`generic-model`');
    expect(card).toMatch(/UNVERIFIED/);
    expect(card).toMatch(/Windows and macOS are unverified/);
    expect(card).toContain('28 SPDIP');
    expect(card).not.toMatch(/28 PDIP|28-pin PDIP/);
    expect(card).toContain('32-pin TQFP and 32-pin VQFN');
    expect(card).not.toMatch(/TQFP and VQFN only/);
    expect(card).toContain(URL);
    expect(ledger).toContain(URL);
  });
});
