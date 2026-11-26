// Core API audit round 2: ledcWrite clamp (arduino-esp32 master esp32-hal-ledc.c), more to follow.
import { describe, expect, it } from 'vitest';
import { SimulationEngine } from '../simulation/simulationEngine';

function run(board: string, body: string) {
  const e = new SimulationEngine({ format: 'tarboush-project', version: 1, exportedAt: '', name: 'Audit check', activeBoardId: 'b',
    boards: [{ id: 'b', boardKind: board, x: 0, y: 0, activeFileGroupId: 'g', languageMode: 'arduino', serialBaudRate: 115200, libraries: [] }],
    fileGroups: { g: [{ name: 'main.ino', content: `void setup(){ Serial.begin(9600); ${body} }\nvoid loop(){ delay(1000); }` }] }, components: [], wires: [] } as any);
  for (let i = 0; i < 4; i++) e.step(20);
  const out = ((Object.values(e.getSerialLogs() as Record<string, string>)[0] ?? '').split(/\r?\n/)).filter(Boolean);
  const notices = (e.getProtocolEvents() as any[]).filter((x) => x.bus === 'Sim').map((x) => String(x.summary));
  return { out, notices };
}

describe('ledcWrite duty clamp', () => {
  it('in-range duty is kept', () => {
    expect(run('esp32-s3', 'ledcAttach(2, 5000, 8); ledcWrite(2, 100); Serial.println(ledcRead(2));').out).toEqual(['100']);
  });
  it('duty above 2^bits clamps to 2^bits, with a notice', () => {
    const r = run('esp32-s3', 'ledcAttach(2, 5000, 8); ledcWrite(2, 1000); Serial.println(ledcRead(2));');
    expect(r.out).toEqual(['256']);
    expect(r.notices.some((n) => /ledcWrite duty 1000 was adjusted to 256/.test(n))).toBe(true);
  });
  it('a negative duty is a huge unsigned number, so it clamps to the maximum', () => {
    expect(run('esp32-s3', 'ledcAttach(2, 5000, 10); ledcWrite(2, -5); Serial.println(ledcRead(2));').out).toEqual(['1024']);
  });
  it('core 2.x channel API clamps too', () => {
    expect(run('esp32-s3', 'ledcSetup(0, 5000, 8); ledcAttachPin(2, 0); ledcWrite(0, 999); Serial.println(ledcRead(0));').out).toEqual(['256']);
  });
});
