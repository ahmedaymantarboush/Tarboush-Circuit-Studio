// MicroPython: math.inf and math.nan are real constants. They used to read as 0 with no notice. Expected values are IEEE-754 behaviour as python3 3.10.12
// gives it (comparisons, isinf, isnan). Printing is NOT pinned to a value: the simulator prints Infinity and NaN where MicroPython prints inf and nan, so
// printing a non-finite number says so in a notice (that is the stated gap, not a value to bless). Not run on the MicroPython unix port or a board.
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
  ['math.isinf(math.inf)', 'True'], ['math.isinf(-math.inf)', 'True'], ['math.isnan(math.nan)', 'True'], ['math.isnan(math.inf)', 'False'], ['math.isfinite(math.inf)', 'False'],
  ['math.inf > 1000000', 'True'], ['-math.inf < 0', 'True'], ['math.inf == math.inf', 'True'], ['math.nan == math.nan', 'False'], ['math.nan != math.nan', 'True'],
  ['math.nan < 1', 'False'], ['math.inf + 1 == math.inf', 'True'], ['math.inf - math.inf == 0', 'False'], ['math.isnan(math.inf - math.inf)', 'True'],
  ['math.isclose(math.inf, 1)', 'False'], ['math.isclose(math.inf, math.inf)', 'True'], ['math.isinf(math.exp(math.inf))', 'True'], ['math.exp(-math.inf) == 0', 'True'],
  ['math.isnan(math.sin(math.nan))', 'True'], ['math.isnan(math.fmod(math.nan, 1))', 'True'], ['math.fmod(1, math.inf) == 1', 'True'],
  ['math.isinf(math.sqrt(math.inf))', 'True'], ['math.atan(math.inf) > 1.57', 'True'], ['math.pow(math.nan, 0) == 1', 'True'], ['math.pow(1, math.nan) == 1', 'True'],
  ['min(math.inf, 5) == 5', 'True'], ['max(-math.inf, 5) == 5', 'True'],
];
describe('math.inf and math.nan', () => {
  for (const [expr, want] of cases) it(`print(${expr}) is ${want}`, () => { const r = run(`print(${expr})`); expect(r.out).toEqual([want]); });
  it('printing a non-finite value is never a silent 0, and names the spelling difference', () => {
    for (const [expr, spelled, real] of [['math.inf', 'Infinity', 'inf'], ['-math.inf', '-Infinity', '-inf'], ['math.nan', 'NaN', 'nan']]) {
      const r = run(`print(${expr})`);
      expect(r.out).not.toEqual(['0']);
      expect(r.notices.join('|')).toContain(`the simulator prints ${spelled} where MicroPython prints ${real}`);
    }
  });
  it('a domain error from an infinite input still raises (sin(inf) is NaN from a non-NaN input)', () => {
    const r = run('print(math.sin(math.inf))\nprint("after")');
    expect(r.out).toEqual(['Traceback (most recent call last):', 'ValueError: math domain error']);
  });
  // floor, ceil and trunc go through mp_obj_new_int_from_float (py/objint.c, master read 2026-12-05): inf is OverflowError "can't convert inf to int" for either sign,
  // NaN is ValueError "can't convert NaN to int". Observed in the simulator's output below; the texts are from that source, not from python3 (CPython's wording differs).
  const stops = (expr: string, name: string, msg: string): void => {
    it(`${expr} stops with ${name}: ${msg}`, () => {
      const r = run(`print('before')\nprint(${expr})\nprint('after')`);
      expect(r.out).toEqual(['before', 'Traceback (most recent call last):', `${name}: ${msg}`]);
      expect(r.notices).toEqual([`app_main stopped: uncaught ${name}: ${msg} No except block took this exception, so the program stops here, as MicroPython does.`]);
    });
  };
  for (const fn of ['floor', 'ceil', 'trunc']) {
    stops(`math.${fn}(math.inf)`, 'OverflowError', "can't convert inf to int");
    stops(`math.${fn}(-math.inf)`, 'OverflowError', "can't convert inf to int");
    stops(`math.${fn}(math.nan)`, 'ValueError', "can't convert NaN to int");
  }
  it('except OverflowError and except ValueError take them', () => {
    const r = run("try:\n    print(math.floor(math.inf))\nexcept OverflowError:\n    print('ovf')\ntry:\n    print(math.trunc(math.nan))\nexcept ValueError:\n    print('val')");
    expect(r.out).toEqual(['ovf', 'val']);
  });
  it('degrees and radians have no domain check: an overflow is inf, not an error', () => {
    expect(run('print(math.isinf(math.degrees(1e308)))\nprint(math.isinf(math.radians(math.inf)))')).toMatchObject({ out: ['True', 'True'] });
  });
});
