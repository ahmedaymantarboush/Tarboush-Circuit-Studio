// MicroPython: math constants reached through `from math import ...` and `import math as m`.
// Before this row both forms read as 0 with no notice (`from math import pi` printed 0), the same silent shape as inf/nan through `math.`.
// The values are the double values of py/modmath.c's MP_DEFINE_CONST_OBJ entries (master, read 2026-12-05; the v1.30.0-preview tag itself
// was not read) - pi, e, tau are MP_OBJ_NEW_SMALL/FLOAT constants and inf/nan come from the same __mconst path math.inf uses.
// esp32 builds with MICROPY_FLOAT_IMPL_FLOAT (single precision, ports/esp32/mpconfigport.h), so the digits here pin the simulator's doubles,
// not board output. Nothing was run on the unix port or on a board.
import { describe, expect, it } from 'vitest';
import { SimulationEngine } from '../simulation/simulationEngine';

function run(src: string) {
  const e = new SimulationEngine({ format: 'tarboush-project', version: 1, exportedAt: '', name: 'clo', activeBoardId: 'b',
    boards: [{ id: 'b', boardKind: 'esp32-s3', x: 0, y: 0, activeFileGroupId: 'g', languageMode: 'micropython', serialBaudRate: 115200, libraries: [] }],
    fileGroups: { g: [{ name: 'main.py', content: `${src}\n` }] }, components: [], wires: [] } as any);
  for (let i = 0; i < 4; i++) e.step(20);
  const out = ((Object.values(e.getSerialLogs() as Record<string, string>)[0] ?? '').split(/\r?\n/)).filter((l) => l !== '');
  const notices = (e.getProtocolEvents() as any[]).filter((x) => x.bus === 'Sim').map((x) => String(x.summary) + ' ' + String(x.detail ?? ''));
  return { out, notices };
}

// a parameter that carries the name also earns the one-time "hides the constant" note, which src/__tests__/mpyMathConstShadowedParam.test.ts covers
const noHidden = (r: { out: string[]; notices: string[] }) => ({ out: r.out, notices: r.notices.filter((x) => !x.includes('gives up the constant from')) });

describe('math constants through from-import', () => {
  const cases: Array<[string, string]> = [
    ['pi', '3.141592653589793'], ['e', '2.718281828459045'], ['tau', '6.283185307179586'],
    ['inf', 'inf'], ['nan', 'nan'],
  ];
  for (const [name, want] of cases) {
    it(`from math import ${name}; print(${name}) is ${want}, not a silent 0`, () =>
      expect(run(`from math import ${name}\nprint(${name})`)).toEqual({ out: [want], notices: [] }));
  }
  it('an alias binds the same constant', () =>
    expect(run('from math import pi as p\nprint(p)\nprint(p * 2)')).toEqual({ out: ['3.141592653589793', '6.283185307179586'], notices: [] }));
  it('a list of names, mixed with aliases', () =>
    expect(run('from math import pi, e as ee, tau, nan\nprint(pi, ee, tau, nan)')).toEqual({ out: ['3.141592653589793 2.718281828459045 6.283185307179586 nan'], notices: [] }));
  it('the constant works in expressions, like any float', () =>
    expect(run('from math import pi, e\nprint(pi + e)\nprint(-pi)\nprint(pi / 2)')).toEqual({ out: ['5.859874482048838', '-3.141592653589793', '1.5707963267948966'], notices: [] }));
  it('str and repr spell inf and nan as MicroPython does', () =>
    expect(run('from math import inf, nan\nprint(str(inf))\nprint([inf, nan])')).toEqual({ out: ['inf', '[inf, nan]'], notices: [] }));
  it('the imported name is still a name: a later assignment wins', () =>
    expect(noHidden(run('from math import pi\npi = 3\nprint(pi)'))).toEqual({ out: ['3'], notices: [] }));
  it('a parameter shadowing the name is the parameter', () =>
    expect(noHidden(run('from math import pi\ndef f(pi):\n    return pi\nprint(f(7))'))).toEqual({ out: ['7'], notices: [] }));
  it('an except target named e is not the constant', () =>
    // an explicit raise, because a program that also carries the hidden-constant note is one where the simulator backs off a computed error
    expect(noHidden(run('from math import e\ntry:\n    raise ValueError("x")\nexcept ValueError as e:\n    print("caught")\nprint("done")'))).toEqual({ out: ['caught', 'done'], notices: [] }));
});

