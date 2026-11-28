// SparkFun Pro Micro (ATmega32U4), 5V/16MHz (DEV-12640) and 3.3V/8MHz (DEV-12587), against three sources opened 2026-11-27:
//   https://cdn.sparkfun.com/assets/f/d/8/0/d/ProMicro16MHzv2.pdf  (rendered and read at 150 dpi: left edge TXO RXI GND GND 2 3 4 5 6 7 8 9, right edge RAW GND RST VCC A3 A2 A1 A0 15 14 16 10;
//     ports PD3 PD2 PD1 PD0 PD4 PC6 PD7 PE6 PB4 PB5 on the left, PF4 PF5 PF6 PF7 PB1 PB3 PB2 PB6 on the right; "RAW: 6V-16V", "VCC: 5V at 500mA"; RX LED PB0 D17, TX LED PD5 D30; CC BY SA logo)
//   https://cdn.sparkfun.com/assets/7/6/c/a/c/ProMicro8MHzv2.pdf  (the same pin table; "RAW: 4V-16V", "VCC: 3.3V at 500mA")
//   https://raw.githubusercontent.com/sparkfun/Arduino_Boards/master/sparkfun/avr/variants/promicro/pins_arduino.h  (SDA 2, SCL 3, MOSI 16, MISO 14, SCK 15, SS 17, A0 18 ... A5 23,
//     A6 24 ... A11 29, LED_BUILTIN 13, LED_BUILTIN_RX 17, LED_BUILTIN_TX 30, digital_pin_to_timer_PGM: TIMER0B 3, TIMER3A 5, TIMER4D 6, TIMER1A 9, TIMER1B 10, TIMER0A 11, TIMER4A 13)
// The drawings number the pads the way the core does: no conflict between the PDF and the core numbers.
// Judgment: D11, D12, D13, A4 and A5 (PB7, PD6, PC7, PF1, PF0) are not broken out, so they have no pad here. The core still defines LED_BUILTIN 13, but pin 13 has no pad
// and the board has no user LED on it (only the RX and TX LEDs), so the catalog gives the board no built-in LED.
// UNVERIFIED: the ATmega32U4 datasheet was not opened for this card, the USB pins, the RX and TX LEDs and the external interrupt table are not modelled.
import { readFileSync } from 'fs';
import { describe, expect, it } from 'vitest';
import { MCU_CATALOG } from '../catalog/mcuCatalog';
import { SimulationEngine } from '../simulation/simulationEngine';
import { solveCircuitElectricalNetwork, createSpiceMemory } from '../simulation/spiceSolver';

const kinds = ['sparkfun-pro-micro-5v', 'sparkfun-pro-micro-3v3'];
const def = (k: string): any => MCU_CATALOG.find((b) => b.kind === k)!;
const col = (k: string, s: 'left' | 'right') => def(k).pins.filter((p: any) => p.side === s).sort((a: any, b: any) => a.offset - b.offset);
const byId = (k: string, id: string) => def(k).pins.find((p: any) => p.id === id);
const wire = (id: string, a: [string, string], c: [string, string]) => ({ id, from: { nodeId: a[0], pinId: a[1] }, to: { nodeId: c[0], pinId: c[1] } });
function run(kind: string, code: string, comps: any[] = [], wires: any[] = []) {
  const e = new SimulationEngine({ format: 'tarboush-project', version: 1, exportedAt: '', name: 't', activeBoardId: 'b',
    boards: [{ id: 'b', boardKind: kind, x: 0, y: 0, activeFileGroupId: 'g', languageMode: 'arduino', serialBaudRate: 9600, libraries: [] }],
    fileGroups: { g: [{ name: 'main.ino', content: code }] }, components: comps, wires } as any);
  for (let i = 0; i < 25; i++) e.step(20);
  const notices = (e.getProtocolEvents() as any[]).filter((x) => x.bus === 'Sim').map((x) => String(x.summary));
  return { out: (Object.values(e.getSerialLogs() as Record<string, string>)[0] ?? '').split(/\r?\n/).filter(Boolean), notices, e };
}
const pot = (sig: string, vcc = 'VCC') => ({ comps: [{ id: 'pot', kind: 'potentiometer', x: 300, y: 0, props: { position: 0.5 } }],
  wires: [wire('a', ['b', vcc], ['pot', 'VCC']), wire('c', ['b', 'GND'], ['pot', 'GND']), wire('d', ['b', sig], ['pot', 'SIG'])] });

