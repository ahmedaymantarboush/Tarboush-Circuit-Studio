// BBC micro:bit edge connector, from the micro:bit "Edge connector and pinout" page (opened 2026-11-26): table 1 is the V2 board
// (nRF52833, MCU pins P0.xx and P1.xx), table 2 is the V1 board (nRF51822). The page labels the tables with V2 and V1 tabs (V2 first):
// only the nRF52833 has a port 1.
import { describe, expect, it } from 'vitest';
import { getBoardDefinition } from '../catalog/mcuCatalog';

// software pin -> MCU pin
const V2: Record<number, string> = { 0: 'P0.02', 1: 'P0.03', 2: 'P0.04', 3: 'P0.31', 4: 'P0.28', 5: 'P0.14', 6: 'P1.05', 7: 'P0.11', 8: 'P0.10', 9: 'P0.09', 10: 'P0.30', 11: 'P0.23', 12: 'P0.12', 13: 'P0.17', 14: 'P0.01', 15: 'P0.13', 16: 'P1.02', 19: 'P0.26', 20: 'P1.00' };
const V1: Record<number, string> = { 0: 'P0.03', 1: 'P0.02', 2: 'P0.01', 3: 'P0.04', 4: 'P0.05', 5: 'P0.17', 6: 'P0.12', 7: 'P0.11', 8: 'P0.18', 9: 'P0.10', 10: 'P0.06', 11: 'P0.26', 12: 'P0.20', 13: 'P0.23', 14: 'P0.22', 15: 'P0.21', 16: 'P0.16', 19: 'P0.00', 20: 'P0.30' };
const LED_V2: Record<number, string> = { 3: 'column 3', 4: 'column 1', 6: 'column 4', 7: 'column 2', 10: 'column 5' };
const LED_V1: Record<number, string> = { 3: 'column 1', 4: 'column 2', 6: 'column 9', 7: 'column 8', 9: 'column 7', 10: 'column 3' };

const pinsOf = (k: string) => getBoardDefinition(k).pins as any[];
const sw = (k: string, n: number) => pinsOf(k).find((p) => p.id === `P${n}`);

describe.each([['microbit-v2', V2, LED_V2], ['microbit-v1', V1, LED_V1]] as const)('%s edge connector', (kind, mcu, led) => {
  it('has P0..P16, P19, P20, 3V and GND, and nothing else', () => {
    const ids = pinsOf(kind).map((p) => p.id).sort();
    const want = [...Object.keys(mcu).map((n) => `P${n}`), '3V', 'GND'].sort();
    expect(ids).toEqual(want);
  });
  it('every GPIO names its nRF pin from the table', () => {
    for (const [n, m] of Object.entries(mcu)) expect(String(sw(kind, Number(n)).strappingNote)).toContain(m);
  });
  it('gpioNumber is the micro:bit pin number', () => {
    for (const n of Object.keys(mcu)) expect(sw(kind, Number(n)).gpioNumber).toBe(Number(n));
  });
  it('SPI on P13/P14/P15, I2C on P19/P20, analog on P0..P4 and P10', () => {
    expect([13, 14, 15].map((n) => sw(kind, n).type)).toEqual(['spi_sck', 'spi_miso', 'spi_mosi']);
    expect([19, 20].map((n) => sw(kind, n).type)).toEqual(['i2c_scl', 'i2c_sda']);
    for (const n of [0, 1, 2, 3, 4, 10]) expect(sw(kind, n).type).toBe('adc');
    for (const n of [5, 6, 7, 8, 9, 11, 12, 16]) expect(sw(kind, n).type).toBe('gpio');
  });
  it('pins shared with the LED matrix say which column', () => {
    for (const [n, c] of Object.entries(led)) expect(String(sw(kind, Number(n)).strappingNote)).toContain(`LED display ${c}`);
    for (const n of Object.keys(mcu).map(Number).filter((n) => !(n in led))) expect(String(sw(kind, n).strappingNote)).not.toContain('LED display');
  });
  it('buttons A and B on P5 and P11, accessibility pin on P12', () => {
    expect(String(sw(kind, 5).strappingNote)).toContain('Button A');
    expect(String(sw(kind, 11).strappingNote)).toContain('Button B');
    expect(String(sw(kind, 12).strappingNote)).toContain('accessibility');
  });
  it('3V is a supply pin and GND is ground', () => {
    expect(pinsOf(kind).find((p) => p.id === '3V').type).toBe('vcc');
    expect(pinsOf(kind).find((p) => p.id === 'GND').type).toBe('gnd');
  });
});

describe('the two boards differ where the page says they do', () => {
  it('P9 is on the LED display in V1 only; V2 pins 8 and 9 can be NFC', () => {
    expect(String(sw('microbit-v1', 9).strappingNote)).toContain('LED display column 7');
    expect(String(sw('microbit-v2', 9).strappingNote)).not.toContain('LED display');
    expect(String(sw('microbit-v2', 9).strappingNote)).toContain('NFC');
    expect(String(sw('microbit-v2', 8).strappingNote)).toContain('NFC');
    expect(String(sw('microbit-v1', 9).strappingNote)).not.toContain('NFC');
    expect(String(sw('microbit-v1', 8).strappingNote)).not.toContain('NFC');
  });
  it('V1 is the nRF51822 Cortex-M0, 16 MHz, 256 KB flash, 16 KB RAM (1.5 revision page)', () => {
    const d = getBoardDefinition('microbit-v1');
    expect([d.cpu, d.clockMhz, d.flashKb, d.ramKb]).toEqual(['Nordic nRF51822 Cortex-M0', 16, 256, 16]);
    expect(d.operatingVoltage).toBe(3.3);
  });
  it('V2 keeps its catalog name and is no longer drawn with the Arduino Nano header', () => {
    expect(getBoardDefinition('microbit-v2').shortName).toBe('micro:bit v2');
    expect(pinsOf('microbit-v2').some((p) => /^D\d|^A\d/.test(p.id))).toBe(false);
  });
});
