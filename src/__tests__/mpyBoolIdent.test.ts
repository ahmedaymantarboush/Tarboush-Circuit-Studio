// MicroPython: `is` / `is not` tell a bool from the int 1 or 0 and a list from an equal copy; max/min keep a bool operand. Expected values come from python3.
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


describe('is and bool members', () => {
  it("is and is not tell a bool from an int", () => pr("print(True is 1)\nprint(False is 0)\nprint(True is not 1)\nx = True\nprint(x is 1)\nx = 1\nprint(x is not True)\nprint(True is True)\nprint(1 is 1)\nprint(None is None)\nx = 5\nprint(x is None)", ["False", "False", "True", "False", "True", "True", "True", "True", "False"]));
  it("a list is only itself", () => pr("a = [1]\nb = [1]\nprint(a is a)\nprint(a is b)\nprint(a == b)\nprint(a is not b)", ["True", "False", "True", "True"]));
  it("is next to other operators", () => pr("x = 3\nprint(0 < x is not True)\nx = None\nprint(x is None and 1 < 2)\nprint(1 == True)\nprint(max(True, False) is True)", ["True", "True", "True", "True"]));
  it("max and min keep a bool operand", () => pr("print(max(True, False))\nprint(min(True, False))\nprint(max(False, False))\nprint(max(1, True))\nprint(max(True, 1))\nprint(min([True, False, True]))\nprint(max([0, 1]))\nprint(max(2, 3))\nprint(min(1, True))\nprint(max([False, True]))", ["True", "False", "False", "1", "True", "False", "1", "3", "1", "True"]));
  it("is and is not as chain operators", () => pr("print(0 < 3 is 4)\nprint(0 < 3 is 3)\nprint(1 == 1 is not 2)\nx = 2\nprint(1 < x is not 5 > 4)", ["False", "True", "True", "True"]));
});
