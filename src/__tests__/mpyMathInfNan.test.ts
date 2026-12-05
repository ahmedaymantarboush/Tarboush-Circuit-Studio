// MicroPython: math.inf and math.nan are real constants. They used to read as 0 with no notice. Expected values are IEEE-754 behaviour as python3 3.10.12
// gives it (comparisons, isinf, isnan). Printing is NOT pinned to a value: the simulator prints Infinity and NaN where MicroPython prints inf and nan, so
// printing spells them inf, -inf and nan like MicroPython. Not run on the MicroPython unix port or a board.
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
  const stops = (expr: string, name: string, msg: string): void => {
    it(`${expr} stops with ${name}: ${msg}`, () => {
      const r = run(`print('before')\nprint(${expr})\nprint('after')`);
      expect(r.out).toEqual(['before', 'Traceback (most recent call last):', `${name}: ${msg}`]);
      expect(r.notices).toEqual([`app_main stopped: uncaught ${name}: ${msg} No except block took this exception, so the program stops here, as MicroPython does.`]);
    });
  };
  for (const [expr, want] of cases) it(`print(${expr}) is ${want}`, () => { const r = run(`print(${expr})`); expect(r.out).toEqual([want]); });
  // MicroPython spells them inf, -inf and nan; python3 spells them the same way. Every number-to-text path (print, str, repr inside a list, format, f-string) goes through one spelling.
  // print(.., sep=, end=) is a separate path from print(..) and used to spell them Infinity and NaN
  it('print with sep= or end= spells them the same way', () =>
    expect(run('print(math.inf, math.nan, sep="|")\nprint(math.inf, end="!")\nprint(math.nan, 1)')).toEqual({ out: ['inf|nan', 'inf!nan 1'], notices: [] }));
  it('print spells inf, -inf and nan as MicroPython does', () => expect(run('print(math.inf)\nprint(-math.inf)\nprint(math.nan)\nprint(math.inf, 1.5, math.nan)')).toEqual({ out: ['inf', '-inf', 'nan', 'inf 1.5 nan'], notices: [] }));
  it('str() spells them the same way', () => expect(run('print(str(math.inf))\nprint(str(-math.inf))\nprint(str(math.nan))')).toEqual({ out: ['inf', '-inf', 'nan'], notices: [] }));
  it('a list shows them the same way', () => expect(run('print([math.inf, -math.inf, math.nan])')).toEqual({ out: ['[inf, -inf, nan]'], notices: [] }));
  it('an f-string spells them the same way', () => expect(run('x = math.inf\nprint(f"{x} {-x} {math.nan}")').out).toEqual(['inf -inf nan']));
  // !s is str() and !r is repr(); both go through the same number-to-text helper, so neither may say Infinity or NaN
  it('an f-string with !s or !r spells them the same way', () =>
    expect(run('print(f"{math.inf!s} {math.inf!r} {math.nan!s} {math.nan!r} {-math.inf!s}")').out).toEqual(['inf inf nan nan -inf']));
  it('format() with no type, f or e spells them the same way, with width and alignment', () => expect(run('print("{}|{:>6}|{:<6}|{:.2f}|{:e}".format(math.inf, -math.inf, math.nan, math.inf, math.nan))')).toEqual({ out: ['inf|  -inf|nan   |inf|nan'], notices: [] }));
  it('format codes and flags that are not modelled for inf stay loud', () => {
    for (const spec of ['d', '010', '+', 'F', 'E', '%']) {
      const r = run(`print("{:${spec}}".format(math.inf))`);
      expect(r.notices.join('|')).toContain('inf and nan with this format code or flag are not modelled');
    }
  });
  it('arithmetic that overflows to inf prints inf with no notice', () => expect(run('x = math.exp(709) * 10\nprint(x)\nprint(-x)\nprint(x - x)')).toEqual({ out: ['inf', '-inf', 'nan'], notices: [] }));
  it('modulo with an infinite operand (python3: inf, -inf, nan)', () => expect(run('x = math.inf\nprint(-3 % x)\nprint(3 % -x)\nprint(x % 3)')).toEqual({ out: ['inf', '-inf', 'nan'], notices: [] }));
  // int() and round() go through mp_obj_new_int_from_float as floor/ceil/trunc do (py/objint.c and py/modbuiltins.c, master read 2026-12-05).
  // round(x, n) is nearbyint(x * 10**n) / 10**n, a float, so an inf stays inf. Texts are from that source, not from python3, whose wording differs.
  stops('int(math.inf)', 'OverflowError', "can't convert inf to int");
  stops('int(-math.inf)', 'OverflowError', "can't convert inf to int");
  stops('int(math.nan)', 'ValueError', "can't convert NaN to int");
  stops('round(math.inf)', 'OverflowError', "can't convert inf to int");
  stops('round(math.nan)', 'ValueError', "can't convert NaN to int");
  it('round(inf, n) is inf, round(nan, n) is nan', () => expect(run('print(round(math.inf, 2))\nprint(round(-math.inf, 1))\nprint(round(math.nan, 3))')).toEqual({ out: ['inf', '-inf', 'nan'], notices: [] }));
  // the handler just ran, so nothing may tell the user it does not run: the note is for a handler the simulator never reaches
  it('an except OverflowError handler that caught the error is not told it never runs', () => {
    const r = run("try:\n    print(int(math.inf))\nexcept OverflowError:\n    print('ovf')");
    expect(r).toEqual({ out: ['ovf'], notices: [] });
  });
  it('a handler that nothing raised is still named', () =>
    expect(run("try:\n    print(1)\nexcept OverflowError:\n    print(2)").notices.join('|')).toMatch(/raises OverflowError only for int\(\)/));
  it('a domain error from an infinite input still raises (sin(inf) is NaN from a non-NaN input)', () => {
    const r = run('print(math.sin(math.inf))\nprint("after")');
    expect(r.out).toEqual(['Traceback (most recent call last):', 'ValueError: math domain error']);
  });
  // floor, ceil and trunc go through mp_obj_new_int_from_float (py/objint.c, master read 2026-12-05): inf is OverflowError "can't convert inf to int" for either sign,
  // NaN is ValueError "can't convert NaN to int". Observed in the simulator's output below; the texts are from that source, not from python3 (CPython's wording differs).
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
