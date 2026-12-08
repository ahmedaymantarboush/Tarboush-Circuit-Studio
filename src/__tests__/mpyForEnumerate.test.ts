// MicroPython: `for i, v in enumerate(xs[, start])` runs its body with the right index and item. Expected values are from python3 running the same lines.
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

const CASES: Array<{ name: string; src: string; out: string[] }> = [
 {
  // a bytes literal is a bytes value, so enumerate walks its bytes and prints the integer codes, which is what python3 prints for
  // the same loop (0 97 / 1 98)
  "name": "bytes_name",
  "src": "b = b\"ab\"\nfor i, k in enumerate(b):\n    print(i, k)",
  "out": [
   "0 97",
   "1 98"
  ]
 },
 {
  "name": "plain",
  "src": "xs = [5, 6, 7]\nfor i, v in enumerate(xs):\n    print(i, v)",
  "out": [
   "0 5",
   "1 6",
   "2 7"
  ]
 },
 {
  "name": "start_pos",
  "src": "xs = [5, 6]\nfor i, v in enumerate(xs, 1):\n    print(i, v)",
  "out": [
   "1 5",
   "2 6"
  ]
 },
 {
  "name": "start_kw",
  "src": "xs = [5, 6]\nfor i, v in enumerate(xs, start=10):\n    print(i, v)",
  "out": [
   "10 5",
   "11 6"
  ]
 },
 {
  "name": "start_expr",
  "src": "k = 3\nxs = [5, 6]\nfor i, v in enumerate(xs, k + 1):\n    print(i, v)",
  "out": [
   "4 5",
   "5 6"
  ]
 },
 {
  "name": "empty",
  "src": "i = 9\nv = 8\nfor i, v in enumerate([]):\n    pass\nprint(i, v)",
  "out": [
   "9 8"
  ]
 },
 {
  "name": "break_",
  "src": "for i, v in enumerate([5, 6, 7]):\n    if i == 1:\n        break\n    print(i, v)",
  "out": [
   "0 5"
  ]
 },
 {
  "name": "continue_",
  "src": "t = 0\nfor i, v in enumerate([5, 6, 7]):\n    if i == 1:\n        continue\n    t += v + i\nprint(t)",
  "out": [
   "14"
  ]
 },
 {
  "name": "after",
  "src": "for i, v in enumerate([5, 6, 7]):\n    pass\nprint(i, v)",
  "out": [
   "2 7"
  ]
 },
 {
  "name": "shadow",
  "src": "v = [1, 2]\ni = 100\nfor i, w in enumerate(v):\n    print(i, w)\nprint(i, v)",
  "out": [
   "0 1",
   "1 2",
   "1 [1, 2]"
  ]
 },
 {
  "name": "nested",
  "src": "for i, a in enumerate([1, 2]):\n    for j, b in enumerate([10, 20]):\n        print(i, j, a * b)",
  "out": [
   "0 0 10",
   "0 1 20",
   "1 0 20",
   "1 1 40"
  ]
 },
 {
  "name": "nested_same_list",
  "src": "xs = [1, 2]\nfor i, a in enumerate(xs):\n    for j, b in enumerate(xs):\n        print(i, j, a * b)",
  "out": [
   "0 0 1",
   "0 1 2",
   "1 0 2",
   "1 1 4"
  ]
 },
 {
  "name": "tuple_lit",
  "src": "for i, s in enumerate((\"a\", \"b\")):\n    print(i, s)",
  "out": [
   "0 a",
   "1 b"
  ]
 },
 {
  "name": "in_def",
  "src": "def f():\n    t = 0\n    for i, v in enumerate([5, 6, 7], 1):\n        t += i * v\n    return t\nprint(f())",
  "out": [
   "38"
  ]
 },
 {
  "name": "reassign_index",
  "src": "for i, v in enumerate([5, 6, 7]):\n    i = i * 10\n    print(i, v)",
  "out": [
   "0 5",
   "10 6",
   "20 7"
  ]
 },
 {
  "name": "append_live",
  "src": "xs = [1]\nfor i, v in enumerate(xs):\n    if i < 3:\n        xs.append(v + 1)\n    print(i, v)",
  "out": [
   "0 1",
   "1 2",
   "2 3",
   "3 4"
  ]
 },
 {
  "name": "pop_live",
  "src": "xs = [1, 2, 3, 4]\nfor i, v in enumerate(xs):\n    xs.pop()\n    print(i, v)",
  "out": [
   "0 1",
   "1 2"
  ]
 },
 {
  "name": "remove_live",
  "src": "xs = [1, 2, 3, 4]\nfor i, v in enumerate(xs):\n    if v == 1:\n        xs.remove(2)\n    print(i, v)",
  "out": [
   "0 1",
   "1 3",
   "2 4"
  ]
 },
 {
  "name": "clear_live",
  "src": "xs = [1, 2, 3]\nfor i, v in enumerate(xs):\n    xs.clear()\n    print(i, v)",
  "out": [
   "0 1"
  ]
 },
 {
  "name": "rebind",
  "src": "xs = [1, 2, 3]\nfor i, v in enumerate(xs):\n    xs = [9]\n    print(i, v)\nprint(xs)",
  "out": [
   "0 1",
   "1 2",
   "2 3",
   "[9]"
  ]
 },
 {
  "name": "start_after_iterable",
  "src": "xs = [1, 2]\ndef f():\n    global xs\n    xs = [9]\n    return 0\nfor i, v in enumerate(xs, f()):\n    print(i, v)",
  "out": [
   "0 1",
   "1 2"
  ]
 },
 {
  "name": "name_is_index",
  "src": "xs = [7, 8]\nfor xs, y in enumerate(xs):\n    print(xs, y)",
  "out": [
   "0 7",
   "1 8"
  ]
 },
 {
  "name": "string_name",
  "src": "s = \"ab\"\nfor i, c in enumerate(s):\n    print(i, c)",
  "out": [
   "0 a",
   "1 b"
  ]
 }
];
const LOUD: Record<string, string> = {
 "float_whole_var": "k = 2.0\nfor i, v in enumerate([5, 6], k):\n    print(i, v)",
 "float_whole_expr": "for i, v in enumerate([5, 6], 4.0 // 2):\n    print(i, v)",
 "float_whole_empty_list": "xs = []\nk = 2.0\nfor i, v in enumerate(xs, k):\n    print(i, v)",
 "float_lit": "for i, v in enumerate([5, 6], 1.5):\n    print(i, v)",
 "float_var": "k = 1.5\nfor i, v in enumerate([5, 6], k):\n    print(i, v)",
 "float_expr": "k = 1\nfor i, v in enumerate([5, 6], k / 2):\n    print(i, v)",
 "float_call": "for i, v in enumerate([5, 6], float(2)):\n    print(i, v)",
 "float_var_product": "k = 2 * 0.75\nfor i, v in enumerate([5, 6], k):\n    print(i, v)",
 "float_from_function": "def g():\n    return 1.5\nfor i, v in enumerate([5, 6], g()):\n    print(i, v)",
 "index_is_item": "for a, a in enumerate([5, 6]):\n    print(a)",
 "dict_name": "d = {\"a\": 1}\nfor i, k in enumerate(d):\n    print(i, k)",
 "set_name": "s = {7}\nfor i, k in enumerate(s):\n    print(i, k)",
 "gen_name": "g = (x for x in range(2))\nfor i, k in enumerate(g):\n    print(i, k)",
 "tuple_pat": "xs = [5, 6]\nfor (i, v) in enumerate(xs):\n    print(i, v)",
 "nested_pat": "for i, (a, b) in enumerate([(1, 2)]):\n    print(i, a)",
 "sorted_": "for i, v in enumerate(sorted([3, 1])):\n    print(i, v)",
 "comp": "for i, v in enumerate([x for x in range(2)]):\n    print(i, v)"
};

