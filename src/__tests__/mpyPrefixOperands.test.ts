// MicroPython: a string prefix belongs to the literal after it, in every operand position. The `in` rewrite masked strings to
// placeholders and then matched the bare prefix letter as the operand, so b"ab" in b"abc" read 0 while the same form with a name on
// the right worked; the slice operand scan bailed on the prefix character. Every expectation is python3's output, measured 2026-12-05.
import { describe, expect, it } from 'vitest';
import { SimulationEngine } from '../simulation/simulationEngine';

function run(body: string, boardKind: string) {
  const e = new SimulationEngine({ format: 'tarboush-project', version: 1, exportedAt: '', name: 't', activeBoardId: 'b',
    boards: [{ id: 'b', boardKind, x: 0, y: 0, activeFileGroupId: 'g', languageMode: 'micropython', serialBaudRate: 115200, libraries: [] }],
    fileGroups: { g: [{ name: 'main.py', content: `${body}\n` }] }, components: [], wires: [] } as any);
  for (let i = 0; i < 6; i++) e.step(20);
  const out = ((Object.values(e.getSerialLogs() as Record<string, string>)[0] ?? '').split(/\r?\n/)).filter((l) => l !== '');
  const notices = (e.getProtocolEvents() as any[]).filter((x) => x.bus === 'Sim').map((x) => String(x.detail ?? x.summary)).join('|');
  return { out, notices };
}
const BOARDS = ['esp32-s3', 'rp2040-pico'];

describe('a prefixed literal as the right operand of in', () => {
  const CASES: Array<[string, string, string[]]> = [
    ['bytes_in_bytes_literal', 'print(b"ab" in b"abc")', ['True']],
    ['byte_value_in_bytes_literal', 'print(97 in b"ab")', ['True']],
    ['text_in_raw_literal', 'print("a" in r"abc")', ['True']],
    ['text_in_u_literal', 'print("a" in u"abc")', ['True']],
    ['bytes_in_list_literal', 'print(b"a" in [b"a"])', ['True']],
  ];
  for (const [name, src, want] of CASES) {
    for (const b of BOARDS) it(`${name} (${b})`, () => {
      const r = run(src, b);
      expect(r.out).toEqual(want);
      expect(r.notices).toBe('');
    });
  }
});

describe('a prefixed literal as the operand of a slice', () => {
  const CASES: Array<[string, string, string[]]> = [
    ['bytes_literal_slice', 'print(b"ab"[1:2])', ["b'b'"]],
    ['bytes_literal_reverse', 'print(b"ab"[::-1])', ["b'ba'"]],
    ['text_literal_slice', 'print("ab"[1:2])', ['b']],
  ];
  for (const [name, src, want] of CASES) {
    for (const b of BOARDS) it(`${name} (${b})`, () => expect(run(src, b).out).toEqual(want));
  }
});

describe('a real name that looks like a prefix is untouched', () => {
  for (const b of BOARDS) {
    it(`b = 5 then b + 1 is 6 (${b})`, () => expect(run('b = 5\nprint(b + 1)', b).out).toEqual(['6']));
    it(`r = 2 then r * 3 is 6 (${b})`, () => expect(run('r = 2\nprint(r * 3)', b).out).toEqual(['6']));
    it(`u = 1 then 3 in [1, 2] is False (${b})`, () => expect(run('u = 1\nprint(3 in [1, 2])', b).out).toEqual(['False']));
  }
});
