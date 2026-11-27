// Arduino Due (arduino-due, A000062) against Arduino's own documents, opened 2026-11-27 (all in docs/ledgers/sources.json):
//   https://docs.arduino.cc/resources/datasheets/A000062-datasheet.pdf
//     6.2.1 the 24-pin header (1 NC, 2 IOREF, 3 Reset, 4 +3V3, 5 +5V, 6 GND, 7 GND, 8 VIN, 9-20 A0-A11, 21 DAC0, 22 DAC1, 23 CANRX, 24 CANTX),
//     6.2.2 the 26-pin header (1 D21/SCL1, 2 D20/SDA1, 3 AREF, 4 GND, 5 D13/SCK ... 18 D0, 19 D14/TX3 ... 24 D19, 25 D20/SDA, 26 D21/SCL),
//     6.2.4 and 6.2.5 the D22-D53 headers (+5V, D22, D24 ... D52, GND and +5V, D23, D25 ... D53, GND), 6.2.3 the SPI header,
//     5.1 specifications (54 digital I/O, 12 analog inputs, 12 PWM, 4 UART, 2 TWI, 2 DAC, 2 CAN, 84 MHz, 512 KB flash, 96 KB SRAM, 3.3 V,
//     "Digital Inputs not 5 V compatible (x54)", VIN 7-12 V, 6-16 V permissible, 8 mA per I/O pin).
//   https://content.arduino.cc/assets/Pinout-Due_latest.pdf  (CC BY-SA 4.0; read as an image and as text)
//     port line of every pin: D0 PA8, D1 PA9, D2 PB25, D3 PC28, D4 PC26, D5 PC25, D6 PC24, D7 PC23, D8 PC22, D9 PC21, D10 PC29, D11 PD7,
//     D12 PD8, D13 PB27, D14 PD4, D15 PD5, D16 PA13, D17 PA12, D18 PA11, D19 PA10, D20 PB12, D21 PB13, A0 PA16 ... A11 PB20, DAC0 PB15,
//     DAC1 PB16, CANRX PA1, CANTX PA0; the two pads at the top of the digital header carry PA18/PA17; LED_BUILTIN on PB27, TX LED PA21, RX LED PC30;
//     "ADC channel 15 is not available because connected to the ATSAM3X8E temperature sensor"; VIN "6-20 V input".
//   https://raw.githubusercontent.com/arduino/ArduinoCore-sam/master/variants/arduino_due_x/variant.h and variant.cpp  (LGPL-2.1, idea-reference only)
//     A0 = 54 ... A11 = 65, DAC0 = 66, DAC1 = 67, CANRX = 68, CANTX = 69, SDA1 = 70, SCL1 = 71, LED_BUILTIN = 13, SDA = 20, SCL = 21,
//     SPI on 74/75/76, Serial = UART0 on D0/D1, Serial1 = D18/D19, Serial2 = D16/D17, Serial3 = D14/D15, PWM on every pin with a timer output.
//   https://raw.githubusercontent.com/arduino/ArduinoCore-sam/master/cores/arduino/wiring_analog.c  (LGPL-2.1, idea-reference only)
//     "if (ulPin < A0) ulPin += A0;" so analogRead(0) is A0, and "static int _readResolution = 10" so analogRead returns 10 bits by default.
// Documentation conflicts found and how they are resolved (recorded in the card):
//   - The datasheet's 26-pin table labels pin 1 "D21/SCL1" and pin 2 "D20/SDA1"; the pinout labels the same two pads "D21/SCL" and "D20/SDA" with
//     port lines PA18/PA17, while the real D20/D21 pads at the bottom of the header are PB12/PB13. SDA1/SCL1 are Arduino pins 70/71 (variant.h),
//     so the two top pads are modelled as SDA1/SCL1 and the D20/D21 part of those labels is a documentation error.
//   - The datasheet's 26-pin table calls pin 18 "D0/TX0"; D0 is the Serial0 receiver (variant.cpp URXD), so it is modelled as uart_rx.
//   - The pinout labels the DAC pads "DAC2/D66" and "DAC1/D67"; the datasheet and variant.h call them DAC0 (66) and DAC1 (67).
//   - The datasheet's supply table says VIN 7-12 V (6-16 V permissible) and the pinout note says 6-20 V; the card records both.
// UNVERIFIED: the SPI header (CIPO/COPI/SCK on pins 74-76), the JTAG header, the two USB ports, the RX/TX LEDs and the NC pad of the 24-pin
// header are not modelled; the +5V and GND pads of the D22-D53 headers are the same nets as 5V and GND (one ground pin per column).
import { readFileSync } from 'fs';
import { describe, expect, it } from 'vitest';
import { MCU_CATALOG } from '../catalog/mcuCatalog';
import { SimulationEngine } from '../simulation/simulationEngine';

