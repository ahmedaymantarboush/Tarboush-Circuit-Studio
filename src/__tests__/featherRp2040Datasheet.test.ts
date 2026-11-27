// Adafruit Feather RP2040 (feather-rp2040) against Adafruit's own pinout diagram, pinouts guide and product page, the arduino-pico variant and the
// Raspberry Pi RP2040 datasheet, all opened 2026-11-27 and listed in docs/ledgers/sources.json:
//   Adafruit Feather RP2040 pinout diagram (proprietary-own, no open licence on the document)
//     Left column: RESET, 3.3V, 3.3V, GND, A0 GP26, A1 GP27, A2 GP28, A3 GP29, D24 GP24, D25 GP25, SCK GP18, MOSI GP19, MISO GP20, RX GP1, TX GP0, D4 GP6.
//     Right column: GND, VBAT, EN, VBUS, D13 GP13, D12 GP12, D11 GP11, D10 GP10, D9 GP9, D6 GP8, D5 GP7, SCL GP3, SDA GP2.
//     STEMMA QT pads repeat SCL GP3 / SDA GP2; the top edge carries NEOPIXEL GP16.
//   Adafruit pinouts guide (proprietary-own): A0 is ADC0 / SPI1 SCK / I2C1 SDA / PWM5A; A3 is ADC3 / SPI1 CS / I2C0 SCL / PWM6B; the SPI0 pads are
//     SCK GP18, MO GP19, MI GP20; RX GP1 and TX GP0 are UART0; BOOTSEL is GPIO4; the NeoPixel is GPIO16; eight PWM slices, sixteen channels.
//   Adafruit product page 4884 (proprietary-own): dual Cortex-M0+ at 133 MHz, 264 KB SRAM, 8 MB SPI flash, 3.3 V logic.
//   arduino-pico variant adafruit_feather (LGPL-2.1, idea-reference only): PIN_LED 13, PIN_NEOPIXEL 16, Serial1 0/1, SPI0 18/19/20 with SS 17,
//     Wire0 SDA 2 / SCL 3, __PIN_D4 6 / __PIN_D5 7 / __PIN_D6 8.
//   RP2040 datasheet (CC-BY-ND-4.0, already in the ledger): 133 MHz, 264 KB SRAM, four 12-bit ADC inputs on GPIO26-29, two UART, two SPI, two I2C,
//     eight PWM slices.
// Judgment calls recorded in the card: the pinout diagram is the source of record for pad order and pad count (28); no pad is typed as a SPI chip
// select because SPI0's SS (GP17) is not brought out; the 3.3V and GND pads appear on both columns.
// UNVERIFIED: the JST charger, the STEMMA QT connector, BOOTSEL, the NeoPixel timing and the PWM slice conflicts are not modelled.
import { readFileSync } from 'fs';
import { describe, expect, it } from 'vitest';
import { MCU_CATALOG } from '../catalog/mcuCatalog';
import { SimulationEngine } from '../simulation/simulationEngine';

const b = MCU_CATALOG.find((x) => x.kind === 'feather-rp2040')!;
const col = (side: 'left' | 'right') => b.pins.filter((p) => p.side === side).sort((a, c) => a.offset - c.offset);
const id = (i: string) => b.pins.find((p) => p.id === i)!;
const wire = (w: string, a: [string, string], c: [string, string]) => ({ id: w, from: { nodeId: a[0], pinId: a[1] }, to: { nodeId: c[0], pinId: c[1] } });
const ledger = readFileSync(`${__dirname}/../../docs/ledgers/sources.json`, 'utf8');
const card = readFileSync(`${__dirname}/../../docs/validation/boards/feather-rp2040.md`, 'utf8');
const URLS = [
  'https://raw.githubusercontent.com/adafruit/Adafruit-Feather-RP2040-PCB/main/Adafruit%20Feather%20RP2040%20pinout.pdf',
  'https://learn.adafruit.com/adafruit-feather-rp2040-pico/pinouts',
  'https://www.adafruit.com/product/4884',
  'https://raw.githubusercontent.com/earlephilhower/arduino-pico/master/variants/adafruit_feather/pins_arduino.h',
  'https://datasheets.raspberrypi.com/rp2040/rp2040-datasheet.pdf',
];
// The GPIO behind each pad, from the Adafruit pinout diagram (a pad keeps the name printed on the board).
const GPIO: Record<string, number> = { A0: 26, A1: 27, A2: 28, A3: 29, D24: 24, D25: 25, SCK: 18, MOSI: 19, MISO: 20, RX: 1, TX: 0, D4: 6, D13: 13, D12: 12, D11: 11, D10: 10, D9: 9, D6: 8, D5: 7, SCL: 3, SDA: 2 };

