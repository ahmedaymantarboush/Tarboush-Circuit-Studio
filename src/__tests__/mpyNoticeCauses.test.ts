// The false-notice rule: a notice may report what the simulator did, and may say the result may differ from python3, but it may
// only name a cause the emitting site has actually checked. A hedge that is false at some of the sites it is attached to is the
// same defect one level up, which is why the sentence says what the simulator did not model, not what it did not run.
//
// What the runtime said before this file existed: the libcFail wrapper (188 call sites, 170 unique messages) appended "The code
// is not wrong for real hardware." to every runtime notice and summarised it as "X() could not run in the simulator". Both
// claimed more than the sites know, and both were measured false: on print(range()) (nothing was called; the arguments were
// wrong), on len([0] * n.bit_length()) (python3: 2), on [1] * n.real (python3: [1, 1]), and on a duplicate def and round(2.0, 1),
// where the program printed python3's answer and the site's own detail already said the value was right.
//
// What it says now: the summary is "X(): the simulator did not model this fully" and the tail is B's sentence, "The simulator did
// not model this fully, so the result may differ from python3." The three float-print sites, whose detail ends "the value itself
// is right", are not failures: they go through notify(), which says the value is right and the way it is shown differs, and
// carries no failure wording.
//
// Red on the parent 76e5f5ba: every case in the first describe asserts the new wording and fails there, because the old wording
// is emitted. The later describes say in their own comments which sha they are red on.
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
  // print(range()) was the measured example of "nothing was called; the arguments were wrong". range() is a value now and
  // python3 raises TypeError for no arguments, so this is a halt with python3's own sentence rather than a modelling notice.
  it('print(range()) raises TypeError with python3\'s sentence, not a modelling notice', () => {
    const { out, notes } = run("print('a')\nprint(range())\nprint('b')"); // python3: TypeError, range expected at least 1 argument
    expect(out[0]).toBe('a');
    expect(out.join(' | ')).toContain('TypeError: range expected at least 1 argument, got 0');
    expect(notes.join(' | ')).not.toContain('did not model this fully');
  });

  // The note and the value are pinned in the same case, because a note-only assertion lets the value drift and a value-only
  // assertion lets the note vanish - which is what happened here: this pair was green for as long as the count pattern matched
  // `n` alone and left `.real` behind, so the note described an attribute access on a list, not the unmodelled count.
  it("len([0] * n.bit_length()) now prints python3's answer, with no notice", () => {
    // This was the specimen for the notice wording: the count was a number method the simulator did not model, so the length
    // was 0 and a notice said so. bit_length is modelled now, so the case flipped from a notice pin to a value pin, which is
    // what its own comment asked for ("a 2 here would mean the method started being modelled and the note should go").
    const { out, notes } = run('n = 3\nprint(len([0] * n.bit_length()))'); // python3: 2
    expect(out).toEqual(['2']);
    expect(notes).toEqual([]);
  });

  it('[1] * n.real reports a modelling shortfall, and the value it prints', () => {
    const { out, notes } = run('n = 2\nprint([1] * n.real)'); // python3: [1, 1]
    expect(notes.join(' | ')).toContain('did not model this fully');
    expect(notes.join(' | ')).not.toContain('not wrong for real hardware');
    // this value is right; the note stays because the type was never modelled, and pinning both means neither can drift alone
    expect(out).toEqual(['[1, 1]']);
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
  // A lifted function is not a name-table assignment, so the undefined-name notice is true here as well as the printing note.
  // Both fire: a redundant true notice is acceptable, a silent wrong value is not, and suppressing this one by name cost the
  // three shapes below their notice entirely (B measured that on e1baa5f1).
  it('print(g) with a def above it: both notices are true, and neither claims the run assigned nothing', () => {
    const { notes, summaries } = run('def g():\n    return 1\nprint(g)'); // python3 prints <function g at ...>
    expect(notes.join(' | ')).toContain('printing a function object is not modelled');
    expect(notes.join(' | ')).toContain("the simulator's name table has no assignment for");
    expect(notes.join(' | ')).not.toContain('which this run never assigned');
    expect(summaries.join(' | ')).not.toContain('is not defined');
    expect(summaries.join(' | ')).not.toContain('NameError');
  });

  // the three shapes the early return silenced, measured on e1baa5f1 where all three printed 0 with no notice at all
  it('a lifted function read into a variable keeps its notice', () => {
    const { out, notes } = run('def g():\n    return 1\nx = g\nprint(x)'); // python3 prints <function g at ...>
    expect(out.join('\n')).toContain('0');
    expect(notes.join(' | ')).toContain("the simulator's name table has no assignment for");
  });

  it('a lifted function in an expression keeps its notice', () => {
    const { notes } = run('def g():\n    return 1\ny = g + 1\nprint(y)'); // python3: TypeError
    expect(notes.join(' | ')).toContain("the simulator's name table has no assignment for");
  });

  it('a forward read of a later def is refused, so the name-table notice has nothing left to say', () => {
    // python3: NameError. This shape used to print 0 and say the name table had no assignment for g; the read is now refused the
    // same way a forward call is refused (mpyForwardRead.test.ts), so the notice no longer fires for it. The other two shapes in
    // this block are reads of a def that is already above them and are unchanged.
    const { out, notes, summaries } = run('print(g)\ndef g():\n    return 1');
    expect(summaries.join(' | ')).toContain("NameError: name 'g' is not defined");
    expect(out.join('\n')).not.toContain('0');
    expect(notes.join(' | ')).not.toContain("the simulator's name table has no assignment for");
  });

  // Measured, not fixed here: print(E) after a class statement says NOTHING and prints [object Object] where python3 prints
  // <class ...>. A silent wrong value, a different gap from this row, pinned so the file does not imply this fix covers it.
  it('print(E) after a class statement says nothing today - a separate silent-wrong gap, pinned not fixed', () => {
    const { out, notes } = run('class E(Exception):\n    pass\nprint(E)'); // python3 prints <class ...>
    expect(out).toEqual(['[object Object]']);
    expect(notes).toEqual([]);
  });

  it('a name nothing really assigned says the name table has no assignment for it', () => {
    const { notes } = run('print(zz)'); // python3: NameError
    expect(notes.join(' | ')).toContain('the simulator\'s name table has no assignment for');
    expect(notes.join(' | ')).not.toContain('NameError');
  });
});

