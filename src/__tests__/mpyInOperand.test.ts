// MicroPython: `in` / `not in` whose left operand is a call, an arithmetic expression or anything else that is not a plain name, number, text or index.
// Python's `in` binds looser than + - * and tighter than comparisons, `and`, `or` and `not`. Expected values are from python3.
import { describe, expect, it } from 'vitest';
import { SimulationEngine } from '../simulation/simulationEngine';

function run(body: string) {
  const e = new SimulationEngine({ format: 'tarboush-project', version: 1, exportedAt: '', name: 't', activeBoardId: 'b',
    boards: [{ id: 'b', boardKind: 'esp32-s3', x: 0, y: 0, activeFileGroupId: 'g', languageMode: 'micropython', serialBaudRate: 115200, libraries: [] }],
    fileGroups: { g: [{ name: 'main.py', content: `from machine import Pin\nimport time\n${body}\n` }] }, components: [], wires: [] } as any);
  for (let i = 0; i < 4; i++) e.step(20);
  const out = ((Object.values(e.getSerialLogs() as Record<string, string>)[0] ?? '').split(/\r?\n/)).filter((l) => l !== '');
  const notices = (e.getProtocolEvents() as any[]).filter((x) => x.bus === 'Sim').map((x) => String(x.summary) + ' ' + String(x.detail ?? ''));
  return { out, notices };
}
const IS = (src: string, want: string[]) => { const r = run(src); expect(r.out).toEqual(want); expect(r.notices.join('|')).not.toMatch(/in test with this operand form/); };

