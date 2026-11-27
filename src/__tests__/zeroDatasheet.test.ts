// Arduino Zero (arduino-zero, ABX00003) against Arduino's own documents and the Microchip SAMD21 datasheet, opened 2026-11-27
// (all listed in docs/ledgers/sources.json):
//   https://docs.arduino.cc/resources/pinouts/ABX00003-full-pinout.pdf  (CC BY-SA 4.0; read as an image and as text)
//     Digital header, top to bottom: D21/SCL PA23, D20/SDA PA22, AREF PA03, GND, ~D13 PA17 SCK, ~D12 PA19 CIPO, ~D11 PA16 COPI, ~D10 PA18 SS,
//     ~D9 PA07, ~D8 PA06, D7 PA21, ~D6 PA20, ~D5 PA15, ~D4 PA08, ~D3 PA09, D2 PA14, D1/TX PA10, D0/RX PA11. Power header: IOREF, RESET, +3V3,
//     +5V, GND, GND, VIN. Analog: A0 PA02 (ADC0, "A0D14"), A1 PB08 (D15), A2 PB09 (D16), A3 PA04 (D17), A4 PA05 (D18), A5 PB02 (D19).
//     LED_BUILTIN on PA17 = D13; TX LED PA27, RX LED PB03. Notes: 7 mA per pin, 46 mA max source, 65 mA max sink per pin group,
//     "CIPO/COPI have previously been referred to as MISO/MOSI".
//   https://raw.githubusercontent.com/arduino/ArduinoCore-samd/master/variants/arduino_zero/variant.h and variant.cpp  (LGPL-2.1, idea-reference only)
//     NUM_DIGITAL_PINS 20, NUM_ANALOG_INPUTS 6, NUM_ANALOG_OUTPUTS 1, PIN_A0 14 ... PIN_A5 19, PIN_DAC0 14 (the A0 pad is also DAC0),
//     PIN_WIRE_SDA 20, PIN_WIRE_SCL 21, PIN_SPI_MISO 22 / MOSI 23 / SCK 24 (the ICSP header, not header pins), LED_BUILTIN 13.
//   https://raw.githubusercontent.com/arduino/ArduinoCore-samd/master/cores/arduino/wiring_analog.c  (LGPL-2.1, idea-reference only)
//     'static int _readResolution = 10' (10-bit reads by default from a 12-bit ADC) and 'if (ulPin < A0) ulPin += A0;' (analogRead(0) is A0).
//   Microchip SAM D21/DA1 family datasheet DS40001882H, https://ww1.microchip.com/downloads/aemDocuments/documents/MCU32/ProductDocuments/DataSheets/SAM-D21-DA1-Family-Data-Sheet-DS40001882H.pdf
//     (proprietary-own; the last page carries "© 2018, Microchip Technology Incorporated ... All Rights Reserved")
//     Arm Cortex-M0+ at up to 48 MHz, up to 256 KB flash and 32 KB SRAM (the SAMD21G18 on this board is the 256 KB/32 KB part),
//     one 12-bit 350 ksps ADC, one 10-bit 350 ksps DAC.
// Judgment calls recorded in the card: A0 is the same pad as DAC0 (one pin, labelled A0/DAC0); D8 and D9 are plain PWM pads (the pinout has no
// SDA2/SCL2 here, unlike the Due); the board is 3.3 V and no pin is 5 V tolerant, unlike the Uno-shaped entry this card replaces.
// UNVERIFIED: the ICSP header (CIPO/COPI/SCK on chip pins 22/23/24), the EDBG debugger, the two USB ports, the TX/RX LEDs and the ATN pad are not modelled.
import { readFileSync } from 'fs';
import { describe, expect, it } from 'vitest';
import { MCU_CATALOG } from '../catalog/mcuCatalog';
import { SimulationEngine } from '../simulation/simulationEngine';

const b = MCU_CATALOG.find((x) => x.kind === 'arduino-zero')!;
const col = (side: 'left' | 'right') => b.pins.filter((p) => p.side === side).sort((a, c) => a.offset - c.offset);
const id = (i: string) => b.pins.find((p) => p.id === i)!;
const wire = (w: string, a: [string, string], c: [string, string]) => ({ id: w, from: { nodeId: a[0], pinId: a[1] }, to: { nodeId: c[0], pinId: c[1] } });
const ledger = readFileSync(`${__dirname}/../../docs/ledgers/sources.json`, 'utf8');
const card = readFileSync(`${__dirname}/../../docs/validation/boards/arduino-zero.md`, 'utf8');
const URLS = [
  'https://docs.arduino.cc/resources/pinouts/ABX00003-full-pinout.pdf',
  'https://raw.githubusercontent.com/arduino/ArduinoCore-samd/master/variants/arduino_zero/variant.cpp',
  'https://raw.githubusercontent.com/arduino/ArduinoCore-samd/master/cores/arduino/wiring_analog.c',
  'https://ww1.microchip.com/downloads/aemDocuments/documents/MCU32/ProductDocuments/DataSheets/SAM-D21-DA1-Family-Data-Sheet-DS40001882H.pdf',
];