describe.each(kinds)('%s header', (k) => {
  it('left edge from the USB end: D1 (TXO), D0 (RXI), GND, GND2, D2 ... D9', () => {
    expect(col(k, 'left').map((p: any) => p.id)).toEqual(['D1', 'D0', 'GND', 'GND2', 'D2', 'D3', 'D4', 'D5', 'D6', 'D7', 'D8', 'D9']);
  });
  it('right edge: RAW, GND3, RST, VCC, A3, A2, A1, A0, D15, D14, D16, D10 (24 pads in all)', () => {
    expect(col(k, 'right').map((p: any) => p.id)).toEqual(['RAW', 'GND3', 'RST', 'VCC', 'A3', 'A2', 'A1', 'A0', 'D15', 'D14', 'D16', 'D10']);
    expect(def(k).pins).toHaveLength(24);
  });
  it('has no 3V3, 5V, VIN, AREF, D11, D12, D13, A4 or A5 pad (the real board has none)', () => {
    const ids = def(k).pins.map((p: any) => p.id);
    for (const bad of ['3V3', '5V', 'VIN', 'AREF', 'D11', 'D12', 'D13', 'A4', 'A5']) expect(ids).not.toContain(bad);
  });
  it('supply and ground types: RAW and RST passive, VCC vcc, three grounds', () => {
    expect([byId(k, 'RAW').type, byId(k, 'RST').type, byId(k, 'VCC').type]).toEqual(['passive', 'passive', 'vcc']);
    for (const id of ['GND', 'GND2', 'GND3']) expect(byId(k, id).type).toBe('gnd');
  });
  it('ids unique and offsets unique per side, both edges start on the same row', () => {
    expect(new Set(def(k).pins.map((p: any) => p.id)).size).toBe(24);
    for (const s of ['left', 'right'] as const) { const o = col(k, s).map((p: any) => p.offset); expect(new Set(o).size).toBe(o.length); }
    expect(col(k, 'left')[0].offset).toBe(col(k, 'right')[0].offset);
  });
  it('port, bit and Arduino number of every I/O pad (PDF and pins_arduino.h agree)', () => {
    const want: Record<string, [string, number, number]> = {
      D0: ['D', 2, 0], D1: ['D', 3, 1], D2: ['D', 1, 2], D3: ['D', 0, 3], D4: ['D', 4, 4], D5: ['C', 6, 5], D6: ['D', 7, 6], D7: ['E', 6, 7], D8: ['B', 4, 8], D9: ['B', 5, 9],
      D10: ['B', 6, 10], D14: ['B', 3, 14], D15: ['B', 1, 15], D16: ['B', 2, 16],
      A0: ['F', 7, 18], A1: ['F', 6, 19], A2: ['F', 5, 20], A3: ['F', 4, 21],
    };
    for (const [id, [port, bit, gpio]] of Object.entries(want)) { const p = byId(k, id); expect([id, p.avrPort, p.avrBit, p.gpioNumber]).toEqual([id, port, bit, gpio]); }
    expect(def(k).pins.filter((p: any) => p.avrPort).length).toBe(18);
  });
  it('analog indices: A0..A3 are 0..3, and D4, D6, D8, D9, D10 carry A6, A7, A8, A9, A10', () => {
    for (let n = 0; n < 4; n++) expect(byId(k, `A${n}`).adcChannel).toBe(n);
    const onDigital: Record<string, number> = { D4: 6, D6: 7, D8: 8, D9: 9, D10: 10 };
    for (const [id, ch] of Object.entries(onDigital)) expect([id, byId(k, id).adcChannel]).toEqual([id, ch]);
    expect(def(k).pins.filter((p: any) => p.adcChannel !== undefined).length).toBe(9);
  });
  it('roles: SDA D2, SCL D3, UART D0 RX and D1 TX, SPI D15 SCK, D14 MISO, D16 MOSI, PWM on D5 D6 D9 D10', () => {
    expect([byId(k, 'D2').type, byId(k, 'D3').type]).toEqual(['i2c_sda', 'i2c_scl']);
    expect([byId(k, 'D0').type, byId(k, 'D1').type]).toEqual(['uart_rx', 'uart_tx']);
    expect([byId(k, 'D15').type, byId(k, 'D14').type, byId(k, 'D16').type]).toEqual(['spi_sck', 'spi_miso', 'spi_mosi']);
    for (const id of ['D5', 'D6', 'D9', 'D10']) expect([id, byId(k, id).type]).toEqual([id, 'pwm']);
    for (const id of ['D4', 'D7', 'D8']) expect([id, byId(k, id).type]).toEqual([id, 'gpio']);
  });
  it('is a USB board with the ATmega32U4, 32 KB flash, and no built-in LED pin (pin 13 has no pad)', () => {
    expect(def(k).hasUsb).toBe(true);
    expect(def(k).cpu).toContain('ATmega32U4');
    expect(def(k).flashKb).toBe(32);
    expect(def(k).builtInLedGpio).toBeUndefined();
  });
});

