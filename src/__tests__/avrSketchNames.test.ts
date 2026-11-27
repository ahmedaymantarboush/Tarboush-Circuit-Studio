// Sketch names (SDA, SCL, MOSI, MISO, SCK, SS, LED_BUILTIN, A6/A7) of the AVR boards, from each board's own core variant file, opened 2026-11-27:
//   https://raw.githubusercontent.com/arduino/ArduinoCore-avr/master/variants/standard/pins_arduino.h  (Uno: SS 10, MOSI 11, MISO 12, SCK 13, SDA 18, SCL 19, A6 20, A7 21, LED_BUILTIN 13)
//   https://raw.githubusercontent.com/arduino/ArduinoCore-avr/master/variants/eightanaloginputs/pins_arduino.h  (Nano and Pro Mini: includes the standard variant)
//   https://raw.githubusercontent.com/arduino/ArduinoCore-avr/master/variants/mega/pins_arduino.h  (SS 53, MOSI 51, MISO 50, SCK 52, SDA 20, SCL 21)
//   https://raw.githubusercontent.com/arduino/ArduinoCore-avr/master/variants/leonardo/pins_arduino.h  (SS 17, MOSI 16, MISO 14, SCK 15, SDA 2, SCL 3)
import { describe, expect, it } from 'vitest';
import { SimulationEngine } from '../simulation/simulationEngine';

const NAMES = ['SS', 'MOSI', 'MISO', 'SCK', 'SDA', 'SCL', 'LED_BUILTIN', 'A6', 'A7'];
const std = [10, 11, 12, 13, 18, 19, 13, 20, 21];
const TABLE: Record<string, number[]> = {
  'arduino-uno': std, 'arduino-nano': std, 'arduino-pro-mini-5v': std, 'arduino-pro-mini-3v3': std,
  'arduino-mega': [53, 51, 50, 52, 20, 21, 13, 60, 61],
  'arduino-leonardo': [17, 16, 14, 15, 2, 3, 13, 24, 25],
};
function names(kind: string): number[] {
  const code = `void setup(){ Serial.begin(9600); delay(30); ${NAMES.map((n) => `Serial.println(${n});`).join(' ')} }\nvoid loop(){}`;
  const e = new SimulationEngine({ format: 'tarboush-project', version: 1, exportedAt: '', name: 't', activeBoardId: 'b',
    boards: [{ id: 'b', boardKind: kind, x: 0, y: 0, activeFileGroupId: 'g', languageMode: 'arduino', serialBaudRate: 9600, libraries: [] }],
    fileGroups: { g: [{ name: 'main.ino', content: code }] }, components: [], wires: [] } as any);
  for (let i = 0; i < 25; i++) e.step(20);
  return (Object.values(e.getSerialLogs() as Record<string, string>)[0] ?? '').split(/\r?\n/).filter(Boolean).map(Number);
}
describe('AVR sketch names follow each core variant', () => {
  for (const [kind, want] of Object.entries(TABLE)) {
    it(`${kind}: ${NAMES.join(', ')} = ${want.join(', ')}`, () => { expect(names(kind)).toEqual(want); });
  }
});
