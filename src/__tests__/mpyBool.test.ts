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

describe('documented limits stay true', () => {
  it('max() of bools gives the number, not True', () => expect(run('print(max(True, False))').out).toEqual(['1']));
});
