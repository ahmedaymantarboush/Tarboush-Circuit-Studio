// Arduino Leonardo (A000057, ATmega32U4) header, ports and core numbers against two sources opened 2026-11-27:
//   https://docs.arduino.cc/resources/pinouts/A000057-full-pinout.pdf  (rendered and read: left header NC IOREF RESET +3V3 +5V GND GND VIN A0..A5; right header SCL SDA AREF GND D13..D0; ports PF7..PF0, PC7 PD6 PB7 PB6 PB5 PB4 PE6 PD7 PC6 PD4 PD0 PD1 PD3 PD2)
//   https://raw.githubusercontent.com/arduino/ArduinoCore-avr/master/variants/leonardo/pins_arduino.h  (A0 = 18 ... A11 = 29, SDA = 2, SCL = 3, LED_BUILTIN 13, SPI on D14..D17, digitalPinHasPWM 3 5 6 9 10 11 13, analog_pin_to_channel)
// Judgment: the top SCL and SDA pins of the digital header carry the same nets as D3 and D2, so there is one pin per net (as for the Uno A4 and A5).
// The core also gives the SPI numbers (PIN_SPI_SS 17, MOSI 16, MISO 14, SCK 15 on the ICSP header) and the TX/RX LED lines (RX LED PB0 = 17, TX LED PD5 = 30; LED_BUILTIN_RX, LED_BUILTIN_TX), which the catalog does not model.
// UNVERIFIED: the ICSP header pin order, the USB pins and the PORTE/PORTF registers are not modelled (the ATmega32U4 datasheet was not opened).
import { readFileSync } from 'fs';
import { describe, expect, it } from 'vitest';
import { MCU_CATALOG } from '../catalog/mcuCatalog';
import { SimulationEngine } from '../simulation/simulationEngine';

const def: any = MCU_CATALOG.find((b) => b.kind === 'arduino-leonardo')!;
const col = (s: 'left' | 'right') => def.pins.filter((p: any) => p.side === s).sort((a: any, b: any) => a.offset - b.offset);
const byId = (id: string) => def.pins.find((p: any) => p.id === id);
const wire = (id: string, a: [string, string], c: [string, string]) => ({ id, from: { nodeId: a[0], pinId: a[1] }, to: { nodeId: c[0], pinId: c[1] } });
function run(code: string, comps: any[] = [], wires: any[] = []) {
  const e = new SimulationEngine({ format: 'tarboush-project', version: 1, exportedAt: '', name: 't', activeBoardId: 'b',
    boards: [{ id: 'b', boardKind: 'arduino-leonardo', x: 0, y: 0, activeFileGroupId: 'g', languageMode: 'arduino', serialBaudRate: 9600, libraries: [] }],
    fileGroups: { g: [{ name: 'main.ino', content: code }] }, components: comps, wires } as any);
  for (let i = 0; i < 25; i++) e.step(20);
  const notices = (e.getProtocolEvents() as any[]).filter((x) => x.bus === 'Sim').map((x) => String(x.summary));
  return { out: (Object.values(e.getSerialLogs() as Record<string, string>)[0] ?? '').split(/\r?\n/).filter(Boolean), notices, e };
}
const pot = (sig: string, position = 0.5) => ({ comps: [{ id: 'pot', kind: 'potentiometer', x: 300, y: 0, props: { position } }],
  wires: [wire('a', ['b', '5V'], ['pot', 'VCC']), wire('c', ['b', 'GND'], ['pot', 'GND']), wire('d', ['b', sig], ['pot', 'SIG'])] });

