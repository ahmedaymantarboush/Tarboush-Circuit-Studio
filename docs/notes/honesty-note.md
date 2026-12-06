# Five shapes of a check that cannot be trusted, and the one rule that finds them

Decision (2026-12-06): the failures this project keeps producing are recorded here as five shapes rather than as ledger
rows, because four of the five are not one component's defect but a way of producing a wrong answer that nothing
catches. Each shape carries the instance it was found in, with the commit and the ledger row that own it, so a reader
can check the claim against the tree rather than against this note. The ledger still owns each defect. This note owns
the shape. The one row that cites this note is `honesty-note-shapes-have-no-check`, which states what the note is not:
a mechanism.

Ordered widest first. The fifth comes first because the other four are all ways of producing a wrong answer, and the
fifth produces one without any component having decided anything.

## 5. A component that cannot honour its input and treats it as valid anyway

The silent zero-run, found on `f3fec387` on 2026-12-05. Four components each did exactly what it was written to do, and
the product's core promise failed in the quietest way available:

- `parseRawBinary` (`src/simulation/firmwareParsers.ts`, `export function` at `:287` in this tree and `:280` as found on
  `f3fec387`) set `baseAddress` to the default `0x10000` and returned one block,
  `blocks: [{ address: 0x10000, data: wholeFile }]`, while `entryPoint` came from the image header: `0x42000020` for the
  C3 app image. The parsed image claimed an entry point about 1.107 GB (`0x41FF0020`) away from every byte it held.
- `sanitizeFirmwareBlocks` (`src/simulation/esp32sim/engineSelect.ts`, `:205` as found; the coverage refusal it carries
  now is at `:225-240`) checked block shape, bounds, byte values and total size, and never checked that `entryPoint`
  falls inside a block. The image passed as safe.
- `GenericArmRiscvHexRunner`'s constructor (`src/simulation/mcuEmulators.ts`, class at `:469`, `pc` set at `:500`,
  unchanged in this tree) wrote the blocks into flash and then set `this.pc = firmware.entryPoint` for a non-ARM
  family. Nothing checked that `pc` landed on anything.
- The fallback is reachable in three places: `startup.ts:21` when the engine fails to start, and
  `engineSelect.ts:360` and `:364` in the supervised runner (`:341` and `:345` as found).

So: load a real ESP-IDF C3 image, have the engine fail to start or die mid-run, and the app hands the image to the
built-in executor, which starts the CPU at `0x42000020` where it wrote nothing, and executes zeros. No refusal, no
notice, no stop. The board looks like it is running. The ROM-missing path already did this properly
(`StoppedBoardRunner` with a loud notice), so the right answer was not new. It just was not applied here.

Closed in `69765e46`. `sanitizeFirmwareBlocks` refuses an image whose entry point no block covers, with its own reason
in the user's words, and `parseRawBinary` hands a segmented ESP-IDF image over as its segments at the load addresses the
table names, or as no blocks at all when the table runs past the end of the file. Pinned by
`src/__tests__/fallbackZeroRun.test.ts`, and each half was proved to fail without its fix. Ledger row
`fallback-runs-nothing-when-no-block-covers-the-entry-point`.

Stated limits, from that row: the segment table is bounds-checked but the image checksum and any appended SHA-256 are
not verified there; segments are placed at the load addresses the table names and no flash mapping is modelled; a merged
Xtensa flash image also starts with `0xE9` and a known chip id, so its blocks are the bootloader's own segments; and the
rule needs a numeric `entryPoint` or `baseAddress` to fire.

## 4. A test that skips when its subject is missing

`scripts/gate.mjs` sets `ESP32SIM_REQUIRED=1` before any step (line 20 in this tree; `:16` from `5a890013` on, and `:15`
in the tree the ledger row was written on) so that a missing engine fails a test file instead of skipping it. Twelve
engine-required test files gated themselves with a plain `describe.skip` and never read the flag - the twelve are the
ones the row lists, and `5a890013` is the commit that replaced them - so on a host whose engine install was missing or
stale the gate could report green while they never ran.

Observed 2026-12-04: a gate run on `fcb2c6ca` reported all four parts green with 60 unit-1 and 5 unit-2 skips, because
`desktop/vendor/esp32sim` carried 4 patches where that tree's pin wanted 6 (today's pin carries 10). The strongest claims
we make about this product were the ones with no machine behind them, and the ledger had a row that said so was
acceptable. A row that blesses a skip is a row that says a check need not run.

What is in the tree now: `src/__tests__/helpers/engineRequired.ts`, with `engineRequired.test.ts` pinning the exact list
of files that may skip and `engineRequiredRuntime.test.ts` hiding the engine at runtime and demanding each dependent file
go red. The two files allowed to skip each carry a reason and an open row of their own
(`gate-allowlist-debug-old-wasm-not-run`, `gate-allowlist-electron-fuses-real-binary-not-run`).

The rule here is read the thing before acting on a description of it. Told to reopen the row, I read the tree instead and
found the mechanism already there and already tested; what was wrong was the row's text, which read like open work on a
closed row. A closed row whose `nextStep` reads like a task sends the next reader after work already done. Corrected in
`62a2dfcf`.

## 3. A rule quietly excepted because the state made it inconvenient

The force-push, 2026-12-05. `p0/esp-sample-family-v2` (`186ed79d`) had been rebased onto `39371b6f`, the develop from
before the streaming landing, so a merge would have undone that landing and a fast-forward was impossible. I re-cut the
branch (`f3fec387`) and pushed it over v2 with a force.

