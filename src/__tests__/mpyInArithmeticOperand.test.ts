// MicroPython: an arithmetic chain as the right operand of `in` / `not in` (`x in [0] * 3`, `x in "ab" + "c"`).
// Before this file the operand pattern took only the first atom of the chain, left the operator outside, and multiplied the
// membership ANSWER: `print(1 in [0] * 3)` printed 0 where python3 prints False, with nothing on the Sim bus. That is a
// silent wrong answer in expression position, the worst state this tree can be in, and every case below is measured against
// python3 rather than assumed. A tuple or set literal followed by an operator, and a nested tuple item, stay on the loud path:
// accepting them would need tuple values, which this transpiler cannot build, and a scalar-only comparison would answer False
// for `(2, 3) in (1, (2, 3))` where python3 answers True.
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

/** The sentence an `in` test raises when its operand form is not modelled at all. */
const IN_NOTE = /an in test with this operand form .* is not modelled; its value is wrong/;

describe('a repetition as the right operand of in', () => {
  it('a list repeated is searched as a list', () => {
    expect(run("print('a')\nprint(1 in [0] * 3)\nprint('b')").out).toEqual(['a', 'False', 'b']); // python3: a, False, b
    expect(run("print('a')\nprint(0 in [0] * 3)\nprint('b')").out).toEqual(['a', 'True', 'b']); // python3: a, True, b
  });

  it('a name repeated is searched as a list', () => {
    expect(run("x = [7]\nprint('a')\nprint(7 in x * 2)\nprint('b')").out).toEqual(['a', 'True', 'b']); // python3: a, True, b
  });
});

describe('a concatenation as the right operand of in', () => {
  it('two lists concatenate, and the element is looked for in both', () => {
    expect(run("print('a')\nprint(2 in [1] + [2])\nprint('b')").out).toEqual(['a', 'True', 'b']); // python3: a, True, b
    expect(run("print('a')\nprint(3 in [1] + [2])\nprint('b')").out).toEqual(['a', 'False', 'b']); // python3: a, False, b
  });

  it('two texts concatenate, and the character is looked for in both', () => {
    expect(run('print(\'a\')\nprint("b" in "ab" + "c")\nprint(\'b\')').out).toEqual(['a', 'True', 'b']); // python3: a, True, b
    expect(run('print(\'a\')\nprint("d" in "ab" + "c")\nprint(\'b\')').out).toEqual(['a', 'False', 'b']); // python3: a, False, b
  });

  it('the old "0 was used" note is gone, because the list and text adds now have their value', () => {
    expect(run("print('a')\nprint(2 in [1] + [2])\nprint('b')").notes).toEqual([]);
    expect(run('print(\'a\')\nprint("b" in "ab" + "c")\nprint(\'b\')').notes).toEqual([]);
  });
});

describe('not in and a while header over an arithmetic operand', () => {
  it('not in is the negation', () => {
    expect(run("print('a')\nprint(1 not in [0] * 3)\nprint('b')").out).toEqual(['a', 'True', 'b']); // python3: a, True, b
  });

  it('a while header runs on the condition, not on the left operand', () => {
    const yes = run("print('a')\nwhile 0 in [0] * 3:\n    print('body')\n    break\nprint('b')");
    expect(yes.out).toEqual(['a', 'body', 'b']); // python3: a, body, b - 0 is in the repetition
    expect(yes.notes.join(' | ')).not.toMatch(IN_NOTE);
    const no = run("print('a')\nwhile 1 in [0] * 3:\n    print('body')\nprint('b')");
    expect(no.out).toEqual(['a', 'b']); // python3: a, b - 1 is not in the repetition
    expect(no.notes.join(' | ')).not.toMatch(IN_NOTE);
  });
});

describe('a membership test inside a bigger expression keeps its value', () => {
  it('a parenthesised test is a bool, and the bool is what the operator sees', () => {
    expect(run("print('a')\nprint((1 in [0]) * 3)\nprint('b')").out).toEqual(['a', '0', 'b']); // python3: a, 0, b (False * 3)
    expect(run("print('a')\nprint((1 in [1]) * 3)\nprint('b')").out).toEqual(['a', '3', 'b']); // python3: a, 3, b (True * 3)
  });
});

describe('the forms this cannot model stay loud rather than silently wrong', () => {
  it('a tuple literal followed by an operator is not split into __inseq with the operator outside', () => {
    const { out, notes } = run("print('a')\nprint(1 in (0, 1) * 2)\nprint('b')");
    expect(notes.join(' | ')).toMatch(IN_NOTE); // python3: True - the value here is wrong, but it says so
    expect(out[0]).toBe('a');
    expect(out[out.length - 1]).toBe('b'); // and the rest of the program still runs
  });

  it('a nested tuple item is still not modelled, and says so', () => {
    const { notes } = run("print('a')\nprint(2 in (1, (2, 3)))\nprint('b')");
    expect(notes.join(' | ')).toMatch(IN_NOTE); // python3: False - a scalar-only comparison would answer it by luck, a tuple one would not
    const { notes: n2 } = run("print('a')\nprint((2, 3) in (1, (2, 3)))\nprint('b')");
    expect(n2.join(' | ')).toMatch(IN_NOTE); // python3: True - this is why the item cannot be accepted without tuple values
  });
});
