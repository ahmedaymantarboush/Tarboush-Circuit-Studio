# Ledger claim sweep: what the firmware rows claim against what the tree does

Measured on `76e5f5bae4999559b139d714172dd6dec7b9eb5c` (develop), branch
`p0/ledger-claim-sweep`. Nothing was fixed in this pass; this file is the
disagreement list.

## Method

Each row was read, then its claim was turned into the smallest program that
exercises it. Programs were run in a throwaway test that builds a
`SimulationEngine` for esp32-s3 with one `main.py`, steps it eight times at
20 ms, and reads `getSerialLogs().b` plus the `Sim` protocol events. Every
program below is printed with two `print` markers around the construct under
test, so a halt is visible as a missing tail. The reference is `python3`
(CPython 3.x) except where the row's claim is about MicroPython itself
(`machine`, `Pin`, `import`), and those are marked.

Counts, classes kept separate:

| class | rows |
|---|---|
| claims a notice, tree is silent | 1 |
| claims silence, tree is loud | 2 |
| claim stale (behaviour moved) | 9 |
| id or text disagrees with itself | 3 |
| not measurable as written | 4 |
| consistent with the claim | 27 |
| not firmware, no probe can settle | 27 |

### Standing rule: a fix carries a red proof

Every fix carries a red proof, recorded in the commit message or the pack: the
source change stashed, the new tests run against the parent, the number of
failures stated, and the same tests passing with the change in place. A test
that cannot fail on the parent is a weaker guarantee than it looks - the same
defect class as a vacuous check. This sweep found rows whose pin was written in
the same commit as the fix, so their pins could never have been red; where that
is true the row says so rather than implying a parent commit exists.

The rule has two kinds of test, and they owe different things. A test that comes
with a fix carries a stashed-source red count: the source change stashed, the
new tests failing, the number of failures stated. A test that pins behaviour
which was already correct is a regression pin: it can never be red on its
parent, and what it owes instead is a statement that it is a pin, the commit
where the behaviour actually moved, and the sentence "red only if this is later
broken". A reader then knows which guarantee they are looking at, and the two
are not confused for each other - the confusion that produced two rows in this
sweep whose pins could never have failed.

## 1. Ledger disagreements

### 1a. Claims a notice where the tree is silent

- `fw-mpy-nested-def-value-use-loud`. `def f(): def g(): return 5; h = g; return h()`
  then `print(f())`: prints 5, no notice. The row promises a notice.

### 1b. Claims silence where the tree is loud

- `fw-mpy-print-function-zero-loud`. `x = g; print(x)`, `print(g, 1)`,
  `print((g))`, `print (g)` each print 0 with one notice, "The program read g,
  which nothing assigned" - although a `def` assigned it. Loud, and the notice
  names a cause that is false.
- `fw-mpy-undefined-name-attribute-silent`. `print(undefinedname.y)`: 0 with
  one notice, "The program read undefinedname, which nothing assigned". The row
  says silent; it is loud, and the notice never mentions the attribute that
  actually failed.

### 1c. Stale claims (the behaviour moved; the row did not)

For each: what the row says, what the tree does now, and whether a test pins
the new behaviour. The sha that made each one stale has not been identified
yet; that attribution is the one open item in this file.

