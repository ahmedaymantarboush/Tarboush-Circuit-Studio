// Adafruit Feather M4 Express (feather-m4) against Adafruit's own pinout diagram, the Adafruit SAMD core (variants/feather_m4 and
// cores/arduino/wiring_analog.c) and the CircuitPython board definition, all opened 2026-11-27 (every one is listed in docs/ledgers/sources.json):
//   https://raw.githubusercontent.com/adafruit/Adafruit-Feather-M4-Express-PCB/master/Adafruit%20Feather%20M4%20Express%20Pinout.pdf
//     Licence: CC BY-SA 3.0 (license.txt in that repo is the Creative Commons Attribution-ShareAlike 3.0 Unported legal code),
//     read as an image at 300 dpi and as text, idea-reference only, nothing copied.
//     Left header, 16 pads top to bottom: RESET, 3.3V, AREF, GND, A0, A1, A2, A3, A4, A5, SCK, MOSI, MISO, D0, D1, D4.
//     Right header, 12 pads and starting four rows lower (its top pad is level with A0): VBAT, EN, VBUS, D13, D12, D11, D10, D9, D6, D5, SCL, SDA.
//     The top edge carries the NeoPixel pad (Arduino pin 8, PB03) and the JST battery connector; neither is a header pad.
//   https://raw.githubusercontent.com/adafruit/ArduinoCore-samd/master/variants/feather_m4/variant.h and variant.cpp
//     (LGPL-2.1 file headers, idea-reference only): NUM_DIGITAL_PINS 20, NUM_ANALOG_INPUTS 6, NUM_ANALOG_OUTPUTS 1, LED_BUILTIN 13 (PA23),
//     PIN_NEOPIXEL 8 (PB03), PIN_A0 14 to PIN_A5 19, PIN_A6 20, PIN_DAC0 14, PIN_DAC1 15 (A1), PIN_SERIAL1_RX 0 / TX 1,
//     PIN_SPI_MISO 23 / MOSI 24 / SCK 25, PIN_WIRE_SDA 21 / SCL 22, PIN_ATN 31. g_APinDescription: 0 PB17 (RX), 1 PB16 (TX), 4 PA14,
//     5 PA16, 6 PA18, 8 PB03 (NeoPixel), 9 PA19, 10 PA20, 11 PA21, 12 PA22, 13 PA23 (LED), 14 PA02 (channel 0), 15 PA05 (5),
//     16 PB08 (2), 17 PB09 (3), 18 PA04 (4), 19 PA06 (6), 20 PB01 (13, "A6, D20 - VDiv!"), 21 PA12 SDA, 22 PA13 SCL, 23 PB22 MISO,
//     24 PB23 MOSI, 25 PA17 SCK, 31 PA03 (AREF), 32 PA02 (DAC0), 33 PA05 (DAC1), 34-39 the QSPI flash lines.
//   https://raw.githubusercontent.com/adafruit/ArduinoCore-samd/master/cores/arduino/wiring_analog.c (LGPL-2.1, idea-reference only):
//     'static int _readResolution = 10' (10-bit reads by default from the 12-bit ADCs) and analogRead() remaps its argument with
//     'if (pin == 6) pin = PIN_A6; else if (pin == 7) pin = PIN_A7; else if (pin <= 5) pin += A0;'. This variant defines PIN_A6 (20) but
//     no PIN_A7, so analogRead(0..5) reads A0..A5, analogRead(6) reads A6 (the voltage-divider pad, not on a header) and 7 or more is a pin number.
//   https://raw.githubusercontent.com/adafruit/circuitpython/main/ports/atmel-samd/boards/feather_m4_express/pins.c (MIT, read as text):
//     A0 PA02, A1 PA05, A2 PB08, A3 PB09, A4 PA04, A5 PA06, SCK PA17, MOSI PB23, MISO PB22, D0/RX PB17, D1/TX PB16, SDA PA12, SCL PA13,
//     D4 PA14, D5 PA16, D6 PA18, D9 PA19, D10 PA20, D11 PA21, D12 PA22, LED/D13 PA23, NEOPIXEL PB03.
//   Microchip SAM D5x/E5x family datasheet DS60001507 (proprietary-own): Cortex-M4F at up to 120 MHz, 512 KB flash and 192 KB SRAM on the
//     ATSAMD51J19, two 12-bit ADCs (ADC0 and ADC1), one 12-bit DAC with two channels.
// Judgment calls recorded in the card: the diagram and the core agree on every number here (unlike the Feather M0, where they do not);
// A1 is PA05 and is also DAC1; A6 is the battery voltage-divider pad, not on a header, so analogRead(6) returns 0 with a notice; the left
// column's last three pads are labelled D0, D1 and D4 on the board, and D0/D1 are the Serial1 pair.
// UNVERIFIED: the header current limits, the charge LED wiring and the QSPI flash lines.
import { readFileSync } from 'fs';
import { describe, expect, it } from 'vitest';
import { MCU_CATALOG } from '../catalog/mcuCatalog';
import { SimulationEngine } from '../simulation/simulationEngine';

