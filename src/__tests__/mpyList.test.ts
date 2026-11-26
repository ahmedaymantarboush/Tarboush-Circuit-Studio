// MicroPython lists: literals, index (negative too), len, append and the other common methods, for-in, in, repetition.
import { describe, expect, it } from 'vitest';
import { SimulationEngine } from '../simulation/simulationEngine';

function run(body: string) {
  const e = new SimulationEngine({ format: 'tarboush-project', version: 1, exportedAt: '', name: 'List check', activeBoardId: 'b',
    boards: [{ id: 'b', boardKind: 'esp32-s3', x: 0, y: 0, activeFileGroupId: 'g', languageMode: 'micropython', serialBaudRate: 115200, libraries: [] }],
    fileGroups: { g: [{ name: 'main.py', content: `from machine import Pin\nimport time\n${body}\n` }] }, components: [], wires: [] } as any);
  for (let i = 0; i < 4; i++) e.step(20);
  const out = ((Object.values(e.getSerialLogs() as Record<string, string>)[0] ?? '').split(/\r?\n/)).filter((l) => l !== '');
  const notices = (e.getProtocolEvents() as any[]).filter((x) => x.bus === 'Sim').map((x) => String(x.summary) + ' ' + String(x.detail ?? ''));
  return { out, notices };
}

describe('list basics', () => {
  it('literal, index and print', () => {
    expect(run('d = [1, 2, 3]\nprint(d[1])\nprint(d)')).toEqual({ out: ['2', '[1, 2, 3]'], notices: [] });
  });
  it('a negative index counts from the end', () => {
    expect(run('d = [1, 2, 3]\nprint(d[-1])\nprint(d[-3])').out).toEqual(['3', '1']);
  });
  it('len of a list and a string', () => {
    expect(run("d = [4, 5]\nprint(len(d))\nprint(len('abc'))").out).toEqual(['2', '3']);
  });
  it('item assignment, including a negative index', () => {
    expect(run('d = [1, 2, 3]\nd[0] = 9\nd[-1] = 7\nprint(d)').out).toEqual(['[9, 2, 7]']);
  });
  it('strings print with quotes inside a list', () => {
    expect(run("d = ['a', 'b']\nprint(d)\nprint(d[0])").out).toEqual(["['a', 'b']", 'a']);
  });
  it('nested lists and the empty list', () => {
    expect(run('m = [[1, 2], [3, 4]]\nprint(m[1][0])\ne = []\nprint(len(e))').out).toEqual(['3', '0']);
  });
  it('[0] * n repeats', () => {
    expect(run('z = [0] * 3\nprint(z)').out).toEqual(['[0, 0, 0]']);
  });
  it('an index into a string is not a list literal', () => {
    expect(run("s = 'hi'\nprint(s[0])").out).toEqual(['h']);
  });
});

describe('list methods', () => {
  it('append', () => { expect(run('d = [1]\nd.append(2)\nd.append(3)\nprint(d)').out).toEqual(['[1, 2, 3]']); });
  it('a def sees and changes the module list (no global needed)', () => {
    expect(run('d = [1, 2]\ndef f():\n    d.append(5)\n    return len(d)\nprint(f())\nprint(d)').out).toEqual(['3', '[1, 2, 5]']);
  });
  it('pop returns the last or the indexed element', () => {
    expect(run('d = [1, 2, 3]\nprint(d.pop())\nprint(d.pop(0))\nprint(d)').out).toEqual(['3', '1', '[2]']);
  });
  it('insert, remove, index, count, reverse, extend, clear', () => {
    expect(run('d = [3, 1, 3]\nd.insert(0, 7)\nprint(d)\nd.remove(1)\nprint(d)\nprint(d.index(3))\nprint(d.count(3))\nd.reverse()\nprint(d)\nd.extend([8, 9])\nprint(d)\nd.clear()\nprint(d)').out)
      .toEqual(['[7, 3, 1, 3]', '[7, 3, 3]', '1', '2', '[3, 3, 7]', '[3, 3, 7, 8, 9]', '[]']);
  });
  it('sort of numbers', () => { expect(run('d = [3, 1, 2]\nd.sort()\nprint(d)').out).toEqual(['[1, 2, 3]']); });
  it('a list method that is not modelled is named', () => {
    expect(run('d = [3, 1]\nd.sort(reverse=True)\nprint(1)').notices.join('|')).toMatch(/list\.sort\(\) with these arguments/);
  });
});

describe('loops and membership', () => {
  it('for x in list', () => {
    expect(run('d = [5, 6]\nfor x in d:\n    print(x)\nprint(x)').out).toEqual(['5', '6', '6']);
  });
  it('x in list and x in string', () => {
    const r = run("d = [1, 2]\nif 2 in d:\n    print('y')\nif 5 in d:\n    print('n')\nif 'a' in 'cat':\n    print('s')");
    expect(r.out).toEqual(['y', 's']);
  });
});

describe('errors and limits are loud', () => {
  it('an index outside the list is named (IndexError)', () => {
    const r = run('d = [1]\nprint(d[5])');
    expect(r.notices.join('|')).toMatch(/list index/);
  });
  it('pop from an empty list is named', () => {
    expect(run('d = []\nd.pop()\nprint(1)').notices.join('|')).toMatch(/list\.pop/);
  });
  it('remove of a missing value is named', () => {
    expect(run('d = [1]\nd.remove(4)\nprint(d)').notices.join('|')).toMatch(/list\.remove/);
  });
  it('a slice is named', () => {
    expect(run('d = [1, 2, 3]\nprint(d[1:2])').notices.join('|')).toMatch(/slicing/);
  });
  it('a for loop over something that is not a list name or range is named', () => {
    expect(run('for x in [1, 2]:\n    print(x)').notices.join('|')).toMatch(/for loop over something/);
  });
});

describe('range edge cases and keywords', () => {
  it('range with a nested call and commas inside brackets', () => {
    expect(run('d = [1, 2, 3]\nfor i in range(0, len(d), 1):\n    print(i)').out).toEqual(['0', '1', '2']);
    expect(run('def f(a, b):\n    return a + b\nfor i in range(f(1, 1)):\n    print(i)').out).toEqual(['0', '1']);
  });
  it('range with a step of 0 is named and skipped', () => {
    const r = run('for i in range(0, 3, 0):\n    print(i)\nprint(9)');
    expect(r.out).toEqual(['9']);
    expect(r.notices.join('|')).toMatch(/step of 0/);
  });
  it('a keyword before a string is mapped, the one inside the string is not', () => {
    expect(run('x = None\nprint(x is None, "None is None")').out.join(' ')).toMatch(/None is None/);
    expect(run('if True:\n    print("True")').out).toEqual(['True']);
  });
  it('insert with a negative index and a numeric sort', () => {
    expect(run('d = [1, 2, 3]\nd.insert(-1, 9)\nprint(d)\ne = [10, 9, 1]\ne.sort()\nprint(e)').out).toEqual(['[1, 2, 9, 3]', '[1, 9, 10]']);
  });
});