// Rows 9 and 12: the same rule at two runtime sites. A notice may name only what the site checked. The list method fallthrough
// used to say "with these arguments is not modelled" on every refusal, including sort() with no arguments at all, where the
// items are what went unsorted; and the shared listFull helper asserted a length overflow at callers that never computed a
// length (a list multiplied by a list, and a repeat count that is inf or nan). Measured on e96a11b7 before the change.
// Red on e96a11b7: the wording cases below fail there, because the old wording is emitted. The one exception is the length
// pin (len([1] * 20000)), which must pass on both sides - it is there to keep the true claim from being lost with the false
// ones - so it is not part of the red count.
describe('a notice names what the site refused, not a cause it did not check', () => {
  it('sort() of a list of strings does not blame the arguments', () => {
    const { out, notes } = run('x = ["b", "a"]\nx.sort()\nprint(x)'); // python3: ['a', 'b']
    expect(out.join('\n')).toContain("['b', 'a']");
    expect(notes.join(' | ')).toContain('sorting a list whose items are not all numbers is not modelled');
    expect(notes.join(' | ')).not.toContain('with these arguments');
  });

  it('extend() with a value that is not a list names that value', () => {
    const { out, notes } = run('x = [1]\nx.extend("ab")\nprint(x)'); // python3: [1, 'a', 'b']
    expect(out.join('\n')).toContain('[1]');
    expect(notes.join(' | ')).toContain('extend() with a value that is not a list is not modelled');
    expect(notes.join(' | ')).not.toContain('with these arguments');
  });

  it('a list method the simulator does not model names the method, not its arguments', () => {
    const { out, notes } = run('l = [1]\nprint(l.copy())'); // python3: [1]
    expect(out.join('\n')).toContain('None');
    expect(notes.join(' | ')).toContain('list.copy() is not modelled');
    expect(notes.join(' | ')).not.toContain('with these arguments');
  });

  it('list * list is a TypeError, not a length overflow', () => {
    const { out, notes } = run('l = [1]\nprint(l * [2])'); // python3: TypeError
    expect(out.join('\n')).toContain('[]');
    expect(notes.join(' | ')).toContain('multiplying a list by a list is a TypeError in MicroPython');
    expect(notes.join(' | ')).not.toContain('longer than 10000 items');
  });

  it('an inf or nan repeat count is not a length overflow', () => {
    const { out, notes } = run('l = [1]\nn = float("nan")\nprint(l * n)'); // python3: ValueError
    expect(out.join('\n')).toContain('[]');
    expect(notes.join(' | ')).toContain('cannot be a repeat count');
    expect(notes.join(' | ')).not.toContain('longer than 10000 items');
  });

  it('the length sentence stays where a length was computed', () => {
    const { notes } = run('l = [1]\nprint(len(l * 20000))'); // python3: 20000
    expect(notes.join(' | ')).toContain('the list would be longer than 10000 items');
  });
});

