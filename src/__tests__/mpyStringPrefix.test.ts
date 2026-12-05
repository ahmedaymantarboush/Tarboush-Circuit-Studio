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

// every form measured broken on 2026-12-05, one case per prefix
const FORMS: Array<[string, string, string]> = [
  ['bytes_double_quote', 'print(b"ab")', 'ab'],
  ['bytes_single_quote', "print(b'ab')", 'ab'],
  ['bytes_upper', 'print(B"ab")', 'ab'],
  ['raw', 'print(r"a")', 'a'],
  ['unicode', 'print(u"a")', 'a'],
  ['raw_bytes', 'print(rb"a")', 'a'],
  ['bytes_raw', 'print(br"a")', 'a'],
  ['raw_bytes_mixed_1', 'print(Rb"a")', 'a'],
  ['raw_bytes_mixed_2', 'print(bR"a")', 'a'],
  ['raw_bytes_mixed_3', 'print(RB"a")', 'a'],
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
