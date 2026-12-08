// MicroPython: `for a, b in zip(P, Q)` and `for a, b, c in zip(P, Q, R)` run their body with the right items. Expected values are from python3 running the same lines.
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
  "name": "two_lists",
  "src": "a = [1, 2, 3]\nb = [10, 20, 30]\nfor x, y in zip(a, b):\n    print(x, y)",
  "out": [
   "1 10",
   "2 20",
   "3 30"
  ]
 },
 {
  "name": "unequal_first_short",
  "src": "for x, y in zip([1, 2], [10, 20, 30]):\n    print(x, y)",
  "out": [
   "1 10",
   "2 20"
  ]
 },
 {
  "name": "unequal_second_short",
  "src": "for x, y in zip([1, 2, 3], [10]):\n    print(x, y)",
  "out": [
   "1 10"
  ]
 },
 {
  "name": "empty_first",
  "src": "for x, y in zip([], [1, 2]):\n    print(x, y)\nprint(\"end\")",
  "out": [
   "end"
  ]
 },
 {
  "name": "empty_second",
  "src": "for x, y in zip([1, 2], []):\n    print(x, y)\nprint(\"end\")",
  "out": [
   "end"
  ]
 },
 {
  "name": "three",
  "src": "for x, y, z in zip([1, 2], [3, 4], [5, 6]):\n    print(x, y, z)",
  "out": [
   "1 3 5",
   "2 4 6"
  ]
 },
 {
  "name": "three_unequal",
  "src": "for x, y, z in zip([1, 2, 3], [4, 5], [6, 7, 8]):\n    print(x, y, z)",
  "out": [
   "1 4 6",
   "2 5 7"
  ]
 },
 {
  "name": "three_short_first",
  "src": "for x, y, z in zip([1], [4, 5], [6, 7, 8]):\n    print(x, y, z)",
  "out": [
   "1 4 6"
  ]
 },
 {
  "name": "three_short_last",
  "src": "for x, y, z in zip([1, 2, 3], [4, 5, 6], [7]):\n    print(x, y, z)",
  "out": [
   "1 4 7"
  ]
 },
 {
  "name": "three_empty_middle",
  "src": "for x, y, z in zip([1, 2], [], [6, 7]):\n    print(x, y, z)\nprint(\"end\")",
  "out": [
   "end"
  ]
 },
 {
  "name": "three_names",
  "src": "a = [1, 2]\nb = [3, 4]\nc = [5, 6]\nfor x, y, z in zip(a, b, c):\n    print(x + y + z)",
  "out": [
   "9",
   "12"
  ]
 },
 {
  "name": "tuple_lits",
  "src": "for x, y in zip((1, 2), (\"a\", \"b\")):\n    print(x, y)",
  "out": [
   "1 a",
   "2 b"
  ]
 },
 {
  "name": "tuple_lit_three",
  "src": "for x, y, z in zip((1, 2), (\"a\", \"b\"), (7, 8)):\n    print(x, y, z)",
  "out": [
   "1 a 7",
   "2 b 8"
  ]
 },
 {
  "name": "same_list_twice",
  "src": "a = [1, 2]\nfor x, y in zip(a, a):\n    print(x, y)",
  "out": [
   "1 1",
   "2 2"
  ]
 },
 {
  "name": "five",
  "src": "for x, y in zip([1, 2, 3, 4, 5], [6, 7, 8, 9, 10]):\n    print(x * y)",
  "out": [
   "6",
   "14",
   "24",
   "36",
   "50"
  ]
 },
 {
  "name": "body_rebinds_a",
  "src": "a = [1, 2, 3]\nb = [4, 5, 6]\nfor x, y in zip(a, b):\n    a = [9]\n    print(x, y)\nprint(a)",
  "out": [
   "1 4",
   "2 5",
   "3 6",
   "[9]"
  ]
 },
 {
  "name": "body_rebinds_b",
  "src": "a = [1, 2, 3]\nb = [4, 5, 6]\nfor x, y in zip(a, b):\n    b = [9]\n    print(x, y)\nprint(b)",
  "out": [
   "1 4",
   "2 5",
   "3 6",
   "[9]"
  ]
 },
 {
  "name": "body_append_a",
  "src": "a = [1]\nb = [5, 6, 7]\nfor x, y in zip(a, b):\n    if len(a) < 3:\n        a.append(x + 1)\n    print(x, y)",
  "out": [
   "1 5",
   "2 6",
   "3 7"
  ]
 },
 {
  "name": "body_append_b",
  "src": "a = [1, 2, 3]\nb = [5]\nfor x, y in zip(a, b):\n    if len(b) < 3:\n        b.append(y + 1)\n    print(x, y)",
  "out": [
   "1 5",
   "2 6",
   "3 7"
  ]
 },
 {
  "name": "body_pop_a",
  "src": "a = [1, 2, 3, 4]\nb = [5, 6, 7, 8]\nfor x, y in zip(a, b):\n    a.pop()\n    print(x, y)",
  "out": [
   "1 5",
   "2 6"
  ]
 },
 {
  "name": "body_pop_b",
  "src": "a = [1, 2, 3, 4]\nb = [5, 6, 7, 8]\nfor x, y in zip(a, b):\n    b.pop()\n    print(x, y)",
  "out": [
   "1 5",
   "2 6"
  ]
 },
 {
  "name": "body_pop_c",
  "src": "a = [1, 2, 3, 4]\nb = [5, 6, 7, 8]\nc = [9, 9, 9, 9]\nfor x, y, z in zip(a, b, c):\n    c.pop()\n    print(x, y, z)",
  "out": [
   "1 5 9",
   "2 6 9"
  ]
 },
 {
  "name": "body_clear_a",
  "src": "a = [1, 2, 3]\nb = [4, 5, 6]\nfor x, y in zip(a, b):\n    a.clear()\n    print(x, y)",
  "out": [
   "1 4"
  ]
 },
 {
  "name": "a_is_loop_name",
  "src": "a = [1, 2]\nb = [3, 4]\nfor a, y in zip(a, b):\n    print(a, y)\nprint(a)",
  "out": [
   "1 3",
   "2 4",
   "2"
  ]
 },
 {
  "name": "b_is_loop_name",
  "src": "a = [1, 2]\nb = [3, 4]\nfor x, b in zip(a, b):\n    print(x, b)\nprint(b)",
  "out": [
   "1 3",
   "2 4",
   "4"
  ]
 },
 {
  "name": "swapped_targets",
  "src": "for y, x in zip([1, 2], [10, 20]):\n    print(y, x)",
  "out": [
   "1 10",
   "2 20"
  ]
 },
 {
  "name": "break_",
  "src": "for x, y in zip([1, 2, 3], [4, 5, 6]):\n    if x == 2:\n        break\n    print(x, y)",
  "out": [
   "1 4"
  ]
 },
 {
  "name": "continue_",
  "src": "t = 0\nfor x, y in zip([1, 2, 3], [4, 5, 6]):\n    if x == 2:\n        continue\n    t += x * y\nprint(t)",
  "out": [
   "22"
  ]
 },
 {
  "name": "after_loop",
  "src": "for x, y in zip([1, 2], [3, 4]):\n    pass\nprint(x, y)",
  "out": [
   "2 4"
  ]
 },
 {
  "name": "after_loop_three",
  "src": "for x, y, z in zip([1, 2], [3, 4], [5, 6]):\n    pass\nprint(x, y, z)",
  "out": [
   "2 4 6"
  ]
 },
 {
  "name": "after_loop_empty",
  "src": "x = 7\ny = 8\nfor x, y in zip([], []):\n    pass\nprint(x, y)",
  "out": [
   "7 8"
  ]
 },
 {
  "name": "shadow_names",
  "src": "x = 100\ny = 200\nfor x, y in zip([1], [2]):\n    pass\nprint(x, y)",
  "out": [
   "1 2"
  ]
 },
 {
  "name": "nested_zip",
  "src": "for x, y in zip([1, 2], [3, 4]):\n    for p, q in zip([10, 20], [30, 40]):\n        print(x, y, p, q)",
  "out": [
   "1 3 10 30",
   "1 3 20 40",
   "2 4 10 30",
   "2 4 20 40"
  ]
 },
 {
  "name": "nested_same",
  "src": "a = [1, 2]\nb = [3, 4]\nfor x, y in zip(a, b):\n    for p, q in zip(a, b):\n        print(x, y, p, q)",
  "out": [
   "1 3 1 3",
   "1 3 2 4",
   "2 4 1 3",
   "2 4 2 4"
  ]
 },
 {
  "name": "nested_three",
  "src": "a = [1, 2]\nfor x, y, z in zip(a, a, a):\n    for p, q, r in zip(a, a, a):\n        print(x + p, y + q, z + r)",
  "out": [
   "2 2 2",
   "3 3 3",
   "3 3 3",
   "4 4 4"
  ]
 },
 {
  "name": "in_def",
  "src": "def f():\n    t = 0\n    for x, y in zip([1, 2, 3], [4, 5, 6]):\n        t += x * y\n    return t\nprint(f())",
  "out": [
   "32"
  ]
 },
 {
  "name": "in_def_three",
  "src": "def f(a):\n    t = 0\n    for x, y, z in zip(a, a, [1, 1, 1]):\n        t += x * y + z\n    return t\nprint(f([1, 2, 3]))",
  "out": [
   "17"
  ]
 },
 {
  "name": "eval_order_literals",
  "src": "log = []\ndef f(n):\n    log.append(n)\n    return n\nfor x, y in zip([f(\"a\")], [f(\"b\")]):\n    pass\nprint(log)",
  "out": [
   "['a', 'b']"
  ]
 },
 {
  "name": "eval_order_three",
  "src": "log = []\ndef f(n):\n    log.append(n)\n    return n\nfor x, y, z in zip([f(1)], [f(2)], [f(3)]):\n    pass\nprint(log)",
  "out": [
   "[1, 2, 3]"
  ]
 },
 {
  "name": "old_a_kept",
  "src": "a = [1]\ndef g():\n    global a\n    a = [8]\n    return 5\nfor x, y in zip(a, [g()]):\n    print(x, y)\nprint(a)",
  "out": [
   "1 5",
   "[8]"
  ]
 },
 {
  "name": "string_name",
  "src": "s = \"ab\"\nfor c, d in zip(s, [1, 2]):\n    print(c, d)",
  "out": [
   "a 1",
   "b 2"
  ]
 },
 {
  "name": "reassign_loopvar",
  "src": "for x, y in zip([1, 2], [3, 4]):\n    x = x * 10\n    print(x, y)",
  "out": [
   "10 3",
   "20 4"
  ]
 },
 {
  "name": "zip_inside_enumerate_body",
  "src": "for i in range(2):\n    for x, y in zip([1, 2], [3, 4]):\n        print(i, x, y)",
  "out": [
   "0 1 3",
   "0 2 4",
   "1 1 3",
   "1 2 4"
  ]
 }
];
const LOUD: Record<string, string> = {
 "int_name": "n = 5\nfor x, y in zip(n, [1, 2]):\n    print(x, y)",
 "float_name": "f = 2.5\nfor x, y in zip([1, 2], f):\n    print(x, y)",
 "none_name": "z = None\nfor x, y in zip(z, [1]):\n    print(x, y)",
 "undefined_name": "for x, y in zip(nope, [1]):\n    print(x, y)",
 "func_name": "def f():\n    return 1\nfor x, y in zip(f, [1]):\n    print(x, y)",
 "list_concat_args": "for x, y in zip([1] + [2], [3, 4]):\n    print(x, y)",
 "tuple_plus": "for x, y in zip((1, 2) + (3,), [1, 2, 3]):\n    print(x, y)",
 "list_times": "for x, y in zip([0] * 2, [1, 2]):\n    print(x, y)",
 "list_index_after": "for x, y in zip([1, 2][0], [1]):\n    print(x, y)",
 "dict_name": "d = {1: 2}\nfor x, y in zip(d, [3]):\n    print(x, y)",
 "comp": "for x, y in zip([i for i in range(2)], [3, 4]):\n    print(x, y)",
 "gen": "g = (i for i in range(2))\nfor x, y in zip(g, [3, 4]):\n    print(x, y)",
 "sorted_": "for x, y in zip(sorted([2, 1]), [3, 4]):\n    print(x, y)",
 "reversed_": "for x, y in zip(reversed([2, 1]), [3, 4]):\n    print(x, y)",
 "nested_pat": "for x, (y, z) in zip([1], [(2, 3)]):\n    print(x, y, z)",
 "paren_pat": "for (x, y) in zip([1, 2], [3, 4]):\n    print(x, y)",
 "star_pat": "for x, *y in zip([1], [2]):\n    print(x, y)",
 "single_target_tuple": "for t in zip([1, 2], [3, 4]):\n    print(t)",
 "one_iterable": "for x in zip([1, 2]):\n    print(x)",
 "one_iterable_two_targets": "for x, y in zip([1, 2]):\n    print(x)",
 "arity_mismatch_three_targets": "for x, y, z in zip([1], [2]):\n    print(x)",
 "arity_mismatch_two_targets": "for x, y in zip([1], [2], [3]):\n    print(x)",
 "zero_args": "for x, y in zip():\n    print(x)",
 "four": "for a, b, c, d in zip([1], [2], [3], [4]):\n    print(a, b, c, d)",
 "kw_strict": "for x, y in zip([1], [2], strict=True):\n    print(x, y)",
 "call_in_arg": "def f():\n    return [1, 2]\nfor x, y in zip(f(), [3, 4]):\n    print(x, y)",
 "zip_name": "z = zip([1], [2])\nfor x, y in z:\n    print(x, y)",
 "list_of_zip": "print(list(zip([1, 2], [3, 4])))",
 "dict_of_zip": "print(dict(zip([1, 2], [3, 4])))",
 "enumerate_of_zip": "for i, (x, y) in enumerate(zip([1, 2], [3, 4])):\n    print(i, x, y)",
 "string_literal_arg": "for c, d in zip(\"ab\", [1, 2]):\n    print(c, d)",
 "same_targets": "for x, x in zip([1, 2], [3, 4]):\n    print(x)",
 "same_targets_three": "for x, y, x in zip([1, 2], [3, 4], [5, 6]):\n    print(x, y)",
 "concat_arg": "for x, y in zip([1] + [2], [3, 4]):\n    print(x, y)",
 "slice_arg": "xs = [1, 2, 3]\nfor x, y in zip(xs[1:], xs):\n    print(x, y)",
 "index_arg": "m = [[1, 2], [3, 4]]\nfor x, y in zip(m[0], m[1]):\n    print(x, y)",
 "attr_arg": "import math\nfor x, y in zip(math.pi, [1]):\n    print(x)"
};

