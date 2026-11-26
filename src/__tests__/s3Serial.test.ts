// Serial input, Serial2, touchRead and temperatureRead in the interpreter (generic-model; values are host-set, not silicon).
import { describe, expect, it } from 'vitest';
import { SimulationEngine } from '../simulation/simulationEngine';
import type { TcsProject } from '../types/circuit';

function project(code: string): TcsProject {
  return {
    format: 'tarboush-project', version: 1, exportedAt: '', name: 'Serial input check', activeBoardId: 'esp',
    boards: [{ id: 'esp', boardKind: 'esp32-s3', x: 0, y: 0, activeFileGroupId: 'g', languageMode: 'arduino', serialBaudRate: 115200, libraries: [] }],
    fileGroups: { g: [{ name: 'main.ino', content: code }] }, components: [], wires: [],
  };
}
const lines = (e: SimulationEngine) => (e.getSerialLogs().esp ?? '').split(/\r?\n/).filter(Boolean);

describe('Serial input', () => {
  it('available/read/parseInt see text sent from the monitor', () => {
    const e = new SimulationEngine(project(`void setup(){ Serial.begin(115200); }
void loop(){ if (Serial.available()) { int v = Serial.parseInt(); Serial.println(v * 2); } delay(10); }`));
    e.step(20);
    e.sendSerialInput('esp', '21\n');
    for (let i = 0; i < 3; i++) e.step(20);
    expect(lines(e)).toContain('42');
  });
  it('readStringUntil reads a line and read returns -1 when empty', () => {
    const e = new SimulationEngine(project(`void setup(){ Serial.begin(115200); Serial.println(Serial.read()); }
void loop(){ if (Serial.available()) { String s = Serial.readStringUntil('\\n'); Serial.println(s); } delay(10); }`));
    e.step(20);
    e.sendSerialInput('esp', 'hello\n');
    for (let i = 0; i < 3; i++) e.step(20);
    expect(lines(e)).toContain('-1');
    expect(lines(e)).toContain('hello');
  });
});

describe('Serial2, touchRead, temperatureRead', () => {
  it('Serial2 calls do not raise the unsupported notice, and the sensors answer', () => {
    const e = new SimulationEngine(project(`void setup(){ Serial.begin(115200); Serial2.begin(9600, SERIAL_8N1, 16, 17); Serial2.println("x"); }
void loop(){ Serial.println(touchRead(4)); Serial.printf("%.1f\\n", temperatureRead()); delay(100); }`));
    for (let i = 0; i < 3; i++) e.step(100);
    const l = lines(e);
    expect(l).toContain('20000');
    expect(l).toContain('25.0');
    expect(l.join('\n')).not.toMatch(/unsupported/i);
  });
});
