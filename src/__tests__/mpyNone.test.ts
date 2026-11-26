// MicroPython: is / is not, keywords inside strings, for-loop variable scope, range step, UnboundLocalError.
import { describe, expect, it } from 'vitest';
import { SimulationEngine } from '../simulation/simulationEngine';

function run(body: string) {
  const e = new SimulationEngine({ format: 'tarboush-project', version: 1, exportedAt: '', name: 'None check', activeBoardId: 'b',
    boards: [{ id: 'b', boardKind: 'esp32-s3', x: 0, y: 0, activeFileGroupId: 'g', languageMode: 'micropython', serialBaudRate: 115200, libraries: [] }],
    fileGroups: { g: [{ name: 'main.py', content: `from machine import Pin\nimport time\n${body}\n` }] }, components: [], wires: [] } as any);
  for (let i = 0; i < 4; i++) e.step(20);
  const out = ((Object.values(e.getSerialLogs() as Record<string, string>)[0] ?? '').split(/\r?\n/)).filter((l) => l !== '');
  const notices = (e.getProtocolEvents() as any[]).filter((x) => x.bus === 'Sim').map((x) => String(x.summary) + ' ' + String(x.detail ?? ''));
  return { out, notices };
}

describe('is / is not', () => {
  it('x is None runs only the right branch', () => {
    expect(run('r = None\nif r is None:\n    print(1)\nelse:\n    print(2)').out).toEqual(['1']);
    expect(run('r = 5\nif r is None:\n    print(1)\nelse:\n    print(2)').out).toEqual(['2']);
  });
  it('x is not None', () => {
    expect(run('r = 5\nif r is not None:\n    print(1)\nelse:\n    print(2)').out).toEqual(['1']);
    expect(run('r = None\nif r is not None:\n    print(1)\nelse:\n    print(2)').out).toEqual(['2']);
  });
  it('is between two numbers compares them', () => {
    expect(run('a = 3\nif a is 3:\n    print(1)\nelse:\n    print(2)').out).toEqual(['1']);
  });
});

describe('keywords inside strings', () => {
  it('None, True, and, or, not, is stay as written inside a string', () => {
    expect(run("print('None is nice')\nprint(\"True and False or not x\")").out).toEqual(['None is nice', 'True and False or not x']);
  });
  it('an escaped quote does not end the string early', () => {
    expect(run("print('it\\'s None')").out).toEqual(["it's None"]);
  });
  it('code after a string on the same line is still mapped', () => {
    expect(run("x = None\nif x is None: print('a is None')\n").out).toEqual(['a is None']);
    expect(run("x = 4\nif x is None: print('a')\nelse: print('b')\n").out).toEqual(['b']);
  });
});

describe('for loops', () => {
  it('the loop variable keeps its last value after the loop (Python 2)', () => {
    expect(run('for i in range(3):\n    pass\nprint(i)').out).toEqual(['2']);
  });
  it('changing the loop variable in the body does not change the iteration', () => {
    expect(run('for i in range(3):\n    i = 10\n    print(i)').out).toEqual(['10', '10', '10']);
  });
  it('range(a, b) and the step argument', () => {
    expect(run('for i in range(1, 7, 2):\n    print(i)').out).toEqual(['1', '3', '5']);
    expect(run('for i in range(5, 0, -2):\n    print(i)').out).toEqual(['5', '3', '1']);
  });
  it('a step that is not a plain number is named', () => {
    expect(run('s = 2\nfor i in range(0, 6, s):\n    pass').notices.join('|')).toMatch(/range\(\) with a step/);
  });
});

describe('one-line blocks', () => {
  it('if x: stmt / else: stmt on one line each run only the right branch', () => {
    expect(run("x = 4\nif x == 9: print('a')\nelse: print('b')").out).toEqual(['b']);
    expect(run("x = 9\nif x == 9: print('a')\nelse: print('b')").out).toEqual(['a']);
  });
  it('a colon inside a string or a dict-like bracket does not split the line', () => {
    expect(run("x = 1\nif x == 1: print('a:b')").out).toEqual(['a:b']);
  });
  it('a colon inside brackets (a lambda argument) is not the block colon', () => {
    expect(run("def call(f):\n    return 1\nif call(lambda t: 1) == 2: print('wrong')\nelse: print('ok')").out).toEqual(['ok']);
  });
  it('while c: stmt on one line loops', () => {
    expect(run('n = 0\nwhile n < 3: n += 1\nprint(n)').out).toEqual(['3']);
  });
});

describe('True/False printing', () => {
  it('a comparison or a True/False value in print is named (printed as 1/0)', () => {
    expect(run('print(3 > 2)').notices.join('|')).toMatch(/printed as 1 or 0/);
    expect(run('print(True)').notices.join('|')).toMatch(/printed as 1 or 0/);
    expect(run('x = None\nprint(x is not None)').notices.join('|')).toMatch(/printed as 1 or 0/);
  });
  it('a plain value, a string with comparison characters, and a shift raise no notice', () => {
    expect(run("print(5)\nprint('a < b and True')\nprint(1 << 2)")).toEqual({ out: ['5', 'a < b and True', '4'], notices: [] });
  });
});

describe('UnboundLocalError', () => {
  it('n += 1 in a def without global on a module name is named', () => {
    const r = run('n = 0\ndef f():\n    n += 1\n    return n\nprint(f())');
    expect(r.notices.join('|')).toMatch(/UnboundLocalError/);
  });
  it('with global n there is no notice and the module value changes', () => {
    expect(run('n = 0\ndef f():\n    global n\n    n += 1\nf()\nf()\nprint(n)')).toEqual({ out: ['2'], notices: [] });
  });
  it('a local that was assigned first can use += freely', () => {
    expect(run('n = 0\ndef f():\n    n = 5\n    n += 1\n    return n\nprint(f())\nprint(n)')).toEqual({ out: ['6', '0'], notices: [] });
  });
});