| row | row says | measured at 76e5f5ba | pinned |
|---|---|---|---|
| `fw-mpy-in-rhs-binary-silent` | list/text repetition in `in` is wrong | `1 in [0] * 3` is False, `0 in [0] * 3` True, `"b" in "ab" + "c"` True, silent and correct | list add and text add pinned in `mpyInArithmeticOperand.test.ts`; `'a' in 'abc' * 2` and `97 in b'ab' * 2` unpinned |
| `fw-mpy-in-test-range-operand-wrong-value` | right operand of `in` that is a range gives the wrong value | correct and silent | `mpyInRangeMembership.test.ts` |
| `fw-mpy-mixed-chain-in-operand-halts` | the chain halts | `print(1 in range(2) in [True])` runs and prints True (python3: False), silent | not pinned; reword to the split |
| `fw-mpy-while-in-set-literal-halts` | `while 1 in {1}:` halts | runs, prints a and b, no notice | `mpyWhileInOperand.test.ts` MODELLED table |
| `fw-mpy-ternary-in-arithmetic-gives-zero` | ternary inside brackets gives 0 | `[1 if a else 2]` is `[1]`, `l[0] = 5 if a else 6` is `[5, 0]`, both right, one false notice | not pinned |
| `fw-mpy-elif-runs-both-branches` | both branches run | runs a, y, b - correct | not pinned |
| `fw-mpy-math-module-unresolved-bare-inverted` | every `math.<name>` returns 0 behind the cannot-run notice | `import math` then `print(math.sqrt(4))` prints 2, no notice | not pinned |
| `fw-mpy-dict-literal-truncates-file` | statements after a dict literal never run, and nothing says so | `print('hi') / d = {1: 2} / print('bye')` prints hi and bye with a notice that the literal is not modelled and the statement was skipped | not pinned |
| `fw-mpy-min-max-of-two-text-silent` | `min("b", "a")` prints NaN, no notice | prints 97, no notice - still silent and still wrong (python3: a), but the value is the char-code path, not NaN | not pinned |

### 1d. id or text disagrees with itself

- `fw-mpy-in-rhs-call-silent`
- `fw-mpy-inner-def-value-in-print-if-for-silent`
- `fw-mpy-float-whole-number-silent`

## 2. Confirmed broken, row accurate, ordered by blast radius

These are defects the sweep confirmed by measurement. The row text matches the
tree, so the fix is code, not text.

Why this order and not the product-specific one first: rows 1 and 2 are what a
beginner hits in their first ten minutes - a docstring in a function, and any
earlier notice in the same program - so they cost the most trust per minute of
use. The `machine.Pin` family (row 3) is the more product-specific defect and
the reason a hardware simulator exists, and it sits just below them for that
reason, not because it is less wrong.

1. **`fw-mpy-fbglobal-note-scope`**. `x = 1e3` then `print(1 // 0)` then
   `print('after')` prints 0 and after and never raises; control with no note
   raises ZeroDivisionError and stops. One note anywhere in the program
   silences every later real error, and blames a cause that is not there. It
   does not just produce a wrong answer; it removes the user's ability to find
   out they have one.
2. **`fw-mpy-newline-inside-string-literal`**. `def f(): return """a<newline>b"""`
   then `print('MARK')` then `print(len(f()))` prints nothing at all, MARK never
   appears. At top level the same literal prints "a;" then "b". Docstrings are
   the first thing anyone writes.
3. **`fw-mpy-machine-pin-constants-read-zero`**, **`fw-mpy-misspelled-module-attribute-silent`**,
   **`fw-mpy-module-attribute-silent-fallback`**, **`fw-mpy-import-always-succeeds-silent`**
   (the last two measured against MicroPython, not CPython). `machine.Pin.OUT`
   reads 0 where MicroPython has 1, silently; `Pin.OUTT` reads 0 silently;
   `machine.freq()` reads 0 silently; `import nosuchmod` succeeds silently.
   This is a hardware simulator: these do not produce a wrong number, they
   produce a wrong circuit, in the core use case.
4. **`fw-mpy-undefined-name-attribute-silent`**, **`fw-mpy-bare-math-missing-arg-silent`**:
   silent where MicroPython raises. `print(isnan(), isinf(), isfinite())` prints
   `1 0 0` with no notice; `print(range())` prints 0 with a notice whose cause is
   wrong (see the inventory).
5. Wrong-value family: `fw-mpy-in-operand-not-taken` (the operators B found):
   `print(1 in (0, 1) * 2)` prints `1` where python3 prints True - loud, but the
   value is wrong and one of its three notices is "The call returned 0 and did
   nothing", which is false, since no call returned anything. Then
   `fw-mpy-bool-identity-and-members` (`1 is 1.0` is True),
   `fw-mpy-min-max-of-two-text-silent` (97, silent), `fw-mpy-adjacent-literal-concat`
   (`'''ab''' 'cd'` prints ab, `b'ab' b'cd'` prints b'ab' - the second literal is
   dropped), `fw-mpy-zip-range-modelled-limits` (residual limits only).