const b = MCU_CATALOG.find((x) => x.kind === 'arduino-due')!;
const col = (side: 'left' | 'right') => b.pins.filter((p) => p.side === side).sort((a, c) => a.offset - c.offset);
const id = (i: string) => b.pins.find((p) => p.id === i)!;
const wire = (w: string, a: [string, string], c: [string, string]) => ({ id: w, from: { nodeId: a[0], pinId: a[1] }, to: { nodeId: c[0], pinId: c[1] } });
const ledger = readFileSync(`${__dirname}/../../docs/ledgers/sources.json`, 'utf8');
const card = readFileSync(`${__dirname}/../../docs/validation/boards/arduino-due.md`, 'utf8');
const URLS = [
  'https://docs.arduino.cc/resources/datasheets/A000062-datasheet.pdf',
  'https://content.arduino.cc/assets/Pinout-Due_latest.pdf',
  'https://raw.githubusercontent.com/arduino/ArduinoCore-sam/master/variants/arduino_due_x/variant.cpp',
  'https://raw.githubusercontent.com/arduino/ArduinoCore-sam/master/cores/arduino/wiring_analog.c',
];

function runOn(kind: string, code: string, comps: any[] = [], wires: any[] = []) {
  const e = new SimulationEngine({ format: 'tarboush-project', version: 1, exportedAt: '', name: 't', activeBoardId: 'b',
    boards: [{ id: 'b', boardKind: kind, x: 0, y: 0, activeFileGroupId: 'g', languageMode: 'arduino', serialBaudRate: 9600, libraries: [] }],
    fileGroups: { g: [{ name: 'main.ino', content: code }] }, components: comps, wires } as any);
  for (let i = 0; i < 25; i++) e.step(20);
  return { out: Object.values(e.getSerialLogs() as Record<string, string>)[0] ?? '', e };
}
const run = (code: string, comps: any[] = [], wires: any[] = []) => runOn('arduino-due', code, comps, wires);

describe('Arduino Due: the 24-pin power and analog header (datasheet 6.2.1)', () => {
  it('power pins in order, then A0 to A11, then DAC0, DAC1, CANRX, CANTX', () => {
    expect(col('left').slice(0, 7).map((p) => p.id)).toEqual(['IOREF', 'RESET', '3V3', '5V', 'GND', 'GND2', 'VIN']);
    expect(col('left').slice(7, 19).map((p) => p.id)).toEqual(Array.from({ length: 12 }, (_, i) => `A${i}`));
    expect(col('left').slice(19, 23).map((p) => p.id)).toEqual(['DAC0', 'DAC1', 'CANRX', 'CANTX']);
  });
  it('A0 to A11 are Arduino pins 54 to 65 on ADC channels 0 to 11 (variant.h, 12-bit ADC)', () => {
    for (let n = 0; n < 12; n++) expect([id(`A${n}`).gpioNumber, id(`A${n}`).adcChannel, id(`A${n}`).type], `A${n}`).toEqual([54 + n, n, 'adc']);
  });
  it('DAC0/DAC1 are pins 66/67 and CANRX/CANTX pins 68/69, digital pads on the SAM (not ADC channels)', () => {
    for (const [k, n] of [['DAC0', 66], ['DAC1', 67], ['CANRX', 68], ['CANTX', 69]] as const) {
      expect(id(k).gpioNumber, k).toBe(n);
      expect(id(k).adcChannel, k).toBeUndefined();
    }
  });
  it('the D22-D52 header follows: D22, D24 ... D52 then a ground, as the datasheet 6.2.4 prints it', () => {
    const tail = col('left').slice(23);
    expect(tail.map((p) => p.id)).toEqual([...Array.from({ length: 16 }, (_, i) => `D${22 + 2 * i}`), 'GND4']);
    expect(tail[tail.length - 1].type).toBe('gnd');
  });
});

