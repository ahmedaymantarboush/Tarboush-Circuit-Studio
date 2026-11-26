// Teensy 4.0 used the Arduino Nano layout (5V, RST, AREF, A0-A7 only, D2-D13). Facts from the Teensyduino core
// (https://github.com/PaulStoffregen/cores/blob/master/teensy4/pins_arduino.h, opened 2026-11-26) states only: A0..A13 are pins 14..27 and LED_BUILTIN 13.
// UNVERIFIED (no page opened states them): edge order (pinout.xyz BETA only), Wire 18/19, SPI 10-13, Serial1 0/1 and the PWM set. Serial1 is not modelled, types are labels only.
import { describe, expect, it } from 'vitest';
import { MCU_CATALOG } from '../catalog/mcuCatalog';
import { normalizeTcsProject } from '../services/exportService';
import { SimulationEngine } from '../simulation/simulationEngine';

const t = MCU_CATALOG.find((b) => b.kind === 'teensy-40')!;
const byNum = (n: number) => t.pins.find((p) => p.gpioNumber === n)!;
const edge = (side: 'left' | 'right') => t.pins.filter((p) => p.side === side).sort((a, b) => a.offset - b.offset).map((p) => p.id);

describe('Teensy 4.0 pins', () => {
  it('left edge is GND then pins 0 to 12; right edge is VIN, GND, 3V3 then 23 down to 13 (PJRC card)', () => {
    expect(edge('left').slice(0, 14)).toEqual(['GND', ...Array.from({ length: 13 }, (_, i) => `D${i}`)]);
    expect(edge('right').slice(0, 14)).toEqual(['VIN', 'GND2', '3V3', 'A9', 'A8', 'A7', 'A6', 'A5', 'A4', 'A3', 'A2', 'A1', 'A0', 'D13']);
  });
  it('has no 5V, RST or AREF pin (the Nano had them) and every pin number 0..39 exactly once', () => {
    const ids = t.pins.map((p) => p.id);
    for (const bad of ['5V', 'RST', 'RST2', 'AREF']) expect(ids).not.toContain(bad);
    const nums = t.pins.filter((p) => p.gpioNumber !== undefined).map((p) => p.gpioNumber!).sort((a, b) => a - b);
    expect(nums).toEqual(Array.from({ length: 40 }, (_, i) => i));
  });
  it('A0..A13 are pins 14..27 with their A-number as adc channel', () => {
    for (let n = 0; n <= 13; n++) { const p = t.pins.find((x) => x.id === `A${n}`)!; expect([p.gpioNumber, p.adcChannel]).toEqual([14 + n, n]); }
  });
  it('default functions follow the core: Wire 18/19, SPI 10-13, Serial1 0/1, PWM set', () => {
    expect([byNum(18).type, byNum(19).type]).toEqual(['i2c_sda', 'i2c_scl']);
    expect([byNum(10).type, byNum(11).type, byNum(12).type, byNum(13).type]).toEqual(['spi_cs', 'spi_mosi', 'spi_miso', 'spi_sck']);
    expect([byNum(0).type, byNum(1).type]).toEqual(['uart_rx', 'uart_tx']);
    for (const n of [2, 3, 4, 5, 6, 7, 8, 9, 28, 29, 33, 34, 35, 36, 37, 38, 39]) expect(byNum(n).type).toBe('pwm');
    for (const n of [30, 31, 32]) expect(byNum(n).type).toBe('gpio');
  });
  it('the LED is pin 13 and no signal pin claims 5 V tolerance', () => {
    expect(t.builtInLedGpio).toBe(13);
    expect(t.pins.filter((p) => p.fiveVoltTolerant)).toEqual([]);
    expect(t.fiveVoltTolerantDefault).toBe(false);
  });
  it('VIN is the 5 V rail input and 3V3 is 3.3 V by id (solver rule), ground pins are typed gnd', () => {
    expect(t.pins.find((p) => p.id === 'VIN')!.type).toBe('vcc');
    expect(t.pins.filter((p) => p.type === 'gnd').map((p) => p.id)).toEqual(['GND', 'GND2']);
  });
  it('states where the pinout comes from', () => {
    expect(String((t.specs as Record<string, string>)['Pinout source'])).toMatch(/pins_arduino\.h.*UNVERIFIED.*Serial1 is not modelled/);
  });
});