describe('in with a computed left operand', () => {
  it('a call', () => IS('print(len([1]) in [1])', ['True']));
  it('a call, not in', () => IS('l = [1, 2]\nprint(len(l) not in [1])', ['True']));
  it('a call on a name against a list literal', () => IS('l = [1, 2]\nprint(len(l) in [1, 2])', ['True']));
  it('a call against a name', () => IS('l = [1, 2]\nprint(len(l) in l)', ['True']));
  it('a call with a method', () => IS("print('ab'.upper() in ['AB'])", ['True']));
  it('abs and int calls', () => IS("print(abs(-1) in [1])\nprint(int('2') in [1, 2, 3])", ['True', 'True']));
  it('arithmetic on the left binds tighter than in', () => IS('print(1 + 1 in [2])\nprint(2 * 2 in [4])', ['True', 'True']));
  it('a parenthesised expression', () => IS('print((1 + 1) in [2])', ['True']));
  it('in an if condition', () => IS("l = [1, 2]\nif len(l) in [1, 2]:\n    print('y')", ['y']));
  it('with and', () => IS('l = [1, 2]\nprint(len(l) in [1, 2] and len(l) not in [5])', ['True']));
  it('not applies to the whole in test', () => IS('l = [1, 2]\nprint(not len(l) in [1])', ['True']));
  it('assigned to a variable', () => IS('l = [1, 2]\ny = len(l) in [2]\nprint(y)', ['True']));
  it('false result', () => IS('l = [1, 2]\nprint(len(l) in [7])', ['False']));
  it('a plain name still works', () => IS('l = [1, 2]\nx = 2\nprint(x in l)', ['True']));
  it('a comprehension line is still named loudly (its for-in is not an in test)', () => { const r = run('l = [1, 2]\nprint([v for v in l])'); expect(r.notices.join('|')).toMatch(/not modelled|Python limit|not implemented/); expect(r.notices.join('|')).not.toMatch(/\bin\(\)/); });
  it('an in the rewrite cannot take does not stop a later in on the same line', () => { const r = run("x = len('ab') in (1, 2); print(len('ab') in [2])"); expect(r.out).toEqual(['True']); expect(r.notices.join('|')).toMatch(/not modelled|not implemented/); });
  it('a tuple on the right is still named loudly', () => { const r = run("print(len('ab') in (1, 2))"); expect(r.notices.join('|')).toMatch(/not modelled|not implemented/); });
  // forms the rewrite cannot take are named on the Sim bus (the value is wrong, so never silent)
  const LOUD = (src: string) => { const r = run(src); expect(r.notices.join('|')).toMatch(/in test with this operand form/); };
  // the slice, the nested list and the call are modelled now: python3 gives True and False for the two slice rows, True and
  // False for the two nested-list rows, and B for the if test below
  it('a slice on the right is computed', () => IS('l = [1, 2, 3]\nprint(1 in l[0:2])\nprint(3 in l[0:2])', ['True', 'False']));
  // a dict literal is modelled since the tuple/dict operand fix: python3 gives True for the key and False for a miss
  it('a dict literal on the right tests its keys', () => IS('print(1 in {1: 2})\nprint(2 in {1: 2})', ['True', 'False']));
  it('a nested list on the right is computed', () => IS('print([1] in [[1]])\nprint(1 in [[1]])', ['True', 'False']));
  it('a chain through a list literal is computed', () => IS('print(1 in [1] in [True])\nprint(1 in [1] in [[1]])', ['False', 'True']));
  it('a chain of plain names is computed', () => IS('x = 1\nl = [1, 2]\nprint(x in l in [True])\nprint(x in l in [l])\nprint(x in l not in [True])', ['False', 'True', 'True']));
  it('an if test with a chain runs one branch', () => IS('l = [1, 2]\nx = 5\nif x in l in [True]:\n    print("A")\nelse:\n    print("B")', ['B']));
  // the chain form in a while header is a regression guard, not a halt case: it runs today and must keep running
  it('a while header with a chain in test runs its body and does not stop the file', () => {
    // the body prints, so "the loop was entered" and "the loop was skipped whole" cannot both pass this: python3 prints a, y, b
    const chain = run("print('a')\nwhile 1 in [1] in [[1]] in [[[1]]]:\n    print('y')\n    break\nprint('b')");
    expect(chain.out).toEqual(['a', 'y', 'b']);
    // the same shape with a still-unmodelled operand (a computed value, `(x + [])`: a name plus a list literal inside a paren
    // group, which no operand pattern takes) is skipped whole, and it keeps the skip path pinned: no y, and the rest of the
    // file still runs, so the body's y is what the two assertions tell apart. A set literal is NOT used here any more: since
    // the tuple/dict fix it is modelled. Neither is a slice, a nested list or a call: those are modelled since this fix.
    const control = run("x = [1]\nprint('a')\nwhile 1 in (x + []):\n    print('y')\n    break\nprint('b')");
    expect(control.out).toEqual(['a', 'b']);
  });
  it('a list as the tested value', () => IS('a = [1]\nb = [1]\nprint(a in [b])\nl = [[1], 2]\nprint([1] in l)\nprint([2] in l)\nprint([[1], 2] in [l])', ['True', 'True', 'False', 'True']));
  it('an int in text raises TypeError', () => { const r = run('x = 1\nprint(x in "abc")'); expect(r.out.join('|')).not.toMatch(/False/); expect(r.notices.join('|')).toMatch(/TypeError|requires string/); });
  it('text in text still works', () => IS('print("b" in "abc", "z" not in "abc")', ['True True']));
  it('an if test with a slice on the right runs on its value', () => IS('l = [1, 2, 3]\nif 5 in l[0:2]:\n    print("A")\nelse:\n    print("B")', ['B']));
  it('a for loop over a name has no in-test notice', () => IS('l = [1, 2]\nfor x in l:\n    print(x in l)', ['True', 'True']));
  it('a slice with no in has no in-test notice', () => { const r = run('l = [1, 2, 3]\nprint(len(l[0:2]))'); expect(r.notices.join('|')).not.toMatch(/in test with this operand form/); });
  it('a comprehension gets no in-test notice (its for-in is not an in test)', () => { const r = run('l = [1, 2]\nprint([v for v in l])'); expect(r.notices.join('|')).not.toMatch(/in test with this operand form/); });
  it('a list is not in a list of a longer list', () => IS('a = [[1, 2]]\nb = [[1]]\nprint([1] in a, [1, 2] in b)', ['False False']));
  it('a bool in text raises TypeError', () => { const r = run('print(True in "abc")'); expect(r.out.join('|')).not.toMatch(/False/); expect(r.notices.join('|')).toMatch(/TypeError|requires string/); });
  it('text in a one-character text', () => IS('c = "a"\nprint("a" in c, "b" in c)', ['True False']));
  // an in-chain as the FIRST item of call arguments or a list literal no longer drops the items after it
  it('a chain first in print arguments keeps the rest', () => IS('print(1 in [1] in [True], 5)\nprint(1 in [1] in [[1]], 5)', ['False 5', 'True 5']));
  it('a chain first in a list literal keeps the rest', () => IS('a = [1]\nprint([1 in a in [a], 5])\nprint([1 in [1] in [True], 5])', ['[True, 5]', '[False, 5]']));
  it('a chain in the middle and last of print arguments', () => IS('a = [1]\nprint(5, 1 in a in [a], 1 in a in [a])', ['5 True True']));
});
