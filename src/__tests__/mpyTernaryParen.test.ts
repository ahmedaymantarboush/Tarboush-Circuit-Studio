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
});
