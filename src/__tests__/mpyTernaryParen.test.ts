// MicroPython: a parenthesised conditional expression inside a longer expression. Expected values come from python3.
import { describe, expect, it } from 'vitest';
import { SimulationEngine } from '../simulation/simulationEngine';

function run(body: string) {
  const e = new SimulationEngine({ format: 'tarboush-project', version: 1, exportedAt: '', name: 'clo', activeBoardId: 'b',
    boards: [{ id: 'b', boardKind: 'esp32-s3', x: 0, y: 0, activeFileGroupId: 'g', languageMode: 'micropython', serialBaudRate: 115200, libraries: [] }],
    fileGroups: { g: [{ name: 'main.py', content: `from machine import Pin\nimport time\n${body}\n` }] }, components: [], wires: [] } as any);
  for (let i = 0; i < 4; i++) e.step(20);
  const out = ((Object.values(e.getSerialLogs() as Record<string, string>)[0] ?? '').split(/\r?\n/)).filter((l) => l !== '');
  const notices = (e.getProtocolEvents() as any[]).filter((x) => x.bus === 'Sim').map((x) => String(x.summary) + ' ' + String(x.detail ?? ''));
  return { out, notices };
}
const pr = (code: string, want: string[]) => expect(run(code)).toEqual({ out: want, notices: [] });


describe('conditional expression in parentheses', () => {
  it("a parenthesised conditional inside a longer expression", () => pr("def f(c, r):\n    return c * 10 + (1 if r else 0)\nprint(f(2, True))\nprint(f(2, False))\ndef h(r):\n    return (1 if r else 0) + 5\nprint(h(True))\nprint(h(False))", ["21", "20", "6", "5"]));
  it("in an assignment, two in one line and next to another conditional", () => pr("x = 4\ny = 2 * (x if x > 3 else 7) + 1\nprint(y)\nx = 1\ny = 2 * (x if x > 3 else 7) + 1\nprint(y)\na = 3\nb = (a if a > 1 else 0) + (10 if a > 5 else 20)\nprint(b)\ndef k(n):\n    return n * (2 if n % 2 == 0 else 3) + (1 if n > 2 else 0)\nprint(k(4))\nprint(k(1))\nprint(k(2))", ["9", "15", "23", "9", "3", "4"]));
  it("as a print argument sum", () => pr("print(3 + (1 if True else 0))\nx = 5\nprint(x + (2 if x > 9 else 1))", ["4", "6"]));
  it("no spaces around the group and a unary minus", () => pr("n = 5\nprint(n*(2 if n > 3 else 3)+(1 if n > 9 else 4))\nprint(-(1 if n else 2))", ["14", "-1"]));
  it("a conditional written inside a string literal is text", () => pr("a = 1\nprint('(1 if a else 0)', 5)\nprint(\"(1 if a else 0)\", 6)\nprint('(x if c else d)' + 'z')\nprint(3 + (1 if a else 0), '(2 if a else 0)')\nprint('it\\'s (1 if a else 0)', (7 if a else 8) + 1)\nprint(\"(1 if a else 0)\" + 'q', 2 * (4 if a else 5))", ["(1 if a else 0) 5", "(1 if a else 0) 6", "(x if c else d)z", "4 (2 if a else 0)", "it's (1 if a else 0) 8", "(1 if a else 0)q 8"]));
  it("nested conditionals in parentheses and a call inside the group", () => pr("a = 1\nx = ((1 if a else 2) if a else 3) + 10\nprint(x)\na = 0\nx = 1 + (1 if a else (2 if a else 3))\nprint(x)\na = 1\nx = (1 if a else len([1, 2])) + 1\nprint(x)\na = 0\nx = (5 if a else len([1, 2])) + 1\nprint(x)\ny = 7 if a else (8 if a else 9)\nprint(y)\nprint((4 if a else 6) * 2, 1 + (1 if a else 2))", ["11", "4", "2", "3", "9", "12 3"]));
  it("a conditional as one of several call arguments and an unparenthesised chain", () => {
    pr("a = 0\nprint(1 if a else 2, 3)\nprint(7, 8 if a else 9)\ny = 7 if a else 8 if a else 9\nprint(y)\na = 1\ny = 7 if a else 8 if a else 9\nprint(y)", ["2 3", "7 9", "9", "7"]);
  });
  it("a conditional on the right of an indexed assignment stays a loud note", () => {
    expect(run("a = 1\nl = [0]\nl[0] = 5 if a else 6\nprint(l[0])").notices.join('|')).toMatch(/conditional expression/);
  });
  it("a conditional in a lambda stays a loud note", () => {
    for (const body of ["f = lambda v: v if v else 5\nprint(f(0), f(2))", "g = lambda v: (1 if v else 2) + 1\nprint(g(0), g(1))", "f = lambda x: 1 if x else 2\nprint(f(0))"]) expect(run(body).notices.join('|')).toMatch(/conditional expression/);
  });
  it("a conditional in an if, elif, while or for header", () => pr("x = 5\nif (1 if x > 3 else 0) + 1 == 2:\n    print('a')\nelse:\n    print('b')\nif x > 9:\n    print('c')\nelif (7 if x else 8) == 7:\n    print('d')\na = 0\nfor i in range(2 if a else 3):\n    print(i)\nn = 0\nwhile (1 if a else 0) + n < 2:\n    n += 1\nprint(n)\nwhile (5 if n else 0) > 9:\n    print('no')\nprint('end')", ["a", "d", "0", "1", "2", "2", "end"]));
  it("a statement with == before a conditional is not an assignment", () => pr("x = 1\nprint(x == 1)\ny = 2\nz = y == 2 if x else 0\nprint(z)\nz = (y == 3) if x else 7\nprint(z)", ["True", "True", "False"]));
  it("an expression statement starting with == is not an assignment", () => {
    const r = run("x = 1\nx == 1 if x else 2\nprint(x)");
    expect(r.out).toEqual(["1"]);
    expect(r.notices.join('|')).toMatch(/conditional expression/);
  });
});
