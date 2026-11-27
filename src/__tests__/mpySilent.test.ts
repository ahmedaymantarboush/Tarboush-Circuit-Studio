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
const LOUD: Array<[string, RegExp]> = [
  ["print(f'{1+1}')", /f-string/],
  ["x=5\nprint(f'v={x}')", /f-string/],
  ["print('a','b',sep='-')", /print\(\) keyword/],
  ["print('a',end='')\nprint('b')", /print\(\) keyword/],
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