// The __note channel: skipNotice() passed its internal channel label to libcFail as the name, so every transpiler note was
// summarised "Python limit(): the simulator did not model this fully" - a function the program never called, on the line a
// person reads first. Measured on e1baa5f1: print(g) with a def above it produced exactly that one event and nothing else.
// The summary now says only what the site knows, the line the note stands for; the note's own text stays in the detail.
describe('a note summary names no function the program never called', () => {
  it('a note is summarised by its line, not by a channel label', () => {
    const { summaries } = run('l = [1, 2]\nprint([v for v in l])'); // python3: [1, 2]
    expect(summaries.join(' | ')).toContain('line 2: the simulator did not model this');
    expect(summaries.join(' | ')).not.toContain('Python limit');
  });

  // a pin that must pass on both sides: the detail was not the defect, and this keeps it from being trimmed away later
  it('the note itself is still in the detail, with the modelling sentence', () => {
    const { notes } = run('l = [1, 2]\nprint([v for v in l])');
    expect(notes.join(' | ')).toContain('a comprehension or generator expression');
    expect(notes.join(' | ')).toContain('did not model this fully');
  });

  // Condition on the change: the summary must not alter how many events fire or which are suppressed. This program raises
  // four note sites (two of them the same note, which dedupes) and two undefined-name notices; the count is 5 on the tree
  // before the summary change and 5 after it, measured on both, so the test pins the count rather than the wording.
  it('the summary change fires and suppresses exactly the same events', () => {
    const { summaries } = run('l = [1, 2]\nprint([v for v in l])\nd = {"a": 1}\nprint(d)\nt = (1, 2)\nprint(t)\nprint([v for v in l])');
    // the tuple line is silent since the literal slice, so it adds no summary: 4 events, 2 of them a modelling summary, both
    // measured on the literal branch with the same program
    expect(summaries.length).toBe(4);
    expect(summaries.filter((x) => /the simulator did not model this/.test(x)).length).toBe(2);
  });
});

// Row 10: the runtime could not give an int's .real or .imag, so n.real read as 0 where python3 gives 7, and the notice blamed
// the value ("a value or module the simulator does not model") for an int the simulator models perfectly well. Both attributes
// are defined by python3 for int and float (the value itself, and 0), so they are modelled now; the attributes python3 does not
// define the same way for both kinds (numerator, denominator) stay notices, and the notice names the attribute and the kind.
// Measured on 56d5e075 before the change: n = 7; print(n.real) printed 0 and named the value as unmodelled.
describe('a number attribute is modelled where python3 defines it, and named where it is not', () => {
  it('n.real is the number', () => {
    const { out, notes } = run('n = 7\nprint(n.real)'); // python3: 7
    expect(out.join('\n')).toContain('7');
    expect(notes, 'a value python3 defines, so no notice at all').toEqual([]);
  });

  it('n.imag is 0', () => {
    const { out, notes } = run('n = 7\nprint(n.imag)'); // python3: 0
    expect(out.join('\n')).toContain('0');
    expect(notes, 'a value python3 defines, so no notice at all').toEqual([]);
  });

  it('a number attribute that is not modelled names the attribute and the kind', () => {
    const { out, notes } = run('n = 7\nprint(n.numerator)'); // python3: 7
    expect(out.join('\n')).toContain('0');
    expect(notes.join(' | ')).toContain('reading the attribute "numerator" of a number is not modelled');
    expect(notes.join(' | ')).not.toContain('a value or module the simulator does not model');
  });
});