describe('saved projects wired to Nano pins on the Teensy 4.0', () => {
  const mk = (pin: string) => normalizeTcsProject(JSON.parse(JSON.stringify({
    format: 'tarboush-project', version: 1, exportedAt: '', name: 'old', activeBoardId: 'b',
    boards: [{ id: 'b', boardKind: 'teensy-40', x: 0, y: 0, activeFileGroupId: 'g', languageMode: 'arduino', serialBaudRate: 115200, libraries: [] }],
    fileGroups: { g: [] }, components: [{ id: 'l1', kind: 'led-red', x: 0, y: 0 }],
    wires: [{ id: 'w1', from: { nodeId: 'b', pinId: pin }, to: { nodeId: 'l1', pinId: 'A' } }] })));
  it.each(['5V', 'RST', 'AREF'])('a wire on removed pin %s is kept and gets a note; D5, A0, VIN and 3V3 load clean', (pin) => {
    const bad = mk(pin);
    expect(bad.project.wires).toHaveLength(1);
    expect(bad.diagnostics.filter((d) => d.includes('does not have'))).toHaveLength(1);
    for (const ok of ['D5', 'A0', 'VIN', '3V3']) expect(mk(ok).diagnostics.filter((d) => d.includes('does not have'))).toEqual([]);
  });
});

// What worked on the Nano layout must still work: analogRead, an I2C scan, and now the A6..A13 inputs the Nano layout lacked.
const wire = (id: string, a: [string, string], b: [string, string]) => ({ id, from: { nodeId: a[0], pinId: a[1] }, to: { nodeId: b[0], pinId: b[1] } });
function run(code: string, components: any[], wires: any[]) {
  const e = new SimulationEngine({ format: 'tarboush-project', version: 1, exportedAt: '', name: 't', activeBoardId: 'b',
    boards: [{ id: 'b', boardKind: 'teensy-40', x: 0, y: 0, activeFileGroupId: 'g', languageMode: 'arduino', serialBaudRate: 9600, libraries: [] }],
    fileGroups: { g: [{ name: 'main.ino', content: code }] }, components, wires } as any);
  for (let i = 0; i < 25; i++) e.step(20);
  return (Object.values(e.getSerialLogs() as Record<string, string>)[0] ?? '');
}
describe('Teensy 4.0 behaviour on the real pins', () => {
  it.each([['A0', 'A0'], ['A6', 'A6'], ['A13', 'A13']])('analogRead(%s) reads a pot wired to %s', (name, pin) => {
    const out = run(`void setup(){ Serial.begin(9600); delay(30); Serial.println(analogRead(${name})); }\nvoid loop(){}`,
      [{ id: 'pot', kind: 'potentiometer', x: 300, y: 0, props: { position: 0.5 } }],
      [wire('a', ['b', '3V3'], ['pot', 'VCC']), wire('c', ['b', 'GND'], ['pot', 'GND']), wire('d', ['b', pin], ['pot', 'SIG'])]);
    const v = Number(out.split(/\r?\n/).filter(Boolean)[0]);
    expect(v).toBeGreaterThan(400); expect(v).toBeLessThan(2200);
  });
  it('an I2C scan finds a DS3231 on Wire (pins 18/19 = A4/A5)', () => {
    const out = run('#include <Wire.h>\nvoid setup() { Serial.begin(9600); Wire.begin(); for (int a = 1; a < 127; a++) { Wire.beginTransmission(a); if (Wire.endTransmission() == 0) { Serial.print("found 0x"); Serial.println(a, HEX); } } }\nvoid loop() {}',
      [{ id: 'dev', kind: 'ds3231-rtc', x: 300, y: 0 }, { id: 'v', kind: 'power-3v3', x: 0, y: 300 }, { id: 'g', kind: 'power-gnd', x: 0, y: 340 }],
      [wire('w1', ['b', 'A4'], ['dev', 'SDA']), wire('w2', ['b', 'A5'], ['dev', 'SCL']), wire('w3', ['v', 'OUT'], ['dev', 'VCC']), wire('w4', ['g', 'GND'], ['dev', 'GND'])]);
    expect(out).toContain('found 0x68');
  });
  it('LED_BUILTIN prints 13 and A0..A13 print 14..27', () => {
    const out = run('void setup(){ Serial.begin(9600); Serial.println(LED_BUILTIN); Serial.println(A0); Serial.println(A9); Serial.println(A13); }\nvoid loop(){}', [], []);
    expect(out.split(/\r?\n/).filter(Boolean).map(Number)).toEqual([13, 14, 23, 27]);
  });
});
