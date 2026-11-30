// MicroPython: a lambda followed by `;` and more statements on the same line. The lambda body ends at the top-level `;` (a statement separator, never part of the body).
// Expected values are from python3 running the same lines.
import { describe, expect, it } from 'vitest';
import { SimulationEngine } from '../simulation/simulationEngine';

function run(body: string) {
  const e = new SimulationEngine({ format: 'tarboush-project', version: 1, exportedAt: '', name: 't', activeBoardId: 'b',
    boards: [{ id: 'b', boardKind: 'esp32-s3', x: 0, y: 0, activeFileGroupId: 'g', languageMode: 'micropython', serialBaudRate: 115200, libraries: [] }],
    fileGroups: { g: [{ name: 'main.py', content: `from machine import Pin\nimport time\n${body}\n` }] }, components: [], wires: [] } as any);
  for (let i = 0; i < 4; i++) e.step(20);
  return ((Object.values(e.getSerialLogs() as Record<string, string>)[0] ?? '').split(/\r?\n/)).filter((l) => l !== '');
}

describe('a lambda and a ; statement on one line', () => {
  it('f = lambda a: a; print(f(2))', () => expect(run('f = lambda a: a; print(f(2))')).toEqual(['2']));
  it('two lambdas on one line', () => expect(run('f = lambda a: a + 1; g = lambda b: b * 2; print(f(1), g(3))')).toEqual(['2 6']));
  it('a statement before the lambda', () => expect(run('x = 1; h = lambda a: a * 10; print(x, h(2))')).toEqual(['1 20']));
  it('a ; inside text in the body is not a separator', () => expect(run("k = lambda a: 'x;y'; print(k(0))")).toEqual(['x;y']));
  it('two parameters and a statement after', () => expect(run("m = lambda a, b: a + b; print(m(1, 2)); print('end')")).toEqual(['3', 'end']));
  it('a statement then a lambda then a call', () => expect(run('print(1); n = lambda a: a - 1; print(n(5))')).toEqual(['1', '4']));
  it('a lambda alone on its line still works', () => expect(run('f = lambda a: a + 1\nprint(f(1))')).toEqual(['2']));
  // text that holds "lambda x:" is not a lambda
  it('a string holding lambda x: x; is printed', () => expect(run('print("lambda x: x;", 5)')).toEqual(['lambda x: x; 5']));
  it('a string holding lambda x: 1 on its own line', () => expect(run("print('lambda x: 1')\nprint(2)")).toEqual(['lambda x: 1', '2']));
  it('a string holding "lambda " next to a slice colon', () => expect(run("s = 'xyz'\nprint('lambda ', s[1:])")).toEqual(['lambda  yz']));
  it('a string holding lambda: b assigned', () => expect(run("s = 'a lambda: b'\nprint(s)")).toEqual(['a lambda: b']));
  // `not` stops at ;
  it('lambda x: not x; print(f(0))', () => expect(run('f = lambda x: not x; print(f(0))')).toEqual(['True']));
  it('y = not x; print(y)', () => expect(run('x = 0\ny = not x; print(y)')).toEqual(['True']));
  // string defaults keep their text, commas and semicolons inside them are not separators
  it("lambda default ';'", () => expect(run("f = lambda x=';': x; print(f())")).toEqual([';']));
  it("lambda default 'a'", () => expect(run("f = lambda x='a': x\nprint(f())")).toEqual(['a']));
  it("def default ','", () => expect(run("def f(x=','):\n    return x\nprint(f())")).toEqual([',']));
  it("def default ';'", () => expect(run("def f(x=';'):\n    return x\nprint(f())")).toEqual([';']));
  it('a lambda keeps a float argument', () => expect(run('f = lambda x: x\nprint(f(1.5))')).toEqual(['1.5']));
  // QA2 coverage: a default holding a comma, and text holding lambda and a colon
  it('lambda default "a,b" (a comma inside text)', () => expect(run('f = lambda x, y="a,b": x + y; print(f("p"))')).toEqual(['pa,b']));
  it("text holding lambda and a colon, then a number", () => expect(run("print('lambda a: b;', 1)")).toEqual(['lambda a: b; 1']));
  it("a variable holding text with lambda and a colon", () => expect(run("s = 'lambda a: a'; print(s, 2)")).toEqual(['lambda a: a 2']));
});
