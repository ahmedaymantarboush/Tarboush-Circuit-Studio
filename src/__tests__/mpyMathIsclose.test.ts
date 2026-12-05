// MicroPython: math.isclose(a, b, rel_tol=1e-9, abs_tol=0), semantics from py/modmath.c (master, read 2026-12-05; the v1.30.0-preview tag itself was not read).
// The expected values are NOT from python3 where the board differs from CPython: here isclose(inf, 1) is False by the explicit infinite-difference
// check, and a negative tolerance is ValueError("math domain error") (CPython says "tolerances must be non-negative"). Not run on the unix port or a board.
import { describe, expect, it } from 'vitest';
import { SimulationEngine } from '../simulation/simulationEngine';

function run(body: string) {
  const e = new SimulationEngine({ format: 'tarboush-project', version: 1, exportedAt: '', name: 'clo', activeBoardId: 'b',
    boards: [{ id: 'b', boardKind: 'esp32-s3', x: 0, y: 0, activeFileGroupId: 'g', languageMode: 'micropython', serialBaudRate: 115200, libraries: [] }],
    fileGroups: { g: [{ name: 'main.py', content: `import math\n${body}\n` }] }, components: [], wires: [] } as any);
  for (let i = 0; i < 4; i++) e.step(20);
  const out = ((Object.values(e.getSerialLogs() as Record<string, string>)[0] ?? '').split(/\r?\n/)).filter((l) => l !== '');
  const notices = (e.getProtocolEvents() as any[]).filter((x) => x.bus === 'Sim').map((x) => String(x.summary) + ' ' + String(x.detail ?? ''));
  return { out, notices };
}
const cases: Array<[string, string]> = [
  ['math.isclose(1, 1)', 'True'], ['math.isclose(1, 2)', 'False'],
  ['math.isclose(1, 1.0000001)', 'False'], ['math.isclose(1, 1.0000000001)', 'True'],
  ['math.isclose(1, 1.4, rel_tol=0.5)', 'True'], ['math.isclose(1, 2, rel_tol=0.1)', 'False'],
  ['math.isclose(1, 2, abs_tol=5)', 'True'], ['math.isclose(0, 0.0005, abs_tol=0.001)', 'True'], ['math.isclose(0, 0.0005)', 'False'],
  ['math.isclose(3, 3, rel_tol=0)', 'True'], ['math.isclose(1, 1.5, abs_tol=0.5)', 'True'], ['math.isclose(2, 1, rel_tol=0.5)', 'True'],
  ['math.isclose(True, 1)', 'True'],
];
describe('math.isclose', () => {
  for (const [expr, want] of cases) it(`print(${expr}) is ${want}`, () => expect(run(`print(${expr})`)).toEqual({ out: [want], notices: [] }));
  // infinity comes from an overflowing product, which the simulator names as printing Infinity; only the answer is asserted here
  it('an infinite difference is False, inf against inf is True', () => {
    const r = run('x = math.exp(709) * 10\nprint(math.isclose(x, 1))\nprint(math.isclose(1, x))\nprint(math.isclose(x, x))');
    expect(r.out).toEqual(['False', 'False', 'True']);
  });
  for (const kw of ['rel_tol=-0.1', 'abs_tol=-1', 'rel_tol=0.1, abs_tol=-0.5']) {
    it(`a negative tolerance (${kw}) stops with ValueError: math domain error`, () => {
      const r = run(`print('before')\nprint(math.isclose(1, 1, ${kw}))\nprint('after')`);
      expect(r.out).toEqual(['before', 'Traceback (most recent call last):', 'ValueError: math domain error']);
      expect(r.notices).toEqual(['app_main stopped: uncaught ValueError: math domain error No except block took this exception, so the program stops here, as MicroPython does.']);
    });
  }
  it('except ValueError takes a negative tolerance', () => expect(run("try:\n    print(math.isclose(1, 1, rel_tol=-1))\nexcept ValueError:\n    print('bad')")).toEqual({ out: ['bad'], notices: [] }));
  it('a call form that is not modelled reports instead of answering', () => {
    const r = run('print(math.isclose(1, 2, 3))');
    expect(r.notices.join(' ')).toContain('math.isclose');
  });
});
