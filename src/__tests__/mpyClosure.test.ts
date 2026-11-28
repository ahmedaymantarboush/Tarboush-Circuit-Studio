// MicroPython: a def inside a def is called as Python does (differential values from python3); a captured name is shared with the outer function.
import { describe, expect, it } from 'vitest';
import { SimulationEngine } from '../simulation/simulationEngine';

function run(body: string) {
  const e = new SimulationEngine({ format: 'tarboush-project', version: 1, exportedAt: '', name: 'clo', activeBoardId: 'b',
    boards: [{ id: 'b', boardKind: 'esp32-s3', x: 0, y: 0, activeFileGroupId: 'g', languageMode: 'micropython', serialBaudRate: 115200, libraries: [] }],
    fileGroups: { g: [{ name: 'main.py', content: `from machine import Pin\nimport time\n${body}\n` }] }, components: [], wires: [] } as any);
  for (let i = 0; i < 4; i++) e.step(20);
  const out = ((Object.values(e.getSerialLogs() as Record<string, string>)[0] ?? '').split(/\r?\n/)).filter((l) => l !== '');
  const notices = (e.getProtocolEvents() as any[]).filter((x) => x.bus === 'Sim').map((x) => String(x.summary) + ' ' + String(x.detail ?? ''));
  return { out, notices };
}
const pr = (code: string, want: string[]) => expect(run(code)).toEqual({ out: want, notices: [] });

describe('def inside def', () => {
  it('returns a value used by the outer def', () => pr('def f():\n    def g(x):\n        return x * 2\n    y = g(4)\n    print(y)\n    return g(y)\nprint(f())', ['8', '16']));
  it('prints from the inner def', () => pr('def f():\n    def g(x):\n        print(x)\n    g(4)\n    g(5)\nf()', ['4', '5']));
  it('reads an outer local and an outer parameter', () => pr('def f(a):\n    b = 10\n    def g(x):\n        return x + a + b\n    return g(1)\nprint(f(5))', ['16']));
  it('nonlocal write reaches the outer variable', () => pr('def f():\n    n = 0\n    def g():\n        nonlocal n\n        n += 1\n        return n\n    g()\n    g()\n    return n\nprint(f())', ['2']));
  it('the outer variable changed after the inner def is seen by the next call', () => pr('def f():\n    k = 1\n    def g():\n        return k\n    k = 7\n    return g()\nprint(f())', ['7']));
  it('an inner name that is assigned without nonlocal is a local of the inner def', () => pr('def f():\n    n = 5\n    def g():\n        n = 1\n        return n\n    g()\n    return n\nprint(f())', ['5']));
  it('recursion in an inner def', () => pr('def f(m):\n    def fact(k):\n        if k <= 1:\n            return 1\n        return k * fact(k - 1)\n    return fact(m)\nprint(f(5))', ['120']));
  it('two inner defs and a call from a loop', () => pr('def f():\n    t = 0\n    def add(v):\n        nonlocal t\n        t += v\n    def twice(v):\n        return v * 2\n    for i in range(3):\n        add(twice(i))\n    return t\nprint(f())', ['6']));
  it('two outer defs with the same inner name do not clash', () => pr('def a():\n    def h():\n        return 1\n    return h()\ndef b():\n    def h():\n        return 2\n    return h()\nprint(a(), b())', ['1 2']));
  it('a name bound by a chained assignment is shared', () => pr('def f():\n    a = b = 0\n    c = 5\n    def g():\n        nonlocal b, c\n        b += 1\n        c += 2\n    g()\n    g()\n    return b * 100 + c\nprint(f())', ['209']));
  it('an inner def that is also used as a value is left unlifted, not half-lifted', () => pr('def f():\n    def g():\n        return 1\n    k = g\n    return k()\nprint(f())', ['1']));
});