describe('Leonardo header', () => {
  it('left header: IOREF, RESET, 3V3, 5V, GND, GND2, VIN, A0..A5 (NC has no pin)', () => {
    expect(col('left').map((p: any) => p.id)).toEqual(['IOREF', 'RESET', '3V3', '5V', 'GND', 'GND2', 'VIN', 'A0', 'A1', 'A2', 'A3', 'A4', 'A5']);
  });
  it('right header from AREF down: AREF, GND3, D13 ... D0 (the top SCL and SDA are the nets of D3 and D2)', () => {
    expect(col('right').map((p: any) => p.id)).toEqual(['AREF', 'GND3', 'D13', 'D12', 'D11', 'D10', 'D9', 'D8', 'D7', 'D6', 'D5', 'D4', 'D3', 'D2', 'D1', 'D0']);
  });
  it('ids unique, offsets unique, supply and ground types', () => {
    expect(new Set(def.pins.map((p: any) => p.id)).size).toBe(def.pins.length);
    for (const s of ['left', 'right'] as const) { const o = col(s).map((p: any) => p.offset); expect(new Set(o).size).toBe(o.length); }
    for (const id of ['3V3', '5V', 'VIN', 'IOREF']) expect(byId(id).type).toBe('vcc');
    for (const id of ['GND', 'GND2', 'GND3']) expect(byId(id).type).toBe('gnd');
    for (const id of ['RESET', 'AREF']) expect(byId(id).type).toBe('passive');
  });
  it('port, bit and Arduino number of every I/O pin (pinout PDF and pins_arduino.h)', () => {
    const want: Record<string, [string, number, number]> = {
      D0: ['D', 2, 0], D1: ['D', 3, 1], D2: ['D', 1, 2], D3: ['D', 0, 3], D4: ['D', 4, 4], D5: ['C', 6, 5], D6: ['D', 7, 6], D7: ['E', 6, 7],
      D8: ['B', 4, 8], D9: ['B', 5, 9], D10: ['B', 6, 10], D11: ['B', 7, 11], D12: ['D', 6, 12], D13: ['C', 7, 13],
      A0: ['F', 7, 18], A1: ['F', 6, 19], A2: ['F', 5, 20], A3: ['F', 4, 21], A4: ['F', 1, 22], A5: ['F', 0, 23],
    };
    for (const [id, [port, bit, gpio]] of Object.entries(want)) { const p = byId(id); expect([id, p.avrPort, p.avrBit, p.gpioNumber]).toEqual([id, port, bit, gpio]); }
    expect(def.pins.filter((p: any) => p.avrPort).length).toBe(20);
  });
  it('analog inputs: the catalog adc value is the Arduino analog index (A0..A5 are 0..5; the chip ADC numbers differ, A0 = ADC7) and A6..A11 sit on D4, D6, D8, D9, D10, D12', () => {
    for (let n = 0; n < 6; n++) expect(byId(`A${n}`).adcChannel).toBe(n);
    const onDigital: Record<string, number> = { D4: 6, D6: 7, D8: 8, D9: 9, D10: 10, D12: 11 };
    for (const [id, ch] of Object.entries(onDigital)) expect([id, byId(id).adcChannel]).toEqual([id, ch]);
    expect(def.pins.filter((p: any) => p.adcChannel !== undefined).map((p: any) => p.id).sort()).toEqual(['A0', 'A1', 'A2', 'A3', 'A4', 'A5', ...Object.keys(onDigital)].sort());
  });
  it('roles: I2C SDA D2 and SCL D3 (A4 and A5 are not I2C), UART D0 RX and D1 TX, PWM on D5 D6 D9 D10 D11 D13, no SPI role on the header', () => {
    expect([byId('D2').type, byId('D3').type]).toEqual(['i2c_sda', 'i2c_scl']);
    expect([byId('A4').type, byId('A5').type]).toEqual(['adc', 'adc']);
    expect([byId('D0').type, byId('D1').type]).toEqual(['uart_rx', 'uart_tx']);
    for (const id of ['D5', 'D6', 'D9', 'D10', 'D11', 'D13']) expect([id, byId(id).type]).toEqual([id, 'pwm']);
    for (const id of ['D4', 'D7', 'D8', 'D12']) expect([id, byId(id).type]).toEqual([id, 'gpio']);
    expect(def.pins.some((p: any) => String(p.type).startsWith('spi_'))).toBe(false);
  });
  it('LED_BUILTIN is D13 and the board is 5 V', () => {
    expect(def.builtInLedGpio).toBe(13);
    expect(def.operatingVoltage).toBe(5);
  });
});

