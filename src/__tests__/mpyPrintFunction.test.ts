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
  const OKP = (src: string, want: string[]) => { const r = run(src); expect(r.out).toEqual(want); expect(r.notices).not.toMatch(NOTE); };
  it('a name reassigned after its def is a plain value (python3: 5)', () => OKP('def g():\n    return 1\ng = 5\nprint(g)', ['5']));
  it('a name reassigned after a lambda is a plain value (python3: 5)', () => OKP('g = lambda: 1\ng = 5\nprint(g)', ['5']));
  it('a parameter with the name of a def elsewhere (python3: 7)', () => OKP('def g():\n    return 1\ndef h(g):\n    print(g)\nh(7)', ['7']));
  it('a loop variable with the name of a def elsewhere (python3: 0, 1)', () => OKP('def g():\n    return 1\nfor g in range(2):\n    print(g)', ['0', '1']));
  it('a local with the name of a def elsewhere (python3: 4)', () => OKP('def g():\n    return 1\ndef h():\n    g = 4\n    print(g)\nh()', ['4']));
  it('a variable named like a class method (python3: 3)', () => OKP('class A:\n    def value(self):\n        return 1\nvalue = 3\nprint(value)', ['3']));
  it('a variable named like a class (python3: 6)', () => OKP('class A:\n    def m(self):\n        return 1\nx = 6\nprint(x)', ['6']));
  it('print(f); print(2) on one line is noted once and both run', () => { const r = run('f = lambda: 1\nprint(f); print(2)'); expect(r.notices).toMatch(NOTE); expect(r.out).toEqual(['0', '2']); });
  it('print(2); print(f) on one line is noted too', () => expect(run('f = lambda: 1\nprint(2); print(f)').notices).toMatch(NOTE));
  it('a def redefined is still a function (python3: <function g>), noted', () => expect(run('def g():\n    return 1\ndef g():\n    return 2\nprint(g)').notices).toMatch(NOTE));
  it('a later int("q") still raises after printing a reassigned name (python3: 5 then ValueError, nothing after)', () => { const r = run('def toggle():\n    return 1\ntoggle = 5\nprint(toggle)\nint("q")\nprint("after")'); expect(r.out[0]).toBe('5'); expect(r.out).not.toContain('after'); expect(r.notices).not.toMatch(NOTE); });
  it('a try/except around int("q") after such a print catches it (python3: 5, caught)', () => expect(run('def toggle():\n    return 1\ntoggle = 5\nprint(toggle)\ntry:\n    int("q")\nexcept ValueError:\n    print("caught")').out).toEqual(['5', 'caught']));
  const HALT = (pre: string) => { const r = run(`${pre}\nint('q')\nprint('after')`); expect(r.out[0]).toBe('3'); expect(r.out).not.toContain('after'); expect(r.notices).not.toMatch(NOTE); };
  it('an annotated assignment is a plain value (python3: 5)', () => OKP('def g():\n    return 1\ng: int = 5\nprint(g)', ['5']));
  it('a chained assignment is a plain value, the later halt is kept (python3: 3 then ValueError)', () => HALT('def f():\n    return 1\nz = f = 3\nprint(f)'));
  it('a chained assignment, first target the name (python3: 3)', () => OKP('def f():\n    return 1\nf = z = 3\nprint(f)', ['3']));
  it('an augmented assignment is a plain value (python3: 4)', () => OKP('def f():\n    return 1\nf = 1\nf += 3\nprint(f)', ['4']));
  it('a walrus target is not a function (no print-function note; the walrus itself is not modelled)', () => expect(run('def g():\n    return 1\nif (g := 5):\n    print(g)').notices).not.toMatch(NOTE));
  it('an as target is a variable, no note', () => expect(run('def g():\n    return 1\ntry:\n    int("q")\nexcept ValueError as g:\n    print(g)').notices).not.toMatch(NOTE));
  it('a variable named like a class method, never assigned elsewhere, is not a def (python3: 3)', () => OKP('class A:\n    def get(self):\n        return 1\nget = 3\nprint(get)', ['3']));
  it('an imported name is not a function defined here (no note)', () => expect(run('def g():\n    return 1\nfrom os import g\nprint(g)').notices).not.toMatch(NOTE));
  it('a class name is not noted', () => expect(run('class A:\n    def m(self):\n        return 1\nprint(A)').notices).not.toMatch(NOTE));
  it('an assignment after a semicolon is a plain value (python3: 5)', () => OKP('def g():\n    return 1\nx = 1; g = 5\nprint(g)', ['5']));
  it('a chained lambda assignment is a function, noted', () => expect(run('z = f = lambda: 1\nprint(f)').notices).toMatch(NOTE));
});
