// MicroPython: `zip(range(...), xs)` (a range in any position of a zip, 2 or 3 iterables) runs its body with the right items. Expected values are from python3 running the same lines.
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
  "name": "range_first",
  "src": "xs = [5, 6, 7]\nfor i, x in zip(range(3), xs):\n    print(i, x)",
  "out": [
   "0 5",
   "1 6",
   "2 7"
  ]
 },
 {
  "name": "range_second",
  "src": "xs = [5, 6, 7]\nfor x, i in zip(xs, range(3)):\n    print(x, i)",
  "out": [
   "5 0",
   "6 1",
   "7 2"
  ]
 },
 {
  "name": "range_shorter",
  "src": "for i, x in zip(range(2), [5, 6, 7]):\n    print(i, x)",
  "out": [
   "0 5",
   "1 6"
  ]
 },
 {
  "name": "range_longer",
  "src": "for i, x in zip(range(5), [5, 6]):\n    print(i, x)",
  "out": [
   "0 5",
   "1 6"
  ]
 },
 {
  "name": "range_zero",
  "src": "for i, x in zip(range(0), [5, 6]):\n    print(i, x)\nprint(\"end\")",
  "out": [
   "end"
  ]
 },
 {
  "name": "range_negative_stop",
  "src": "for i, x in zip(range(-3), [5, 6]):\n    print(i, x)\nprint(\"end\")",
  "out": [
   "end"
  ]
 },
 {
  "name": "range_start_stop",
  "src": "for i, x in zip(range(1, 4), [5, 6, 7, 8]):\n    print(i, x)",
  "out": [
   "1 5",
   "2 6",
   "3 7"
  ]
 },
 {
  "name": "range_start_after_stop",
  "src": "for i, x in zip(range(5, 2), [5, 6, 7]):\n    print(i, x)\nprint(\"end\")",
  "out": [
   "end"
  ]
 },
 {
  "name": "range_step2",
  "src": "for i, x in zip(range(0, 10, 2), [5, 6, 7, 8, 9, 10]):\n    print(i, x)",
  "out": [
   "0 5",
   "2 6",
   "4 7",
   "6 8",
   "8 9"
  ]
 },
 {
  "name": "range_step2_odd_end",
  "src": "for i, x in zip(range(1, 8, 3), [5, 6, 7, 8, 9]):\n    print(i, x)",
  "out": [
   "1 5",
   "4 6",
   "7 7"
  ]
 },
 {
  "name": "range_step_neg",
  "src": "for i, x in zip(range(10, 0, -3), [5, 6, 7, 8, 9]):\n    print(i, x)",
  "out": [
   "10 5",
   "7 6",
   "4 7",
   "1 8"
  ]
 },
 {
  "name": "range_step_neg_empty",
  "src": "for i, x in zip(range(0, 5, -1), [5, 6]):\n    print(i, x)\nprint(\"end\")",
  "out": [
   "end"
  ]
 },
 {
  "name": "range_big_step",
  "src": "for i, x in zip(range(0, 100, 50), [5, 6, 7]):\n    print(i, x)",
  "out": [
   "0 5",
   "50 6"
  ]
 },
 {
  "name": "range_len",
  "src": "xs = [5, 6, 7]\nfor i, x in zip(range(len(xs)), xs):\n    print(i, x)",
  "out": [
   "0 5",
   "1 6",
   "2 7"
  ]
 },
 {
  "name": "range_len_list_grows",
  "src": "xs = [5, 6, 7]\nfor i, x in zip(range(len(xs)), xs):\n    if len(xs) < 6:\n        xs.append(x)\n    print(i, x)",
  "out": [
   "0 5",
   "1 6",
   "2 7"
  ]
 },
 {
  "name": "range_expr_stop",
  "src": "n = 2\nfor i, x in zip(range(n + 1), [5, 6, 7, 8]):\n    print(i, x)",
  "out": [
   "0 5",
   "1 6",
   "2 7"
  ]
 },
 {
  "name": "range_expr_mul",
  "src": "n = 2\nfor i, x in zip(range(2 * n), [5, 6, 7, 8, 9]):\n    print(i, x)",
  "out": [
   "0 5",
   "1 6",
   "2 7",
   "3 8"
  ]
 },
 {
  "name": "range_name_start_stop",
  "src": "a = 1\nb = 4\nfor i, x in zip(range(a, b), [5, 6, 7, 8]):\n    print(i, x)",
  "out": [
   "1 5",
   "2 6",
   "3 7"
  ]
 },
 {
  "name": "range_rebinds_n_in_body",
  "src": "n = 3\nxs = [5, 6, 7, 8]\nfor i, x in zip(range(n), xs):\n    n = 1\n    print(i, x)\nprint(n)",
  "out": [
   "0 5",
   "1 6",
   "2 7",
   "1"
  ]
 },
 {
  "name": "range_n_grows_in_body",
  "src": "n = 2\nxs = [5, 6, 7, 8]\nfor i, x in zip(range(n), xs):\n    n = n + 1\n    print(i, x)",
  "out": [
   "0 5",
   "1 6"
  ]
 },
 {
  "name": "eval_order_range_then_call",
  "src": "n = 3\ndef g():\n    global n\n    n = 1\n    return 9\nfor i, x in zip(range(n), [g(), 8, 7]):\n    print(i, x)\nprint(n)",
  "out": [
   "0 9",
   "1 8",
   "2 7",
   "1"
  ]
 },
 {
  "name": "eval_order_call_then_range_name",
  "src": "n = 3\ndef g():\n    global n\n    n = 1\n    return 9\nfor x, i in zip([g(), 8, 7], range(n)):\n    print(x, i)\nprint(n)",
  "out": [
   "9 0",
   "1"
  ]
 },
 {
  "name": "range_in_middle",
  "src": "for x, i, y in zip([1, 2, 3], range(2), [7, 8, 9]):\n    print(x, i, y)",
  "out": [
   "1 0 7",
   "2 1 8"
  ]
 },
 {
  "name": "three_range_first",
  "src": "for i, x, y in zip(range(3), [5, 6, 7], [8, 9, 10]):\n    print(i, x, y)",
  "out": [
   "0 5 8",
   "1 6 9",
   "2 7 10"
  ]
 },
 {
  "name": "three_range_last",
  "src": "for x, y, i in zip([5, 6, 7], [8, 9, 10], range(1, 4)):\n    print(x, y, i)",
  "out": [
   "5 8 1",
   "6 9 2",
   "7 10 3"
  ]
 },
 {
  "name": "two_ranges",
  "src": "for i, j in zip(range(3), range(10, 13)):\n    print(i, j)",
  "out": [
   "0 10",
   "1 11",
   "2 12"
  ]
 },
 {
  "name": "two_ranges_unequal",
  "src": "for i, j in zip(range(5), range(10, 12)):\n    print(i, j)",
  "out": [
   "0 10",
   "1 11"
  ]
 },
 {
  "name": "three_ranges",
  "src": "for i, j, k in zip(range(2), range(3), range(4)):\n    print(i, j, k)",
  "out": [
   "0 0 0",
   "1 1 1"
  ]
 },
 {
  "name": "nested",
  "src": "for i, x in zip(range(2), [5, 6]):\n    for j, y in zip(range(2), [7, 8]):\n        print(i, x, j, y)",
  "out": [
   "0 5 0 7",
   "0 5 1 8",
   "1 6 0 7",
   "1 6 1 8"
  ]
 },
 {
  "name": "nested_same_range_args",
  "src": "n = 2\nfor i, x in zip(range(n), [5, 6]):\n    for j, y in zip(range(n), [7, 8]):\n        print(i, j, x + y)",
  "out": [
   "0 0 12",
   "0 1 13",
   "1 0 13",
   "1 1 14"
  ]
 },
 {
  "name": "in_def",
  "src": "def f(xs):\n    t = 0\n    for i, x in zip(range(len(xs)), xs):\n        t += i * x\n    return t\nprint(f([5, 6, 7]))",
  "out": [
   "20"
  ]
 },
 {
  "name": "break_",
  "src": "for i, x in zip(range(5), [5, 6, 7, 8]):\n    if i == 2:\n        break\n    print(i, x)",
  "out": [
   "0 5",
   "1 6"
  ]
 },
 {
  "name": "continue_",
  "src": "t = 0\nfor i, x in zip(range(4), [5, 6, 7, 8]):\n    if i == 1:\n        continue\n    t += i * x\nprint(t)",
  "out": [
   "38"
  ]
 },
 {
  "name": "after_loop",
  "src": "for i, x in zip(range(3), [5, 6, 7]):\n    pass\nprint(i, x)",
  "out": [
   "2 7"
  ]
 },
 {
  "name": "after_loop_empty",
  "src": "i = 7\nx = 8\nfor i, x in zip(range(0), [5]):\n    pass\nprint(i, x)",
  "out": [
   "7 8"
  ]
 },
 {
  "name": "target_is_range_arg",
  "src": "n = 3\nfor n, x in zip(range(n), [5, 6, 7]):\n    print(n, x)\nprint(n)",
  "out": [
   "0 5",
   "1 6",
   "2 7",
   "2"
  ]
 },
 {
  "name": "reassign_target",
  "src": "for i, x in zip(range(3), [5, 6, 7]):\n    i = i * 10\n    print(i, x)",
  "out": [
   "0 5",
   "10 6",
   "20 7"
  ]
 },
 {
  "name": "string_name",
  "src": "s = \"ab\"\nfor i, c in zip(range(2), s):\n    print(i, c)",
  "out": [
   "0 a",
   "1 b"
  ]
 },
 {
  "name": "tuple_lit",
  "src": "for i, c in zip(range(2), (\"a\", \"b\")):\n    print(i, c)",
  "out": [
   "0 a",
   "1 b"
  ]
 }
];
const LOUD: Record<string, string> = {
 "float_stop_lit": "for i, x in zip(range(2.5), [5, 6, 7]):\n    print(i, x)",
 "float_stop_whole_lit": "for i, x in zip(range(3.0), [5, 6, 7]):\n    print(i, x)",
 "float_start_lit": "for i, x in zip(range(0.5, 3), [5, 6, 7]):\n    print(i, x)",
 "float_stop_var": "k = 2.5\nfor i, x in zip(range(k), [5, 6, 7]):\n    print(i, x)",
 "float_whole_var": "k = 3.0\nfor i, x in zip(range(k), [5, 6, 7]):\n    print(i, x)",
 "float_expr_div": "n = 4\nfor i, x in zip(range(n / 2), [5, 6, 7]):\n    print(i, x)",
 "float_expr_floatcall": "for i, x in zip(range(float(2)), [5, 6, 7]):\n    print(i, x)",
 "float_from_function": "def g():\n    return 2.5\nk = g()\nfor i, x in zip(range(k), [5, 6, 7]):\n    print(i, x)",
 "float_step_lit": "for i, x in zip(range(0, 3, 0.5), [5, 6, 7]):\n    print(i, x)",
 "step_zero": "for i, x in zip(range(0, 3, 0), [5, 6, 7]):\n    print(i, x)",
 "step_var": "s = 2\nfor i, x in zip(range(0, 6, s), [5, 6, 7]):\n    print(i, x)",
 "step_expr": "for i, x in zip(range(0, 6, 1 + 1), [5, 6, 7]):\n    print(i, x)",
 "four_args": "for i, x in zip(range(1, 2, 3, 4), [5, 6, 7]):\n    print(i, x)",
 "zero_args": "for i, x in zip(range(), [5, 6, 7]):\n    print(i, x)",
 "kw_arg": "for i, x in zip(range(stop=3), [5, 6, 7]):\n    print(i, x)",
 "string_arg": "for i, x in zip(range(\"3\"), [5, 6, 7]):\n    print(i, x)",
 "list_arg": "n = [3]\nfor i, x in zip(range(n), [5, 6, 7]):\n    print(i, x)",
 "none_arg": "for i, x in zip(range(None), [5, 6, 7]):\n    print(i, x)",
 "call_arg": "def f():\n    return 3\nfor i, x in zip(range(f()), [5, 6, 7]):\n    print(i, x)",
 "attr_arg": "import math\nfor i, x in zip(range(math.pi), [5, 6, 7]):\n    print(i, x)",
 "index_arg": "m = [3, 4]\nfor i, x in zip(range(m[0]), [5, 6, 7]):\n    print(i, x)",
 "undefined_stop_in_len": "for i, x in zip(range(len(nope)), [5, 6, 7]):\n    print(i, x)",
 "undefined_start": "for i, x in zip(range(nope, 3), [5, 6, 7]):\n    print(i, x)",
 "assigned_after": "for i, x in zip(range(later), [5, 6, 7]):\n    print(i, x)\nlater = 2",
 "undefined_arg": "for i, x in zip(range(nope), [5, 6, 7]):\n    print(i, x)",
 "list_of_range": "for i, x in zip(list(range(3)), [5, 6, 7]):\n    print(i, x)",
 "reversed_range": "for i, x in zip(reversed(range(3)), [5, 6, 7]):\n    print(i, x)",
 "sorted_range": "for i, x in zip(sorted(range(3)), [5, 6, 7]):\n    print(i, x)",
 "range_plus_range": "for i, x in zip(range(2) + range(2), [5, 6, 7]):\n    print(i, x)",
 "range_slice": "for i, x in zip(range(5)[1:], [5, 6, 7]):\n    print(i, x)",
 "range_index": "for i, x in zip(range(5)[1], [5, 6, 7]):\n    print(i, x)",
 "range_in_enumerate": "for i, (j, x) in enumerate(zip(range(2), [5, 6])):\n    print(i, j, x)",
 "range_alone_in_zip": "for i, in zip(range(3)):\n    print(i)",
 "range_tuple_pattern": "for (i, x) in zip(range(2), [5, 6]):\n    print(i, x)",
 "range_target_count_mismatch": "for i, x, y in zip(range(2), [5, 6]):\n    print(i, x)",
 "range_four_iterables": "for a, b, c, d in zip(range(1), range(1), range(1), range(1)):\n    print(a)",
 "range_zip_name": "z = zip(range(2), [5, 6])\nfor i, x in z:\n    print(i, x)",
 "range_kw_strict": "for i, x in zip(range(2), [5, 6], strict=True):\n    print(i, x)",
 "call_assigned_callee": "f = len\nxs = [5, 6, 7]\nfor i, x in zip(range(f(xs)), xs):\n    print(i, x)",
 "len_bare": "for i, x in zip(range(len + 1), [5, 6, 7]):\n    print(i, x)",
 "range_plus_paren": "n = 2\nfor i, x in zip(range(n) + (1), [5, 6, 7]):\n    print(i, x)",
 "bare_len": "for i, x in zip(range(len), [5, 6, 7]):\n    print(i, x)"
};

