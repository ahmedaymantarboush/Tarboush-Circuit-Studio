// MicroPython: the bytes shapes Security's second read left open. Every value expectation is python3's output for the same source,
// measured on 2026-12-05; the shapes python refuses are asserted to be loud rather than quiet.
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

describe('min and max of bytes are its smallest and largest byte', () => {
  for (const b of BOARDS) {
    it(`min(b"ab") is 97 (${b})`, () => expect(run('print(min(b"ab"))', b).out).toEqual(['97']));
    it(`max(b"ab") is 98 (${b})`, () => expect(run('print(max(b"ab"))', b).out).toEqual(['98']));
    it(`max(b"ba") is 98 too (${b})`, () => expect(run('print(max(b"ba"))', b).out).toEqual(['98']));
  }
});

describe('abs of bytes raises, and min/max of two bytes values is loud rather than NaN', () => {
  for (const b of BOARDS) {
    it(`abs(b"ab") says the operator cannot be used on bytes (${b})`, () => {
      const r = run('print(abs(b"ab"))', b);
      expect(r.notices).toMatch(/the operator abs cannot be used on a bytes value/);
      expect(r.out.join('')).not.toMatch(/NaN/);
    });
    // python gives b'a' here: a value this model does not produce, so it says that rather than claiming a TypeError
    it(`min(b"a", b"b") is loud and says it is not modelled (${b})`, () => expect(run('print(min(b"a", b"b"))', b).notices).toMatch(/not modelled/));
  }
});

describe('bytes + bytes is capped like the repeat', () => {
  for (const b of BOARDS) {
    it(`a 9999-byte value doubled says the result is too long (${b})`, () => {
      const r = run('x = b"a" * 9999\ny = x + x\nprint(len(y))', b);
      expect(r.notices).toMatch(/longer than 10000 bytes/);
    });
    it(`a short concat is still right (${b})`, () => expect(run('print(b"ab" + b"cd")', b).out).toEqual(["b'abcd'"]));
  }
});

describe('in with a bytes value on the right', () => {
  for (const b of BOARDS) {
    it(`a bytes value found in a bytes name is True (${b})`, () => expect(run('x = b"abc"\nprint(b"ab" in x)', b).out).toEqual(['True']));
    it(`a byte value found in a bytes name is True (${b})`, () => expect(run('x = b"abc"\nprint(97 in x)', b).out).toEqual(['True']));
    it(`a byte value that is not there is False (${b})`, () => expect(run('x = b"abc"\nprint(100 in x)', b).out).toEqual(['False']));
  }
});
