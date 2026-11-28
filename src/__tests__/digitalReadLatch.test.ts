// digitalRead() of an OUTPUT pin, per core. The Arduino Due core (ArduinoCore-sam wiring_digital.c) returns the level the sketch wrote for a digital output;
// the Adafruit nRF52 core (wiring_digital.c) returns the OUT register while DIR is output. Other families read the pad (see docs/validation/boards/digitalread-output-pin.md).
import { describe, expect, it } from 'vitest';
import { MCU_CATALOG } from '../catalog/mcuCatalog';
import { SimulationEngine } from '../simulation/simulationEngine';

const pinId = (board: string, gpio: number) => (MCU_CATALOG.find((b: any) => b.kind === board) as any).pins.find((p: any) => p.gpioNumber === gpio).id as string;
function run(board: string, pin: number, body: string, shorted: boolean) {
  const id = pinId(board, pin);
  const wires = shorted ? [{ id: 'w', from: { nodeId: 'b', pinId: id }, to: { nodeId: 'b', pinId: 'GND' } }] : [];
  const e = new SimulationEngine({ format: 'tarboush-project', version: 1, exportedAt: '', name: 't', activeBoardId: 'b',
    boards: [{ id: 'b', boardKind: board, x: 0, y: 0, activeFileGroupId: 'g', languageMode: 'arduino', serialBaudRate: 9600, libraries: [] }],
    fileGroups: { g: [{ name: 'main.ino', content: `void setup(){ Serial.begin(9600); pinMode(${pin}, OUTPUT); ${body} }\nvoid loop(){}` }] }, components: [], wires } as any);
  for (let i = 0; i < 25; i++) e.step(20);
  return (Object.values(e.getSerialLogs() as Record<string, string>)[0] ?? '').split(/\r?\n/).filter(Boolean);
}
const W = (p: number) => `digitalWrite(${p}, HIGH); Serial.println(digitalRead(${p})); digitalWrite(${p}, LOW); Serial.println(digitalRead(${p})); digitalWrite(${p}, HIGH); Serial.println(digitalRead(${p}));`;

describe.each([['arduino-due', 7], ['nrf52840-feather', 10]])('%s reads the written level of an output (latch)', (board, pin) => {
  it('unloaded: follows the writes', () => { expect(run(board, pin, W(pin), false)).toEqual(['1', '0', '1']); });
  it('HIGH shorted to GND still reads 1, because the core returns the written level', () => {
    expect(run(board, pin, `digitalWrite(${pin}, HIGH); Serial.println(digitalRead(${pin}));`, true)).toEqual(['1']);
  });
  it('LOW then HIGH shorted: reads follow the writes', () => { expect(run(board, pin, W(pin), true)).toEqual(['1', '0', '1']); });
  it('an INPUT pin shorted to GND reads the pad (0)', () => {
    expect(run(board, pin, `digitalWrite(${pin}, HIGH); pinMode(${pin}, INPUT); Serial.println(digitalRead(${pin}));`, true)).toEqual(['0']);
  });
});
describe('Due PWM', () => {
  it('after analogWrite the Due pin status is PWM, not digital output, so the read is the pad (shorted reads 0)', () => {
    expect(run('arduino-due', 7, 'analogWrite(7, 128); Serial.println(digitalRead(7));', true)).toEqual(['0']);
  });
});
describe.each([['arduino-uno', 13], ['rp2040-pico', 2], ['esp32-s3', 4], ['arduino-zero', 7], ['stm32f103-bluepill', 1]])('%s keeps reading the pad of an output', (board, pin) => {
  it('HIGH shorted to GND reads 0', () => {
    expect(run(board, pin, `digitalWrite(${pin}, HIGH); Serial.println(digitalRead(${pin}));`, true)).toEqual(['0']);
  });
});
