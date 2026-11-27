// MicroPython text methods, text index, literals and the forms the interpreter does not model. Expected values come from real python3.
import { describe, expect, it } from 'vitest';
import { SimulationEngine } from '../simulation/simulationEngine';

function run(body: string) {
  const e = new SimulationEngine({ format: 'tarboush-project', version: 1, exportedAt: '', name: 'Ops check', activeBoardId: 'b',
    boards: [{ id: 'b', boardKind: 'esp32-s3', x: 0, y: 0, activeFileGroupId: 'g', languageMode: 'micropython', serialBaudRate: 115200, libraries: [] }],
    fileGroups: { g: [{ name: 'main.py', content: `from machine import Pin\nimport time\n${body}\n` }] }, components: [], wires: [] } as any);
  for (let i = 0; i < 4; i++) e.step(20);
  const out = ((Object.values(e.getSerialLogs() as Record<string, string>)[0] ?? '').split(/\r?\n/)).filter((l) => l !== '');
  const notices = (e.getProtocolEvents() as any[]).filter((x) => x.bus === 'Sim').map((x) => String(x.summary) + ' ' + String(x.detail ?? ''));
  return { out, notices };
}

const GOOD: Array<[string, string[]]> = [
  ["print('hello'.find('l',3))", ["3"]],
  ["print('hello'.find('l',0,2))", ["-1"]],
  ["print('hello'.count('l',3))", ["1"]],
  ["print('abcabc'.rfind('b',0,3))", ["1"]],
  ["print('hello'.find('l',-2))", ["3"]],
  ["print('hello'.find('l',10))", ["-1"]],
  ["print('hello'.count('l',1,3))", ["1"]],
  ["print('hello'.index('l',3))", ["3"]],
  ["print('hello'.rindex('l',0,3))", ["2"]],
  ["print('abc'.find('',1))", ["1"]],
  ["print('hello'.count('l',-3))", ["2"]],
  ["print('hello'.find('h',2,1))", ["-1"]],
  ["x=[1,2,3,4]\ndel x[1]\nprint(x)", ["[1, 3, 4]"]],
  ["print('xx'.replace('x','xx'))", ["xxxx"]],
  ["print(len(('a'*5000).replace('a','bb')))", ["10000"]],
  ["print(len(('a'*100).replace('a','b'*100)))", ["10000"]],
  ["print(len(('a'*10000).replace('a','b')))", ["10000"]],
  ["print(len(('a'*10000).replace('a','b',3)))", ["10000"]],
  ["x=['aa']*5000\nprint(len(''.join(x)))", ["10000"]],
  ["x=['aa']*3333\nprint(len(','.join(x)))", ["9998"]],
  ["x=['a']*5000\nprint(len('x'.join(x)))", ["9999"]],
  ["x=['a']*5000\nprint(len(''.join(x)))", ["5000"]],
  ["print(len((','*9999).split(',')))", ["10000"]],
  ["print(len(('a,'*5000).split(',')))", ["5001"]],
  ["print(len(('a '*5000).split()))", ["5000"]],
  ["print(len(('a'*10000).split(',')))", ["1"]],
  ["print(('a'*10000).count('a'))", ["10000"]],
  ["print(('ab'*5000).count('ab'))", ["5000"]],
  ["print(('aaaa'*2500).count('aa'))", ["5000"]],
  ["print(len(('\u00df'*5000).upper()))", ["10000"]],
  ["print(len(('A'*10000).lower()))", ["10000"]],
  ["print(' a b '.split())", ["['a', 'b']"]],
  ["print('abab'.rfind('b'))", ["3"]],
  ["print('aba'.index('a'))", ["0"]],
  ["print('abab'.rindex('b'))", ["3"]],
  ["print('abab'.find('b'))", ["1"]],
  ["print('abc'[-1])", ["c"]],
  ["print('abc'[0])", ["a"]],
  ["print('abc'[-3])", ["a"]],
  ["print(','.join(['a','b']))", ["a,b"]],
  ["print('-'.join(['x']))", ["x"]],
  ["print(''.join(['a','b','c']))", ["abc"]],
  ["print('abc'.replace('b','x'))", ["axc"]],
  ["s='hello'\nprint(s.upper())\nprint(s)", ["HELLO", "hello"]],
  ["print('ABC'.lower())", ["abc"]],
  ["print('a,b,c'.split(','))", ["['a', 'b', 'c']"]],
  ["print(len('a,b,c'.split(',')))", ["3"]],
  ["parts='a,b,c'.split(',')\nprint(parts[1])", ["b"]],
  ["print(' a '.strip())", ["a"]],
  ["print('xxabxx'.strip('x'))", ["ab"]],
  ["print('abc'.find('c'))", ["2"]],
  ["print('abc'.find('z'))", ["-1"]],
  ["print('abca'.count('a'))", ["2"]],
  ["print('a b  c'.split())", ["['a', 'b', 'c']"]],
  ["a='x'\nprint(a.upper())", ["X"]],
  ["print('aaa'.replace('a','b',2))", ["bba"]],
  ["print(1_000)", ["1000"]],
  ["print(2*1_0)", ["20"]],
  ["print(0o17)", ["15"]],
  ["print(0o7+1)", ["8"]],
  ["import math\nprint(math.pi)", ["3.141592653589793"]],
  ["import math\nprint(math.e)", ["2.718281828459045"]],
  ["x=[1,2,3]\ndel x[0]\nprint(x)", ["[2, 3]"]],
  ["x=[1,2,3]\ndel x[-1]\nprint(x)", ["[1, 2]"]],
  ["print('1_000')", ["1_000"]],
  ["print('abc'.rfind('b'))", ["1"]],
  ["print('ab'.lstrip('a'))", ["b"]],
  ["print('ab'.rstrip('b'))", ["a"]],
  ["print(len(' a b '.split(' ')))", ["4"]],
];
const BOOLS: Array<[string, string[]]> = [
  ["print('hello'.startswith('',10))", ["0"]],
  ["print('hello'.endswith('',10))", ["0"]],
  ["print('hello'.startswith('',6))", ["0"]],
  ["print('hello'.startswith('el',1))", ["1"]],
  ["print('hello'.endswith('l',0,4))", ["1"]],
  ["print('hello'.startswith('h',10))", ["0"]],
  ["print('hello'.endswith('lo',-2))", ["1"]],
  ["print('hello'.startswith('',5))", ["1"]],
];
const LOUD: Array<[string, RegExp]> = [
  ["x=[1,2,3,4]\ndel x[1:3]\nprint(len(x))", /del form/],
  ["x=[1,2,3,4]\ndel x[1:3]\nprint(x)", /del form/],
  ["t='xx'\nfor i in range(40):\n    t=t.replace('x','xx')\nprint(len(t))", /str.replace/],
  ["print('hello'.find('l',1.5))", /whole numbers/],
  ["print('hello'.find('l',1,2,3))", /whole numbers/],
  ["x=5\nprint(f'{x=}')", /f-string/],
  ["x=5\nprint(f'{x!r:>{x}}')", /f-string/],
  ["s='-'\nprint('a','b',sep=s)", /print\(\) keyword/],
  ["print('a',end=1)\nprint('b')", /print\(\) keyword/],
  ["def f(a,b):\n    return a-b\nprint(f(b=1,a=5))", /keyword argument/],
  ["print(1e3)", /exponent form/],
  ["x=[1,2,3]\ndel x\nprint(1)", /del form/],
  ["print('abc'[3])", /IndexError/],
  ["print('abc'[-4])", /IndexError/],
  ["print('abc'.zzz())", /not modelled/],
  ["print('abc'.index('z'))", /ValueError/],
  ["print('abc'.upper(1))", /TypeError/],
  ["print(','.join([1,2]))", /join/],
  ["print('abc'.replace('','x'))", /empty text/],
];