describe('for ... in zip(...)', () => {
  for (const b of BOARDS) for (const c of CASES) {
    it(`${c.name} on ${b} (python3: ${c.out.join(' / ')})`, () => expect(run(c.src, b).out).toEqual(c.out));
  }
});

// range() is a value now (fw-mpy-builtins-not-implemented), so a range held in a name zips with python3's items.
describe('a range held in a name zips', () => {
  for (const b of BOARDS) it('range_name on ' + b + ' (python3: 0 3 / 1 4)', () => {
    const r = run('r = range(2)\nfor x, y in zip(r, [3, 4]):\n    print(x, y)', b);
    expect(r.out).toEqual(['0 3', '1 4']);
    expect(r.notices).toBe('');
  });
});

describe('zip shapes that are not modelled stay loud', () => {
  for (const [k, src] of Object.entries(LOUD)) {
    for (const b of BOARDS) it(`${k} on ${b}: loud, never a silent wrong result`, () => expect(run(src, b).notices).not.toBe(''));
  }
});

// a tuple literal is a value since the literal slice, so a tuple held in a name zips python3's items
describe('a tuple held in a name zips', () => {
  for (const b of BOARDS) it('tuple_name on ' + b + ' (python3: 1 3 / 2 4)', () => {
    const r = run('a = (1, 2)\nb = [3, 4]\nfor x, y in zip(a, b):\n    print(x, y)', b);
    expect(r.out).toEqual(['1 3', '2 4']);
    expect(r.notices).toBe('');
  });
});