describe('for ... in enumerate(...)', () => {
  for (const b of BOARDS) for (const c of CASES) {
    it(`${c.name} on ${b} (python3: ${c.out.join(' / ')})`, () => expect(run(c.src, b).out).toEqual(c.out));
  }
});

// range() is a value now (fw-mpy-builtins-not-implemented), so a range held in a name enumerates python3's items.
describe('a range held in a name enumerates', () => {
  for (const b of BOARDS) it('range_name on ' + b + ' (python3: 0 0 / 1 1 / 2 2)', () => {
    const r = run('r = range(3)\nfor i, c in enumerate(r):\n    print(i, c)', b);
    expect(r.out).toEqual(['0 0', '1 1', '2 2']);
    expect(r.notices).toBe('');
  });
});

describe('enumerate shapes that are not modelled stay loud', () => {
  for (const [k, src] of Object.entries(LOUD)) {
    for (const b of BOARDS) it(`${k} on ${b}: loud, never a silent wrong result`, () => expect(run(src, b).notices).not.toBe(''));
  }
});

// a tuple literal is a value since the literal slice, so a tuple held in a name enumerates python3's items
describe('a tuple held in a name enumerates', () => {
  for (const b of BOARDS) it('tuple_name on ' + b + ' (python3: 0 5 / 1 6)', () => {
    const r = run('t = (5, 6)\nfor i, c in enumerate(t):\n    print(i, c)', b);
    expect(r.out).toEqual(['0 5', '1 6']);
    expect(r.notices).toBe('');
  });
});
