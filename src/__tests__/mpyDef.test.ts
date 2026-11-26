// MicroPython def and lambda: a def body runs only when the function is called (it used to run where it was defined, and calls were "not implemented").
import { describe, expect, it } from 'vitest';
import { SimulationEngine } from '../simulation/simulationEngine';

function run(body: string) {
  const e = new SimulationEngine({ format: 'tarboush-project', version: 1, exportedAt: '', name: 'Def check', activeBoardId: 'b',
    boards: [{ id: 'b', boardKind: 'esp32-s3', x: 0, y: 0, activeFileGroupId: 'g', languageMode: 'micropython', serialBaudRate: 115200, libraries: [] }],
    fileGroups: { g: [{ name: 'main.py', content: `from machine import Pin\nimport time\n${body}\n` }] }, components: [], wires: [] } as any);
  for (let i = 0; i < 4; i++) e.step(20);
  const out = ((Object.values(e.getSerialLogs() as Record<string, string>)[0] ?? '').split(/\r?\n/)).filter((l) => l !== '');
  const notices = (e.getProtocolEvents() as any[]).filter((x) => x.bus === 'Sim').map((x) => String(x.summary));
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
