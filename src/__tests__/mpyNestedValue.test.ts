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
  it('an inner def whose parameter has a default used as a value gives a wrong value (python3: 6), so it is named loudly', () => expect(run('def f():\n    def g(x=5):\n        return x + 1\n    k = g\n    return k(5)\nprint(f())').notices).toMatch(NOTE));
});

describe('a def with no parameter used as a value in a list or call', () => {
  it('passed in a list to a lambda through map (python3: [5]) is named loudly', () => expect(run('def f():\n    def g():\n        return 5\n    return list(map(lambda q: q(), [g]))\nprint(f())').notices).toMatch(NOTE));
  it('passed to a function is named loudly', () => expect(run('def f():\n    def g():\n        return 5\n    return list(map(g, [1]))\nprint(f())').notices).toMatch(NOTE));
  it('passed in a list from inside a sibling def is named loudly', () => expect(run('def f():\n    def g():\n        return 5\n    def k():\n        return list(map(lambda q: q(), [g]))\n    return k()\nprint(f())').notices).toMatch(NOTE));
  it('a bare k = g stays right (5), no note', () => { const r = run('def f():\n    def g():\n        return 5\n    k = g\n    return k()\nprint(f())'); expect(r.out).toEqual(['5']); expect(r.notices).not.toMatch(NOTE); });
  it('a no-parameter def that is only called has no note', () => { const r = run('def f():\n    def g():\n        return 5\n    return g()\nprint(f())'); expect(r.out).toEqual(['5']); expect(r.notices).not.toMatch(NOTE); });
  const BENIGN: [string, string, string][] = [
    ['a list indexed and called', 'def f():\n    def g():\n        return 5\n    l = [g]\n    return l[0]()\nprint(f())', '5'],
    ['a def stored in a tuple never called', 'def f():\n    def g():\n        return 5\n    t = (g, 2)\n    return 1\nprint(f())', '1'],
    ['a def returned in a list never called', 'def f():\n    def g():\n        return 5\n    def h():\n        return [g]\n    return 1\nprint(f())', '1'],
    ['a ternary alias', 'def f():\n    def g():\n        return 5\n    x = g if True else None\n    return x()\nprint(f())', '5'],
    ['an alias and its call on one line with a semicolon', 'def f():\n    def g():\n        return 5\n    k = g; return k()\nprint(f())', '5'],
    ['a bare alias inside a sibling def', 'def f():\n    def g():\n        return 5\n    def h():\n        k = g\n        return k()\n    return h()\nprint(f())', '5'],
  ];
  for (const [name, src, want] of BENIGN) it(`${name}: no note`, () => { const r = run(src); expect(r.notices).not.toMatch(NOTE); if (!/never called/.test(name)) expect(r.out).toEqual([want]); });
});
