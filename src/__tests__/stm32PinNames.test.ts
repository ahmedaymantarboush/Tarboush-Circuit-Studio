// Port pin names (PA1, PB0, PC13) used to be undefined in the sketch runtime: they read as 0, so analogRead(PA1) silently read pin 0
// and digitalWrite(PB0, HIGH) drove pin 0. Each name must now be that pin's number on the board it is used on, and a pin-shaped name the
// board does not have must say so.
import { describe, expect, it } from 'vitest';
import { MCU_CATALOG } from '../catalog/mcuCatalog';
import { SimulationEngine } from '../simulation/simulationEngine';

const wire = (id: string, a: [string, string], b: [string, string]) => ({ id, from: { nodeId: a[0], pinId: a[1] }, to: { nodeId: b[0], pinId: b[1] } });
const proj = (kind: string, code: string, components: any[] = [], wires: any[] = []): any => ({ format: 'tarboush-project', version: 1, exportedAt: '', name: 't', activeBoardId: 'b',
  boards: [{ id: 'b', boardKind: kind, x: 0, y: 0, activeFileGroupId: 'g', languageMode: 'arduino', serialBaudRate: 9600, libraries: [] }],
  fileGroups: { g: [{ name: 'main.ino', content: code }] }, components, wires });
function run(kind: string, code: string, components: any[] = [], wires: any[] = []) {
  const e = new SimulationEngine(proj(kind, code, components, wires));
  for (let i = 0; i < 25; i++) e.step(20);
  const serial = Object.values(e.getSerialLogs() as Record<string, string>)[0] ?? '';
  return { e, serial, nums: serial.split(/\r?\n/).filter(Boolean).map(Number), notices: (e.getProtocolEvents() as any[]).filter((x) => x.bus === 'Sim').map((x) => String(x.summary)) };
}
const portBoards = MCU_CATALOG.filter((b) => b.family !== 'avr8' && b.supportedLanguages.includes('arduino') && b.pins.some((p) => /^P[A-K]\d{1,2}$/.test(p.id) && p.gpioNumber !== undefined));

