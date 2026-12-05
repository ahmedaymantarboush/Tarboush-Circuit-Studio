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
  return { out };
}
const BOARDS = ['esp32-s3', 'rp2040-pico'];

const VALUES: Array<[string, string, string[]]> = [
  ['print_bytes', 'print(b"ab")', ["b'ab'"]],
  ['print_single_quote', "print(b'ab')", ["b'ab'"]],
  ['len_bytes', 'print(len(b"ab"))', ['2']],
  ['index_first', 'print(b"ab"[0])', ['97']],
  ['index_last', 'print(b"ab"[-1])', ['98']],
  ['slice_bytes', 'print(b"ab"[1:2])', ["b'b'"]],
  ['utf8_escape_repr', 'print(b"\\xc3\\xa9")', ["b'\\xc3\\xa9'"]],
  ['utf8_escape_len', 'print(len(b"\\xc3\\xa9"))', ['2']],
  ['tab_repr', 'print(b"a\\tb")', ["b'a\\tb'"]],
  ['nul_repr', 'print(b"\\x00")', ["b'\\x00'"]],
  ['eq_text_is_false', 'print(b"ab" == "ab")', ['False']],
  ['eq_bytes_is_true', 'print(b"ab" == b"ab")', ['True']],
  ['ne_bytes_is_true', 'print(b"ab" != b"ac")', ['True']],
  ['bool_empty', 'print(bool(b""))', ['False']],
  ['bool_one', 'print(bool(b"a"))', ['True']],
  ['iter_bytes', 'for v in b"ab":\n    print(v)', ['97', '98']],
  ['var_index', 'x = b"ab"\nprint(x[0])', ['97']],
  ['param_index', 'def f(v):\n    return v[0]\nprint(f(b"ab"))', ['97']],
  ['list_element', 'v = [b"ab"]\nprint(v[0][0])', ['97']],
  ['alias_index', 'x = b"ab"\ny = x\nprint(y[1])', ['98']],
  ['plain_string_unchanged', 'print("ab")', ['ab']],
];

describe('a bytes literal is a bytes value, with python3 the expectation', () => {
  for (const [name, src, want] of VALUES) {
    for (const b of BOARDS) it(`${name} on ${b}`, () => expect(run(src, b).out).toEqual(want));
  }
});
