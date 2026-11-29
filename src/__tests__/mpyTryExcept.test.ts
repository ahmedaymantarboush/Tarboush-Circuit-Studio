// MicroPython try / except / else / finally / raise. Expected output comes from python3 (str(e) of ZeroDivisionError and the int() ValueError differ in MicroPython and are not asserted).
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

const CASES: Array<[string, string, string[]]> = [
  ["basic", "try:\n    raise ValueError('bad')\nexcept ValueError:\n    print('caught')\nprint('after')", ["caught", "after"]],
  ["as_str", "try:\n    raise ValueError('boom', )\nexcept Exception as e:\n    print('got', str(e))\n    print(e)", ["got boom", "boom"]],
  ["class_noarg", "try:\n    raise KeyError\nexcept LookupError:\n    print('lookup')\ntry:\n    raise ValueError\nexcept ValueError as e:\n    print('[' + str(e) + ']')", ["lookup", "[]"]],
  ["tuple", "for k in range(3):\n    try:\n        if k == 0:\n            raise ValueError('a')\n        elif k == 1:\n            raise TypeError('b')\n        else:\n            raise IndexError('c')\n    except (ValueError, TypeError) as e:\n        print('vt', str(e))\n    except IndexError:\n        print('ix')", ["vt a", "vt b", "ix"]],
  ["order", "try:\n    raise ValueError('v')\nexcept TypeError:\n    print('wrong')\nexcept Exception as e:\n    print('right', str(e))", ["right v"]],
  ["else_finally", "def run(n):\n    try:\n        if n:\n            raise ValueError('x')\n        print('ok')\n    except ValueError:\n        print('err')\n    else:\n        print('else')\n    finally:\n        print('fin')\nrun(0)\nrun(1)", ["ok", "else", "fin", "err", "fin"]],
  ["nested", "try:\n    try:\n        raise ValueError('inner')\n    except TypeError:\n        print('no')\n    finally:\n        print('inner fin')\nexcept ValueError as e:\n    print('outer', str(e))", ["inner fin", "outer inner"]],
  ["reraise", "try:\n    try:\n        raise ValueError('first')\n    except ValueError:\n        print('inner')\n        raise\nexcept ValueError as e:\n    print('outer', str(e))", ["inner", "outer first"]],
  ["func_prop", "def a(n):\n    if n > 2:\n        raise ValueError('big ' + str(n))\n    return n\ndef b(n):\n    return a(n) + 1\nfor n in range(5):\n    try:\n        print(b(n))\n    except ValueError as e:\n        print('caught', str(e))", ["1", "2", "3", "caught big 3", "caught big 4"]],
  ["fin_return", "def f():\n    try:\n        return 1\n    finally:\n        print('cleanup')\nprint(f())\ndef g():\n    try:\n        raise ValueError('x')\n    finally:\n        return 5\nprint(g())", ["cleanup", "1", "5"]],
  ["fin_break", "for i in range(3):\n    try:\n        if i == 1:\n            break\n        print('body', i)\n    finally:\n        print('fin', i)\nprint('done')", ["body 0", "fin 0", "fin 1", "done"]],
  ["fin_continue", "for i in range(3):\n    try:\n        if i == 1:\n            continue\n        print('body', i)\n    finally:\n        print('fin', i)", ["body 0", "fin 0", "fin 1", "body 2", "fin 2"]],
  ["index", "l = [1, 2, 3]\ntry:\n    print(l[5])\nexcept IndexError as e:\n    print('IndexError', str(e))\ntry:\n    l[9] = 1\nexcept IndexError:\n    print('assign')\ns = 'abc'\ntry:\n    print(s[7])\nexcept IndexError as e:\n    print(str(e))", ["IndexError list index out of range", "assign", "string index out of range"]],
  ["zero", "try:\n    print(1 // 0)\nexcept ZeroDivisionError:\n    print('zde')\ntry:\n    print(5 % 0)\nexcept ArithmeticError:\n    print('arith')\nx = 0\ntry:\n    print(10 / x)\nexcept Exception:\n    print('any')", ["zde", "arith", "any"]],
  ["int_bad", "try:\n    n = int('abc')\n    print(n)\nexcept ValueError:\n    print('bad int')\nprint(int('12') + 1)", ["bad int", "13"]],
  ["loop_body_error_stops_rest", "vals = ['1', 'x', '3']\nfor v in vals:\n    try:\n        print(int(v) * 2)\n    except ValueError:\n        print('skip', v)", ["2", "skip x", "6"]],
  ["handler_raises", "try:\n    try:\n        raise ValueError('a')\n    except ValueError:\n        raise TypeError('b')\nexcept TypeError as e:\n    print('outer', str(e))", ["outer b"]],
  ["finally_reraise_passes", "def f():\n    try:\n        raise OSError('io')\n    finally:\n        print('f cleanup')\ntry:\n    f()\nexcept OSError as e:\n    print('main', str(e))", ["f cleanup", "main io"]],
  ["while_try", "n = 0\nwhile n < 5:\n    n += 1\n    try:\n        if n % 2 == 0:\n            raise ValueError(n)\n        print('odd', n)\n    except ValueError as e:\n        print('even', str(e))", ["odd 1", "even 2", "odd 3", "even 4", "odd 5"]],
  ["unmatched_then_outer", "try:\n    try:\n        raise KeyError('k')\n    except ValueError:\n        print('no')\nexcept Exception as e:\n    print('outer ok')", ["outer ok"]],
  ["two_args", "try:\n    raise ValueError('a', 2)\nexcept ValueError as e:\n    print(str(e))", ["('a', 2)"]],
  ["str_builtin", "print(str(5) + 'x')\nprint('a' + str(7))\nprint(str('q'))\nprint(str(True), str(None), str([1, 2]))\nprint(str(False), str(1 == 2), str(3 > 2))", ["5x", "a7", "q", "True None [1, 2]", "False False True"]],
  ["sleep_in_try", "import time\nn = 0\nwhile n < 3:\n    try:\n        n += 1\n        time.sleep(0.001)\n        if n == 2:\n            raise ValueError('two')\n        print('n', n)\n    except ValueError as e:\n        print('caught', str(e))", ["n 1", "caught two", "n 3"]],
  ["bare_except", "try:\n    raise RuntimeError('r')\nexcept:\n    print('bare')", ["bare"]],
  ["fin_after_handled", "try:\n    raise ValueError('a')\nexcept ValueError:\n    print('h')\nfinally:\n    print('f')\nprint('next')", ["h", "f", "next"]],
  ["exc_in_handler_fin", "def f():\n    try:\n        try:\n            raise ValueError('a')\n        finally:\n            print('inner fin')\n    except ValueError as e:\n        return 'caught ' + str(e)\nprint(f())", ["inner fin", "caught a"]],
  ["raise_instance_var", "e = ValueError('kept')\ntry:\n    raise e\nexcept ValueError as x:\n    print(str(x), x is e)", ["kept True"]],
  ["var_after", "try:\n    x = 10\n    y = x // 0\nexcept ZeroDivisionError:\n    y = -1\nprint(x, y)", ["10 -1"]],
];
describe('try / except / raise match python3', () => {
  for (const [name, src, want] of CASES) it(name, () => { const r = run(src); expect({ out: r.out, notices: r.notices.filter((x) => !/never raises \w+ by itself/.test(x)) }).toEqual({ out: want, notices: [] }); }); // a handler for TypeError, KeyError ... carries the named 'never raises' note
});
describe('what is not modelled stays loud', () => {
  it('raise outside a try says so and continues', () => {
    const r = run("print(1)\nraise ValueError('x')\nprint(2)");
    expect(r.out).toEqual(['1', '2']);
    expect(r.notices.join('|')).toMatch(/raise outside a try block/);
  });
  it('an exception class that is not built in never matches and is named', () => {
    const r = run("try:\n    raise ValueError('x')\nexcept MyError:\n    print('no')\nexcept ValueError:\n    print('yes')");
    expect(r.out).toEqual(['yes']);
    expect(r.notices.join('|')).toMatch(/MyError is not modelled/);
  });
  it('an uncaught exception inside a try without a matching handler stops the program and says so', () => {
    const r = run("try:\n    raise ValueError('x')\nexcept TypeError:\n    print('no')\nprint('after')");
    expect(r.out).toEqual([]);
    expect(r.notices.join('|')).toMatch(/uncaught ValueError: x/);
  });
  it('outside a try an index error stays a loud note and the program continues', () => {
    const r = run("l = [1]\nprint(l[4])\nprint('next')");
    expect(r.out).toEqual(['0', 'next']);
    expect(r.notices.join('|')).toMatch(/list index/);
  });
});
describe('sleep and re-raise inside functions called from expressions', () => {
  it('a function that sleeps and is called from an expression is named, never silently wrong', () => {
    for (const src of ["def f():\n    try:\n        x = 1\n        return x\n    finally:\n        time.sleep(0.01)\nprint(f())", "def f():\n    try:\n        time.sleep(0.01)\n        return 1\n    finally:\n        print('f')\nprint(f())", "def f():\n    try:\n        time.sleep(0.01)\n        return 1\n    except Exception:\n        return 2\n    finally:\n        print('f')\nprint(f())",  "def f():\n    time.sleep(0.01)\n    raise ValueError('w')\ntry:\n    f()\nexcept ValueError:\n    print('caught')\nprint('end')", "def f():\n    time.sleep(0.01)\n    return 4\nprint(f())"]) expect(run(src).notices.join('|')).toMatch(/cannot pause the program/);
  });
  it('a bare raise inside a handler in a function called from an expression re-raises that exception', () => {
    expect(run("def f():\n    try:\n        raise ValueError('in')\n    except ValueError:\n        raise\ntry:\n    f()\nexcept ValueError as e:\n    print('caught', str(e))")).toEqual({ out: ['caught in'], notices: [] });
  });
  it('a finally that returns replaces the sleep that was cut short, with the value python gives', () => {
    expect(run("def f():\n    try:\n        time.sleep(0.01)\n    finally:\n        print('f')\n        return 3\nprint(f())").out).toEqual(['f', '3']);
  });
  it('text is never equal to a number', () => {
    expect(run("print(str(3) == 3)\nprint(3 == str(3))\nprint(str(3) != 3)\nprint(str(3) == '3')\nprint(3 == 3)").out).toEqual(['False', 'False', 'True', 'True', 'True']);
  });
  it('a handler for an error the simulator never raises by itself is named, at the try and inside a function', () => {
    for (const src of ["try:\n    print(undefined_name)\nexcept NameError:\n    print('caught')", "def f():\n    try:\n        print(1)\n    except (KeyError, ValueError):\n        print(2)\nf()"]) expect(run(src).notices.join('|')).toMatch(/never raises (NameError|KeyError)/);
    expect(run("try:\n    print(1)\nexcept ValueError:\n    print(2)").notices).toEqual([]);
  });
  it('reading an attribute of an exception is named', () => {
    const r = run("try:\n    raise ValueError('x')\nexcept ValueError as e:\n    print(e.args)");
    expect(r.notices.join('|')).toMatch(/reading e\.args of an exception is not modelled/);
  });
});
