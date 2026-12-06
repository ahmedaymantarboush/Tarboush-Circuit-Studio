# MicroPython skip notices in the serial log

Decision (2026-12-06): a statement the MicroPython transpiler cannot model is skipped and prints ONE line into the
serial log saying so, `[SIM-SKIP] line N: <what was skipped>`. Silence is the failure mode to avoid: a board that
quietly does nothing reads as a hung simulator. The line is the honest version of "this did not run".

Where the rule lives (two places, both in `src/simulation/cPythonRuntime.ts`):
- the transpiler stamps every `__note("...")` it emits with the source line it stands for: `stampNotes()` in `emit()`,
  and at the three sites that push a note directly (a class's special method, and the two nested-def shapes). Only a
  line whose whole code is one note call is stamped, because the emitted C still carries program text and a program
  string can read like a note: `print('__note("hello")')` must print `__note("hello")`, not `__note("hello", 1)`. The
  hoisted lambda line holds more than its note, so that note is stamped where it is built (`noteAt()`). A note the
  post-pass adds with no line to name (a def-local read at module level) stays unstamped.
  The explicit stamp at the class special-method site is load-bearing, not redundant: measured on 2026-12-06, with a blank
  line or a comment line between the class head and the method, removing it makes the notice report line 2 where the method
  is on line 3, because `emit()` then stamps at the expanded index. Two tests in `mpySkipNotice.test.ts` pin line 3 for
  those shapes and go red when the stamp is removed; do not "simplify" it away. The stamp itself predates this work, so the
  two tests are a guard for it, not a fix to it;
  the def-two-levels note names the innermost def, which is two levels down from the outer def, and its text spells that out
  ("a def two levels down, that is a def inside a def inside a def") because "two levels down" alone reads as three defs to
  anyone counting nesting depth. Measured on 2026-12-06 in def g(x): / def m(): / def h(y): the notice names line 3, which is
  h. The construct it names did not change; only the sentence did. The note fires only when the innermost def carries a
  parameter: a parameter on the outer or the middle def alone gives the right value with no note;
- the runtime prints the line: `skipNotice()`, called from the `__note` handler. It dedupes by line and text, so a skip
  inside a loop prints once and cannot flood the log or bury the real serial output, and it names what was skipped and
  where. `SIM_SKIP_PREFIX` (`[SIM-SKIP]`) is the greppable prefix.

The notice is NOT board output:
- it goes out on `onSerialNotice`, a separate callback from `onSerialOut`;
- `SimulationEngine.getSerialLogs()` keeps only what the program printed (tests and anything that reads the log as
  program output never see a notice);
- `SimulationEngine.getSerialDisplay()` is what the serial panel shows: board output with the notices in program order.

The Sim panel keeps its own notice for the same skip (`libcFail`, the reason without the prefix), so the reason is in
both places. The prefix alone cannot tell a notice from a program that prints the same text; the two channels are what
separate them.

Tests: `src/__tests__/mpySkipNotice.test.ts`. Windows, macOS and real hardware: UNVERIFIED.
