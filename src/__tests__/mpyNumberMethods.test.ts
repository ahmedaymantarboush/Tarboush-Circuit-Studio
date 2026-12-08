// Two silent wrong answers, both measured on develop 52ddd0da with a fresh engine per case:
//   n = [2] then print([1] * n[0]) printed 1, where python3 prints [1, 1]. The repeat rewrite's count group matched the bare
//   name and left the subscript behind, so the emitted expression repeated the list and then indexed it - it computed
//   [1, 1][0]. The count now takes the subscript with it, so the repeat sees the evaluated count.
//   print((5).bit_length()) printed 0 with no notice, where python3 prints 3: a number receiver fell through the method
//   dispatcher's last branch and answered 0. bit_length is a fold, so it is modelled; a float has no bit_length in python3,
//   and that is an AttributeError rather than a quiet 0.
import { describe, expect, it } from 'vitest';
import { SimulationEngine } from '../simulation/simulationEngine';

function run(body: string) {
  const e = new SimulationEngine({ format: 'tarboush-project', version: 1, exportedAt: '', name: 'try', activeBoardId: 'b',
    boards: [{ id: 'b', boardKind: 'esp32-s3', x: 0, y: 0, activeFileGroupId: 'g', languageMode: 'micropython', serialBaudRate: 115200, libraries: [] }],
    fileGroups: { g: [{ name: 'main.py', content: `${body}\n` }] }, components: [], wires: [] } as any);
  for (let i = 0; i < 8; i++) e.step(20);
  const out = ((Object.values(e.getSerialLogs() as Record<string, string>)[0] ?? '').split(/\r?\n/)).filter((l) => l !== '');
  const notes = (e.getProtocolEvents() as any[]).filter((x) => x.bus === 'Sim').map((x) => String(x.summary) + ' || ' + String(x.detail ?? '')).join('\n');
  return { out, notes };
}

describe('a repeat count read from a name is the value, not the name', () => {
  it('a subscripted count repeats by its value', () => {
    // the defect printed 1: the list repeated, then [0] took the first item
    const r = run('n = [2]\nprint([1] * n[0])');
    expect(r.out).toEqual(['[1, 1]']);
    expect(r.notes).toBe('');
  });
  it('the same count in an assignment repeats by its value', () => {
    const r = run('n = [2]\nx = [1] * n[0]\nprint(x)');
    expect(r.out).toEqual(['[1, 1]']);
    expect(r.notes).toBe('');
  });
  it('a two-item body keeps both items', () => {
    const r = run('n = [2]\nprint([1, 2] * n[0])');
    expect(r.out).toEqual(['[1, 2, 1, 2]']);
  });
  it('a plain whole-number count still repeats', () => {
    const r = run('print([1] * 2)');
    expect(r.out).toEqual(['[1, 1]']);
    expect(r.notes).toBe('');
  });
});

describe('bit_length is modelled, and a float is refused', () => {
  it('bit_length of an integer is the number of bits python3 counts', () => {
    // 0 is the case a naive abs(n).toString(2).length gets wrong: it answers 1
    for (const [n, bits] of [['0', '0'], ['5', '3'], ['255', '8'], ['256', '9']] as const) {
      const r = run(`print((${n}).bit_length())`);
      expect(r.out, n).toEqual([bits]);
      expect(r.notes, n).toBe('');
    }
  });
  it('a number held in a name is a number, and a module name is not', () => {
    // The guard that keeps os.uname() and m.sqrt() on their own notices keys on a receiver of 0 whose name is an unmodelled
    // object. A name holding a real number must still take the number path, including when the number is 0.
    expect(run('n = 0\nprint(n.bit_length())').out).toEqual(['0']);
    expect(run('n = 5\nprint(n.bit_length())').out).toEqual(['3']);
    // and the module shapes keep their own notice rather than being called a number method
    expect(run('import os\nprint(os.uname())').notes).toContain('os.uname');
    expect(run('import math as m\nprint(m.sqrt(4))').notes).toContain('m.sqrt()');
  });
  it('a negative integer counts its magnitude, as python3 does', () => {
    const r = run('print((-5).bit_length())');
    expect(r.out).toEqual(['3']);
  });
  it('a float has no bit_length, and that is the program\'s error', () => {
    const r = run('print((5.5).bit_length())');
    expect(r.out.join('\n')).toContain("AttributeError: 'float' object has no attribute 'bit_length'");
    expect(r.out.join('\n')).not.toContain('\n0');
  });
});
