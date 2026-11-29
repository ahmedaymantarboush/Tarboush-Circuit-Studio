// MicroPython: an annotated assignment (`c: int = 5`) is the plain assignment, as in Python. Expected values come from python3.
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

describe('annotated assignment', () => {
  it("annotated assignment is the plain assignment", () => pr("c: int = 5\nprint(c)\nname: str = \"ab\"\nprint(name + \"c\")\nxs: list = [1, 2]\nprint(xs)\nprint(len(xs))\nf: float = 1.25\nprint(f * 2)\nn: int\nn = 7\nprint(n)", ["5", "abc", "[1, 2]", "2", "2.5", "7"]));
  it("annotated assignment inside a def and in a loop", () => pr("def f(a):\n    t: int = a * 2\n    return t + 1\nprint(f(3))\nfor i in range(2):\n    k: int = i + 10\n    print(k)\nvals: list[int] = [1, 2, 3]\nprint(vals[1])", ["7", "10", "11", "2"]));
  it('a bare annotation after a value keeps the value', () => pr("n = 3\nn: int\nprint(n)\nq: int = 1\nq: int\nprint(q)", ["3", "1"]));
  it("X | Y, quoted and nested generic annotations", () => pr("a: int | None = 3\nprint(a)\nb: \"int\" = 3\nprint(b)\ng: list[list[int]] = [[1], [2, 3]]\nprint(g)\nk: \"list[int]\" = [4]\nprint(k)\nz: int | str | None = 5\nprint(z)", ["3", "3", "[[1], [2, 3]]", "[4]", "5"]));
  it("annotated statements split on ;", () => pr("n: int = 1; m: int = 2\nprint(n, m)\ni: int = 4; j: int\nprint(i)\nw = 1; v: int = w + 5\nprint(v)\ns: str = \"a;b\"; t: int = 2\nprint(s, t)", ["1 2", "4", "6", "a;b 2"]));
  it("a statement that only looks annotated is left alone", () => pr("x = 0\nif x == 0: print(1)\nelse: print(2)\nd = 5\nprint(d)\nx = 3\nif x == 0: y = 5\nelse: y = 7\nprint(y)", ["1", "5", "7"]));
  it("a generic before | X, in either order", () => pr("d: list[int] | None = [1]\nprint(d)\ne: None | list[int] = [2]\nprint(e)\nf: dict[str, int] | list[int] | None = [3]\nprint(f)\ng: dict[str, int | None] = [4]\nprint(g)", ["[1]", "[2]", "[3]", "[4]"]));
  it("= or ; inside a quoted annotation or brackets", () => pr("a: \"x=y\" = 4\nprint(a)\nb: \"p;q\" = 5\nprint(b)\nc: list[int] = [1, 2]; d: int = len(c)\nprint(c, d)", ["4", "5", "[1, 2] 2"]));
  it("compound keywords with a bare name or assignment after the colon are not annotations", () => pr("x = 0\nif x == 1: y = 2\nelse: y = 3\nprint(y)\nwhile x < 1: x = x + 1\nprint(x)\nif x == 0: pass\nelse: pass\nprint(x)", ["3", "1", "1"]));
  it("a quoted union is one annotation", () => pr("a: \"int | None\" = 4\nprint(a)\nb: \"int|None\" = 5\nprint(b)\nc: 'int | str' = 6\nprint(c)\nd: \"list[int] | None\" = [1]\nprint(d)\ne: \"None | dict[str, int]\" = [2]; f: int = 1\nprint(e, f)\ndef g():\n    h: \"int\" | None = 7\n    return h\nprint(g())", ["4", "5", "6", "[1]", "[2] 1", "7"]));
});
