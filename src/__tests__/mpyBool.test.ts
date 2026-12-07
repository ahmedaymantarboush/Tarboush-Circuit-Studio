// MicroPython: True and False are real bool values. Comparisons, not, in, bool() and the str predicates give them, print shows True/False,
// and they still count as 1 and 0 in arithmetic, indexes and pin writes. and/or return an operand, as in Python.
import { describe, expect, it } from 'vitest';
import { SimulationEngine } from '../simulation/simulationEngine';

function run(body: string) {
  const e = new SimulationEngine({ format: 'tarboush-project', version: 1, exportedAt: '', name: 'bool', activeBoardId: 'b',
    boards: [{ id: 'b', boardKind: 'esp32-s3', x: 0, y: 0, activeFileGroupId: 'g', languageMode: 'micropython', serialBaudRate: 115200, libraries: [] }],
    fileGroups: { g: [{ name: 'main.py', content: `from machine import Pin\nimport time\n${body}\n` }] }, components: [], wires: [] } as any);
  for (let i = 0; i < 4; i++) e.step(20);
  const out = ((Object.values(e.getSerialLogs() as Record<string, string>)[0] ?? '').split(/\r?\n/)).filter((l) => l !== '');
  const notices = (e.getProtocolEvents() as any[]).filter((x) => x.bus === 'Sim').map((x) => String(x.summary) + ' ' + String(x.detail ?? ''));
  return { out, notices };
}
const pr = (code: string, want: string[]) => expect(run(code)).toEqual({ out: want, notices: [] });

describe('bool values print as True and False, with no notice', () => {
  it('literals', () => pr('print(True)\nprint(False)', ['True', 'False']));
  it('comparisons', () => pr('print(1 == 1)\nprint(2 < 1)\nprint(2 != 2)\nprint(3 >= 3)\nprint(1 <= 0)\nprint(5 > 4)', ['True', 'False', 'False', 'True', 'False', 'True']));
  it('not, in, not in', () => pr('a = [1, 2]\nprint(not 0)\nprint(not 5)\nprint(1 in a)\nprint(3 in a)\nprint(3 not in a)', ['True', 'False', 'True', 'False', 'True']));
  it('bool() and string predicates', () => pr('print(bool(0))\nprint(bool(3))\nprint(bool([]))\nprint("ab".startswith("a"))\nprint("ab".endswith("a"))\nprint("12".isdigit())', ['False', 'True', 'False', 'True', 'False', 'True']));
  it('list of bools, a variable, f-string, %, format', () => pr('x = 3 > 2\nprint([True, False, x])\nprint(x)\nprint(f"{x}")\nprint("%s" % x)\nprint("{}".format(x))', ['[True, False, True]', 'True', 'True', 'True', 'True']));
  it('a list comparison and a text comparison', () => pr('a = [1, 2]\nprint(a == [1, 2])\nprint("a" == "b")', ['True', 'False']));
});

describe('and / or return an operand', () => {
  it('values and bools', () => pr('print(True and 5)\nprint(0 or 7)\nprint(0 and 7)\nprint(3 or 7)\nprint(True and False)\nprint(False or True)', ['5', '7', '0', '3', 'False', 'True']));
  it('short-circuit keeps its side effect order', () => pr('a = [1]\nprint(0 and a.pop())\nprint(a)\nprint(1 or a.pop())\nprint(a)', ['0', '[1]', '1', '[1]']));
});

describe('a bool still works as 1 and 0', () => {
  it('arithmetic and int()', () => pr('x = 3 > 2\nprint(x + 1)\nprint(True + True)\nprint(int(True))\nprint(True * 5)\nprint(-True)', ['2', '2', '1', '5', '-1']));
  it('equality with numbers, identity', () => pr('print(True == 1)\nprint(False == 0)\nprint(True == 2)\nprint(True != 0)', ['True', 'True', 'False', 'True']));
  it('truth tests, loops and conditional expressions', () => pr('x = 1 > 0\nif x:\n    print("yes")\nif not (2 < 1):\n    print("no")\nn = 0\nwhile n < 3:\n    n += 1\nprint(n)\ny = 5 if x else 6\nprint(y)', ['yes', 'no', '3', '5']));
  it('an index and a slice bound', () => pr('a = [10, 20, 30]\nprint(a[True])\nprint(a[1 > 2])\nprint(a[False:True + 1])', ['20', '10', '[10, 20]']));
  it('pin writes and reads', () => pr('p = Pin(2, Pin.OUT)\np.value(True)\nprint(p.value())\np.value(1 > 2)\nprint(p.value())\np.value(not 0)\nprint(p.value())', ['1', '0', '1']));
  it('a bool passed to a function and returned', () => pr('def f(b):\n    return not b\nprint(f(True))\nprint(f(0))\nprint(f(1 == 1) + 1)', ['False', 'True', '1']));
  it('sum of a comparison in a counter', () => pr('n = 0\na = [1, 5, 9]\nfor v in a:\n    n += v > 4\nprint(n)', ['2']));
  it('a bool stored in a list and compared', () => pr('a = [True, 0]\nprint(a[0] == 1)\nprint(a[0])\nprint(a.count(1))', ['True', 'True', '1']));
  it('an attribute of a bool reads as an int\'s: .real is 1, .imag and False.real are 0', () => pr('print(True.real)\nprint(True.imag)\nprint(False.real)', ['1', '0', '0']));
});

