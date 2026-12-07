// MicroPython: a name that nothing assigned reads 0 with no notice; MicroPython raises NameError at the read.
// Expected behaviour below is from python3 running the same lines (each case records what python3 does).
import { describe, expect, it } from 'vitest';
import { SimulationEngine } from '../simulation/simulationEngine';

function run(body: string, boardKind: string) {
  const e = new SimulationEngine({ format: 'tarboush-project', version: 1, exportedAt: '', name: 't', activeBoardId: 'b',
    boards: [{ id: 'b', boardKind, x: 0, y: 0, activeFileGroupId: 'g', languageMode: 'micropython', serialBaudRate: 115200, libraries: [] }],
    fileGroups: { g: [{ name: 'main.py', content: `${body}\n` }] }, components: [], wires: [] } as any);
  for (let i = 0; i < 6; i++) e.step(20);
  const out = ((Object.values(e.getSerialLogs() as Record<string, string>)[0] ?? '').split(/\r?\n/)).filter((l) => l !== '');
  const notices = (e.getProtocolEvents() as any[]).filter((x) => x.bus === 'Sim').map((x) => String(x.detail ?? x.summary)).join('|');
  return { out, notices };
}
const BOARDS = ['esp32-s3', 'rp2040-pico'];

// python3: NameError: name 'nope' is not defined (the program stops at that line)
const LOUD: Record<string, string> = {
  plain: 'print(nope)',
  read_before_assign: 'print(nope)\nnope = 1',
  branch_not_taken: 'if False:\n    nope = 1\nprint(nope)',
  in_function_called: 'def f():\n    print(nope)\nf()',
  operator: 'nope = 1\nprint(nope + 1)\nprint(other + 1)',
  as_argument: 'print(nope, 2)',
  in_list: 'xs = [nope, 2]\nprint(len(xs))',
  as_range_stop: 'xs = [5, 6, 7]\nfor i, x in zip(range(nope), xs):\n    print(i, x)',
  // the same function, called before the assignment runs: python raises NameError
  function_before_assign: 'def f():\n    print(LIMIT)\nf()\nLIMIT = 4',
  // a module that was never imported is a NameError too, so the exemption is the import, not a module list
  module_not_imported: 'import math\nprint(sys)',
  // MicroPython's builtins page lists no vars, breakpoint or help, so reading one is a NameError there (python3 binds all three:
  // this expectation comes from the MicroPython docs, not from a python3 transcript)
  not_a_micropython_builtin: 'print(vars)',
  not_a_micropython_builtin_breakpoint: 'print(breakpoint)',
  not_a_micropython_builtin_help: 'print(help)',
  // a bare call of a C type keyword is a NameError in MicroPython: char and long are not MicroPython builtins
  call_of_char: 'char(65)',
  call_of_long: 'long(2)',
  // an aug assignment reads its target before it writes it, so python raises NameError at the read: the simulator used to do that
  // read silently and go on with 1
  aug_assignment: 'nope += 1',
  aug_assignment_then_print: 'nope += 1\nprint(nope)',
};

// python3: no error, so these must stay silent (the machine cases run on MicroPython, where machine exists; desktop python3 has no
// machine module, so there the assertion is that a read of an imported name is silent, which is the rule, not a transcript)
const SILENT: Record<string, string> = {
  after_assign: 'nope = 1\nprint(nope)',
  assigned_later_only_inside_function: 'def f():\n    print(nope)\nprint("ok")',
  builtin_and_module: 'import math\nprint(len([1, 2]))\nprint(int(math.pi))',
  // an import binds its names, so a read of one is not a NameError: the module, an alias, and a from-imported name
  imported_module: 'import math\nm = math\nprint("ok")',
  imported_alias: 'import time as t\nx = t\nprint("ok")',
  imported_from: 'from machine import Pin\nled = Pin\nprint("ok")',
  imported_from_called: 'from machine import Pin\np = Pin(2, Pin.OUT)\nprint("ok")',
  // python binds these itself
  // the documented MicroPython builtins that a hand list missed: compile and delattr are on the builtins page, so not a NameError
  builtin_documented: 'print(compile)\nprint(delattr)',
  // the interpreter binds __name__ in every module, so it is exempt even though the builtins page does not list it
  module_dunder: 'print(__name__)',
  // a star import binds names this converter cannot know, so the notice stays off rather than guess
  star_import: 'from machine import *\nprint(whatever)',
  // a lifted inner def is called through a local name, and the emitted program's wrapper header (void app_main(void)) reaches the
  // call branch as a call of void: neither may be reported as an undefined name
  bare_call_of_void_stays_silent_for_now: 'void(1)',
  // static is a storage class to the parser, so `static(1)` is read as a declaration and never reaches the call branch: silent for
  // a different reason, and the same ledger row records it
  bare_call_of_static_stays_silent_for_now: 'static(1)',
  inner_def_used_as_a_value: 'def f():\n    def g():\n        return 1\n    k = g\n    return k()\nprint(f())',
  // assigned at module level, read inside a function that runs after the assignment: python is fine
  function_after_assign: 'LIMIT = 4\ndef f():\n    print(LIMIT)\nf()',
  // the controls for the aug-assignment cases: a name that was assigned is not a NameError
  aug_assignment_control: 'n = 0\nn += 1\nprint(n)',
  // ++ is not MicroPython syntax and python3 rejects it with SyntaxError, so there is no python3 transcript for it. The simulator
  // accepts the C-like form and increments, and that leniency is recorded in the ledger row; this pins that a defined name stays
  // quiet, so the new notice reaches only the undefined read.
  postfix_increment_control: 'n = 0\nn++\nprint(n)',
};

