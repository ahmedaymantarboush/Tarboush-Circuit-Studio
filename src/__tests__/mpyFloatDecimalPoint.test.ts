// MicroPython marks a float with a trailing ".0" whenever its repr comes out in fixed form with no fractional digits, and never when it
// comes out in exponent form (py/mpprint.c:369-395 at v1.30.0-preview-376-gcb9c46b27: mp_print_float, after mp_format_float, appends
// ".0" when the buffer has no '.', no 'e' and no 'n'; the flag that turns this on, PF_FLAG_ALWAYS_DECIMAL, is set in exactly one place,
// float_print in py/objfloat.c:113, and that same function serves print, str and a container's repr). Our formatter had no such rule, so
// every integral float printed short: 3.0 printed 3, 1e15 printed 1000000000000000. The expected strings below are what the lead's double
// unix build printed for the same expression, so the digits are double digits and are float32-UNVERIFIED; nothing here was run on a board.
import { describe, expect, it } from 'vitest';
import { SimulationEngine } from '../simulation/simulationEngine';

function run(body: string) {
  const e = new SimulationEngine({ format: 'tarboush-project', version: 1, exportedAt: '', name: 'clo', activeBoardId: 'b',
    boards: [{ id: 'b', boardKind: 'esp32-s3', x: 0, y: 0, activeFileGroupId: 'g', languageMode: 'micropython', serialBaudRate: 115200, libraries: [] }],
    fileGroups: { g: [{ name: 'main.py', content: `${body}\n` }] }, components: [], wires: [] } as any);
  for (let i = 0; i < 4; i++) e.step(20);
  return ((Object.values(e.getSerialLogs() as Record<string, string>)[0] ?? '').split(/\r?\n/)).filter((l) => l !== '');
}

describe('float spelling: the .0 that marks a float', () => {
  // each expected string is what ./micropython printed for the same expression on the double build of the tag
  const cases: Array<[string, string]> = [
    ['3.0', '3.0'],
    ['2.0', '2.0'],
    ['1.0', '1.0'],
    ['0.0', '0.0'],
    ['-0.0', '-0.0'],              // negative zero keeps its sign
    ['100.0', '100.0'],
    ['-3.0', '-3.0'],
    ['3.0 * 2', '6.0'],
    ['1e15', '1000000000000000.0'],
    ['1e15 + 1.0', '1000000000000001.0'],
    ['1.5e15', '1500000000000000.0'],
    ['1234567890123456.0', '1234567890123456.0'],
  ];
  for (const [expr, want] of cases) {
    it(`print(${expr}) is ${want}`, () => {
      expect(run(`print(${expr})`)).toEqual([want]);
    });
  }

  it('a name given a float keeps the .0', () => {
    expect(run('x = 3.0\nprint(x)')).toEqual(['3.0']);
  });

  // str() and a container element are handed an evaluated value with no node, so they never learn it was a float: that is the int/float
  // model gap (fw-mpy-float-value-model piece two, its own row), not this formatting rule. Pinned here so that row has to change it on purpose.
  it('str(), a container element, / and float() still miss the .0 (known gap, the model row)', () => {
    expect(run('print(str(3.0))')).toEqual(['3']);
    expect(run('print([3.0, 1e+20])')).toEqual(['[3, 100000000000000000000]']);
    expect(run('print(6/2)')).toEqual(['3']);           // true division is a float on the board: 3.0
    expect(run('print(float(3))')).toEqual(['3']);      // the board prints 3.0
  });

  // the rule is "no '.' and no 'e' in the formatted text", so these must not move
  it('a value with a fractional part is unchanged, and gains nothing', () => {
    expect(run('print(0.5)')).toEqual(['0.5']);
    expect(run('print(0.0001)')).toEqual(['0.0001']);
    expect(run('print(0.1 + 0.2)')).toEqual(['0.30000000000000004']);
  });

  it('exponent form never gets a .0', () => {
    expect(run('print(1e+20)')).toEqual(['1e+20']);
    expect(run('print(1e16)')).toEqual(['1e+16']);
    expect(run('print(1e-05)')).toEqual(['1e-05']);
  });

  // the guard: an int is not a float, and routing one through the float formatter later must fail here
  it('an int never gains a .0', () => {
    expect(run('print(3)')).toEqual(['3']);
    expect(run('print(0)')).toEqual(['0']);
    expect(run('print(-3)')).toEqual(['-3']);
    expect(run('print(2 ** 10)')).toEqual(['1024']);
    expect(run('print(3 // 2)')).toEqual(['1']);
    expect(run('print(7 % 2)')).toEqual(['1']);
    expect(run('print(len([1, 2]))')).toEqual(['2']);
    expect(run('x = 3\nprint(x)')).toEqual(['3']);
  });

  it('a container of ints is unchanged', () => {
    expect(run('print([3, 4])')).toEqual(['[3, 4]']);
  });
});
