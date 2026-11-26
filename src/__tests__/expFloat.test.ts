// Exponent float literals: 1e3, 2.5e-3, 5e9, 1E+2, with and without the f suffix, are floats (2-decimal Serial.print) and parse cleanly.
import { describe, expect, it } from 'vitest';
import { SimulationEngine } from '../simulation/simulationEngine';

function run(body: string, globals = '') {
  const e = new SimulationEngine({ format: 'tarboush-project', version: 1, exportedAt: '', name: 'Exp check', activeBoardId: 'b',
    boards: [{ id: 'b', boardKind: 'arduino-uno', x: 0, y: 0, activeFileGroupId: 'g', languageMode: 'arduino', serialBaudRate: 115200, libraries: [] }],
    fileGroups: { g: [{ name: 'main.ino', content: `${globals}\nvoid setup(){ Serial.begin(9600); ${body} }\nvoid loop(){ delay(1000); }` }] }, components: [], wires: [] } as any);
  for (let i = 0; i < 4; i++) e.step(20);
  const out = ((Object.values(e.getSerialLogs() as Record<string, string>)[0] ?? '').split(/\r?\n/)).filter(Boolean);
  const notices = (e.getProtocolEvents() as any[]).filter((x) => x.bus === 'Sim').map((x) => String(x.summary));
  return { out, notices };
}
describe('exponent float literals', () => {
  it('values and printing', () => {
    const r = run('float big = 5e9; Serial.println(big); Serial.println(1e3); Serial.println(2.5e-3, 4); Serial.println(1E+2); float f = 1.5e2f; Serial.println(f); double d = 3e0; Serial.println(d);');
    expect(r.out).toEqual(['5000000000.00', '1000.00', '0.0025', '100.00', '150.00', '3.00']);
    expect(r.notices).toEqual([]);
  });
  it('arithmetic and comparisons use the exponent value', () => {
    const r = run('float x = 2.5e-3 * 1e3; Serial.println(x); if (1e3 > 999) Serial.println("gt"); long n = 1e3; Serial.println(n);');
    expect(r.out).toEqual(['2.50', 'gt', '1000']);
    expect(r.notices).toEqual([]);
  });
  it('an identifier or hex literal containing e is not an exponent', () => {
    const r = run('int e2 = 7; int x = 0xE3; Serial.println(e2); Serial.println(x); Serial.println(3 + e2);');
    expect(r.out).toEqual(['7', '227', '10']);
    expect(r.notices).toEqual([]);
  });
});
