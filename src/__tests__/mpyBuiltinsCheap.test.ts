// MicroPython builtins: sum, any, all, chr, ord, hex, bin, oct, list, repr, sorted. Every expected value below was
// produced by running python3 (3.10.12) on the same program, not written by hand; the loud list is every shape these
// builtins do not model, which must keep a notice rather than return a quiet value.
import { describe, expect, it } from 'vitest';
import { SimulationEngine } from '../simulation/simulationEngine';

function run(body: string, boardKind: string) {
  const e = new SimulationEngine({ format: 'tarboush-project', version: 1, exportedAt: '', name: 't', activeBoardId: 'b',
    boards: [{ id: 'b', boardKind, x: 0, y: 0, activeFileGroupId: 'g', languageMode: 'micropython', serialBaudRate: 115200, libraries: [] }],
    fileGroups: { g: [{ name: 'main.py', content: `${body}\n` }] }, components: [], wires: [] } as any);
  for (let i = 0; i < 6; i++) e.step(20);
  const out = ((Object.values(e.getSerialLogs() as Record<string, string>)[0] ?? '').split(/\r?\n/)).filter((l) => l !== '');
  const notices = (e.getProtocolEvents() as any[]).filter((x) => x.bus === 'Sim').map((x) => String(x.detail ?? x.summary));
  return { out, notices };
}
const BOARDS = ['esp32-s3', 'rp2040-pico'];

const RIGHT: Array<{ name: string; src: string; out: string[] }> = [
 { name: "sum_list", src: "print(sum([1, 2, 3]))", out: ["6"] },
 { name: "sum_tuple", src: "print(sum((1, 2)))", out: ["3"] }, // a tuple literal is a value since the literal slice
 { name: "any_tuple", src: "print(any((0, 0, 3)))", out: ["True"] },
 { name: "list_tuple", src: "print(list((1, 2)))", out: ["[1, 2]"] },
 { name: "sum_start", src: "print(sum([1, 2], 10))", out: ["13"] },
 { name: "sum_empty", src: "print(sum([]))", out: ["0"] },
 { name: "sum_float", src: "print(sum([0.5, 0.25]))", out: ["0.75"] },
 { name: "sum_var", src: "xs = [1, 2]\nprint(sum(xs))", out: ["3"] },
 { name: "any_true", src: "print(any([0, 1]))", out: ["True"] },
 { name: "any_empty", src: "print(any([]))", out: ["False"] },
 { name: "all_true", src: "print(all([1, 2]))", out: ["True"] },
 { name: "all_empty", src: "print(all([]))", out: ["True"] },
 { name: "all_false", src: "print(all([1, 0]))", out: ["False"] },
 { name: "chr_65", src: "print(chr(65))", out: ["A"] },
 { name: "chr_hex", src: "print(chr(0x263a))", out: ["\u263a"] },
 { name: "chr_ord", src: "print(ord(chr(97)))", out: ["97"] },
 { name: "ord_A", src: "print(ord(\"A\"))", out: ["65"] },
 { name: "hex_255", src: "print(hex(255))", out: ["0xff"] },
 { name: "hex_neg", src: "print(hex(-1))", out: ["-0x1"] },
 { name: "hex_zero", src: "print(hex(0))", out: ["0x0"] },
 { name: "bin_5", src: "print(bin(5))", out: ["0b101"] },
 { name: "bin_bool", src: "print(bin(True))", out: ["0b1"] },
 { name: "oct_8", src: "print(oct(8))", out: ["0o10"] },
 { name: "repr_int", src: "print(repr(1))", out: ["1"] },
 { name: "repr_str", src: "print(repr(\"a\"))", out: ["'a'"] },
 { name: "repr_list", src: "print(repr([1, \"a\"]))", out: ["[1, 'a']"] },
 { name: "list_str", src: "print(list(\"ab\"))", out: ["['a', 'b']"] },
 { name: "list_empty", src: "print(list())", out: ["[]"] },
 { name: "sorted_ints", src: "print(sorted([3, 1, 2]))", out: ["[1, 2, 3]"] },
 { name: "sorted_strs", src: "print(sorted([\"b\", \"a\"]))", out: ["['a', 'b']"] },
 { name: "sorted_empty", src: "print(sorted([]))", out: ["[]"] },
 { name: "range_membership", src: "print(3 in range(5))", out: ["True"] },
 { name: "s_ints", src: "print(sorted([3, 1, 2]))", out: ["[1, 2, 3]"] },
 { name: "s_strs", src: "print(sorted([\"b\", \"a\"]))", out: ["['a', 'b']"] },
 { name: "s_empty", src: "print(sorted([]))", out: ["[]"] },
 { name: "s_text", src: "print(sorted(\"ba\"))", out: ["['a', 'b']"] },
 { name: "s_var", src: "xs = [3, 1]\nprint(sorted(xs))\nprint(xs)", out: ["[1, 3]", "[3, 1]"] },
 { name: "s_neg", src: "print(sorted([0, -2, 5]))", out: ["[-2, 0, 5]"] },
 { name: "s_float", src: "print(sorted([2.5, 1.5]))", out: ["[1.5, 2.5]"] },
 { name: "s_bool", src: "print(sorted([True, False]))", out: ["[False, True]"] },
 { name: "s_len", src: "print(len(sorted([3, 1, 2])))", out: ["3"] },
 { name: "s_sub", src: "print(sorted([3, 1])[0])", out: ["1"] },
 { name: "s_assign", src: "y = sorted([3, 1])\nprint(y)", out: ["[1, 3]"] },
];