describe('the two boards differ only in voltage and clock', () => {
  it('5V/16MHz and 3.3V/8MHz', () => {
    expect([def(kinds[0]).operatingVoltage, def(kinds[0]).clockMhz, def(kinds[0]).fiveVoltTolerantDefault]).toEqual([5, 16, true]);
    expect([def(kinds[1]).operatingVoltage, def(kinds[1]).clockMhz, def(kinds[1]).fiveVoltTolerantDefault]).toEqual([3.3, 8, false]);
    expect(byId(kinds[1], 'D2').fiveVoltTolerant).toBe(false);
    expect(byId(kinds[0], 'D2').fiveVoltTolerant).toBe(true);
  });
  it('VCC through the solver is 5 V and 3.3 V', () => {
    const vcc = (kind: string) => {
      const p: any = { format: 'tarboush-project', version: 1, exportedAt: '', name: 'pm', activeBoardId: 'b',
        boards: [{ id: 'b', boardKind: kind, x: 0, y: 0, activeFileGroupId: 'g', languageMode: 'arduino', serialBaudRate: 115200, libraries: [] }],
        fileGroups: { g: [] }, components: [{ id: 'r', kind: 'resistor', x: 0, y: 0, props: { resistance: 10000 } }],
        wires: [wire('w1', ['b', 'VCC'], ['r', 'A']), wire('w2', ['b', 'GND'], ['r', 'B'])] };
      return solveCircuitElectricalNetwork(p, {}, createSpiceMemory(), 0.02, [], []).nodeVoltages['b:VCC'];
    };
    expect(vcc(kinds[0])).toBeCloseTo(5, 1);
    expect(vcc(kinds[1])).toBeCloseTo(3.3, 1);
  });
});

describe.each(kinds)('%s behaviour', (k) => {
  it('analogRead(A0), analogRead(18) and analogRead(0) read the pot on A0 (core A0 = 18)', () => {
    const { comps, wires } = pot('A0');
    const r = run(k, 'void setup(){ Serial.begin(9600); delay(30); Serial.println(analogRead(A0)); Serial.println(analogRead(18)); Serial.println(analogRead(0)); }\nvoid loop(){}', comps, wires);
    expect(r.out.length).toBe(3);
    for (const v of r.out.map(Number)) { expect(v).toBeGreaterThan(505); expect(v).toBeLessThan(518); }
  });
  it('analogRead(A6) and analogRead(24) read the pot on D4 (core A6 = 24 = D4)', () => {
    const { comps, wires } = pot('D4');
    const r = run(k, 'void setup(){ Serial.begin(9600); delay(30); Serial.println(analogRead(A6)); Serial.println(analogRead(24)); }\nvoid loop(){}', comps, wires);
    expect(r.out.length).toBe(2);
    for (const v of r.out.map(Number)) { expect(v).toBeGreaterThan(505); expect(v).toBeLessThan(518); }
  });
  it('the sketch names A0..A11 are 18..29', () => {
    const r = run(k, 'void setup(){ Serial.begin(9600); Serial.println(A0); Serial.println(A3); Serial.println(A6); Serial.println(A11); Serial.println(MOSI); Serial.println(MISO); Serial.println(SCK); Serial.println(SDA); Serial.println(SCL); }\nvoid loop(){}');
    expect(r.out).toEqual(['18', '21', '24', '29', '16', '14', '15', '2', '3']);
  });
  it('an I2C scan finds a DS3231 on D2 (SDA) and D3 (SCL)', () => {
    const r = run(k, '#include <Wire.h>\nvoid setup() { Serial.begin(9600); Wire.begin(); for (int a = 1; a < 127; a++) { Wire.beginTransmission(a); if (Wire.endTransmission() == 0) { Serial.print("found 0x"); Serial.println(a, HEX); } } }\nvoid loop() {}',
      [{ id: 'dev', kind: 'ds3231-rtc', x: 300, y: 0 }, { id: 'v', kind: 'power-5v', x: 0, y: 300 }, { id: 'g', kind: 'power-gnd', x: 0, y: 340 }],
      [wire('w1', ['b', 'D2'], ['dev', 'SDA']), wire('w2', ['b', 'D3'], ['dev', 'SCL']), wire('w3', ['v', 'OUT'], ['dev', 'VCC']), wire('w4', ['g', 'GND'], ['dev', 'GND'])]);
    expect(r.out).toContain('found 0x68');
  });
  it('analogWrite: PWM on the pads D3 D5 D6 D9 D10 keeps a duty, D2 D4 D7 D8 D14 D15 D16 are plain digital levels, no "not modelled" notice', () => {
    const drive = (pin: number) => {
      const r = run(k, `void setup(){ analogWrite(${pin}, 51); }\nvoid loop(){ delay(10); }`);
      return { d: (r.e as any).runners.get('b').getPinDrives()[`b:D${pin}`] as { mode: string; pwmDuty: number }, notices: r.notices };
    };
    for (const p of [3, 5, 6, 9, 10]) { const x = drive(p); expect([p, x.d.mode]).toEqual([p, 'pwm']); expect(x.d.pwmDuty).toBeCloseTo(0.2, 5); expect(x.notices).toEqual([]); }
    for (const p of [2, 4, 7, 8, 14, 15, 16]) expect([p, drive(p).d.mode]).toEqual([p, 'output']);
  });
  it('direct port writes land on the pads: PORTD bit 4 is D4, PORTB bit 5 is D9', () => {
    const r = run(k, 'void setup(){ DDRD = 0x10; PORTD = 0x10; DDRB = 0x20; PORTB = 0x20; }\nvoid loop(){ delay(10); }');
    const d = (r.e as any).runners.get('b').getPinDrives();
    expect([d['b:D4']?.digitalHigh, d['b:D9']?.digitalHigh]).toEqual([true, true]);
    expect(d['b:D5']?.digitalHigh ?? false).toBe(false);
  });
  it('reads are 10 bits: a pot at the top reads 1023 and analogReadResolution is not needed', () => {
    const c = { comps: [{ id: 'pot', kind: 'potentiometer', x: 300, y: 0, props: { position: 1 } }],
      wires: [wire('a', ['b', 'VCC'], ['pot', 'VCC']), wire('c', ['b', 'GND'], ['pot', 'GND']), wire('d', ['b', 'A1'], ['pot', 'SIG'])] };
    const r = run(k, 'void setup(){ Serial.begin(9600); delay(30); Serial.println(analogRead(A1)); }\nvoid loop(){}', c.comps, c.wires);
    expect(Number(r.out[0])).toBeGreaterThan(1000);
    expect(Number(r.out[0])).toBeLessThanOrEqual(1023);
  });
  it('LED_BUILTIN has no pad: driving it gives the "no on-board LED" notice', () => {
    const r = run(k, 'void setup(){ pinMode(LED_BUILTIN, OUTPUT); digitalWrite(LED_BUILTIN, HIGH); }\nvoid loop(){ delay(10); }');
    expect(r.notices.some((n) => /no on-board LED/.test(n))).toBe(true);
  });
  it('Serial prints', () => {
    expect(run(k, 'void setup(){ Serial.begin(9600); Serial.println("hi"); }\nvoid loop(){}').out).toContain('hi');
  });
});

