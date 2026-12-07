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

describe('a tuple key in a dict or set is not answered silently', () => {
  // python3: False for all three. The dict/set path used to accept any item without a brace in it, so a parenthesised item
  // (a tuple key) was split into a plain comparison and the branch answered True, where the base skipped the whole line
  // loudly. A loud skip turning into a silent wrong answer is the one trade this project does not make, so these forms stay
  // on the old loud path. Found by reviewer B on fe848750, measured there before this block existed.
  const IN_NOTE = /an in test with this operand form .* is not modelled; its value is wrong/;

  it('a tuple key in a dict is skipped loudly, not answered', () => {
    const { out, notes } = run('print(1 in {(1, 2): 3})');
    expect(out).toEqual([]); // python3 prints False; this line is skipped rather than answering True
    expect(notes.join(' | ')).toMatch(IN_NOTE);
  });

  it('a text compared against a tuple key', () => {
    const { out, notes } = run("print('a' in {('a', 1): 2})");
    expect(out).toEqual([]); // python3: False
    expect(notes.join(' | ')).toMatch(IN_NOTE);
  });

  it('a tuple key in a while header loses neither the loop nor the file', () => {
    const { out } = run("print('a')\nwhile 1 in {(1, 2): 3}:\n    print('body')\nprint('b')");
    expect(out).toEqual(['a', 'b']); // python3: a, b - the condition is False, so the body never runs
  });

  it('a while header with a tuple key skips the loop and says so', () => {
    const { out, notes } = run("print('a')\nwhile 1 in {(1, 2): 3}:\n    break\nprint('b')");
    expect(out).toEqual(['a', 'b']); // python3: a, b - the condition is False
    expect(notes.join(' | ')).toMatch(SKIP_NOTE);
  });

  it('a list literal in a set takes the loud path too', () => {
    const { out, notes } = run('print(1 in {[1], 2})');
    expect(out).toEqual([]); // python3 raises TypeError: unhashable type: 'list'
    expect(notes.join(' | ')).toMatch(IN_NOTE);
  });
});

describe('the forms this rewrite can take are still taken', () => {
  it('a list item inside a tuple is answered, not skipped', () => {
    // python3: False, True
    expect(run('print(1 in ([1], 2))').out).toEqual(['False']);
    expect(run('print(2 in ([1], 2))').out).toEqual(['True']);
  });

  it('a subscript inside a set item is answered', () => {
    // python3: True
    expect(run('x = [5]\nprint(5 in {x[0], 2})').out).toEqual(['True']);
  });

  it('a subscript as a dict key is answered', () => {
    // python3: True
    expect(run('x = [5]\nprint(5 in {x[0]: 1})').out).toEqual(['True']);
  });

  it('a call in a dict value is not called, and the key still answers', () => {
    // python3 prints v then True. This answers on the key and does not run the value: a value is never compared, and that
    // divergence is the documented one, not a new one.
    const { out } = run("print(1 in {1: print('v')})");
    expect(out).toEqual(['True']);
  });
});

describe('a parenthesised group is a tuple only when it holds a comma', () => {
  // python3's answers for the exact programs. These five rows were skipped loudly after the tuple-key guard went in, because
  // the guard treated any parenthesis as a tuple; the group is a tuple only when it holds a comma outside a bracket pair or
  // parenthesis, so `(1)` is the scalar 1, `(f())` is the call's value, and a call key is evaluated as an argument.
  it('a parenthesised key with no comma is the value itself', () => {
    expect(run('print(1 in {(1): 3})').out).toEqual(['True']);
  });

  it('a call as a key is evaluated', () => {
    expect(run('def f():\n    return 1\nprint(1 in {f(): 1})').out).toEqual(['True']);
  });

  it('a call with two arguments in a value does not split the item', () => {
    // python3: True - and it also calls f(2, 3). The key is what is compared, so the call is not made here.
    expect(run('def f(a, b):\n    return a + b\nprint(1 in {1: f(2, 3)})').out).toEqual(['True']);
  });

  it('a tuple in a value does not split the item', () => {
    expect(run('print(1 in {1: (2, 3)})').out).toEqual(['True']);
  });

  it('a tuple element in a set cannot match a scalar, and does not stop the answer', () => {
    expect(run('print(2 in {2, (3, 4)})').out).toEqual(['True']); // python3: True
    expect(run('print(4 in {2, (3, 4)})').out).toEqual(['False']); // python3: False
  });

  it('a set holding only a tuple holds no scalar', () => {
    expect(run('print(1 in {(1, 2)})').out).toEqual(['False']); // python3: False
  });
});

