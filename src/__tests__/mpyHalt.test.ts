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

// A value the simulator cannot compute (an unmodelled call or operator, always named loudly) is a fallback 0. python3 runs every program below to the end, so
// the program must go on with a notice, never stop on an AssertionError or ZeroDivisionError that the fallback caused.
describe('a fallback value never turns into a halt', () => {
  const ASSERTS = ["isinstance(5, int)", "callable(print)", "hasattr(print, 'x')", "math.hypot(3, 4) == 5", "'%d' % 5 == '5'"];
  for (const a of ASSERTS) it(`assert ${a} goes on`, () => {
    const r = run(`import math\nassert ${a}\nprint('after')`);
    expect(r.out).toEqual(['after']);
    expect(r.notices.some((x) => /not judged|not implemented|could not run|tuple/.test(x))).toBe(true);
  });
  // a tuple literal is a value since the literal slice, so these three asserts are judged true in both and nothing is flagged
  for (const a of ['(1, 2)', 'divmod(7, 2) == (3, 1)', '(lambda: (1, 2))() == (1, 2)']) it(`assert ${a} is judged now, so it goes on with no notice`, () => {
    const r = run(`assert ${a}\nprint('after')`);
    expect(r.out).toEqual(['after']);
    expect(r.notices.join('|')).not.toMatch(/not judged|not implemented|could not run|did not model this fully|tuple/);
  });
  // a tuple on the right of in is modelled since the tuple/dict operand fix, so this one is not a fallback value any more
  // and nothing is flagged: python3 passes assert 1 in (0, 1), so the program goes on in both.
  it('assert 1 in (0, 1) is judged now, so it goes on with no notice', () => {
    const r = run("assert 1 in (0, 1)\nprint('after')");
    expect(r.out).toEqual(['after']);
    expect(r.notices.join('|')).not.toMatch(/not judged|not implemented|could not run|did not model this fully|tuple/);
  });
  // range() is a value now, so these three shapes compute python3's answer instead of resting on a fallback: the asserts are
  // judged true and 7 % 3 is 1, so the program goes on with no notice at all.
  for (const a of ["list(range(3)) == [0, 1, 2]", "range(3)[1] == 1"]) it(`assert ${a} is judged now, so it goes on with no notice`, () => {
    const r = run(`assert ${a}\nprint('after')`);
    expect(r.out).toEqual(['after']);
    expect(r.notices.join('|')).not.toMatch(/not judged|not implemented|could not run|did not model this fully|tuple/);
  });
  it('print(7 % len(list(range(3)))) computes 1 now, so it goes on with no notice', () => {
    const r = run("print(7 % len(list(range(3))))\nprint('after')");
    expect(r.out).toEqual(['1', 'after']);
    expect(r.notices.join('|')).not.toMatch(/could not compute|not implemented|could not run|did not model this fully/);
  });
  // 10 / math.floor(2.5) is 5.0, a whole-number float: the value is right and only the way it is shown differs, so it is not a
  // fallback value and does not belong in DIVS. Pinned here as a value-right case instead of widening the DIVS regex to accept it.
  it('print(10 / math.floor(2.5)) is a value-right note, not a fallback value', () => {
    const r = run("import math\nprint(10 / math.floor(2.5))\nprint('after')");
    expect(r.out[r.out.length - 1]).toBe('after');
    expect(r.out.join('|')).not.toMatch(/Traceback|ZeroDivision/);
    expect(r.notices.join('|')).toMatch(/the value itself is right|the value is right, the way it is shown differs/);
  });
  // these six used to be fallback values; the builtins they call compute the python3 value now, so they are value-right cases
  // and must print no fallback notice at all - the pin that they cannot silently go back to a 0
  const COMPUTED = ["ord('a') == 97", "chr(97) == 'a'", "sum([1, 2]) == 3", "all([1, 1])", "any([0, 1])", "hex(255) == '0xff'", "sorted([2, 1]) == [1, 2]"];
  for (const a of COMPUTED) it(`assert ${a} is computed now, with no fallback notice`, () => {
    const r = run(`assert ${a}\nprint('after')`);
    expect(r.out).toEqual(['after']);
    expect(r.notices.join('|')).not.toMatch(/not judged|not implemented|could not run|tuple/);
  });
  it('the two computed divisors print the python3 quotient, not a fallback 0', () => {
    expect(run("print(10 // sum([1, 2]))\nprint('after')").out).toEqual(['3', 'after']);
    expect(run("print(10 / ord('a'))\nprint('after')").out).toEqual(['0.10309278350515463', 'after']);
    expect(run("l = [1, 2]\nprint(10 // len(sorted(l)))\nprint('after')").out).toEqual(['5', 'after']);
  });
  // the two statement shapes that used to leave a fallback behind: the value is now python3's, and nothing is flagged
  it('x = sorted([2, 1]) then assert x[0] == 1 runs to the end, quiet', () => {
    const r = run("x = sorted([2, 1])\nassert x[0] == 1\nprint('ok')");
    expect(r.out).toEqual(['ok']);
    expect(r.notices.join('|')).not.toMatch(/not judged|not implemented|could not run|did not model this fully/);
  });
  it('l = [1, 2] then n = len(sorted(l)) then print(10 // n) prints 5, quiet', () => {
    const r = run("l = [1, 2]\nn = len(sorted(l))\nprint(10 // n)\nprint('ok')");
    expect(r.out).toEqual(['5', 'ok']);
    expect(r.notices.join('|')).not.toMatch(/not judged|not implemented|could not run|did not model this fully/);
  });
  it('a computed zero divisor and a computed false assert still halt', () => {
    expect(run("d = 0\nprint(5 // d)\nprint('after')").out.join('|')).toMatch(/ZeroDivisionError/);
    expect(run("assert 1 + 1 == 3\nprint('after')").out.join('|')).toMatch(/AssertionError/);
    expect(run("print(5 // (len([1]) - 1))\nprint('after')").out.join('|')).toMatch(/ZeroDivisionError/);
  });
  // the fallback 0 can travel through a variable into a later statement: once the run has named anything it could not compute, no later error is judged real
  const LATER = [
    "assert len([1]) in (1, 2)\nprint('ok')", // a tuple on the right of in is not modelled (named); a call on the left is now computed
    "x = 1\nassert x if x else 1\nprint('ok')",
    "assert 5 if False else 1\nprint('ok')",
    "assert 5 if False else 1, 'm'\nprint('ok')",
    "x = 0\ny = 0\nassert y if x else 1\nprint('ok')",
    "assert {'a': 1} == {'a': 1}\nprint('ok')",
    "assert {} == {}\nprint('ok')",
    "assert {'a': 1}['a'] == 1\nprint('ok')",
    "assert {'a': 1} != {'a': 2}\nprint('ok')",
  ];
  for (const src of LATER) it(`${src.split('\n').slice(0, -1).join('; ')} runs to the end`, () => {
    const r = run(src);
    expect(r.out.filter((l) => l === 'ok')).toEqual(['ok']);
    expect(r.out.join('|')).not.toMatch(/Traceback/);
    expect(r.notices.length).toBeGreaterThan(0);
  });
  it('a value the simulator could not compute is never judged: an assert on it is skipped, an unrelated one still halts', () => {
    expect(run("x = PB11\nassert x == 2\nprint('after')").out).toEqual(['after']);
    expect(run("x = PB11\nassert 1 == 2\nprint('after')").out.join('|')).toMatch(/AssertionError/);
  });
  it('an except-clause note alone does not, so a real error after it still halts', () => {
    expect(run("try:\n    print(1)\nexcept KeyError:\n    print(2)\nassert 1 == 2").out.join('|')).toMatch(/AssertionError/);
  });
  it('a clean program halts on a real error', () => {
    expect(run("d = 0\nprint(5 // d)").out.join('|')).toMatch(/ZeroDivisionError/);
  });
  it('a raise of a program-defined exception class is skipped with a notice, not a TypeError', () => {
    const r = run("class E(Exception):\n    def __init__(self, m):\n        self.m = m\nprint('a')\nraise E('x')\nprint('b')");
    expect(r.out).toEqual(['a', 'b']);
    expect(r.notices.length).toBeGreaterThan(0);
  });
  it('python precedence: & | ^ bind tighter than comparisons', () => {
    // python3: True True True True
    expect(run("print(5 & 3 == 1)\nprint(1 | 2 == 3)\nprint(1 == 1 & 1)\nprint(2 < 3 & 3)").out).toEqual(['True', 'True', 'True', 'True']);
    expect(run("assert 5 & 3 == 1\nprint('after')").out).toEqual(['after']);
  });
  it('raising a value that is not an exception is a TypeError stop', () => {
    const r = run("print('a')\nraise 5\nprint('b')");
    expect(r.out).toEqual(['a', 'Traceback (most recent call last):', 'TypeError: exceptions must derive from BaseException']);
  });
  it('calling the value of an expression is a loud note, not a silent 0', () => {
    const r = run("l = [len]\nprint(l[0]('ab'))\nprint('z')");
    expect(r.notices.join('|')).toMatch(/calling the value of an expression/);
    expect(r.out).toEqual(['0', 'z']);
  });
  it('the C++ precedence of & | vs == is kept (differs from python)', () => {
    const e = new SimulationEngine({ format: 'tarboush-project', version: 1, exportedAt: '', name: 'c', activeBoardId: 'b',
      boards: [{ id: 'b', boardKind: 'esp32-s3', x: 0, y: 0, activeFileGroupId: 'g', languageMode: 'cpp', serialBaudRate: 115200, libraries: [] }],
      fileGroups: { g: [{ name: 'main.ino', content: 'void setup(){Serial.begin(115200);Serial.println(5 & 3 == 1);Serial.println(1 | 2 == 3);}\nvoid loop(){}' }] }, components: [], wires: [] } as any);
    for (let k = 0; k < 4; k++) e.step(20);
    expect(((Object.values(e.getSerialLogs() as Record<string, string>)[0] ?? '').split(/\r?\n/)).filter((l) => l !== '')).toEqual(['0', '1']);
  });
});
