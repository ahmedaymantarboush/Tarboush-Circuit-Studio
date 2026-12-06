// MicroPython: shapes of def-inside-def that are not modelled give a wrong value, so they are named loudly. Expected values are from python3 running the same lines.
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
const TWO = /def two levels down, that is a def inside a def inside a def, with a parameter/;
const VAL = /def inside a def that is used as a value/;
const DEC = /decorator is not modelled/;

describe('a def two levels down with a parameter', () => {
  it('a parameter at each level (python3: 2) is named loudly', () => expect(run('def f(n):\n    def g(x):\n        def h(y):\n            return y + 1\n        return h(x)\n    return g(n)\nprint(f(1))').notices).toMatch(TWO));
  it('with a captured outer variable (python3: 4) is named loudly', () => expect(run('def f(n):\n    def g(x):\n        def h(y):\n            return y + n\n        return h(x)\n    return g(n)\nprint(f(2))').notices).toMatch(TWO));
  it('no parameter anywhere is right (2), no note', () => { const r = run('def f():\n    def g():\n        def h():\n            return 2\n        return h()\n    return g()\nprint(f())'); expect(r.out).toEqual(['2']); expect(r.notices).not.toMatch(TWO); });
});
describe('an inner def with a defaulted parameter used as a value', () => {
  it('alias then call (python3: 6) is named loudly', () => expect(run('def f():\n    def g(x=1):\n        return x + 1\n    h = g\n    return h(5)\nprint(f())').notices).toMatch(VAL));
  it('passed to map (python3: [2, 3]) is named loudly', () => expect(run('def f():\n    def g(x=2):\n        return x + 1\n    return list(map(g, [1, 2]))\nprint(f())').notices).toMatch(VAL));
});
describe('a decorator', () => {
  it('@deco (python3: 2) is named loudly', () => expect(run('def deco(fn):\n    def w(x):\n        return fn(x) + 1\n    return w\n@deco\ndef a(x):\n    return x\nprint(a(1))').notices).toMatch(DEC));
  it('@micropython.native has no note and the value is right (2)', () => { const r = run('@micropython.native\ndef a(x):\n    return x + 1\nprint(a(1))'); expect(r.out).toEqual(['2']); expect(r.notices).not.toMatch(DEC); });
});
