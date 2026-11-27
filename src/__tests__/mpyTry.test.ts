// MicroPython try/except/raise/assert/class: never silent. Programs that do not raise match python3 and carry a notice; the rest are loud. Expected values come from real python3.
import { describe, expect, it } from 'vitest';
import { SimulationEngine } from '../simulation/simulationEngine';

function run(body: string) {
  const e = new SimulationEngine({ format: 'tarboush-project', version: 1, exportedAt: '', name: 'Ops check', activeBoardId: 'b',
    boards: [{ id: 'b', boardKind: 'esp32-s3', x: 0, y: 0, activeFileGroupId: 'g', languageMode: 'micropython', serialBaudRate: 115200, libraries: [] }],
    fileGroups: { g: [{ name: 'main.py', content: `from machine import Pin\nimport time\n${body}\n` }] }, components: [], wires: [] } as any);
  for (let i = 0; i < 4; i++) e.step(20);
  const out = ((Object.values(e.getSerialLogs() as Record<string, string>)[0] ?? '').split(/\r?\n/)).filter((l) => l !== '');
  const notices = (e.getProtocolEvents() as any[]).filter((x) => x.bus === 'Sim').map((x) => String(x.summary) + ' ' + String(x.detail ?? ''));
  return { out, notices };
}

const TRY: Array<[string, string[]]> = [
  ["try:\n    print(1)\nexcept:\n    print(2)\nprint(3)", ["1", "3"]],
  ["try:\n    print(1)\nexcept ValueError:\n    print(2)\nelse:\n    print(4)\nfinally:\n    print(5)", ["1", "4", "5"]],
  ["try:\n    x = 5\nexcept Exception as e:\n    print(2)\nprint(x)", ["5"]],
  ["try:\n    print(1)\nexcept:\n    pass\nfinally:\n    print(5)", ["1", "5"]],
  ["for i in range(2):\n    try:\n        print(i)\n    except:\n        print(9)", ["0", "1"]],
  ["def f():\n    try:\n        return 7\n    except:\n        return 8\nprint(f())", ["7"]],
];
const OK: Array<[string, string[]]> = [
  ["assert 1 == 1\nprint(9)", ["9"]],
  ["x = 4\nassert x > 3, 'small'\nprint(x)", ["4"]],
];
const LOUD: Array<[string, string]> = [
  ["assert 1 == 2\nprint(9)", "AssertionError"],
  ["x = 3\nassert x > 5, 'small'\nprint(x)", "AssertionError"],
  ["raise ValueError('bad')\nprint(1)", "raise is not modelled"],
  ["class A:\n    n = 4\n    def f(self):\n        return 1\nprint(A.n)", "class definition is not modelled"],
  ["try:\n    raise ValueError('x')\nexcept ValueError:\n    print(2)\nprint(3)", "raise is not modelled"],
];

describe('try without a raise', () => {
  for (const [src, want] of TRY) it(src.replace(/\n/g, ' ; '), () => { const r = run(src); expect(r.out).toEqual(want); expect(r.notices.join('|')).toMatch(/try\/except is not modelled/); });
});
describe('a passing assert is silent', () => {
  for (const [src, want] of OK) it(src.replace(/\n/g, ' ; '), () => { const r = run(src); expect(r.out).toEqual(want); expect(r.notices).toEqual([]); });
});
describe('finally after an exit from try', () => {
  const NOTE = /skips the finally block/;
  it('return inside try with finally: notice, value still returned', () => {
    const r = run('def f():\n    try:\n        return 7\n    finally:\n        print(9)\nprint(f())');
    expect(r.out).toEqual(['7']); expect(r.notices.join('|')).toMatch(NOTE);
  });
  it('break inside try with finally: notice', () => {
    expect(run('for i in range(3):\n    try:\n        break\n    finally:\n        print(9)\nprint(1)').notices.join('|')).toMatch(NOTE);
  });
  it('continue inside try with finally: notice', () => {
    expect(run('for i in range(2):\n    try:\n        continue\n    finally:\n        print(9)\nprint(1)').notices.join('|')).toMatch(NOTE);
  });
  it('return in try with except and else before the finally: still noted', () => {
    const r = run('def f():\n    try:\n        return 7\n    except ValueError:\n        print(1)\n    else:\n        print(2)\n    finally:\n        print(9)\nprint(f())');
    expect(r.out).toEqual(['7']); expect(r.notices.join('|')).toMatch(NOTE);
  });
  it('no finally: no finally-skip notice', () => {
    expect(run('def f():\n    try:\n        return 7\n    except:\n        pass\nprint(f())').notices.join('|')).not.toMatch(NOTE);
  });
  it('a return outside any try is silent about finally', () => {
    expect(run('def f():\n    return 1\nprint(f())').notices.join('|')).not.toMatch(NOTE);
  });
  it('a return after a finished try/finally block does not claim the finally was skipped', () => {
    expect(run('try:\n    print(1)\nfinally:\n    print(2)\ndef f():\n    return 1\nprint(f())').notices.join('|')).not.toMatch(NOTE);
  });
  it('finally after a try that falls through still runs', () => {
    expect(run('try:\n    print(1)\nfinally:\n    print(2)').out).toEqual(['1', '2']);
  });
});

describe('loud, never silent', () => {
  for (const [src, m] of LOUD) it(src.replace(/\n/g, ' ; '), () => { expect(run(src).notices.join('|')).toContain(m); });
  it('a class body is dropped with a notice and its lines do not run at top level', () => {
    const r = run('class A:\n    print(7)\nprint(8)');
    expect(r.out).toEqual(['8']);
    expect(r.notices.join('|')).toContain('class definition is not modelled');
  });
  it('an except body never runs on its own', () => {
    expect(run('try:\n    print(1)\nexcept:\n    print(2)').out).toEqual(['1']);
  });
  it('a failing assert is reported where the program would have stopped', () => {
    expect(run('print(1)\nassert 0\nprint(2)').notices.join('|')).toContain('AssertionError');
  });
});