6. Reachable only through a nested def, a lambda or a decorator:
   `fw-mpy-unmodelled-expr-placeholder-value` (comprehension prints `[0]`, tuple
   prints `1`, function object prints `0`, each with a notice),
   `fw-mpy-classes-partial`, `fw-mpy-user-exception-classes-never-match`.

## 3. Not measurable as written

- `fw-mpy-inner-def-alias-parameter-returns-0` as written (the def is never
  called; with a call added it is consistent).
- `fw-mpy-iife-lambda`
- `fw-mpy-map-lambda-inner-def-value`
- `fw-mpy-range-float-return`

And one finding covering all 27 non-firmware rows (simulation 11, mcu-emulation
8, tooling 2, ui 2, desktop-security, ir-receiver, packaging, canvas): no
MicroPython probe can settle them. They need their own probes in their own
areas.

## 4. False-cause notices measured in this sweep

The rule: a notice may report what the simulator did, and may say the result
may differ from python3, but it may only name a cause the emitting site has
actually checked. Each of these names a cause that is false for the program
that produced it.

1. `print(g)` where a def assigned g: "The program read g, which nothing
   assigned".
2. `print(range())`: "The call returned 0 and did nothing" - no call returned
   anything; the arguments were wrong.
3. `print(undefinedname.y)`: names the name, never the attribute.
4. `n.bit_length()`: reported as a list method; it is an int method.
5. `n.real`: reported as reading an attribute of a list.
6. `1 // 0` after any earlier note: "the simulator could not compute a value
   this statement uses" - the statement uses nothing of the kind
   (`fw-mpy-fbglobal-note-scope`).
7. A `@property` class: "the decorated function runs undecorated", when the
   same run drops the class.
8. `class E(Exception): def __init__...`: "exceptions must derive from
   BaseException was not raised" - E does derive from Exception.
9. The same program: "The program read E, which nothing assigned" - the class
   statement assigned it.
10. `for c in b'ab'`: "The program read c, which nothing assigned, so
    MicroPython raises NameError" - MicroPython runs that loop and raises
    nothing.
11. `[x for x in [1, 2]]`: a second notice says x was read without being
    assigned, on top of the comprehension notice that already explains the skip.

## 5. Rows that need care, not deletion

- `fw-mpy-c-math-duplicate-case-silent-shadow`: right in spirit, wrong in the
  value it predicts for a no-argument call, and the fix must delete the second
  (dead) set of case clauses, never the first.
- `fw-mpy-min-max-of-two-text-silent`: still silent and still wrong, but the
  value is 97, not NaN. Reword to measured behaviour; do not close.

## 6. Scope of the ledger-only commit

Counts move from 210 entries / 136 open / 56 closed / 18 mitigated to
211 entries / 133 open / 60 closed / 18 mitigated: 136 - 4 + 1 = 133 open,
56 + 4 = 60 closed, 210 + 1 = 211 entries, mitigated untouched at 18.

### Rows it closes (4)

| row | pin | behaviour moved in |
|---|---|---|
| `fw-mpy-in-test-range-operand-wrong-value` | `2ab252b8`, `src/__tests__/mpyInRangeMembership.test.ts` | the same commit - the pin and the fix landed together, so the pin could never be red on its parent; the close text says so |
| `fw-mpy-while-in-set-literal-halts` | `6ec5b7cf`, `src/__tests__/mpyWhileInOperand.test.ts` | `851653ed` (source only) |
| `fw-mpy-in-rhs-binary-silent` | `9d40c5fb` (the same commit as its fix) and `60f65647` for the text/bytes repetition forms | `9d40c5fb` |
| `fw-mpy-inner-def-value-in-print-if-for-silent` | `src/__tests__/mpyInnerDefValue.test.ts`: stored and never called, `if g:` taken, a name the outer body rebinds, a sibling's own local | `ad88a6b7` (the lift, carrying its own test cases in the same commit), extended by `b302a55c` and `9b527497`, each also test-and-source in one commit |

