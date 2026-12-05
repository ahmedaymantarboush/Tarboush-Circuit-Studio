// MicroPython: a string literal with a prefix is one literal. b"ab", r"a\n", u"a", rb"a", br"a", the mixed-case forms and a
// prefixed triple-quoted string all used to be read as a name followed by a string, so print(b"ab") printed 0 and the monitor
// said "b is not defined" (row fw-mpy-string-literal-prefix-read-as-name).
//
// What is expected here comes from python3 for the text: python3 prints b'ab' for a bytes literal, and this simulator prints the
// text without the prefix because it does not model a bytes type. The value is the literal's text, never 0, and there is no
// undefined-name notice.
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

// every form measured broken on 2026-12-05, one case per prefix. A bytes literal is a bytes value now, so a b-prefixed form
// prints python's repr (python3: print(b"ab") is b'ab', print(rb"a") is b'a'); the r and u forms are text and print their text.
const FORMS: Array<[string, string, string]> = [
  ['bytes_double_quote', 'print(b"ab")', "b'ab'"],
  ['bytes_single_quote', "print(b'ab')", "b'ab'"],
  ['bytes_upper', 'print(B"ab")', "b'ab'"],
  ['raw', 'print(r"a")', 'a'],
  ['unicode', 'print(u"a")', 'a'],
  ['raw_bytes', 'print(rb"a")', "b'a'"],
  ['bytes_raw', 'print(br"a")', "b'a'"],
  ['raw_bytes_mixed_1', 'print(Rb"a")', "b'a'"],
  ['raw_bytes_mixed_2', 'print(bR"a")', "b'a'"],
  ['raw_bytes_mixed_3', 'print(RB"a")', "b'a'"],
];

describe('a prefixed string literal is one literal, not a name and a string', () => {
  for (const [name, src, want] of FORMS) {
    for (const b of BOARDS) {
      it(`${name} on ${b}`, () => {
        const r = run(src, b);
        expect(r.out, 'the literal text, never 0').toEqual([want]);
        expect(r.notices, 'no undefined-name notice for a prefix').toBe('');
      });
    }
  }
  for (const b of BOARDS) {
    it(`a prefixed literal works as a value on ${b}`, () => {
      const r = run('x = b"ab"\nprint(len(x))', b);
      expect(r.out).toEqual(['2']);
      expect(r.notices).toBe('');
    });
    it(`a plain string is unchanged on ${b}`, () => {
      const r = run('print("ab")', b);
      expect(r.out).toEqual(['ab']);
      expect(r.notices).toBe('');
    });
    it(`an f-string is unchanged on ${b}`, () => {
      const r = run('print(f"{1}")', b);
      expect(r.out).toEqual(['1']);
      expect(r.notices).toBe('');
    });
    // the control: a name that is just b, with no quote after it, is still a name
    it(`a bare b is still an undefined name on ${b}`, () => {
      const r = run('print(b)', b);
      expect(r.notices).toMatch(/nothing assigned/);
    });
  }
});

// A prefixed literal is modelled as plain text, so the value differs from python in three shapes: a raw string's backslashes are
// processed, a bytes literal's escapes decode the way text escapes do, and a bytes literal indexes and compares as text. Those get a
// notice. A plain-ASCII prefixed literal used for printing or len is quiet, not right (print(b"ab") prints ab where python prints
// b'ab'). It stays quiet on purpose, because a notice on the common sketch case would train people to ignore notices. u"..." is
// text in both languages.
const LOUD_PREFIXED: Array<[string, string, RegExp]> = [
  ['raw_tab_printed', 'print(r"a\\tb")', /raw string/],
  ['raw_len_newline', 'print(len(r"\\n"))', /raw string/],
  ['raw_bytes_len_newline', 'print(len(rb"\\n"))', /raw string/],
];
const QUIET_PREFIXED: Array<[string, string]> = [
  ['plain_string_escape_is_unchanged', 'print("a\\tb")'],
  // a plain string decodes its escapes through the same path, so len("a\x41") is 2 here, as python says. This case only pins
  // that the prefixed-literal notice does not fire for a plain string.
  ['plain_string_hex_is_unchanged', 'print(len("a\\x41"))'],
  ['unicode_prefix_is_text', 'print(u"a\\tb")'],
  // a bytes literal is a bytes value now, so printing it is right and quiet (python3 prints b'ab'); the value itself is pinned in
  // mpyBytesValue.test.ts, and this case only says the prefixed-literal notice does not fire for it
  ['bytes_print_is_quiet_and_right', 'print(b"ab")'],
];

describe('a prefixed literal whose value can differ from python says so', () => {
  for (const [name, src, want] of LOUD_PREFIXED) {
    for (const b of BOARDS) it(`${name} on ${b}`, () => expect(run(src, b).notices).toMatch(want));
  }
  for (const [name, src] of QUIET_PREFIXED) {
    for (const b of BOARDS) it(`${name} on ${b}`, () => expect(run(src, b).notices).toBe(''));
  }
});
