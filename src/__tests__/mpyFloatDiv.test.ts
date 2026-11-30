// MicroPython: floor division and remainder with a float operand give a float in python (7.0 // 2 is 3.0, 7.0 % 2 is 1.0). The simulator keeps no int/float
// types, so the value prints without ".0"; that is the documented whole-number float limit, and it is now noted for // and % as for + - * /.
import { describe, expect, it } from 'vitest';
import { SimulationEngine } from '../simulation/simulationEngine';

function run(body: string) {
  const e = new SimulationEngine({ format: 'tarboush-project', version: 1, exportedAt: '', name: 't', activeBoardId: 'b',
    boards: [{ id: 'b', boardKind: 'esp32-s3', x: 0, y: 0, activeFileGroupId: 'g', languageMode: 'micropython', serialBaudRate: 115200, libraries: [] }],
    fileGroups: { g: [{ name: 'main.py', content: `${body}\n` }] }, components: [], wires: [] } as any);
  for (let i = 0; i < 4; i++) e.step(20);
  const out = ((Object.values(e.getSerialLogs() as Record<string, string>)[0] ?? '').split(/\r?\n/)).filter((l) => l !== '');
  const notices = (e.getProtocolEvents() as any[]).filter((x) => x.bus === 'Sim').map((x) => String(x.summary) + ' ' + String(x.detail ?? ''));
  return { out, notices };
}
const NOTED = (src: string, out: string[]) => { const r = run(src); expect(r.out).toEqual(out); expect(r.notices.join('|')).toMatch(/float/i); };

describe('float // and % are noted (python3 prints 3.0 3.0 3.0 1.0 1.5)', () => {
  it('float // int', () => NOTED('print(7.0 // 2)', ['3']));
  it('int // float', () => NOTED('print(7 // 2.0)', ['3']));
  it('float // int, fractional left', () => NOTED('print(7.5 // 2)', ['3']));
  it('float % int', () => NOTED('print(7.0 % 2)', ['1']));
  it('LIMIT: a variable that holds a float is not tracked, so x // 2 prints 3 silently (python3: 3.0); see ledger fw-mpy-float-whole-number-silent', () => { const r = run('x = 7.0\nprint(x // 2)'); expect(r.out).toEqual(['3']); expect(r.notices).toEqual([]); });
  it('a fractional remainder is exact and not noted', () => { const r = run('print(7.5 % 2)'); expect(r.out).toEqual(['1.5']); expect(r.notices).toEqual([]); });
  it('integer // and % print as python does (3 1), with no float note', () => { const r = run('print(7 // 2)\nprint(7 % 3)'); expect(r.out).toEqual(['3', '1']); expect(r.notices).toEqual([]); });
});