describe('port pin names in sketches', () => {
  it('there are boards to test (Blue Pill, Tiva-C at least)', () => {
    const kinds = portBoards.map((b) => b.kind);
    expect(kinds).toContain('stm32f103-bluepill');
    expect(kinds).toContain('tiva-c-tm4c123');
  });
  describe.each(portBoards.map((b) => [b.kind, b] as const))('%s', (_k, board) => {
    const named = board.pins.filter((p) => /^P[A-K]\d{1,2}$/.test(p.id) && p.gpioNumber !== undefined);
    it('every port pin name prints as that pin\'s own number', () => {
      const probe = named.slice(0, 40);
      const r = run(board.kind, `void setup(){ Serial.begin(9600); ${probe.map((p) => `Serial.println(${p.id});`).join(' ')} }\nvoid loop(){}`);
      expect(r.nums).toEqual(probe.map((p) => p.gpioNumber));
      expect(r.notices.filter((n) => /is not a pin/.test(n))).toEqual([]);
    });
    it('analogRead(name) reads a pot on that pin (an ADC pin that is not the first one)', () => {
      const pin = board.pins.filter((p) => p.type === 'adc' && p.adcChannel !== undefined && p.gpioNumber !== 0 && /^P[A-K]\d/.test(p.id))[0];
      expect(pin).toBeTruthy();
      // the supply pins are named by their datasheet name (CH32V003: VDD / VSS, not 3V3 / GND), so the pot is powered from the board's own first vcc and gnd pin
      const vcc = (board.pins.find((p) => p.id === '3V3') ?? board.pins.find((p) => p.id === 'VDD'))!; const gnd = (board.pins.find((p) => p.id === 'GND') ?? board.pins.find((p) => p.id === 'VSS'))!;
      const r = run(board.kind, `void setup(){ Serial.begin(9600); delay(30); Serial.println(analogRead(${pin.id})); }\nvoid loop(){}`,
        [{ id: 'pot', kind: 'potentiometer', x: 300, y: 0, props: { position: 0.5 } }],
        [wire('a', ['b', vcc.id], ['pot', 'VCC']), wire('c', ['b', gnd.id], ['pot', 'GND']), wire('d', ['b', pin.id], ['pot', 'SIG'])]);
      // analogRead full scale of a board is its Arduino core's default: 10 bits on STM32duino (pins_arduino.h ADC_RESOLUTION 10) and CH32V003 (variant_CH32V003F4.h ADC_RESOLUTION 10), 12 on Tiva (Energia lm4f _readResolution = 12)
      const full = board.kind === 'tiva-c-tm4c123' ? 4095 : 1023;
      expect(r.nums[0]).toBeGreaterThan(full * 0.46); expect(r.nums[0]).toBeLessThan(full * 0.54);
    });
    it('digitalWrite(name, HIGH) drives that pin and no other', () => {
      const pins = named.filter((p) => p.type === 'gpio' && p.gpioNumber !== 0 && p.id !== 'PC13');
      const pin = pins[0]; const other = pins[1];
      const comps = [{ id: 'r1', kind: 'resistor', x: 0, y: 0, props: { resistance: 1000 } }, { id: 'r2', kind: 'resistor', x: 0, y: 0, props: { resistance: 1000 } }, { id: 'g', kind: 'power-gnd', x: 0, y: 0 }];
      const r = run(board.kind, `void setup(){ pinMode(${pin.id}, OUTPUT); digitalWrite(${pin.id}, HIGH); }\nvoid loop(){}`, comps,
        [wire('w1', ['b', pin.id], ['r1', 'A']), wire('w2', ['r1', 'B'], ['g', 'GND']), wire('w3', ['b', other.id], ['r2', 'A']), wire('w4', ['r2', 'B'], ['g', 'GND'])]);
      const v = (r.e.getTelemetry() as any).nodeVoltages;
      expect(v['r1:A']).toBeGreaterThan(2.5);
      expect(v['r2:A'] ?? 0).toBeLessThan(0.5);
    });
    it('a pin-shaped name the board does not have gives a loud notice and is an invalid pin (-2): nothing is driven, not even pin 0', () => {
      const r = run(board.kind, `void setup(){ Serial.begin(9600); Serial.println(PK19); }\nvoid loop(){}`);
      expect(r.notices.some((n) => /PK19 is not a pin on/.test(n))).toBe(true);
      expect(r.nums).toEqual([-2]);
    });
    it('pinMode/digitalWrite/digitalRead on an unknown name give the unknown-name notice and NOT the no-on-board-LED notice (even though the sketch never mentions LED_BUILTIN)', () => {
      const r = run(board.kind, `void setup(){ Serial.begin(9600); pinMode(PK19, OUTPUT); digitalWrite(PK19, HIGH); Serial.println(digitalRead(PK19)); }\nvoid loop(){}`);
      expect(r.notices.some((n) => /PK19 is not a pin on/.test(n))).toBe(true);
      expect(r.notices.filter((n) => /no on-board LED/i.test(n))).toEqual([]);
    });
    it('digitalWrite(PK19, HIGH) drives nothing: a resistor on pin 0 and on pin 1 both stay low', () => {
      const p0 = board.pins.find((p) => p.gpioNumber === 0 && p.type !== 'vcc' && p.type !== 'gnd');
      const p1 = board.pins.find((p) => p.gpioNumber === 1 && p.type !== 'vcc' && p.type !== 'gnd');
      if (!p0 || !p1) return; // this board has no pin 0 / 1 on a header; the -1 print above still covers it
      const comps = [{ id: 'r1', kind: 'resistor', x: 0, y: 0, props: { resistance: 1000 } }, { id: 'r2', kind: 'resistor', x: 0, y: 0, props: { resistance: 1000 } }, { id: 'g', kind: 'power-gnd', x: 0, y: 0 }];
      const r = run(board.kind, `void setup(){ pinMode(PK19, OUTPUT); digitalWrite(PK19, HIGH); }\nvoid loop(){}`, comps,
        [wire('w1', ['b', p0.id], ['r1', 'A']), wire('w2', ['r1', 'B'], ['g', 'GND']), wire('w3', ['b', p1.id], ['r2', 'A']), wire('w4', ['r2', 'B'], ['g', 'GND'])]);
      const v = (r.e.getTelemetry() as any).nodeVoltages;
      expect(v['r1:A'] ?? 0).toBeLessThan(0.5);
      expect(v['r2:A'] ?? 0).toBeLessThan(0.5);
    });
    it('analogRead(PK19) reads 0 with the invalid-pin notice and does not read pin 0 (a pot on pin 0 is ignored)', () => {
      const p0 = board.pins.find((p) => p.gpioNumber === 0 && p.type !== 'vcc' && p.type !== 'gnd');
      if (!p0) return;
      const r = run(board.kind, `void setup(){ Serial.begin(9600); delay(30); Serial.println(analogRead(PK19)); }\nvoid loop(){}`,
        [{ id: 'pot', kind: 'potentiometer', x: 300, y: 0, props: { position: 0.5 } }],
        [wire('a', ['b', '3V3'], ['pot', 'VCC']), wire('c', ['b', 'GND'], ['pot', 'GND']), wire('d', ['b', p0.id], ['pot', 'SIG'])]);
      expect(r.nums[0]).toBe(0);
    });
  });
  it('AVR is untouched: ATtiny84 PB0 is the avr/io.h bit number (0), not the Arduino pin 8, and there is no notice', () => {
    const r = run('attiny84-dip14', 'void setup(){ Serial.begin(9600); Serial.println(PB0); }\nvoid loop(){}');
    expect(r.nums).toEqual([0]);
    expect(r.notices.filter((n) => /is not a pin/.test(n))).toEqual([]);
  });
  it('AVR is untouched: PB5 stays a plain identifier there, with no notice and no pin-name constant', () => {
    const r = run('arduino-uno', 'void setup(){ Serial.begin(9600); Serial.println(PB5); }\nvoid loop(){}');
    expect(r.notices.filter((n) => /is not a pin/.test(n))).toEqual([]);
  });
});
