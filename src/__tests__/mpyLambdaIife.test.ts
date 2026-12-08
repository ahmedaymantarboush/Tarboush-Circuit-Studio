// MicroPython: a lambda with no parameter (`lambda: 7`) and a lambda called where it is written (`(lambda: 3)()`).
// Expected values are from python3 running the same lines. A lambda that reads a variable of the def around it is named loudly (closures are not modelled).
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
const OK = (src: string, want: string[]) => { const r = run(src); expect(r.out).toEqual(want); expect(r.notices).toBe(''); };
const CLOSURE = /a lambda uses n from the function around it/;

describe('a lambda with no parameter, and a lambda called in place', () => {
  it('f = lambda: 7', () => OK('f = lambda: 7\nprint(f())', ['7']));
  it('(lambda: 3)()', () => OK('print((lambda: 3)())', ['3']));
  it('two in one expression', () => OK('print((lambda: 1)() + (lambda: 2)())', ['3']));
  it('one parameter, called in place', () => OK('x = (lambda a: a + 1)(4)\nprint(x)', ['5']));
  it('two parameters, called in place: the value is right and the line carries no tuple notice', () => {
    const r = run('print((lambda a, b: a * b)(2, 5))');
    expect(r.out).toEqual(['10']);
    expect(r.notices).not.toMatch(/tuple/); // the false tuple notice this line used to carry is gone, and this pins its absence
  });
  it('in a def, no outer variable', () => OK('def f():\n    return (lambda: 4)()\nprint(f())', ['4']));
  it('text holding lambda: is printed', () => OK('print("lambda: x", 1)', ['lambda: x 1']));
  it('a name that ends in lambda is not a lambda', () => OK('mylambda = 3\nprint(mylambda)', ['3']));
  it('a lambda reading a variable of the def around it is named loudly (python3: 2)', () => expect(run('def f(n):\n    return (lambda: n + 1)()\nprint(f(1))').notices).toMatch(CLOSURE));
  it('an in-place lambda calling an inner def that needs an outer variable is named loudly (python3: 2)', () => expect(run('def f(n):\n    def g(x):\n        return x + n\n    return (lambda: g(n))()\nprint(f(1))').notices).toMatch(CLOSURE));
  const NEST = /a lambda inside a lambda is not modelled/;
  it('a lambda inside a zero-parameter lambda is named loudly (python3: 2)', () => expect(run('f = lambda: (lambda x: x)(2)\nprint(f())').notices).toMatch(NEST));
  it('a zero-parameter lambda inside a zero-parameter lambda is named loudly (python3: 1)', () => expect(run('f = lambda: (lambda: 1)()\nprint(f())').notices).toMatch(NEST));
  it('the same written in place is named loudly (python3: 1)', () => expect(run('print((lambda: (lambda: 1)())())').notices).toMatch(NEST));
  it('a lambda inside a one-parameter lambda is named loudly (python3: 3)', () => expect(run('f = lambda a: (lambda x: x)(a)\nprint(f(3))').notices).toMatch(NEST));
  it('a plain lambda has no nested note', () => { const r = run('f = lambda a: a + 1\nprint(f(3))'); expect(r.out).toEqual(['4']); expect(r.notices).not.toMatch(NEST); });
  it('the word lambda in a string is not a nested lambda', () => { const r = run("f = lambda a: len('lambda x:') + a\nprint(f(1))"); expect(r.notices).not.toMatch(NEST); });
});