const LOUD: Array<{ name: string; src: string }> = [
 { name: "divmod_float", src: "print(divmod(7.5, 2))" },
 { name: "type_int", src: "print(type(1))" },
 { name: "type_is", src: "print(type(1) is int)" },
 { name: "type_str", src: "print(type(\"a\"))" },
 { name: "type_float", src: "print(type(1.0))" },
 { name: "type_list", src: "print(type([]))" },
 { name: "isinstance_int", src: "print(isinstance(1, int))" },
 { name: "isinstance_bool", src: "print(isinstance(True, int))" },
 { name: "isinstance_float", src: "print(isinstance(1.5, float))" },
 { name: "isinstance_str", src: "print(isinstance(\"a\", str))" },
 { name: "isinstance_list", src: "print(isinstance([], list))" },
 { name: "isinstance_tuple_of", src: "print(isinstance(1, (int, float)))" },
 { name: "repr_float", src: "print(repr(1.5))" },
 { name: "sorted_reverse", src: "print(sorted([3, 1], reverse=True))" },
 { name: "s_reverse", src: "print(sorted([3, 1], reverse=True))" },
 { name: "s_loop", src: "for v in sorted([3, 1]):\n    print(v)" },
 { name: "divmod_zero", src: "print(divmod(7, 0))" },
 { name: "s_key", src: "print(sorted([3, 1], key=len))" },
 { name: "s_mixed", src: "print(sorted([1, \"a\"]))" },
];

const RAISES: Array<{ name: string; src: string; exc: string }> = [
 { name: "ord_long", src: "print(ord(\"ab\"))", exc: "TypeError" },
 { name: "range_float", src: "print(range(1.5))", exc: "TypeError" },
 { name: "range_step_zero", src: "print(range(0, 5, 0))", exc: "ValueError" },
];

describe('builtins print the python3 value, with no notice', () => {
  for (const b of BOARDS) for (const c of RIGHT) {
    it(c.name + ' on ' + b + ' (python3: ' + c.out.join(' / ') + ')', () => {
      const r = run(c.src, b);
      expect(r.out).toEqual(c.out);
      expect(r.notices.join('|')).not.toMatch(/not modelled|not implemented|could not run|did not model this fully|not judged/);
    });
  }
});

// divmod() and tuple() are modelled since p0/tuple-value 57637df2c, so their shapes are values now, not notices: the
// printed values are pinned in src/__tests__/mpyTupleValue.test.ts and the cases were removed from this list rather than
// left to pass by a notice that no longer comes.
describe('shapes these builtins do not model stay loud', () => {
  for (const b of BOARDS) for (const c of LOUD) {
    it(c.name + ' on ' + b + ': loud, never a quiet value', () => expect(run(c.src, b).notices.join('|')).not.toBe(''));
  }
});

describe('a shape python3 rejects stops the program the same way', () => {
  for (const b of BOARDS) for (const c of RAISES) {
    it(c.name + ' on ' + b + ': ' + c.exc, () => {
      const r = run(c.src, b);
      expect(r.out.join('|')).toMatch(new RegExp(c.exc));
    });
  }
});

// repr of a text follows python3's quote and escape rule: single quotes unless the text holds a single quote and no
// double quote, a backslash before the quote character, a backslash, a newline, a carriage return and a tab.
const TEXT_REPR: Array<{ name: string; src: string; out: string[] }> = [
 { name: "single quote inside", src: "print(repr(\"it's\"))", out: ["\"it's\""] },
 { name: "double quote inside", src: "print(repr('say \"hi\"'))", out: ["'say \"hi\"'"] },
 { name: "both quotes", src: "print(repr(\"it's \\\"x\\\"\"))", out: ["'it\\'s \"x\"'"] },
 { name: "backslash", src: "print(repr(\"a\\\\b\"))", out: ["'a\\\\b'"] },
 { name: "newline", src: "print(repr(\"a\\nb\"))", out: ["'a\\nb'"] },
 { name: "inside a list", src: "print(repr([\"it's\"]))", out: ["[\"it's\"]"] },
];
for (const b of BOARDS) for (const c of TEXT_REPR) {
  it('repr text: ' + c.name + ' on ' + b, () => expect(run(c.src, b).out).toEqual(c.out));
}