describe('a tuple element is dropped only where dropping is sound', () => {
  // A tuple element contributes nothing to a membership test only when the left operand cannot itself be a tuple. With a
  // literal on the left that is true; with a name it is not, because the name may hold a tuple. python3's answers are beside
  // each row. These are the two places where the comma rule traded a loud skip for a wrong answer, found by reviewer B.
  const IN_NOTE = /an in test with this operand form .* is not modelled; its value is wrong/;

  it('a name on the left is not answered when the set holds a tuple', () => {
    const { out, notes } = run('k = (1, 2)\nprint(k in {(1, 2)})');
    expect(out).toEqual([]); // python3: True - k is that tuple, so the line is skipped loudly instead of answering False
    expect(notes.join(' | ')).toMatch(IN_NOTE);
  });

  it('a tuple element holding a list is skipped, because python3 refuses it', () => {
    const { out, notes } = run('print(1 in {([1], 2)})');
    expect(out).toEqual([]); // python3 raises TypeError: unhashable type: 'list'
    expect(notes.join(' | ')).toMatch(IN_NOTE);
  });

  it('a literal on the left still gets the answer, so the five recovered rows stay recovered', () => {
    expect(run('print(1 in {(1, 2)})').out).toEqual(['False']); // python3: False
    expect(run("print('a' in {(1, 2)})").out).toEqual(['False']); // python3: False
    expect(run('print(2 in {2, (3, 4)})').out).toEqual(['True']); // python3: True
  });

  it('a doubly parenthesised tuple is a tuple, not a scalar', () => {
    // python3: False. The group was stripped once, so (1, 2) was left as an item and read as a C comma expression, which
    // made 2 equal 2. The groups are stripped until none is left before the comma test.
    expect(run('print(2 in {((1, 2))})').out).toEqual(['False']);
  });

  it('a doubly parenthesised tuple key is skipped loudly', () => {
    const { out, notes } = run('print(2 in {((1, 2)): 3})');
    expect(out).toEqual([]); // python3: False - the key is the tuple (1, 2), and a tuple key stays on the loud path
    expect(notes.join(' | ')).toMatch(IN_NOTE);
  });
});

describe('the empty tuple in a brace literal', () => {
  // B measured these on the landed tree: the empty group stripped to nothing, an empty item was pushed, and the comparison
  // lost the other items with it, silently. python3's answer is beside each row.
  const IN_NOTE = /an in test with this operand form .* is not modelled; its value is wrong/;

  it('the empty tuple cannot match, and the other items still do', () => {
    expect(run('print(1 in {(), 1})').out).toEqual(['True']); // python3: True
    expect(run('print(2 in {(), 1, 2})').out).toEqual(['True']); // python3: True
    expect(run('print(1 in {(), 2})').out).toEqual(['False']); // python3: False
  });

  it('not in flips it the other way', () => {
    expect(run('print(1 not in {(), 1})').out).toEqual(['False']); // python3: False
    expect(run('print(1 not in {(), 2})').out).toEqual(['True']); // python3: True
  });

  it('an empty tuple as a dict key stays on the loud path', () => {
    const { out, notes } = run('print(1 in {(): 2, 1: 3})');
    expect(out).toEqual([]); // python3: True - the keys are () and 1, and a tuple key stays loud
    expect(notes.join(' | ')).toMatch(IN_NOTE);
  });

  it('an empty tuple with a name on the left stays loud too', () => {
    const { out, notes } = run('k = (1, 2)\nprint(k in {(), 1})');
    expect(out).toEqual([]); // python3: False - loud rather than answered, because the left operand may be a tuple
    expect(notes.join(' | ')).toMatch(IN_NOTE);
  });

  it('a bool and bytes on the left are literals too', () => {
    // python3: False for both - neither can equal the tuple (1, 2), so the element is dropped and the answer is False
    expect(run('print(True in {(1, 2)})').out).toEqual(['False']);
    expect(run("print(b'a' in {(1, 2)})").out).toEqual(['False']);
  });
});