describe('Arduino and C boards are unchanged', () => {
  it('a comparison is still 1 or 0 in C', () => {
    const e = new SimulationEngine({ format: 'tarboush-project', version: 1, exportedAt: '', name: 'c', activeBoardId: 'b',
      boards: [{ id: 'b', boardKind: 'arduino-uno', x: 0, y: 0, activeFileGroupId: 'g', languageMode: 'arduino', serialBaudRate: 115200, libraries: [] }],
      fileGroups: { g: [{ name: 'main.ino', content: 'void setup(){ Serial.begin(9600); Serial.println(2 > 1); Serial.println(true); Serial.println(!5); Serial.println(1 && 7); } void loop(){ delay(1000); }' }] }, components: [], wires: [] } as any);
    for (let i = 0; i < 4; i++) e.step(20);
    expect(((Object.values(e.getSerialLogs() as Record<string, string>)[0] ?? '').split(/\r?\n/)).filter((l) => l !== '')).toEqual(['1', '1', '0', '1']);
  });
});

describe('formatting and bit operators with bools', () => {
  it('%d, %s and print(sep=) with a bool', () => pr('print("%d" % True)\nprint("%s %s" % (True, False))\nprint(True, False, sep="-")', ['1', 'True False', 'True-False']));
  it('bool & | ^ bool is a bool, bool with an int is an int', () => pr('print(True & False)\nprint(True | False)\nprint(True ^ True)\nprint(True | 2)\nprint(True & 1)', ['False', 'True', 'False', '3', '1']));
  it('a stored bool in a list and list methods', () => pr('a = [5, 1]\na.append(2 > 1)\na.insert(0, True)\nprint(a)\nprint(a.index(True))\nprint(a.count(True))', ['[True, 5, 1, True]', '0', '3']));
});

describe('a list display after a keyword is a list, not an index', () => {
  it('return [0] gives the list', () => pr('def h():\n    return [0]\nb = h()\nprint(b)\nprint(h())\nprint(len(h()))', ['[0]', '[0]', '1']));
  it('return [a, b], in [..], else [..]', () => pr('def h(a):\n    return [a, a + 1]\nprint(h(1))\nprint(2 in [1, 2])\nx = 1\nif x in [1, 3]:\n    print("in")', ['[1, 2]', 'True', 'in']));
  it('an index after a name still indexes', () => pr('a = [4, 5]\nreturn_value = a[1]\nprint(return_value)\nprint(a[0])', ['5', '4']));
});


describe('a bool is 1 or 0 in every operator, with differential cases from python3', () => {
  it('** and * with text', () => pr('print(True ** 3)\nprint(2 ** True)\nprint("x" * True)\nprint(len("x" * False))\nprint(True * "ab")\nprint([1] * True)', ['1', '2', 'x', '0', 'ab', '[1]']));
  it('augmented bit operators keep a bool', () => pr('a = True\na &= False\nprint(a)\nb = False\nb |= True\nprint(b)\nc = True\nc ^= True\nprint(c)\nd = True\nd |= 2\nprint(d)\ne = 5\ne &= True\nprint(e)', ['False', 'True', 'False', '3', '1']));
  it('augmented arithmetic gives numbers', () => pr('a = True\na += 1\nprint(a)\nb = True\nb *= 3\nprint(b)\nn = 4\nn -= True\nprint(n)', ['2', '3', '3']));
  it('!r and format() with !r print the bare name', () => pr('x = True\nprint(f"{x!r}")\nprint("{!r}".format(False))\nprint("{!s}".format(True))\nprint("{:d}".format(True))\nprint("{}".format("t"))\nprint(f"{x!r:>6}")', ['True', 'False', 'True', '1', 't', '  True']));
  it('shifts, // and % with a bool', () => pr('print(True << 3)\nprint(8 >> True)\nprint(7 // True)\nprint(7 % True)\nprint(True + 0.5)', ['8', '4', '7', '0', '1.5']));
});

describe('a bool is accepted as a slice bound by read, assignment and del', () => {
  it('read, assign and del with True/False bounds', () => {
    pr('a = [10, 20, 30, 40]\nprint(a[True:3])\nprint(a[False:True + 1])\nprint(a[1 < 2:])', ['[20, 30]', '[10, 20]', '[20, 30, 40]']);
    pr('a = [1, 2, 3, 4]\na[True:2] = [9]\nprint(a)\na[False:True] = []\nprint(a)\ndel a[True:2]\nprint(a)', ['[1, 9, 3, 4]', '[9, 3, 4]', '[9, 4]']);
    pr('a = [1, 2, 3, 4]\na[0:3:True + 1] = [8, 9]\nprint(a)', ['[8, 2, 9, 4]']);
  });
});

describe('bool operands in // and ** and their augmented forms (QA differential cases)', () => {
  it('// with bool operands', () => pr('print(True // 1)\nprint(5 // True)\nprint(7 // (1 < 2))\nprint(7 // (2 > 1) + 1)\nprint(10 // (3 > 2) // 2)', ['1', '5', '7', '8', '5']));
  it('// and ** augmented with bool operands', () => pr('x = True\nx //= 1\nprint(x)\ny = 6\ny //= (1 < 2)\nprint(y)\nz = True\nz **= 2\nprint(z)\nw = 3\nw **= True\nprint(w)', ['1', '6', '1', '3']));
  it('{!r} on a bool from format and f-string', () => pr('print("{!r}".format(True))\nprint(f"{not 0!r}")', ['True', 'True']));
});

describe('%c accepts a bool as the int 1 or 0', () => {
  it('"%c" % True is one character, no TypeError notice', () => pr('print(len("%c" % True))\nprint(len("%c" % False))\nprint(len("%c%c" % (True, 65)))', ['1', '1', '2']));
});

describe('text *= bool', () => {
  it('s *= True keeps the text, s *= False empties it', () => pr('s = "ab"\ns *= True\nprint(s)\nt = "ab"\nt *= False\nprint(len(t))\nl = [1]\nl *= True\nprint(l)', ['ab', '0', '[1]']));
});