// A sum with a fractional addend is a float in python, and a whole-number float is shown here without the ".0":
// the value is right, the text is the open float row, so the call must say so rather than print a quiet int.
const FRACTIONAL: Array<{ name: string; src: string }> = [
 { name: 'sum([1.5, 2.5]) is 4.0', src: 'print(sum([1.5, 2.5]))' },
 { name: 'sum([0.5, 0.5]) is 1.0', src: 'print(sum([0.5, 0.5]))' }
];
for (const b of BOARDS) for (const c of FRACTIONAL) {
  it('fractional sum: ' + c.name + ' on ' + b + ' says the text is a float', () => {
    expect(run(c.src, b).notices.join('|')).toMatch(/float/);
  });
}

// repr of a bool reaches a builtin as the number 1, so it cannot be told from an int here: loud, never a quiet 1.
for (const b of BOARDS) {
  it('repr(True) on ' + b + ': loud, never the number 1', () => {
    const r = run('print(repr(True))', b);
    expect(r.notices.join('|')).not.toBe('');
    expect(r.out).toEqual([]);
  });
}

// Known limits, pinned so they cannot change unnoticed. Each one is a shape the runtime cannot tell apart from an int
// until the float-value row lands: an integer-valued float takes the int path. python3's answer is in the name.
const KNOWN_LIMITS: Array<{ name: string; src: string; out: string[]; why: string }> = [
 { name: 'sum([n]) with n = 5.0 prints 5, python3 prints 5.0', src: 'n = 5.0\nprint(sum([n]))', out: ['5'], why: 'an addend that is an integer-valued float is indistinguishable from an int' },
 { name: 'hex(2.0) prints 0x2, python3 raises TypeError', src: 'print(hex(2.0))', out: ['0x2'], why: 'Number.isInteger(2.0) is true, so the int path is taken' },
 { name: 'chr(65.0) prints A, python3 raises TypeError', src: 'print(chr(65.0))', out: ['A'], why: 'same: an integer-valued float looks like an int' },
 { name: 'range(5)[2.0] prints 2, python3 raises TypeError', src: 'print(range(5)[2.0])', out: ['2'], why: 'an index that is an integer-valued float is indistinguishable from an int, so the range index check cannot see it' }
];
for (const b of BOARDS) for (const c of KNOWN_LIMITS) {
  it('known limit: ' + c.name + ' on ' + b + ' (' + c.why + ')', () => expect(run(c.src, b).out).toEqual(c.out));
}

// repr escapes every code point python3's str.isprintable() calls unprintable: the C and Z categories except the plain
// space, as \xNN below 0x100, \uNNNN below 0x10000 and \UNNNNNNNN above, with printable text left raw. Only code points
// where node's unicode table and python3 3.10's agree are pinned here, since a code point assigned after 3.10 can differ.
const UNPRINTABLE: Array<{ name: string; src: string; out: string[] }> = [
 { name: "repr of chr(0x9f) is python3's escape", src: "print(repr(chr(0x9f)))", out: ["'\\x9f'"] },
 { name: "repr of chr(0xa0) is python3's escape", src: "print(repr(chr(0xa0)))", out: ["'\\xa0'"] },
 { name: "repr of chr(0x200b) is python3's escape", src: "print(repr(chr(0x200b)))", out: ["'\\u200b'"] },
 { name: "repr of a high-plane unprintable in a source literal", src: "print(repr('a\\U000E0001b'))", out: ["'a\\U000e0001b'"] },
 { name: "repr of a printable astral character in a source literal stays raw", src: "print(repr('a\\U0001F600b'))", out: ["'a\ud83d\ude00b'"] },
 { name: "repr of an e-acute stays raw", src: "print(repr(chr(0xe9)))", out: ["'\u00e9'"] },
];
for (const b of BOARDS) for (const c of UNPRINTABLE) {
  it('repr: ' + c.name + ' on ' + b, () => expect(run(c.src, b).out).toEqual(c.out));
}

// sorted() with more than one argument is not read here (a keyword or a positional second argument), and the notice says
// that rather than 'not implemented'.
for (const b of BOARDS) for (const src of ['print(sorted([3, 1], reverse=True))', 'print(sorted([3, 1], key=None))', 'print(sorted([3, 1], True))']) {
  it('sorted second argument: ' + src + ' on ' + b + ' says the second argument is not read', () => {
    const r = run(src, b);
    expect(r.notices.join('|')).toMatch(/sorted\(\) with more than one argument is not read here/);
    expect(r.notices.join('|')).not.toMatch(/keyword|not implemented/);
  });
}