describe('a read of a name nothing assigned is loud (python raises NameError)', () => {
  for (const [k, src] of Object.entries(LOUD)) {
    for (const b of BOARDS) it(`${k} on ${b}`, () => expect(run(src, b).notices, 'a notice, never a silent 0').not.toBe(''));
  }
});

// A postfix increment is not MicroPython syntax: python3 and MicroPython both reject `nope++` with SyntaxError, so no python3
// transcript exists for these two cases. The simulator accepts the C-like form, and the read it does on its target is the same read
// python would fail, so it gets the same undefined-name notice as any other read. What this does not do is notice the ++ syntax
// itself, which stays as it is and is recorded in the row.
describe('a postfix increment on a name nothing assigned says the name is not defined', () => {
  for (const [k, src] of Object.entries({ postfix_alone: 'nope++', postfix_then_print: 'nope++\nprint(nope)' })) {
    for (const b of BOARDS) it(`${k} on ${b}`, () => expect(run(src, b).notices, 'a notice, never a silent 1').toMatch(/the simulator's name table has no assignment for/));
  }
  // the value the simulator has always produced stays what it was: the notice is the whole change
  for (const b of BOARDS) it(`nope++ then print(nope) still prints 1 on ${b}`, () => {
    const r = run('nope++\nprint(nope)', b);
    expect(r.out).toEqual(['1']);
    expect(r.notices).toMatch(/the simulator's name table has no assignment for/);
  });
});

// The same distinction at a call site: `nope()` must say the name is undefined, not that the call is unmodelled. python raises
// NameError at the name. The controls are the three ways a call name can be bound, and none of them may claim to be undefined.
describe('a bare call of a name nothing bound says the name is undefined, not that the call is unmodelled', () => {
  for (const b of BOARDS) {
    it(`bare call on ${b}`, () => {
      const n = run('nope()', b).notices;
      expect(n, 'the undefined-name notice, which names the read').toMatch(/the simulator's name table has no assignment for/);
      expect(n, 'never the unmodelled-call notice').not.toMatch(/not implemented in the simulator/);
    });
    // a bound name keeps the unmodelled-call notice: silence here would hide a real simulator gap, and the undefined-name
    // notice would point at the program instead of at the missing feature
    it(`call of a builtin the simulator does not model on ${b}`, () => {
      const n = run('compile("1")', b).notices;
      expect(n).toMatch(/returned 0 and did nothing/);
      expect(n).not.toMatch(/the simulator's name table has no assignment for/);
    });
    it(`call of an imported name on ${b}`, () => {
      const n = run('from machine import freq\nfreq()', b).notices;
      expect(n).toMatch(/returned 0 and did nothing/);
      expect(n).not.toMatch(/the simulator's name table has no assignment for/);
    });
    it(`call of a defined function with the wrong argument count on ${b}`, () => {
      const n = run('def f(a):\n    return a\nf()', b).notices;
      expect(n).not.toMatch(/the simulator's name table has no assignment for/);
    });
  }
});

describe('a read of a name that is assigned, or that never runs, stays silent', () => {
  for (const [k, src] of Object.entries(SILENT)) {
    for (const b of BOARDS) it(`${k} on ${b}`, () => expect(run(src, b).notices).toBe(''));
  }
});

// A notice nobody can read is another kind of silent: a loop body reading an undefined name must not say it on every iteration.
// Counting events exactly would pin how the harness duplicates a notice, so this compares a single read against five reads.
describe('one notice per name per run, never one per read', () => {
  const count = (src: string, b: string) => run(src, b).notices.split('|').filter((x) => x !== '').length;
  for (const b of BOARDS) {
    it(`a loop body reading the same undefined name five times says it as often as one read does (${b})`, () => {
      const once = count('print(nope)', b);
      const five = count('for k in range(5):\n    print(nope, k)', b);
      expect(once).toBeGreaterThan(0);
      expect(five).toBe(once);
    });
    it(`an aug assignment and a later print of the same name say it once (${b})`, () => {
      const once = count('print(nope)', b);
      const aug = count('nope += 1\nprint(nope)', b);
      expect(aug).toBe(once);
    });
    it(`two different undefined names say it twice as often as one (${b})`, () => {
      const once = count('print(nope)', b);
      const two = count('print(alpha)\nprint(beta)', b);
      expect(two).toBe(2 * once);
    });
  }
});
