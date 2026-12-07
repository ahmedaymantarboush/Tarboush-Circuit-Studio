// MicroPython: a statement the transpiler cannot model is skipped, and the serial log says so in ONE line
// (`[SIM-SKIP] line N: ...`), so a skipped statement never reads as a hung board. The line is a notice, not board
// output: getSerialLogs() keeps only what the program printed, and getSerialDisplay() is what the serial panel shows.
// Windows, macOS and real hardware: UNVERIFIED.
import { describe, expect, it } from 'vitest';
import { SimulationEngine } from '../simulation/simulationEngine';
import { SIM_SKIP_PREFIX } from '../simulation/cPythonRuntime';

function run(body: string, languageMode = 'micropython') {
  const e = new SimulationEngine({ format: 'tarboush-project', version: 1, exportedAt: '', name: 't', activeBoardId: 'b',
    boards: [{ id: 'b', boardKind: 'esp32-s3', x: 0, y: 0, activeFileGroupId: 'g', languageMode, serialBaudRate: 115200, libraries: [] }],
    fileGroups: { g: [{ name: 'main.py', content: `${body}\n` }] }, components: [], wires: [] } as any);
  for (let i = 0; i < 6; i++) e.step(20);
  const lines = (s: string) => s.split(/\r?\n/).filter((l) => l !== '');
  const out = lines(Object.values(e.getSerialLogs() as Record<string, string>)[0] ?? '');
  const display = lines(Object.values(e.getSerialDisplay() as Record<string, string>)[0] ?? '');
  const skips = display.filter((l) => l.startsWith(SIM_SKIP_PREFIX));
  return { out, display, skips, e };
}

describe('a skipped statement prints one line into the serial log', () => {
  it('the prefix is distinct and greppable', () => {
    expect(SIM_SKIP_PREFIX).toBe('[SIM-SKIP]');
    expect(SIM_SKIP_PREFIX).toMatch(/^\[SIM-SKIP\]$/);
  });

  it('names what was skipped and where, one line per skipped statement, in program order', () => {
    const { display, skips } = run("print('a')\nz = [x for x in range(3)]\ndel zz\nprint('b')");
    expect(skips).toHaveLength(2);
    expect(skips[0]).toMatch(/^\[SIM-SKIP\] line 2: a comprehension or generator expression/);
    expect(skips[1]).toMatch(/^\[SIM-SKIP\] line 3: this del form is not modelled/);
    // the program's own lines are still there, around the notices, in order
    expect(display.filter((l) => !l.startsWith(SIM_SKIP_PREFIX))).toEqual(['a', 'b']);
    expect(display[0]).toBe('a');
    expect(display[display.length - 1]).toBe('b');
  });

  it('two statements with the same note on different lines are two skips, each named by its own line', () => {
    const { skips } = run("z = [x for x in range(3)]\nw = [y for y in range(3)]\nprint('end')");
    expect(skips).toHaveLength(2);
    expect(skips[0]).toMatch(/^\[SIM-SKIP\] line 1: a comprehension/);
    expect(skips[1]).toMatch(/^\[SIM-SKIP\] line 2: a comprehension/);
  });

  it('a skip inside a loop prints once, not once per execution', () => {
    const { skips, out } = run("for i in range(20):\n    z = [x for x in range(3)]\nprint('done')");
    expect(skips).toHaveLength(1);
    expect(skips[0]).toMatch(/^\[SIM-SKIP\] line 2: /);
    expect(out).toEqual(['done']); // the loop still ran to the end
  });

  it('the notice is NOT board output: getSerialLogs() carries only what the program printed', () => {
    const { out, e } = run("print('a')\nz = [x for x in range(3)]\nprint('b')");
    expect(out).toEqual(['a', 'b']);
    expect(Object.values(e.getSerialLogs() as Record<string, string>).join('')).not.toContain(SIM_SKIP_PREFIX);
  });

  it('a program that prints text shaped like a notice is its own output, and no notice line is added for it', () => {
    // The prefix alone cannot tell the two apart (a program may print anything); the channels are what separate them:
    // board output on getSerialLogs(), notices only on getSerialDisplay().
    const { out, display } = run(`print('${SIM_SKIP_PREFIX} line 2: a dict or set literal')`);
    expect(out).toEqual([`${SIM_SKIP_PREFIX} line 2: a dict or set literal`]); // board output, untouched
    expect(display).toEqual([`${SIM_SKIP_PREFIX} line 2: a dict or set literal`]); // exactly one line: nothing was skipped
  });

  it('a program with nothing unmodelled prints no notice at all', () => {
    const { skips, display } = run("print('ok')\nprint(1 + 2)");
    expect(skips).toEqual([]);
    expect(display).toEqual(['ok', '3']);
  });

  it('the Sim panel keeps its own notice for the same skip (the reason, without the prefix)', () => {
    const { e } = run('z = [x for x in range(3)]');
    const sim = (e.getProtocolEvents() as any[]).filter((x) => x.bus === 'Sim' && /comprehension/.test(String(x.detail)));
    expect(sim).toHaveLength(1);
    expect(String(sim[0].detail)).not.toContain(SIM_SKIP_PREFIX);
  });
});

