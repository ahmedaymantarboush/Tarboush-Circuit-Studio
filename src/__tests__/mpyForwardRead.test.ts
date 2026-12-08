// MicroPython: reading a name that is only ever a def, on a line above that def, is a NameError in python3 - the def has not
// run yet - and printing that name is a read like any other. The printing note said "python3 prints <function ...>" for it,
// which is only true when the def is above the print. Now the read is refused the same way the forward call is refused, and
// the printing note keeps its claim only where the claim is true.
// Measured on a42f24bc, before this change: `print(g)` above `def g` prints 0 with two notices, one of which claims python3
// prints a function object, where python3 raises NameError and prints nothing. `print(g)` below the def is unchanged and is
// the pin that passes on both trees.
import { describe, expect, it } from 'vitest';
import { SimulationEngine } from '../simulation/simulationEngine';

function run(body: string) {
  const e = new SimulationEngine({ format: 'tarboush-project', version: 1, exportedAt: '', name: 'try', activeBoardId: 'b',
    boards: [{ id: 'b', boardKind: 'esp32-s3', x: 0, y: 0, activeFileGroupId: 'g', languageMode: 'micropython', serialBaudRate: 115200, libraries: [] }],
    fileGroups: { g: [{ name: 'main.py', content: `${body}\n` }] }, components: [], wires: [] } as any);
  for (let i = 0; i < 8; i++) e.step(20);
  const out = ((Object.values(e.getSerialLogs() as Record<string, string>)[0] ?? '').split(/\r?\n/)).filter((l) => l !== '');
  const text = (e.getProtocolEvents() as any[]).filter((x) => x.bus === 'Sim').map((x) => String(x.summary) + ' || ' + String(x.detail ?? '')).join('\n');
  return { out, text };
}

// The message for the name a program is expected to raise for. A single constant naming g is only right for a case that raises for g:
// the case that raises for h once read as not-refused against it, so the name is an argument now.
const nameError = (name = 'g') => `NameError: name '${name}' is not defined`;
const NAME_ERROR = nameError();
const PRINT_NOTE = 'printing a function object is not modelled; it prints 0, python3 prints <function ...>';

describe('a forward read of a def-only name is refused, as python3 refuses it', () => {
  it('printing the name above its def', () => {
    const r = run("print(g)\ndef g():\n    return 1\nprint('after')");
    // the shape pin first: python3's own traceback for the name it could not find
    expect(r.out).toContain('Traceback (most recent call last):');
    expect(r.out).toContain(NAME_ERROR);
    // and nothing python3 would not produce: no 0, no 'after', and no claim that python3 prints a function object
    expect(r.out).not.toContain('after');
    expect(r.text).not.toContain(PRINT_NOTE);
  });
  it('del of the name above its def is a read, so it is refused as python3 refuses it', () => {
    // python3: NameError at the del, so neither the print nor the def is reached. A del needs the name bound, which is why it is a
    // read and not a mention.
    const r = run("del g\nprint('after')\ndef g():\n    return 1");
    expect(r.out).toContain(NAME_ERROR);
    expect(r.out).not.toContain('after');
  });
  it('a bare read above its def is refused too', () => {
    const r = run("x = g\ndef g():\n    return 1\nprint('after')");
    expect(r.out).toContain(NAME_ERROR);
    expect(r.out).not.toContain('after');
  });
  it('printing the name below its def keeps the note, which is true there', () => {
    const r = run("def g():\n    return 1\nprint(g)");
    // python3 prints <function g at 0x...>; the simulator prints 0 and says so, which is the case the note describes
    expect(r.text).toContain(PRINT_NOTE);
    expect(r.out).toEqual(['0']);
  });
});