describe('for ... in zip(range(...), ...)', () => {
  for (const b of BOARDS) for (const c of CASES) {
    it(`${c.name} on ${b} (python3: ${c.out.join(' / ')})`, () => {
      const r = run(c.src, b);
      expect(r.out).toEqual(c.out);
      expect(r.notices, 'a modelled shape raises no notice').toBe('');
    });
  }
});

// range() is a value now (fw-mpy-builtins-not-implemented): a range held in a name zips on either side with python3's items.
describe('a range held in a name zips', () => {
  for (const b of BOARDS) it('range_name on ' + b + ' (python3: 0 5 / 1 6 / 2 7)', () => {
    const r = run('r = range(3)\nfor i, x in zip(r, [5, 6, 7]):\n    print(i, x)', b);
    expect(r.out).toEqual(['0 5', '1 6', '2 7']);
    expect(r.notices).toBe('');
  });
  for (const b of BOARDS) it('range_name_second on ' + b + ' (python3: 5 0 / 6 1 / 7 2)', () => {
    const r = run('r = range(3)\nfor x, i in zip([5, 6, 7], r):\n    print(x, i)', b);
    expect(r.out).toEqual(['5 0', '6 1', '7 2']);
    expect(r.notices).toBe('');
  });
});

describe('range shapes in zip that are not modelled stay loud', () => {
  for (const [k, src] of Object.entries(LOUD)) {
    for (const b of BOARDS) it(`${k} on ${b}: loud, never a silent wrong result`, () => expect(run(src, b).notices).not.toBe(''));
  }
});

