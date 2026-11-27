// MicroPython: implicit string concatenation and statements spread over several lines. Expected values come from real python3.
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
  ["if (1\nin [1]):\n    print('y')", ["y"]],
  ["print('\\'(')\nprint(5)", ["'(", "5"]],
  ["x=1\n\"\"\"doc\n(more\n\"\"\"\nprint(x)", ["1"]],
  ["print('a''b')", ["ab"]],
  ["print('a'\"b\")", ["ab"]],
  ["print('a\"b' 'c')", ["a\"bc"]],
  ["print('it\\'s' 'x')", ["it'sx"]],
  ["print('\\'(',\n 2)", ["'( 2"]],
  ["print(1, # (\n 2)", ["1 2"]],
  ["print(1, # )\n 2,\n 3)", ["1 2 3"]],
  ["x=1\n\"\"\"doc (\nmore\n\"\"\"\nprint(x)", ["1"]],
  ["x=[1, # one\n 2]\nprint(len(x))", ["2"]],
  ["print('a\\\\' 'b')", ["a\\b"]],
  ["x=1\nprint(f'{x}'f'{x}')", ["11"]],
  ["x=1\nprint(f'{x}' 'a')", ["1a"]],
  ["x=1\nprint('a' f'{x}')", ["a1"]],
  ["print('a' 'b')", ["ab"]],
  ["x=1\nprint('a' f'{x}' 'b')", ["a1b"]],
  ["x=1\nprint(f'{x}', f'{x}')", ["1 1"]],
  ["print('a{}' 'b')", ["a{}b"]],
  ["print('it' \"'s\")", ["it's"]],
  ["x=2\nprint(f'{x:>3}' '{y}')", ["  2{y}"]],
  ["x=2\nprint('{}' f'{x}'.format(7))", ["72"]],
  ["print('x'\n'y')", ["xy"]],
  ["print(('a'\n 'b'))", ["ab"]],
  ["print(1,\n 2)", ["1 2"]],
  ["x=[1,\n2]\nprint(len(x))", ["2"]],
  ["x = 1 + \\\n 2\nprint(x)", ["3"]],
  ["print('a'\n)", ["a"]],
  ["d=[1, # one\n 2]\nprint(len(d))", ["2"]],
  ["if (1 and\n 1):\n    print('y')", ["y"]],
  ["print('(' ,\n 5)", ["( 5"]],
  ["print('a' \\\n 'b')", ["ab"]],
  ["x=[\n  1,\n  2,\n]\nprint(x)", ["[1, 2]"]],
  ["def f(a,\n      b):\n    return a+b\nprint(f(1,\n 2))", ["3"]],
  ["print('#',\n 'a # b')", ["# a # b"]],
];

describe('python3 output, no notice', () => {
  for (const [src, want] of GOOD) it(src.replace(/\n/g, ' ; '), () => { const r = run(src); expect(r.out).toEqual(want); expect(r.notices).toEqual([]); });
});