function run(code: string, comps: any[] = [], wires: any[] = []) {
  const e = new SimulationEngine({ format: 'tarboush-project', version: 1, exportedAt: '', name: 't', activeBoardId: 'b',
    boards: [{ id: 'b', boardKind: 'feather-rp2040', x: 0, y: 0, activeFileGroupId: 'g', languageMode: 'arduino', serialBaudRate: 9600, libraries: [] }],
    fileGroups: { g: [{ name: 'main.ino', content: code }] }, components: comps, wires } as any);
  for (let i = 0; i < 25; i++) e.step(20);
  return { out: Object.values(e.getSerialLogs() as Record<string, string>)[0] ?? '', e };
}

describe('Feather RP2040: the 28 pads against the Adafruit pinout diagram', () => {
  it('left column: RESET, 3.3V, 3.3V, GND, A0-A3, D24, D25, SCK, MOSI, MISO, RX, TX, D4', () => {
    expect(col('left').map((p) => p.id)).toEqual(['RESET', '3V3', '3V3_2', 'GND', 'A0', 'A1', 'A2', 'A3', 'D24', 'D25', 'SCK', 'MOSI', 'MISO', 'RX', 'TX', 'D4']);
  });
  it('right column: VBAT, EN, VBUS, D13, D12, D11, D10, D9, D6, D5, SCL, SDA, and no GND pad there', () => {
    // The GND and VBAT marks above the right header in the diagram are dots on the JST battery connector, not header pads.
    expect(col('right').map((p) => p.id)).toEqual(['VBAT', 'EN', 'VBUS', 'D13', 'D12', 'D11', 'D10', 'D9', 'D6', 'D5', 'SCL', 'SDA']);
    expect(b.pins.some((p) => p.id === 'GND2')).toBe(false);
  });
  it('the right header starts four pad rows below the left top, as the board is drawn', () => {
    expect(col('right')[0].offset - col('left')[0].offset).toBe(4 * 16);
  });
  it('every pad carries the GPIO the diagram prints, including D4/D5/D6 on GPIO6/7/8', () => {
    for (const [pad, gpio] of Object.entries(GPIO)) expect(id(pad).gpioNumber, pad).toBe(gpio);
  });
  it('A0 to A3 are GPIO26 to GPIO29 on ADC channels 0 to 3, and they are the only analog pads', () => {
    for (let n = 0; n < 4; n++) expect([id(`A${n}`).gpioNumber, id(`A${n}`).adcChannel, id(`A${n}`).type], `A${n}`).toEqual([26 + n, n, 'adc']);
    expect(b.pins.filter((p) => p.adcChannel !== undefined)).toHaveLength(4);
  });
  it('I2C is SDA GP2 / SCL GP3 only, SPI is SCK/MO/MI, UART is TX GP0 / RX GP1', () => {
    expect([id('SDA').type, id('SCL').type, id('SDA').gpioNumber, id('SCL').gpioNumber]).toEqual(['i2c_sda', 'i2c_scl', 2, 3]);
    expect([id('SCK').type, id('MOSI').type, id('MISO').type]).toEqual(['spi_sck', 'spi_mosi', 'spi_miso']);
    expect([id('TX').type, id('RX').type, id('TX').gpioNumber, id('RX').gpioNumber]).toEqual(['uart_tx', 'uart_rx', 0, 1]);
    expect(b.pins.filter((p) => p.type === 'i2c_sda' || p.type === 'i2c_scl')).toHaveLength(2);
    // SPI0's SS is GP17 and is not on a pad, so no pad is a chip select.
    expect(b.pins.some((p) => p.type === 'spi_cs')).toBe(false);
  });
  it('28 pads with unique ids, offsets and GPIO numbers, and the power and control pads', () => {
    expect(b.pins).toHaveLength(28);
    expect(new Set(b.pins.map((p) => p.id)).size).toBe(28);
    for (const s of ['left', 'right'] as const) { const o = col(s).map((p) => p.offset); expect(new Set(o).size).toBe(o.length); }
    const g = b.pins.filter((p) => p.gpioNumber !== undefined).map((p) => p.gpioNumber);
    expect(new Set(g).size).toBe(g.length);
    expect([id('3V3').type, id('3V3_2').type, id('VBAT').type, id('VBUS').type, id('GND').type, id('EN').type, id('RESET').type])
      .toEqual(['vcc', 'vcc', 'vcc', 'vcc', 'gnd', 'passive', 'passive']);
  });
  it('board facts: 133 MHz, 8 MB flash, 264 KB SRAM, LED_BUILTIN on GP13 and the NeoPixel on GP16', () => {
    expect([b.clockMhz, b.flashKb, b.ramKb]).toEqual([133, 8192, 264]);
    expect(b.builtInLedGpio).toBe(13);
    // LED_BUILTIN is the red LED on GP13 (PIN_LED 13); the NeoPixel on GP16 is not modelled and is not the built-in LED.
    expect(b.internalLed).toBeUndefined();
    expect(b.specs['Pinout source']).toContain('NeoPixel');
    const { out } = run('void setup(){ Serial.begin(9600); pinMode(LED_BUILTIN, OUTPUT); digitalWrite(LED_BUILTIN, HIGH); Serial.println(LED_BUILTIN); Serial.println(digitalRead(LED_BUILTIN)); }\nvoid loop(){}');
    expect(out.trim().split(/\r?\n/)).toEqual(['13', '1']);
  });
  it('3.3 V board: no pad is 5 V tolerant and the default says so', () => {
    expect(b.operatingVoltage).toBe(3.3);
    expect(b.fiveVoltTolerantDefault).toBe(false);
    expect(b.pins.some((p) => p.fiveVoltTolerant === true)).toBe(false);
  });
});

