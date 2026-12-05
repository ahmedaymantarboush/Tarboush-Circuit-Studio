// MicroPython: math.<name>(...) gives the value, not 0 behind a cannot-run notice. Expected text comes from python3 (3.10 on the authoring box);
// values that python3 prints as a whole float (math.sqrt(4) is 2.0) are left out, that is the int/float model, a separate row.
// Not measured against the MicroPython unix port or a board.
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
  ['math.sqrt(2)', '1.4142135623730951'], ['math.sin(1)', '0.8414709848078965'], ['math.cos(1)', '0.5403023058681398'],
  ['math.tan(1)', '1.5574077246549023'], ['math.atan(1)', '0.7853981633974483'], ['math.atan2(1, 1)', '0.7853981633974483'],
  ['math.asin(1)', '1.5707963267948966'], ['math.exp(1)', '2.718281828459045'], ['math.log(10)', '2.302585092994046'],
  ['math.degrees(1)', '57.29577951308232'], ['math.radians(1)', '0.017453292519943295'], ['math.pow(2, 0.5)', '1.4142135623730951'],
  ['math.copysign(2.5, -1)', '-2.5'], ['math.floor(2.5)', '2'], ['math.floor(-2.5)', '-3'], ['math.ceil(2.1)', '3'], ['math.trunc(-2.7)', '-2'],
  ['math.isnan(0)', 'False'], ['math.isinf(1)', 'False'], ['math.isfinite(1)', 'True'],
];

describe('math module calls', () => {
  for (const [expr, want] of cases) it(`print(${expr}) is ${want}`, () => expect(run(`print(${expr})`)).toEqual({ out: [want], notices: [] }));
  it('a result feeds arithmetic', () => expect(run('x = math.floor(7.9) + 1\nprint(x)')).toEqual({ out: ['8'], notices: [] }));
  // python3 3.10.12: math.sqrt(-1), math.log(0), math.asin(2), math.acos(-2) and math.fmod(1, 0) each raise ValueError: math domain error
  // (math.pow(0, -1) too). Not measured on the MicroPython unix port, whose message text is assumed to be the same.
  for (const expr of ['math.sqrt(-1)', 'math.log(0)', 'math.asin(2)', 'math.acos(-2)', 'math.pow(0, -1)', 'math.fmod(1, 0)']) {
    it(`${expr} stops the program with ValueError: math domain error`, () => {
      const r = run(`print('before')\nprint(${expr})\nprint('after')`);
      expect(r.out).toEqual(['before', 'Traceback (most recent call last):', 'ValueError: math domain error']);
      expect(r.notices).toEqual(['app_main stopped: uncaught ValueError: math domain error No except block took this exception, so the program stops here, as MicroPython does.']);
    });
  }
  it('except ValueError takes the error, every time round a loop', () => {
    const r = run("for v in [-1, 4, -2]:\n    try:\n        print(math.sqrt(v) > 1)\n    except ValueError:\n        print('bad')");
    expect(r).toEqual({ out: ['bad', 'True', 'bad'], notices: [] });
  });
  it('a name the module does not wire still reports', () => {
    for (const n of ['hypot', 'isclose']) expect(run(`print(math.${n}(3, 4))`).notices.join(' ')).toContain(`math.${n}`);
  });
});
