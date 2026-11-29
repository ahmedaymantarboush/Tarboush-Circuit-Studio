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
  it('a call inside the arguments of a call is lifted too, with a capture', () => pr('def f():\n    n = 3\n    def g(x):\n        return x + n\n    return g(g(1))\nprint(f())\ndef h():\n    def k(x):\n        return x * 2\n    return k(k(k(1)) + k(2))\nprint(h())', ['7', '16']));
  it('a default naming an outer variable is read where the def stands (left unlifted, still right)', () => pr('def f():\n    k = 5\n    def g(x=k):\n        return x\n    return g()\nprint(f())\ndef h():\n    def g(x=3):\n        return x + 1\n    return g()\nprint(h())', ['5', '4']));
  it('a comment or a string that names the inner def does not stop the lift', () => pr("def f():\n    n = 1\n    def g(x):\n        return x + n\n    # g is called below, g(\n    s = 'g'\n    t = \"g\"\n    return g(1)\nprint(f())", ['2']));
  it('names that only contain the inner name, and attribute calls with it, are not rewritten', () => pr('def big(v):\n    return v + 100\ndef f():\n    def g(x):\n        return x + 1\n    g2 = 5\n    return g(1) + big(2) + g2 + "abg".count("g")\nprint(f())', ['110']));
  it('a call named like a text method is left alone as an attribute', () => pr('def f():\n    def count(x):\n        return x + 1\n    return count(1) + "aaa".count("a")\nprint(f())', ['5']));
  it('blank lines and comment lines inside the inner and outer defs', () => pr('def f():\n    n = 2\n\n    def g(x):\n        y = x * n\n\n        # a comment\n        return y + 1\n\n    return g(5)\nprint(f())', ['11']));
  it('an inner parameter named like an outer one is the inner one', () => pr('def f(x):\n    def g(x):\n        return x * 2\n    return g(4) + x\nprint(f(1))', ['9']));
  it('generated names do not clash when outer and inner names join to the same text', () => pr('def a_b():\n    def c():\n        return 1\n    return c()\ndef a():\n    def b_c():\n        return 2\n    return b_c()\nprint(a_b(), a())', ['1 2']));
  it('an inner def inside an if block of the outer def', () => pr('def f(m):\n    t = 1\n    if m > 0:\n        def g(x):\n            return x + t\n        t = 10\n        return g(m)\n    return 0\nprint(f(2))', ['12']));
  it('a constant default parameter still binds when a hidden capture is added', () => pr('def f():\n    n = 5\n    def g(x=3):\n        return x + n\n    return g()\nprint(f())\ndef h():\n    n = 5\n    def g(x=3):\n        return x + n\n    return g(1)\nprint(h())\ndef k():\n    n = 5\n    def g(a, b=2):\n        return a * 10 + b + n\n    return g(1) + g(1, 3)\nprint(k())', ['8', '6', '35']));
  it('an inner def that calls a sibling inner def, a chain of them, and mutual calls', () => pr("def f():\n    n = 1\n    def a():\n        return b() + 1\n    def b():\n        return n + 1\n    return a()\nprint(f())\ndef g():\n    total = 0\n    def add(x):\n        nonlocal total\n        total = total + x\n    def twice(x):\n        add(x)\n        add(x)\n    twice(3)\n    twice(4)\n    return total\nprint(g())\ndef h(k):\n    c = 10\n    def p(x):\n        return q(x) * 2\n    def q(x):\n        return r(x) + c\n    def r(x):\n        return x + k\n    return p(1) + q(2)\nprint(h(5))\ndef ev():\n    def is_even(n):\n        if n == 0:\n            return True\n        return is_odd(n - 1)\n    def is_odd(n):\n        if n == 0:\n            return False\n        return is_even(n - 1)\n    return is_even(4)\nprint(ev())", ['3', '14', '49', 'True']));
  it('a sibling that has its own local of a captured name, and one that captures the same name as the sibling it calls', () => pr("def f():\n    n = 1\n    def a():\n        n = 5\n        return n\n    def b():\n        return n + 1\n    return a() + b()\nprint(f())\ndef g():\n    n = 1\n    def a():\n        return n + b()\n    def b():\n        return n + 10\n    return a()\nprint(g())", ['7', '12']));
  it('a sibling call from a def whose own local shadows the captured name stays a loud notice, never a wrong value', () => { const r = run("def f():\n    n = 1\n    def a():\n        n = 5\n        return n + b()\n    def b():\n        return n + 10\n    return a()\nprint(f())"); expect(r.out).not.toEqual(['16']); expect(r.notices.some((n) => n.startsWith('b()'))).toBe(true); });
});