// A shape that is not modelled keeps the whole zip line out of the modelled path: the fallback leaves the body inline, so it runs
// once with the stale 0s instead of iterating. The output is what tells "loud and not modelled" apart from "loud but modelled
// from a value python would have rejected"; the notice alone cannot, because the fallback evaluates zip's arguments too and raises
// its own notice for the same line.
const NOT_MODELLED: Record<string, string> = {
 call_assigned_callee: "f = len\nxs = [5, 6, 7]\nfor i, x in zip(range(f(xs)), xs):\n    print(i, x)",
 float_expr_div: "n = 4\nfor i, x in zip(range(n / 2), [5, 6, 7]):\n    print(i, x)",
 float_stop_lit: "for i, x in zip(range(2.5), [5, 6, 7]):\n    print(i, x)",
 float_expr_floatcall: "for i, x in zip(range(float(2)), [5, 6, 7]):\n    print(i, x)",
 undefined_stop_in_len: "for i, x in zip(range(len(nope)), [5, 6, 7]):\n    print(i, x)"
};

describe('a range shape that is not modelled does not become a loop', () => {
  for (const [k, src] of Object.entries(NOT_MODELLED)) {
    for (const b of BOARDS) it(`${k} on ${b}: loud, and the body is not iterated`, () => {
      const r = run(src, b);
      expect(r.notices).not.toBe('');
      expect(r.out).toEqual(['0 0']); // the fallback runs the body once with the stale 0s, so it is not a loop
    });
  }
});
