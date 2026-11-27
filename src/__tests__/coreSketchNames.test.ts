// Sketch names (SS, MOSI, MISO, SCK, SDA, SCL, LED_BUILTIN) of the ARM, RP2040 and ESP32 boards, from each board's own core variant file, opened 2026-11-27:
//   https://raw.githubusercontent.com/adafruit/ArduinoCore-samd/master/variants/feather_m0/variant.h  (SS = PIN_A2 = 16 "reference only", MOSI 23, MISO 22, SCK 24, SDA 20, SCL 21)
//   https://raw.githubusercontent.com/arduino/ArduinoCore-samd/master/variants/arduino_zero/variant.h  (same numbers)
//   https://raw.githubusercontent.com/arduino/ArduinoCore-sam/master/variants/arduino_due_x/variant.h  (SS = BOARD_SPI_SS0 = 10, MOSI 75, MISO 74, SCK 76, SDA 20, SCL 21, LED_BUILTIN 13)
//   https://raw.githubusercontent.com/Seeed-Studio/ArduinoCore-samd/master/variants/XIAO_m0/variant.h  (SS 4, MOSI 10, MISO 9, SCK 8, SDA 4, SCL 5)
//   https://raw.githubusercontent.com/earlephilhower/arduino-pico/master/variants/adafruit_feather/pins_arduino.h and variants/generic/common.h  (SPI0 SS 17, MOSI 19, MISO 20, SCK 18, Wire0 SDA 2, SCL 3, PIN_LED 13)
//   https://raw.githubusercontent.com/espressif/arduino-esp32/master/variants/arduino_nano_nora/pins_arduino.h  (ESP32-style GPIO numbering: SS 21, MOSI 38, MISO 47, SCK 48, SDA 11, SCL 12, LED_BUILTIN 48)
// Conflict note: the Feather M0 pinout draws SS on nothing; the core sets SS to A2 (16) for reference only.
import { describe, expect, it } from 'vitest';
import { SimulationEngine } from '../simulation/simulationEngine';

const NAMES = ['SS', 'MOSI', 'MISO', 'SCK', 'SDA', 'SCL', 'LED_BUILTIN'];
const samd = [16, 23, 22, 24, 20, 21, 13];
const TABLE: Record<string, number[]> = {
  'feather-m0': samd,
  'arduino-zero': samd,
  'arduino-due': [10, 75, 74, 76, 20, 21, 13],
  'xiao-samd21': [4, 10, 9, 8, 4, 5, 13],
  'feather-rp2040': [17, 19, 20, 18, 2, 3, 13],
  'arduino-nano-esp32': [21, 38, 47, 48, 11, 12, 48],
};
function names(kind: string): number[] {
  const code = `void setup(){ Serial.begin(9600); delay(30); ${NAMES.map((n) => `Serial.println(${n});`).join(' ')} }\nvoid loop(){}`;
  const e = new SimulationEngine({ format: 'tarboush-project', version: 1, exportedAt: '', name: 't', activeBoardId: 'b',
    boards: [{ id: 'b', boardKind: kind, x: 0, y: 0, activeFileGroupId: 'g', languageMode: 'arduino', serialBaudRate: 9600, libraries: [] }],
    fileGroups: { g: [{ name: 'main.ino', content: code }] }, components: [], wires: [] } as any);
  for (let i = 0; i < 25; i++) e.step(20);
  return (Object.values(e.getSerialLogs() as Record<string, string>)[0] ?? '').split(/\r?\n/).filter(Boolean).map(Number);
}
describe('ARM, RP2040 and ESP32 sketch names follow each core variant', () => {
  for (const [kind, want] of Object.entries(TABLE)) {
    it(`${kind}: ${NAMES.join(', ')} = ${want.join(', ')}`, () => { expect(names(kind)).toEqual(want); });
  }
});
