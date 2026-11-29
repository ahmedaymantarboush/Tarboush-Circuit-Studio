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
});
