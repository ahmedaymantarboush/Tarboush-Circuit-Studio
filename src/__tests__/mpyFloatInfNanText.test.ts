// MicroPython: float("inf"), float("-inf"), float("infinity"), float("nan") in any case, with surrounding spaces. They used to be loud (0 plus a notice that
// inf/nan are not modelled); now they give the value. Checked with isinf/isnan/comparisons, never by printing (see mpyMathInfNan.test.ts).
// Expected from python3 3.10.12. Not run on the MicroPython unix port or a board.
import { describe, expect, it } from 'vitest';
import { SimulationEngine } from '../simulation/simulationEngine';

function run(body: string) {
  const e = new SimulationEngine({ format: 'tarboush-project', version: 1, exportedAt: '', name: 'clo', activeBoardId: 'b',
    boards: [{ id: 'b', boardKind: 'esp32-s3', x: 0, y: 0, activeFileGroupId: 'g', languageMode: 'micropython', serialBaudRate: 115200, libraries: [] }],
    fileGroups: { g: [{ name: 'main.py', content: `import math\n${body}\n` }] }, components: [], wires: [] } as any);
  for (let i = 0; i < 4; i++) e.step(20);
  const out = ((Object.values(e.getSerialLogs() as Record<string, string>)[0] ?? '').split(/\r?\n/)).filter((l) => l !== '');
  const notices = (e.getProtocolEvents() as any[]).filter((x) => x.bus === 'Sim').map((x) => String(x.summary) + ' ' + String(x.detail ?? ''));
  return { out, notices };
}
const cases: Array<[string, string]> = [
  ['math.isinf(float("inf"))', 'True'], ['float("inf") > 0', 'True'], ['float("-inf") < 0', 'True'], ['float("+inf") > 0', 'True'],
  ['math.isinf(float("Infinity"))', 'True'], ['float("-Infinity") < 0', 'True'], ['math.isinf(float("INF"))', 'True'], ['math.isinf(float("  inf  "))', 'True'],
  ['math.isnan(float("nan"))', 'True'], ['math.isnan(float("NaN"))', 'True'], ['math.isnan(float("-nan"))', 'True'], ['float("nan") == float("nan")', 'False'],
  ['float("inf") == math.inf', 'True'], ['float("1.5") + 1', '2.5'],
];
describe('float() of inf and nan text', () => {
  for (const [expr, want] of cases) it(`print(${expr}) is ${want}`, () => expect(run(`print(${expr})`)).toEqual({ out: [want], notices: [] }));
  it('text that is not a number is still loud', () => {
    const r = run('print(float("infx"))');
    expect(r.out).not.toEqual(['inf']);
    expect(r.notices.join('|')).toContain('float() of text that is not a plain number');
  });
});
