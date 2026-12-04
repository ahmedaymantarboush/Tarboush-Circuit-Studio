# MicroPython `for a, b in zip(...)`: plan (note only, no code)

Status: plan. Nothing here is built. Ledger row: fw-mpy-for-over-other-iterables-loud. Follows the enumerate work (landed 91d3cb60). CircuitPython is UNVERIFIED. Hardware, Windows, macOS and real Electron are UNVERIFIED.

## Current behaviour (measured)
Probe on develop 36f1f599 (no zip support; the same on 877b1d21), 49 programs on esp32-s3 and rp2040-pico (98 runs), expected output from python3 (3.10.12) running the same lines. To re-run: from the repo root on a tree without zip support, `python3 docs/notes/mpy-for-zip-probe.py` writes a throwaway src/__tests__/zzZipProbe.test.ts, then `npx vitest run src/__tests__/zzZipProbe.test.ts` writes /tmp/zipprobe.jsonl (one row per program and board: ok = output equals python3, notes = Sim notices); delete the test file afterwards. Re-run on 877b1d21 on 2026-12-04: 98 runs, 0 without a notice, 2 programs match python3 on both boards (after_loop_empty and eval_order), so 47 of 49 are wrong.
- The two boards gave the same output and the same notices on every program.
- Every run raised a Sim notice (0 silent). Most say "The call returned 0 and did nothing..."; a few say "a for loop over something other than range() or a plain list name is not modelled"; a dict name says "a dict or set literal ({...}) is not modelled".
- The printed values are wrong in 47 of 49 programs. Two match python only by accident: an empty-iterables loop that prints the untouched names, and an evaluation-order log test, which passes only because the loud fallback still evaluates zip's arguments (the notice still fires on both).
- Typical wrong result: `for x, y in zip([1,2,3],[10,20,30])` prints one line `0 0` where python prints three lines.

## Goal
Model exactly this shape and leave every other zip shape loud:
`for A, B in zip(P, Q):` and `for A, B, C in zip(P, Q, R):` (2 or 3 iterables, as many distinct plain names as iterables, parenthesis-free target list).
Each iterable P, Q, R is one of: a plain name, a list literal, a tuple literal. Same source rules as enumerate, reusing one shared helper rather than copying (the enumerate tests then guard the helper).

## What python does, and what the code must do
1. Evaluation order. Python evaluates the arguments left to right, each once, before the loop starts. The code emits one hidden assignment per iterable in that order, before the loop. Test: items with side effects inside the literals (`zip([f("a")], [f("b")])` logs a then b) and an earlier name read before a later literal rebinds it (`zip(a, [g()])` where g rebinds a: python loops over the OLD a). python3 prints `1 5` then `[8]`.
2. Names held, not re-read. Zip keeps the objects it was given. Rebinding `a = [9]` in the body does not move the loop. The hidden name keeps the object.
3. Live length. List iterators check the index against the current length at every step, so `append`, `pop`, `remove`, `clear` in the body change when the loop stops. The condition is read at each step as `i < len(P) and i < len(Q) [and i < len(R)]`, never cached.
4. Unequal lengths. Zip stops at the shortest of the live lengths (not the first, not the last, not the longest). Test short first, short second, short middle of three, an empty list in each position.
5. 2 versus 3 iterables. Both are separate tests, with the shortest in each position. 1 iterable (`for x in zip(xs)`, one-tuples) and 4 or more stay loud.
6. What each kind of name does at runtime (measured with enumerate, to be re-measured with zip): a list name works; a string name indexes characters; tuple, dict, set, range, bytes and generator names already raise their own notice when the variable is created, so they stay loud. A tuple LITERAL is read as a list of its items.
7. Targets. Python assigns the targets at each step and they keep their last values after the loop; on an empty loop they are not touched. Reassigning a target in the body does not affect the iteration (hidden counter). The targets must be distinct from each other (`for x, x in zip(...)` stays loud). A target may equal an iterable name (`for a, y in zip(a, b)`): the iterable is read first, and after the loop a holds the last item.
8. Nesting. Hidden names are unique per loop (same counter as enumerate), so nested zips over the same lists do not collide. Test nested zip over the same two lists.
9. Inside a def. Same as enumerate: `modAssigned` only at module level. Test a def.
10. Plain `break`, `continue`, a loop that ends on its own, all with the targets read after the loop.

## Shapes that stay loud (each with a python3 reference and a test that the notice fires on both boards)
- Tuple-unpacking shapes: `for (x, y) in zip(...)`, `for x, (y, z) in zip(...)`, `for x, *y in zip(...)`, a single target `for t in zip(...)`, and a count of targets that differs from the number of iterables (python raises ValueError; the converter cannot raise it, so it stays loud).
- `zip()` with no arguments, `strict=` or any keyword argument, 4 or more iterables, a call as an argument (`zip(f(), ...)`), `range(...)` as an argument, a comprehension, a generator, `sorted(...)`, `reversed(...)`, a zip held in a name, `list(zip(...))`, `dict(zip(...))`, `enumerate(zip(...))`, a string LITERAL argument.
- Of these, `zip(range(n), xs)` is probably the commonest real use. It is left for a second slice because it needs the range items computed (start, step, length) with their own int checks. Flagged so it is not forgotten.

## Tests
Same method as enumerate: one test file, src/__tests__/mpyForZip.test.ts, cases generated by a script that runs python3 on the same source and stores its output, on esp32-s3 and rp2040-pico. Red on develop first (all the modelled cases fail today). A defence layer is accepted only if some test needs it and nothing else: after the enumerate review, any static check or runtime guard without such a test is removed instead of kept.

## Mutants (each must go red; a survivor is reported, not hidden)
M1 index the name instead of the hidden copy (rebind case). M2 length from the first iterable only (second-short). M3 length from the last only or the longest (first-short, middle-short). M4 length read once before the loop (append and pop cases). M5 swap the evaluation order of the hidden assignments. M6 assign the targets in swapped order. M7 shared hidden names across nested loops. M8 drop the third iterable from the bound (three_unequal). M9 pre-assign the targets before the loop (empty loop). M10 accept equal targets. M11 drop the target-count check (2 iterables, 3 targets must stay loud). M12 accept a parenthesised target list silently.

## Steps
1. Red tests on develop (current behaviour above is the red).
2. Implement behind the shared source helper; no change to enumerate output.
3. Run src/__tests__/mpy* and the mutants; Security delta via main; then one full gate, land, then update the ledger row (zip fixed; list(range()), sorted and reversed still open; residual limits listed).

## Known limits to state in the ledger row now
- Zip over generators, ranges and call results stays loud (not wrong, not modelled).
- A list that is modified by a function the body calls is read live by the length check (matches python), but a name rebound inside a called function is not seen by the hidden copy (also matches python, since zip holds the object).
- Values and the 2 or 3 iterable limit are the only quantitative claims; the timing of the loop on the emulated board is not part of this.
