// MicroPython: def parameters take any value as it is. A float is not cut to an int, None stays None, one-character text stays text.
// Values are from python3. A whole-number float result still prints without ".0" (documented limit, noted loudly).
import { describe, expect, it } from 'vitest';
import { SimulationEngine } from '../simulation/simulationEngine';

function run(body: string) {
  const e = new SimulationEngine({ format: 'tarboush-project', version: 1, exportedAt: '', name: 't', activeBoardId: 'b',
    boards: [{ id: 'b', boardKind: 'esp32-s3', x: 0, y: 0, activeFileGroupId: 'g', languageMode: 'micropython', serialBaudRate: 115200, libraries: [] }],
    fileGroups: { g: [{ name: 'main.py', content: `${body}\n` }] }, components: [], wires: [] } as any);
  for (let i = 0; i < 4; i++) e.step(20);
  const out = ((Object.values(e.getSerialLogs() as Record<string, string>)[0] ?? '').split(/\r?\n/)).filter((l) => l !== '');
  const notices = (e.getProtocolEvents() as any[]).filter((x) => x.bus === 'Sim').map((x) => String(x.summary) + ' ' + String(x.detail ?? ''));
  return { out, notices };
}

describe('def parameters keep the value they get', () => {
  it('a float returned as it is (python3: 1.5, 7)', () => expect(run("def g(x):\n    return x\nprint(g(1.5))\nprint(g(7))").out).toEqual(['1.5', '7']));
  it('a float product (python3: 5.0, 12; the .0 is the documented limit and is noted)', () => {
    const r = run("def f(x, y):\n    return x * y\nprint(f(2.5, 2))\nprint(f(3, 4))");
    expect(r.out).toEqual(['5', '12']);
    expect(r.notices.join('|')).toMatch(/float/);
  });
  it('true division of ints and floats (python3: 3.5, 0.25)', () => expect(run("def h(a, b):\n    return a / b\nprint(h(7, 2))\nprint(h(1.0, 4))").out).toEqual(['3.5', '0.25']));
  it('floor division and += with floats (python3: 3 / 3.5 / 3.5)', () => {
    expect(run("def d(a, b):\n    return a // b\nprint(d(7, 2))").out).toEqual(['3']);
    expect(run("def m(x):\n    x += 1\n    return x\nprint(m(2))\nprint(m(2.5))").out).toEqual(['3', '3.5']);
  });
  it('a default float parameter (python3: 2.5)', () => expect(run("def p(a, b=2.5):\n    return a * b\nprint(p(1))").out).toEqual(['2.5']));
  it('None stays None (python3: none, val)', () => expect(run("def k(v):\n    if v is None:\n        return 'none'\n    return 'val'\nprint(k(None))\nprint(k(3))").out).toEqual(['none', 'val']));
  it('None is printed as None (python3: None)', () => expect(run("def k(v):\n    print(v)\nk(None)").out).toEqual(['None']));
  it('an int loop bound still works (python3: 10)', () => expect(run("def s(n):\n    t = 0\n    for i in range(n):\n        t += i\n    return t\nprint(s(5))").out).toEqual(['10']));
});
