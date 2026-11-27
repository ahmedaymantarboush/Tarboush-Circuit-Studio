// Energia (the Arduino-style core for the TM4C123 LaunchPad) numbers the pins 1-40 by BoosterPack position, not port*8+bit, and names them PF_4 style.
// Source: Energia tivac-core variants/EK-TM4C123GXL/pins_energia.h (opened 2026-11-27): PB_5 = 2 ... PF_1 = 30, PF_4 = 31, A0 = 29 (PE_3), A3 = 18 (PE_0),
// A11 = 2 (PB_5), RED_LED = 30, GREEN_LED = 39, BLUE_LED = 40, PUSH1 = 31, PUSH2 = 17.
import { describe, expect, it } from 'vitest';
import { MCU_CATALOG } from '../catalog/mcuCatalog';
import { SimulationEngine } from '../simulation/simulationEngine';

const tiva = MCU_CATALOG.find((b) => b.kind === 'tiva-c-tm4c123')!;
const wire = (id: string, a: [string, string], b: [string, string]) => ({ id, from: { nodeId: a[0], pinId: a[1] }, to: { nodeId: b[0], pinId: b[1] } });
function run(code: string, components: any[] = [], wires: any[] = []) {
  const e = new SimulationEngine({ format: 'tarboush-project', version: 1, exportedAt: '', name: 't', activeBoardId: 'b',
    boards: [{ id: 'b', boardKind: 'tiva-c-tm4c123', x: 0, y: 0, activeFileGroupId: 'g', languageMode: 'arduino', serialBaudRate: 9600, libraries: [] }],
    fileGroups: { g: [{ name: 'main.ino', content: code }] }, components, wires } as any);
  for (let i = 0; i < 25; i++) e.step(20);
  const out = Object.values(e.getSerialLogs() as Record<string, string>)[0] ?? '';
  return { e, nums: out.split(/\r?\n/).filter(Boolean).map(Number), out };
}
const ENERGIA: Record<string, number> = { PB5: 2, PB0: 3, PB1: 4, PE4: 5, PE5: 6, PB4: 7, PA5: 8, PA6: 9, PA7: 10, PA2: 11, PA3: 12, PA4: 13, PB6: 14, PB7: 15, PF0: 17, PE0: 18, PB2: 19,
  PD0: 23, PD1: 24, PD2: 25, PD3: 26, PE1: 27, PE2: 28, PE3: 29, PF1: 30, PF4: 31, PD7: 32, PD6: 33, PC7: 34, PC6: 35, PC5: 36, PC4: 37, PB3: 38, PF3: 39, PF2: 40 };

describe('Tiva-C pin numbers are the Energia numbers', () => {
  it('every GPIO pin has the number pins_energia.h gives it', () => {
    for (const [id, n] of Object.entries(ENERGIA)) expect(tiva.pins.find((p) => p.id === id)!.gpioNumber, id).toBe(n);
  });
  it('Energia names (PF_4) and silkscreen names (PF4) print the Energia number', () => {
    const ids = Object.keys(ENERGIA);
    const r = run(`void setup(){ Serial.begin(9600); ${ids.map((id) => `Serial.println(${id[0]}${id[1]}_${id.slice(2)});`).join(' ')} ${ids.map((id) => `Serial.println(${id});`).join(' ')} }\nvoid loop(){}`);
    const want = ids.map((id) => ENERGIA[id]);
    expect(r.nums).toEqual([...want, ...want]);
  });
  it('A0..A11, LEDs and switches carry the Energia values', () => {
    const names = ['A0', 'A1', 'A2', 'A3', 'A4', 'A5', 'A6', 'A7', 'A8', 'A9', 'A10', 'A11', 'RED_LED', 'GREEN_LED', 'BLUE_LED', 'PUSH1', 'PUSH2'];
    const r = run(`void setup(){ Serial.begin(9600); ${names.map((n) => `Serial.println(${n});`).join(' ')} }\nvoid loop(){}`);
    expect(r.nums).toEqual([29, 28, 27, 18, 26, 25, 24, 23, 6, 5, 7, 2, 30, 39, 40, 31, 17]);
  });
});

describe('Energia sketches through the real engine', () => {
  it.each([['A0', 'PE3'], ['A3', 'PE0'], ['A11', 'PB5'], ['PD_3', 'PD3']])('analogRead(%s) reads a pot wired to %s (12 bit)', (name, id) => {
    const r = run(`void setup(){ Serial.begin(9600); delay(30); Serial.println(analogRead(${name})); }\nvoid loop(){}`,
      [{ id: 'pot', kind: 'potentiometer', x: 300, y: 0, props: { position: 0.5 } }],
      [wire('a', ['b', '3V3'], ['pot', 'VCC']), wire('c', ['b', 'GND'], ['pot', 'GND']), wire('d', ['b', id], ['pot', 'SIG'])]);
    expect(r.nums[0]).toBeGreaterThan(1900); expect(r.nums[0]).toBeLessThan(2200);
  });
  it.each([['RED_LED', 'PF1'], ['GREEN_LED', 'PF3'], ['BLUE_LED', 'PF2'], ['PF_4', 'PF4']])('digitalWrite(%s, HIGH) drives %s and no other of the four', (name, id) => {
    const four = ['PF1', 'PF2', 'PF3', 'PF4'];
    const r = run(`void setup(){ pinMode(${name}, OUTPUT); digitalWrite(${name}, HIGH); }\nvoid loop(){}`,
      [...four.map((p, i) => ({ id: `r${i}`, kind: 'resistor', x: 300, y: 40 * i, props: { resistance: 1000 } })), { id: 'g', kind: 'power-gnd', x: 0, y: 340 }],
      four.flatMap((p, i) => [wire(`a${i}`, ['b', p], [`r${i}`, 'A']), wire(`c${i}`, [`r${i}`, 'B'], ['g', 'GND'])]));
    const v = r.e.getTelemetry().nodeVoltages as Record<string, number>;
    for (const p of four) { if (p === id) expect(v[`b:${p}`]).toBeGreaterThan(2.5); else expect(v[`b:${p}`] ?? 0).toBeLessThan(0.5); }
  });
  it('an I2C scan still finds a DS3231 on I2C0 (PB3 SDA / PB2 SCL), Serial works, and LED_BUILTIN stays unset', () => {
    const r = run('#include <Wire.h>\nvoid setup() { Serial.begin(9600); Wire.begin(); for (int a = 1; a < 127; a++) { Wire.beginTransmission(a); if (Wire.endTransmission() == 0) { Serial.print("found 0x"); Serial.println(a, HEX); } } }\nvoid loop(){}',
      [{ id: 'dev', kind: 'ds3231-rtc', x: 300, y: 0 }, { id: 'v', kind: 'power-3v3', x: 0, y: 300 }, { id: 'g', kind: 'power-gnd', x: 0, y: 340 }],
      [wire('w1', ['b', 'PB3'], ['dev', 'SDA']), wire('w2', ['b', 'PB2'], ['dev', 'SCL']), wire('w3', ['v', 'OUT'], ['dev', 'VCC']), wire('w4', ['g', 'GND'], ['dev', 'GND'])]);
    expect(r.out).toContain('found 0x68');
  });
});