const b = MCU_CATALOG.find((x) => x.kind === 'feather-m4')!;
const col = (side: 'left' | 'right') => b.pins.filter((p) => p.side === side).sort((a, c) => a.offset - c.offset);
const id = (i: string) => b.pins.find((p) => p.id === i)!;
const wire = (w: string, a: [string, string], c: [string, string]) => ({ id: w, from: { nodeId: a[0], pinId: a[1] }, to: { nodeId: c[0], pinId: c[1] } });
const ledger = readFileSync(`${__dirname}/../../docs/ledgers/sources.json`, 'utf8');
const card = readFileSync(`${__dirname}/../../docs/validation/boards/feather-m4.md`, 'utf8');

function run(code: string, comps: any[] = [], wires: any[] = []) {
  const e = new SimulationEngine({ format: 'tarboush-project', version: 1, exportedAt: '', name: 't', activeBoardId: 'b',
    boards: [{ id: 'b', boardKind: 'feather-m4', x: 0, y: 0, activeFileGroupId: 'g', languageMode: 'arduino', serialBaudRate: 9600, libraries: [] }],
    fileGroups: { g: [{ name: 'main.ino', content: code }] }, components: comps, wires } as any);
  for (let i = 0; i < 25; i++) e.step(20);
  return { out: Object.values(e.getSerialLogs() as Record<string, string>)[0] ?? '', e };
}