// A refusal that walks source has to be checked against everything that defers evaluation and everything that mentions a name
// without reading it. The call path already exempted lambda bodies; the read path inherited none of that, and refused five
// programs python3 runs. Each shape below is what python3 prints, measured first: the text after the def is reached, and no
// NameError is raised.
describe('a deferred read, or a name mentioned rather than read, is not refused', () => {
  const refused = (out: string[], name = 'g') => out.join('\n').includes(nameError(name));
  it('a bare read inside a lambda body is deferred, as python3 defers it', () => {
    // python3: prints after
    const r = run("f = lambda: g\nprint('after')\ndef g():\n    return 1");
    expect(r.out).toContain('after');
    expect(refused(r.out)).toBe(false);
  });
  it('a lambda stored in a dict is deferred the same way', () => {
    // python3: prints after
    const r = run("d = {'k': lambda: g}\nprint('after')\ndef g():\n    return 1");
    expect(r.out).toContain('after');
    expect(refused(r.out)).toBe(false);
  });
  it('a lambda passed as a keyword argument is deferred too', () => {
    // python3: prints setup
    const r = run("def setup(**kw):\n    return kw\nsetup(callback=lambda x: g)\nprint('setup')\ndef g():\n    return 1");
    expect(r.out).toContain('setup');
    expect(refused(r.out)).toBe(false);
  });
  it("a keyword argument's name is not a read of the name", () => {
    // python3: prints {'g': 1} then after
    const r = run("def foo(**kw):\n    return kw\nfoo(g=1)\nprint('after')\ndef g():\n    return 1");
    expect(r.out).toContain('after');
    expect(refused(r.out)).toBe(false);
  });
  it("a lambda's own parameter binds the name, so its body reads the parameter", () => {
    // python3: prints 5
    const r = run("f = lambda g: g\nprint(f(5))\ndef g():\n    return 1");
    expect(r.out).toContain('5');
    expect(refused(r.out)).toBe(false);
  });
});

// A comprehension binds its own target for its own body, so `[g for g in range(3)]` above `def g` is a working program: python3
// prints [0, 1, 2]. Measured before this was handled, all three shapes below were refused, which is the same over-refusal as the
// timer callback one construct over.
describe('a comprehension target binds the name for its own body', () => {
  const refused = (out: string[], name = 'g') => out.join('\n').includes(nameError(name));
  it('a list comprehension above its def', () => {
    const r = run("[g for g in range(3)]\ndef g():\n    return 1\nprint('after')");
    expect(r.out).toContain('after');
    expect(refused(r.out)).toBe(false);
  });
  it('a dict comprehension above its def', () => {
    const r = run("{g: 1 for g in range(2)}\ndef g():\n    return 1\nprint('after')");
    expect(r.out).toContain('after');
    expect(refused(r.out)).toBe(false);
  });
  it('a nested comprehension above its def', () => {
    const r = run("[[g for g in range(2)] for _ in range(1)]\ndef g():\n    return 1\nprint('after')");
    expect(r.out).toContain('after');
    expect(refused(r.out)).toBe(false);
  });
  it('a comprehension filter clause is inside the comprehension scope, so it is accepted', () => {
    const r = run("[g for g in range(3) if g]\ndef g():\n    return 1\nprint('after')");
    expect(r.out).toContain('after');
    expect(refused(r.out)).toBe(false);
  });
  it('a filter clause before a second for clause is accepted', () => {
    const r = run("[g for g in range(2) if g for h in range(1)]\ndef g():\n    return 1\ndef h():\n    return 1\nprint('after')");
    expect(r.out).toContain('after');
    expect(refused(r.out)).toBe(false);
  });
  it('a filter clause naming a name that is not a target is refused, as python3 refuses it', () => {
    const r = run("[g for g in range(3) if h]\ndef g():\n    return 1\nprint('after')\ndef h():\n    return 1");
    expect(refused(r.out, 'h')).toBe(true);
    expect(r.out.join('\n')).not.toContain('after');
  });
  it("a comprehension's first iterable is a read of the name, so it is refused", () => {
    // python3: NameError: name 'g' is not defined. The target binds g for the body, not for the iterable that produces it.
    const r = run("[g for g in g]\ndef g():\n    return 1\nprint('after')");
    expect(refused(r.out)).toBe(true);
    expect(r.out).toContain(NAME_ERROR);
    expect(r.out.join('\n')).not.toContain('after');
  });
});