describe('math constants through a module alias', () => {
  it('import math as m; m.pi is the constant', () =>
    expect(run('import math as m\nprint(m.pi)')).toEqual({ out: ['3.141592653589793'], notices: [] }));
  it('every constant is reachable through the alias', () =>
    expect(run('import math as m\nprint(m.inf, m.pi, m.e, m.tau, m.nan)')).toEqual({ out: ['inf 3.141592653589793 2.718281828459045 6.283185307179586 nan'], notices: [] }));
  it('the alias form works in expressions', () =>
    expect(run('import math as m\nprint(m.pi * 2)\nprint(-m.e)')).toEqual({ out: ['6.283185307179586', '-2.718281828459045'], notices: [] }));
  it('an alias function call is still loud, not silently a constant', () => {
    const r = run('import math as m\nprint(m.sqrt(2))');
    expect(r.out).toEqual(['0']);
    expect(r.notices.length).toBe(1);
    expect(r.notices[0]).toContain('m.sqrt() is not implemented');
  });
  it('the plain math.pi spelling is unchanged', () =>
    expect(run('import math\nprint(math.pi, math.e)')).toEqual({ out: ['3.141592653589793 2.718281828459045'], notices: [] }));
});

// A name the program binds itself is never turned into the constant, and the binding sites are the ones a reader would list: assignment,
// for target, `as` target, def name or parameter, `:=`, lambda parameter. These cases are pinned against the values the tree gives without
// this change (base 53534b66), because that is what must not regress: a program that names a lambda parameter `e` keeps its own `e`.
describe('a name the program binds itself wins over the import', () => {
  it('a lambda parameter named e is the parameter (11 on base, not the constant)', () =>
    expect(noHidden(run('from math import e\nf = lambda e: e + 1\nprint(f(10))'))).toEqual({ out: ['11'], notices: [] }));
  it('a lambda parameter named pi is the parameter', () =>
    expect(noHidden(run('from math import pi\nf = lambda pi: pi * 2\nprint(f(3))'))).toEqual({ out: ['6'], notices: [] }));
  it('a lambda parameter named pi among other parameters is the parameter', () =>
    expect(noHidden(run('from math import pi\nf = lambda a, pi: a + pi\nprint(f(1, 2))'))).toEqual({ out: ['3'], notices: ['Python limit() could not run in the simulator a tuple (a, b = ... , (1, 2) or return a, b) is not modelled; its values are wrong. The code is not wrong for real hardware.'] }));
  // the comprehension itself is not modelled (its own row: the notice says so and the result is wrong on base too), so this pins only
  // that the loop variable is treated as a binding: the line must read as it does without the constant, [0], not [2.718281828459045].
  it('a comprehension target named e is a binding, not the constant', () => {
    const r = noHidden(run('from math import e\nprint([e for e in [1, 2, 3]])'));
    expect(r.out).toEqual(['[0]']);
    expect(r.notices.length).toBe(1);
    expect(r.notices[0]).toContain('comprehension');
  });
  // a default value is a use of the name, not a binding of it. The tree without this row prints 0, 0 here (it does not bind from-import
  // constants at all); -6 made that 0, 0 silently again by reading the default as a parameter; the value below is what MicroPython gives.
  it('a lambda default that uses the constant still reads the constant', () =>
    expect(run('from math import pi\nf = lambda a=pi: a\nprint(f())\nprint(pi)')).toEqual({ out: ['3.141592653589793', '3.141592653589793'], notices: [] }));
  it('every default on the line is a use, not just the first', () =>
    expect(run('from math import pi\nf = lambda a=pi, b=pi * 2: a + b\nprint(f())').out).toEqual(['9.42477796076938']));
  // a parameter that shadows the name does give up the constant for the file, so the default reads the name as it does without this row (1 here)
  it('a shadowing parameter still wins, and the default reads the name as before', () =>
    expect(run('from math import pi\nf = lambda v, pi=pi: v + pi\nprint(f(1))').out).toEqual(['1']));
  it('a lambda with no parameter does not stop the constant being read in its body', () =>
    expect(run('from math import pi\nf = lambda: pi\nprint(f())')).toEqual({ out: ['3.141592653589793'], notices: [] }));
});
