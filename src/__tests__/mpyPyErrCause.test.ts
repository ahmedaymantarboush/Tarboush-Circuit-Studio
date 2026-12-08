// Row 13: pyErr keeps a real error from being judged when the simulator cannot be sure it is real, and there are two
// different reasons that can happen. An earlier statement was skipped (the simulator does not model it), so what this
// statement sees is unknown; or a value this statement used could not be computed, and that value may be what failed.
// One message for both told the user the wrong thing on the first: after a skipped statement, `print(1 // 0)` said a value
// in that statement could not be computed, and nothing in it was.
//
// The suppression itself is unchanged and is asserted here too: the error is not raised, and the program goes on.
// Red on 15edb641: the skipped-statement case fails there (one sentence covered both causes); the statement's-own-uncomputed-value
// case and the clean-program case pass on both trees and are pins. Red on f3c5761c: the two class-attribute cases fail there,
// because the class attribute selected the skip sentence.
// Accuracy label: generic-model. Windows, macOS and real hardware: UNVERIFIED.
import { describe, expect, it } from 'vitest';
import { SimulationEngine } from '../simulation/simulationEngine';

function run(body: string) {
  const e = new SimulationEngine({ format: 'tarboush-project', version: 1, exportedAt: '', name: 't', activeBoardId: 'b',
    boards: [{ id: 'b', boardKind: 'esp32-s3', x: 0, y: 0, activeFileGroupId: 'g', languageMode: 'micropython', serialBaudRate: 115200, libraries: [] }],
    fileGroups: { g: [{ name: 'main.py', content: `${body}\n` }] }, components: [], wires: [] } as any);
  for (let i = 0; i < 8; i++) e.step(20);
  const out = ((e.getSerialLogs().b ?? '') as string).split(/\r?\n/).filter((l) => l !== '');
  const notes = (e.getProtocolEvents() as any[]).filter((x) => x.bus === 'Sim').map((x) => String(x.detail ?? ''));
  return { out, notes };
}

const TAINT = /could not compute a value this statement uses/;
const SKIP = /an earlier statement was skipped/;
const CLASS_ATTR = /a value the simulator could not compute earlier in this run may be what failed here/;

describe('a suppressed error names the cause that is actually there', () => {
  it('after a skipped statement: names the skip, and does not claim this statement used an uncomputable value', () => {
    const { out, notes } = run("z = [x for x in range(3)]\nprint(1 // 0)\nprint('after')");
    const err = notes.filter((n) => /was not raised/.test(n));
    expect(err).toHaveLength(1);
    expect(err[0]).toMatch(SKIP);
    expect(err[0]).not.toMatch(TAINT);
    expect(out).toEqual(['0', 'after']); // the error was not raised: print() showed the fallback and the program went on
  });

  it('when this statement used a value the simulator could not compute: names that, and does not blame a skip', () => {
    const { out, notes } = run("x = sys.version\na = []\nprint(a[x + 9])\nprint('after')");
    const err = notes.filter((n) => /was not raised/.test(n));
    expect(err).toHaveLength(1);
    expect(err[0]).toMatch(TAINT);
    expect(err[0]).not.toMatch(SKIP);
    expect(out).toEqual(['0', 'after']);
  });

  // fbGlobal has two setters - __note (a skipped statement) and __classattr (a class attribute that could not be computed) -
  // and before this the class-attribute one selected the skip sentence, claiming a skip that never happened. These two cases
  // assert the notice text, not the output, which is the hole that let it through: mpyTaint.test.ts drives the same
  // suppression through five shapes and asserts only what the program printed.
  it('a class attribute that could not be computed: names that, and never claims a skip', () => {
    const { out, notes } = run("class C:\n    a = sys.version\nprint(1 // 0)\nprint('after')");
    const err = notes.filter((n) => /was not raised/.test(n));
    expect(err).toHaveLength(1);
    expect(err[0]).toMatch(CLASS_ATTR);
    expect(err[0]).not.toMatch(SKIP);
    expect(err[0]).not.toMatch(TAINT);
    expect(out).toEqual(['0', 'after']);
  });

  it('a class attribute built from an unmodelled call: names the class attribute cause, never a skip', () => {
    const { notes } = run("class A:\n    n = len(sorted([1, 2]))\nprint(100 // A.n)\nprint('after')");
    const err = notes.filter((n) => /was not raised/.test(n));
    expect(err).toHaveLength(1);
    expect(err[0]).toMatch(CLASS_ATTR);
    expect(err[0]).not.toMatch(SKIP);
  });

  it('a real error in a clean program is still raised, not turned into a notice', () => {
    const { out, notes } = run("print('a')\nprint(1 // 0)\nprint('b')");
    expect(notes.filter((n) => /was not raised/.test(n))).toHaveLength(0);
    expect(out[0]).toBe('a');
    expect(out.join('\n')).toMatch(/Traceback \(most recent call last\):/);
    expect(out.join('\n')).toMatch(/ZeroDivisionError/);
    expect(out).not.toContain('b'); // the program stopped
  });
});