describe('Pro Micro card and ledger', () => {
  const ledger = readFileSync(`${__dirname}/../../docs/ledgers/sources.json`, 'utf8');
  const urls = ['https://cdn.sparkfun.com/assets/f/d/8/0/d/ProMicro16MHzv2.pdf', 'https://cdn.sparkfun.com/assets/7/6/c/a/c/ProMicro8MHzv2.pdf',
    'https://raw.githubusercontent.com/sparkfun/Arduino_Boards/master/sparkfun/avr/variants/promicro/pins_arduino.h'];
  it.each([['sparkfun-pro-micro-5v', 'ProMicro16MHzv2'], ['sparkfun-pro-micro-3v3', 'ProMicro8MHzv2']])('%s card has the seven sections, the generic-model label, and its URLs are in the ledger', (kind, pdf) => {
    const card = readFileSync(`${__dirname}/../../docs/validation/boards/${kind}.md`, 'utf8');
    for (const h of ['## Part', '## Accuracy label', '## Sources', '## Model', '## Test cases', '## Known limits', '## Status']) expect(card).toContain(h);
    expect(card).toContain('`generic-model`');
    expect(card).toMatch(/Windows and macOS are unverified/);
    expect(card).toContain('UNVERIFIED');
    expect(card).toContain(pdf);
    for (const u of urls.filter((x) => x.includes(pdf) || x.includes('pins_arduino'))) { expect(card).toContain(u); expect(ledger).toContain(u); }
  });
  it('ledger licence, use and allowedInRepo of the three sources: the drawings CC-BY-SA-4.0, the core variant LGPL-2.1-or-later, all idea-reference-only and not allowed in the repo', () => {
    const entries = JSON.parse(ledger).entries as any[];
    const want: Record<string, string> = { [urls[0]]: 'CC-BY-SA-4.0', [urls[1]]: 'CC-BY-SA-4.0', [urls[2]]: 'LGPL-2.1-or-later' };
    for (const [u, lic] of Object.entries(want)) {
      const e = entries.find((x) => x.url === u);
      expect([u, e?.licence, e?.use, e?.allowedInRepo]).toEqual([u, lic, 'idea-reference-only', false]);
    }
  });
});
