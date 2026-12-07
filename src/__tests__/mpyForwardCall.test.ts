// MicroPython: a top-level call to a name that is only ever a def, on a line above that def, is a NameError in python3 - the
// def has not run yet. Every module-level def is hoisted to a C function, so without this the call runs it and prints a value
// python3 never produces, with nothing on the bus. The transpiler refuses at that line instead, and the message names only
// what it checked: the def's line is after the call's line, and the name is only ever a def. The refusal keeps python3's
// evaluation order, so the arguments before the refused call are evaluated first.
// Red on 11240b2f: the first, fourth and fifth cases below fail there (the forward call prints a value and 'after', and no
// argument before the refused call is evaluated). The second and third pass on both trees and are pins, not part of the red.
import { describe, expect, it } from 'vitest';
import { SimulationEngine } from '../simulation/simulationEngine';

function run(body: string) {
  const e = new SimulationEngine({ format: 'tarboush-project', version: 1, exportedAt: '', name: 'try', activeBoardId: 'b',
    boards: [{ id: 'b', boardKind: 'esp32-s3', x: 0, y: 0, activeFileGroupId: 'g', languageMode: 'micropython', serialBaudRate: 115200, libraries: [] }],
    fileGroups: { g: [{ name: 'main.py', content: `${body}\n` }] }, components: [], wires: [] } as any);
  for (let i = 0; i < 8; i++) e.step(20);
  const out = ((Object.values(e.getSerialLogs() as Record<string, string>)[0] ?? '').split(/\r?\n/)).filter((l) => l !== '');
  const notices = (e.getProtocolEvents() as any[]).filter((x) => x.bus === 'Sim').map((x) => String(x.summary) + ' || ' + String(x.detail ?? ''));
  return { out, text: notices.join('\n') };
}

const NAME_ERROR = "NameError: name 'g' is not defined";

describe('a top-level forward call is refused, as python3 refuses it', () => {
  it('the call above the def', () => {
    const r = run("print(g())\ndef g():\n    return 1\nprint('after')");
    // the shape pin first: this is the statement that was refused, and python3's own line
    expect(r.out).toContain('Traceback (most recent call last):');
    expect(r.out).toContain(NAME_ERROR);
    expect(r.text).toContain(`stopped: uncaught ${NAME_ERROR}`);
    // and nothing python3 would not produce: no value, and no 'after'
    expect(r.out).not.toContain('1');
    expect(r.out).not.toContain('after');
  });
  it('a call from a def body that runs after the def stays silent', () => {
    // python3 prints 7: the call resolves at call time, so source order inside a def body is not evidence
    const r = run("def f():\n    return g()\ndef g():\n    return 7\nprint(f())");
    expect(r.out).toEqual(['7']);
    expect(r.text).toBe('');
  });
  it('a top-level call to a name that is not only a def does not take the path', () => {
    const r = run("h = lambda: 5\nprint(h())");
    expect(r.out).toEqual(['5']);
    expect(r.text).toBe('');
  });
  it('the argument before the refused one is evaluated, then the raise', () => {
    // python3 runs f() (printing 'f ran') and then raises at g(). The refusal evaluates the earlier argument of the enclosing
    // call as a statement and raises after it, so f's side effect happens where python3 performs it.
    const r = run("def f():\n    print('f ran')\n    return 1\nprint(f(), g())\ndef g():\n    return 2\nprint('after')");
    // the shape pin first: python3's own traceback for the refused name
    expect(r.out).toContain('Traceback (most recent call last):');
    expect(r.out).toContain(NAME_ERROR);
    // f's output comes first, exactly once, and the raise follows it
    expect(r.out.indexOf('f ran')).toBe(0);
    expect(r.out.filter((l) => l === 'f ran')).toHaveLength(1);
    expect(r.out.findIndex((l) => l.includes('Traceback'))).toBeGreaterThan(0);
    // and nothing python3 would not produce
    expect(r.out).not.toContain('1');
    expect(r.out).not.toContain('after');
  });
  it('the arguments before the refused one are evaluated at every enclosing call', () => {
    // the refused call is inside h(...) inside print(...): python3 runs f() first, then looks h up, then evaluates g()
    const r = run("def f():\n    print('f ran')\n    return 1\ndef h(a):\n    return a\nx = print(f(), h(g()))\ndef g():\n    return 2\nprint('after')");
    expect(r.out).toContain('Traceback (most recent call last):');
    expect(r.out).toContain(NAME_ERROR);
    expect(r.out.indexOf('f ran')).toBe(0);
    expect(r.out).not.toContain('after');
  });
});