describe('python3 values, no notice', () => {
  for (const [src, want] of GOOD) it(src.replace(/\n/g, ' ; '), () => { const r = run(src); expect(r.out).toEqual(want); expect(r.notices).toEqual([]); });
});
describe('loud, never silent', () => {
  for (const [src, re] of LOUD) it(src.replace(/\n/g, ' ; '), () => { expect(run(src).notices.join('|')).toMatch(re); });
});

// One over the 10000 ceiling: a Sim notice and a safe fallback (the text unchanged, or empty), never a silent result and never a big allocation.
const OVER: Array<[string, string, string]> = [
  ["print(len(('a'*10000).replace('a','bb')))", "10000", "str.replace"],
  ["print(len(('a'*100).replace('a','b'*101)))", "100", "str.replace"],
  ["x=['aa']*6000\nprint(len(','.join(x)))", "0", "str.join"],
  ["x=['a']*5000\nprint(len('xx'.join(x)))", "0", "str.join"],
  ["print(len((','*10000).split(',')))", "0", "str.split"],
  ["print(len(('\u00df'*5001).upper()))", "5001", "str.upper"],
];
describe('one over the ceiling is refused with a notice', () => {
  for (const [src, fallback, name] of OVER) it(src.replace(/\n/g, ' ; '), () => { const r = run(src); expect(r.out).toEqual([fallback]); expect(r.notices.join('|')).toContain(name); });
});

describe('text methods that return True/False print 1/0 with a notice', () => {
  for (const [src, want] of BOOLS) it(src, () => { const r = run(src); expect(r.out).toEqual(want); expect(r.notices.join('|')).toMatch(/True or False/); });
});
