// MicroPython: min() and max() of two or more text values return the operand itself. Expected text from python3 3.10.12 on the authoring box; not run on the MicroPython unix port.
import { describe, expect, it } from 'vitest';
import { SimulationEngine } from '../simulation/simulationEngine';

function run(body: string) {
  const e = new SimulationEngine({ format: 'tarboush-project', version: 1, exportedAt: '', name: 'clo', activeBoardId: 'b',
    boards: [{ id: 'b', boardKind: 'esp32-s3', x: 0, y: 0, activeFileGroupId: 'g', languageMode: 'micropython', serialBaudRate: 115200, libraries: [] }],
    fileGroups: { g: [{ name: 'main.py', content: `${body}\n` }] }, components: [], wires: [] } as any);
  for (let i = 0; i < 4; i++) e.step(20);
  const out = ((Object.values(e.getSerialLogs() as Record<string, string>)[0] ?? '').split(/\r?\n/)).filter((l) => l !== '');
  const notices = (e.getProtocolEvents() as any[]).filter((x) => x.bus === 'Sim').map((x) => String(x.summary));
  return { out, notices };
}
const cases: Array<[string, string]> = [
  ['min("b", "a")', 'a'], ['max("b", "a")', 'b'], ['max("a", "b", "c")', 'c'], ['min("c", "a", "b")', 'a'],
  ['min("abc", "abd")', 'abc'], ['max("Z", "a")', 'a'], ['min("a", "a")', 'a'], ['max("ab", "b")', 'b'],
];
describe('min and max of text', () => {
  for (const [expr, want] of cases) it(`print(${expr}) is ${want}`, () => expect(run(`print(${expr})`)).toEqual({ out: [want], notices: [] }));
  // an astral character against U+FFFF: python3 gives max U+1F600 and min U+FFFF; comparing UTF-16 units gave the reverse
  it('code point order, not UTF-16 unit order', () => expect(run('print(max("\\uffff", "\\U0001F600") == "\\U0001F600")\nprint(min("\\uffff", "\\U0001F600") == "\\uffff")\nprint(max("a\\U0001F600", "a\\uffff") == "a\\U0001F600")')).toEqual({ out: ['True', 'True', 'True'], notices: [] }));
  it('variables', () => expect(run('x = "q"\ny = "b"\nprint(max(x, y))\nprint(min(x, y))')).toEqual({ out: ['q', 'b'], notices: [] }));
  it('numbers still work', () => expect(run('print(min(1, 2))\nprint(max(3, 2, 5))')).toEqual({ out: ['1', '5'], notices: [] }));
});