// range() is a value now: python3's start, stop and step, with a length, an index, membership, iteration and python3's
// repr. Every expected value below was produced by running python3 3.10.12 on the same program.
const RANGE_VALUES: Array<{ name: string; src: string; out: string[] }> = [
 { name: 'print(range(3)) is range(0, 3)', src: 'print(range(3))', out: ['range(0, 3)'] },
 { name: 'range(1, 4)', src: 'print(range(1, 4))', out: ['range(1, 4)'] },
 { name: 'range(0, 10, 3) keeps its step in the repr', src: 'print(range(0, 10, 3))', out: ['range(0, 10, 3)'] },
 { name: 'range(0) is empty, not absent', src: 'print(range(0))', out: ['range(0, 0)'] },
 { name: 'len(range(3)) is 3', src: 'print(len(range(3)))', out: ['3'] },
 { name: 'range(3)[1] is 1', src: 'print(range(3)[1])', out: ['1'] },
 { name: 'range(5)[-1] is 4', src: 'print(range(5)[-1])', out: ['4'] },
 { name: '3 in range(5)', src: 'print(3 in range(5))', out: ['True'] },
 { name: '3 in a range held in a name', src: 'r = range(5)\nprint(3 in r)', out: ['True'] },
 { name: '4 in range(0, 10, 3) is False, off the step', src: 'r = range(0, 10, 3)\nprint(4 in r)', out: ['False'] },
 { name: 'list(range(3)) is [0, 1, 2]', src: 'print(list(range(3)))', out: ['[0, 1, 2]'] },
 { name: 'sum(range(4)) is 6', src: 'print(sum(range(4)))', out: ['6'] },
 { name: 'any(range(2)) is True', src: 'print(any(range(2)))', out: ['True'] },
 { name: 'list(range(2, 10, 3)) is [2, 5, 8]', src: 'print(list(range(2, 10, 3)))', out: ['[2, 5, 8]'] },
 { name: 'a descending range lists backwards', src: 'print(list(range(10, 0, -2)))', out: ['[10, 8, 6, 4, 2]'] },
 { name: 'for v in range(3)', src: 'for v in range(3):\n    print(v)', out: ['0', '1', '2'] },
 { name: 'for v in a range held in a name', src: 'r = range(3)\nfor v in r:\n    print(v)', out: ['0', '1', '2'] },
 { name: 'a long range has a length without being built', src: 'print(len(range(1000000)))', out: ['1000000'] },
];
for (const b of BOARDS) for (const c of RANGE_VALUES) {
  it('range value: ' + c.name + ' on ' + b + ' (python3: ' + c.out.join(' / ') + ')', () => {
    const r = run(c.src, b);
    expect(r.out).toEqual(c.out);
    expect(r.notices.join('|')).not.toMatch(/not modelled|not implemented|could not run|did not model this fully/);
  });
}

// A range too long to materialise is loud rather than quietly short: sum() and list() walk it, and 100000 items is the cap.
for (const b of BOARDS) {
  it('range value: sum(range(200000)) is loud, never a quiet partial sum, on ' + b, () => {
    expect(run('print(sum(range(200000)))', b).notices.join('|')).toMatch(/not modelled/);
  });
}

