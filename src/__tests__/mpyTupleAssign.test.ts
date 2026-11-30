// MicroPython: `a, b = x, y` with as many values as targets runs as python does: every value first, then each target in order.
// Expected values are from python3. Other tuple forms (a call or list on the right, a count mismatch, a starred target) stay a loud note.
import { describe, expect, it } from 'vitest';
import { SimulationEngine } from '../simulation/simulationEngine';

function run(body: string) {
  const e = new SimulationEngine({ format: 'tarboush-project', version: 1, exportedAt: '', name: 't', activeBoardId: 'b',
    boards: [{ id: 'b', boardKind: 'esp32-s3', x: 0, y: 0, activeFileGroupId: 'g', languageMode: 'micropython', serialBaudRate: 115200, libraries: [] }],
    fileGroups: { g: [{ name: 'main.py', content: `${body}\n` }] }, components: [], wires: [] } as any);
  for (let i = 0; i < 4; i++) e.step(20);
  const out = ((Object.values(e.getSerialLogs() as Record<string, string>)[0] ?? '').split(/\r?\n/)).filter((l) => l !== '');
  const notices = (e.getProtocolEvents() as any[]).filter((x) => x.bus === 'Sim').map((x) => String(x.summary) + ' ' + String(x.detail ?? ''));
  return { out, notices };
}
const OK = (src: string, want: string[]) => { const r = run(src); expect(r.out).toEqual(want); expect(r.notices).toEqual([]); };

describe('tuple assignment with equal counts', () => {
  it('names swap (python3: 2 1)', () => OK("a, b = 1, 2\na, b = b, a\nprint(a)\nprint(b)", ['2', '1']));
  it('list elements swap (python3: [2, 1])', () => OK("l = [1, 2]\nl[0], l[1] = l[1], l[0]\nprint(l)", ['[2, 1]']));
  it('a swap by computed indexes (python3: [7, 6, 5])', () => OK("l = [5, 6, 7]\ni, j = 0, 2\nl[i], l[j] = l[j], l[i]\nprint(l)", ['[7, 6, 5]']));
  it('fibonacci step in a loop (python3: 8)', () => OK("a, b = 0, 1\nfor i in range(6):\n    a, b = b, a + b\nprint(a)", ['8']));
  it('inside a def (python3: 43)', () => OK("def f():\n    x, y = 3, 4\n    x, y = y, x\n    return x * 10 + y\nprint(f())", ['43']));
  it('targets are set left to right, the second target sees the first (python3: [0, 9] 1)', () => OK("i = 0\nl = [0, 0]\ni, l[i] = 1, 9\nprint(l)\nprint(i)", ['[0, 9]', '1']));
  it('three targets (python3: 3 1 2)', () => OK("a, b, c = 1, 2, 3\na, b, c = c, a, b\nprint(a)\nprint(b)\nprint(c)", ['3', '1', '2']));
  it('attribute targets (python3: 2 1)', () => OK("class P:\n    def __init__(self):\n        self.x = 1\n        self.y = 2\np = P()\np.x, p.y = p.y, p.x\nprint(p.x)\nprint(p.y)", ['2', '1']));
  it('text with commas and equals signs is kept whole (python3: x,yz=1)', () => OK("a, b = 'x,y', 'z=1'\nprint(a + b)", ['x,yz=1']));
  it('a call with commas on the right is one value (python3: 5 2)', () => OK("a, b = max(1, 5), min(2, 9)\nprint(a)\nprint(b)", ['5', '2']));
  // forms that are not run stay loud
  const LOUD = (src: string) => { const r = run(src); expect(r.notices.join('|')).toMatch(/tuple/); };
  it('a count mismatch is loud', () => LOUD("a, b, c = 1, 2\nprint(a)"));
  it('a list on the right is loud', () => LOUD("a, b = [1, 2]\nprint(a)"));
  it('a call on the right is loud', () => LOUD("def f():\n    return 1\na, b = f()\nprint(a)"));
  it('a starred target is loud', () => LOUD("a, *b = 1, 2, 3\nprint(a)"));
  it('a tuple on the left with brackets and a mismatch is loud, not silent', () => LOUD("l = [1, 2]\nl[0], l[1] = l[1]\nprint(l)"));
  it('a parenthesised target is left loud, not rewritten', () => LOUD("(a), b = 1, 2\nprint(a)"));
  it('a starred value is loud', () => LOUD("l = [1]\na, b = *l, 1\nprint(a)"));
  it('a chained assignment is loud', () => LOUD("a, b = c = 1, 2\nprint(a)"));
  it('a tuple of comparisons as a statement does not break the program', () => expect(run("a, b = 1, 2\na, b == 1, 2\nprint(a)").out).toEqual(['1']));
  it('a call with keyword arguments is not read as a tuple assignment', () => expect(run("def f(a, b):\n    return a - b\nf(a=1, b=2)\nprint(1)").notices.join('|')).not.toMatch(/tuple/));
  // statements after a semicolon on the same line (python3 values in the comments)
  it('a swap of elements then print on one line (python3: [2, 1])', () => OK("l = [1, 2]\nl[0], l[1] = l[1], l[0]; print(l)", ['[2, 1]']));
  it('a swap of names then print on one line (python3: 2 1)', () => OK("a, b = 1, 2\na, b = b, a; print(a, b)", ['2 1']));
  it('a plain tuple assignment then print on one line (python3: 1 2)', () => OK("a, b = 1, 2; print(a, b)", ['1 2']));
  it('the same inside an if block (python3: 1 2)', () => OK("if True:\n    a, b = 1, 2; print(a, b)", ['1 2']));
  it('a semicolon inside text is not a statement break (python3: x;y z)', () => OK("a, b = 'x;y', 'z'; print(a, b)", ['x;y z']));
  it('two tuple assignments on one line (python3: 2 then 1)', () => OK("a, b = 1, 2; a, b = b, a; print(a); print(b)", ['2', '1']));
  it('a line with a semicolon and no tuple assignment is left alone (python3: 1)', () => OK("x = 1; print(x)", ['1']));
});
