// A method call on a library object the simulator does not model must be loud, not a quiet 0.
import { describe, expect, it } from 'vitest';
import { SimulationEngine } from '../simulation/simulationEngine';

function run(board: string, g: string, body: string) {
  const e = new SimulationEngine({ format: 'tarboush-project', version: 1, exportedAt: '', name: 'Obj check', activeBoardId: 'b',
    boards: [{ id: 'b', boardKind: board, x: 0, y: 0, activeFileGroupId: 'g', languageMode: 'arduino', serialBaudRate: 115200, libraries: [] }],
    fileGroups: { g: [{ name: 'main.ino', content: `${g}\nvoid setup(){ Serial.begin(9600); ${body} }\nvoid loop(){ delay(1000); }` }] }, components: [], wires: [] } as any);
  for (let i = 0; i < 4; i++) e.step(20);
  const out = ((Object.values(e.getSerialLogs() as Record<string, string>)[0] ?? '').split(/\r?\n/)).filter((l) => l !== '');
  const notices = (e.getProtocolEvents() as any[]).filter((x) => x.bus === 'Sim').map((x) => String(x.summary));
  return { out, notices };
}

describe('unmodelled library object', () => {
  it('a method on an unknown class is reported by name', () => {
    const r = run('esp32-s3', 'Fancy f;', 'f.start(); Serial.println(f.read());');
    expect(r.notices.join('|')).toMatch(/f\.start\(\) is not implemented/);
  });
  it('a plain int variable named like an object is not flagged', () => {
    expect(run('arduino-uno', '', 'int x = 0; Serial.println(x);').notices).toEqual([]);
  });
  it('modelled objects stay quiet (Serial, Servo, String)', () => {
    expect(run('arduino-uno', '#include <Servo.h>\nServo s;', 's.attach(9); s.write(90); String t = "ab"; Serial.println(t.length());')).toEqual({ out: ['2'], notices: [] });
  });
});
