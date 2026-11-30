// MicroPython: a read of something the simulator does not model (a module or value attribute, map/filter/zip/enumerate, os.*) gives 0 WITH a Sim notice,
// so the notice guard sees it and a correct program is never halted by an assert that uses it. A bare int(...) statement runs.
// Every program below was run under python3: the NOTICE ones finish cleanly there (the assert holds), the int('q') ones raise or catch ValueError.
import { describe, expect, it } from 'vitest';
import { SimulationEngine } from '../simulation/simulationEngine';

function run(body: string) {
  const e = new SimulationEngine({ format: 'tarboush-project', version: 1, exportedAt: '', name: 't', activeBoardId: 'b',
    boards: [{ id: 'b', boardKind: 'esp32-s3', x: 0, y: 0, activeFileGroupId: 'g', languageMode: 'micropython', serialBaudRate: 115200, libraries: [] }],
    fileGroups: { g: [{ name: 'main.py', content: `from machine import Pin\nimport time\n${body}\n` }] }, components: [], wires: [] } as any);
  for (let i = 0; i < 4; i++) e.step(20);
  const out = ((Object.values(e.getSerialLogs() as Record<string, string>)[0] ?? '').split(/\r?\n/)).filter((l) => l !== '');
  const notices = (e.getProtocolEvents() as any[]).filter((x) => x.bus === 'Sim').map((x) => String(x.summary) + ' ' + String(x.detail ?? ''));
  return { out, notices };
}
const HALTS = (src: string, re: RegExp) => expect(run(src).out.join('|')).toMatch(re);
const GOES_ON = (src: string, want: string[]) => { const r = run(src); expect(r.out.join('|')).not.toMatch(/Traceback/); expect(r.out).toEqual(want); };
const NOTICE = (src: string, re: RegExp) => { const r = run(src); expect(r.out).toEqual(['z']); expect(r.notices.join('|')).toMatch(re); };

describe('unmodelled reads give a notice, so the guard sees them', () => {
  it('map result', () => NOTICE("x = map(str, [1])\nassert x\nprint('z')", /map\(\)/));
  it('filter result', () => NOTICE("x = filter(None, [1])\nassert x\nprint('z')", /filter\(\)/));
  it('zip result', () => NOTICE("x = zip([1], [2])\nassert x\nprint('z')", /zip\(\)/));
  it('enumerate result', () => NOTICE("x = enumerate([1])\nassert x\nprint('z')", /enumerate\(\)/));
  it('sys.version', () => NOTICE("import sys\nassert sys.version\nprint('z')", /attribute/));
  it('sys.platform', () => NOTICE("import sys\nassert sys.platform\nprint('z')", /attribute/));
  it('sys.implementation', () => NOTICE("import sys\nassert sys.implementation\nprint('z')", /attribute/));
  it('os.uname()', () => NOTICE("import os\nassert os.uname()\nprint('z')", /os\.uname/));
  it('os.listdir()', () => NOTICE("import os\nassert os.listdir()\nprint('z')", /os\.listdir/));
  it('attribute of an int', () => NOTICE("x = 5\nassert x.real == 5\nprint('z')", /attribute/));
  it('attribute of a str', () => NOTICE("s = 'abc'\nassert s.upper\nprint('z')", /attribute/));
  it('a bare attribute read statement', () => NOTICE("import sys\nsys.exit\nprint('z')", /attribute/));
  it('modelled reads stay silent and still halt', () => HALTS("assert abs(-1) == 1\nassert len('ab') == 2\nassert 1 == 2", /AssertionError/));
  it('a real error with no notice before it still halts', () => HALTS("l = [1]\nprint(l[5])", /IndexError/));
});

describe('a bare int(...) statement runs', () => {
  it("int('q') raises ValueError", () => HALTS("int('q')\nprint('z')", /ValueError/));
  it("int('q') is caught by except ValueError", () => GOES_ON("try:\n    int('q')\nexcept ValueError:\n    print('c')\nprint('z')", ['c', 'z']));
  it("int('5') is a no-op", () => GOES_ON("int('5')\nprint('z')", ['z']));
  it('float(1) is a no-op', () => GOES_ON("float(1)\nprint('z')", ['z']));
  it("a bare int() then another statement after ';'", () => GOES_ON("int('5'); print('z')", ['z']));
  it("a bare int('q') then another statement after ';' still raises", () => HALTS("int('q'); print('z')", /ValueError/));
  it('a comparison is untouched', () => GOES_ON("print(int('5') == 5)", ['True']));
  it('an int assignment is untouched', () => GOES_ON("x = int('7')\nprint(x)", ['7']));
});
