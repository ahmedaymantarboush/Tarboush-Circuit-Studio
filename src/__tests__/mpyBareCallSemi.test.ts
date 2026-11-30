// MicroPython: a bare int(...) / float(...) call after a top-level `;` runs (and raises) like one at the start of a line.
// Expected values are from python3 running the same lines.
import { describe, expect, it } from 'vitest';
import { SimulationEngine } from '../simulation/simulationEngine';

function run(body: string) {
  const e = new SimulationEngine({ format: 'tarboush-project', version: 1, exportedAt: '', name: 't', activeBoardId: 'b',
    boards: [{ id: 'b', boardKind: 'esp32-s3', x: 0, y: 0, activeFileGroupId: 'g', languageMode: 'micropython', serialBaudRate: 115200, libraries: [] }],
    fileGroups: { g: [{ name: 'main.py', content: `${body}\n` }] }, components: [], wires: [] } as any);
  for (let i = 0; i < 4; i++) e.step(20);
  return ((Object.values(e.getSerialLogs() as Record<string, string>)[0] ?? '').split(/\r?\n/)).filter((l) => l !== '');
}
describe('a bare int()/float() after a semicolon', () => {
  it('raises ValueError caught by try/except (python3: caught)', () => expect(run("try:\n    print(1); int('q')\nexcept ValueError:\n    print('caught')")).toEqual(['1', 'caught']));
  it('at the start of a line still raises (python3: caught)', () => expect(run("try:\n    int('q'); print(1)\nexcept ValueError:\n    print('caught')")).toEqual(['caught']));
  it('after an assignment and a semicolon raises (python3: caught)', () => expect(run("try:\n    x = 2; int('q')\nexcept ValueError:\n    print('caught')")).toEqual(['caught']));
  it('a valid call after a semicolon does not raise (python3: 1, 2)', () => expect(run("print(1); int('7')\nprint(2)")).toEqual(['1', '2']));
  it('a semicolon inside a string is not a separator (python3: a;b, 2)', () => expect(run("print('a;b'); int('5')\nprint(2)")).toEqual(['a;b', '2']));
  it('two bare calls after semicolons: the second raises (python3: caught)', () => expect(run("try:\n    print(1); int('1'); int('q')\nexcept ValueError:\n    print('caught')")).toEqual(['1', 'caught']));
});
