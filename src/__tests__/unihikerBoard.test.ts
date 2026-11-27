// UNIHIKER M10 edge connector. Sources (opened 2026-11-27):
//  - UNIHIKER M10 schematic (DFR0706), edge connector page: MISO/P14, MOSI/P15, SCK/P13, SDA/P20, SCL/P19, KA/P5, KB/P11, ADC/P0, ADC/P3, ADC/P4, pads P0..P16, P19, P20, 3V3, GND:
//    https://www.unihiker.com/wiki/HardwareReference/assets/UNIHIKER-M10-Schematic.pdf
//  - PinPong docs: ADC on P0 P1 P2 P3 P4 P10 (edge) + P21 P22 (Gravity), 12-bit; PWM 10-bit on P0 P2 P3 P8 P9 P10 P16 (edge); UART P0 RX / P3 TX; SPI0 P1 SCK / P10 MISO / P2 MOSI, SPI1 P13 SCK / P14 MISO / P15 MOSI:
//    https://www.unihiker.com/wiki/LanguageReference/PinPong_Library/DigitalIOAndAnlogIO/3_Analog_Input_ADC_/ , .../4_Analog_Output_PWM_/ , .../Communication/1_Serial_Port_UART_/ , .../3_SPI_Serial_Peripheral_Interface_/
//  - DFRobot wiki: edge pin numbers are micro:bit compatible, 19 independent I/O: https://wiki.dfrobot.com/dfr0706-en/
import { describe, expect, it } from 'vitest';
import { getBoardDefinition } from '../catalog/mcuCatalog';

const pins = () => getBoardDefinition('unihiker-m10').pins as any[];
const sw = (n: number) => pins().find((p) => p.id === `P${n}`);
const EDGE = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 19, 20];

describe('UNIHIKER M10 edge connector', () => {
  it('has P0..P16, P19, P20, 3V3 and GND, and no Raspberry Pi GPIO header names', () => {
    expect(pins().map((p) => p.id).sort()).toEqual([...EDGE.map((n) => `P${n}`), '3V3', 'GND'].sort());
    expect(pins().some((p) => /^GPIO\d+$/.test(p.id))).toBe(false);
  });
  it('gpioNumber is the UNIHIKER pin number (the number a PinPong sketch uses)', () => {
    for (const n of EDGE) expect(sw(n).gpioNumber).toBe(n);
  });
  it('I2C on P19 (SCL) / P20 (SDA); SPI1 on P13 (SCK) / P14 (MISO) / P15 (MOSI), per the schematic', () => {
    expect([19, 20].map((n) => sw(n).type)).toEqual(['i2c_scl', 'i2c_sda']);
    expect([13, 14, 15].map((n) => sw(n).type)).toEqual(['spi_sck', 'spi_miso', 'spi_mosi']);
  });
  it('12-bit analog inputs on P0 P1 P2 P3 P4 P10 only; the other edge pins are plain GPIO', () => {
    for (const n of [0, 1, 2, 3, 4, 10]) expect(sw(n).type).toBe('adc');
    for (const n of [5, 6, 7, 8, 9, 11, 12, 16]) expect(sw(n).type).toBe('gpio');
  });
  it('notes carry the documented extras: PWM pins, the UART pair, SPI0, the shared PWM groups, buttons A and B', () => {
    for (const n of [0, 2, 3, 8, 9, 10, 16]) expect(String(sw(n).strappingNote)).toContain('10-bit PWM');
    for (const n of [1, 4, 5, 6, 7, 11, 12, 13, 14, 15, 19, 20]) expect(String(sw(n).strappingNote)).not.toContain('10-bit PWM');
    expect(String(sw(0).strappingNote)).toContain('UART RX');
    expect(String(sw(3).strappingNote)).toContain('UART TX');
    expect(String(sw(1).strappingNote)).toContain('SPI0 SCK');
    expect(String(sw(10).strappingNote)).toContain('SPI0 MISO');
    expect(String(sw(2).strappingNote)).toContain('SPI0 MOSI');
    expect(String(sw(8).strappingNote)).toContain('P2/P10');
    expect(String(sw(2).strappingNote)).toContain('P8/P9');
    expect(String(sw(19).strappingNote)).toContain('I2C SCL'); expect(String(sw(20).strappingNote)).toContain('I2C SDA');
    expect(String(sw(5).strappingNote)).toContain('Button A');
    expect(String(sw(11).strappingNote)).toContain('Button B');
  });
  it('exact per-pin table: type, ADC channel and the note that names the function (schematic / PinPong)', () => {
    const table: Record<number, [string, number | undefined, string[]]> = {
      0: ['adc', 0, ['UART RX', '12-bit ADC']], 1: ['adc', 1, ['SPI0 SCK']], 2: ['adc', 2, ['SPI0 MOSI']], 3: ['adc', 3, ['UART TX']], 4: ['adc', 4, ['12-bit ADC']],
      5: ['gpio', undefined, ['Button A']], 6: ['gpio', undefined, []], 7: ['gpio', undefined, []], 8: ['gpio', undefined, ['10-bit PWM']], 9: ['gpio', undefined, ['10-bit PWM']],
      10: ['adc', 10, ['SPI0 MISO', '12-bit ADC', '10-bit PWM']], 11: ['gpio', undefined, ['Button B']], 12: ['gpio', undefined, []],
      13: ['spi_sck', undefined, ['SPI1 SCK']], 14: ['spi_miso', undefined, ['SPI1 MISO']], 15: ['spi_mosi', undefined, ['SPI1 MOSI']], 16: ['gpio', undefined, ['10-bit PWM']],
      19: ['i2c_scl', undefined, ['I2C SCL']], 20: ['i2c_sda', undefined, ['I2C SDA']],
    };
    for (const [n, [type, adc, notes]] of Object.entries(table)) {
      const p = sw(Number(n));
      expect([n, p.type]).toEqual([n, type]);
      expect([n, p.adcChannel]).toEqual([n, adc]);
      for (const t of notes) expect(String(p.strappingNote)).toContain(t);
    }
  });
  it('3V3 is a supply pin and GND is ground; the board is a 3.3 V part', () => {
    expect(pins().find((p) => p.id === '3V3').type).toBe('vcc');
    expect(pins().find((p) => p.id === 'GND').type).toBe('gnd');
    expect(getBoardDefinition('unihiker-m10').operatingVoltage).toBe(3.3);
  });
  it('the other boards that share the rpi40 layout are unchanged (Raspberry Pi 5 keeps GPIO2 as SDA)', () => {
    const rp = getBoardDefinition('rpi-5').pins as any[];
    expect(rp.find((p) => p.id === 'GPIO2').type).toBe('i2c_sda');
    expect(rp.length).toBe(40);
  });
});