describe('a call inside a lambda body is not a forward call: the body runs when the lambda is called', () => {
  it('a lambda built above the def it calls, then called after it', () => {
    // python3 prints 1: the lambda is built on line 1 and g is looked up when f() runs, by which time g exists
    const r = run("f = lambda: g()\ndef g():\n    return 1\nprint(f())");
    expect(r.out).toEqual(['1']);
    expect(r.text).toBe('');
  });
  it('a timer callback written as a lambda above its handler', () => {
    // ordinary firmware, and the whole statement has to run: python3 prints setup and so must the simulator
    const r = run("t = machine.Timer(0)\nt.init(period=10, callback=lambda x: tick())\ndef tick():\n    return 1\nprint('setup')");
    expect(r.out).toEqual(['setup']);
    expect(r.out.join('\n')).not.toContain('Traceback');
    expect(r.text).not.toContain('NameError');
  });
  it('a call beside the lambda, outside its body, is still refused', () => {
    // python3 raises at g(): the lambda is one argument of print and g() is another, evaluated by print at the call
    const r = run("print(lambda: 1, g())\ndef g():\n    return 2\nprint('after')");
    expect(r.out).toContain('Traceback (most recent call last):');
    expect(r.out).toContain(NAME_ERROR);
    expect(r.out).not.toContain('after');
  });
});

describe('the lambda body ends where python3 ends it', () => {
  it('a lambda the line calls where it stands is not deferred, so its body is refused', () => {
    // python3 raises: the lambda is built and called on the same line, so g is looked up before it exists
    const r = run("print((lambda: g())())\ndef g():\n    return 1\nprint('after')");
    expect(r.out).toContain('Traceback (most recent call last):');
    expect(r.out).toContain(NAME_ERROR);
    expect(r.out).not.toContain('after');
  });
  it('a comma inside the body own brackets does not end the body', () => {
    const dict = run("f = lambda: {'a': g(), 'b': 2}\ndef g():\n    return 1\nprint('after')");
    expect(dict.out).toEqual(['after']);
    const tup = run("f = lambda: g((1, 2))\ndef g(p):\n    return 1\nprint('after')");
    expect(tup.out).toEqual(['after']);
  });
  it('a nested dict inside a call inside the body stays deferred', () => {
    const r = run("t = machine.Timer(0)\nt.init(callback=lambda x: run({'k': tick(), 'j': 2}))\ndef run(d):\n    return 1\ndef tick():\n    return 1\nprint('after')");
    expect(r.out).toEqual(['after']);
  });
  it('a lambda after a semicolon is still a lambda body, and a call after that semicolon is still refused', () => {
    const built = run("h = 1; f = lambda: g()\ndef g():\n    return 1\nprint('after')");
    expect(built.out).toEqual(['after']);
    const called = run("f = lambda: 1; print(g())\ndef g():\n    return 1\nprint('after')");
    expect(called.out).toContain('Traceback (most recent call last):');
    expect(called.out).not.toContain('after');
  });
  it('a comma before the call does not end the body either', () => {
    // the shapes that catch a scan ending the body at the first comma at ANY depth: the call sits after a comma, so a body
    // truncated there loses it and a real forward call is let through. All four print after in python3 and here.
    const dict = run("f = lambda: {'a': 1, 'b': g()}\ndef g():\n    return 1\nprint('after')");
    expect(dict.out).toEqual(['after']);
    const args = run("def h(p, q):\n    return p\nf = lambda: h(1, g())\ndef g():\n    return 1\nprint('after')");
    expect(args.out).toEqual(['after']);
    const tup = run("f = lambda: (1, g())\ndef g():\n    return 1\nprint('after')");
    expect(tup.out).toEqual(['after']);
    const list_ = run("f = lambda: [1, g()]\ndef g():\n    return 1\nprint('after')");
    expect(list_.out).toEqual(['after']);
  });
  it('parameters carrying brackets and commas do not move the body', () => {
    const r = run("f = lambda a=(1, 2), b=3: g()\ndef g():\n    return 1\nprint('after')");
    expect(r.out).toEqual(['after']);
  });
});

describe('a call inside a generator expression is deferred, like a lambda body', () => {
  it('a generator expression above the def it calls prints on', () => {
    // python3 prints after: the generator is built on line 1 and its body runs when it is iterated, which never happens
    const r = run("x = (g() for _ in range(1))\ndef g():\n    return 1\nprint('after')");
    expect(r.out).toEqual(['after']);
    expect(r.text).not.toContain('NameError');
  });
  it('a generator expression as a call own argument is deferred too', () => {
    const r = run("print(g() for _ in range(1))\ndef g():\n    return 1\nprint('after')");
    expect(r.out).toContain('after');
    expect(r.out.join('\n')).not.toContain('Traceback');
  });
  it('a set or dict comprehension runs at its line and is still refused', () => {
    // python3 raises for both: a comprehension evaluates its body where it is written
    const set_ = run("print({g() for _ in range(1)})\ndef g():\n    return 1\nprint('after')");
    expect(set_.out).toContain('Traceback (most recent call last):');
    expect(set_.out).toContain(NAME_ERROR);
    const dict_ = run("print({k: g() for k in range(1)})\ndef g():\n    return 1\nprint('after')");
    expect(dict_.out).toContain('Traceback (most recent call last):');
    expect(dict_.out).toContain(NAME_ERROR);
  });
});