describe('Arduino Due: the 26-pin digital header (datasheet 6.2.2)', () => {
  it('SCL1 then SDA1 at the top (Arduino pins 71/70, datasheet pins 1 and 2), AREF, GND, then D13 down to D0', () => {
    expect(col('right').slice(0, 4).map((p) => p.id)).toEqual(['SCL1', 'SDA1', 'AREF', 'GND3']);
    expect(col('right').slice(4, 18).map((p) => p.id)).toEqual(['D13', 'D12', 'D11', 'D10', 'D9', 'D8', 'D7', 'D6', 'D5', 'D4', 'D3', 'D2', 'D1', 'D0']);
  });
  it('D14 to D19 then D20, D21 follow, and the D23-D53 header ends the column', () => {
    const right = col('right').map((p) => p.id);
    expect(right.slice(18, 26)).toEqual(['D14', 'D15', 'D16', 'D17', 'D18', 'D19', 'D20', 'D21']);
    expect(right.slice(26)).toEqual([...Array.from({ length: 16 }, (_, i) => `D${23 + 2 * i}`), 'GND5']);
  });
  it('D0 to D53 each exist once with the Arduino pin number as its gpio number', () => {
    for (let n = 0; n <= 53; n++) {
      const p = id(`D${n}`);
      expect(p, `D${n}`).toBeTruthy();
      expect(p.gpioNumber, `D${n}`).toBe(n);
    }
  });
  it('SDA1/SCL1 are pins 70/71 typed as the second I2C pair, D20/D21 stay the first (variant.h: SDA 20, SCL 21, SDA1 70, SCL1 71)', () => {
    expect([id('SDA1').gpioNumber, id('SDA1').type]).toEqual([70, 'i2c_sda']);
    expect([id('SCL1').gpioNumber, id('SCL1').type]).toEqual([71, 'i2c_scl']);
    expect([id('D20').type, id('D21').type]).toEqual(['i2c_sda', 'i2c_scl']);
  });
  it('the four UARTs sit on D0/D1 (Serial), D18/D19 (Serial1), D16/D17 (Serial2) and D14/D15 (Serial3)', () => {
    const pairs: Array<[number, number]> = [[0, 1], [19, 18], [17, 16], [15, 14]];
    for (const [rx, tx] of pairs) {
      expect([id(`D${rx}`).type, id(`D${tx}`).type], `D${rx}/D${tx}`).toEqual(['uart_rx', 'uart_tx']);
    }
    expect(b.pins.filter((p) => p.type === 'uart_tx')).toHaveLength(4);
    expect(b.pins.filter((p) => p.type === 'uart_rx')).toHaveLength(4);
  });
  it('the datasheet labels D9 and D8 "SDA2/SCL2", but the SAM core has only Wire and Wire1, so they are plain PWM pads', () => {
    expect([id('D8').type, id('D9').type]).toEqual(['pwm', 'pwm']);
    expect(b.pins.filter((p) => p.type === 'i2c_sda')).toHaveLength(2);
    expect(b.pins.filter((p) => p.type === 'i2c_scl')).toHaveLength(2);
  });
  it('D2 to D13 are the 12 PWM pins and nothing else is typed PWM (datasheet 5.1 "12 PWM", variant.cpp timer/PWM outputs)', () => {
    expect(b.pins.filter((p) => p.type === 'pwm').map((p) => p.gpioNumber).sort((x, y) => (x as number) - (y as number)))
      .toEqual([2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13]);
  });
});