The substance was harmless: `186ed79d` never landed, it was my own unlanded branch, and nothing anyone else built on was
rewritten. That is exactly how the exception gets made. The case looks harmless, the pressure to land is the pusher's
own, and the person deciding is the person who had just got the rebase wrong twice. The rule exists so that the decision
is not taken at speed by whoever is under pressure to land something. The rule is worth more than the convenience.

This instance is the one that cannot be checked from the tree: `186ed79d` is not an object in it, and a force-push leaves
no artifact behind. The merge-base output in the record is the only place it can be checked, and it is stated here
rather than left looking checkable.

The rule, restated: cut `p0/esp-sample-family-v3` and leave v2 pointing at the dead sha. A dead branch name costs
nothing and keeps the record honest.

Related, in the same hour: fetching fixed the export and not the rebase. I caught the stale local `develop` ref when
building the first bundle, fixed it by exporting `origin/develop`, and then rebased onto the local `develop` anyway.
These are the checks I run now, by hand, and nothing in the tree carries them: `git fetch origin`, rebase onto
`origin/develop`, `git merge-base --is-ancestor origin/develop HEAD`, `git rev-list --count origin/develop..HEAD` equal
to the branch's commit count, and `git diff --name-status origin/develop HEAD | grep '^D'`. A rebase that deletes files
which exist on develop is the rebase going the wrong way.

## 2. A value that is wrong and says nothing

Three instances, all the same shape: a number on screen or in a report that was not the number, with nothing saying so.

The stale local ref. My first bundle carried `develop` at `c9d7fde1` because the local `develop` ref had not moved after
two pushes. Nothing was wrong with the bundle's contents; it was a truthful export of a ref that was itself out of date.
A local ref is a cache of origin and it was believed because it looked like a ref. Rule: before any comparison against
origin, fetch first and compare against `origin/<branch>`, never the local branch. Same reason a gate is quoted against
a sha rather than a branch name.

The pacing readout (ledger `pacing-readout-one-verdict`). The toolbar said "running 1.00x" while the monitor's pin
latency row said the board was falling behind, because the toolbar used a 10 percent rate band and the panel a 1 percent
dropped share. At MAX_SPEED the panel reported a fault on a board running at 1.0x: "Simulated time is falling behind:
29994900 ms dropped since the worker started (100 percent of the time the engine asked for), running at 1.0x real time
since start." Both numbers were wrong and neither said so. Now one snapshot in, one state out, thresholds in
`src/simulation/pacing/verdict.ts` only. Not solved: the one real capture (1 vCPU Xeon Platinum 8375C @ 2.9 GHz,
2026-12-04) dropped 19 percent of simulated time, a single sample; the app now says that number and does not promise real
time on a host like it.

The reported clock (ledger `mcu-classic-ccount-timing-factor`). The UI read 240 MHz next to a 40 MHz core. Every delay
was correct: 200,000 CCOUNT took 5.000 ms of emulated time, measured at 5.000065 ms. The number on screen was wrong, and
a wrong number is a defect even when the behaviour under it is right.

## 1. A check that cannot tell whether it ran

The gate that never ran the engine's tests (ledger `gate-ran-no-engine-cargo-tests`). The local gate ran static checks
and the frontend unit tests, and never the engine's own Rust tests, so engine patches 0001 to 0004 merged on a gate that
did not run their tests. Patch 0004 left `sram_miss_dispatch_preserves_window_and_absent_faults` failing (`psram_tests.rs`
expected `Prohibited` where 0004 returns `Unmapped`) and develop was red on it from `9b241af4` until patch 0006 fixed the
test. QA reproduced it independently: esp32 lib 195 passed, 1 failed.

The gate that reads a number instead of running the thing (ledger `engine-gate-forged-cargo-undetectable`, and
`engine-gate-checkout-marker-and-canary-notes`). The engine part reads cargo's text, so a wrapper that prints the
expected number of "test result" lines, a plausible total and the exact canary lines passes. The floor, `minResultLines`
and the canaries catch removed, renamed, filtered and emptied tests. They do not catch a forged tool. Accepted risk,
2026-12-04: any check that reads the tool's own output can be forged by the same wrapper, and the only real fix is a
runner the person trusts and does not edit, which the project rules out for now. The limit is stated in
`docs/LOCAL-CI.md`.

The same shape one layer out, that same afternoon: the gate I started on `186ed79d` was green-or-red on a tree with no
external-path tests and no streaming UI tests, because the branch sat on the wrong base. Whatever it said, it said
nothing about the tree the work would live in. It was killed, and its partial results were not read as anything.

## The rule that found all five

Every one of these was found by someone checking a claim against the thing itself rather than against a summary of it.
The reviewer found the stale base from a merge-base, not from the gate. Main found the register map from the C3 TRM, not
from the engine, because the engine was the thing under suspicion and a reviewer agreeing with the engine proves
nothing. I found the stale ref from `origin`, not from the local branch. Those are three instances, all of them above,
and that move is the only reason any of them were caught.

So, as a working rule: when a claim matters, go to the thing that owns the fact, and quote the thing. A gate is proof the
tests pass, not proof the change is right. A comment can be wrong; a decoded address cannot. A local ref is not origin. A
row that says a gap is accepted does not make the check able to tell whether it ran.

Every instance above was found on Linux; Windows, macOS and real hardware remain UNVERIFIED for all of it.