function run(code: string, comps: any[] = [], wires: any[] = []) {
  const e = new SimulationEngine({ format: 'tarboush-project', version: 1, exportedAt: '', name: 't', activeBoardId: 'b',
    boards: [{ id: 'b', boardKind: 'arduino-zero', x: 0, y: 0, activeFileGroupId: 'g', languageMode: 'arduino', serialBaudRate: 9600, libraries: [] }],
    fileGroups: { g: [{ name: 'main.ino', content: code }] }, components: comps, wires } as any);
  for (let i = 0; i < 25; i++) e.step(20);
  return { out: Object.values(e.getSerialLogs() as Record<string, string>)[0] ?? '', e };
}

describe('Arduino Zero: headers against the Arduino pinout ABX00003', () => {
  it('power header then A0 to A5 on the left (IOREF, RESET, 3V3, 5V, GND, GND, VIN, A0-A5)', () => {
    expect(col('left').map((p) => p.id)).toEqual(['IOREF', 'RESET', '3V3', '5V', 'GND', 'GND2', 'VIN', 'A0', 'A1', 'A2', 'A3', 'A4', 'A5']);
  });
  it('digital header: D21/SCL, D20/SDA, AREF, GND, then D13 down to D0', () => {
    expect(col('right').map((p) => p.id)).toEqual(['D21', 'D20', 'AREF', 'GND3', 'D13', 'D12', 'D11', 'D10', 'D9', 'D8', 'D7', 'D6', 'D5', 'D4', 'D3', 'D2', 'D1', 'D0']);
  });
  it('A0 to A5 are Arduino pins 14 to 19 on ADC channels 0 to 5, and the A0 pad is the DAC pad too', () => {
    for (let n = 0; n < 6; n++) expect([id(`A${n}`).gpioNumber, id(`A${n}`).adcChannel, id(`A${n}`).type], `A${n}`).toEqual([14 + n, n, 'adc']);
    expect(id('A0').label).toContain('DAC0');
  });
  it('D0 to D13 and D20/D21 each exist once with the Arduino pin number as their gpio number', () => {
    for (const n of [...Array.from({ length: 14 }, (_, i) => i), 20, 21]) {
      const p = id(`D${n}`);
      expect(p, `D${n}`).toBeTruthy();
      expect(p.gpioNumber, `D${n}`).toBe(n);
    }
  });
  it('I2C is D20/D21 only: A4 and A5 are plain analog inputs, unlike the Uno-shaped entry', () => {
    expect([id('D20').type, id('D21').type]).toEqual(['i2c_sda', 'i2c_scl']);
    expect([id('A4').type, id('A5').type]).toEqual(['adc', 'adc']);
    expect(b.pins.filter((p) => p.type === 'i2c_sda')).toHaveLength(1);
    expect(b.pins.filter((p) => p.type === 'i2c_scl')).toHaveLength(1);
  });
  it('SPI is on D13 (SCK), D12 (CIPO), D11 (COPI) and D10 (SS), as the pinout marks them', () => {
    expect([id('D13').type, id('D12').type, id('D11').type, id('D10').type]).toEqual(['spi_sck', 'spi_miso', 'spi_mosi', 'spi_cs']);
  });
  it('the 10 PWM pads the pinout marks with a tilde are D3 to D6 and D8 to D13, and D2/D7 carry none', () => {
    // A catalog pin has one type, so D10-D13 are typed as the SPI pads they also are; the tilde in the label records the PWM role.
    expect(b.pins.filter((p) => p.label.includes('~')).map((p) => p.gpioNumber).sort((x, y) => (x as number) - (y as number)))
      .toEqual([3, 4, 5, 6, 8, 9, 10, 11, 12, 13]);
    expect(b.pins.filter((p) => p.type === 'pwm').map((p) => p.gpioNumber).sort((x, y) => (x as number) - (y as number)))
      .toEqual([3, 4, 5, 6, 8, 9]);
    expect([id('D2').type, id('D7').type]).toEqual(['gpio', 'gpio']);
    expect([id('D2').label.includes('~'), id('D7').label.includes('~')]).toEqual([false, false]);
  });
  it('31 pins, unique ids, offsets and gpio numbers; every id the Uno-shaped entry used is still there', () => {
    expect(b.pins).toHaveLength(31);
    expect(new Set(b.pins.map((p) => p.id)).size).toBe(31);
    for (const s of ['left', 'right'] as const) { const o = col(s).map((p) => p.offset); expect(new Set(o).size).toBe(o.length); }
    const g = b.pins.filter((p) => p.gpioNumber !== undefined).map((p) => p.gpioNumber);
    expect(new Set(g).size).toBe(g.length);
    for (const k of ['IOREF', 'RESET', '3V3', '5V', 'GND', 'GND2', 'VIN', 'AREF', 'A0', 'A1', 'A2', 'A3', 'A4', 'A5', ...Array.from({ length: 14 }, (_, i) => `D${i}`)]) {
      expect(b.pins.some((p) => p.id === k), k).toBe(true);
    }
  });
  it('3.3 V board: no pin is 5 V tolerant and the default says so', () => {
    expect(b.operatingVoltage).toBe(3.3);
    expect(b.fiveVoltTolerantDefault).toBe(false);
    expect(b.pins.some((p) => p.fiveVoltTolerant === true)).toBe(false);
  });
  it('board facts: 48 MHz, 256 KB flash, 32 KB SRAM, LED on D13', () => {
    expect([b.clockMhz, b.flashKb, b.ramKb]).toEqual([48, 256, 32]);
    expect(b.builtInLedGpio).toBe(13);
    const { out } = run('void setup(){ Serial.begin(9600); pinMode(LED_BUILTIN, OUTPUT); digitalWrite(LED_BUILTIN, HIGH); Serial.println(digitalRead(LED_BUILTIN)); Serial.println(LED_BUILTIN); }\nvoid loop(){}');
    expect(out.trim().split(/\r?\n/)).toEqual(['1', '13']);
  });
});

