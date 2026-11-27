// Seeed Studio XIAO SAMD21 (xiao-samd21) against Seeed's own wiki pin map, the Seeed SAMD core variant and the Microchip SAMD21 datasheet,
// opened 2026-11-27 (all listed in docs/ledgers/sources.json):
//   https://wiki.seeedstudio.com/Seeeduino-XIAO/  (CC BY-SA 4.0 per the Seeed wiki licence page; read as text)
//     Left pads D0-D6, right pads 5V GND 3V3 D10 D9 D8 D7. Port lines: D0 PA02, D1 PA04, D2 PA10, D3 PA11, D4 PA08, D5 PA09, D6 PB08, D7 PB09,
//     D8 PA07, D9 PA05, D10 PA06. D0 is A0/DAC and has no hardware PWM; D4/D5 are SDA/SCL, D6/D7 TX/RX, D8/D9/D10 SCK/MISO/MOSI.
//     LEDs: D11 PA19 TX_LED, D12 PA18 RX_LED, D13 PA17 USER_LED, all active low; POWER_LED is not a GPIO. 5V is VBUS, 3V3 the regulator output.
//     11 analog inputs, 10 PWM pads (D1-D10), one DAC on D0, 48 MHz, 256 KB flash, 32 KB SRAM.
//   https://raw.githubusercontent.com/Seeed-Studio/ArduinoCore-samd/master/variants/XIAO_m0/variant.h and variant.cpp  (LGPL-2.1 file headers, idea-reference only)
//     PINS_COUNT 17, NUM_ANALOG_INPUTS 11, PIN_A0 0 ... PIN_A10 10 (A0 is the same number as D0), PIN_DAC0 0, ADC_RESOLUTION 12,
//     PIN_WIRE_SDA 4 / SCL 5 (SERCOM2), PIN_SPI_MISO 9 / SCK 8 / MOSI 10 (SERCOM0), PIN_SERIAL1_TX 6 / RX 7 (SERCOM4), LED_BUILTIN 13,
//     PIN_LED2 12 (RX), PIN_LED3 11 (TX); g_APinDescription ADC channels PA02 0, PA04 4, PA10 18, PA11 19, PA08 16, PA09 17, PB08 2, PB09 3, PA07 7, PA05 5, PA06 6,
//     and D0 (PA02) with NOT_ON_PWM / NOT_ON_TIMER.
//   https://raw.githubusercontent.com/Seeed-Studio/ArduinoCore-samd/master/cores/arduino/wiring_analog.c  (LGPL-2.1, idea-reference only)
//     'static int _readResolution = 10' (10-bit reads by default from a 12-bit ADC) and no 'ulPin < A0' remap: the pin number indexes the pin table.
//   Microchip SAM D21/DA1 family datasheet DS40001882H (proprietary-own, "© 2018 Microchip ... All Rights Reserved"): Cortex-M0+ up to 48 MHz,
//     up to 256 KB flash, 32 KB SRAM, one 12-bit ADC, one 10-bit DAC.
// Judgment calls recorded in the card: the wiki calls D13 "SCL1" but the Seeed core has one Wire only (SERCOM2 on D4/D5) and D13 is the user LED;
// the XIAO SAMD21 Plus (extra back-side pads, RGB LED) is out of scope; D0 carries both its analog and DAC roles in one pin.
// UNVERIFIED: the SWD pads (PA30/PA31), the reset pads, the LED series resistors and the Type-C power path are not modelled.
import { readFileSync } from 'fs';
import { describe, expect, it } from 'vitest';
import { MCU_CATALOG } from '../catalog/mcuCatalog';
import { SimulationEngine } from '../simulation/simulationEngine';

const b = MCU_CATALOG.find((x) => x.kind === 'xiao-samd21')!;
const col = (side: 'left' | 'right') => b.pins.filter((p) => p.side === side).sort((a, c) => a.offset - c.offset);
const id = (i: string) => b.pins.find((p) => p.id === i)!;
const wire = (w: string, a: [string, string], c: [string, string]) => ({ id: w, from: { nodeId: a[0], pinId: a[1] }, to: { nodeId: c[0], pinId: c[1] } });
const ledger = readFileSync(`${__dirname}/../../docs/ledgers/sources.json`, 'utf8');
const card = readFileSync(`${__dirname}/../../docs/validation/boards/xiao-samd21.md`, 'utf8');
const URLS = [
  'https://wiki.seeedstudio.com/Seeeduino-XIAO/',
  'https://raw.githubusercontent.com/Seeed-Studio/ArduinoCore-samd/master/variants/XIAO_m0/variant.cpp',
  'https://raw.githubusercontent.com/Seeed-Studio/ArduinoCore-samd/master/cores/arduino/wiring_analog.c',
  'https://ww1.microchip.com/downloads/aemDocuments/documents/MCU32/ProductDocuments/DataSheets/SAM-D21-DA1-Family-Data-Sheet-DS40001882H.pdf',
];
// The ADC channel of each pad, from the Seeed variant's g_APinDescription (D0 ch0, D1 ch4, D2 ch18, D3 ch19, D4 ch16, D5 ch17, D6 ch2, D7 ch3, D8 ch7, D9 ch5, D10 ch6).
const CHANNEL: Record<number, number> = { 0: 0, 1: 4, 2: 18, 3: 19, 4: 16, 5: 17, 6: 2, 7: 3, 8: 7, 9: 5, 10: 6 };