describe('Leonardo behaviour', () => {
  it('analogRead(A0), analogRead(18) and analogRead(0) read the pot on A0 (core A0 = 18)', () => {
    const { comps, wires } = pot('A0');
    const r = run('void setup(){ Serial.begin(9600); delay(30); Serial.println(analogRead(A0)); Serial.println(analogRead(18)); Serial.println(analogRead(0)); }\nvoid loop(){}', comps, wires);
    expect(r.out.length).toBe(3);
    for (const v of r.out.map(Number)) { expect(v).toBeGreaterThan(505); expect(v).toBeLessThan(518); }
    expect(r.notices).toEqual([]);
  });
  it('analogRead(A5) reads A5, and analogRead(A6) reads the pot on D4 (core A6 = 24)', () => {
    const a5 = pot('A5'); const a6 = pot('D4');
    const r5 = run('void setup(){ Serial.begin(9600); delay(30); Serial.println(analogRead(A5)); }\nvoid loop(){}', a5.comps, a5.wires);
    const r6 = run('void setup(){ Serial.begin(9600); delay(30); Serial.println(analogRead(A6)); Serial.println(analogRead(24)); }\nvoid loop(){}', a6.comps, a6.wires);
    expect(Number(r5.out[0])).toBeGreaterThan(505); expect(Number(r5.out[0])).toBeLessThan(518);
    expect(r6.out.length).toBe(2);
    for (const v of r6.out.map(Number)) { expect(v).toBeGreaterThan(505); expect(v).toBeLessThan(518); }
  });
  it('an I2C scan finds a DS3231 on D2 (SDA) and D3 (SCL)', () => {
    const r = run('#include <Wire.h>\nvoid setup() { Serial.begin(9600); Wire.begin(); for (int a = 1; a < 127; a++) { Wire.beginTransmission(a); if (Wire.endTransmission() == 0) { Serial.print("found 0x"); Serial.println(a, HEX); } } }\nvoid loop() {}',
      [{ id: 'dev', kind: 'ds3231-rtc', x: 300, y: 0 }, { id: 'v', kind: 'power-5v', x: 0, y: 300 }, { id: 'g', kind: 'power-gnd', x: 0, y: 340 }],
      [wire('w1', ['b', 'D2'], ['dev', 'SDA']), wire('w2', ['b', 'D3'], ['dev', 'SCL']), wire('w3', ['v', 'OUT'], ['dev', 'VCC']), wire('w4', ['g', 'GND'], ['dev', 'GND'])]);
    expect(r.out).toContain('found 0x68');
  });
  it('an I2C scan finds nothing on A4 and A5 (they are plain analog pins on a Leonardo)', () => {
    const r = run('#include <Wire.h>\nvoid setup() { Serial.begin(9600); Wire.begin(); int n = 0; for (int a = 1; a < 127; a++) { Wire.beginTransmission(a); if (Wire.endTransmission() == 0) n++; } Serial.println(n); }\nvoid loop() {}',
      [{ id: 'dev', kind: 'ds3231-rtc', x: 300, y: 0 }, { id: 'v', kind: 'power-5v', x: 0, y: 300 }, { id: 'g', kind: 'power-gnd', x: 0, y: 340 }],
      [wire('w1', ['b', 'A4'], ['dev', 'SDA']), wire('w2', ['b', 'A5'], ['dev', 'SCL']), wire('w3', ['v', 'OUT'], ['dev', 'VCC']), wire('w4', ['g', 'GND'], ['dev', 'GND'])]);
    expect(r.out).toEqual(['0']);
  });
  it('Serial prints', () => {
    expect(run('void setup(){ Serial.begin(9600); Serial.println("hi"); }\nvoid loop(){}').out).toContain('hi');
  });
  it('analogWrite: PWM on 3 5 6 9 10 11 13 keeps a duty, 4 7 8 12 are plain digital levels, no "not modelled" notice', () => {
    const drive = (pin: number) => {
      const r = run(`void setup(){ analogWrite(${pin}, 51); }\nvoid loop(){ delay(10); }`);
      return { d: (r.e as any).runners.get('b').getPinDrives()[`b:D${pin}`] as { mode: string; pwmDuty: number }, notices: r.notices };
    };
    for (const p of [3, 5, 6, 9, 10, 11, 13]) { const x = drive(p); expect([p, x.d.mode]).toEqual([p, 'pwm']); expect(x.d.pwmDuty).toBeCloseTo(0.2, 5); expect(x.notices).toEqual([]); }
    for (const p of [2, 4, 7, 8, 12]) expect([p, drive(p).d.mode]).toEqual([p, 'output']);
  });
  it('direct port writes land on the real pins: PORTD bit 4 is D4, PORTB bit 5 is D9, PORTC bit 7 is D13', () => {
    const r = run('void setup(){ DDRD = 0x10; PORTD = 0x10; DDRB = 0x20; PORTB = 0x20; DDRC = 0x80; PORTC = 0x80; }\nvoid loop(){ delay(10); }');
    const d = (r.e as any).runners.get('b').getPinDrives();
    expect([d['b:D4']?.digitalHigh, d['b:D9']?.digitalHigh, d['b:D13']?.digitalHigh]).toEqual([true, true, true]);
    expect(d['b:D5']?.digitalHigh ?? false).toBe(false);
  });
});

describe('Leonardo card and ledger', () => {
  const card = readFileSync(`${__dirname}/../../docs/validation/boards/arduino-leonardo.md`, 'utf8');
  const ledger = readFileSync(`${__dirname}/../../docs/ledgers/sources.json`, 'utf8');
  it('the card has the seven sections, the generic-model label, and every URL is in the ledger', () => {
    for (const h of ['## Part', '## Accuracy label', '## Sources', '## Model', '## Test cases', '## Known limits', '## Status']) expect(card).toContain(h);
    expect(card).toContain('`generic-model`');
    expect(card).toMatch(/Windows and macOS are unverified/);
    for (const u of ['https://docs.arduino.cc/resources/pinouts/A000057-full-pinout.pdf', 'https://raw.githubusercontent.com/arduino/ArduinoCore-avr/master/variants/leonardo/pins_arduino.h']) { expect(card).toContain(u); expect(ledger).toContain(u); }
  });
});