describe('the line stamp goes into the transpiler\'s own notes and nowhere else', () => {
  // The stamp is added by rewriting the emitted C, so a pattern that is not anchored to a whole note line reaches into
  // program text: print('__note("hello")') used to print __note("hello", 1), i.e. the board's output changed because the
  // simulator looked for its own marker inside the user's string.
  it('a program string shaped like a note reaches the board unchanged', () => {
    const { out, display, skips } = run(`print('__note("hello")')`);
    expect(out).toEqual(['__note("hello")']);
    expect(display).toEqual(['__note("hello")']);
    expect(skips).toEqual([]);
  });

  it('a string shaped like a note inside a lambda body is not stamped either', () => {
    const { out, skips } = run(`g = lambda: '__note("hi")'\nprint(g())`);
    expect(out).toEqual(['__note("hi")']);
    expect(skips).toEqual([]);
  });

  it('a note the transpiler builds inside a generated line still names its source line', () => {
    const { skips } = run("def f():\n    n = 3\n    g = lambda: n\n    return g()\nprint(f())");
    expect(skips.some((s) => /^\[SIM-SKIP\] line 3: a lambda uses n/.test(s))).toBe(true);
  });

  it('a program line shaped like a notice, and a real skip on that line, are two lines in one run', () => {
    const notice = `${SIM_SKIP_PREFIX} line 2: a comprehension or generator expression ([x for x in ...]) is not modelled; its result is wrong`;
    const { out, display } = run(`print('${notice}')\nz = [x for x in range(3)]\nprint('end')`);
    expect(out).toEqual([notice, 'end']); // the program's own line, byte for byte, in board output
    expect(display).toEqual([notice, notice, 'end']); // printed, then the real notice, then printed: one run, two lines
  });

  it('the panel reason and the serial notice say the same thing, word for word', () => {
    const { skips, e } = run('z = [x for x in range(3)]');
    const panel = (e.getProtocolEvents() as any[]).filter((x) => x.bus === 'Sim' && /comprehension/.test(String(x.detail)));
    expect(panel).toHaveLength(1);
    const reason = String(panel[0].detail).replace(/\. The simulator could not run this part of the program, so the result may differ from python3\.$/, '');
    expect(skips[0]).toBe(`${SIM_SKIP_PREFIX} line 1: ${reason}`);
  });
});

describe('the line a note names', () => {
  // The stamp has to survive on every path that emits a note, including the generated lines that hold more than the note.
  // These pin the source line each note names, so a change to the stamping or to a generated line shows up here.
  it('a class special method is named by the line the method is on', () => {
    const { skips } = run("class A:\n    def __eq__(self, o):\n        return True\nprint('b')");
    expect(skips[0]).toMatch(/^\[SIM-SKIP\] line 2: the special method __eq__ of A /);
  });

  it('a class special method is still named by its own line when a blank line sits between the head and the method', () => {
    // The class note is pushed with its source line, and emit() would otherwise stamp it at the expanded index, which
    // equals the source line only when the class body has no blank or comment line. Line 3 is the method here.
    const { skips } = run("class A:\n\n    def __eq__(self, o):\n        return True\nprint('b')");
    expect(skips[0]).toMatch(/^\[SIM-SKIP\] line 3: the special method __eq__ of A /);
  });

  it('the same with a comment line between the head and the method', () => {
    const { skips } = run("class A:\n    # note\n    def __eq__(self, o):\n        return True\nprint('b')");
    expect(skips[0]).toMatch(/^\[SIM-SKIP\] line 3: the special method __eq__ of A /);
  });

  it('an inner def used as a value is named by the line the inner def is on', () => {
    const { skips } = run("def f():\n    def g(x=1):\n        return x + 1\n    h = g\n    return h(5)\nprint(f())");
    expect(skips[0]).toMatch(/^\[SIM-SKIP\] line 2: a def inside a def that is used as a value /);
  });

  it('a def two levels down is named by the line of the def that did not run, not the def around it', () => {
    const { skips } = run("def f(n):\n    def g(x):\n        def h(y):\n            return y + 1\n        return h(x)\n    return g(n)\nprint(f(1))");
    // Line 3 is def h(y):, the innermost def, which is two levels down from the outer def f. The note now spells that out
    // because "two levels down" reads as three defs to anyone counting nesting depth; the construct it names did not change.
    expect(skips[0]).toMatch(/^\[SIM-SKIP\] line 3: a def two levels down, that is a def inside a def inside a def,/);
  });

  it('the enumerate start note, which is generated inside an if, names the for line', () => {
    const { skips } = run("def f():\n    return 2.5\nfor i, x in enumerate([5, 6], f()):\n    print(i, x)\nprint('b')");
    expect(skips[0]).toMatch(/^\[SIM-SKIP\] line 3: enumerate\(\) was given a start that is not a whole number/);
  });
});