// A text that holds a character above 0xffff can come only from a source literal now that chr() above 0xffff is loud again.
// Every read of it is loud: the character read keeps 8 bits, len counts UTF-16 units (4) where python3 counts code points
// (3), and a slice would cut the pair in half. Each pin names the one notice it expects, so none can pass on a neighbouring
// notice: the len notice says "a text that holds a character above 0xffff", the read notice says "reading a character above
// 0xff", and the slice notice says "a slice of a text that holds a character above 0xffff".
const ASTRAL = "s = 'a\\U0001F600b'";
const LEN_NOTICE = /len\(\) of a text that holds a character above 0xffff counts UTF-16 units here, not code points; 0 was returned/;
const READ_NOTICE = /reading a character above 0xff/;
const SLICE_NOTICE = /a slice of a text that holds a character above 0xffff is not modelled: a slice counts UTF-16 units, so it can split the character; an empty text was returned/;
for (const b of BOARDS) {
  it('astral text: s[len(s)-1] prints b as python3 does, and len says it counted units, on ' + b, () => {
    const r = run(ASTRAL + '\nprint(s[len(s)-1])', b);
    expect(r.out).toEqual(['b']);
    expect(r.notices.join('|')).toMatch(LEN_NOTICE);
  });
  // The loop takes its count from len(), which is loud and returns 0, so the body never runs, the program prints nothing,
  // and the only notice names len() rather than the loop. python3 prints a, the emoji, b.
  it('astral text: the loop prints nothing and says len() counted units, on ' + b, () => {
    const r = run(ASTRAL + '\nfor ch in s:\n    print(ch)', b);
    expect(r.out).toEqual([]);
    expect(r.notices.join('|')).toMatch(LEN_NOTICE);
    expect(r.notices.join('|')).not.toMatch(READ_NOTICE);
  });
  it('astral text: s[1] is loud, never the low byte of a surrogate, on ' + b, () => {
    const r = run(ASTRAL + '\nprint(s[1])', b);
    expect(r.notices.join('|')).toMatch(READ_NOTICE);
    expect(r.out).not.toEqual(['=']);
  });
  it('astral text: len(s) is loud, python3 says 3, on ' + b, () => {
    expect(run(ASTRAL + '\nprint(len(s))', b).notices.join('|')).toMatch(LEN_NOTICE);
  });
  it('astral text: s[1:3] is loud and prints nothing, never the emoji alone where python3 gives the emoji and b, on ' + b, () => {
    const r = run(ASTRAL + '\nprint(s[1:3])', b);
    expect(r.notices.join('|')).toMatch(SLICE_NOTICE);
    expect(r.out).toEqual([]);
  });
  it('astral text: s[:2] is loud and prints nothing, never a lone high surrogate, on ' + b, () => {
    const r = run(ASTRAL + '\nprint(s[:2])', b);
    expect(r.notices.join('|')).toMatch(SLICE_NOTICE);
    expect(r.out).toEqual([]);
  });
  // The guard is blanket: a slice that would have been right is loud too, which the row records.
  it('astral text: s[:] and s[0:1] are loud as well, blanket guard, on ' + b, () => {
    for (const src of ['print(s[:])', 'print(s[0:1])']) {
      const r = run(ASTRAL + '\n' + src, b);
      expect(r.notices.join('|')).toMatch(SLICE_NOTICE);
      expect(r.out).toEqual([]);
    }
  });
  it('a slice of a text up to 0xff is silent and right: h\u00e9llo[1:3] is \u00e9l, on ' + b, () => {
    const r = run("print('h\u00e9llo'[1:3])", b);
    expect(r.out).toEqual(['\u00e9l']);
    expect(r.notices.join('|')).toBe('');
  });
  it('chr above 0xffff stays loud, python3 gives the character, on ' + b, () => {
    expect(run('print(chr(0x1F600))', b).notices.join('|')).toMatch(/chr\(\) above 0xffff/);
  });
}

// Code points where node's unicode table and python3 3.10's disagree on isprintable: repr shows them raw here and python3
// escapes them. Pinned as known limits with python3's answer in the name, so the divergence cannot change unnoticed.
const TABLE_DIFFERS: Array<{ name: string; src: string; out: string[] }> = [
 { name: 'repr(chr(0x0870)) prints it raw, python3 prints \\u0870', src: 'print(repr(chr(0x0870)))', out: ['\'\u0870\''] },
 { name: 'repr(chr(0x2FFC)) prints it raw, python3 prints \\u2ffc', src: 'print(repr(chr(0x2FFC)))', out: ['\'\u2ffc\''] },
 { name: "repr of the literal \\U0001E030 prints it raw, python3 prints \\U0001e030", src: "s = '\\U0001E030'\nprint(repr(s))", out: ['\'\u{1E030}\''] },
 { name: "repr of the literal \\U00011F00 prints it raw, python3 prints \\U00011f00", src: "s = '\\U00011F00'\nprint(repr(s))", out: ['\'\u{11F00}\''] },
];
for (const b of BOARDS) for (const c of TABLE_DIFFERS) {
  it('unicode table: ' + c.name + ' on ' + b, () => expect(run(c.src, b).out).toEqual(c.out));
}

// Known limit, same cause as sum([n]) with n = 5.0: an integer-valued float cannot be told from an int.
for (const b of BOARDS) {
  it('known limit: sum([2.0]) prints 2, python3 prints 2.0, on ' + b, () => expect(run('print(sum([2.0]))', b).out).toEqual(['2']));
}

