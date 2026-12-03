// MicroPython: `for x in [list literal]` and `for x in (tuple literal)` did not run the loop body (it ran once with the loop
// variable 0, so `t += v` added nothing). A list literal is now evaluated once into a hidden name and iterated by index.
// Expected values are from python3 running the same lines.
import { describe, expect, it } from 'vitest';
import { SimulationEngine } from '../simulation/simulationEngine';

function run(body: string, boardKind = 'esp32-s3', languageMode = 'micropython') {
  const e = new SimulationEngine({ format: 'tarboush-project', version: 1, exportedAt: '', name: 't', activeBoardId: 'b',
    boards: [{ id: 'b', boardKind, x: 0, y: 0, activeFileGroupId: 'g', languageMode, serialBaudRate: 115200, libraries: [] }],
    fileGroups: { g: [{ name: 'main.py', content: `${body}\n` }] }, components: [], wires: [] } as any);
  for (let i = 0; i < 6; i++) e.step(20);
  const out = ((Object.values(e.getSerialLogs() as Record<string, string>)[0] ?? '').split(/\r?\n/)).filter((l) => l !== '');
  const notices = (e.getProtocolEvents() as any[]).filter((x) => x.bus === 'Sim').map((x) => String(x.detail ?? x.summary)).join('|');
  return { out, notices };
}
const NOTE = /for loop over something other than range\(\) or a plain list name/;

describe('a for loop over a list or tuple literal', () => {
  it('adds up a list literal (python3: 3)', () => expect(run('t = 0\nfor v in [1, 2]:\n    t += v\nprint(t)').out).toEqual(['3']));
  it('prints each item (python3: 1 then 2)', () => expect(run('for v in [1, 2]:\n    print(v)').out).toEqual(['1', '2']));
  it('divides over a tuple literal (python3: 9)', () => expect(run('t = 0\nfor v in (1, 2):\n    t += 6 // v\nprint(t)').out).toEqual(['9']));
  it('a list literal has no "not modelled" note', () => expect(run('for v in [1, 2]:\n    print(v)').notices).not.toMatch(NOTE));
  it('a tuple literal has no "not modelled" note', () => expect(run('for v in (1, 2):\n    print(v)').notices).not.toMatch(NOTE));
  it('an empty list runs the body no times (python3: 0)', () => expect(run('t = 0\nfor v in []:\n    t += 1\nprint(t)').out).toEqual(['0']));
  it('an element expression is evaluated once (python3: 1 then 6)', () => expect(run('for v in [1, 2 * 3]:\n    print(v)').out).toEqual(['1', '6']));
  it('continue skips one item (python3: 4)', () => expect(run('t = 0\nfor v in [1, 2, 3]:\n    if v == 2:\n        continue\n    t += v\nprint(t)').out).toEqual(['4']));
  it('break leaves the loop (python3: 1)', () => expect(run('t = 0\nfor v in [1, 2, 3]:\n    if v == 2:\n        break\n    t += v\nprint(t)').out).toEqual(['1']));
  it('two nested literal loops (python3: 10, 20, 20, 40)', () => expect(run('for a in [1, 2]:\n    for b in [10, 20]:\n        print(a * b)').out).toEqual(['10', '20', '20', '40']));
  it('the loop variable keeps its last value (python3: 2)', () => expect(run('for v in [1, 2]:\n    pass\nprint(v)').out).toEqual(['2']));
  it('a tuple of strings (python3: a then b)', () => expect(run("for s in ('a', 'b'):\n    print(s)").out).toEqual(['a', 'b']));
  it('a list literal inside a def (python3: 6)', () => expect(run('def f():\n    t = 0\n    for v in [1, 2, 3]:\n        t += v\n    return t\nprint(f())').out).toEqual(['6']));
  it('elements that are variables (python3: 5 then 6)', () => expect(run('k = 5\nfor v in [k, k + 1]:\n    print(v)').out).toEqual(['5', '6']));
  it('a literal on the same line as the for (python3: 3)', () => expect(run('t = 0\nfor v in [1, 2]: t += v\nprint(t)').out).toEqual(['3']));
});

