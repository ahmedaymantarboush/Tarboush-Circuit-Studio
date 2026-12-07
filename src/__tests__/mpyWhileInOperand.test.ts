// MicroPython: a `while` header whose `in` right operand the transpiler cannot model used to be emitted as raw C, so
// the C parser stopped there and every later statement in the program silently did not run: the notice was loud about
// the value and silent about the rest of the program being gone. Now the whole loop is skipped, its body with it, and
// the notice says so. The `if` header is unchanged (it does not stop the file), and the chain form is unchanged (it is
// evaluated correctly today, so it must keep running).
// Accuracy label: generic-model (the interpreter is a source-level model). Windows, macOS and real hardware: UNVERIFIED.
import { describe, expect, it } from 'vitest';
import { SimulationEngine } from '../simulation/simulationEngine';

function run(body: string) {
  const e = new SimulationEngine({ format: 'tarboush-project', version: 1, exportedAt: '', name: 't', activeBoardId: 'b',
    boards: [{ id: 'b', boardKind: 'esp32-s3', x: 0, y: 0, activeFileGroupId: 'g', languageMode: 'micropython', serialBaudRate: 115200, libraries: [] }],
    fileGroups: { g: [{ name: 'main.py', content: `${body}\n` }] }, components: [], wires: [] } as any);
  for (let i = 0; i < 8; i++) e.step(20);
  const out = ((e.getSerialLogs().b ?? '') as string).split(/\r?\n/).filter((l) => l !== '');
  const notes = (e.getProtocolEvents() as any[]).filter((x) => x.bus === 'Sim').map((x) => String(x.detail ?? ''));
  return { out, notes };
}

/** The exact sentence the user sees when a while header's in-test cannot be modelled. */
const SKIP_NOTE = /an in test with this operand form \(a call, a tuple, a dict, a slice, a nested list, a chain or a computed value\) is not modelled; the while loop was skipped, so its body did not run/;

/** Every form the notice names, except the chain: each one used to lose the rest of the program. */
// A set, dict or tuple literal is NOT in this list any more: since the tuple/dict operand fix the in rewrite takes them,
// so the loop runs on its condition instead of being skipped with a sentence (pinned in the block at the end of this file).
const FORMS: Array<[string, string]> = [
  ['a slice', "x = [1, 2]\nwhile 1 in x[0:2]:\n    break"],
  ['a nested list', "while 1 in [[1]]:\n    break"],
  ['a computed value', "x = [1]\nwhile 1 in (x + []):\n    break"],
  ['a call', "def f():\n    return [1]\nwhile 1 in f():\n    break"],
];

describe('a while header with an in-test the transpiler cannot model no longer stops the program', () => {
  for (const [name, code] of FORMS) {
    it(`continues after ${name} in the while header`, () => {
      const { out, notes } = run(`print('a')\n${code}\nprint('b')`);
      expect(out).toEqual(['a', 'b']); // b runs: the rest of the program is not lost
      expect(notes.join(' | ')).toMatch(SKIP_NOTE); // and the user is told the loop did not run, not only that the value was wrong
    });
  }

  it('the notice names the loop, so the missing output is not left to be noticed', () => {
    // a nested list is still an unmodelled operand, so this is the form that keeps the skip path pinned: python3 prints a, b
    const { notes } = run("print('a')\nwhile 1 in [[1]]:\n    break\nprint('b')");
    const skips = notes.filter((n) => SKIP_NOTE.test(n));
    expect(skips).toHaveLength(1); // one sentence, once
  });

  it('a skipped while loop does not run its body', () => {
    // python3: a, b - 1 in [[1]] is False, so the body never runs
    const { out } = run("print('a')\nwhile 1 in [[1]]:\n    print('body')\nprint('b')");
    expect(out).toEqual(['a', 'b']); // no 'body': the loop was skipped, not run with a wrong condition
  });

  it('the other direction: a false membership with a body that prints', () => {
    const { out } = run("print('a')\nwhile 2 in {1}:\n    print('x')\nprint('b')");
    expect(out).toEqual(['a', 'b']); // python3 prints a and b too, so this one is a skip that agrees with python
  });

  it('a range operand in the while header is evaluated as membership, not skipped', () => {
    // range(1) is modelled since the range-membership fix, so this header is no longer one of the forms that cannot be
    // modelled: 1 in range(1) is False, the body does not run, and the skip sentence is not raised
    const falsy = run("print('a')\nwhile 1 in range(1):\n    print('x')\nprint('b')");
    expect(falsy.out).toEqual(['a', 'b']);
    expect(falsy.notes.join(' | ')).not.toMatch(SKIP_NOTE);
    // and the true case runs the body, as python3 does: 0 in range(1) is True
    const truthy = run("print('a')\nwhile 0 in range(1):\n    print('x')\n    break\nprint('b')");
    expect(truthy.out).toEqual(['a', 'x', 'b']);
  });

  it('a list literal in the while header keeps working, with no notice', () => {
    const { out, notes } = run("print('a')\nwhile 1 in [1]:\n    break\nprint('b')");
    expect(out).toEqual(['a', 'b']);
    expect(notes.join(' | ')).not.toMatch(/in test with this operand form/);
  });

  it('the chain form still runs the loop: it is right today and must stay right', () => {
    const { out } = run("print('a')\nwhile 1 in [1] in [[1]] in [[[1]]]:\n    print('y')\n    break\nprint('b')");
    expect(out).toEqual(['a', 'y', 'b']); // python3 prints a, y, b: this fix must not skip the chain
  });

  it('an if header is unchanged: it never stopped the file and still does not', () => {
    const { out } = run("print('a')\nif 1 in {1: 2}:\n    print('y')\nprint('b')");
    expect(out).toEqual(['a', 'y', 'b']);
  });

  it('inside a def, the rest of the function and the program still run', () => {
    const { out } = run("def g():\n    print('in')\n    while 1 in {1: 2}:\n        break\n    print('after')\ng()\nprint('b')");
    expect(out).toEqual(['in', 'after', 'b']);
  });
});

describe('a while header with a tuple, dict or set operand is evaluated, not skipped', () => {
  // These three were in the halting list until the tuple/dict operand fix. A literal the in rewrite can take is not an
  // unmodelled form any more, so the loop runs on its condition and the skip sentence is not raised. Expected values are
  // python3's answer for the exact program.
  const MODELLED: Array<[string, string]> = [
    ['a set literal', "print('a')\nwhile 1 in {1}:\n    break\nprint('b')"],
    ['a dict literal', "print('a')\nwhile 1 in {1: 2}:\n    break\nprint('b')"],
    ['a tuple', "print('a')\nwhile 1 in (1,):\n    break\nprint('b')"],
  ];
  for (const [name, code] of MODELLED) {
    it(`${name} in the while header runs on its condition and raises no skip sentence`, () => {
      const { out, notes } = run(code);
      expect(out).toEqual(['a', 'b']); // python3: a, b - 1 is in each of the three, the body is a break
      expect(notes.join(' | ')).not.toMatch(SKIP_NOTE);
    });
  }

  it('the true direction runs the body, as python3 does', () => {
    // python3: a, x, b for both (0 in (0,) is True; 0 in {0: 'z'} is True because a dict tests its keys)
    expect(run("print('a')\nwhile 0 in (0,):\n    print('x')\n    break\nprint('b')").out).toEqual(['a', 'x', 'b']);
    expect(run("print('a')\nwhile 0 in {0: 'z'}:\n    print('x')\n    break\nprint('b')").out).toEqual(['a', 'x', 'b']);
  });
});