// A range is not a number. python3 supports ==, !=, in, indexing and len on it, and raises TypeError for arithmetic, ordering,
// abs and round; bool() is its length. Every expected value and every error sentence below was measured against python3
// 3.10.12 on the same program, and each case runs on both boards.
const RANGE_OPS: Array<{ name: string; src: string; out: string[] }> = [
 { name: 'range(3) == range(3)', src: 'print(range(3) == range(3))', out: ['True'] },
 { name: 'range(3) == range(0, 3), same sequence', src: 'print(range(3) == range(0, 3))', out: ['True'] },
 { name: 'range(3) != range(4)', src: 'print(range(3) != range(4))', out: ['True'] },
 { name: 'two empty ranges are equal', src: 'print(range(0) == range(0, 0))', out: ['True'] },
 { name: 'every empty range is equal to every other', src: 'print(range(0) == range(5, 5))', out: ['True'] },
 { name: 'a one-item range compares by its start alone', src: 'print(range(0, 1, 1) == range(0, 1, 2))', out: ['True'] },
 { name: 'a range is never equal to a list', src: 'print(range(3) == [0, 1, 2])', out: ['False'] },
 { name: 'a range is never equal to text', src: "print(range(3) == 'x')", out: ['False'] },
 { name: 'bool(range(0)) is False', src: 'print(bool(range(0)))', out: ['False'] },
 { name: 'bool(range(1)) is True', src: 'print(bool(range(1)))', out: ['True'] },
 { name: 'not range(0) is True', src: 'print(not range(0))', out: ['True'] },
 { name: 'a non-empty range is truthy in or', src: 'print(range(3) or 7)', out: ['range(0, 3)'] },
 { name: 'min(range(3)) is 0', src: 'print(min(range(3)))', out: ['0'] },
 { name: 'max(range(3)) is 2', src: 'print(max(range(3)))', out: ['2'] },
 { name: 'min of a descending range is its last item', src: 'print(min(range(10, 0, -2)))', out: ['2'] },
 { name: 'max of a descending range is its first item', src: 'print(max(range(10, 0, -2)))', out: ['10'] },
 { name: 'str(range(3)) is python3 repr', src: 'print(str(range(3)))', out: ['range(0, 3)'] },
 { name: 'repr(range(3)) is python3 repr', src: 'print(repr(range(3)))', out: ['range(0, 3)'] },
 { name: 'sorted(range(3)) walks it', src: 'print(sorted(range(3)))', out: ['[0, 1, 2]'] },
 { name: 'a bool index is a whole number to python', src: 'print(range(3)[True])', out: ['1'] },
 { name: 'range(3) in a list of lists is False', src: 'print(range(3) in [[0, 1, 2]])', out: ['False'] },
 { name: 'range(3) in [range(3)] is True by value', src: 'print(range(3) in [range(3)])', out: ['True'] },
 { name: 'list.index finds a range by value', src: 'print([range(3)].index(range(3)))', out: ['0'] },
 { name: 'list.count counts a range by value', src: 'print([range(3)].count(range(3)))', out: ['1'] },
 { name: 'list.remove removes a range by value', src: 'l = [range(3), 5]\nl.remove(range(3))\nprint(len(l))', out: ['1'] },
 { name: 'a list of ranges compares by value', src: 'print([range(3)] == [range(3)])', out: ['True'] },
 { name: 'a range is not in a list holding a list of a range', src: 'print(range(3) in [[range(3)]])', out: ['False'] },
];
for (const b of BOARDS) for (const c of RANGE_OPS) {
  it('range is not a number: ' + c.name + ' on ' + b + ' (python3: ' + c.out.join(' / ') + ')', () => {
    const r = run(c.src, b);
    expect(r.out).toEqual(c.out);
    expect(r.notices.join('|')).not.toMatch(/not modelled|not implemented|could not run|did not model this fully/);
  });
}

