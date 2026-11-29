// MicroPython: max()/min() with any number of arguments, and a None element of a list. Expected values come from python3.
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


describe('max and min with many arguments, None in a list', () => {
  it("max with three or more arguments, every position", () => pr("print(max(1, 2, 3))\nprint(max(1, 2, 3, 4))\nprint(max(2, 3, 1))\nprint(max(3, 2, 1))\nprint(max(1, 2, 3, 4, 5, 6))\nprint(max(6, 1, 2, 3, 4, 5))\nprint(max(1, 9, 2, 3))\na = 4\nprint(max(a, 7, 5))", ["3", "4", "3", "3", "6", "6", "9", "7"]));
  it("min with three or more arguments, every position", () => pr("print(min(3, 2, 1))\nprint(min(1, 2, 3, 4))\nprint(min(4, 3, 1, 2))\nprint(min(2, 1, 3))\nprint(min(5, 4, 3, 2, 1, 0))\nprint(min(0, 5, 4, 3))\nprint(min(7, 2, 9, 8))", ["1", "1", "1", "1", "0", "0", "2"]));
  it("negatives, floats and bools", () => pr("print(max(-1, -5, -3))\nprint(min(-1, -5, -3))\nprint(max(1.5, 2.5, 0.5))\nprint(min(1, 2.5, -0.5))\nprint(max(1, True, 0))\nprint(max(2, 1, 1))", ["-1", "-5", "2.5", "-0.5", "1", "2"]));
  it("two arguments and a list still work", () => pr("print(max(2, 3))\nprint(min(2, 3))\nx = [3, 1, 2]\nprint(max(x))\nprint(min(x))", ["3", "2", "3", "1"]));
  it("a None element in a list stays None", () => pr("l = [1, None, 3]\nprint(l[1])\nprint(l[1] is None)\nprint(l[0] is None)\nprint(l[-2] is None)\nfor v in l:\n    print(v is None)\nd = [1, 2]\nd[0] = None\nprint(d[0] is None)\nprint(d)\nx = d[0]\nprint(x is None)\nprint(x)\nm = [None]\nprint(m[0] == None)\nprint(len(m))\nn = [4, 5]\nprint(n[0] + n[1])", ["None", "True", "False", "True", "False", "True", "False", "True", "[None, 2]", "True", "None", "True", "1", "9"]));
});