describe('Arduino Due: pin list integrity and the pins saved projects already use', () => {
  it('83 pins, unique ids, unique offsets on each side, unique gpio numbers', () => {
    expect(b.pins).toHaveLength(83);
    expect(new Set(b.pins.map((p) => p.id)).size).toBe(83);
    for (const s of ['left', 'right'] as const) { const o = col(s).map((p) => p.offset); expect(new Set(o).size).toBe(o.length); }
    const g = b.pins.filter((p) => p.gpioNumber !== undefined).map((p) => p.gpioNumber);
    expect(new Set(g).size).toBe(g.length);
  });
  it('keeps every id the Uno-shaped catalog entry gave the Due, so saved wires still load', () => {
    for (const k of ['IOREF', 'RESET', '3V3', '5V', 'GND', 'GND2', 'VIN', 'AREF', 'A0', 'A1', 'A2', 'A3', 'A4', 'A5', ...Array.from({ length: 14 }, (_, i) => `D${i}`)]) {
      expect(b.pins.some((p) => p.id === k), k).toBe(true);
    }
  });
  it('supply, ground, reference and reset types; the board is 3.3 V and no pin claims 5 V tolerance', () => {
    for (const k of ['IOREF', '3V3', '5V', 'VIN']) expect(id(k).type, k).toBe('vcc');
    for (const k of ['GND', 'GND2', 'GND3', 'GND4', 'GND5']) expect(id(k).type, k).toBe('gnd');
    for (const k of ['RESET', 'AREF']) expect(id(k).type, k).toBe('passive');
    expect(b.operatingVoltage).toBe(3.3);
    expect(b.fiveVoltTolerantDefault).toBe(false);
    expect(b.pins.some((p) => p.fiveVoltTolerant === true)).toBe(false);
  });
  it('board facts from the datasheet: 84 MHz, 512 KB flash, 96 KB SRAM, LED on D13', () => {
    expect([b.clockMhz, b.flashKb, b.ramKb]).toEqual([84, 512, 96]);
    expect(b.builtInLedGpio).toBe(13);
    expect(id('D13').gpioNumber).toBe(13);
  });
  it('LED_BUILTIN is D13 and reads back the level it drives', () => {
    const { out } = run('void setup(){ Serial.begin(9600); pinMode(LED_BUILTIN, OUTPUT); digitalWrite(LED_BUILTIN, HIGH); Serial.println(digitalRead(LED_BUILTIN)); digitalWrite(LED_BUILTIN, LOW); Serial.println(digitalRead(LED_BUILTIN)); Serial.println(LED_BUILTIN); }\nvoid loop(){}');
    expect(out.trim().split(/\r?\n/)).toEqual(['1', '0', '13']);
  });
});

describe('Arduino Due: analogRead follows the SAM core', () => {
  const pot = () => ({ id: 'pot', kind: 'potentiometer', x: 300, y: 0, props: { position: 0.5 } });
  const potWires = (pin: string) => [wire('a', ['b', '3V3'], ['pot', 'VCC']), wire('c', ['b', 'GND'], ['pot', 'GND']), wire('d', ['b', pin], ['pot', 'SIG'])];

  it('analogRead(0) reads A0 (wiring_analog.c: a number below A0 is the channel) and returns 10 bits by default', () => {
    const { out } = run('void setup(){ Serial.begin(9600); delay(30); Serial.println(analogRead(0)); }\nvoid loop(){}', [pot()], potWires('A0'));
    const v = Number(out.split(/\r?\n/).filter(Boolean)[0]);
    expect(v).toBeGreaterThan(470); expect(v).toBeLessThan(550);
  });
  it('analogRead(A0) (pin 54) reads the same pad', () => {
    const { out } = run('void setup(){ Serial.begin(9600); delay(30); Serial.println(analogRead(54)); }\nvoid loop(){}', [pot()], potWires('A0'));
    const v = Number(out.split(/\r?\n/).filter(Boolean)[0]);
    expect(v).toBeGreaterThan(470); expect(v).toBeLessThan(550);
  });
  it('analogRead(1) is A1, not digital pin D1', () => {
    const { out } = run('void setup(){ Serial.begin(9600); delay(30); Serial.println(analogRead(1)); }\nvoid loop(){}', [pot()], potWires('A1'));
    const v = Number(out.split(/\r?\n/).filter(Boolean)[0]);
    expect(v).toBeGreaterThan(470); expect(v).toBeLessThan(550);
  });
  it('analogReadResolution(12) gives the full 12 bits the SAM3X8E ADC has', () => {
    const { out } = run('void setup(){ Serial.begin(9600); delay(30); analogReadResolution(12); Serial.println(analogRead(0)); }\nvoid loop(){}', [pot()], potWires('A0'));
    const v = Number(out.split(/\r?\n/).filter(Boolean)[0]);
    expect(v).toBeGreaterThan(1900); expect(v).toBeLessThan(2200);
  });
  it('a digital-only pin is not an analog input: analogRead(13) returns 0', () => {
    const { out } = run('void setup(){ Serial.begin(9600); delay(30); Serial.println(analogRead(13)); }\nvoid loop(){}', [pot()], potWires('A0'));
    expect(out.trim().split(/\r?\n/).filter(Boolean)[0]).toBe('0');
  });
});