// python3's own sentence for each of these, so the halt says what a real board would say.
const RANGE_RAISES: Array<{ name: string; src: string; exc: string; text: RegExp }> = [
 { name: 'range(5)[1.5]', src: 'print(range(5)[1.5])', exc: 'TypeError', text: /range indices must be integers or slices, not float/ },
 { name: 'range(3) + range(3)', src: 'print(range(3) + range(3))', exc: 'TypeError', text: /unsupported operand type\(s\) for \+: 'range' and 'range'/ },
 { name: 'range(3) * 2', src: 'print(range(3) * 2)', exc: 'TypeError', text: /unsupported operand type\(s\) for \*: 'range' and 'int'/ },
 { name: 'range(3) % 2', src: 'print(range(3) % 2)', exc: 'TypeError', text: /unsupported operand type\(s\) for %: 'range' and 'int'/ },
 { name: 'range(3) / 2', src: 'print(range(3) / 2)', exc: 'TypeError', text: /unsupported operand type\(s\) for \/: 'range' and 'int'/ },
 { name: 'range(3) < range(4)', src: 'print(range(3) < range(4))', exc: 'TypeError', text: /'<' not supported between instances of 'range' and 'range'/ },
 { name: 'abs(range(3))', src: 'print(abs(range(3)))', exc: 'TypeError', text: /bad operand type for abs\(\): 'range'/ },
 { name: 'min(range(0))', src: 'print(min(range(0)))', exc: 'ValueError', text: /min\(\) arg is an empty sequence/ },
 { name: 'max(range(0))', src: 'print(max(range(0)))', exc: 'ValueError', text: /max\(\) arg is an empty sequence/ },
 { name: 'range("a") names str, not float', src: "print(range('a'))", exc: 'TypeError', text: /'str' object cannot be interpreted as an integer/ },
 { name: 'unary minus on a range in a name', src: 'r = range(3)\nprint(-r)', exc: 'TypeError', text: /bad operand type for unary -: 'range'/ },
 { name: 'unary plus on a range in a name', src: 'r = range(3)\nprint(+r)', exc: 'TypeError', text: /bad operand type for unary \+: 'range'/ },
 { name: 'invert on a range in a name', src: 'r = range(3)\nprint(~r)', exc: 'TypeError', text: /bad operand type for unary ~: 'range'/ },
 { name: 'unary minus on a range literal', src: 'print(-range(3))', exc: 'TypeError', text: /bad operand type for unary -: 'range'/ },
 { name: 'unary plus on a range literal', src: 'print(+range(3))', exc: 'TypeError', text: /bad operand type for unary \+: 'range'/ },
 { name: 'invert on a range literal', src: 'print(~range(3))', exc: 'TypeError', text: /bad operand type for unary ~: 'range'/ },
 { name: 'range(3) // 2 names // in the sentence', src: 'print(range(3) // 2)', exc: 'TypeError', text: /unsupported operand type\(s\) for \/\/: 'range' and 'int'/ },
 { name: 'range(3) ** 2 names ** or pow()', src: 'print(range(3) ** 2)', exc: 'TypeError', text: /unsupported operand type\(s\) for \*\* or pow\(\): 'range' and 'int'/ },
 { name: '2 ** range(3) names ** or pow()', src: 'print(2 ** range(3))', exc: 'TypeError', text: /unsupported operand type\(s\) for \*\* or pow\(\): 'int' and 'range'/ },
 { name: 'range(5)[None] names NoneType', src: 'print(range(5)[None])', exc: 'TypeError', text: /range indices must be integers or slices, not NoneType/ },
 { name: "range(5)['a'] names str", src: "print(range(5)['a'])", exc: 'TypeError', text: /range indices must be integers or slices, not str/ },
 { name: 'min(range(3), 9) compares int then range', src: 'print(min(range(3), 9))', exc: 'TypeError', text: /'<' not supported between instances of 'int' and 'range'/ },
 { name: 'min(9, range(3)) compares range then int', src: 'print(min(9, range(3)))', exc: 'TypeError', text: /'<' not supported between instances of 'range' and 'int'/ },
 { name: 'max(range(3), 9) compares int then range', src: 'print(max(range(3), 9))', exc: 'TypeError', text: /'>' not supported between instances of 'int' and 'range'/ },
 { name: 'max(9, range(3)) compares range then int', src: 'print(max(9, range(3)))', exc: 'TypeError', text: /'>' not supported between instances of 'range' and 'int'/ },
];
for (const b of BOARDS) for (const c of RANGE_RAISES) {
  it('range refuses what python3 refuses: ' + c.name + ' on ' + b, () => {
    const r = run(c.src, b);
    expect(r.out.join('|')).toMatch(new RegExp(c.exc));
    expect(r.out.join('|')).toMatch(c.text);
  });
}

