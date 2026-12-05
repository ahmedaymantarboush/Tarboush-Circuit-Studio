// MicroPython: a bytes literal is a bytes value, not text. Every expectation below is python3's output for the same source,
// measured on 2026-12-05 and reproducible with the one-liners in the comments. The payload is one character per byte, because
// b"\xc3\xa9" is two bytes and python prints b'\xc3\xa9'.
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

const VALUES: Array<[string, string, string[]]> = [
  ['print_bytes', 'print(b"ab")', ["b'ab'"]],
  ['print_single_quote', "print(b'ab')", ["b'ab'"]],
  ['len_bytes', 'print(len(b"ab"))', ['2']],
  // python3: b = b"ab"; print(b[1:2]) -> b'b'; print(b[::-1]) -> b'ba'. The slice goes through a name because the converter does
  // not rewrite a slice whose operand is a literal; that shape is the loud case below, and it is the same for a string.
  ['slice_bytes', 'b = b"ab"\nprint(b[1:2])', ["b'b'"]],
  ['slice_reverse', 'b = b"ab"\nprint(b[::-1])', ["b'ba'"]],
  ['index_first', 'print(b"ab"[0])', ['97']],
  ['index_last', 'print(b"ab"[-1])', ['98']],
  ['utf8_escape_repr', 'print(b"\\xc3\\xa9")', ["b'\\xc3\\xa9'"]],
  ['utf8_escape_len', 'print(len(b"\\xc3\\xa9"))', ['2']],
  ['tab_repr', 'print(b"a\\tb")', ["b'a\\tb'"]],
  ['nul_repr', 'print(b"\\x00")', ["b'\\x00'"]],
  ['eq_text_is_false', 'print(b"ab" == "ab")', ['False']],
  ['eq_bytes_is_true', 'print(b"ab" == b"ab")', ['True']],
  ['ne_bytes_is_true', 'print(b"ab" != b"ac")', ['True']],
  ['bool_empty', 'print(bool(b""))', ['False']],
  ['bool_one', 'print(bool(b"a"))', ['True']],
  ['var_index', 'x = b"ab"\nprint(x[0])', ['97']],
  ['param_index', 'def f(v):\n    return v[0]\nprint(f(b"ab"))', ['97']],
  ['list_element', 'v = [b"ab"]\nprint(v[0][0])', ['97']],
  ['alias_index', 'x = b"ab"\ny = x\nprint(y[1])', ['98']],
  ['plain_string_unchanged', 'print("ab")', ['ab']],
  // python3: b"ab" + b"cd" -> b'abcd'; b"ab" * 2 -> b'abab'; 2 * b"ab" -> b'abab'; b"ab" * 0 -> b''
  ['concat', 'print(b"ab" + b"cd")', ["b'abcd'"]],
  ['aug_concat', 'x = b"ab"\nx += b"c"\nprint(x)', ["b'abc'"]],
  ['repeat', 'print(b"ab" * 2)', ["b'abab'"]],
  ['repeat_reversed', 'print(2 * b"ab")', ["b'abab'"]],
  ['repeat_zero', 'print(b"ab" * 0)', ["b''"]],
  // python3: b"ab" < b"ac" -> True; b"ab" <= b"ab" -> True; b"b" > b"a" -> True
  ['order_lt', 'print(b"ab" < b"ac")', ['True']],
  ['order_le', 'print(b"ab" <= b"ab")', ['True']],
  ['order_gt', 'print(b"b" > b"a")', ['True']],
];

describe('a bytes literal is a bytes value, with python3 the expectation', () => {
  for (const [name, src, want] of VALUES) {
    for (const b of BOARDS) it(`${name} on ${b}`, () => expect(run(src, b).out).toEqual(want));
  }
});

