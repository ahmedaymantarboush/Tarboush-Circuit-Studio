// MicroPython: a bytes value is never quietly wrong. Every case here was silent on 3b745850 and is pinned against python3's behaviour,
// measured on 2026-12-05. The three that were regressions against f66a18cd (the one-character literal, list membership, and a number
// augmented with bytes) assert the old quiet answer is gone, not only that the new one works.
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

describe('a one-character bytes literal is bytes, not a char', () => {
  for (const b of BOARDS) {
    it(`print(b'a') is b'a' (${b})`, () => expect(run("print(b'a')", b).out).toEqual(["b'a'"]));
    it(`b'a' == b"a" is True (${b})`, () => expect(run('print(b\'a\' == b"a")', b).out).toEqual(['True']));
    it(`b'a' + b'b' is b'ab' (${b})`, () => expect(run("print(b'a' + b'b')", b).out).toEqual(["b'ab'"]));
    it(`print(b'a') no longer prints a bare a (${b})`, () => expect(run("print(b'a')", b).out).not.toEqual(['a']));
  }
});

describe('list membership compares two bytes values by content', () => {
  for (const b of BOARDS) {
    it(`b"b" in [b"a", b"b"] is True (${b})`, () => expect(run('v = [b"a", b"b"]\nprint(b"b" in v)', b).out).toEqual(['True']));
    it(`it was False before, so the quiet answer is gone (${b})`, () => expect(run('v = [b"a", b"b"]\nprint(b"b" in v)', b).out).not.toEqual(['False']));
  }
});

describe('a number augmented with bytes is loud and leaves the number alone', () => {
  for (const b of BOARDS) {
    it(`x = 5 then x += b"a" says so and keeps 5 (${b})`, () => {
      const r = run('x = 5\nx += b"a"\nprint(x)', b);
      expect(r.out).toEqual(['5']);
      expect(r.notices).toMatch(/number and bytes together/);
    });
    it(`it is not NaN (${b})`, () => expect(run('x = 5\nx += b"a"\nprint(x)', b).out.join('')).not.toMatch(/NaN/));
  }
});

describe('operators python refuses on bytes are loud', () => {
  const LOUD: Array<[string, string, RegExp]> = [
    ['and_bytes', 'print(b"ab" & b"cd")', /operator & cannot be used on a bytes value/],
    ['and_number', 'print(b"ab" & 1)', /operator & cannot be used on a bytes value/],
    ['and_bool', 'print(True & b"a")', /operator & cannot be used on a bytes value/],
    ['neg', 'print(-b"ab")', /operator - cannot be used on a bytes value/],
    ['invert', 'print(~b"ab")', /operator ~ cannot be used on a bytes value/],
  ];
  for (const [name, src, want] of LOUD) {
    for (const b of BOARDS) it(`${name} (${b})`, () => expect(run(src, b).notices).toMatch(want));
  }
});

describe('a list of bytes answers in, index, count and remove by content', () => {
  for (const b of BOARDS) {
    it(`count is 1, not 0 (${b})`, () => expect(run('v = [b"a", b"b"]\nprint(v.count(b"a"))', b).out).toEqual(['1']));
    it(`index is 1, not -1 (${b})`, () => expect(run('v = [b"a", b"b"]\nprint(v.index(b"b"))', b).out).toEqual(['1']));
    it(`remove takes the matching item out (${b})`, () => expect(run('v = [b"a", b"b"]\nv.remove(b"a")\nprint(len(v))', b).out).toEqual(['1']));
    it(`a different value still does not match (${b})`, () => expect(run('v = [b"a"]\nprint(v.count(b"ab"))', b).out).toEqual(['0']));
  }
});

describe('a write into a bytes value is loud, and the slice notice does not claim a value', () => {
  for (const b of BOARDS) {
    it(`x[0] = 65 on bytes says bytes is immutable (${b})`, () => {
      const r = run('x = b"ab"\nx[0] = 65\nprint(x)', b);
      expect(r.notices).toMatch(/a bytes value cannot be changed/);
      expect(r.out).toEqual(["b'ab'"]);
    });
    // the literal slice is modelled now, so it is right and quiet; mpyPrefixOperands pins the value
    it(`a slice of a bytes literal is right and quiet (${b})`, () => {
      const r = run('print(b"ab"[1:2])', b);
      expect(r.out).toEqual(["b'b'"]);
      expect(r.notices).toBe('');
    });
    it(`formatting bytes with % names bytes, not an internal variable (${b})`, () => {
      const r = run('print(b"%d" % 5)', b);
      expect(r.notices).toMatch(/formatting a bytes value with % is not modelled/);
      expect(r.notices).not.toMatch(/__pct/);
    });
  }
});

describe('a bytes value searched in text raises, and a huge repeat is refused', () => {
  for (const b of BOARDS) {
    it(`b"a" in "ab" is a TypeError (${b})`, () => {
      const r = run('print(b"a" in "ab")', b);
      expect(r.out.join(' ')).toMatch(/a bytes value cannot be searched in text/);
      expect(r.out.join(' ')).not.toEqual('False');
    });
    it(`b"a" * 5000000 is refused with a notice (${b})`, () => {
      expect(run('print(len(b"a" * 5000000))', b).notices).toMatch(/longer than 10000 bytes/);
    });
  }
});
