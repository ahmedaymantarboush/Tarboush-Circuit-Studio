// MicroPython: a value the simulator could not compute (a fallback 0, named loudly) is tracked by name, so only an error that uses it is left unjudged.
// A real error that does not use it halts or is caught as in python3. The tracking is by name over every scope: it can leave a real error unjudged (loud), never halt a correct program.
import { describe, expect, it } from 'vitest';
import { SimulationEngine } from '../simulation/simulationEngine';

function run(body: string) {
  const e = new SimulationEngine({ format: 'tarboush-project', version: 1, exportedAt: '', name: 't', activeBoardId: 'b',
    boards: [{ id: 'b', boardKind: 'esp32-s3', x: 0, y: 0, activeFileGroupId: 'g', languageMode: 'micropython', serialBaudRate: 115200, libraries: [] }],
    fileGroups: { g: [{ name: 'main.py', content: `from machine import Pin\nimport time\n${body}\n` }] }, components: [], wires: [] } as any);
  for (let i = 0; i < 4; i++) e.step(20);
  const out = ((Object.values(e.getSerialLogs() as Record<string, string>)[0] ?? '').split(/\r?\n/)).filter((l) => l !== '');
  const notices = (e.getProtocolEvents() as any[]).filter((x) => x.bus === 'Sim').map((x) => String(x.summary) + ' ' + String(x.detail ?? ''));
  return { out, notices };
}
const HALTS = (src: string, re: RegExp) => expect(run(src).out.join('|')).toMatch(re);
const GOES_ON = (src: string, want: string[]) => { const r = run(src); expect(r.out.join('|')).not.toMatch(/Traceback/); expect(r.out).toEqual(want); };

describe('taint: an error is judged unless it uses a value that could not be computed', () => {
  // each "uses it" shape goes on (loud); python3 would halt only if the real value were 0
  it('direct use', () => GOES_ON("n = len(sorted([1, 2]))\nprint(100 // n)\nprint('z')", ['0', 'z']));
  it('through a list element', () => GOES_ON("l = [1, 2]\nn = len(sorted([1, 2]))\nl[0] = n\nprint(10 // l[0])\nprint('z')", ['0', 'z']));
  it('through a parameter', () => GOES_ON("def f(k):\n    return 10 // k\nn = len(sorted([1, 2]))\nprint(f(n))\nprint('z')", ['0', 'z']));
  it('through a return value', () => GOES_ON("def g():\n    return len(sorted([1, 2]))\nprint(10 // g())\nprint('z')", ['0', 'z']));
  it('through a branch condition', () => GOES_ON("n = len(sorted([1, 2]))\nif n > 5:\n    k = 0\nelse:\n    k = 0\nprint(10 // k)\nprint('z')", ['0', 'z']));
  it('through a loop condition', () => GOES_ON("n = len(sorted([1, 2]))\ni = 0\nwhile i < n and i < 3:\n    i += 1\nprint(10 // (i - i))\nprint('z')", ['0', 'z']));
  it('through a method call on a list', () => GOES_ON("l = []\nn = len(sorted([1, 2]))\nl.append(n)\nprint(10 // l[0])\nprint('z')", ['0', 'z']));
  it('through a for loop variable', () => GOES_ON("for v in [len(sorted([1, 2]))]:\n    print(10 // v)\nprint('z')", ['0', 'z']));
  it('through a global set inside a def', () => GOES_ON("g = 1\ndef h():\n    global g\n    g = len(sorted([1, 2]))\nh()\nprint(10 // g)\nprint('z')", ['0', 'z']));
  it('through an augmented assignment', () => GOES_ON("n = 0\nn += len(sorted([1, 2]))\nprint(10 // n)\nprint('z')", ['0', 'z']));
  it('through a return chosen by a tainted condition', () => GOES_ON("import math\ndef g():\n    t = math.hypot(3, 4)\n    if t < 5:\n        return 0\n    return 1\nprint(10 // g())\nprint('z')", ['0', 'z'])); // python3 prints 10 (math.hypot(3, 4) is 5.0, so the branch is not taken); the simulator's fallback 0 took it, and the error that follows is loud, not a halt
  it('an assert on it is skipped', () => GOES_ON("n = len(sorted([1, 2]))\nassert n == 2\nprint('z')", ['z']));
  it('a try around a use of it does not catch (loud)', () => GOES_ON("n = len(sorted([1, 2]))\ntry:\n    print(10 // n)\nexcept ZeroDivisionError:\n    print('caught')\nprint('z')", ['0', 'z']));
  // errors that do not use it are real
  it('an unrelated index error still halts', () => HALTS("n = len(sorted([1, 2]))\nl = [1]\nprint(l[5])", /IndexError/));
  it('an unrelated zero divisor still halts', () => HALTS("n = len(sorted([1, 2]))\nprint(10 // 0)", /ZeroDivisionError/));
  it('an unrelated assert still halts', () => HALTS("n = len(sorted([1, 2]))\nassert 1 == 2", /AssertionError/));
  it('try/except still catches an unrelated error after a notice', () => GOES_ON("n = len(sorted([1, 2]))\ntry:\n    print(10 // 0)\nexcept ZeroDivisionError:\n    print('caught')\nprint('z')", ['caught', 'z']));
  it('a fresh clean value un-taints the name', () => HALTS("n = len(sorted([1, 2]))\nn = 0\nprint(10 // n)", /ZeroDivisionError/));
  it('a loop that does not use it halts normally', () => HALTS("n = len(sorted([1, 2]))\ni = 0\nwhile i < 3:\n    i += 1\nprint(10 // 0)", /ZeroDivisionError/));
  it('an error inside a def with clean arguments halts', () => HALTS("def f(k):\n    return 10 // k\nn = len(sorted([1, 2]))\nprint(f(0))", /ZeroDivisionError/));
  // a skipped statement (its effects unknown) keeps the program-wide guard
  it('after a skipped statement nothing is judged', () => GOES_ON("class A:\n    @staticmethod\n    def f():\n        pass\nprint(10 // 0)\nprint('z')", ['0', 'z']));
  // a class attribute whose value could not be computed: the class is read through the class, an instance, a subclass or self
  it('class attribute read through the class', () => GOES_ON("class A:\n    n = len(sorted([1, 2]))\nprint(100 // A.n)\nprint('z')", ['0', 'z']));
  it('class attribute read through an instance', () => GOES_ON("class A:\n    n = len(sorted([1, 2]))\nprint(100 // A().n)\nprint('z')", ['0', 'z']));
  it('class attribute read through a subclass', () => GOES_ON("class A:\n    n = len(sorted([1, 2]))\nclass B(A):\n    pass\nprint(100 // B.n)\nprint('z')", ['0', 'z']));
  it('class attribute read through self in a method', () => GOES_ON("class A:\n    n = len(sorted([1, 2]))\n    def f(self):\n        return 100 // self.n\nprint(A().f())\nprint('z')", ['0', 'z']));
  it('an assert on a class attribute that could not be computed is skipped', () => GOES_ON("class A:\n    n = len(sorted([1, 2]))\nassert A.n == 3\nprint('z')", ['z']));
  it('a clean class attribute leaves errors real', () => HALTS("class A:\n    n = 5\nprint(100 // (A.n - 5))", /ZeroDivisionError/));
});
