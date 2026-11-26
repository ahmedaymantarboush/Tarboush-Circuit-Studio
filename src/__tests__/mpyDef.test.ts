// MicroPython def and lambda: a def body runs only when the function is called (it used to run where it was defined, and calls were "not implemented").
import { describe, expect, it } from 'vitest';
import { SimulationEngine } from '../simulation/simulationEngine';

function run(body: string) {
  const e = new SimulationEngine({ format: 'tarboush-project', version: 1, exportedAt: '', name: 'Def check', activeBoardId: 'b',
    boards: [{ id: 'b', boardKind: 'esp32-s3', x: 0, y: 0, activeFileGroupId: 'g', languageMode: 'micropython', serialBaudRate: 115200, libraries: [] }],
    fileGroups: { g: [{ name: 'main.py', content: `from machine import Pin\nimport time\n${body}\n` }] }, components: [], wires: [] } as any);
  for (let i = 0; i < 4; i++) e.step(20);
  const out = ((Object.values(e.getSerialLogs() as Record<string, string>)[0] ?? '').split(/\r?\n/)).filter((l) => l !== '');
  const notices = (e.getProtocolEvents() as any[]).filter((x) => x.bus === 'Sim').map((x) => String(x.summary) + ' ' + String(x.detail ?? ''));
  return { out, notices };
}