// The SAM branch of analogRead is keyed on the Due and the Zero. This keeps the Zero on it: dropping 'arduino-zero' from isSam() would send
// analogRead(0) down the generic path, where no pin is both pin 0 and an ADC channel, and it would return 0. The Zero card will move this
// block into zeroDatasheet.test.ts.
describe('SAM core analogRead: the Arduino Zero takes the same path', () => {
  it('analogRead(0) reads A0 (pin 14, ADC channel 0) on the Zero and returns 10 bits', () => {
    const { out } = runOn('arduino-zero', 'void setup(){ Serial.begin(9600); delay(30); Serial.println(analogRead(0)); }\nvoid loop(){}',
      [{ id: 'pot', kind: 'potentiometer', x: 300, y: 0, props: { position: 0.5 } }],
      [wire('a', ['b', '3V3'], ['pot', 'VCC']), wire('c', ['b', 'GND'], ['pot', 'GND']), wire('d', ['b', 'A0'], ['pot', 'SIG'])]);
    const v = Number(out.split(/\r?\n/).filter(Boolean)[0]);
    expect(v).toBeGreaterThan(470); expect(v).toBeLessThan(550);
  });
  it('analogRead(14) is A0 on the Zero too', () => {
    const { out } = runOn('arduino-zero', 'void setup(){ Serial.begin(9600); delay(30); Serial.println(analogRead(14)); }\nvoid loop(){}',
      [{ id: 'pot', kind: 'potentiometer', x: 300, y: 0, props: { position: 0.5 } }],
      [wire('a', ['b', '3V3'], ['pot', 'VCC']), wire('c', ['b', 'GND'], ['pot', 'GND']), wire('d', ['b', 'A0'], ['pot', 'SIG'])]);
    const v = Number(out.split(/\r?\n/).filter(Boolean)[0]);
    expect(v).toBeGreaterThan(470); expect(v).toBeLessThan(550);
  });
});

describe('Arduino Due: card, ledger and the pins the card promises', () => {
  it('the card is a draft, labelled generic-model, cites every source and records the doc conflicts', () => {
    expect(card).toContain('`generic-model`');
    for (const u of URLS) { expect(card, u).toContain(u); expect(ledger, u).toContain(u); }
    expect(card).toContain('UNVERIFIED');
    expect(card).toMatch(/D0\/TX0|D0\/RX0/);
    expect(card).toContain('SDA1');
    expect(card).toContain('DAC2/D66');
  });
  it('the ledger records the pinout as CC BY-SA 4.0 and the core files as LGPL-2.1, reference only', () => {
    const entries = JSON.parse(ledger).entries as Array<{ name: string; url: string; licence: string; allowedInRepo: boolean; use: string }>;
    const pinout = entries.find((e) => e.url.includes('Pinout-Due_latest.pdf'))!;
    expect([pinout.licence, pinout.allowedInRepo, pinout.use]).toEqual(['CC-BY-SA-4.0', false, 'idea-reference-only']);
    const variant = entries.find((e) => e.name.includes('arduino_due_x variant'))!;
    expect([variant.licence, variant.allowedInRepo, variant.use]).toEqual(['LGPL-2.1', false, 'idea-reference-only']);
    const wiring = entries.find((e) => e.name === 'ArduinoCore-sam wiring_analog.c')!;
    expect([wiring.licence, wiring.allowedInRepo]).toEqual(['LGPL-2.1', false]);
  });
});
