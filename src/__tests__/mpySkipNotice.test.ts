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
    const reason = String(panel[0].detail).replace(/\. The code is not wrong for real hardware\.$/, '');
    expect(skips[0]).toBe(`${SIM_SKIP_PREFIX} line 1: ${reason}`);
  });
});
