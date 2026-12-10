// MicroPython: a statement the transpiler cannot model used to be emitted as raw C, which the C parser then stopped
// on: the notice said "skipped" while the whole rest of the program silently did not run. A dict/set literal statement
// and a `for` loop over a dict literal were the two shapes that halted. Now the statement (or the whole loop) is
// skipped, its one notice is still raised, and execution carries on.
// Accuracy label: generic-model (the interpreter is a source-level model). Windows, macOS and real hardware: UNVERIFIED.
import { describe, expect, it } from 'vitest';
import { SimulationEngine } from '../simulation/simulationEngine';

function run(body: string) {
  const e = new SimulationEngine({ format: 'tarboush-project', version: 1, exportedAt: '', name: 't', activeBoardId: 'b',
    boards: [{ id: 'b', boardKind: 'esp32-s3', x: 0, y: 0, activeFileGroupId: 'g', languageMode: 'micropython', serialBaudRate: 115200, libraries: [] }],
    fileGroups: { g: [{ name: 'main.py', content: `${body}\n` }] }, components: [], wires: [] } as any);
  for (let i = 0; i < 6; i++) e.step(20);
  const out = ((e.getSerialLogs().b ?? '') as string).split(/\r?\n/).filter((l) => l !== '');
  const notes = (e.getProtocolEvents() as any[]).filter((x) => x.bus === 'Sim').map((x) => String(x.detail ?? ''));
  return { out, notes };
}

/** Every construct that used to stop the program: 'b' must print after each of them. */
const CONSTRUCTS: Array<[string, string]> = [
  ['a dict literal assignment', "y = {1: 2}"],
  ['a dict literal as a call argument', "print({'a': 1})"],
  ['a dict literal then a read of it', "y = {'a': 1}\nprint(y)"],
  ['a set literal assignment', "s = {1, 2}"],
  ['a for loop over a dict literal', "for k in {1: 2}:\n    print(k)"],
  ['a for loop over a dict literal with a body that has side effects', "for k in {'x': 1}:\n    print('body')"],
];

describe('a statement the transpiler cannot model no longer stops the program', () => {
  it('the reported repro: print a, y = {1: 2}, print b', () => {
    const { out, notes } = run("print('a')\ny = {1: 2}\nprint('b')");
    expect(out).toEqual(['a', 'b']); // b runs: the rest of the program is not lost
    // said once: one notice for the one literal, not one per line of the program
    expect(notes.filter((n) => /a dict or set literal/.test(n))).toHaveLength(1);
  });

  for (const [name, code] of CONSTRUCTS) {
    it(`continues after ${name}`, () => {
      const { out } = run(`print('a')\n${code}\nprint('b')`);
      expect(out[0]).toBe('a');
      expect(out[out.length - 1]).toBe('b');
    });
  }

  it('a skipped for loop does not run its body', () => {
    const { out, notes } = run("print('a')\nfor k in {'x': 1}:\n    print('body')\nprint('b')");
    expect(out).toEqual(['a', 'b']); // no 'body' line: the loop was skipped, not run with a wrong iterable
    expect(notes.some((n) => /a for loop over a dict or set literal .* the loop was skipped/.test(n))).toBe(true); // and it says which of the two things happened
  });

  it('a line whose only statement is the literal says the statement was skipped, not the whole line', () => {
    const { out, notes } = run("print('a')\nd = {1: 2}\nprint('b')");
    expect(out).toEqual(['a', 'b']);
    const dictNotes = notes.filter((n) => /a dict or set literal/.test(n));
    expect(dictNotes).toHaveLength(1);
    expect(dictNotes[0]).toMatch(/the statement was skipped/);
    expect(dictNotes[0]).not.toMatch(/whole line/);
  });

  it('a dict statement that shares its line with a later statement says the whole line went', () => {
    const { out, notes } = run("print('a')\nx = {1: 2}; print('b')");
    expect(out).toEqual(['a']); // python prints a and b; the rest of the line is dropped here, so the notice has to name it
    expect(notes.some((n) => /a dict or set literal .* the whole line was skipped/.test(n))).toBe(true);
  });

  it('a dict statement that comes after a statement on the same line says the whole line went, not just the rest', () => {
    // print('a') is BEFORE the literal and is dropped too: a notice that only mentions "the rest of that line" is false here.
    const { out, notes } = run("print('a'); x = {1: 2}");
    expect(out).toEqual([]);
    expect(notes.some((n) => /a dict or set literal .* the whole line was skipped/.test(n))).toBe(true);
  });

  it('the same, with a call before the literal', () => {
    const { out, notes } = run("print(len('ab')); d = {'a': 1}");
    expect(out).toEqual([]);
    expect(notes.some((n) => /a dict or set literal .* the whole line was skipped/.test(n))).toBe(true);
  });

  it('a dict literal spanning several lines no longer stops the file', () => {
    // On eecfee37 this printed 'a' and then nothing: the raw literal stopped the C parser. The opening line carries the brace
    // and is skipped; the closing line carries it too.
    const { out } = run("print('a')\nd = {\n  1: 2,\n  3: 4\n}\nprint('b')");
    expect(out).toEqual(['a', 'b']);
  });

  it('what still works keeps working: a dict literal inside a def does not stop the caller', () => {
    const { out } = run("def g():\n    y = {'a': 1}\n    return 7\nprint(g())\nprint('b')");
    expect(out).toContain('b');
  });
});
