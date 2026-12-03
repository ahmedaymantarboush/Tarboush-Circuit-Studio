// MicroPython: an inner def used as a value is lifted out of the def around it, so its body no longer runs where the def stands
// (which made the outer def return the inner body's value). What python3 does with each shape is in the test name.
import { describe, expect, it } from 'vitest';
import { SimulationEngine } from '../simulation/simulationEngine';

function run(body: string) {
  const e = new SimulationEngine({ format: 'tarboush-project', version: 1, exportedAt: '', name: 't', activeBoardId: 'b',
    boards: [{ id: 'b', boardKind: 'esp32-s3', x: 0, y: 0, activeFileGroupId: 'g', languageMode: 'micropython', serialBaudRate: 115200, libraries: [] }],
    fileGroups: { g: [{ name: 'main.py', content: `${body}\n` }] }, components: [], wires: [] } as any);
  for (let i = 0; i < 6; i++) e.step(20);
  const out = ((Object.values(e.getSerialLogs() as Record<string, string>)[0] ?? '').split(/\r?\n/)).filter((l) => l !== '');
  const notices = (e.getProtocolEvents() as any[]).filter((x) => x.bus === 'Sim').map((x) => String(x.detail ?? x.summary)).join('|');
  return { out, notices };
}
const PRINT_NOTE = /printing a function object is not modelled/;
const VALUE_NOTE = /def inside a def that is used as a value/;

describe('an inner def stored and never called', () => {
  // the def statement used to run its body where it stood, so f() returned 5 instead of 1
  it('stored in a tuple, never called (python3: 1)', () => {
    const r = run('def f():\n    def g():\n        return 5\n    t = (g, 2)\n    return 1\nprint(f())');
    expect(r.out).toEqual(['1']);
    expect(r.notices).not.toMatch(VALUE_NOTE);
  });
  it('stored in a plain name, never called (python3: 1)', () => {
    const r = run('def f():\n    def g():\n        return 5\n    v = g\n    return 1\nprint(f())');
    expect(r.out).toEqual(['1']);
    expect(r.notices).not.toMatch(VALUE_NOTE);
  });
  it('returned in a list from a sibling that is never called (python3: 1)', () => {
    const r = run('def f():\n    def g():\n        return 5\n    def h():\n        return [g]\n    return 1\nprint(f())');
    expect(r.out).toEqual(['1']);
    expect(r.notices).not.toMatch(VALUE_NOTE);
  });
  it('stored in a tuple, with a capture (python3: 1)', () => {
    const r = run('def f(n):\n    def g():\n        return n + 1\n    t = (g, 0)\n    return n\nprint(f(1))');
    expect(r.out).toEqual(['1']);
  });
});

describe('an inner def used as a value', () => {
  it('printed: python3 prints the function then 1; here the print is named and the rest runs', () => {
    const r = run('def f():\n    def g():\n        return 5\n    print(g)\n    return 1\nprint(f())');
    expect(r.out).toEqual(['0', '1']);
    expect(r.notices).toMatch(PRINT_NOTE);
  });
  it('used as a condition is always true in python3, so the branch is taken (python3: 2)', () => {
    const r = run('def f():\n    def g():\n        return 5\n    if g:\n        return 2\n    return 1\nprint(f())');
    expect(r.out).toEqual(['2']);
    expect(r.notices).toBe('');
  });
  it('a condition after a stored use (python3: 3)', () => {
    const r = run('def f():\n    def g():\n        return 5\n    t = (g, 1)\n    if g:\n        return 3\n    return 1\nprint(f())');
    expect(r.out).toEqual(['3']);
    expect(r.notices).not.toMatch(VALUE_NOTE);
  });
  it('printed and then called (python3: the function, then 5)', () => {
    const r = run('def f():\n    def g():\n        return 5\n    print(g)\n    return g()\nprint(f())');
    expect(r.out).toEqual(['0', '5']);
    expect(r.notices).toMatch(PRINT_NOTE);
  });
  it('looped over is named loudly (python3: 5 then 1)', () => {
    const r = run('def f():\n    def g():\n        return 5\n    for fn in [g]:\n        print(fn())\n    return 1\nprint(f())');
    expect(r.notices).toMatch(VALUE_NOTE);
  });
  it('passed to str is named loudly (python3: the function then 1)', () => {
    const r = run('def f():\n    def g():\n        return 5\n    print(str(g))\n    return 1\nprint(f())');
    expect(r.notices).toMatch(VALUE_NOTE);
  });
  it('passed to sorted as a key is named loudly (python3 raises TypeError)', () => {
    const r = run('def f():\n    def g():\n        return 5\n    print(sorted([3, 1, 2], key=g))\n    return 1\nprint(f())');
    expect(r.notices).toMatch(VALUE_NOTE);
  });
  it('a captured name printed is still named (python3: the function then 1)', () => {
    const r = run('def f(n):\n    def g():\n        return n + 1\n    print(g)\n    return n\nprint(f(1))');
    expect(r.notices).toMatch(PRINT_NOTE);
  });
});

describe('an inner def name the outer body rebinds', () => {
  // python3 binds the def, then the assignment rebinds the name: the assignment wins from that line on
  it('the assignment wins after it (python3: 3 then 1)', () => {
    const r = run('def f():\n    def g():\n        return 5\n    g = 3\n    print(g)\n    return 1\nprint(f())');
    expect(r.out).toEqual(['3', '1']);
    expect(r.notices).toBe('');
  });
  it('the function before the assignment, the value after (python3: the function, 3, 1)', () => {
    const r = run('def f():\n    def g():\n        return 5\n    print(g)\n    g = 3\n    print(g)\n    return 1\nprint(f())');
    expect(r.out).toEqual(['0', '3', '1']);
    expect(r.notices).toMatch(PRINT_NOTE);
  });
});

describe('an inner def used as a value next to a sibling with its own local of that name', () => {
  // the sibling's g is its own variable; the outer body's g is the function, which python3 prints
  it('the outer use is the function, the sibling local is not touched (python3: the function then 1)', () => {
    const r = run('def f():\n    def g():\n        return 5\n    def h():\n        g = 1\n        return g\n    print(g)\n    return 1\nprint(f())');
    expect(r.out).toEqual(['0', '1']);
    expect(r.notices).toMatch(PRINT_NOTE);
  });
});

describe('shapes that are unchanged by this', () => {
  // an alias that is called is right by accident: the old path is kept, no note (unchanged here on purpose)
  it('an alias that is called (python3: 5)', () => {
    const r = run('def f():\n    def g():\n        return 5\n    k = g\n    return k()\nprint(f())');
    expect(r.out).toEqual(['5']);
    expect(r.notices).not.toMatch(VALUE_NOTE);
  });
});
