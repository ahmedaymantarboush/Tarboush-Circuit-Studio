// MicroPython: max()/min() with key= or default= is not modelled (the keyword is read as an extra value, so the result was NaN or wrong); it is named loudly.
// Plain max/min calls have no note. Expected values are from python3 running the same lines.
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
const NOTE = /max\(\)\/min\(\) with key= or default= is not modelled/;
describe('max/min with key= or default=', () => {
  it('max with a lambda key is named loudly (python3: 1)', () => expect(run('print(max([1, 3, 2], key=lambda v: -v))').notices).toMatch(NOTE));
  it('min with a lambda key is named loudly (python3: 3)', () => expect(run('print(min([1, 3, 2], key=lambda v: -v))').notices).toMatch(NOTE));
  it('max with a builtin key is named loudly (python3: 3)', () => expect(run('print(max([1, 3, 2], key=abs))').notices).toMatch(NOTE));
  it('max with a def key is named loudly (python3: 1)', () => expect(run('def k(v):\n    return -v\nprint(max([1, 3, 2], key=k))').notices).toMatch(NOTE));
  it('max of several values with a key is named loudly (python3: 2)', () => expect(run('print(max(2, 5, key=lambda v: -v))').notices).toMatch(NOTE));
  it('max with default= is named loudly (python3: 3)', () => expect(run('print(max([1, 3, 2], default=0))').notices).toMatch(NOTE));
  it('an assigned result is named loudly', () => expect(run('x = max([1, 3, 2], key=lambda v: -v)\nprint(x)').notices).toMatch(NOTE));
  it('a plain max of a list is right (3), no note', () => { const r = run('print(max([1, 3, 2]))'); expect(r.out).toEqual(['3']); expect(r.notices).not.toMatch(NOTE); });
  it('a plain min of values is right (2), no note', () => { const r = run('print(min(5, 2, 9))'); expect(r.out).toEqual(['2']); expect(r.notices).not.toMatch(NOTE); });
  it('a variable named key is no note (python3: 3)', () => { const r = run('key = 3\nprint(max(key, 1))'); expect(r.out).toEqual(['3']); expect(r.notices).not.toMatch(NOTE); });
  it('a comparison inside the call is no note (python3: True)', () => { const r = run('print(max(1 == 1, 0))'); expect(r.notices).not.toMatch(NOTE); });
  it('a user function whose name ends in max with key= is no max/min note', () => { const r = run('def pmax(a, key=0):\n    return a\nprint(pmax(5, key=1))'); expect(r.notices).not.toMatch(NOTE); });
  it('a user function whose name ends in min with default= is no max/min note', () => { const r = run('def amin(a, default=0):\n    return a\nprint(amin(5, default=1))'); expect(r.notices).not.toMatch(NOTE); });
  it('a comparison against a variable named key inside max is no note (python3: True)', () => { const r = run('key = 3\nprint(max(key == 3, 0))'); expect(r.notices).not.toMatch(NOTE); });
  it('a string that holds max(key=1) is no note (python3: max(key=1))', () => { const r = run("print('max(key=1)')"); expect(r.out).toEqual(['max(key=1)']); expect(r.notices).not.toMatch(NOTE); });
});
