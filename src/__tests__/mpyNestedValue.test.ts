// MicroPython: a def inside a def that is used as a value (passed to a function, assigned to another name) is not lifted; the result is wrong, so it is named loudly (never silent).
// A def that is only called is lifted and matches python3. Expected values are from python3 running the same lines.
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
const NOTE = /def inside a def that is used as a value/;

describe('a def inside a def used as a value', () => {
  it('passed to map is named loudly', () => expect(run('def f(n):\n    def g(x):\n        return x + n\n    return list(map(g, [1, 2]))\nprint(f(1))').notices).toMatch(NOTE));
  it('assigned to another name is named loudly', () => expect(run('def f():\n    def g(x):\n        return x + 1\n    h = g\n    return h(2)\nprint(f())').notices).toMatch(NOTE));
  it('used as a value inside a sibling body is named loudly', () => expect(run('def f(n):\n    def g(x):\n        return x + n\n    def k():\n        return list(map(g, [1]))\n    return k()\nprint(f(1))').notices).toMatch(NOTE));
  it('a def only called is lifted: value matches python3 (4), no note', () => { const r = run('def f(n):\n    def g(x):\n        return x + n\n    return g(3)\nprint(f(1))'); expect(r.out).toEqual(['4']); expect(r.notices).not.toMatch(NOTE); });
  it('a def with no inner def has no note', () => { const r = run('def f(n):\n    return n + 1\nprint(f(1))'); expect(r.out).toEqual(['2']); expect(r.notices).not.toMatch(NOTE); });
  it('two siblings calling each other stay lifted (3)', () => { const r = run('def f(n):\n    def a(x):\n        return x + n\n    def b(x):\n        return a(x) + 1\n    return b(1)\nprint(f(1))'); expect(r.out).toEqual(['3']); expect(r.notices).not.toMatch(NOTE); });
  it('a default that names an outer variable is left unlifted, right (3), no note', () => { const r = run('def f(n):\n    def g(x=n):\n        return x\n    return g()\nprint(f(3))'); expect(r.out).toEqual(['3']); expect(r.notices).not.toMatch(NOTE); });
  it('a blank line and a comment before the inner def do not break the note', () => { const r = run('def f(n):\n\n    # inner\n    def g(x):\n        return x + n\n    h = g\n    return h(1)\nprint(f(1))'); expect(r.notices).toMatch(NOTE); });
  it('a def body indented 8 spaces keeps the note in the def', () => { const r = run('def f(n):\n        def g(x):\n                return x + n\n        h = g\n        return h(1)\nprint(f(1))'); expect(r.notices).toMatch(NOTE); expect(r.out).toEqual(['1']); });
  it('an inner def with no parameter used as a value is right (2), no note', () => { const r = run('def f(n):\n    def g():\n        return n + 1\n    k = g\n    return k()\nprint(f(1))'); expect(r.out).toEqual(['2']); expect(r.notices).not.toMatch(NOTE); });
  it('an inner def whose parameter has a default used as a value is right (6), no note', () => { const r = run('def f():\n    def g(x=5):\n        return x + 1\n    k = g\n    return k()\nprint(f())'); expect(r.out).toEqual(['6']); expect(r.notices).not.toMatch(NOTE); });
});
