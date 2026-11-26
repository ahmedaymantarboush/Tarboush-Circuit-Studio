// MicroPython operators: //, **, //=, **=, % with Python signs, true division, and loud TypeError/ZeroDivisionError. Expected values come from real python3.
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
  ["print(2 % 9007199254740991)", ["2"]],
  ["print(2 % -9007199254740991)", ["-9007199254740989"]],
  ["print(-2 % 9007199254740991)", ["9007199254740989"]],
  ["print(-2 % -9007199254740991)", ["-2"]],
  ["print(9007199254740991 % 9007199254740991)", ["0"]],
  ["print(9007199254740991 % 2)", ["1"]],
  ["print(-9007199254740991 % 2)", ["1"]],
  ["print(9007199254740990 % 9007199254740991)", ["9007199254740990"]],
  ["print(-7 % 9007199254740991)", ["9007199254740984"]],
  ["print(7 % -9007199254740991)", ["-9007199254740984"]],
  ["print(0 % 9007199254740991)", ["0"]],
  ["print(-4 % 2)", ["0"]],
  ["print(4 % -2)", ["0"]],
  ["print(-9007199254740991 % -9007199254740991)", ["0"]],
  ["x = 2\nx %= 9007199254740991\nprint(x)", ["2"]],
  ["x = 2\nx %= -9007199254740991\nprint(x)", ["-9007199254740989"]],
  ["x = -2\nx %= 9007199254740991\nprint(x)", ["9007199254740989"]],
  ["x = -9007199254740991\nx %= 2\nprint(x)", ["1"]],
  ["print(2**5)", ["32"]],
  ["x = 2\nx **= 5\nprint(x)", ["32"]],
  ["x = 2\nprint(x**3)", ["8"]],
  ["print(2**-1)", ["0.5"]],
  ["print(-2**2)", ["-4"]],
  ["print(2**3**2)", ["512"]],
  ["print(2**0.5)", ["1.4142135623730951"]],
  ["x = 9\nx //= 2\nprint(x)", ["4"]],
  ["print(-7 // 2)", ["-4"]],
  ["print(9 // 2)", ["4"]],
  ["print(-7 % 3)", ["2"]],
  ["print(7 % -3)", ["-2"]],
  ["print(7 % 3)", ["1"]],
  ["print(7 / 2)", ["3.5"]],
  ["print(5 * 3 // 2)", ["7"]],
  ["x = 7\nx %= 4\nx -= 1\nx *= 5\nprint(x)", ["10"]],
  ["x = 10\nx %= -3\nprint(x)", ["-2"]],
  ["y = 6\ny //= 4\ny |= 8\ny &= 12\ny ^= 5\nprint(y)", ["13"]],
  ["print(100000 * 100000)", ["10000000000"]],
  ["print(2 ** 40)", ["1099511627776"]],
  ["print(2**10 % 1000)", ["24"]],
  ["a = 'x'\nprint(a * 3)\nprint('ab' + 'cd')\nprint(2 * 3 + 4)", ["xxx", "abcd", "10"]],
  ["print('a//b**c')", ["a//b**c"]],
  ["s = 'a'  # 7 // 2\nprint(s)", ["a"]],
  ["x = 3\nx **= 2 + 1\nprint(x)", ["27"]],
  ["print((2 + 1) ** 2)", ["9"]],
  ["print(7 // 2 * 2)", ["6"]],
  ["x = [1,2]\nprint(len(x) ** 2)", ["4"]],
];

describe('python3 values, no notice', () => {
  for (const [src, want] of GOOD) it(src.replace(/\n/g, ' ; '), () => { const r = run(src); expect(r.out).toEqual(want); expect(r.notices).toEqual([]); });
});

// Cases where python3 raises or prints something the simulator cannot show exactly: a Sim notice must appear.
const LOUD: Array<[string, RegExp]> = [
  ["x = 1e308 * 10\nprint(3 % x)", /float-print/],
  ["x = 1e308 * 10\nprint(-3 % x)", /float-print/],
  ["x = -1e308 * 10\nprint(3 % x)", /float-print/],
  ["x = 1e308 * 10\nprint(x % 3)", /float-print/],
  ["x = 5\nx += 'a'\nprint(x)", /TypeError/],
  ["x = None\nx += 1\nprint(x)", /TypeError/],
  ["s = 'ab'\ns += 1\nprint(s)", /text \+=|TypeError/],
  ["print(5 + 'a')", /TypeError/],
  ["print(1 // 0)", /ZeroDivisionError/],
  ["print(5 % 0)", /ZeroDivisionError/],
  ["x = 3\nx //= 0\nprint(x)", /ZeroDivisionError/],
  ["print(0 ** -1)", /ZeroDivisionError/],
  ["print(10 ** 20)", /beyond 2\*\*53/],
  ["print((-8) ** 0.5)", /not a real number/],
  ["print(8 / 2)", /float-print/],
  ["print(7.5 // 2)", /float-print/],
  ["print(2 ** -1 * 2)", /float-print/],
  ["print(100000 * 100000 * 100000 * 100000)", /beyond 2\*\*53/],
];

describe('loud, never silent', () => {
  for (const [src, re] of LOUD) it(src.replace(/\n/g, ' ; '), () => { expect(run(src).notices.join('|')).toMatch(re); });
});
