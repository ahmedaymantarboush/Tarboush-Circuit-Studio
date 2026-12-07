// MicroPython: a raise the simulator could not compute must not name the TypeError python3 would raise. python3 raises the
// class's own exception (a class statement the simulator did not model) or NameError (an undefined name) in those shapes, so
// the diverted notice says only what the site checked: the value passed to raise is not an exception the simulator has, and
// a value the simulator could not compute earlier in the run may be what failed. The site cannot tell those three causes
// apart - __note records no name - so all three share that one sentence, which is the honest outcome and not a split.
// Where the value IS computed and is not an exception (raise 5, raise C, raise 'boom'), python3 says exactly "exceptions must
// derive from BaseException" and the simulator keeps that sentence and stops, so those three are pins here, not red proof.
// Red on 1b7bfaaf: the first three cases below fail there. They fail on the shared sentence, because on 1b7bfaaf the three
// shapes emit a byte-identical diverted notice, so each case first pins the notice that identifies its own shape and then
// asserts the sentence; a failure names the shape, and the shape assertions are what keep the three cases from being three
// copies of one line.
import { describe, expect, it } from 'vitest';
import { SimulationEngine } from '../simulation/simulationEngine';

function run(body: string) {
  const e = new SimulationEngine({ format: 'tarboush-project', version: 1, exportedAt: '', name: 'try', activeBoardId: 'b',
    boards: [{ id: 'b', boardKind: 'esp32-s3', x: 0, y: 0, activeFileGroupId: 'g', languageMode: 'micropython', serialBaudRate: 115200, libraries: [] }],
    fileGroups: { g: [{ name: 'main.py', content: `${body}\n` }] }, components: [], wires: [] } as any);
  for (let i = 0; i < 8; i++) e.step(20);
  const out = ((Object.values(e.getSerialLogs() as Record<string, string>)[0] ?? '').split(/\r?\n/)).filter((l) => l !== '');
  const notices = (e.getProtocolEvents() as any[]).filter((x) => x.bus === 'Sim').map((x) => String(x.summary) + ' || ' + String(x.detail ?? ''));
  return { out, text: notices.join('\n') };
}

const NARROW = 'the value passed to raise is not an exception the simulator has';
const HEDGE = 'a value the simulator could not compute earlier in this run may be what failed here';
const PY3 = 'exceptions must derive from BaseException';

describe('a raise the simulator could not compute does not name python3\'s TypeError', () => {
  it('a class whose statement was not modelled', () => {
    // python3: Traceback __main__.E: x, and the program stops. The simulator drops the class statement and goes on (that
    // behaviour is fw-mpy-user-exception-classes-never-match, unchanged here); what this asserts is the notices.
    const r = run("class E(Exception):\n    def __init__(self, m):\n        self.m = m\nprint('a')\nraise E('x')\nprint('b')");
    expect(r.text).toContain('a class definition is not modelled');
    expect(r.out).toEqual(['a', 'b']);
    expect(r.text).not.toContain(PY3);
    expect(r.text).toContain(NARROW);
    expect(r.text).toContain(HEDGE);
  });
  it('an undefined name', () => {
    // python3: NameError: name 'NoSuchThing' is not defined. The undefined-name notice (fw-mpy-most-errors-not-exceptions-yet)
    // still says the name has no assignment; the raise must not add a TypeError python3 never raises.
    const r = run("print('a')\nraise NoSuchThing\nprint('b')");
    expect(r.text).toContain('NoSuchThing: the simulator has no assignment for this name');
    expect(r.out).toEqual(['a', 'b']);
    expect(r.text).not.toContain(PY3);
    expect(r.text).toContain(NARROW);
    expect(r.text).toContain(HEDGE);
  });
  it('a computed 0 raised after a skipped statement', () => {
    // The value here IS computed (x = 0); a skipped statement earlier in the run is what diverts the error, so the sentence
    // must not claim the raised value could not be computed. python3: TypeError: exceptions must derive from BaseException.
    // The notice that identifies this shape is the one about reading the attribute "version" of a number.
    const r = run("class C:\n    a = sys.version\nx = 0\nprint('p')\nraise x\nprint('q')");
    expect(r.text).toMatch(/\bversion\b/);
    expect(r.out).toEqual(['p', 'q']);
    expect(r.text).not.toContain(PY3);
    expect(r.text).toContain(NARROW);
    expect(r.text).toContain(HEDGE);
  });
});

describe('a computed value that is not an exception keeps python3\'s sentence', () => {
  const CASES: Array<[string, string]> = [
    ['raise 5', "print('a')\nraise 5\nprint('b')"],
    ['raise a modelled class that is not an exception', "class C:\n    a = 1\nprint('a')\nraise C\nprint('b')"],
    ['raise a string', "print('a')\nraise 'boom'\nprint('b')"],
  ];
  for (const [name, src] of CASES) it(name, () => {
    const r = run(src);
    expect(r.out).toEqual(['a', 'Traceback (most recent call last):', 'TypeError: exceptions must derive from BaseException']);
    expect(r.text).toContain('stopped: uncaught TypeError: exceptions must derive from BaseException');
    expect(r.text).not.toContain(NARROW);
  });
});
