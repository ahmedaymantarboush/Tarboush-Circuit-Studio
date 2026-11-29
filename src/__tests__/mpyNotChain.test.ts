// MicroPython: `not` binds below a comparison and comparisons chain (a < b < c), as in Python. Expected values come from python3.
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

describe('not and chained comparisons', () => {
  it("not precedence", () => pr("print(not 1 == 2)\nprint(not 1 < 2)\nprint(not 2 > 1 and 3 == 3)\nprint(not 1 == 1 or 2 == 2)\nprint(not 0)\nprint(not not 5)\nprint(not 3 in [1, 2])\nprint(not \"a\" == \"b\")", ["True", "False", "False", "True", "True", "True", "True", "True"]));
  it("chained comparison", () => pr("print(3 > 2 > 1)\nprint(1 < 2 < 3 < 4)\nprint(1 < 3 < 2)\nprint(1 == 1 == 1)\nprint(1 != 2 != 1)\nprint(-1 < 0 <= 0 < 1)\nprint(\"a\" < \"b\" < \"c\")\nx = 1 < 2 < 3\nprint(x)", ["True", "True", "False", "True", "True", "True", "True", "True"]));
  it("not with a chain", () => pr("print(not 3 > 2 > 1)\nprint(not 1 < 3 < 2)", ["False", "True"]));
  it("chains in conditions and arguments", () => pr("i = 2\nif 0 < i < 3:\n    print(\"in\")\nwhile 0 < i < 4:\n    i += 1\nprint(i)\nprint([1 < 2 < 3, 3 < 2 < 1])\nprint(len([0 < i <= 4]))", ["in", "4", "[True, False]", "1"]));
  it("not inside brackets and after an operator", () => pr("a = [1, 2]\nprint([not 1 == 2, not 2 == 2])\nprint((not 1 == 2) == True)\nb = not 1 == 2\nprint(b)", ["[True, False]", "True", "True"]));
  it('a side-effect-free builtin call in the middle of a chain', () => pr("print(0 < len([1]) < 3)\nprint(3 < len([1, 2]) < 5)\nprint(1 < abs(-2) < 1)\nprint(1 < max(2, 3) < 4)", ["True", "False", "False", "True"]));
  it("shifts and ordering operators in a chain", () => pr("print(1 << 2 < 5 < 10)\nprint(8 >> 1 > 3 > 1)\nx = 1\nx <<= 2\nprint(1 <= 1 <= 2, 3 >= 3 >= 1, x)\nprint(x >= 4 <= 5)", ["True", "True", "True True 4", "True"]));
  it("a pure builtin call in the middle gives the python answer", () => pr("a = [5, 1, 9]\nprint(3 < max(1, 2) < 5)\nprint(3 > min(4, 5) > 1)\nprint(3 < int(\"2\") < 5)\nprint(3 < round(2.4) < 5)\nprint(a[1] < a[0] < a[2])\nprint(a[2] > a[0] > a[1])", ["False", "False", "False", "False", "True", "True"]));
  it("return and subscript assignment take a chain", () => pr("def g(a):\n    return 0 < a < 3\nprint(g(2), g(5))\nv = [0, 0]\nv[1] = 1 < 2 < 0\nprint(v)", ["True False", "[0, False]"]));
  it('a call to a program function in the middle runs once', () => {
    const r = run('def f():\n    print("x")\n    return 4\nprint(1 < f() < 3)');
    expect(r.out.filter((l) => l === 'x')).toEqual(['x']);
  });
  it('operators written without spaces', () => pr("print(1<2<3)\nprint(3>2>1>5)\nx=2\nprint(0<x<=2<3)\nprint(not 1<2)", ["True", "False", "True", "False"]));
  it("in and not in as chain operators", () => pr("a = [1, 2, 3]\nprint(1 < 2 in a)\nprint(1 in [1] == True)\nprint(not 2 in a == True)\nprint(2 in a == a)\nprint(5 not in a != [])\nprint(0 < 1 in a)\nprint(1 in a in [a])\nprint(1 not in [2] == True)", ["True", "False", "True", "True", "True", "True", "True", "False"]));
  it("operators inside string literals are text", () => pr("print(\"a<b\" == \"a<b\" < \"z\")\nprint(\"1<2<3\" == \"1<2<3\")\nprint(\"not\" < \"nov\" < \"zzz\")", ["True", "True", "True"]));
  it("a chain next to a conditional expression", () => pr("x = 1 if 1 < 2 < 3 else 0\nprint(x)\ny = 5 if 3 < 2 < 1 else 7\nprint(y)", ["1", "7"]));
  it("nested groups, not in brackets and an assert", () => pr("print((1 < 2 < 3) == True)\nprint(not (1 < 2 < 3))\nprint([(1 < 2) < 3, (2 > 1 > 0)])\nassert 1 < 2 < 3\nprint(\"ok\")", ["True", "False", "[True, True]", "ok"]));
  it("a chain in a ternary assignment (a passing assert is not rewritten)", () => pr("x = 7\ny = 1 if 0 < x < 5 else 2\nprint(y)\nx = 3\ny = 1 if 0 < x < 5 else 2\nprint(y)\nz = 5 if x > 1 and 0 < x < 5 else 6\nprint(z)\nassert 0 < x < 5\nprint(9)", ["2", "1", "5", "9"]));
});
