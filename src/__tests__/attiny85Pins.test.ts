// ATtiny85 bare chip, 8-pin PDIP, against the Microchip datasheet 2586Q (ATtiny25/45/85), Figure 1-1, opened 2026-11-27:
//   https://ww1.microchip.com/downloads/en/DeviceDoc/Atmel-2586-AVR-8-bit-Microcontroller-ATtiny25-ATtiny45-ATtiny85_Datasheet.pdf
// Pins: 1 PB5 (PCINT5/RESET/ADC0/dW), 2 PB3 (PCINT3/XTAL1/CLKI/OC1B/ADC3), 3 PB4 (PCINT4/XTAL2/CLKO/OC1B/ADC2), 4 GND, 5 PB0 (MOSI/DI/SDA/AIN0/OC0A/OC1A/AREF/PCINT0),
//   6 PB1 (MISO/DO/AIN1/OC0B/OC1A/PCINT1), 7 PB2 (SCK/USCK/SCL/ADC1/T0/INT0/PCINT2), 8 VCC.
// ADC channels: ADC0 = PB5, ADC1 = PB2, ADC2 = PB4, ADC3 = PB3. Front page: 8 KB flash, 512 B SRAM, 10-bit ADC, 2.7 to 5.5 V (ATtiny85), 20 MHz at 4.5 to 5.5 V.
// The catalog gpio number is the port bit (PB0..PB5 = 0..5), the numbering of the usual ATtiny Arduino cores. UNVERIFIED: no Arduino core was opened for that numbering.
// UNVERIFIED: analogWrite on this kind is loud (PWM pin table not modelled), no timer behaviour is tested here. The RSTDISBL fuse (PB5 as I/O) is not modelled.
import { readFileSync } from 'fs';
import { describe, expect, it } from 'vitest';
import { MCU_CATALOG } from '../catalog/mcuCatalog';
import { SimulationEngine } from '../simulation/simulationEngine';

const b: any = MCU_CATALOG.find((x) => x.kind === 'attiny85-dip8')!;
const col = (s: 'left' | 'right') => b.pins.filter((p: any) => p.side === s).sort((x: any, y: any) => x.offset - y.offset);
const byId = (id: string) => b.pins.find((p: any) => p.id === id);
const URL = 'https://ww1.microchip.com/downloads/en/DeviceDoc/Atmel-2586-AVR-8-bit-Microcontroller-ATtiny25-ATtiny45-ATtiny85_Datasheet.pdf';
const wire = (id: string, a: [string, string], c: [string, string]) => ({ id, from: { nodeId: a[0], pinId: a[1] }, to: { nodeId: c[0], pinId: c[1] } });
function read(pin: string, expr: string) {
  const e = new SimulationEngine({ format: 'tarboush-project', version: 1, exportedAt: '', name: 't', activeBoardId: 'b',
    boards: [{ id: 'b', boardKind: 'attiny85-dip8', x: 0, y: 0, activeFileGroupId: 'g', languageMode: 'arduino', serialBaudRate: 9600, libraries: [] }],
    fileGroups: { g: [{ name: 'main.ino', content: `void setup(){ Serial.begin(9600); delay(30); Serial.println(analogRead(${expr})); }\nvoid loop(){}` }] },
    components: [{ id: 'pot', kind: 'potentiometer', x: 300, y: 0, props: { position: 0.5 } }],
    wires: [wire('a', ['b', 'VCC'], ['pot', 'VCC']), wire('c', ['b', 'GND'], ['pot', 'GND']), wire('d', ['b', pin], ['pot', 'SIG'])] } as any);
  for (let i = 0; i < 25; i++) e.step(20);
  return Number(((Object.values(e.getSerialLogs() as Record<string, string>)[0] ?? '').split(/\r?\n/).filter(Boolean)[0]) ?? NaN);
}

describe('ATtiny85 DIP-8 against datasheet Figure 1-1', () => {
  it('left column is pins 1 to 4 and right column is pins 8 down to 5', () => {
    expect(col('left').map((p: any) => p.id)).toEqual(['PB5', 'PB3', 'PB4', 'GND']);
    expect(col('right').map((p: any) => p.id)).toEqual(['VCC', 'PB2', 'PB1', 'PB0']);
    expect(col('left').map((p: any) => Number(p.label.split(' ')[0]))).toEqual([1, 2, 3, 4]);
    expect(col('right').map((p: any) => Number(p.label.split(' ')[0]))).toEqual([8, 7, 6, 5]);
  });
  it('port, bit and number of the six I/O pins', () => {
    for (let n = 0; n <= 5; n++) { const p = byId(`PB${n}`); expect([p.avrPort, p.avrBit, p.gpioNumber]).toEqual(['B', n, n]); }
    expect(b.pins.filter((p: any) => p.avrPort)).toHaveLength(6);
    expect(b.pins).toHaveLength(8);
  });
  it('ADC0 is PB5, ADC1 is PB2, ADC2 is PB4, ADC3 is PB3, and no other pin has an ADC channel', () => {
    expect([byId('PB5').adcChannel, byId('PB2').adcChannel, byId('PB4').adcChannel, byId('PB3').adcChannel]).toEqual([0, 1, 2, 3]);
    expect(b.pins.filter((p: any) => p.adcChannel !== undefined)).toHaveLength(4);
  });
  it('roles: USI SDA on PB0, SCL on PB2, PWM on PB1; PB5 label names RST and A0', () => {
    expect([byId('PB0').type, byId('PB2').type, byId('PB1').type]).toEqual(['i2c_sda', 'i2c_scl', 'pwm']);
    expect(byId('PB5').label).toMatch(/RST/);
    expect(byId('PB5').label).toMatch(/A0/);
  });
  it('supply and ground', () => {
    expect([byId('VCC').type, byId('GND').type]).toEqual(['vcc', 'gnd']);
  });
  it('front-page numbers: 8 KB flash, 512 B SRAM, 20 MHz at 4.5 to 5.5 V', () => {
    expect([b.flashKb, b.ramKb, b.operatingVoltage]).toEqual([8, 0.5, 5]);
    expect(b.clockMhz).toBeLessThanOrEqual(20);
  });
});

describe('ATtiny85 analogRead follows the ADC channels', () => {
  it('analogRead(A0) and analogRead(0) read a pot on PB5 (ADC0)', () => {
    for (const x of ['A0', '0']) { const v = read('PB5', x); expect([x, v > 505 && v < 518]).toEqual([x, true]); }
  });
  it('analogRead(A1) reads PB2, analogRead(A2) reads PB4, analogRead(A3) reads PB3', () => {
    for (const [pin, x] of [['PB2', 'A1'], ['PB4', 'A2'], ['PB3', 'A3']]) { const v = read(pin, x); expect([x, v > 505 && v < 518]).toEqual([x, true]); }
  });
});

describe('ATtiny85 card and ledger', () => {
  const card = readFileSync(`${__dirname}/../../docs/validation/boards/attiny85-dip8.md`, 'utf8');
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
