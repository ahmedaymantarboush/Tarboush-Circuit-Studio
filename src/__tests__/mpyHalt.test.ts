// MicroPython: an exception nothing catches stops the program with a traceback on the serial console. Output before the error comes from python3 (which exits with a traceback too). The File/line frames of the traceback are not reproduced and the message texts for ZeroDivisionError, int() and the list-assignment IndexError are recalled from MicroPython (UNVERIFIED), so they are checked against what the simulator prints, not against python3.
import { describe, expect, it } from 'vitest';
import { SimulationEngine } from '../simulation/simulationEngine';

function run(body: string) {
  const e = new SimulationEngine({ format: 'tarboush-project', version: 1, exportedAt: '', name: 'try', activeBoardId: 'b',
    boards: [{ id: 'b', boardKind: 'esp32-s3', x: 0, y: 0, activeFileGroupId: 'g', languageMode: 'micropython', serialBaudRate: 115200, libraries: [] }],
    fileGroups: { g: [{ name: 'main.py', content: `from machine import Pin\nimport time\n${body}\n` }] }, components: [], wires: [] } as any);
  for (let i = 0; i < 4; i++) e.step(20);
  const out = ((Object.values(e.getSerialLogs() as Record<string, string>)[0] ?? '').split(/\r?\n/)).filter((l) => l !== '');
  const notices = (e.getProtocolEvents() as any[]).filter((x) => x.bus === 'Sim').map((x) => String(x.summary) + ' ' + String(x.detail ?? ''));
  return { out, notices };
}

const CASES: Array<[string, string, string[], string]> = [
  ["raise outside any try", "print(1)\nraise ValueError('x')\nprint(2)", ["1"], "ValueError: x"],
  ["index error", "l = [1]\nprint('a')\nprint(l[4])\nprint('b')", ["a"], "IndexError: list index out of range"],
  ["list write index error", "l = [1]\nl[3] = 2\nprint('b')", [], "IndexError: list assignment index out of range"],
  ["text index", "s = 'ab'\nprint(s[5])\nprint('b')", [], "IndexError: string index out of range"],
  ["division by zero", "x = 0\nprint('a')\nprint(5 // x)\nprint('b')", ["a"], "ZeroDivisionError: divide by zero"],
  ["bad int", "print(int('12'))\nprint(int('abc'))\nprint('b')", ["12"], "ValueError: invalid syntax for integer with base 10"],
  ["assert with message", "x = 3\nprint('a')\nassert x > 5, 'small'\nprint('b')", ["a"], "AssertionError: small"],
  ["assert without message", "print('a')\nassert 1 == 2\nprint('b')", ["a"], "AssertionError: "],
  ["raise in a function", "def f(n):\n    if n > 1:\n        raise RuntimeError('deep ' + str(n))\n    return n\nprint(f(1))\nprint(f(2))\nprint('b')", ["1"], "RuntimeError: deep 2"],
  ["raise a class", "print('a')\nraise KeyError\nprint('b')", ["a"], "KeyError: "],
  ["loop stops at the error", "n = 0\nwhile True:\n    n += 1\n    print(n)\n    if n == 3:\n        raise ValueError('three')", ["1", "2", "3"], "ValueError: three"],
  ["bare raise with nothing to re-raise", "print('a')\nraise\nprint('b')", ["a"], "RuntimeError: no active exception to reraise"],
  ["error inside finally-less try that does not match", "try:\n    print('a')\n    raise ValueError('v')\nexcept TypeError:\n    print('no')\nprint('b')", ["a"], "ValueError: v"],
  ["handler re-raises", "try:\n    raise ValueError('v')\nexcept ValueError:\n    print('h')\n    raise\nprint('b')", ["h"], "ValueError: v"],
  ["finally runs before the stop", "try:\n    raise ValueError('v')\nfinally:\n    print('fin')\nprint('b')", ["fin"], "ValueError: v"],
];
describe('an uncaught exception stops the program', () => {
  for (const [name, src, before, last] of CASES) it(name, () => {
    const r = run(src);
    expect(r.out).toEqual([...before, 'Traceback (most recent call last):', last.trimEnd() === last ? last : last.trimEnd() + ' ']);
    expect(r.notices.join('|')).toMatch(/stopped: uncaught /);
  });
  it('a caught exception does not stop anything and prints no traceback', () => {
    const r = run("try:\n    raise ValueError('x')\nexcept ValueError:\n    print('ok')\nprint('after')");
    expect(r).toEqual({ out: ['ok', 'after'], notices: [] });
  });
});

describe('handlers for errors the simulator never raises, and str() of a number', () => {
  it('a handler for TypeError alone is named', () => {
    expect(run("try:\n    print(1)\nexcept TypeError:\n    print(2)").notices.join('|')).toMatch(/never raises TypeError by itself/);
  });
  it('a handler for OSError is named, and one for ValueError is not', () => {
    expect(run("try:\n    print(1)\nexcept OSError:\n    print(2)").notices.join('|')).toMatch(/never raises OSError by itself/);
    expect(run("try:\n    print(1)\nexcept ValueError:\n    print(2)").notices.join('|')).not.toMatch(/never raises/);
  });
  it('str() of a number gives its text', () => {
    // python3: 3x -12 7 text:5
    expect(run("print(str(3) + 'x')\nprint(str(-12))\nprint(str(3 + 4))\nprint('text:' + str(5))").out).toEqual(['3x', '-12', '7', 'text:5']);
  });
});