describe('Feather RP2040: analogRead follows arduino-pico', () => {
  const pot = () => ({ id: 'pot', kind: 'potentiometer', x: 300, y: 0, props: { position: 0.5 } });
  const potWires = (pin: string) => [wire('a', ['b', '3V3'], ['pot', 'VCC']), wire('c', ['b', 'GND'], ['pot', 'GND']), wire('d', ['b', pin], ['pot', 'SIG'])];
  it('analogRead(A0) reads GP26 and returns 10 bits by default', () => {
    const { out } = run('void setup(){ Serial.begin(9600); delay(30); Serial.println(analogRead(A0)); }\nvoid loop(){}', [pot()], potWires('A0'));
    const v = Number(out.split(/\r?\n/).filter(Boolean)[0]);
    expect(v).toBeGreaterThan(470); expect(v).toBeLessThan(550);
  });
  it('analogReadResolution(12) gives the 12 bits of the RP2040 ADC', () => {
    const { out } = run('void setup(){ Serial.begin(9600); delay(30); analogReadResolution(12); Serial.println(analogRead(A2)); }\nvoid loop(){}', [pot()], potWires('A2'));
    const v = Number(out.split(/\r?\n/).filter(Boolean)[0]);
    expect(v).toBeGreaterThan(1900); expect(v).toBeLessThan(2200);
  });
  it('round() is a double like the Pico core: round(2.5) prints 3.00', () => {
    const { out } = run('void setup(){ Serial.begin(9600); Serial.println(round(2.5)); }\nvoid loop(){}');
    expect(out.trim()).toBe('3.00');
  });
  it('analogRead(0) is refused: GPIO0 is the TX pad, not an ADC input', () => {
    // Fails if the board leaves the Pico branch, where GPIO0 would be looked up as a plain pin number.
    const { out } = run('void setup(){ Serial.begin(9600); delay(30); Serial.println(analogRead(0)); }\nvoid loop(){}', [pot()], potWires('TX'));
    expect(Number(out.split(/\r?\n/).filter(Boolean)[0])).toBe(0);
  });
});

describe('Feather RP2040: card and ledger', () => {
  it('the card is a draft, labelled generic-model, cites every source and records the judgment calls', () => {
    expect(card).toContain('`generic-model`');
    expect(card).toContain('draft');
    for (const u of URLS) { expect(card, u).toContain(u); expect(ledger, u).toContain(u); }
    expect(card).toContain('UNVERIFIED');
    expect(card).toContain('chip select');
  });
  it('the ledger records the Adafruit documents as proprietary, the core variant as LGPL-2.1 and the RP2040 datasheet as CC BY-ND', () => {
    const entries = JSON.parse(ledger).entries as Array<{ name: string; url: string; licence: string; allowedInRepo: boolean; use: string }>;
    // The PCB repository README grants CC BY-SA without naming a version (and its license.txt is not in the tree), so the pinout diagram is CC-BY-SA.
    const pinout = entries.find((x) => x.url.includes('Adafruit-Feather-RP2040-PCB'))!;
    expect([pinout.licence, pinout.allowedInRepo, pinout.use]).toEqual(['CC-BY-SA (version not stated)', false, 'idea-reference-only']);
    // The learn guide and the product page are not PCB repositories and state no open licence, so they stay proprietary-own.
    for (const u of ['learn.adafruit.com/adafruit-feather-rp2040', 'adafruit.com/product/4884']) {
      const e = entries.find((x) => x.url.includes(u))!;
      expect([e.licence, e.allowedInRepo], u).toEqual(['proprietary-own', false]);
    }
    const variant = entries.find((e) => e.url.includes('arduino-pico/master/variants/adafruit_feather'))!;
    expect([variant.licence, variant.allowedInRepo, variant.use]).toEqual(['LGPL-2.1', false, 'idea-reference-only']);
    const rp = entries.find((e) => e.url.includes('rp2040-datasheet.pdf'))!;
    expect([rp.licence, rp.allowedInRepo]).toEqual(['CC-BY-ND-4.0', false]);
  });
});
