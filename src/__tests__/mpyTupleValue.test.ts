// MicroPython: a tuple is a value. Every expectation below is python3's output for the same source, measured on 2026-12-08 with
// the one-liners in the comments. What is not modelled yet stays loud and is pinned at the bottom, so this file cannot pass by
// the gap quietly disappearing or by a new shape answering a plausible wrong value.
import { describe, expect, it } from 'vitest';
import { SimulationEngine } from '../simulation/simulationEngine';
import { GUARD_MUTATIONS, setGuardMutations } from '../simulation/cPythonRuntime';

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

const VALUES: Array<[string, string, string[]]> = [
  ['tuple_of_list', 'print(tuple([1, 2]))', ['(1, 2)']],
  ['tuple_empty', 'print(tuple())', ['()']],
  ['tuple_single', 'print(tuple([1]))', ['(1,)']],
  ['tuple_of_text', 'print(tuple("ab"))', ["('a', 'b')"]],
  ['tuple_of_empty_text', 'print(tuple(""))', ['()']],
  ['tuple_of_range', 'print(tuple(range(3)))', ['(0, 1, 2)']],
  ['tuple_of_range_empty', 'print(tuple(range(0)))', ['()']],
  ['tuple_of_tuple', 'print(tuple(tuple([1, 2])))', ['(1, 2)']],
  ['tuple_nested', 'print(tuple([1, [2, 3]]))', ['(1, [2, 3])']],
  ['tuple_of_lists', 'print(tuple([[1], [2]]))', ['([1], [2])']],
  ['tuple_of_bools', 'print(tuple([True, False]))', ['(True, False)']],
  ['tuple_of_text_item', 'print(tuple(["ab"]))', ["('ab',)"]],
  ['len_tuple', 't = tuple([1, 2])\nprint(len(t))', ['2']],
  ['len_empty', 'print(len(tuple()))', ['0']],
  ['len_nested', 'print(len(tuple([1, [2, 3]])))', ['2']],
  ['index_first', 't = tuple([1, 2])\nprint(t[0])', ['1']],
  ['index_last', 't = tuple([1, 2])\nprint(t[-1])', ['2']],
  ['index_on_a_call', 'print(tuple([1, 2])[0])', ['1']],
  // python3 indexes a sequence with a bool because a bool is an int: t[True] is t[1]
  ['index_true', 't = tuple([5, 6])\nprint(t[True])', ['6']],
  ['eq_list_is_false', 'print(tuple([1, 2]) == [1, 2])', ['False']],
  ['eq_tuple_is_true', 'print(tuple([1, 2]) == tuple([1, 2]))', ['True']],
  ['eq_int_is_false', 't = tuple([1, 2])\nprint(t == 1)', ['False']],
  ['ne_tuple', 't = tuple([1, 2])\nprint(t != tuple([1, 3]))', ['True']],
  ['eq_across_number_kinds', 't = tuple([1, 2])\nprint(t == tuple([1, 2.0]))', ['True']],
  ['concat', 't = tuple([1, 2])\nprint(t + t)', ['(1, 2, 1, 2)']],
  ['concat_augmented', 't = tuple([1, 2])\nt += t\nprint(t)', ['(1, 2, 1, 2)']],
  ['repeat', 't = tuple([1, 2])\nprint(t * 2)', ['(1, 2, 1, 2)']],
  ['repeat_reversed', 't = tuple([1, 2])\nprint(2 * t)', ['(1, 2, 1, 2)']],
  ['repeat_zero', 't = tuple([1, 2])\nprint(t * 0)', ['()']],
  ['repeat_negative', 't = tuple([1, 2])\nprint(t * -1)', ['()']],
  ['repeat_augmented', 't = tuple([1])\nt *= 3\nprint(t)', ['(1, 1, 1)']],
  ['order_lt', 'print(tuple([1, 2]) < tuple([1, 3]))', ['True']],
  ['order_prefix', 'print(tuple([1, 2]) < tuple([1, 2, 0]))', ['True']],
  ['order_shorter', 't = tuple([1, 2])\nprint(t < tuple([1, 2, 3]))', ['True']],
  ['order_mixed_numbers', 'print(tuple([1, 2]) < tuple([1, 2.5]))', ['True']],
  ['divmod_positive', 'print(divmod(7, 2))', ['(3, 1)']],
  // python's divmod floors: divmod(-7, 2) is (-4, 1), not (-3, -1)
  ['divmod_negative', 'print(divmod(-7, 2))', ['(-4, 1)']],
  ['divmod_bool', 'print(divmod(True, True))', ['(1, 0)']],
  ['min_tuple', 'print(min(tuple([3, 1])))', ['1']],
  ['max_tuple', 'print(max(tuple([3, 1])))', ['3']],
  ['str_tuple', 't = tuple([1, 2])\nprint(str(t))', ['(1, 2)']],
  ['str_nested', 't = tuple([1, [2]])\nprint(str(t))', ['(1, [2])']],
  ['repr_tuple', 't = tuple([1, 2])\nprint(repr(t))', ['(1, 2)']],
  ['list_of_tuple', 't = tuple([1, 2])\nprint(list(t))', ['[1, 2]']],
  ['sorted_tuple', 't = tuple([3, 1])\nprint(sorted(t))', ['[1, 3]']],
  ['sum_tuple', 't = tuple([1, 2])\nprint(sum(t))', ['3']],
  ['sum_empty', 'print(sum(tuple()))', ['0']],
  ['mean_of_tuple', 't = tuple([1, 2])\nprint(sum(t) / len(t))', ['1.5']],
  ['bool_full', 't = tuple([1, 2])\nprint(bool(t))', ['True']],
  ['bool_empty', 'print(bool(tuple()))', ['False']],
  ['not_empty', 't = tuple([1, 2])\nprint(not t)', ['False']],
  ['in_tuple', 't = tuple([1, 2])\nprint(2 in t)', ['True']],
  ['in_tuple_text', 't = tuple(["a"])\nprint("a" in t)', ['True']],
  ['in_tuple_nested', 't = tuple([[1, 2]])\nprint([1, 2] in t)', ['True']],
  ['min_bool_tuple', 'print(min(tuple([True, False])))', ['False']],
  ['max_single', 'print(max(tuple([5])))', ['5']],
  ['index_start', 't = tuple([1, 2, 1])\nprint(t.index(1, 1))', ['2']],
  ['index_start_stop', 't = tuple([1, 2, 1])\nprint(t.index(1, 0, 2))', ['0']],
  ['index_negative_start', 't = tuple([1, 2])\nprint(t.index(2, -1))', ['1']],
  ['index_method', 't = tuple([1, 2])\nprint(t.index(2))', ['1']],
  ['count_method', 't = tuple([1, 1])\nprint(t.count(1))', ['2']],
  ['tuple_in_a_list', 'l = [tuple([1, 2])]\nprint(l[0][1])', ['2']],
  ['list_equality_with_tuples', 'print([tuple([1, 2])] == [tuple([1, 2])])', ['True']],
  ['read_beside_a_read', 't = tuple([1, 2])\nprint(len(t) + t[0])', ['3']],
];