function run(code: string, comps: any[] = [], wires: any[] = []) {
  const e = new SimulationEngine({ format: 'tarboush-project', version: 1, exportedAt: '', name: 't', activeBoardId: 'b',
    boards: [{ id: 'b', boardKind: 'xiao-samd21', x: 0, y: 0, activeFileGroupId: 'g', languageMode: 'arduino', serialBaudRate: 9600, libraries: [] }],
    fileGroups: { g: [{ name: 'main.ino', content: code }] }, components: comps, wires } as any);
  for (let i = 0; i < 25; i++) e.step(20);
  return { out: Object.values(e.getSerialLogs() as Record<string, string>)[0] ?? '', e };
}

describe('XIAO SAMD21: the 14 pads against the Seeed wiki pin map', () => {
  it('left column is D0 to D6', () => {
    expect(col('left').map((p) => p.id)).toEqual(['D0', 'D1', 'D2', 'D3', 'D4', 'D5', 'D6']);
  });
  it('right column is 5V, GND, 3V3, then D10, D9, D8, D7', () => {
    expect(col('right').map((p) => p.id)).toEqual(['5V', 'GND', '3V3', 'D10', 'D9', 'D8', 'D7']);
  });
  it('D0 to D10 are Arduino pins 0 to 10 with the Seeed variant ADC channel of each pad', () => {
    for (let n = 0; n <= 10; n++) {
      expect([id(`D${n}`).gpioNumber, id(`D${n}`).adcChannel], `D${n}`).toEqual([n, CHANNEL[n]]);
    }
  });
  it('D0 is the analog and DAC pad and has no PWM channel; it is the only pad without a tilde', () => {
    expect([id('D0').type, id('D0').label.includes('~'), id('D0').label]).toEqual(['adc', false, 'D0/A0/DAC']);
    expect(b.pins.filter((p) => p.label.includes('~')).map((p) => p.gpioNumber).sort((x, y) => (x as number) - (y as number))).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9, 10]);
  });
  it('I2C is D4/D5 only, the UART is D6/D7 and SPI is D8/D9/D10', () => {
    expect([id('D4').type, id('D5').type]).toEqual(['i2c_sda', 'i2c_scl']);
    expect([id('D6').type, id('D7').type]).toEqual(['uart_tx', 'uart_rx']);
    expect([id('D8').type, id('D9').type, id('D10').type]).toEqual(['spi_sck', 'spi_miso', 'spi_mosi']);
    expect(b.pins.filter((p) => p.type === 'i2c_sda')).toHaveLength(1);
    expect(b.pins.filter((p) => p.type === 'i2c_scl')).toHaveLength(1);
  });
  it('the wiki calls D13 "SCL1" but the Seeed core has one Wire only: no second I2C pair in the catalog', () => {
    // Seeed's XIAO_m0 variant defines PIN_WIRE_SDA 4 / PIN_WIRE_SCL 5 (SERCOM2) and nothing else; D13 (PA17) is the user LED. The card records the conflict.
    expect(b.pins.filter((p) => p.type === 'i2c_sda' || p.type === 'i2c_scl')).toHaveLength(2);
    expect(card).toContain('SCL1');
    expect(b.pins.some((p) => p.id === 'D13')).toBe(false);
  });
  it('14 pads with unique ids, offsets and pin numbers, and the 5V pad is VBUS', () => {
    expect(b.pins).toHaveLength(14);
    expect(new Set(b.pins.map((p) => p.id)).size).toBe(14);
    for (const s of ['left', 'right'] as const) { const o = col(s).map((p) => p.offset); expect(new Set(o).size).toBe(o.length); }
    const g = b.pins.filter((p) => p.gpioNumber !== undefined).map((p) => p.gpioNumber);
    expect(new Set(g).size).toBe(g.length);
    expect([id('5V').type, id('3V3').type, id('GND').type]).toEqual(['vcc', 'vcc', 'gnd']);
  });
  it('3.3 V board: no pad is 5 V tolerant and the default says so', () => {
    expect(b.operatingVoltage).toBe(3.3);
    expect(b.fiveVoltTolerantDefault).toBe(false);
    expect(b.pins.some((p) => p.fiveVoltTolerant === true)).toBe(false);
  });
  it('board facts: 48 MHz, 256 KB flash, 32 KB SRAM, LED_BUILTIN on pin 13, active low, driving it reads back', () => {
    expect([b.clockMhz, b.flashKb, b.ramKb]).toEqual([48, 256, 32]);
    expect(b.builtInLedActiveLow).toBe(true);
    const { out } = run('void setup(){ Serial.begin(9600); pinMode(LED_BUILTIN, OUTPUT); digitalWrite(LED_BUILTIN, HIGH); Serial.println(LED_BUILTIN); Serial.println(digitalRead(LED_BUILTIN)); }\nvoid loop(){}');
    expect(out.trim().split(/\r?\n/)).toEqual(['13', '1']);
  });
});