### Rows it rewords to measured behaviour (6)

- `fw-mpy-mixed-chain-in-operand-halts` -> split: the halt half is stale (the
  chain runs), the tail case `print(1 in range(2) in [True])` prints True where
  python3 prints False, silently.
- `fw-mpy-ternary-in-arithmetic-gives-zero` -> both measured forms are right now
  (`[1 if a else 2]` is `[1]`, `l[0] = 5 if a else 6` is `[5, 0]`), and the
  notice that fires is false.
- `fw-mpy-elif-runs-both-branches` -> runs a, y, b, correct; the claim is stale.
- `fw-mpy-math-module-unresolved-bare-inverted` -> `math.sqrt(4)` prints 2,
  silent; the inversion is gone for that call.
- `fw-mpy-dict-literal-truncates-file` -> no truncation, and a notice fires
  saying the literal is not modelled and the statement was skipped.
- `fw-mpy-min-max-of-two-text-silent` -> still silent and still wrong, but the
  value is 97, not NaN.

### id/text rows (2 left after the close) and what they become

- `fw-mpy-in-rhs-call-silent`: the id says silent, the text says the value is
  still wrong but loud (a notice names the `.format()` call). Keep the id,
  rewrite the opening to "loud but wrong", leave it open - a value defect, not
  a silence defect.
- `fw-mpy-float-whole-number-silent`: the text already carves out `//` and `%`
  as noted. Keep the id, rewrite the opening to "silent except where a float
  literal meets `/ // %` in one expression, which is noted".

### Row it adds (1), verbatim from B, measured at 76e5f5ba

`fw-mpy-list-repeat-attribute-count`, placed as `entries[0]`, above
`fw-mpy-inner-def-alias-parameter-returns-0` (newest-first within the firmware
block). Loud, wrong value, wrong cause. The silent state it was first filed
against exists only at `3c1a274a`, where a list-repetition guard made the
bit_length shape silent; that guard was reverted in `76e5f5ba`, so the row's
substance is unchanged and the silence is history, not current behaviour.

It names four notice strings. Two are already section 4's instances 4 and 5;
the two that are new join the inventory as instances 12 and 13:

12. `len([0] * n.bit_length())`: "only lists and strings are supported; 0 was
    returned" - the count is an int attribute access, and nothing at the site
    checked what kind of object it was.
13. `len([0] * s.count('a'))`: "the list would be longer than 10000 items, which
    the simulator does not hold" - on a list that would hold one item.

### Order of work

The commit runs only after B passes the landed tree, with
`node scripts/check-ledgers.mjs` green, entries written with
`json.dump(indent=2, ensure_ascii=False)` and a trailing newline, no duplicate
ids or urls, and the counts arithmetic quoted in the commit message.

## 7. False-notice audit (the slice's table)

Rule: a notice may report what the simulator did, and may say the result may
differ from python3, but it may only name a cause the emitting site has
actually checked.

### There are two notice channels, not one

The inventory that started this slice covered `__note(` only. That is the
transpiler channel: 37 call sites, 35 unique literals, 4 of them the helper's
own definition, so 31 real notices, emitted into the generated C. The second
channel is `libcFail(` in the runtime: 188 call sites and 170 unique messages,
every one of which has "The code is not wrong for real hardware." appended by
the wrapper at line 8632 (plus a second copy at 8938). So the audit surface is
201 distinct messages, not 31, and any claim about "the notices" that counts
only `__note` is wrong by a factor of six.

Two walls for anyone re-running the extraction: the `__note(` literals span
lines, so a line grep sees fragments; and the call is `__note(`, not `note(`,
so a `\bnote\(` pattern matches zero sites because `_` is a word character. A
coverage check written that way reports zero and looks clean.

### The table, ordered by how often the notice fires in ordinary code

Verdicts: accurate, false, unverifiable from the site. "Fires in" says what
ordinary construct reaches it, which is what sets the order.