describe('a tuple is a value, with python3 the expectation', () => {
  for (const [name, src, want] of VALUES) {
    for (const b of BOARDS) it(`${name} on ${b}`, () => expect(run(src, b).out).toEqual(want));
  }
});

// python3 refuses every one of these with a sentence, and the program stops there. The sentence is the last line of the output,
// so a case that printed a plausible value and carried on would fail here rather than pass quietly.
const ERRORS: Array<[string, string, RegExp]> = [
  ['index_out_of_range', 't = tuple([1, 2])\nprint(t[5])', /^IndexError: tuple index out of range$/],
  ['index_float', 't = tuple([1, 2])\nprint(t[1.5])', /^TypeError: tuple indices must be integers or slices, not float$/],
  ['item_assignment', 't = tuple([1, 2])\nt[0] = 5', /^TypeError: 'tuple' object does not support item assignment$/],
  ['repeat_float', 't = tuple([1, 2])\nprint(t * 1.5)', /^TypeError: can't multiply sequence by non-int of type 'float'$/],
  ['add_int', 't = tuple([1, 2])\nprint(t + 1)', /^TypeError: can only concatenate tuple \(not "int"\) to tuple$/],
  ['add_int_augmented', 't = tuple([1, 2])\nt += 1', /^TypeError: can only concatenate tuple \(not "int"\) to tuple$/],
  ['subtract_int', 't = tuple([1, 2])\nprint(t - 1)', /^TypeError: unsupported operand type\(s\) for -: 'tuple' and 'int'$/],
  ['subtract_tuple', 't = tuple([1, 2])\nprint(t - t)', /^TypeError: unsupported operand type\(s\) for -: 'tuple' and 'tuple'$/],
  ['subtract_augmented', 't = tuple([1, 2])\nt -= 1', /^TypeError: unsupported operand type\(s\) for -=: 'tuple' and 'int'$/],
  ['negate', 't = tuple([1, 2])\nprint(-t)', /^TypeError: bad operand type for unary -: 'tuple'$/],
  ['positive', 't = tuple([1, 2])\nprint(+t)', /^TypeError: bad operand type for unary \+: 'tuple'$/],
  ['order_against_int', 't = tuple([1, 2])\nprint(t < 3)', /^TypeError: '<' not supported between instances of 'tuple' and 'int'$/],
  ['abs_tuple', 'print(abs(tuple([1])))', /^TypeError: bad operand type for abs\(\): 'tuple'$/],
  ['divmod_tuple', 'print(divmod(tuple([1]), 2))', /^TypeError: unsupported operand type\(s\) for divmod\(\): 'tuple' and 'int'$/],
  ['index_no_args', 't = tuple([1, 2])\nprint(t.index())', /^TypeError: index expected at least 1 argument, got 0$/],
  ['index_too_many', 't = tuple([1, 2])\nprint(t.index(1, 0, 2, 3))', /^TypeError: index expected at most 3 arguments, got 4$/],
  ['count_no_args', 't = tuple([1, 2])\nprint(t.count())', /^TypeError: tuple\.count\(\) takes exactly one argument \(0 given\)$/],
  ['count_too_many', 't = tuple([1, 1])\nprint(t.count(1, 2))', /^TypeError: tuple\.count\(\) takes exactly one argument \(2 given\)$/],
  ['index_float_bound', 't = tuple([1, 2])\nprint(t.index(2, 1.0))', /^TypeError: slice indices must be integers or have an __index__ method$/],
  ['repeat_float_on_the_left', 't = tuple([1, 2])\nprint(1.5 * t)', /^TypeError: can't multiply sequence by non-int of type 'float'$/],
  ['repeat_text_on_the_left', "t = tuple([1, 2])\nprint('x' * t)", /^TypeError: can't multiply sequence by non-int of type 'tuple'$/],
  ['repeat_bytes_on_the_left', "t = tuple([1, 2])\nprint(b'x' * t)", /^TypeError: can't multiply sequence by non-int of type 'tuple'$/],
  ['index_method_missing', 't = tuple([1, 2])\nprint(t.index(9))', /^ValueError: tuple\.index\(x\): x not in tuple$/],
  ['append_is_not_a_tuple_method', 't = tuple([1, 2])\nt.append(1)', /^AttributeError: 'tuple' object has no attribute 'append'$/],
  ['divmod_by_zero', 'print(divmod(7, 0))', /^ZeroDivisionError: integer division or modulo by zero$/],
];

describe('a tuple raises where python3 raises, with the same sentence', () => {
  for (const [name, src, want] of ERRORS) {
    for (const b of BOARDS) {
      it(`${name} on ${b}`, () => {
        const r = run(src, b);
        expect(r.out[r.out.length - 1]).toMatch(want);
      });
    }
  }
});

// Shapes this slice does not model. Each must stay loud, and the notice has to be the one that names the real cause: a silent
// wrong value here is what the row fw-mpy-tuple-value-slice records.
const LOUD: Array<[string, string, RegExp]> = [
  ['slice_of_a_tuple', 't = tuple([1, 2])\nprint(t[0:1])', /only a list or a text can be sliced/],
  ['slice_reversed', 't = tuple([1, 2])\nprint(t[::-1])', /only a list or a text can be sliced/],
  ['for_over_a_tuple', 'for v in tuple([1, 2]):\n    print(v)', /for loop over something other than range/],
  ['hash_of_a_tuple', 't = tuple([1, 2])\nprint(hash(t))', /The call returned 0 and did nothing/],
  // the tuple literal itself is not in this list any more: it is a value since the literal slice, and the block at the
  // bottom of this file pins it
  ['min_of_characters', "print(min(tuple('ba')))", /not modelled/],
  ['max_of_text_items', "print(max(tuple(['b', 'a'])))", /not modelled/],
  ['min_of_a_text_list', "print(min(['b', 'a']))", /not modelled/],
  ['min_of_a_tuple_of_text', 'print(min(tuple(["b", "a"])))', /not modelled/],
];

describe('a tuple shape this slice does not model is loud, and names its own cause', () => {
  for (const [name, src, want] of LOUD) {
    for (const b of BOARDS) it(`${name} on ${b}`, () => expect(run(src, b).notices).toMatch(want));
  }
});

// The shapes that are modelled say nothing on the serial log. A notice here means a value that is right is being reported as a
// guess, which is the other way this kind of work goes wrong.
describe('a modelled tuple is quiet', () => {
  const QUIET = [
    'print(tuple([1, 2]))', 'print(tuple())', 'print(tuple([1]))', 'print(tuple("ab"))', 'print(tuple(range(3)))',
    't = tuple([1, 2])\nprint(len(t))', 't = tuple([1, 2])\nprint(t[0])', 'print(tuple([1, 2]) == [1, 2])',
    't = tuple([1, 2])\nprint(t + t)', 't = tuple([1, 2])\nprint(t * 2)', 'print(tuple([1, 2]) < tuple([1, 3]))',
    'print(divmod(7, 2))', 'print(min(tuple([3, 1])))', 't = tuple([1, 2])\nprint(t.index(2))',
    'print(tuple([1, [2, 3]]))', 'print(tuple([1, 2]) < tuple([1, 2, 0]))',
  ];
  for (const src of QUIET) {
    for (const b of BOARDS) it(`${JSON.stringify(src)} on ${b}`, () => expect(run(src, b).notices).toBe(''));
  }
});

// The for header over a tuple literal iterates the tuple's items, each item a value. The `want` column is python3 3.10.12's
// output for the same source, measured on 2026-12-09. Before this slice the header was read as one flat sequence, so
// for i in ((1, 2), 3) printed 1 then 2 and for i in (lambda: 1,) printed 0, both with nothing on the Sim bus.
describe('a for header over a tuple literal iterates its items as values (fw-mpy-for-header-nested-tuple)', () => {
  const HEADERS: Array<[string, string, string[]]> = [
    ['nested_first', 'for i in ((1, 2), 3):\n    print(i)', ['(1, 2)', '3']],
    ['nested_both', 'for i in ((1, 2), (3, 4)):\n    print(i)', ['(1, 2)', '(3, 4)']],
    ['nested_single', 'for i in ((1, 2),):\n    print(i)', ['(1, 2)']],
    // two levels: the item itself holds groups, which is where a one-level conversion answered silently wrong values
    ['depth2_first', 'for i in (((1, 2), (3, 4)), 5):\n    print(i)', ['((1, 2), (3, 4))', '5']],
    ['depth2_single', 'for i in (((1,), (2,)),):\n    print(i)', ['((1,), (2,))']],
    ['depth2_mixed', 'for i in ((1, (2, 3)), 4):\n    print(i)', ['(1, (2, 3))', '4']],
    ['empty_group', 'for i in (((), 1), 2):\n    print(i)', ['((), 1)', '2']],
    ['empty_item', 'for i in ((), 1):\n    print(i)', ['()', '1']],
    ['paren_text', 'x = "ab"\nfor i in (x):\n    print(i)', ['a', 'b']],
    ['flat', 'for i in (1, 2):\n    print(i)', ['1', '2']],
    ['single', 'for i in (1,):\n    print(i)', ['1']],
    ['text_items', 'for i in ("ab", "cd"):\n    print(i)', ['ab', 'cd']],
    ['names', 'a = 5\nb = 6\nfor i in (a, b):\n    print(i)', ['5', '6']],
    ['sum', 's = 0\nfor i in (10, 20, 30):\n    s = s + i\nprint(s)', ['60']],
  ];
  for (const [name, src, want] of HEADERS) {
    for (const b of BOARDS) it(`${name} on ${b}`, () => {
      const r = run(src, b);
      expect(r.out).toEqual(want);
      expect(r.notices).toBe('');
    });
  }
  // Items that cannot be told apart as literals (a lambda, a dict, a set, a slice) are not modelled, so the whole loop is skipped
  // loudly and the statement after it still runs. python3 prints the function object itself here, which this slice does not claim.
  for (const b of BOARDS) it(`a lambda in the header is loud on ${b}`, () => {
    const r = run('for i in (lambda: 1,):\n    print(i)\nprint("end")', b);
    expect(r.notices).toMatch(/for loop over a tuple/);
    expect(r.out).toEqual(['end']);
  });
  // python3 raises TypeError for a header over something that is not iterable, so a notice and no body is right here, not a value.
  for (const b of BOARDS) it(`a header over a number is loud on ${b}`, () => {
    const r = run('x = 5\nfor i in (x):\n    print(i)', b);
    expect(r.notices).not.toBe('');
    expect(r.out).toEqual([]);
  });
});

// The float display gap is older than this slice and belongs to fw-mpy-float-value-model: a whole-number float prints without the
// ".0" inside a container, silently, for a list as much as for a tuple. Pinned on both so that fixing the display updates the row
// and this case together instead of leaving a stale claim in either place.
describe('a float item inside a container still prints without the .0 (fw-mpy-float-value-model)', () => {
  for (const b of BOARDS) {
    it(`tuple([1.0]) shows (1,) on ${b}`, () => expect(run('print(tuple([1.0]))', b).out).toEqual(['(1,)']));
    it(`[1.0] shows [1] on ${b}`, () => expect(run('print([1.0])', b).out).toEqual(['[1]']));
  }
});

// Two shapes measured on 8b960e4a6 and left open, each owned by the row named. Pinned so that closing either one updates the row and
// this case together, and so that a silent wrong value cannot become a silent right one without a record.
describe('the float model gap, reached through a tuple (fw-mpy-tuple-value-slice)', () => {
  for (const b of BOARDS) {
    it(`min(tuple([1.0, 2])) shows 1 where python3 shows 1.0 (${b})`, () => {
      const r = run('print(min(tuple([1.0, 2])))', b);
      expect(r.out).toEqual(['1']);
      expect(r.notices).toBe('');
    });
    it(`a whole-valued float in a variable is accepted as an index bound (${b})`, () => {
      const r = run('t = tuple([1, 2])\nx = 1.0\nprint(t.index(2, x))', b);
      expect(r.out).toEqual(['1']);
      expect(r.notices).toBe('');
    });
  }
});

// The tuple literal itself, which the transpiler used to skip: every form here was silent and wrong (it printed the last item,
// or the group's value) before the literal slice, and each is now the value python3 gives with nothing on the Sim bus.
describe('a tuple literal is a value (the literal slice)', () => {
  const CASES: Array<[string, string, string[]]> = [
    ['two items', 'print((1, 2))', ['(1, 2)']],
    ['one item, trailing comma', 'print((1,))', ['(1,)']],
    ['empty', 'print(())', ['()']],
    ['text items', 'print(("a", "b"))', ["('a', 'b')"]],
    ['a bool item keeps its spelling', 'print((True, 1))', ['(True, 1)']],
    ['nested', 'print(((1, 2), 3))', ['((1, 2), 3)']],
    ['assigned and measured', 't = (1, 2)\nprint(len(t))', ['2']],
    ['printed from a name', 't = (1, 2)\nprint(t)', ['(1, 2)']],
    ['equality item by item', 'print((1, 2) == (1, 2))', ['True']],
    ['indexed', 'print((1, 2)[0])', ['1']],
    ['inside a list literal', 'print([(1, 2)])', ['[(1, 2)]']],
    ['a group with no comma is not a tuple', 'print((1))', ['1']],
    ['a bare comma on the right of an assignment', 't = 1, 2\nprint(t)', ['(1, 2)']],
    ['a bare comma after return', 'def f():\n    return 1, 2\nprint(f())', ['(1, 2)']],
    ['a parenthesised return', 'def f():\n    return (1, 2)\nprint(f())', ['(1, 2)']],
    ['membership in a literal', 'print(1 in (1, 2))', ['True']],
  ];
  for (const b of BOARDS) {
    for (const [name, src, want] of CASES) {
      it(`${name} (${b})`, () => {
        const r = run(src, b);
        expect(r.out).toEqual(want);
        expect(r.notices).toBe('');
      });
    }
  }
});

// Every guard in the tuple rewrite is held by a case that fails when the guard is switched off. The switch is in the
// rewrite itself (setGuardMutations); a guard whose mutation changes nothing here is a vacuous pin, and the last case in this
// block fails if a guard is added to the rewrite without a case of its own.
describe('every guard in the tuple rewrite is held by a case that fails without it', () => {
  // guard, program, the value with every guard on (null: only the difference is asserted)
  const HELD: Array<[string, string, string[] | null]> = [
    ['tuple-for-line', 'for i in (1, 2):\n    print(i)', ['1', '2']],
    ['tuple-unpacking-target', '(a, b) = (1, 2)\nprint(a, b)', null],
    ['tuple-call-arg', 'print(max(1, 2))', ['2']],
    ['tuple-colon', 't = (1, lambda a, b: a)\nprint(t)', ['1']],
    ['tuple-group-comma', 'print((1))', ['1']],
    ['tuple-empty-group', 'print(())', ['()']],
    ['tuple-bare-comma', 't = 1, 2\nprint(t)', ['(1, 2)']],
    ['tuple-lambda-wrap', 'def f():\n    return 1, lambda a, b: a\nprint(f())', ['1']],
    ['tuple-note', 'def f():\n    return 1, lambda a, b: a\nprint(f())', ['1']],
    ['for-header-tuple', 'for i in ((1, 2), 3):\n    print(i)', ['(1, 2)', '3']],
  ];
  const snap = (src: string) => { const r = run(src, 'esp32-s3'); return JSON.stringify([r.out, r.notices]); };
  for (const [guard, src, want] of HELD) {
    it(`${guard} is held: its case changes when the guard is switched off`, () => {
      const before = run(src, 'esp32-s3');
      if (want) expect(before.out).toEqual(want);
      const withGuard = snap(src);
      setGuardMutations([guard]);
      let mutated: string;
      try { mutated = snap(src); } finally { setGuardMutations([]); }
      expect(mutated).not.toEqual(withGuard);
    });
  }
  it('every guard in the rewrite has a case in this block', () => {
    const covered = new Set(HELD.map(([g]) => g));
    for (const g of GUARD_MUTATIONS) expect(covered.has(g)).toBe(true);
  });
  for (const b of BOARDS) {
    it(`a tuple containing a lambda keeps the loud note (${b})`, () => {
      const r = run('def f():\n    return 1, lambda a, b: a\nprint(f())', b);
      expect(r.notices).toMatch(/tuple .* is not modelled/);
      const g = run('def f():\n    return (1, lambda a, b: a)\nprint(f())', b);
      expect(g.notices).toMatch(/tuple .* is not modelled/);
    });
  }
});
