// MicroPython: an `in` test whose right operand is a call to range(...) used to return its left operand instead of testing
// membership, so print(1 in range(1)) printed 1 where python3 prints False and an if built on it took the wrong branch.
// range() has no value of its own in this transpiler (a range call in expression position is not modelled), so the test
// is rewritten to __inr(x, start, stop, step) and the membership is computed from the three numbers.
// Expected values are from python3. Accuracy label: generic-model. Windows, macOS and real hardware: UNVERIFIED.
import { describe, expect, it } from 'vitest';
import { SimulationEngine } from '../simulation/simulationEngine';

function run(body: string) {
  const e = new SimulationEngine({ format: 'tarboush-project', version: 1, exportedAt: '', name: 't', activeBoardId: 'b',
    boards: [{ id: 'b', boardKind: 'esp32-s3', x: 0, y: 0, activeFileGroupId: 'g', languageMode: 'micropython', serialBaudRate: 115200, libraries: [] }],
    fileGroups: { g: [{ name: 'main.py', content: `${body}\n` }] }, components: [], wires: [] } as any);
  for (let i = 0; i < 8; i++) e.step(20);
  const out = ((e.getSerialLogs().b ?? '') as string).split(/\r?\n/).filter((l) => l !== '');
  return { out };
}

/** The printed line, not truthiness: a truthiness assertion passes for 2 in range(0, 10, 2) while the operand returns itself. */
const P = (src: string, want: string) => expect(run(`print(${src})`).out).toEqual([want]);

describe('an in test with a range operand tests membership', () => {
  it('one argument: range(stop)', () => {
    P('1 in range(1)', 'False');
    P('1 in range(2)', 'True');
    P('0 in range(1)', 'True');
    P('2 in range(2)', 'False');
    P('0 in range(0)', 'False');
  });

  it('two arguments: range(start, stop)', () => {
    P('3 in range(1, 5)', 'True');
    P('5 in range(1, 5)', 'False');
    P('1 in range(1, 5)', 'True');
    P('3 in range(1, 3)', 'False');
    P('0 in range(1, 5)', 'False');
  });

  it('three arguments: range(start, stop, step)', () => {
    P('2 in range(0, 10, 2)', 'True');
    P('1 in range(0, 10, 2)', 'False');
    P('9 in range(0, 10, 3)', 'True');
    P('5 in range(0, 10, 3)', 'False');
  });

  it('a negative step counts down', () => {
    P('4 in range(10, 0, -2)', 'True');
    P('5 in range(10, 0, -2)', 'False');
    P('10 in range(10, 0, -2)', 'True');
    P('0 in range(10, 0, -2)', 'False');
  });

  it('not in is the negation', () => {
    P('1 not in range(1)', 'True');
    P('1 not in range(2)', 'False');
    P('5 not in range(0, 10, 2)', 'True');
  });

  it('operands can be names', () => {
    expect(run("n = 2\nprint(n in range(3))\nprint(n in range(0, 10, 2))\na = 0\nb = 5\nprint(3 in range(a, b))").out)
      .toEqual(['True', 'True', 'True']);
  });

  it('an if takes the branch python3 takes', () => {
    expect(run("if 1 in range(1):\n    print('y')\nelse:\n    print('n')").out).toEqual(['n']);
    expect(run("if 1 in range(2):\n    print('y')\nelse:\n    print('n')").out).toEqual(['y']);
  });

  it('an elif is not reached when the if condition is true', () => {
    expect(run("if 1 in range(2):\n    print('y')\nelif 2 in range(0):\n    print('z')").out).toEqual(['y']);
    expect(run("if 1 in range(1):\n    print('y')\nelif 2 in range(3):\n    print('z')").out).toEqual(['z']);
  });

  it('a while header with a range operand does not run the body', () => {
    expect(run("print('a')\nwhile 1 in range(1):\n    print('x')\nprint('b')").out).toEqual(['a', 'b']);
  });

  it('a for loop over range still counts', () => {
    expect(run("for i in range(3):\n    print(i)").out).toEqual(['0', '1', '2']);
  });
});
