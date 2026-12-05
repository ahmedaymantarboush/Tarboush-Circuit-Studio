// MicroPython: a string escape is decoded the way python decodes it. The tokenizer used to decode only \n \r \t \0 and the quote
// escapes, and for every other escape it dropped the backslash and kept the next character: \x41 became x41, \101 became 101,
// \u00e9 became u00e9, and \q lost a backslash python keeps. print and len were both wrong, with no notice.
//
// Expected values are from python3 running the same lines (measured 2026-12-05): "a\x41" is aA, "a\101" is aA, "a\u00e9" is aé,
// "a\q" is the three characters a \ q, and \a \b \v \f are the control characters.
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

// [name, source, expected output]
const CASES: Array<[string, string, string]> = [
  ['hex_escape', 'print("a\\x41")', 'aA'],
  ['hex_escape_len', 'print(len("a\\x41"))', '2'],
  ['octal_escape', 'print("a\\101")', 'aA'],
  ['octal_escape_len', 'print(len("a\\101"))', '2'],
  ['unicode_escape_len', 'print(len("a\\u00e9"))', '2'],
  ['unknown_escape_keeps_backslash', 'print(len("a\\q"))', '3'],
  ['escaped_backslash', 'print(len("a\\\\b"))', '3'],
  ['bell_len', 'print(len("a\\a"))', '2'],
  ['backspace_len', 'print(len("a\\b"))', '2'],
  ['vtab_len', 'print(len("a\\v"))', '2'],
  ['formfeed_len', 'print(len("a\\f"))', '2'],
  ['newline_unchanged', 'print(len("a\\nb"))', '3'],
  ['tab_unchanged', 'print(len("a\\tb"))', '3'],
  ['nul_unchanged', 'print(len("a\\0b"))', '3'],
];

describe('a string escape is decoded like python', () => {
  for (const [name, src, want] of CASES) {
    for (const b of BOARDS) it(`${name} on ${b}`, () => expect(run(src, b).out).toEqual([want]));
  }
});