describe('XIAO SAMD21: analogRead follows the Seeed SAMD core', () => {
  const pot = () => ({ id: 'pot', kind: 'potentiometer', x: 300, y: 0, props: { position: 0.5 } });
  const potWires = (pin: string) => [wire('a', ['b', '3V3'], ['pot', 'VCC']), wire('c', ['b', 'GND'], ['pot', 'GND']), wire('d', ['b', pin], ['pot', 'SIG'])];
  it('analogRead(0) reads the D0 pad (A0 is pin 0 here) and returns 10 bits by default', () => {
    const { out } = run('void setup(){ Serial.begin(9600); delay(30); Serial.println(analogRead(0)); }\nvoid loop(){}', [pot()], potWires('D0'));
    const v = Number(out.split(/\r?\n/).filter(Boolean)[0]);
    expect(v).toBeGreaterThan(470); expect(v).toBeLessThan(550);
  });
  it('analogRead(1) reads the D1 pad, which is ADC channel 4, not channel 1', () => {
    // Fails if the board is put on the SAM branch, which would look for channel 1 and find no pad.
    const { out } = run('void setup(){ Serial.begin(9600); delay(30); Serial.println(analogRead(1)); }\nvoid loop(){}', [pot()], potWires('D1'));
    const v = Number(out.split(/\r?\n/).filter(Boolean)[0]);
    expect(v).toBeGreaterThan(470); expect(v).toBeLessThan(550);
  });
  it('analogReadResolution(12) gives the 12 bits of the SAMD21 ADC', () => {
    const { out } = run('void setup(){ Serial.begin(9600); delay(30); analogReadResolution(12); Serial.println(analogRead(A2)); }\nvoid loop(){}', [pot()], potWires('D2'));
    const v = Number(out.split(/\r?\n/).filter(Boolean)[0]);
    expect(v).toBeGreaterThan(1900); expect(v).toBeLessThan(2200);
  });
});

describe('XIAO SAMD21: card and ledger', () => {
  it('the card is a draft, labelled generic-model, cites every source and records the judgment calls', () => {
    expect(card).toContain('`generic-model`');
    expect(card).toContain('draft');
    for (const u of URLS) { expect(card, u).toContain(u); expect(ledger, u).toContain(u); }
    expect(card).toContain('UNVERIFIED');
    expect(card).toContain('DAC');
    expect(card).toContain('Plus');
  });
  it('the ledger records the wiki as CC BY-SA 4.0, the Seeed core files as LGPL-2.1 and the SAMD21 datasheet as proprietary, all reference only', () => {
    const entries = JSON.parse(ledger).entries as Array<{ name: string; url: string; licence: string; allowedInRepo: boolean; use: string }>;
    const wiki = entries.find((e) => e.url === 'https://wiki.seeedstudio.com/Seeeduino-XIAO/')!;
    expect([wiki.licence, wiki.allowedInRepo]).toEqual(['CC-BY-SA-4.0', false]);
    const variant = entries.find((e) => e.name.includes('XIAO_m0 variant'))!;
    expect([variant.licence, variant.allowedInRepo, variant.use]).toEqual(['LGPL-2.1', false, 'idea-reference-only']);
    const wiring = entries.find((e) => e.url.includes('Seeed-Studio/ArduinoCore-samd/master/cores/arduino/wiring_analog.c'))!;
    expect([wiring.licence, wiring.allowedInRepo, wiring.use]).toEqual(['LGPL-2.1', false, 'idea-reference-only']);
    const samd = entries.find((e) => e.url.includes('DS40001882H'))!;
    expect([samd.licence, samd.allowedInRepo]).toEqual(['proprietary-own', false]);
  });
});
