// The false-notice rule: a notice may report what the simulator did, and may say the result may differ from python3, but it may
// only name a cause the emitting site has actually checked. A hedge that is false at some of the sites it is attached to is the
// same defect one level up, which is why the sentence says what the simulator did not model, not what it did not run.
//
// The libcFail wrapper appends one sentence to every runtime notice (188 call sites, 170 unique messages), and its summary line
// is what a person reads first. Both used to claim more than the site knows: "The simulator did not model this fully, so the result may differ from python3." and
// "X(): the simulator did not model this fully". Measured false on print(range()) (nothing was called; the arguments were wrong), on
// len([0] * n.bit_length()) (python3: 2), on [1] * n.real (python3: [1, 1]), and on a duplicate def and round(2.0, 1), where
// the program printed python3's answer and the site's own detail said the value was right.
//
// The three float-print sites, whose detail ends "the value itself is right", are not failures: they now go through notify(),
// which says the value is right and the way it is shown differs, and carries no failure wording.
//
// Red on the parent 76e5f5ba: every case below asserts the new wording and fails there, because the old wording is emitted.
// Accuracy label: generic-model. Windows, macOS and real hardware: UNVERIFIED.
import { describe, expect, it } from 'vitest';
import { SimulationEngine } from '../simulation/simulationEngine';

function run(body: string) {
  const e = new SimulationEngine({ format: 'tarboush-project', version: 1, exportedAt: '', name: 't', activeBoardId: 'b',
    boards: [{ id: 'b', boardKind: 'esp32-s3', x: 0, y: 0, activeFileGroupId: 'g', languageMode: 'micropython', serialBaudRate: 115200, libraries: [] }],
    fileGroups: { g: [{ name: 'main.py', content: `${body}\n` }] }, components: [], wires: [] } as any);
  for (let i = 0; i < 8; i++) e.step(20);
  const out = ((e.getSerialLogs().b ?? '') as string).split(/\r?\n/).filter((l) => l !== '');
  const events = (e.getProtocolEvents() as any[]).filter((x) => x.bus === 'Sim');
  const notes = events.map((x) => String(x.detail ?? ''));
  const summaries = events.map((x) => String(x.summary ?? ''));
  return { out, notes, summaries };
}

describe('a runtime notice claims only what the site checked', () => {
  it('print(range()) reports a modelling shortfall, not a failed run', () => {
    const { notes, summaries } = run("print('a')\nprint(range())\nprint('b')"); // python3: TypeError, range expected at least 1 argument
    expect(notes.length).toBeGreaterThan(0);
    expect(notes.join(' | ')).toContain('did not model this fully');
    expect(notes.join(' | ')).not.toContain('not wrong for real hardware');
    expect(summaries.join(' | ')).not.toContain('could not run');
  });

  it('len([0] * n.bit_length()) reports a modelling shortfall', () => {
    const { notes } = run('n = 3\nprint(len([0] * n.bit_length()))'); // python3: 2
    expect(notes.join(' | ')).toContain('did not model this fully');
    expect(notes.join(' | ')).not.toContain('not wrong for real hardware');
  });

  it('[1] * n.real reports a modelling shortfall', () => {
    const { notes } = run('n = 2\nprint([1] * n.real)'); // python3: [1, 1]
    expect(notes.join(' | ')).toContain('did not model this fully');
    expect(notes.join(' | ')).not.toContain('not wrong for real hardware');
  });

  it('a site whose value is right says so and carries no failure wording', () => {
    const { notes, summaries } = run('print(round(2.0, 1))'); // python3: 2.0 - the value is right, only the .0 is missing
    expect(notes.join(' | ')).toContain('the value itself is right');
    expect(notes.join(' | ')).not.toContain('did not model this fully');
    expect(summaries.join(' | ')).toContain('the value is right, the way it is shown differs');
    expect(summaries.join(' | ')).not.toContain('could not run');
  });
});

// Row 2: the undefined-name notice at 6345 said "which nothing assigned, so MicroPython raises NameError". That is a claim
// about the user's program made from a place that cannot see it: a def or a class statement does assign the name.
describe('the undefined-name notice claims only what the run saw', () => {
  it('print(g) with a def above it does not claim nothing assigned the name', () => {
    const { notes } = run('def g():\n    return 1\nprint(g)'); // python3 prints <function g at ...>
    expect(notes.length).toBeGreaterThan(0);
    expect(notes.join(' | ')).not.toContain('nothing assigned');
    expect(notes.join(' | ')).toContain('this run never assigned');
  });

  // Measured, not fixed here: print(E) after a class statement says NOTHING and prints [object Object] where python3 prints
  // <class ...>. A silent wrong value, a different gap from this row, pinned so the file does not imply this fix covers it.
  it('print(E) after a class statement says nothing today - a separate silent-wrong gap, pinned not fixed', () => {
    const { out, notes } = run('class E(Exception):\n    pass\nprint(E)'); // python3 prints <class ...>
    expect(out).toEqual(['[object Object]']);
    expect(notes).toEqual([]);
  });

  it('a name nothing really assigned still says this run never assigned it', () => {
    const { notes } = run('print(zz)'); // python3: NameError
    expect(notes.join(' | ')).toContain('this run never assigned');
  });
});