describe('Feather M4 Express: the 28 header pads against the Adafruit pinout diagram', () => {
  it('left column is RESET to D4', () => {
    expect(col('left').map((p) => p.id)).toEqual(['RST', '3V3', 'AREF', 'GND', 'A0', 'A1', 'A2', 'A3', 'A4', 'A5', 'SCK', 'MOSI', 'MISO', 'D0', 'D1', 'D4']);
  });
  it('right column is VBAT to SDA, with no GND pad', () => {
    expect(col('right').map((p) => p.id)).toEqual(['VBAT', 'EN', 'VBUS', 'D13', 'D12', 'D11', 'D10', 'D9', 'D6', 'D5', 'SCL', 'SDA']);
    expect(col('right').some((p) => p.type === 'gnd')).toBe(false);
  });
  it('28 pads, the right header four rows lower, and a height that covers the lower column', () => {
    expect(b.pins).toHaveLength(28);
    expect(col('right')[0].offset - col('left')[0].offset).toBe(4 * 16);
    expect(b.height).toBe(300);
  });
  it('power and control pads carry the diagram types, and AREF has no Arduino number', () => {
    expect([id('RST').type, id('3V3').type, id('AREF').type, id('GND').type]).toEqual(['passive', 'vcc', 'passive', 'gnd']);
    expect(b.pins.filter((p) => p.type === 'gnd')).toHaveLength(1);
    expect([id('VBAT').type, id('EN').type, id('VBUS').type]).toEqual(['vcc', 'passive', 'vcc']);
    expect(id('AREF').label).toBe('AREF/PA03');
    expect(id('AREF').gpioNumber).toBeUndefined();
  });
  it('A0 to A5 are Arduino 14 to 19 with the SAMD51 channels the variant table gives (0, 5, 2, 3, 4, 6)', () => {
    expect(['A0', 'A1', 'A2', 'A3', 'A4', 'A5'].map((i) => id(i).gpioNumber)).toEqual([14, 15, 16, 17, 18, 19]);
    expect(['A0', 'A1', 'A2', 'A3', 'A4', 'A5'].map((i) => id(i).adcChannel)).toEqual([0, 5, 2, 3, 4, 6]);
    expect(['A0', 'A1', 'A2', 'A3', 'A4', 'A5'].every((i) => id(i).type === 'adc')).toBe(true);
  });
  it('SPI, I2C and the Serial1 pair use the core numbers', () => {
    expect([id('SCK').gpioNumber, id('MOSI').gpioNumber, id('MISO').gpioNumber]).toEqual([25, 24, 23]);
    expect([id('SCK').type, id('MOSI').type, id('MISO').type]).toEqual(['spi_sck', 'spi_mosi', 'spi_miso']);
    expect([id('SDA').gpioNumber, id('SCL').gpioNumber, id('SDA').type, id('SCL').type]).toEqual([21, 22, 'i2c_sda', 'i2c_scl']);
    expect([id('D0').gpioNumber, id('D1').gpioNumber, id('D0').type, id('D1').type]).toEqual([0, 1, 'uart_rx', 'uart_tx']);
    expect(id('D4').gpioNumber).toBe(4);
  });
  it('the digital pads are D5 to D13 with the numbers on the diagram', () => {
    expect(['D13', 'D12', 'D11', 'D10', 'D9', 'D6', 'D5'].map((i) => id(i).gpioNumber)).toEqual([13, 12, 11, 10, 9, 6, 5]);
    expect(['D13', 'D12', 'D11', 'D10', 'D9', 'D6', 'D5'].every((i) => id(i).type === 'gpio')).toBe(true);
  });
  it('board facts: 120 MHz, 512 KB flash, 192 KB SRAM, LED on D13, 3.3 V and not 5 V tolerant', () => {
    expect([b.clockMhz, b.flashKb, b.ramKb]).toEqual([120, 512, 192]);
    expect(b.builtInLedGpio).toBe(13);
    expect(b.operatingVoltage).toBe(3.3);
    expect(b.fiveVoltTolerantDefault).toBe(false);
    expect(b.pins.some((p) => p.fiveVoltTolerant === true)).toBe(false);
  });
});