describe('Arduino Zero: analogRead follows the SAMD core', () => {
  const pot = () => ({ id: 'pot', kind: 'potentiometer', x: 300, y: 0, props: { position: 0.5 } });
  const potWires = (pin: string) => [wire('a', ['b', '3V3'], ['pot', 'VCC']), wire('c', ['b', 'GND'], ['pot', 'GND']), wire('d', ['b', pin], ['pot', 'SIG'])];
  it('analogRead(0) reads A0 and returns 10 bits by default', () => {
    const { out } = run('void setup(){ Serial.begin(9600); delay(30); Serial.println(analogRead(0)); }\nvoid loop(){}', [pot()], potWires('A0'));
    const v = Number(out.split(/\r?\n/).filter(Boolean)[0]);
    expect(v).toBeGreaterThan(470); expect(v).toBeLessThan(550);
  });
  it('analogReadResolution(12) gives the 12 bits of the SAMD21 ADC', () => {
    const { out } = run('void setup(){ Serial.begin(9600); delay(30); analogReadResolution(12); Serial.println(analogRead(A1)); }\nvoid loop(){}', [pot()], potWires('A1'));
    const v = Number(out.split(/\r?\n/).filter(Boolean)[0]);
    expect(v).toBeGreaterThan(1900); expect(v).toBeLessThan(2200);
  });
});

describe('Arduino Zero: card and ledger', () => {
  it('the card is a draft, labelled generic-model, cites every source and records the judgment calls', () => {
    expect(card).toContain('`generic-model`');
    for (const u of URLS) { expect(card, u).toContain(u); expect(ledger, u).toContain(u); }
    expect(card).toContain('UNVERIFIED');
    expect(card).toContain('DAC0');
  });
  it('the ledger records the pinout as CC BY-SA 4.0, the core files as LGPL-2.1 and the SAMD21 datasheet as proprietary, all reference only', () => {
    const entries = JSON.parse(ledger).entries as Array<{ name: string; url: string; licence: string; allowedInRepo: boolean; use: string }>;
    const pinout = entries.find((e) => e.url.includes('ABX00003-full-pinout.pdf'))!;
    expect([pinout.licence, pinout.allowedInRepo]).toEqual(['CC-BY-SA-4.0', false]);
    const variant = entries.find((e) => e.name.includes('arduino_zero variant'))!;
    expect([variant.licence, variant.allowedInRepo, variant.use]).toEqual(['LGPL-2.1', false, 'idea-reference-only']);
    const samd = entries.find((e) => e.url.includes('DS40001882H'))!;
    expect([samd.licence, samd.allowedInRepo]).toEqual(['proprietary-own', false]);
  });
});
