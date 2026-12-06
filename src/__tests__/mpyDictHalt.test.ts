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
    expect(notes.some((n) => /a dict or set literal/.test(n))).toBe(true); // and it is still said, once
  });

  for (const [name, code] of CONSTRUCTS) {
    it(`continues after ${name}`, () => {
      const { out } = run(`print('a')\n${code}\nprint('b')`);
      expect(out[0]).toBe('a');
      expect(out[out.length - 1]).toBe('b');
    });
  }

  it('a skipped for loop does not run its body', () => {
    const { out } = run("print('a')\nfor k in {'x': 1}:\n    print('body')\nprint('b')");
    expect(out).toEqual(['a', 'b']); // no 'body' line: the loop was skipped, not run with a wrong iterable
  });

  it('what still works keeps working: a dict literal inside a def does not stop the caller', () => {
    const { out } = run("def g():\n    y = {'a': 1}\n    return 7\nprint(g())\nprint('b')");
    expect(out).toContain('b');
  });
});
