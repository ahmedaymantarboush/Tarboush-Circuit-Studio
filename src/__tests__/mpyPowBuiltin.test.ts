// MicroPython's pow() builtin (py/modbuiltins.c mp_builtin_pow, read at v1.30.0-preview-376-gcb9c46b27 through its behaviour on the
// tag's double build): two arguments are a ** b, so int ** non-negative int is an int (pow(2,3) is 8, not 8.0) and a float operand or a
// negative exponent gives a float; three arguments require integers and take a modulus, the result takes the divisor's sign, a zero
// modulus is ValueError("divide by zero") and a float argument is TypeError("pow() with 3 arguments requires integers").
// Before this change the three-argument form fell through to the C math dispatch, which computed Math.pow and dropped the modulus:
// pow(2,3,5) printed 8.0 where the board prints 3, with nothing on the serial log. Expected strings below are the double build's output;
// the digits are double digits and float32-UNVERIFIED, and nothing here was run on a board.
import { describe, expect, it } from 'vitest';
import { SimulationEngine } from '../simulation/simulationEngine';

function run(body: string) {
  const e = new SimulationEngine({ format: 'tarboush-project', version: 1, exportedAt: '', name: 'clo', activeBoardId: 'b',
    boards: [{ id: 'b', boardKind: 'esp32-s3', x: 0, y: 0, activeFileGroupId: 'g', languageMode: 'micropython', serialBaudRate: 115200, libraries: [] }],
    fileGroups: { g: [{ name: 'main.py', content: `${body}\n` }] }, components: [], wires: [] } as any);
  for (let i = 0; i < 4; i++) e.step(20);
  const out = ((Object.values(e.getSerialLogs() as Record<string, string>)[0] ?? '').split(/\r?\n/)).filter((l) => l !== '');
  const notices = (e.getProtocolEvents() as any[]).filter((x) => x.bus === 'Sim').map((x) => String(x.summary) + ' ' + String(x.detail ?? ''));
  return { out, notices };
}

describe('pow() builtin', () => {
  const good: Array<[string, string]> = [
    ['print(pow(2, 3))', '8'],            // int ** int is an int
    ['print(pow(2, 10))', '1024'],
    ['print(pow(2, 0))', '1'],
    ['print(pow(0, 0))', '1'],
    ['print(pow(-2, 3))', '-8'],
    ['print(pow(2, -1))', '0.5'],         // a negative exponent is a float
    ['print(pow(2, -2))', '0.25'],
    ['print(pow(10, -1))', '0.1'],
    ['print(pow(2.0, 3))', '8.0'],        // a float operand keeps the .0
    ['print(pow(2.0, 3.0))', '8.0'],
    ['print(pow(2, 3, 5))', '3'],         // the modular form: 8 % 5
    ['print(pow(3, 200, 7))', '2'],
    ['print(pow(2, 0, 5))', '1'],
    ['print(pow(2, 3, 1))', '0'],
    ['print(pow(2, 3, -5))', '-2'],       // python's result takes the divisor's sign
    ['print(pow(2, -1, 5))', '0'],        // the board gives 0 for a negative exponent with a modulus
    ['print(pow(-2, -1, 5))', '0'],
    ['import math\nprint(math.pow(2, 3))', '8'],     // math.pow still computes 8; the board prints 8.0, a known gap of the value model
  ];
  for (const [src, want] of good) {
    it(src.replace(/\n/g, '; ') + ` is ${want}`, () => {
      const r = run(src);
      expect(r.out).toEqual([want]);
      expect(r.notices).toEqual([]);
    });
  }

  it('a zero modulus is a ValueError', () => {
    expect(run('print(pow(2, 3, 0))').notices.join(' ')).toMatch(/ValueError/);
    expect(run('print(pow(2, 3, 0))').notices.join(' ')).toMatch(/divide by zero/);
  });

  it('a float argument with a modulus is a TypeError', () => {
    expect(run('print(pow(2.0, 3, 5))').notices.join(' ')).toMatch(/requires integers/);
    expect(run('print(pow(2, 3, 5.0))').notices.join(' ')).toMatch(/requires integers/);
  });

  it('a power beyond 2**53 is loud, not silently rounded', () => {
    // the board prints 1267650600228229401496703205376; the simulator cannot hold it exactly and says so
    expect(run('print(pow(2, 100))').notices.join(' ')).toMatch(/beyond 2\*\*53/);
  });

  it('text is a TypeError, as it is for **', () => {
    expect(run('print(pow("2", 3))').notices.join(' ')).toMatch(/TypeError/);
  });
});