// The old notices said a bytes literal was modelled as text. It is not any more, so none of these shapes may say it.
describe('a bytes value is quiet, because it is modelled', () => {
  const QUIET = [
    'print(b"ab")', 'print(len(b"ab"))', 'print(b"ab"[0])', 'print(b"ab" == "ab")', 'print(b"ab" == b"ab")',
    'x = b"ab"\nprint(x[0])', 'print(bool(b""))', 'print(b"a\\tb")', 'print(b"\\x00")',
    'print(b"ab" + b"cd")', 'print(b"ab" * 2)', 'print(b"ab" < b"ac")',
  ];
  for (const src of QUIET) {
    for (const b of BOARDS) it(`${JSON.stringify(src)} on ${b}`, () => expect(run(src, b).notices).toBe(''));
  }
});

// One core shape is still not modelled: a for loop over a bytes value. It was already loud for a plain string before bytes was a
// value, so it stays loud here and the row records it rather than this slice pretending to model iteration.
describe('a for loop over a bytes value is still loud, and says so', () => {
  for (const b of BOARDS) {
    it(`for v in b"ab" says the loop is not modelled (${b})`, () => {
      expect(run('for v in b"ab":\n    print(v)', b).notices).toMatch(/for loop over something other than range\(\)/);
    });
    // the same loop over a plain string, so the gap is shown to be about loops and not about bytes
    it(`for v in "ab" says the same thing (${b})`, () => {
      expect(run('for v in "ab":\n    print(v)', b).notices).toMatch(/for loop over something other than range\(\)/);
    });
    // a slice whose operand is a bytes literal is rewritten now (mpyPrefixOperands pins the value); it must not be loud either
    it(`a slice of a bytes literal is modelled (${b})`, () => {
      expect(run('print(b"ab"[1:2])', b).out).toEqual(["b'b'"]);
      expect(run('print(b"ab"[1:2])', b).notices).toBe('');
    });
    // a plain string literal IS rewritten and slices correctly, so the literal-operand gap is about a prefixed literal: the
    // converter does not recognise b"..." as a sliceable operand, and it says so instead of going quiet
    // python3: b"ab" + "cd" raises TypeError (can't concat str to bytes); b"ab" * 1.5 raises TypeError
    it(`bytes plus text is a TypeError, not a quiet NaN (${b})`, () => {
      const r = run('print(b"ab" + "cd")', b);
      expect(r.out).toEqual(['0']);
      expect(r.notices).toMatch(/cannot be combined with text or a number using \+/);
      expect(r.notices).not.toMatch(/NaN/);
    });
    // python3: b"ab".decode() -> 'ab'; b"ab".hex() -> '6162'; b"ab" % 3 -> b"ab"; b"ab" - b"a" -> TypeError
    it(`a bytes method is loud, not a quiet 0 (${b})`, () => {
      for (const m of ['decode', 'hex', 'upper']) {
        const r = run(`print(b"ab".${m}())`, b);
        expect(r.notices).toMatch(new RegExp(`the bytes method ${m}\\(\\) is not modelled`));
      }
    });
    it(`bytes % on a variable is loud (${b})`, () => {
      expect(run('x = b"ab"\nprint(x % 3)', b).notices).toMatch(/formatting a bytes value with % is not modelled/);
    });
    it(`bytes minus bytes is a TypeError (${b})`, () => {
      expect(run('x = b"ab"\nprint(x - b"a")', b).notices).toMatch(/not defined for two bytes values/);
    });
    it(`bytes += text is a TypeError, not a quiet NaN (${b})`, () => {
      const r = run('x = b"ab"\nx += "cd"\nprint(x)', b);
      expect(r.notices).toMatch(/cannot be used on a bytes value with this operand/);
      expect(r.out.join('')).not.toMatch(/NaN/);
    });
    it(`bytes repeated by a float is a TypeError (${b})`, () => {
      expect(run('print(b"ab" * 1.5)', b).notices).toMatch(/repeats only by a whole number/);
    });
    it(`bytes compared with text is a TypeError (${b})`, () => {
      expect(run('print(b"ab" < "ac")', b).notices).toMatch(/cannot be compared with </);
    });
    it(`a slice of a string literal still works (${b})`, () => {
      expect(run('print("ab"[1:2])', b).out).toEqual(['b']);
      expect(run('print("ab"[1:2])', b).notices).toBe('');
    });
  }
});
