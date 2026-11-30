// MicroPython: a chained comparison whose middle operand calls a program function is not rewritten (the call would run twice), so it is named loudly instead of giving C's (a < f(x)) < b silently.
// A middle operand that calls a side-effect-free builtin is rewritten and matches python3. Expected values are from python3.
import { describe, expect, it } from 'vitest';
import { SimulationEngine } from '../simulation/simulationEngine';

function run(body: string) {
  const e = new SimulationEngine({ format: 'tarboush-project', version: 1, exportedAt: '', name: 't', activeBoardId: 'b',
    boards: [{ id: 'b', boardKind: 'esp32-s3', x: 0, y: 0, activeFileGroupId: 'g', languageMode: 'micropython', serialBaudRate: 115200, libraries: [] }],
    fileGroups: { g: [{ name: 'main.py', content: `${body}\n` }] }, components: [], wires: [] } as any);
  for (let i = 0; i < 4; i++) e.step(20);
  const out = ((Object.values(e.getSerialLogs() as Record<string, string>)[0] ?? '').split(/\r?\n/)).filter((l) => l !== '');
  const notices = (e.getProtocolEvents() as any[]).filter((x) => x.bus === 'Sim').map((x) => String(x.summary) + ' ' + String(x.detail ?? '')).join('|');
  return { out, notices };
}
const NOTE = /chained comparison whose middle operand calls a program function/;
const F = 'def f(x):\n    return x + 1\n';

describe('a chained comparison with a program-function call in the middle', () => {
  it('print(1 < f(1) < 2) is named loudly', () => expect(run(F + 'print(1 < f(1) < 2)').notices).toMatch(NOTE));
  it('an if test is named loudly', () => expect(run(F + 'if 0 < f(5) < 3:\n    print("A")\nelse:\n    print("B")').notices).toMatch(NOTE));
  it('an assert-free assignment is named loudly', () => expect(run(F + 'ok = 0 < f(5) < 3\nprint(ok)').notices).toMatch(NOTE));
  it('a len() middle operand is computed (True), no note', () => { const r = run('print(1 < len("ab") < 3)'); expect(r.out).toEqual(['True']); expect(r.notices).not.toMatch(NOTE); });
  it('a plain chain has no note', () => { const r = run('x = 2\nprint(1 < x < 3, 3 < x < 5)'); expect(r.out).toEqual(['True False']); expect(r.notices).not.toMatch(NOTE); });
  it('a call at the end of a chain (not in the middle) has no note and is right (False)', () => { const r = run(F + 'print(1 < 2 < f(1))'); expect(r.out).toEqual(['False']); expect(r.notices).not.toMatch(NOTE); });
  it('a call in a non-chain comparison has no note', () => { const r = run(F + 'print(f(1) < 3)'); expect(r.out).toEqual(['True']); expect(r.notices).not.toMatch(NOTE); });
});
