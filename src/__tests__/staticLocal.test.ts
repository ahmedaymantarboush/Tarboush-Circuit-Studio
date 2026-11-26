// `static` locals are initialised once and keep their value between calls (C semantics). Same on every board.
import { describe, expect, it } from 'vitest';
import { SimulationEngine } from '../simulation/simulationEngine';

function run(board: string, globals: string, body: string, steps = 4) {
  const e = new SimulationEngine({ format: 'tarboush-project', version: 1, exportedAt: '', name: 'Static check', activeBoardId: 'b',
    boards: [{ id: 'b', boardKind: board, x: 0, y: 0, activeFileGroupId: 'g', languageMode: 'arduino', serialBaudRate: 115200, libraries: [] }],
    fileGroups: { g: [{ name: 'main.ino', content: `${globals}\nvoid setup(){ Serial.begin(9600); ${body} }\nvoid loop(){ ${steps > 4 ? 'static int ticks = 0; ticks++; if (ticks == 3) Serial.println(ticks); delay(100);' : 'delay(1000);'} }` }] }, components: [], wires: [] } as any);
  for (let i = 0; i < steps; i++) e.step(20);
  const out = ((Object.values(e.getSerialLogs() as Record<string, string>)[0] ?? '').split(/\r?\n/)).filter(Boolean);
  const notices = (e.getProtocolEvents() as any[]).filter((x) => x.bus === 'Sim').map((x) => String(x.summary));
  return { out, notices };
}

describe('static locals', () => {
  for (const board of ['arduino-uno', 'esp32-s3']) {
    it(`${board}: counter keeps its value, init runs once`, () => {
      const r = run(board, 'int counter(){ static int n = 10; n++; return n; }', 'counter(); counter(); Serial.println(counter());');
      expect(r.out).toEqual(['13']);
      expect(r.notices).toEqual([]);
    });
  }
  it('two functions each have their own static of the same name', () => {
    const r = run('arduino-uno', 'int a(){ static int n = 0; return ++n; } int b(){ static int n = 100; return ++n; }', 'a(); a(); b(); Serial.println(a()); Serial.println(b());');
    expect(r.out).toEqual(['3', '102']);
  });
  it('static float, static array and static in a recursive function', () => {
    const r = run('arduino-uno', 'float acc(float x){ static float t = 0.5; t += x; return t; } int hit(int k){ static int arr[3] = {0,0,0}; arr[k]++; return arr[k]; } int depth(int d){ static int calls = 0; calls++; if (d > 0) depth(d - 1); return calls; }',
      'acc(1.0); Serial.println(acc(1.0)); hit(1); hit(1); Serial.println(hit(1)); Serial.println(hit(2)); Serial.println(depth(3));');
    expect(r.out).toEqual(['2.50', '3', '1', '4']);
  });
  it('a static local in loop() persists across iterations', () => {
    const r = run('arduino-uno', '', '', 40);
    expect(r.out).toEqual(['3']);
  });
  it('a non-static local is fresh on every call', () => {
    const r = run('arduino-uno', 'int f(){ int n = 10; n++; return n; }', 'f(); Serial.println(f());');
    expect(r.out).toEqual(['11']);
  });
});
