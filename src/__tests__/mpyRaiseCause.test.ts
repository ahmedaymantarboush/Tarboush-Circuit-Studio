// MicroPython: the raise path passes one sentence for the diverted case instead of python3's TypeError. Three inputs reach that
// branch - a class statement the simulator did not model, an undefined name, and a computed value raised after a skipped
// statement - and on 1b7bfaaf all three emit a byte-identical notice, so they cannot be told apart before the fix. They share
// one assertion and the red is ONE red, not three: nothing in this file claims three independent reds.
// What the site can stand behind is the absence of a cause: it checked that evalExpr returned a non-exception value, and it
// cannot see which of the three causes produced that, so the sentence must name none of them. That property is what the
// no-cause test below pins, and it is the one thing no other test covered.
// Red on 1b7bfaaf: the diverted-sentence test and the no-cause test both fail there, and they fail through the same
// assertion - on that tree no notice carries the sentence at all, because the notice there leads with "exceptions must
// derive from BaseException was not raised".
import { describe, expect, it } from 'vitest';
import { SimulationEngine } from '../simulation/simulationEngine';

function run(body: string) {
  const e = new SimulationEngine({ format: 'tarboush-project', version: 1, exportedAt: '', name: 'try', activeBoardId: 'b',
    boards: [{ id: 'b', boardKind: 'esp32-s3', x: 0, y: 0, activeFileGroupId: 'g', languageMode: 'micropython', serialBaudRate: 115200, libraries: [] }],
    fileGroups: { g: [{ name: 'main.py', content: `${body}\n` }] }, components: [], wires: [] } as any);
  for (let i = 0; i < 8; i++) e.step(20);
  const out = ((Object.values(e.getSerialLogs() as Record<string, string>)[0] ?? '').split(/\r?\n/)).filter((l) => l !== '');
  const events = (e.getProtocolEvents() as any[]).filter((x) => x.bus === 'Sim');
  const details = events.map((x) => String(x.detail ?? ''));
  return { out, details, text: events.map((x) => String(x.summary) + ' || ' + String(x.detail ?? '')).join('\n') };
}

const NARROW = 'the value passed to raise is not an exception the simulator has';
const HEDGE = 'a value the simulator could not compute earlier in this run may be what failed here';
const PY3 = 'exceptions must derive from BaseException';
// every word that would name one of the three causes, or a fourth the site never checked
const CAUSE_WORDS = ['NameError', 'TypeError', 'class definition', 'NoSuchThing', 'not computed', 'attribute', 'version'];

const DROPPED_CLASS = "class E(Exception):\n    def __init__(self, m):\n        self.m = m\nprint('a')\nraise E('x')\nprint('b')";
const UNDEFINED_NAME = "print('a')\nraise NoSuchThing\nprint('b')";
const AFTER_A_SKIP = "class C:\n    a = sys.version\nx = 0\nprint('p')\nraise x\nprint('q')";

describe('the diverted raise sentence says what the site checked and names no cause', () => {
  it('the sentence is the narrow one, with its hedge', () => {
    const diverted = run(DROPPED_CLASS).details.find((d) => d.includes(NARROW));
    expect(diverted).toBeDefined();
    expect(diverted).toContain(HEDGE);
  });
  it('the sentence names none of the causes it cannot see', () => {
    const diverted = run(DROPPED_CLASS).details.find((d) => d.includes(NARROW));
    expect(diverted).toBeDefined();
    for (const word of CAUSE_WORDS) expect(diverted).not.toContain(word);
  });
});

describe('three inputs to one diverted branch (coverage, not three reds)', () => {
  const SHAPES: Array<[string, string, RegExp]> = [
    ['a class whose statement was not modelled', DROPPED_CLASS, /a class definition is not modelled/],
    ['an undefined name', UNDEFINED_NAME, /NoSuchThing: the simulator has no assignment for this name/],
    ['a computed 0 raised after a skipped statement', AFTER_A_SKIP, /\bversion\b/],
  ];
  for (const [name, src, downstream] of SHAPES) it(name, () => {
    const r = run(src);
    expect(r.text).toMatch(downstream);          // the notice that differs between the shapes
    expect(r.text).toContain(NARROW);            // the one sentence they all get
    expect(r.text).not.toContain(PY3);           // the one shared assertion, and the one red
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
