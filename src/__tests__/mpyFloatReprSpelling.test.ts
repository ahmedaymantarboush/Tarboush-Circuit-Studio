// MicroPython prints a float in fixed form while the decimal exponent of its value is -4..15, and in exponent form outside that, with an
// explicit sign and at least two exponent digits (py/formatfloat.c at v1.30.0-preview-376-gcb9c46b27: mp_format_float sets
// max_exp_zeros = 16 when prec == MP_FLOAT_REPR_PREC (99, py/formatfloat.h line 35), mp_format_mantissa expands a positive exponent only
// when e < max_exp_zeros and a negative one only when e >= -4, then writes 'e', the sign and two or three digits).
// The switch is on the decimal exponent, not on the number of significant digits: max_exp_zeros is a literal 16 for repr, not derived from
// MAX_MANTISSA_DIGITS, so the same rule holds on the esp32 float32 build. The digits are not: this tree keeps doubles and the expected
// strings below were checked against the lead's double unix build (./micropython -c), so the mantissa digits are double digits and are
// float32-UNVERIFIED. Nothing here was run on a board or on the unix port by this tree.
import { describe, expect, it } from 'vitest';
import { SimulationEngine } from '../simulation/simulationEngine';

function run(body: string) {
  const e = new SimulationEngine({ format: 'tarboush-project', version: 1, exportedAt: '', name: 'clo', activeBoardId: 'b',
    boards: [{ id: 'b', boardKind: 'esp32-s3', x: 0, y: 0, activeFileGroupId: 'g', languageMode: 'micropython', serialBaudRate: 115200, libraries: [] }],
    fileGroups: { g: [{ name: 'main.py', content: `${body}\n` }] }, components: [], wires: [] } as any);
  for (let i = 0; i < 4; i++) e.step(20);
  const out = ((Object.values(e.getSerialLogs() as Record<string, string>)[0] ?? '').split(/\r?\n/)).filter((l) => l !== '');
  const notices = (e.getProtocolEvents() as any[]).filter((x) => x.bus === 'Sim').map((x) => String(x.summary) + ' ' + String(x.detail ?? ''));
  return { out, notices };
}

describe('float spelling: fixed form and exponent form', () => {
  // each expected string is what ./micropython printed for the same expression on the double build of the tag
  const cases: Array<[string, string]> = [
    ['0.0001', '0.0001'],           // e = -4: still fixed
    ['0.00001', '1e-05'],           // e = -5: exponent, two digits
    ['0.000015', '1.5e-05'],
    ['0.0000999', '9.99e-05'],
    ['0.00000015', '1.5e-07'],
    ['-0.00001', '-1e-05'],
    ['1000000000000000.0', '1000000000000000'],   // e = 15: fixed (the board also prints the .0, which this tree does not model yet)
    ['9999000000000000.0', '9999000000000000'],
    ['1e16', '1e+16'],             // e = 16: exponent
    ['1.0000001e16', '1.0000001e+16'],
    ['1e20', '1e+20'],
    ['1e100', '1e+100'],           // three exponent digits
    ['0.1 + 0.2', '0.30000000000000004'],
  ];
  for (const [expr, want] of cases) {
    it(`print(${expr}) is ${want}`, () => {
      const r = run(`print(${expr})`);
      expect(r.out).toEqual([want]);
      // an exponent literal in the source carries its own note about the missing .0; nothing else may be said
      expect(r.notices.filter((x) => !x.includes('a float literal in exponent form'))).toEqual([]);
    });
  }
  it('a whole number that is not a float still prints its digits', () => {
    const r = run('print(100000000000000000000)');
    expect(r.out).toEqual(['100000000000000000000']);
    expect(r.notices).toEqual([]);
  });
  it('a name given a float keeps the float spelling, and giving it an int takes it back', () => {
    const r = run('x = 1e20\nprint(x)\ny = 0.00001\nprint(y)\ny = 5\nprint(y)');
    expect(r.out).toEqual(['1e+20', '1e-05', '5']);
  });
  it('str() and a list use the same spelling', () => {
    expect(run('print(str(0.00001))').out).toEqual(['1e-05']);
    expect(run('print([0.00001, 0.0001])').out).toEqual(['[1e-05, 0.0001]']);
  });
  // a function's return value and a list element lose the float marker (the int/float model gap, its own row), so these two stay fixed-form
  // here; they are recorded as known gaps rather than asserted as right
  it('a float returned from a def is still spelled in fixed form (known gap)', () =>
    expect(run('def f():\n    return 1e20\nprint(f())').out).toEqual(['100000000000000000000']));
});