// The shapes that stay loud, each with the reason a value is not claimed: a rounding, a hash, the format machinery, a slice
// of a range, enumerate over a range literal, and a range too long to walk.
const RANGE_LOUD: Array<{ name: string; src: string }> = [
 { name: 'round(range(3))', src: 'print(round(range(3)))' },
 { name: 'hash(range(3))', src: 'print(hash(range(3)))' },
 { name: "format of a range in '{}'", src: "print('{}'.format(range(3)))" },
 { name: 'a slice of a range', src: 'print(range(10)[2:5])' },
 { name: 'enumerate over a range literal', src: 'for i, c in enumerate(range(3)):\n    print(i, c)' },
 { name: 'sum over a range too long to walk', src: 'print(sum(range(200000)))' },
 { name: 'list over a range too long to walk', src: 'print(list(range(200000)))' },
];
for (const b of BOARDS) for (const c of RANGE_LOUD) {
  it('range stays loud where a value is not claimed: ' + c.name + ' on ' + b, () => expect(run(c.src, b).notices.join('|')).not.toBe(''));
}
// The same operand-kind rule for a list: python3 raises TypeError for any index that is not an int, where the runtime
// returned 0 for a float index and read a text index as its character code. A bool is an int, so [1, 2, 3][True] is 2.
const LIST_INDEX_RAISES: Array<{ name: string; src: string; exc: string; text: RegExp }> = [
 { name: '[1, 2, 3][1.5] names float', src: 'print([1, 2, 3][1.5])', exc: 'TypeError', text: /list indices must be integers or slices, not float/ },
 { name: "[1, 2, 3]['a'] names str", src: "print([1, 2, 3]['a'])", exc: 'TypeError', text: /list indices must be integers or slices, not str/ },
 { name: '[1, 2, 3][None] names NoneType', src: 'print([1, 2, 3][None])', exc: 'TypeError', text: /list indices must be integers or slices, not NoneType/ },
 { name: '[1, 2, 3][range(1)] names range', src: 'print([1, 2, 3][range(1)])', exc: 'TypeError', text: /list indices must be integers or slices, not range/ },
];
for (const b of BOARDS) for (const c of LIST_INDEX_RAISES) {
  it('list refuses what python3 refuses: ' + c.name + ' on ' + b, () => {
    const r = run(c.src, b);
    expect(r.out.join('|')).toMatch(new RegExp(c.exc));
    expect(r.out.join('|')).toMatch(c.text);
  });
}
for (const b of BOARDS) {
  it('a bool is an int for a list index too, on ' + b, () => expect(run('print([1, 2, 3][True])', b).out).toEqual(['2']));
}

// A list write follows the same rule: python3 raises TypeError for an index that is not an int, where a text index was read as
// its character code (an in-range write) and a float index was dropped silently. A bool is an int, so l[True] = 9 writes 9.
const LIST_SET_RAISES: Array<{ name: string; src: string; exc: string; text: RegExp }> = [
 { name: 'l[1.5] = 5 names float', src: 'l = [1, 2, 3]\nl[1.5] = 5', exc: 'TypeError', text: /list indices must be integers or slices, not float/ },
 { name: "l['a'] = 5 names str", src: "l = [1, 2, 3]\nl['a'] = 5", exc: 'TypeError', text: /list indices must be integers or slices, not str/ },
 { name: 'l[None] = 5 names NoneType', src: 'l = [1, 2, 3]\nl[None] = 5', exc: 'TypeError', text: /list indices must be integers or slices, not NoneType/ },
 { name: 'l[range(1)] = 5 names range', src: 'l = [1, 2, 3]\nl[range(1)] = 5', exc: 'TypeError', text: /list indices must be integers or slices, not range/ },
];
for (const b of BOARDS) for (const c of LIST_SET_RAISES) {
  it('list write refuses what python3 refuses: ' + c.name + ' on ' + b, () => {
    const r = run(c.src, b);
    expect(r.out.join('|')).toMatch(new RegExp(c.exc));
    expect(r.out.join('|')).toMatch(c.text);
  });
}
for (const b of BOARDS) {
  it('a bool is an int for a list write too, on ' + b, () => expect(run('l = [1, 2, 3]\nl[True] = 9\nprint(l)', b).out).toEqual(['[1, 9, 3]']));
}

// A text is immutable in python: a character write into it is a TypeError, where the write landed in the text and print(s)
// showed a changed string. The C/Arduino String buffer write this models is a different language mode and keeps its own pins.
const STR_SET_RAISES: Array<{ name: string; src: string; exc: string; text: RegExp }> = [
 { name: "s[1] = 'x' on a text in a name", src: "s = 'abc'\ns[1] = 'x'", exc: 'TypeError', text: /'str' object does not support item assignment/ },
 { name: "s[0] = 'b' on a one-character text", src: "s = 'a'\ns[0] = 'b'", exc: 'TypeError', text: /'str' object does not support item assignment/ },
 { name: "s[1] += 'x' on a text", src: "s = 'abc'\ns[1] += 'x'", exc: 'TypeError', text: /'str' object does not support item assignment/ },
];
for (const b of BOARDS) for (const c of STR_SET_RAISES) {
  it('text refuses item assignment: ' + c.name + ' on ' + b, () => {
    const r = run(c.src, b);
    expect(r.out.join('|')).toMatch(new RegExp(c.exc));
    expect(r.out.join('|')).toMatch(c.text);
  });
}

// The walk cap notice says why: the length, not a missing range value.
for (const b of BOARDS) {
  it('the walk-cap notice names the cap, not a missing range value, on ' + b, () => {
    const n = run('print(sum(range(200000)))', b).notices.join('|');
    expect(n).toMatch(/range longer than 100000 items is not walked/);
    expect(n).not.toMatch(/range or a generator is not a value yet/);
  });
}
