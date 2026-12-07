// MicroPython: reading a name that is only ever a def, on a line above that def, is a NameError in python3 - the def has not
// run yet - and printing that name is a read like any other. The printing note said "python3 prints <function ...>" for it,
// which is only true when the def is above the print. Now the read is refused the same way the forward call is refused, and
// the printing note keeps its claim only where the claim is true.
// Measured on a42f24bc, before this change: `print(g)` above `def g` prints 0 with two notices, one of which claims python3
// prints a function object, where python3 raises NameError and prints nothing. `print(g)` below the def is unchanged and is
// the pin that passes on both trees.
import { describe, expect, it } from 'vitest';
import { SimulationEngine } from '../simulation/simulationEngine';

function run(body: string) {
  const e = new SimulationEngine({ format: 'tarboush-project', version: 1, exportedAt: '', name: 'try', activeBoardId: 'b',
    boards: [{ id: 'b', boardKind: 'esp32-s3', x: 0, y: 0, activeFileGroupId: 'g', languageMode: 'micropython', serialBaudRate: 115200, libraries: [] }],
    fileGroups: { g: [{ name: 'main.py', content: `${body}\n` }] }, components: [], wires: [] } as any);
  for (let i = 0; i < 8; i++) e.step(20);
  const out = ((Object.values(e.getSerialLogs() as Record<string, string>)[0] ?? '').split(/\r?\n/)).filter((l) => l !== '');
  const text = (e.getProtocolEvents() as any[]).filter((x) => x.bus === 'Sim').map((x) => String(x.summary) + ' || ' + String(x.detail ?? '')).join('\n');
  return { out, text };
}

const NAME_ERROR = "NameError: name 'g' is not defined";
const PRINT_NOTE = 'printing a function object is not modelled; it prints 0, python3 prints <function ...>';

describe('a forward read of a def-only name is refused, as python3 refuses it', () => {
  it('printing the name above its def', () => {
    const r = run("print(g)\ndef g():\n    return 1\nprint('after')");
    // the shape pin first: python3's own traceback for the name it could not find
    expect(r.out).toContain('Traceback (most recent call last):');
    expect(r.out).toContain(NAME_ERROR);
    // and nothing python3 would not produce: no 0, no 'after', and no claim that python3 prints a function object
    expect(r.out).not.toContain('after');
    expect(r.text).not.toContain(PRINT_NOTE);
  });
  it('a bare read above its def is refused too', () => {
    const r = run("x = g\ndef g():\n    return 1\nprint('after')");
    expect(r.out).toContain(NAME_ERROR);
    expect(r.out).not.toContain('after');
  });
  it('printing the name below its def keeps the note, which is true there', () => {
    const r = run("def g():\n    return 1\nprint(g)");
    // python3 prints <function g at 0x...>; the simulator prints 0 and says so, which is the case the note describes
    expect(r.text).toContain(PRINT_NOTE);
    expect(r.out).toEqual(['0']);
  });
});
