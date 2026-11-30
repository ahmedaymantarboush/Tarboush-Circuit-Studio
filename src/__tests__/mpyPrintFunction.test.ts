// MicroPython: print(f) of a function (a def or a lambda) prints 0 in the simulator where python3 prints <function ...>; it is named loudly.
// A plain value print has no note. Expected values are from python3 running the same lines.
import { describe, expect, it } from 'vitest';
import { SimulationEngine } from '../simulation/simulationEngine';

function run(body: string) {
  const e = new SimulationEngine({ format: 'tarboush-project', version: 1, exportedAt: '', name: 't', activeBoardId: 'b',
    boards: [{ id: 'b', boardKind: 'esp32-s3', x: 0, y: 0, activeFileGroupId: 'g', languageMode: 'micropython', serialBaudRate: 115200, libraries: [] }],
    fileGroups: { g: [{ name: 'main.py', content: `${body}\n` }] }, components: [], wires: [] } as any);
  for (let i = 0; i < 4; i++) e.step(20);
  const out = ((Object.values(e.getSerialLogs() as Record<string, string>)[0] ?? '').split(/\r?\n/)).filter((l) => l !== '');
  const notices = (e.getProtocolEvents() as any[]).filter((x) => x.bus === 'Sim').map((x) => String(x.summary) + ' ' + String(x.detail ?? '')).join('|');
  return { out, notices };
}
const NOTE = /printing a function object is not modelled/;
describe('print of a function', () => {
  it('a lambda name is named loudly (python3: <function <lambda>>)', () => expect(run('f = lambda x: x + 1\nprint(f)').notices).toMatch(NOTE));
  it('a def name is named loudly (python3: <function g>)', () => expect(run('def g():\n    return 1\nprint(g)').notices).toMatch(NOTE));
  it('a def name inside a def is named loudly', () => expect(run('def g():\n    return 1\ndef h():\n    print(g)\nh()').notices).toMatch(NOTE));
  it('a call result is printed right (2), no note', () => { const r = run('f = lambda x: x + 1\nprint(f(1))'); expect(r.out).toEqual(['2']); expect(r.notices).not.toMatch(NOTE); });
  it('a plain variable is printed right (5), no note', () => { const r = run('v = 5\nprint(v)'); expect(r.out).toEqual(['5']); expect(r.notices).not.toMatch(NOTE); });
  it('a call of a def is printed right (1), no note', () => { const r = run('def g():\n    return 1\nprint(g())'); expect(r.out).toEqual(['1']); expect(r.notices).not.toMatch(NOTE); });
});