| # | notice (abbreviated) | site | cause checked? | verdict | fires in |
|---|---|---|---|---|---|
| 1 | "The code is not wrong for real hardware." (appended to every `libcFail`) | 8632 wrapper | no - the wrapper cannot know whether the program is valid MicroPython | false whenever the program is valid and the simulator failed (instances 4, 5, 12, 13, and `print(range())`) | every runtime notice, so the most-fired string in the product |
| 2 | "The program read X, which nothing assigned, so MicroPython raises NameError at that read" | 6345 | no - it does not check whether a def, a class statement or a lift assigned the name | false (`print(g)` with a def above it; `print(E)` after a class statement) | every name the lift or a dropped class leaves behind, so common in class and nested-def code |
| 3 | "a comprehension or generator expression ([x for x in ...]) is not modelled; its result is wrong" | 3450 | yes - `for` outside strings, not in a `for` statement; a comment holding "for" does not fire (measured) | accurate | every comprehension |
| 4 | "printing a function object is not modelled; it prints 0" | 3691 | yes - the name must be in `fnOnly` | accurate | every `print(f)` of a def or lambda |
| 5 | "a dict or set literal ({...}) is not modelled; the whole line was skipped / the statement was skipped" | 3418 | yes - it computes which of the two from the code | accurate | every dict or set literal |
| 6 | "a tuple (a, b = ...) is not modelled; its values are wrong" | 3444 | yes - by pattern on the line | accurate | tuple assignments, returns and parenthesised tuples |
| 7 | "an in test with this operand form ... is not modelled; its value is wrong" | 3360/3361 | yes - the operand form | accurate | every unmodelled `in` operand |
| 8 | "The call returned 0 and did nothing. The code is not wrong for real hardware..." | 8938 | no - it reports a call that never happened | false on `print(range())`, where the arguments were wrong and nothing was called | any call the runtime cannot resolve |
| 9 | "list.bit_length() with these arguments is not modelled; the list was not changed" | runtime repetition path | no - it assumes the receiver is a list | false: `bit_length()` is an int method and the list was not what failed | repetition with an attribute count |
| 10 | "reading the attribute real of a list is not modelled" | 7162 | checks the kind, and gets it wrong | false: the object is an int | any attribute read on a value the model mis-kinds |
| 11 | "only lists and strings are supported; 0 was returned" | 8053 | yes - it checks the argument kind | accurate about what it saw, but it is the second notice on a program whose first cause was upstream | `len()` of a non-list |
| 12 | "the list would be longer than 10000 items, which the simulator does not hold" | 6997 | no - the length is not what made the value wrong | false on a list that would hold one item | repetition with a computed count |
| 13 | "the simulator could not compute a value this statement uses, and that value may be what failed here" | 5859 | no - `fbGlobal` is set by any note anywhere in the run | false on a bare `1 // 0` after an unrelated note (`fw-mpy-fbglobal-note-scope`) | every error after any earlier note, so the whole run |
| 14 | "a decorator is not modelled; the decorated function runs undecorated" | 3177 | checks only that the line starts with `@` | false when the class around it is dropped in the same run | every decorator |
| 15 | "exceptions must derive from BaseException" | 6083 | checks the raised value's kind, not why it is that kind | false on a class that does derive, when the class statement was dropped | every raise of a class the transpiler dropped |

Rows 1, 2, 8, 9, 10, 12, 13, 14 and 15 are the ones where the cause is not
checked. Rows 3, 4, 5, 6, 7 and 11 are accurate. Nothing in the table is
"unverifiable from the site" yet; that verdict is kept for the wider sweep of
the remaining 186 `libcFail` messages, where most sites record no more than the
message itself.

### What the ordering says

The three highest-frequency notices in the table (1, 2 and 13) are all
program-wide or run-wide claims, and all three are false in ordinary programs:
the blanket hardware sentence on every runtime notice, the unassigned-name
notice on names a def or class assigned, and the fbGlobal sentence on any error
after any earlier note. That is the priority order for the fix, and it is the
same order as the confirmed-broken list in section 2 - the two lists agree
because the blast radius of a false cause is how often it fires.
