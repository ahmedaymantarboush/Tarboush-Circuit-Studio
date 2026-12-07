// MicroPython: every operator that can follow the right operand of `in`, not only the four this rewrite can compute.
// `print(1 in [0] << 1)` printed 0 on 9d40c5fb with nothing on the Sim bus: the operand pattern took `[0]`, left `<< 1`
// outside and applied the operator to the membership ANSWER. python3 raises TypeError for all of these - a list cannot be
// shifted, bitwise-anded, xored, raised to a power, floor-divided, or repeated a float number of times - so the correct
// behaviour is loud, not a computed value, and that is what these tests pin: the operand stays unmodelled and the notice
// fires. `**` and `//` reach the rewrite as `$` and `@`, which is why the guard names those two tokens.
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

const IN_NOTE = /an in test with this operand form .* is not modelled; its value is wrong/;
const SKIP_NOTE = /an in test with this operand form .* is not modelled; the while loop was skipped/;

/** A loud line must still let the statements after it run: the note, then 'b' printed. */
function expectLoud(program: string) {
  const { out, notes } = run(program);
  expect(notes.join(' | ')).toMatch(IN_NOTE);
  expect(out[0]).toBe('a');
  expect(out[out.length - 1]).toBe('b');
}

describe('an operator the rewrite cannot compute is loud, never applied to the membership answer', () => {
  it('shift left and shift right', () => {
    expectLoud("print('a')\nprint(1 in [0] << 1)\nprint('b')"); // python3: TypeError
    expectLoud("print('a')\nprint(1 in [0] >> 1)\nprint('b')"); // python3: TypeError
  });

  it('bitwise and, or and xor', () => {
    expectLoud("print('a')\nprint(1 in [0] & 1)\nprint('b')"); // python3: TypeError
    expectLoud("print('a')\nprint(1 in [0] | 1)\nprint('b')"); // python3: TypeError
    expectLoud("print('a')\nprint(1 in [0] ^ 1)\nprint('b')"); // python3: TypeError
  });

  it('a power and a floor division, which arrive as $ and @', () => {
    expectLoud("print('a')\nprint(1 in [0] ** 2)\nprint('b')"); // python3: TypeError
    expectLoud("print('a')\nprint(1 in [0] // 1)\nprint('b')"); // python3: TypeError
  });

  it('a float repetition count, which python3 refuses', () => {
    expectLoud("print('a')\nprint(1 in [0] * 3.0)\nprint('b')"); // python3: TypeError: can't multiply sequence by non-int of type 'float'
    expectLoud("print('a')\nprint(1 in [0] * 3.5)\nprint('b')"); // python3: TypeError
  });

  it('a while header over one of them is skipped and says so, and the rest of the program runs', () => {
    const { out, notes } = run("print('a')\nwhile 1 in [0] << 1:\n    print('body')\nprint('b')");
    expect(notes.join(' | ')).toMatch(SKIP_NOTE); // python3: TypeError before the loop body could run
    expect(out).toEqual(['a', 'b']);
  });
});

describe('the operators this rewrite can compute keep their value', () => {
  it('an integer repetition, a list add, a text add, a plain list, a slice and a nested list are unchanged', () => {
    expect(run("print('a')\nprint(1 in [0] * 3)\nprint('b')").out).toEqual(['a', 'False', 'b']); // python3: a, False, b
    expect(run("print('a')\nprint(2 in [1] + [2])\nprint('b')").out).toEqual(['a', 'True', 'b']); // python3: a, True, b
    expect(run("print('a')\nprint('b' in 'ab' + 'c')\nprint('b')").out).toEqual(['a', 'True', 'b']); // python3: a, True, b
    expect(run("print('a')\nprint(2 in [1, 2])\nprint('b')").out).toEqual(['a', 'True', 'b']); // python3: a, True, b
    expect(run("x = [1, 2, 3]\nprint('a')\nprint(2 in x[0:2])\nprint('b')").out).toEqual(['a', 'True', 'b']); // python3: a, True, b
    expect(run("print('a')\nprint(1 in [[1]])\nprint('b')").out).toEqual(['a', 'False', 'b']); // python3: a, False, b
  });

  it('none of them raises a notice', () => {
    expect(run("print('a')\nprint(1 in [0] * 3)\nprint('b')").notes).toEqual([]);
    expect(run("print('a')\nprint(2 in [1] + [2])\nprint('b')").notes).toEqual([]);
    expect(run("x = [1, 2, 3]\nprint('a')\nprint(2 in x[0:2])\nprint('b')").notes).toEqual([]);
  });
});
