// MicroPython: an f-string, or a .format() call, as the right operand of `in`. An f-string is expanded to "...".format() before the
// in rewrite runs; the rewrite used to take the text literal as the right operand and leave the call applied to the true/false
// result, so print("a" in f"abc") printed 0 with no notice at all. The rewrite no longer takes a text literal that a method is
// called on, so the in is left alone and a notice names the .format() call as not modelled. The value is still wrong, which is why
// these cases assert the notice and never the value. python3 expectations measured 2026-12-05.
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
const FMT_NOTICE = 'a .format() call as the right operand of in is not modelled';

describe('an f-string or a .format() call as the right operand of in', () => {
  // python prints True, False and True; the simulator cannot run the call there, so the floor is that it says so
  const CASES: Array<[string, string]> = [
    ['fstring_without_placeholder', 'print("a" in f"abc")'],
    ['fstring_with_placeholder', 'x = 1\nprint("a" in f"{x}")'],
    ['format_call', 'print("a" in "abc".format())'],
  ];
  for (const [name, src] of CASES) {
    for (const b of BOARDS) it(`${name} is loud, not 0 in silence (${b})`, () => {
      const r = run(src, b);
      expect(r.notices).toContain(FMT_NOTICE);
      expect(r.notices).toContain('an f-string is expanded to one before this stage');
      // the old behaviour: this exact shape printed 0 and said nothing
      expect(r.out).not.toEqual(['0']);
    });
  }
});

describe('the operand the rewrite still takes', () => {
  // the lookahead that refuses a call on a literal must not cost a prefixed literal or a plain one its rewrite
  const MODELLED: Array<[string, string, string]> = [
    ['text_in_text', 'print("a" in "abc")', 'True'],
    ['bytes_in_bytes', 'print(b"ab" in b"abc")', 'True'],
    ['byte_value_in_bytes', 'print(97 in b"ab")', 'True'],
    ['text_in_raw', 'print("a" in r"abc")', 'True'],
    ['number_in_list', 'print(3 in [1, 2])', 'False'],
  ];
  for (const [name, src, want] of MODELLED) {
    for (const b of BOARDS) it(`${name} answers python and stays quiet (${b})`, () => {
      const r = run(src, b);
      expect(r.out).toEqual([want]);
      expect(r.notices).toBe('');
    });
  }
});

describe('a call on a bytes literal on the right of in is loud', () => {
  for (const b of BOARDS) it(`print("a" in b"abc".decode()) (${b})`, () => {
    const r = run('print("a" in b"abc".decode())', b);
    expect(r.notices).toContain('the bytes method decode() is not modelled');
    expect(r.notices).toContain('an in test with this operand form');
  });
});

// the spaced shapes are loud and unrecorded until fw-mpy-bytes-value-still-loud named them; recorded, not fixed.
// The slice as the right operand of in without the space answers now: the slice rewrite turns b"ab"[0:1] into __slice(...)
// and the in rewrite hands that call to __in, so python3's False is what the test asserts and no in notice is raised.
describe('a bytes slice as the right operand of in, with and without the space before the bracket', () => {
  for (const b of BOARDS) {
    it(`a space before the bracket: print(b"ab" [1:2]) prints 98 (${b})`, () => {
      const r = run('print(b"ab" [1:2])', b);
      expect(r.out).toEqual(['98']);
      expect(r.notices).toContain('slicing a list or string (x[a:b]) is not modelled');
    });
    it(`a space before the bracket in an in test: print(1 in b"ab" [0:1]) prints 1 (${b})`, () => {
      const r = run('print(1 in b"ab" [0:1])', b);
      expect(r.out).toEqual(['1']);
      expect(r.notices).toContain('an in test with this operand form');
    });
    it(`a slice as the right operand of in, no space: print(1 in b"ab"[0:1]) is False (${b})`, () => {
      const r = run('print(1 in b"ab"[0:1])', b);
      expect(r.out).toEqual(['False']); // python3: b"ab"[0:1] is b'a', and 1 in b'a' is False
      expect(r.notices).not.toContain('an in test with this operand form');
    });
  }
});
