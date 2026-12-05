// MicroPython: a triple-quoted string is one literal. Read as a single-quoted string it ended at the second quote, so print("""ab""")
// printed nothing at all and b"""ab""" printed b''. Every expectation below is both python3's output for the same source and the output of the
// MicroPython 1.30.0-preview unix port built from cb9c46b, measured on 2026-12-05; the two agree on every case here. A newline inside the literal is not covered here: the pass that braces the statements splits the source by line before
// the tokenizer sees it, so a multi-line triple-quoted string is still wrong, and it is recorded as open rather than claimed here.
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
const CASES: Array<[string, string, string[]]> = [
  ['double_quoted_triple', 'print("""ab""")', ['ab']],
  ['single_quoted_triple', "print('''ab''')", ['ab']],
  ['bytes_triple', 'print(b"""ab""")', ["b'ab'"]],
  ['bytes_triple_len', 'print(len(b"""ab"""))', ['2']],
  ['docstring_then_code', '"""doc"""\nprint(1)', ['1']],
  ['triple_with_quotes_inside', 'print("""a\\"b""")', ['a"b']],
  ['single_quote_unchanged', 'print("ab")', ['ab']],
  ['one_char_still_a_char', "print(len('a'))", ['1']],
];
describe('a triple-quoted string is one literal, with python3 the expectation', () => {
  for (const [name, src, want] of CASES) {
    for (const b of BOARDS) it(`${name} on ${b}`, () => {
      const r = run(src, b);
      expect(r.out).toEqual(want);
      expect(r.notices).toBe('');
    });
  }
});
