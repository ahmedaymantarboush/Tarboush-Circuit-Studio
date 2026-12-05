// MicroPython: `from math import pi` binds pi, and a parameter named pi only shadows it inside that function. The simulator gives the constant
// up for the whole file when anything binds the name - a def or lambda parameter, a function, a class (a file-wide skip, chosen so a user
// variable is never turned into a constant) - which used to happen with no notice at all: `f = lambda v, pi=pi: v + pi` printed 1 where
// MicroPython prints 4.14. It is now named once per file, with what binds the name.
// Values are the constants of py/modmath.c (master, read 2026-12-05; the v1.30.0-preview tag itself was not read). Not run on the unix port or a board.
import { describe, expect, it } from 'vitest';
import { SimulationEngine } from '../simulation/simulationEngine';

function run(src: string) {
  const e = new SimulationEngine({ format: 'tarboush-project', version: 1, exportedAt: '', name: 'clo', activeBoardId: 'b',
    boards: [{ id: 'b', boardKind: 'esp32-s3', x: 0, y: 0, activeFileGroupId: 'g', languageMode: 'micropython', serialBaudRate: 115200, libraries: [] }],
    fileGroups: { g: [{ name: 'main.py', content: `${src}\n` }] }, components: [], wires: [] } as any);
  for (let i = 0; i < 4; i++) e.step(20);
  const out = ((Object.values(e.getSerialLogs() as Record<string, string>)[0] ?? '').split(/\r?\n/)).filter((l) => l !== '');
  const notices = (e.getProtocolEvents() as any[]).filter((x) => x.bus === 'Sim').map((x) => String(x.summary) + ' ' + String(x.detail ?? ''));
  return { out, notices, hidden: notices.filter((x) => x.includes('hides the constant')) };
}

describe('a parameter that hides an imported math constant', () => {
  it('a lambda parameter says so once, and the file still reads the name as before', () => {
    const r = run('from math import pi\nf = lambda v, pi=pi: v + pi\nprint(f(1))');
    expect(r.out).toEqual(['1']);
    expect(r.hidden.length).toBe(1);
    expect(r.hidden[0]).toContain('a parameter named pi hides the constant from');
    expect(r.hidden[0]).toContain('pi reads 0 where MicroPython reads 3.141592653589793');
  });
  it('a def parameter says so too', () => {
    const r = run('from math import e\ndef g(e):\n    return e\nprint(g(2))');
    expect(r.out).toEqual(['2']);
    expect(r.hidden.length).toBe(1);
    expect(r.hidden[0]).toContain('a parameter named e');
  });
  it('an aliased import names the alias it gives up', () => {
    const r = run('from math import pi as p\nf = lambda p: p * 2\nprint(f(3))');
    expect(r.out).toEqual(['6']);
    expect(r.hidden.length).toBe(1);
    expect(r.hidden[0]).toContain('a parameter named p hides the constant');
  });
  it('a function named pi says so too', () => {
    const r = run('from math import pi\ndef pi():\n    return 1\nprint(pi())');
    expect(r.out).toEqual(['1']);
    expect(r.hidden.length).toBe(1);
    expect(r.hidden[0]).toContain('a function named pi hides the constant from');
  });
  it('a function named e says so too', () => {
    const r = run('from math import e\ndef e():\n    return 2\nprint(e())');
    expect(r.out).toEqual(['2']);
    expect(r.hidden.length).toBe(1);
    expect(r.hidden[0]).toContain('a function named e hides the constant from');
  });
  // printing a class object itself is a separate gap ([object Object] with no notice, the same without any math import), so only the note
  // and the fact that the name no longer reads as the constant are pinned here
  it('a class named pi says so too', () => {
    const r = run('from math import pi\nclass pi:\n    pass\nprint(pi)');
    expect(r.hidden.length).toBe(1);
    expect(r.hidden[0]).toContain('a class named pi hides the constant from');
    expect(r.out).not.toContain('3.141592653589793');
  });
  it('two hidden constants make one notice, not two', () => {
    const r = run('from math import pi, e\nf = lambda pi, e: pi + e\nprint(f(1, 2))');
    expect(r.out).toEqual(['3']);
    expect(r.hidden.length).toBe(1);
    expect(r.hidden[0]).toContain('a parameter named pi');
    expect(r.hidden[0]).toContain('a parameter named e');
  });
  it('nothing is said when no parameter carries the name', () => {
    const r = run('from math import pi\nf = lambda v: v * 2\nprint(f(3))\nprint(pi)');
    expect(r.hidden).toEqual([]);
    expect(r.out).toEqual(['6', '3.141592653589793']);
  });
  // the constant is given up for an assignment and for a module alias too, and those are not announced: an assignment is the program saying
  // what it means, and the module alias form keeps its own path
  it('an assignment or a module alias is not announced', () => {
    expect(run('from math import pi\npi = 3\nprint(pi)').hidden).toEqual([]);
    expect(run('import math as m\nprint(m.pi)').hidden).toEqual([]);
  });
});