describe('Feather M4 Express: analogRead follows the Adafruit SAMD core', () => {
  const pot = () => ({ id: 'pot', kind: 'potentiometer', x: 300, y: 0, props: { position: 0.5 } });
  const potWires = (pin: string) => [wire('a', ['b', '3V3'], ['pot', 'VCC']), wire('c', ['b', 'GND'], ['pot', 'GND']), wire('d', ['b', pin], ['pot', 'SIG'])];
  const value = (out: string) => Number(out.split(/\r?\n/).filter(Boolean)[0]);

  it('analogRead(0) reads A0 and returns 10 bits by default', () => {
    const { out } = run('void setup(){ Serial.begin(9600); delay(30); Serial.println(analogRead(0)); }\nvoid loop(){}', [pot()], potWires('A0'));
    const v = value(out);
    expect(v).toBeGreaterThan(470); expect(v).toBeLessThan(550);
  });
  it('analogRead(4) reads A4, which is PA04 and not the M0 pad of the same name', () => {
    const { out } = run('void setup(){ Serial.begin(9600); delay(30); Serial.println(analogRead(4)); }\nvoid loop(){}', [pot()], potWires('A4'));
    const v = value(out);
    expect(v).toBeGreaterThan(470); expect(v).toBeLessThan(550);
  });
  it('A6 exists as 20 and is the battery divider pad, so analogRead(6) reads nothing and says why', () => {
    const { out, e } = run('void setup(){ Serial.begin(9600); delay(30); Serial.println(A6); Serial.println(analogRead(6)); Serial.println(analogRead(A6)); }\nvoid loop(){}', [pot()], potWires('A0'));
    expect(out.trim().split(/\r?\n/)).toEqual(['20', '0', '0']);
    // The notice names A6 as the divider pad; without the core's 'pin == 6 -> PIN_A6' remap the generic "not an analog input" notice appears instead.
    const notices = (e.getProtocolEvents() as any[]).filter((x) => x.bus === 'Sim').map((x) => String(x.summary));
    expect(notices.some((n) => n.includes('A6, the battery divider pad'))).toBe(true);
    expect(notices.some((n) => n.includes('analogRead(6) is not an analog input'))).toBe(false);
  });
  it('analogRead(6) never reads the A5 pad: with a pot on A5, analogRead(5) is about 512 and analogRead(6) and analogRead(A6) are 0', () => {
    const { out } = run('void setup(){ Serial.begin(9600); delay(30); Serial.println(analogRead(5)); Serial.println(analogRead(6)); Serial.println(analogRead(A6)); }\nvoid loop(){}', [pot()], potWires('A5'));
    const [a5, six, a6] = out.trim().split(/\r?\n/).map(Number);
    expect(a5).toBeGreaterThan(470); expect(a5).toBeLessThan(550);
    expect(six).toBe(0); expect(a6).toBe(0);
  });
  it('analogReadResolution(12) gives the 12 bits of the SAMD51 ADC (the datasheet lists two 12-bit ADCs, ADC0 and ADC1)', () => {
    const { out } = run('void setup(){ Serial.begin(9600); delay(30); analogReadResolution(12); Serial.println(analogRead(A1)); }\nvoid loop(){}', [pot()], potWires('A1'));
    const v = value(out);
    expect(v).toBeGreaterThan(1900); expect(v).toBeLessThan(2200);
  });
  it('LED_BUILTIN is D13 and drives the on-board LED', () => {
    const { out } = run('void setup(){ Serial.begin(9600); pinMode(LED_BUILTIN, OUTPUT); digitalWrite(LED_BUILTIN, HIGH); Serial.println(digitalRead(LED_BUILTIN)); Serial.println(LED_BUILTIN); }\nvoid loop(){}');
    expect(out.trim().split(/\r?\n/)).toEqual(['1', '13']);
  });
});

describe('Feather M4 Express: card and ledger', () => {
  it('the card records the 28 pads and the pinout licence', () => {
    expect(card).toContain('28');
    expect(card).toMatch(/four rows lower/);
    expect(card).toContain('CC BY-SA 3.0');
  });
  it('every source the card rests on is in the ledger with its licence', () => {
    const urls = [
      'https://raw.githubusercontent.com/adafruit/Adafruit-Feather-M4-Express-PCB/master/Adafruit%20Feather%20M4%20Express%20Pinout.pdf',
      'https://raw.githubusercontent.com/adafruit/ArduinoCore-samd/master/variants/feather_m4/variant.cpp',
      'https://raw.githubusercontent.com/adafruit/ArduinoCore-samd/master/cores/arduino/wiring_analog.c',
      'https://raw.githubusercontent.com/adafruit/circuitpython/main/ports/atmel-samd/boards/feather_m4_express/pins.c',
      'https://learn.adafruit.com/adafruit-feather-m4-express-atsamd51/pinouts',
      'https://www.adafruit.com/product/3857',
    ];
    for (const u of urls) expect(ledger).toContain(u);
  });
});
