// MicroPython: an elif after an if whose condition carries an `in` test with a set or dict operand used to run
// alongside the if branch (both bodies printed), where python3 never evaluates the elif because the if condition is
// true. The row that recorded it is fw-mpy-elif-runs-both-branches, measured on 7ba0c029. At a9390c701 the in test with
// a set/dict operand is a modelled value, so the elif is never reached; these cases pin that, and the two modelled
// controls pin that the elif still runs when the if condition is false.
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

/** python3: a, y, b for every shape whose if condition is true; a, z, b when it is false. */
const CASES: Array<[string, string, string[]]> = [
  ['a set literal operand in the if condition', "if 1 in {1}: print('y')\nelif 2 in [2]: print('z')", ['a', 'y', 'b']],
  ['a dict literal operand in the if condition', "if 1 in {1: 2}: print('y')\nelif 2 in [2]: print('z')", ['a', 'y', 'b']],
  ['a modelled list operand, if true (control)', "if 1 in [1]: print('y')\nelif 2 in [2]: print('z')", ['a', 'y', 'b']],
  ['a modelled list operand, if false (control)', "if 5 in [1]: print('y')\nelif 2 in [2]: print('z')", ['a', 'z', 'b']],
];

describe('an elif after an in test with a set or dict operand', () => {
  for (const [name, body, expected] of CASES) {
    it(`${name} runs exactly the branch python3 runs`, () => {
      const { out } = run(`print('a')\n${body}\nprint('b')`);
      // out equality, not a contains check: a body that runs on top of the if branch adds its own line
      expect(out).toEqual(expected);
    });
  }
});
