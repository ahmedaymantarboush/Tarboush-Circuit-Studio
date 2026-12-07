// MicroPython: a slice, a nested list literal and a call are the last three right operands of `in` this rewrite cannot take.
// Today each one falls through to the raw path: in expression position the test prints its LEFT OPERAND with a notice, and in
// a while header the loop is skipped and the notice says so. Both are wrong values, and a branch on the first takes the wrong
// side. This file pins python3's answer for each form, on the printed line.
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

/** The sentence a while header raises for a form that is not modelled at all. */
const SKIP_NOTE = /an in test with this operand form .* is not modelled; the while loop was skipped/;

describe('a slice as the right operand of in', () => {
  it('a hit inside the slice is True', () => {
    expect(run('x = [1, 2, 3]\nprint(2 in x[0:2])').out).toEqual(['True']); // python3: True
  });

  it('an element outside the slice is False', () => {
    expect(run('x = [1, 2, 3]\nprint(4 in x[0:2])').out).toEqual(['False']); // python3: False
  });

  it('the slice bound decides it', () => {
    expect(run('x = [1, 2, 3]\nprint(3 in x[0:2])').out).toEqual(['False']); // python3: False
    expect(run('x = [1, 2, 3]\nprint(3 in x[1:])').out).toEqual(['True']); // python3: True
    expect(run('x = [1, 2, 3]\nprint(2 in x[:1])').out).toEqual(['False']); // python3: False
  });

  it('not in is the negation', () => {
    expect(run('x = [1, 2, 3]\nprint(3 not in x[0:2])').out).toEqual(['True']); // python3: True
  });

  it('a while header with a slice runs on its condition', () => {
    const { out, notes } = run("x = [1, 2]\nprint('a')\nwhile 1 in x[0:2]:\n    break\nprint('b')");
    expect(out).toEqual(['a', 'b']); // python3: a, b - 1 is in the slice, the body is a break
    expect(notes.join(' | ')).not.toMatch(SKIP_NOTE);
  });
});

describe('a nested list literal as the right operand of in', () => {
  it('a scalar is not in a list of lists', () => {
    expect(run('print(1 in [[1]])').out).toEqual(['False']); // python3: False
    expect(run('print(1 in [[1], [2]])').out).toEqual(['False']); // python3: False
  });

  it('a while header with a nested list runs on its condition', () => {
    const { out, notes } = run("print('a')\nwhile 1 in [[1]]:\n    print('body')\nprint('b')");
    expect(out).toEqual(['a', 'b']); // python3: a, b - the condition is False, so the body never runs
    expect(notes.join(' | ')).not.toMatch(SKIP_NOTE);
  });
});

describe('a call as the right operand of in', () => {
  it('a hit in the returned list is True', () => {
    expect(run('def f():\n    return [1, 2]\nprint(1 in f())').out).toEqual(['True']); // python3: True
  });

  it('a miss is False', () => {
    expect(run('def f():\n    return [1, 2]\nprint(3 in f())').out).toEqual(['False']); // python3: False
  });

  it('an empty list holds nothing', () => {
    expect(run('def f():\n    return []\nprint(1 in f())').out).toEqual(['False']); // python3: False
  });

  it('a while header with a call runs on its condition', () => {
    const { out, notes } = run("def f():\n    return [1]\nprint('a')\nwhile 1 in f():\n    break\nprint('b')");
    expect(out).toEqual(['a', 'b']); // python3: a, b
    expect(notes.join(' | ')).not.toMatch(SKIP_NOTE);
  });
});

describe('a tab before the subscript', () => {
  // python ignores a tab there too, exactly as it ignores a space: x<TAB>[0:2] is x[0:2]. These rows exist to decide whether
  // the tab half of the whitespace branch is load-bearing or dead, so they are written before the mutation that answers it.
  const T = String.fromCharCode(9);

  it('a slice read with a tab before the bracket answers', () => {
    expect(run(`x = [1, 2, 3]\nprint(x${T}[0:2])`).out).toEqual(['[1, 2]']); // python3: [1, 2]
    expect(run(`print(b"ab"${T}[1:2])`).out).toEqual(["b'b'"]); // python3: b'b'
  });

  it('an in test whose slice has a tab before the bracket answers', () => {
    expect(run(`x = [1, 2, 3]\nprint(1 in x${T}[0:2])`).out).toEqual(['True']); // python3: True
    expect(run(`x = [1, 2, 3]\nprint(1 in x${T}[0:1])`).out).toEqual(['True']); // python3: True
    expect(run(`x = [1, 2, 3]\nprint(2 in x${T}[0:1])`).out).toEqual(['False']); // python3: False
  });

  it('a tab and a space together are the same program', () => {
    expect(run(`x = [1, 2, 3]\nprint(1 in x${T} [0:2])`).out).toEqual(['True']); // python3: True
  });
});