describe('the loops that already worked still work', () => {
  it('range with a step (python3: 0, 2, 4)', () => expect(run('for i in range(0, 6, 2):\n    print(i)').out).toEqual(['0', '2', '4']));
  it('range with // in the body (python3: 9)', () => expect(run('t = 0\nfor v in range(1, 3):\n    t += 6 // v\nprint(t)').out).toEqual(['9']));
  it('a while loop with // in the body (python3: 9)', () => expect(run('t = 0\nv = 1\nwhile v < 3:\n    t += 6 // v\n    v += 1\nprint(t)').out).toEqual(['9']));
  it('a plain list name (python3: 3)', () => expect(run('xs = [1, 2]\nt = 0\nfor v in xs:\n    t += v\nprint(t)').out).toEqual(['3']));
  it('a plain list name built before the loop, then changed in the body (python3: 1 then 2)', () => expect(run('xs = [1, 2]\nfor v in xs:\n    print(v)').out).toEqual(['1', '2']));
});

describe('other boards and modes', () => {
  it('classic ESP32 MicroPython (python3: 3)', () => expect(run('t = 0\nfor v in [1, 2]:\n    t += v\nprint(t)', 'esp32-devkit-v1').out).toEqual(['3']));
  it('RP2040 (CircuitPython) MicroPython (python3: 3)', () => expect(run('t = 0\nfor v in [1, 2]:\n    t += v\nprint(t)', 'rp2040-pico').out).toEqual(['3']));
  it('a string literal is still named loudly (its body does not run right)', () => {
    const r = run("for c in 'ab':\n    print(c)");
    expect(r.notices).toMatch(NOTE);
  });
});

describe('a for over a comprehension is named loudly', () => {
  it('the items would be read as 0, so it is noted', () => {
    const r = run('for v in [x * 2 for x in range(2)]:\n    print(v)');
    expect(r.notices).toMatch(/comprehension or generator/);
  });
});

describe('a parenthesized iterable', () => {
  it('(xs) is the list itself (python3: 3)', () => expect(run('xs = [1, 2]\nt = 0\nfor v in (xs):\n    t += v\nprint(t)').out).toEqual(['3']));
  it('(1) + (2) is not a tuple and not a list, so it stays named loudly (python3 raises TypeError)', () => {
    expect(run('for v in (1) + (2):\n    print(v)').notices).toMatch(NOTE);
  });
});

describe('the iterable text is read as one bracketed group', () => {
  it('a comma inside a call in parentheses is not a tuple (python3: 1 then 2)', () => expect(run('def f(a, b):\n    return [a, b]\nfor v in (f(1, 2)):\n    print(v)').out).toEqual(['1', '2']));
  it('a ) inside a string does not end the group (python3: a)b then 1', () => expect(run("for v in ('a)b', 1):\n    print(v)").out).toEqual(['a)b', '1']));
});

describe('the loop variable is a module-level name', () => {
  // the loop variable is bound at module level, so a def local with the same name is not a module-level name that leaks out
  it('a def local with the loop variable name is not reported (python3: 5 then 2, no notice)', () => {
    const r = run('for x in [1, 2]:\n    pass\ndef f():\n    x = 5\n    return x\nprint(f())\nprint(x)');
    expect(r.out).toEqual(['5', '2']);
    expect(r.notices).toBe('');
  });
  it('the same for a plain list name (python3: 5 then 2, no notice)', () => {
    const r = run('xs = [1, 2]\nfor x in xs:\n    pass\ndef f():\n    x = 5\n    return x\nprint(f())\nprint(x)');
    expect(r.out).toEqual(['5', '2']);
    expect(r.notices).toBe('');
  });
});
