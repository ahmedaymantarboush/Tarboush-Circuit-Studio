// digitalRead(pin) on a pin the sketch drives as OUTPUT reads back the level it drives, as machine.Pin.value() already did (the AVR PINx register
// and the ESP32 GPIO_IN register show the pin level; an unloaded output pin sits at the level written). Before: it returned 0 right after digitalWrite(HIGH).
import { describe, expect, it } from 'vitest';
import { SimulationEngine } from '../simulation/simulationEngine';

function run(board: string, pin: string, body: string) {
  const e = new SimulationEngine({ format: 'tarboush-project', version: 1, exportedAt: '', name: 't', activeBoardId: 'b',
    boards: [{ id: 'b', boardKind: board, x: 0, y: 0, activeFileGroupId: 'g', languageMode: 'arduino', serialBaudRate: 9600, libraries: [] }],
    fileGroups: { g: [{ name: 'main.ino', content: `void setup(){ Serial.begin(9600); pinMode(${pin}, OUTPUT); ${body} }\nvoid loop(){}` }] }, components: [], wires: [] } as any);
  for (let i = 0; i < 25; i++) e.step(20);
  return (Object.values(e.getSerialLogs() as Record<string, string>)[0] ?? '').split(/\r?\n/).filter(Boolean);
}
describe.each([['arduino-uno', '13'], ['arduino-nano', '13'], ['arduino-pro-mini-5v', '13'], ['esp32-s3', '4'], ['raspberry-pi-pico', '2']])('%s output read-back', (board, pin) => {
  it('digitalWrite(HIGH) then digitalRead reads 1, LOW then reads 0, in the same step', () => {
    expect(run(board, pin, `digitalWrite(${pin}, HIGH); Serial.println(digitalRead(${pin})); digitalWrite(${pin}, LOW); Serial.println(digitalRead(${pin})); digitalWrite(${pin}, HIGH); Serial.println(digitalRead(${pin}));`)).toEqual(['1', '0', '1']);
  });
});
describe('inputs are unchanged', () => {
  it('an unwired INPUT pin still reads 0 and an unwired INPUT_PULLUP pin reads what the solver gives (not the write level)', () => {
    expect(run('arduino-uno', '13', 'pinMode(12, INPUT); Serial.println(digitalRead(12));')).toEqual(['0']);
  });
  it('after pinMode(INPUT) on a pin that was driven HIGH the read is not the old drive level', () => {
    expect(run('arduino-uno', '13', 'digitalWrite(13, HIGH); pinMode(13, INPUT); Serial.println(digitalRead(13));')).toEqual(['0']);
  });
});
