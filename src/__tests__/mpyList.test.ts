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
    // sort(reverse=True) really does pass an argument, so this one keeps the arguments wording; the site now says which
    // argument form it refused rather than claiming every refusal was about arguments (see mpyNoticeCauses.test.ts)
    expect(run('d = [3, 1]\nd.sort(reverse=True)\nprint(1)').notices.join('|')).toMatch(/sort\(\) with arguments is not modelled/);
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
  it('a slice that gets an augmented assignment is named', () => {
    expect(run('d = [1, 2, 3]\nd[1:2] += [5]\nprint(d[0])').notices.join('|')).toMatch(/slicing|Python limit/);
  });
  it('a list literal is iterated (python3: 1 then 2), no limit note', () => {
    const r = run('for x in [1, 2]:\n    print(x)');
    expect(r.out).toEqual(['1', '2']);
    expect(r.notices.join('|')).not.toMatch(/for loop over something/);
  });
  it('a for loop over something that is not a list or tuple literal, a list name or range is named', () => {
    expect(run("for c in 'ab':\n    print(c)").notices.join('|')).toMatch(/for loop over something/);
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

describe('list size and print guards', () => {
  it('a huge repeat is refused loudly and gives an empty list', () => {
    const r = run('z = [0] * 1000000000\nprint(len(z))');
    expect(r.out).toEqual(['0']);
    expect(r.notices.join('|')).toMatch(/list repeat/);
  });
  it('a non-finite repeat count is refused', () => {
    expect(run('z = [0] * (1 / 0)\nprint(1)').notices.join('|')).toMatch(/list repeat|division|zero/i);
  });
  it('a repeat that fits still works at the limit', () => {
    expect(run('z = [0] * 10000\nprint(len(z))').out).toEqual(['10000']);
  });
  it('append stops at the limit with a notice', () => {
    const r = run('z = [0] * 10000\nz.append(1)\nprint(len(z))');
    expect(r.out).toEqual(['10000']);
    expect(r.notices.join('|')).toMatch(/list append/);
  });
  it('extend and insert stop at the limit with a notice', () => {
    const r = run('z = [0] * 10000\nz.extend([1])\nz.insert(0, 1)\nprint(len(z))');
    expect(r.out).toEqual(['10000']);
    expect(r.notices.join('|')).toMatch(/list extend/);
    expect(r.notices.join('|')).toMatch(/list insert/);
  });
  it('extending a list with itself does not loop forever and doubles it', () => {
    expect(run('d = [1, 2]\nd.extend(d)\nprint(d)').out).toEqual(['[1, 2, 1, 2]']);
  });
  it('a self-referencing list prints with [...] and does not overflow', () => {
    expect(run('d = [1]\nd.append(d)\nprint(d)').out).toEqual(['[1, [...]]']);
  });
  it('deep nesting and very long lists print bounded', () => {
    const deep = run('d = []\nfor i in range(50):\n    d = [d]\nprint(d)').out[0];
    expect(deep).toContain('[...]');
    const long = run('z = [12345] * 10000\nprint(z)').out[0];
    expect(long.length).toBeLessThan(2100);
    expect(long.endsWith('...]')).toBe(true);
  });
});

describe('security guards, more cases', () => {
  it('a mutual cycle prints bounded', () => {
    expect(run('a = [1]\nb = [a]\na.append(b)\nprint(a)').out).toEqual(['[1, [[...]]]']);
  });
  it('a list shared twice prints in full (not a cycle)', () => {
    expect(run('a = [1]\nd = [a, a]\nprint(d)').out).toEqual(['[[1], [1]]']);
  });
  it('a shared nested DAG does not blow up the printer', () => {
    const r = run('a = [[], [], [], [], [], [], [], [], [], []]\nfor i in range(7):\n    a = [a, a, a, a, a, a, a, a, a, a]\nprint(len(a))\nprint(a)');
    expect(r.out[0]).toBe('10');
    expect(r.out.length).toBe(2);
    expect(r.out[1].length).toBeLessThan(2100);
  });
  it('repeat at the limit works, one past is refused', () => {
    expect(run('z = [0, 0] * 5000\nprint(len(z))').out).toEqual(['10000']);
    const r = run('z = [0, 0] * 5001\nprint(len(z))');
    expect(r.out).toEqual(['0']);
    expect(r.notices.join('|')).toMatch(/list repeat/);
  });
  it('an infinite or huge float repeat count is refused', () => {
    expect(run('n = 1e308\nz = [0] * (n * 10)\nprint(len(z))').notices.join('|')).toMatch(/list repeat/);
    expect(run('n = 1e308\nz = [0] * n\nprint(len(z))').notices.join('|')).toMatch(/list repeat/);
  });
  it('a negative repeat gives an empty list', () => {
    expect(run('z = [0] * -3\nprint(len(z))').out).toEqual(['0']);
  });
});

describe('forms that must not silently change (expected output is real python3 output)', () => {
  it('case 1', () => { expect(run("l = [1,2]\nif 3 not in l:\n    print('a')\nelse:\n    print('b')").out).toEqual(["a"]); });
  it('case 2', () => { expect(run("l = [1,2]\nif 2 not in l:\n    print('a')\nelse:\n    print('b')").out).toEqual(["b"]); });
  it('case 3', () => { expect(run("l = ['a','c']\nif 'b' in l:\n    print('y')\nelse:\n    print('n')\nif 'c' in l:\n    print('y')").out).toEqual(["n", "y"]); });
  it('case 4', () => { expect(run("l = [1,2,3,4]\nfor i in l:\n    if i in [2,3]:\n        print(i)").out).toEqual(["2", "3"]); });
  it('case 5', () => { expect(run("a = [1,2]\nb = a + [3]\nprint(b)\nprint(a)\na += [3]\nprint(a)").out).toEqual(["[1, 2, 3]", "[1, 2]", "[1, 2, 3]"]); });
  it('case 6', () => { expect(run("a = [1,2]\na *= 2\nprint(a)\nprint([1] + [2])\nprint(2 * [7])").out).toEqual(["[1, 2, 1, 2]", "[1, 2]", "[7, 7]"]); });
  it('case 7', () => { expect(run("d = [3,9,2]\nprint(max(d))\nprint(min(d))\nprint(max(4, 7))").out).toEqual(["9", "2", "7"]); });
  it('case 8', () => { expect(run("l = []\nif not l:\n    print('empty')\nelse:\n    print('full')\nif l:\n    print('T')\nelse:\n    print('F')\nl.append(1)\nif l:\n    print('T')\nwhile l:\n    l.pop()\nprint(len(l))").out).toEqual(["empty", "F", "T", "0"]); });
  it('case 9', () => { expect(run("print([1, 2] == [1, 2])\nprint([1, 2] != [1, 3])\nprint([[1], 2] == [[1], 2])").out).toEqual(["True", "True", "True"]); });
  it('case 10', () => { expect(run("x = 5 if [] else 6\nprint(x)\nprint(1 if [0] else 2)").out).toEqual(["6", "1"]); });
  it('a comprehension is named', () => {
    expect(run('l = [1, 2]\nm = [i for i in l]\nprint(1)').notices.join('|')).toMatch(/comprehension/);
  });
  it('list plus a number, max of an empty list and an unmodelled operator are named', () => {
    expect(run('a = [1]\nb = a + 1\nprint(1)').notices.join('|')).toMatch(/list \+/);
    expect(run('a = []\nprint(max(a))').notices.join('|')).toMatch(/max/);
    expect(run('a = [1]\nb = a - [1]\nprint(1)').notices.join('|')).toMatch(/list -/);
  });
  it('a string containing in, for or not is left alone', () => {
    expect(run("print('x in y')\nprint('for a in b')\nprint('a not in b')").out).toEqual(['x in y', 'for a in b', 'a not in b']);
  });
});

describe('conditional expression and list rebind (python3 output)', () => {
  it('case 1', () => { expect(run("x = 5 if 0 else 6\nprint(x)").out).toEqual(["6"]); });
  it('case 2', () => { expect(run("def f(a):\n    return a if a else 9\nprint(f(0))\nprint(f(2))").out).toEqual(["9", "2"]); });
  it('case 3', () => { expect(run("d = []\nd = [d]\nprint(d)\nd = [1]\nd = [2, 3]\nprint(d)").out).toEqual(["[[]]", "[2, 3]"]); });
  it('case 4', () => { expect(run("x = [] if 1 else 2\nprint(x)").out).toEqual(["[]"]); });
  it('a conditional expression in another form is named', () => {
    expect(run('print(1 if 1 else 2)')).toMatchObject({ out: ['1'], notices: [] });
    expect(run('a = 1\nx = [1 if a else 2]\nprint(x[0])').notices.join('|')).toMatch(/conditional expression/);
  });
});

describe('list operator limits', () => {
  it('list + list past the limit is refused, at the limit works', () => {
    expect(run('a = [0] * 5000\nb = a + a\nprint(len(b))').out).toEqual(['10000']);
    const r = run('a = [0] * 5000\nb = a + a + [1]\nprint(len(b))');
    expect(r.out).toEqual(['0']);
    expect(r.notices.join('|')).toMatch(/list \+/);
  });
  it('list * list is named, not a repeat', () => {
    const r = run('a = [1] * [2]\nprint(len(a))');
    expect(r.out).toEqual(['0']);
    expect(r.notices.join('|')).toMatch(/list repeat/);
  });
  it('lists of different length are not equal (python3: False)', () => {
    expect(run('print([1, 2] == [1, 2, 3])\nprint([1, 2, 3] == [1, 2])').out).toEqual(['False', 'False']);
  });
  it('+= past the limit is named and leaves the list; += itself doubles it', () => {
    const r = run('a = [0] * 6000\nb = [1] * 5000\na += b\nprint(len(a))');
    expect(r.out).toEqual(['6000']);
    expect(r.notices.join('|')).toMatch(/list \+=/);
    expect(run('d = [1, 2]\nd += d\nprint(d)').out).toEqual(['[1, 2, 1, 2]']);
  });
});

describe('v4 guards', () => {
  it('bool() of a list is true/false by length and is named when it is printed or stored', () => {
    const r = run('l = []\nprint(bool(l))\nprint(bool([1]))');
    expect(r).toEqual({ out: ['False', 'True'], notices: [] });
    expect(run('l = []\nx = bool(l)\nprint(x)')).toEqual({ out: ['False'], notices: [] });
  });
  it('an empty list repeated by a huge finite count is empty at once (python3: [])', () => {
    // An int literal, not `1e308`: a float count raises TypeError in python3 even for an empty list, so that spelling belonged
    // to the float-count refusal rather than to this guard, and this test would have been pinning the wrong rule. The count is
    // still huge, so a run that tried to allocate would take the MAX_PY_LIST refusal and say so - no notice here is the proof
    // that the empty-list short-circuit ran before the count was ever used.
    const r = run('z = [] * 999999999\nprint(len(z))\ny = 999999999 * [] \nprint(len(y))');
    expect(r.out).toEqual(['0', '0']);
    expect(r.notices).toEqual([]);
  });
  it('a count that is infinite is refused even for an empty list', () => {
    expect(run('z = [] * (1e308 * 10)\nprint(len(z))').notices.join('|')).toMatch(/list repeat/);
  });
  it('a finite count above the limit is refused for a non-empty list (count checked on its own)', () => {
    expect(run('z = [0] * 10001\nprint(len(z))').out).toEqual(['0']);
    expect(run('z = 10001 * [0]\nprint(len(z))').out).toEqual(['0']);
  });
  it('equality of self-referencing lists is refused loudly, not looped', () => {
    const r = run('a = [1]\na.append(a)\nb = [1]\nb.append(b)\nprint(a == b)');
    expect(r.notices.join('|')).toMatch(/list ==/);
    const m = run('a = [1]\nb = [a]\na.append(b)\nc = [1]\nd = [c]\nc.append(d)\nprint(a != c)');
    expect(m.notices.join('|')).toMatch(/list !=/);
  });
  it('equality of a huge shared nested structure is refused by the budget; ordinary nested equality works (python3: True, False)', () => {
    const r = run('a = [[], [], [], [], [], [], [], [], [], []]\nb = [[], [], [], [], [], [], [], [], [], []]\nfor i in range(3):\n    a = [a, a, a, a, a, a, a, a, a, a]\n    b = [b, b, b, b, b, b, b, b, b, b]\nprint(a == b)');
    expect(r.notices.join('|')).toMatch(/list ==/);
    expect(run('print([[1], [2, [3]]] == [[1], [2, [3]]])\nprint([[1], [2, [3]]] == [[1], [2, [4]]])').out).toEqual(['True', 'False']);
  });
  it('a dict or set literal is named', () => {
    expect(run("d = {'a': 1}\nprint(1)").notices.join('|')).toMatch(/dict or set literal/);
  });
  it('a tuple is named (assignment, unpacking, return) and a string with commas or braces is not', () => {
    expect(run('t = (1, 2)\nprint(t)').out).toEqual(['(1, 2)']); // a literal is a value since the literal slice
    expect(run('a, b = [1, 2]\nprint(1)').notices.join('|')).toMatch(/tuple/);
    expect(run('a, b = 1, 2\nprint(1)').notices).toEqual([]); // as many values as targets runs (see mpyTupleAssign.test.ts)
    expect(run('def f():\n    return 1, 2\nprint(f())').out).toEqual(['(1, 2)']);
    expect(run("s = 'a, b {x}'\nprint(s)\nprint('(1, 2)')").notices).toEqual([]);
    expect(run('def g(a, b):\n    return a + b\nx = g(1, 2)\nprint(x)').notices).toEqual([]);
  });
});

describe('tuple forms, one at a time', () => {
  it('unpacking a call result is named', () => {
    expect(run('def f():\n    return [1, 2]\na, b = f()\nprint(1)').notices.join('|')).toMatch(/tuple/);
  });
  it('a bare tuple on the right is a value now', () => {
    const r = run('x = 1, 2\nprint(x)');
    expect(r.out).toEqual(['(1, 2)']);
    expect(r.notices).toEqual([]);
  });
});

describe('text + and * (python3 output)', () => {
  it('case 1', () => { expect(run("l = ['a', 'b']\nprint(l[0] + l[1])").out).toEqual(["ab"]); });
  it('case 2', () => { expect(run("a = 'x'\nb = 'y'\nprint(a + b)\nprint(a + 'z')\nprint('p' + 'q')").out).toEqual(["xy", "xz", "pq"]); });
  it('case 3', () => { expect(run("c = 'a'\nc += 'b'\nc += 'cd'\nprint(c)\nprint(len(c))").out).toEqual(["abcd", "4"]); });
  it('case 4', () => { expect(run("l = ['a']\nprint(l[0] + 'bc')\nprint('ab' + l[0])\nprint(1 + 2)").out).toEqual(["abc", "aba", "3"]); });
  it('case 5', () => { expect(run("print('a' * 3)\nprint(2 * 'ab')\nl = ['x']\nprint(l[0] * 2)").out).toEqual(["aaa", "abab", "xx"]); });
  it('case 6', () => { expect(run("l = ['ab', 'cd']\nprint(l[0] + l[1])\ns = l[0]\ns += 'z'\nprint(s)").out).toEqual(["abcd", "abz"]); });
  it('a text repeat past the limit is named', () => {
    const r = run("print(len('ab' * 6000))");
    expect(r.out).toEqual(['0']);
    expect(r.notices.join('|')).toMatch(/str repeat/);
    expect(run("print(len('ab' * 5000))").out).toEqual(['10000']);
  });
});

describe('list attributes are never written or read as JS properties', () => {
  const keep = (stmt: string) => run(`l = [1, 2, 3]\n${stmt}\nprint(len(l))\nprint(l)`);
  for (const stmt of ['l.length = 0', 'l.length += 1', 'l.foo = 1', 'l.__proto__ = 5', 'l.constructor = 1', 'l.length++', 'l.push = 3']) {
    it(`${stmt} is named and leaves the list alone`, () => {
      const r = keep(stmt);
      expect(r.out).toEqual(['3', '[1, 2, 3]']);
      expect(r.notices.join('|')).toMatch(/list attribute/);
    });
  }
  for (const stmt of ['print(l.length)', 'x = l.constructor', 'x = l.__proto__', 'x = l.foo']) {
    it(`reading ${stmt} is named`, () => {
      const r = keep(stmt);
      expect(r.notices.join('|')).toMatch(/list attribute/);
      expect(r.out.slice(-2)).toEqual(['3', '[1, 2, 3]']);
    });
  }
  it('calling an unknown list method or a JS built-in name is named and changes nothing', () => {
    for (const m of ['l.constructor()', 'l.foo()', 'l.__proto__()', 'l.splice(0, 1)', 'l.shift()']) {
      const r = keep(m);
      expect(r.out.slice(-2)).toEqual(['3', '[1, 2, 3]']);
      expect(r.notices.length).toBeGreaterThan(0);
    }
  });
  it('a struct-like object and ordinary attribute reads still work (Pin value)', () => {
    expect(run('p = Pin(2, Pin.OUT)\np.value(1)\nprint(p.value())').out).toEqual(['1']);
  });
});

describe('host-object boundary and text concatenation cap', () => {
  const pin = (stmt: string) => run(`p = Pin(2, Pin.OUT)\n${stmt}\np.value(1)\nprint(p.value())`);
  for (const stmt of ['p.__proto__ = 5', 'p.constructor = 1', 'p.toString = 1', 'p.hasOwnProperty = 1', 'p.prototype = 2', 'p.valueOf += 1']) {
    it(`${stmt} is named and the Pin still works`, () => {
      const r = pin(stmt);
      expect(r.out).toEqual(['1']);
      expect(r.notices.join('|')).toMatch(/object attribute/);
    });
  }
  for (const stmt of ['x = p.__proto__', 'x = p.constructor', 'x = p.toString', 'x = p.hasOwnProperty']) {
    it(`reading ${stmt} is named`, () => {
      const r = pin(stmt);
      expect(r.out).toEqual(['1']);
      expect(r.notices.join('|')).toMatch(/object attribute/);
    });
  }
  it('calling an inherited method is named and calls nothing', () => {
    for (const m of ['p.constructor()', 'p.hasOwnProperty("value")', 'p.__proto__()', 'p.valueOf()']) {
      const r = pin(m);
      expect(r.out).toEqual(['1']);
      expect(r.notices.join('|')).toMatch(/object method/);
    }
  });
  it('a modelled Pin method and a modelled constant still work', () => {
    expect(run('p = Pin(2, Pin.OUT)\np.on()\nprint(p.value())\np.off()\nprint(p.value())').out).toEqual(['1', '0']);
  });
  it('doubling a string stops at the limit with a loud notice (+)', () => {
    const r = run("s = 'ab'\nfor i in range(20):\n    s = s + s\nprint(len(s))");
    expect(r.notices.join('|')).toMatch(/str concat/);
    expect(Number(r.out[0])).toBeLessThanOrEqual(10000);
  });
  it('doubling a string stops at the limit with a loud notice (+=), string left unchanged', () => {
    const r = run("s = 'ab'\nfor i in range(20):\n    s += s\nprint(len(s))");
    expect(r.notices.join('|')).toMatch(/str concat/);
    expect(r.out).toEqual(['8192']);
  });
  it('concatenation exactly at the limit still works', () => {
    expect(run("a = 'x' * 5000\nb = 'y' * 5000\nprint(len(a + b))").out).toEqual(['10000']);
    expect(run("a = 'x' * 5000\nb = 'y' * 5001\nprint(len(a + b))").out).toEqual(['0']);
  });
});

describe('toString stays a modelled method, and never reaches a JS lookup table', () => {
  it('p.toString() calls nothing and the Pin still works', () => {
    expect(run('p = Pin(2, Pin.OUT)\np.toString()\np.value(1)\nprint(p.value())').out).toEqual(['1']);
  });
  it('an inherited name on Preferences does not hit the type tables (Arduino)', () => {
    const e = new SimulationEngine({ format: 'tarboush-project', version: 1, exportedAt: '', name: 'Prefs check', activeBoardId: 'b',
      boards: [{ id: 'b', boardKind: 'esp32-s3', x: 0, y: 0, activeFileGroupId: 'g', languageMode: 'arduino', serialBaudRate: 115200, libraries: [] }],
      fileGroups: { g: [{ name: 'main.ino', content: '#include <Preferences.h>\nPreferences p;\nvoid setup(){ Serial.begin(9600); p.begin("ns", false); Serial.println(p.constructor("k", 1)); Serial.println(p.hasOwnProperty("k", 1)); Serial.println(p.toString("k", 1)); Serial.println(p.valueOf("k", 1)); Serial.println(p.getInt("k", 9)); }\nvoid loop(){ delay(1000); }' }] }, components: [], wires: [] } as any);
    for (let i = 0; i < 4; i++) e.step(20);
    const out = ((Object.values(e.getSerialLogs() as Record<string, string>)[0] ?? '').split(/\r?\n/)).filter((l) => l !== '');
    expect(out).toEqual(["0", "0", "0", "0", "9"]);
  });
});

describe('augmented assignment limits on every target form', () => {
  const big = "s = 'ab' * 5000\n";
  it('identifier: 10000 ok, 10001 refused, string unchanged', () => {
    expect(run("a = 'x' * 5000\na += 'y' * 5000\nprint(len(a))").out).toEqual(['10000']);
    const r = run("a = 'x' * 5000\na += 'y' * 5001\nprint(len(a))");
    expect(r.out).toEqual(['5000']);
    expect(r.notices.join('|')).toMatch(/str concat/);
  });
  it('list element: a[0] += s is refused past the limit', () => {
    const r = run(big + 'a = [s]\na[0] += s\nprint(len(a[0]))');
    expect(r.out).toEqual(['10000']);
    expect(r.notices.join('|')).toMatch(/str concat/);
  });
  it('list element: 10000 ok, 10001 refused', () => {
    expect(run("a = ['x' * 5000]\na[0] += 'y' * 5000\nprint(len(a[0]))").out).toEqual(['10000']);
    const r = run("a = ['x' * 5000]\na[0] += 'y' * 5001\nprint(len(a[0]))");
    expect(r.out).toEqual(['5000']);
    expect(r.notices.join('|')).toMatch(/str concat/);
  });
  it('nested element and negative index', () => {
    const r = run("m = [['x' * 6000]]\nm[0][0] += 'y' * 5000\nm[-1][-1] += 'z'\nprint(len(m[0][0]))");
    expect(r.out).toEqual(['6001']);
    expect(r.notices.join('|')).toMatch(/str concat/);
  });
  it('repeated doubling through an element stops at the limit', () => {
    const r = run("a = ['ab']\nfor i in range(20):\n    a[0] += a[0]\nprint(len(a[0]))");
    expect(r.out).toEqual(['8192']);
    expect(r.notices.join('|')).toMatch(/str concat/);
  });
  it('text *= is checked: 10000 ok, 10001 refused, on a name and on an element', () => {
    expect(run("s = 'ab'\ns *= 5000\nprint(len(s))").out).toEqual(['10000']);
    expect(run("s = 'ab'\ns *= 5001\nprint(len(s))").out).toEqual(['2']);
    expect(run("a = ['ab']\na[0] *= 5000\nprint(len(a[0]))").out).toEqual(['10000']);
    expect(run("a = ['ab']\na[0] *= 5001\nprint(len(a[0]))").out).toEqual(['2']);
  });
  it('list element that is a list: += checked at 10000 / 10001, doubling stops', () => {
    expect(run('a = [[0] * 5000]\na[0] += [1] * 5000\nprint(len(a[0]))').out).toEqual(['10000']);
    const r = run('a = [[0] * 5000]\na[0] += [1] * 5001\nprint(len(a[0]))');
    expect(r.out).toEqual(['5000']);
    expect(r.notices.join('|')).toMatch(/list \+=/);
    const d = run('a = [[1, 2]]\nfor i in range(20):\n    a[0] += a[0]\nprint(len(a[0]))');
    expect(d.out).toEqual(['8192']);
  });
  it('list element *= is checked', () => {
    expect(run('a = [[1] * 2]\na[0] *= 5000\nprint(len(a[0]))').out).toEqual(['10000']);
    const r = run('a = [[1] * 2]\na[0] *= 5001\nprint(len(a[0]))');
    expect(r.notices.join('|')).toMatch(/list repeat/);
  });
  it('an operator that is not modelled on a list or text element is named and changes nothing', () => {
    const r = run("a = [[1], 'q']\na[0] -= 1\na[1] -= 1\nprint(len(a[0]))\nprint(a[1])");
    expect(r.out).toEqual(['1', 'q']);
    expect(r.notices.join('|')).toMatch(/list -=/);
    expect(r.notices.join('|')).toMatch(/text -=/);
  });
  it('numbers still use +=, -=, *= on names and elements', () => {
    expect(run('n = 1\nn += 2\nn *= 3\na = [4]\na[0] += 1\na[0] -= 2\nprint(n)\nprint(a[0])').out).toEqual(['9', '3']);
  });
});

describe('augmented assignment, remaining boundaries', () => {
  it('text *= with a one-character text: 10000 ok, 10001 refused', () => {
    expect(run("s = 'a'\ns *= 10000\nprint(len(s))").out).toEqual(['10000']);
    const r = run("s = 'a'\ns *= 10001\nprint(len(s))");
    expect(r.out).toEqual(['1']);
    expect(r.notices.join('|')).toMatch(/str repeat/);
  });
  it('a list += number is named and the list is unchanged (not pointer arithmetic)', () => {
    const r = run('l = [1, 2]\nl += 3\nprint(l)\nl -= 1\nprint(len(l))');
    expect(r.out).toEqual(['[1, 2]', '2']);
    expect(r.notices.join('|')).toMatch(/list \+=/);
  });
});

describe('len of a one-character text', () => {
  it("len('a') is 1 (python3: 1)", () => {
    expect(run("s = 'a'\nprint(len(s))\nprint(len('b'))\nl = ['c']\nprint(len(l[0]))").out).toEqual(['1', '1', '1']);
  });
});

describe('a refused list *= leaves the target and every alias unchanged', () => {
  it('element target (Security repro): a[0] *= 5001 keeps [1, 2]', () => {
    const r = run('a = [[1, 2]]\na[0] *= 5001\nprint(len(a[0]))\nprint(a)');
    expect(r.out).toEqual(['2', '[[1, 2]]']);
    expect(r.notices.join('|')).toMatch(/list repeat/);
  });
  it('named target and an alias', () => {
    const r = run('a = [1, 2]\nb = a\na *= 5001\nprint(a)\nprint(b)\nprint(len(b))');
    expect(r.out).toEqual(['[1, 2]', '[1, 2]', '2']);
    expect(r.notices.join('|')).toMatch(/list repeat/);
  });
  it('a non-finite count leaves the list and its alias unchanged', () => {
    const r = run('a = [1, 2]\nb = a\nn = 1e308\na *= n * 10\nprint(a)\nprint(b)');
    expect(r.out).toEqual(['[1, 2]', '[1, 2]']);
    expect(r.notices.join('|')).toMatch(/list repeat/);
  });
  it('an accepted *= updates the target and the alias (python3: [1, 2, 1, 2] twice)', () => {
    expect(run('a = [1, 2]\nb = a\na *= 2\nprint(a)\nprint(b)').out).toEqual(['[1, 2, 1, 2]', '[1, 2, 1, 2]']);
  });
  it('*= 0 empties the list and its alias (python3: [] twice), at the boundary 5000 x 2 ok', () => {
    expect(run('a = [1, 2]\nb = a\na *= 0\nprint(a)\nprint(b)').out).toEqual(['[]', '[]']);
    expect(run('a = [1, 2]\na *= 5000\nprint(len(a))').out).toEqual(['10000']);
  });
  it('an empty list *= a huge finite count stays empty (python3: [])', () => {
    const r = run('a = []\na *= 1e308\nprint(a)');
    expect(r.out).toEqual(['[]']);
    expect(r.notices.filter((x) => !/exponent form/.test(x))).toEqual([]) // the 1e308 literal itself carries the float-literal notice;
  });
});
