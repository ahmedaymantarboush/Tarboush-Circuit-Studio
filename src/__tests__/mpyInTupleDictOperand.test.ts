// MicroPython: the right operand of `in` / `not in` used to have to be a name, an index, a flat list literal or text.
// A tuple literal or a dict/set literal fell through to the raw path: in an `if` header the test evaluated to its left
// operand (right by luck for a truthy match, wrong otherwise), and in a `while` header the line was emitted as raw C, so
// the C parser stopped there and every later statement silently did not run. Both are everyday lines in a real sketch:
// `if x in (1, 2)` and `if key in {'k': 1}`. This file pins python3's answer for each form, on the printed line.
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

/** The sentence a while header still raises for the forms that are not modelled: a tuple or a dict must not be one of them. */
const SKIP_NOTE = /an in test with this operand form .* is not modelled; the while loop was skipped/;

describe('a tuple literal as the right operand of in', () => {
  it('an if header takes the branch python3 takes', () => {
    // python3: a, y, b
    const { out } = run("print('a')\nif 1 in (1, 2):\n    print('y')\nprint('b')");
    expect(out).toEqual(['a', 'y', 'b']);
  });

  it('a miss prints False, not the left operand', () => {
    // python3: False. The old path printed 1 here, which is truthy, so a branch on it took the wrong side.
    const { out } = run('print(1 in (2, 3))');
    expect(out).toEqual(['False']);
  });

  it('not in is the negation', () => {
    // python3: True
    const { out } = run('print(4 not in (1, 2))');
    expect(out).toEqual(['True']);
  });

  it('an empty tuple holds nothing', () => {
    // python3: False
    const { out } = run('print(1 in ())');
    expect(out).toEqual(['False']);
  });

  it('equality is python equality, so True matches 1', () => {
    // python3: True
    const { out } = run('print(1 in (True,))');
    expect(out).toEqual(['True']);
  });

  it('the header no longer raises the not-modelled notice', () => {
    const { notes } = run("print('a')\nif 1 in (1, 2):\n    print('y')\nprint('b')");
    expect(notes.join(' | ')).not.toMatch(/not modelled/);
  });
});

describe('a dict or set literal as the right operand of in', () => {
  it('a dict tests its keys', () => {
    // python3: True
    const { out } = run("print('k' in {'k': 1, 'j': 2})");
    expect(out).toEqual(['True']);
  });

  it('a key that is not there prints False', () => {
    // python3: False. The old path printed the left operand.
    const { out } = run("print('z' in {'k': 1})");
    expect(out).toEqual(['False']);
  });

  it('an int key is tested as a key, not as a value', () => {
    // python3: True for the key, False for the value alone
    expect(run("print(1 in {1: 'x'})").out).toEqual(['True']);
    expect(run("print('x' in {1: 'x'})").out).toEqual(['False']);
  });

  it('a set literal tests its elements', () => {
    // python3: True
    const { out } = run('print(1 in {1, 2})');
    expect(out).toEqual(['True']);
  });

  it('an empty dict holds nothing', () => {
    // python3: False
    const { out } = run('print(1 in {})');
    expect(out).toEqual(['False']);
  });
});

describe('a while header with a tuple or dict operand no longer loses the rest of the program', () => {
  it('a tuple in the while header does not stop the file', () => {
    // python3: a, b - and no skip sentence, because the header is modelled now
    const { out, notes } = run("print('a')\nwhile 1 in (1,):\n    break\nprint('b')");
    expect(out).toEqual(['a', 'b']);
    expect(notes.join(' | ')).not.toMatch(SKIP_NOTE);
  });

  it('a dict in the while header does not stop the file', () => {
    // python3: a, b
    const { out, notes } = run("print('a')\nwhile 1 in {1: 2}:\n    break\nprint('b')");
    expect(out).toEqual(['a', 'b']);
    expect(notes.join(' | ')).not.toMatch(SKIP_NOTE);
  });

  it('the true direction runs the body', () => {
    // python3: a, x, b
    const { out } = run("print('a')\nwhile 0 in (0,):\n    print('x')\n    break\nprint('b')");
    expect(out).toEqual(['a', 'x', 'b']);
  });
});