describe('MicroPython def', () => {
  it('a def body does not run where it is defined', () => {
    expect(run('def cb(p):\n    print(7)\nprint(5)')).toEqual({ out: ['5'], notices: [] });
  });
  it('a call runs the body, once per call', () => {
    expect(run('def cb(p):\n    print(7)\nprint(5)\ncb(1)\ncb(2)')).toEqual({ out: ['5', '7', '7'], notices: [] });
  });
  it('return gives the value back', () => {
    expect(run('def add(a, b):\n    return a + b\nprint(add(2, 3))\nx = add(4, 5)\nprint(x)').out).toEqual(['5', '9']);
  });
  it('return inside an if picks the right branch', () => {
    expect(run('def f(x):\n    if x > 1:\n        return 10\n    return 20\nprint(f(2))\nprint(f(0))').out).toEqual(['10', '20']);
  });
  it('a default argument is used when omitted', () => {
    expect(run('def f(a, b=5):\n    print(a + b)\nf(1)\nf(1, 2)').out).toEqual(['6', '3']);
  });
  it('global statements change the module variable', () => {
    expect(run('n = 0\ndef inc():\n    global n\n    n += 1\ninc()\ninc()\nprint(n)').out).toEqual(['2']);
  });
  it('a float return keeps its decimals', () => {
    expect(run('def g():\n    return 1.5\nprint(g())').out).toEqual(['1.5']);
  });
  it('a return annotation is accepted', () => {
    expect(run('def g(a) -> int:\n    return a * 3\nprint(g(4))').out).toEqual(['12']);
  });
  it('a function defined after code that calls it in a loop still runs from the loop', () => {
    expect(run('def hi():\n    print(1)\nwhile True:\n    hi()\n    time.sleep_ms(10)').out.slice(0, 2)).toEqual(['1', '1']);
  });
  it('a def with its own while-free body and an inner if/else', () => {
    expect(run('def sign(x):\n    if x > 0:\n        return 1\n    else:\n        return 0\nprint(sign(3))\nprint(sign(-3))').out).toEqual(['1', '0']);
  });
  it('a def assigning a module name without global makes a local (Python prints 9 then 5)', () => {
    expect(run('x = 5\ndef g():\n    x = 9\n    return x\nprint(g())\nprint(x)').out).toEqual(['9', '5']);
  });
  it('global makes the assignment reach the module variable', () => {
    expect(run('x = 5\ndef g():\n    global x\n    x = 9\ng()\nprint(x)').out).toEqual(['9']);
  });
  it('locals are per call, so a recursive function keeps its own (fib(7) is 13)', () => {
    expect(run('def fib(n):\n    if n < 2:\n        return n\n    a = fib(n - 1)\n    b = fib(n - 2)\n    return a + b\nprint(fib(7))').out).toEqual(['13']);
  });
  it('a def-local name read at module level is named as a NameError', () => {
    const r = run('def g():\n    y = 3\ng()\nprint(y)');
    expect(r.notices.join('|')).toMatch(/y is a local of a function/);
  });
  it('a module variable with the same name as a loop variable in a def raises no false notice', () => {
    expect(run('def g():\n    for i in range(2):\n        k = i\nfor i in range(2):\n    print(i)')).toEqual({ out: ['0', '1'], notices: [] });
  });
  it('the last def of a name wins, with a notice', () => {
    const r = run('def a():\n    print(1)\ndef a():\n    print(2)\na()');
    expect(r.out).toEqual(['2']);
    expect(r.notices.join('|')).toMatch(/a is defined more than once/);
  });
  it('a lambda inside a def is a real function (Python prints 8)', () => {
    expect(run('def mk():\n    f = lambda v: v + 1\n    return f(7)\nprint(mk())').out).toEqual(['8']);
  });
  it('a lambda that uses a local of its def is named as unsupported', () => {
    const r = run('def mk(n):\n    f = lambda v: v + n\n    return f(7)\nprint(mk(2))');
    expect(r.notices.join('|')).toMatch(/lambda uses n from the function around it/);
  });
  it('a list literal is named as unsupported instead of reading 0', () => {
    expect(run('d = [1, 2, 3]\nf = lambda i: d[i]\nprint(f(1))').notices.join('|')).toMatch(/list literals are not modelled/);
  });
  it('an index into a string that looks like a list is not a list literal', () => {
    expect(run('def g(s):\n    msg = "a[0]"\n    print(msg)\ng(1)')).toEqual({ out: ['a[0]'], notices: [] });
  });
  it('a function with no return, and a bare return, give None', () => {
    expect(run('def f():\n    pass\nprint(f())').out).toEqual(['None']);
    expect(run('def f():\n    return\nprint(f())').out).toEqual(['None']);
    expect(run('def f(a):\n    if a:\n        return 1\nprint(f(0))').out).toEqual(['None']);
  });
  it('None prints as None and compares with is None / == None', () => {
    expect(run('x = None\nprint(x)').out).toEqual(['None']);
    expect(run('x = None\nif x == None:\n    print(2)').out).toEqual(['2']);
  });
  it('a lambda that uses an assigned local (not a parameter) of its def is named as unsupported', () => {
    expect(run('def mk():\n    n = 2\n    f = lambda v: v + n\n    return f(7)\nprint(mk())').notices.join('|')).toMatch(/lambda uses n from the function around it/);
  });
  it('a module for-loop variable that is also assigned inside a def raises no NameError notice', () => {
    expect(run('def g():\n    i = 5\n    return i\nfor i in range(2):\n    print(i)')).toEqual({ out: ['0', '1'], notices: [] });
  });
  it('a redefinition with a float return keeps the last definition type', () => {
    expect(run('def a():\n    return 1\ndef a():\n    return 2.5\nprint(a())').out).toEqual(['2.5']);
  });
});

describe('MicroPython lambda', () => {
  it('f = lambda is callable and returns its expression', () => {
    expect(run('f = lambda x: x * 2\nprint(f(4))')).toEqual({ out: ['8'], notices: [] });
  });
  it('a lambda with two parameters', () => {
    expect(run('add = lambda a, b: a + b\nprint(add(2, 5))').out).toEqual(['7']);
  });
  it('a lambda passed as an argument is not run when it is created', () => {
    expect(run('def call(f):\n    print(1)\ncall(lambda t: print(8))\nprint(5)').out).toEqual(['1', '5']);
  });
  it('a lambda argument ends at its comma, so the next argument still arrives', () => {
    expect(run('def call(f, n):\n    print(n)\ncall(lambda t: t + 1, 5)').out).toEqual(['5']);
  });
});
