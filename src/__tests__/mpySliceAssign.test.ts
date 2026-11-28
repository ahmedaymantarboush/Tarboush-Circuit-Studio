// MicroPython: a slice that is assigned to (a[0:2] = [9]) or deleted (del a[1:3]) follows Python on a list; the cases Python rejects are named and change nothing.
import { describe, expect, it } from 'vitest';
import { SimulationEngine } from '../simulation/simulationEngine';

function run(body: string) {
  const e = new SimulationEngine({ format: 'tarboush-project', version: 1, exportedAt: '', name: 'slice', activeBoardId: 'b',
    boards: [{ id: 'b', boardKind: 'esp32-s3', x: 0, y: 0, activeFileGroupId: 'g', languageMode: 'micropython', serialBaudRate: 115200, libraries: [] }],
    fileGroups: { g: [{ name: 'main.py', content: `from machine import Pin\nimport time\n${body}\n` }] }, components: [], wires: [] } as any);
  for (let i = 0; i < 4; i++) e.step(20);
  const out = ((Object.values(e.getSerialLogs() as Record<string, string>)[0] ?? '').split(/\r?\n/)).filter((l) => l !== '');
  const notices = (e.getProtocolEvents() as any[]).filter((x) => x.bus === 'Sim').map((x) => String(x.summary) + ' ' + String(x.detail ?? ''));
  return { out, notices };
}
const L = 'a = [1, 2, 3, 4]\n';
const ok = (code: string, want: string) => expect(run(L + code + '\nprint(a)')).toEqual({ out: [want], notices: [] });

describe('slice assignment (step 1)', () => {
  it('replaces, shrinks, grows and inserts', () => {
    ok('a[0:2] = [9]', '[9, 3, 4]');
    ok('a[1:3] = [7, 8, 9]', '[1, 7, 8, 9, 4]');
    ok('a[1:1] = [7, 8]', '[1, 7, 8, 2, 3, 4]');
    ok('a[2:2] = []', '[1, 2, 3, 4]');
  });
  it('open ends, negative and out-of-range bounds', () => {
    ok('a[:] = [5]', '[5]');
    ok('a[2:] = []', '[1, 2]');
    ok('a[:2] = [0, 0, 0]', '[0, 0, 0, 3, 4]');
    ok('a[-2:] = [0]', '[1, 2, 0]');
    ok('a[10:] = [1]', '[1, 2, 3, 4, 1]');
    ok('a[-10:1] = [0]', '[0, 2, 3, 4]');
    ok('a[3:1] = [8]', '[1, 2, 3, 8, 4]'); // stop before start inserts at start
  });
  it('the right side is read before the list changes, and text assigns its characters', () => {
    ok('a[1:3] = a', '[1, 1, 2, 3, 4, 4]');
    ok("a[1:3] = 'xy'", "[1, 'x', 'y', 4]");
  });
  it('bounds from variables and inside a def and a loop', () => {
    expect(run(L + 'i = 1\nj = 3\na[i:j] = [0]\nprint(a)').out).toEqual(['[1, 0, 4]']);
    expect(run('def f(l):\n    l[0:2] = [7]\nb = [1, 2, 3]\nf(b)\nprint(b)').out).toEqual(['[7, 3]']);
    expect(run('for k in range(2):\n    c = [1, 2, 3]\n    c[k:k + 1] = [9, 9]\n    print(c)').out).toEqual(['[9, 9, 2, 3]', '[1, 9, 9, 3]']);
  });
});
describe('extended slice assignment', () => {
  it('same length assigns every step-th item, also backwards', () => {
    ok('a[::2] = [0, 0]', '[0, 2, 0, 4]');
    ok('a[::-1] = [9, 8, 7, 6]', '[6, 7, 8, 9]');
    ok('a[3:0:-2] = [5, 6]', '[1, 6, 3, 5]');
    ok('a[::-1] = a', '[4, 3, 2, 1]'); // the right side is a copy
  });
  it('a different length is a ValueError: named, nothing changed', () => {
    const r = run(L + 'a[::2] = [1]\nprint(a)');
    expect(r.out).toEqual(['[1, 2, 3, 4]']);
    expect(r.notices.join('|')).toMatch(/ValueError/);
  });
});
describe('del of a slice', () => {
  it('removes the covered items', () => {
    ok('del a[1:3]', '[1, 4]');
    ok('del a[:]', '[]');
    ok('del a[::2]', '[2, 4]');
    ok('del a[::-2]', '[1, 3]');
    ok('del a[5:]', '[1, 2, 3, 4]');
  });
  it('del a[i] is unchanged', () => { ok('del a[1]', '[1, 3, 4]'); });
});
describe('what stays refused', () => {
  it('a text target cannot change', () => {
    const r = run("s = 'abc'\ns[0:1] = 'x'\nprint(s)");
    expect(r.out).toEqual(['abc']);
    expect(r.notices.join('|')).toMatch(/cannot change in place/);
  });
  it('a non-list value, a float bound and a zero step are named and change nothing', () => {
    for (const code of ['a[0:1] = 5', 'a[0.5:1] = [1]', 'a[::0] = [1]', 'a[::0] = []', 'del a[::0]']) {
      const r = run(L + code + '\nprint(a)');
      expect(r.out, code).toEqual(['[1, 2, 3, 4]']);
      expect(r.notices.length, code).toBeGreaterThan(0);
    }
  });
  it('the 10000 item limit is exact, also when the stop is before the start', () => {
    expect(run('a = [0] * 9999\na[0:1] = [1, 2]\nprint(len(a))')).toEqual({ out: ['10000'], notices: [] });
    expect(run('a = [0] * 9998\na[5:2] = [1, 2]\nprint(len(a))')).toEqual({ out: ['10000'], notices: [] });
    expect(run('a = [0] * 9999\na[5:2] = [1, 2]\nprint(len(a))').notices.join('|')).toMatch(/10000/);
  });
  it('a list past the simulator limit of 10000 items is refused', () => {
    const r = run('a = [0] * 9999\na[0:1] = [1, 2, 3]\nprint(len(a))');
    expect(r.out).toEqual(['9999']);
    expect(r.notices.join('|')).toMatch(/10000/);
  });
  it('an augmented assignment to a slice is still not modelled (named)', () => {
    const r = run(L + 'a[0:1] += [9]\nprint(a)');
    expect(r.out).toEqual(['[1, 2, 3, 4]']);
    expect(r.notices.length).toBeGreaterThan(0);
  });
  it('slice reads still work', () => { ok("a = a[1:3]", '[2, 3]'); });
});
