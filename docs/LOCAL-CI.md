# Local CI: run every gate on your own machine

There are no GitHub Actions in this repo. The same checks run locally with one command.

## One-time setup (macOS and Windows)

1. Install Node.js 22 LTS (https://nodejs.org). Check with `node -v`.
2. In the repo folder: `npm ci` (installs exactly what package-lock.json says).

macOS: use Terminal. Windows: use PowerShell or Git Bash. Commands are identical.

## A ledger row's wording is pinned by tests

`docs/ledgers/known-gaps.json` is read by tests: a row's status, phrases in its summary and its evidence path are asserted under
`src/__tests__`. Before landing a commit that touches that file, run `node scripts/check-ledgers.mjs` and every test file that names
the row ids you changed (`grep -rl <row-id> src/__tests__`). A ledger rewrite that landed on a static-only stamp took unit-2 red on
2026-12-04, because `sdkPsramClaim.test.ts` still asserted a phrase the rewrite had replaced.

## The gate needs the engine, Chrome and the toolchain

`npm run gate` sets `ESP32SIM_REQUIRED=1`. Every engine-required test file then FAILS, instead of skipping, when something it needs
is missing: a skipped test still counts as passed, which is how a gate reported green on 2026-12-04 with the engine tests skipped
(ledger `gate-quiet-skips-ignore-esp32sim-required`). Those files gate themselves through `describeEngine()` / `requireEngine()` in
`src/__tests__/helpers/engineRequired.ts`, and the only two that may skip under the gate are on the allowlist in that file, each with
its reason (`esp32simDebugOldWasm` needs a kept older engine module, `electronFuses` needs the installed desktop dependencies); a test
fails if an entry loses its reason or its dependency turns up. Do not add a skip to make the gate pass: install what is missing.
Copy-paste, from the repo folder:

```
npm run esp32sim:fetch               # builds and installs the pinned engine into desktop/vendor/esp32sim (needs git and rustup with wasm32-unknown-unknown)
node scripts/xtensa-toolchain.mjs    # downloads and verifies the Xtensa toolchain into ~/.cache/tars-toolchain
```

**The gate needs a Rust toolchain on every machine that runs it.** `npm run esp32sim:fetch` builds the pinned engine from its pinned source and
patches (cargo, the `wasm32-unknown-unknown` target, git). A box without them cannot get a green gate; install rustup first
(`rustup target add wasm32-unknown-unknown`). The engine is not committed to this repo (a standing rule), so there is no prebuilt copy to
download. `cargo` must be on `PATH` when the gate runs: rustup installs it in `~/.cargo/bin`, which a non-login shell, a script or a service does not have
on `PATH`, and the engine part then fails with "cargo is not on PATH" even though it is installed (run `export PATH="$HOME/.cargo/bin:$PATH"` first; the
error names the folder when it finds cargo there). The build is deterministic from the pin, so two machines produce the same engine. The tradeoff row is
`gate-needs-rust-toolchain-for-engine` in docs/ledgers/known-gaps.json.

Chrome: install Google Chrome or Chromium (the tests look for /usr/bin/google-chrome, /usr/bin/chromium or /usr/bin/chromium-browser).
Only a Linux run of this has been verified. A normal local test run (`npm run test:unit`, no `ESP32SIM_REQUIRED`) still skips the
engine-required files without the engine, and says so with the reason.

The unit parts do not read `ESP32SIM_DIR` from your shell. Before they run, the gate builds `.cache/esp32sim-fixture` out of what
`npm run esp32sim:fetch` installed (`desktop/vendor/esp32sim` and the `.cache/esp32sim-src` checkout it built from) and exports it as
`ESP32SIM_DIR`, with `XTENSA_CACHE_DIR` resolved to the installed toolchain. The gate downloads nothing itself. If a piece is missing,
or the install is not the pinned one, the gate stops with exit 2 and names the piece and the command that installs it
(`node scripts/esp32sim-fixture.mjs --check` reports the same thing without writing).

## Before every commit or PR

```
npm run gate
```

`npm run gate` is the one command for CI and for a person with a normal terminal. On a machine or tool with a 2-minute limit, run the parts one at a time instead (together the four cover every step exactly once; static, unit-1 and unit-2 are meant to fit the limit, the engine part is not on a cold build):

```
npm run gate:static    typecheck, lint, ledgers, known-gaps, parts, golden circuits, build
npm run gate:unit-1    first half of the unit tests
npm run gate:unit-2    second half of the unit tests
npm run gate:engine    the engine's own Rust tests (cargo test), one step per crate: esp-periph, esp32s3, esp32c3, esp32
```

The engine part covers the four named crates only (esp-periph, esp32s3, esp32c3, esp32), not the whole engine workspace. It counts the tests cargo reports and fails on zero, on no result line, on a failure, on a count below a per-crate floor, on fewer "test result" lines than a per-crate minimum (one line per test binary, so a run that dropped whole binaries is caught even when the total looks right), or when a named canary test is missing from the output (a wrapper that prints plausible totals and the exact canary lines would still pass: the gate cannot re-run the tests without the tool, so this catches removed, renamed and emptied tests, not a forged cargo; floors and canaries: `engines/esp32sim/gate-canaries.json`). It runs on the pinned engine commit with every patch in `engines/esp32sim/pin.json` applied, in a temporary checkout; it fails (never skips) when cargo or the engine checkout is missing. The first build of each crate is slow and is cached in `.cache/engine-test-target`.

What the engine part's checkout protection covers, and what it does not (Security's scope, 2026-12-03):

1. The ownership and mode check closes the hole against a different local user. A same-user or root attacker is out of scope: the recorded fingerprint attests itself, so anyone who can write both the checkout and the marker as the owner can make a forged checkout look reusable. Read the protection as "not tampered with by someone else", never as "a forged checkout is impossible".
2. Only the base directory, the checkout directory and the marker file are checked for owner and mode, not the files inside. A group-writable subdirectory that holds only git-ignored files is invisible to the fingerprint and the checkout is reused.
3. `.cache/engine-test-target` holds the test binaries the gate actually runs, and it is not ownership-checked (it was not before the checkout change either). It is the directory that runs code, so on a shared machine keep `.cache` private to the user running the gate.
4. On Windows the owner check is skipped when `process.getuid` does not exist, and the mode check there is weak. Treat the protection as not applying on Windows until it is checked on Windows.

A part prints `GATE PART PASSED: <part>`. Only the full `npm run gate` prints `GATE PASSED`. Land only when all four parts (or the full gate) are green on the same commit.

How the two unit shards are cut, and why their counts move. `--shard=i/2` does not take the first half and the second half of a sorted list. `BaseSequencer.shard` in vitest hashes each test file's path with sha1, sorts by that hash, then slices ranges of `ceil(files / 2)` (read in the installed vitest, `node_modules/vitest/dist/chunks/RandomSequencer.*.js`). Adding one test file changes the shard size and moves every boundary, so a file that ran in unit-2 can run in unit-1 at the next head, and a part's count can move by more than the tests the change adds. Read a per-part count as "this head, this file set", never as a running total: compare a part against the same part at the base commit, and when the two differ by more than the change adds, find which file crossed before writing any sentence about why.

One gate per tree: `scripts/gate.mjs` takes `.cache/gate.lock` before it reads the tree and refuses to start (exit 4, naming the pid that holds it) while another gate holds it, because two gates on one checkout share the working tree and the test run and a red from that is not readable as code. The lock records the holder's pid with that process's start time and the boot it was written in, and counts as live only when all three still match, so a lock from an earlier boot, or a pid that now belongs to another process, is taken over and named rather than honoured. Removal of a stale lock happens only while holding `.cache/gate.lock.steal`, so two gates that find the same stale lock cannot both delete and both run. What it does not cover: where `/proc` does not exist (macOS, Windows) the start time and boot id are unavailable and the check falls back to pid-alive, so a reused pid is not caught there; and a gate killed with SIGKILL cannot release its lock, which is why the takeover path exists rather than a lock that blocks the tree forever.

The full gate runs, in order, and stops at the first failure:

| Step | What it checks | Command alone |
|---|---|---|
| typecheck | TypeScript has zero errors | `npx tsc -b` |
| lint | no secrets, merge markers, `.only` in tests, `debugger`, AGPL project names in source | `npm run lint` |
| ledgers | every image and dependency is in docs/ledgers, validation cards are complete, no copyleft code | `npm run check:ledgers` |
| unit tests | all tests except golden circuits | `npm run test:unit` |
| golden circuits | closed-form physics checks on the solver | `npm run test:golden` |
| build | production web bundle builds | `npx vite build` |

Coverage report (local, not part of the gate): `npm run coverage:sim` prints a table and writes an HTML report to `coverage/index.html` (git-ignored). It covers `src/simulation` only.

Quick loop while coding: `npm run gate -- --fast` (skips the build).

## Reading golden-circuit results

Tests marked `it.fails` are known solver bugs. They pass the gate while the bug exists. When a fix makes one succeed, vitest reports it as failing; change `it.fails` to `it` in the same commit. That is how the list of known gaps shrinks.

## Native builds (not part of the gate)

- Web bundle: `npm run build:web`
- Desktop app: `npm run dist:mac` on a Mac, `npm run dist:win` on Windows, `npm run dist:linux` on Linux. Cross-building usually fails; build on the target OS.
- Android / iOS (Capacitor): `npm run dist:android` needs Android Studio and a JDK; `npm run dist:ios` needs a Mac with Xcode.
These are slow and need toolchains, so they are run by hand before a release, not on every commit.

## Rules of the road

- Never push to `main`. Open PRs into `integration/phase0`.
- A PR needs a green `npm run gate` pasted in the description and an independent reviewer.
- Adding an image or a dependency means updating docs/ledgers in the same commit.

## Turning on GitHub Actions later (your call)

A ready workflow is kept disabled at `docs/ci/workflow.yml.example`. To enable it:

```
mkdir -p .github/workflows
git mv docs/ci/workflow.yml.example .github/workflows/gate.yml
git commit -m "Enable CI" && git push
```

It runs the same `npm run gate`. To disable again, move the file back out of `.github/workflows`.

## ngspice cross-check (item H)

`scripts/ngspice-crosscheck.mjs` validates the solver's physics against real
ngspice locally. It needs `ngspice` on PATH:

- macOS: `brew install ngspice`
- Debian/Ubuntu: `apt install ngspice`
- Windows/others: <https://ngspice.sourceforge.io/download.html>

**It fails loudly when ngspice is missing.** A skipped cross-check is a failed
cross-check; the script exits 1 with install instructions and never passes
silently.

Each case mirrors a golden vitest (diode drop, LED current, NPN switch, RC and
RL steps, zener clamp). Expected values are closed-form physics, not simulator
output, and ngspice models are pinned to the same catalog points the solver uses
(e.g. diode IS through (5 mA, 0.75 V), n=1.8; BJT IS=1e-14 BF=150 BR=1), so the
two simulators are compared on identical physics.

Run it before merging solver-core work, and after changing any device model,
tolerance, or integration scheme in `src/simulation/`.

## Solver vs ngspice (`npm run xcheck:solver`)

`scripts/ngspice-compare.ts` runs our solver and ngspice on the same 18 small
circuits and diffs node voltages. Local only, never in the gate. It needs
ngspice (47 tested; set `NGSPICE=/path/to/ngspice`) and fails loudly without it.
Verified on Linux only; Windows and macOS are unverified.
A case flagged `knownGap` prints `KNOWN-GAP` and does not fail the run, but if
it starts matching ngspice the run fails so the flag gets removed.
Current known gap: diode charging a capacitor overshoots the source (see the
`it.fails` golden test in `src/__tests__/golden/circuits.test.ts`).
Second known gap: wiring a `bridge-rectifier` throws a TypeError in the solver
(golden `it.fails`). The NE555 is a behavioural emulation with no ngspice
equivalent on the same model, so it is not compared.

## One observed gate flake (bridgeHardening)

`src/__tests__/bridgeHardening.test.ts` ("a header trickled one byte per
half-timeout still dies at its one clock") trickles bytes against a wall clock,
so the shard's result can depend on how loaded the box is. It exited the unit-1
shard non-zero once on an unhandled `ECONNRESET` with every test passing (4785
passed, 0 failed, on an earlier, superseded sha of the pin-latency branch, load about 1.8 on a single core). It has not
reproduced in seven attempts: three runs of the file alone on an idle box,
three under deliberate load of 1.6-1.9 on one core, and a full idle unit-1
shard. The gate has no retry, and adding one is the wrong fix: a retry would
hide the next real failure behind the same green. The fix belongs in the test,
which should control its own clock instead of racing one. Ledger row:
`gate-bridge-hardening-wall-clock-flake`.

## What the gate needs installed before it can be green for the right reason

Every engine-required test file (the `esp32sim*` engine tests, the PSRAM probes,
`xtensaBlinkFirmware`, `unmappedFault`, `unmappedFaultClassic`, the production-CSP
activation and probe) fails rather than skips when the gate sets
`ESP32SIM_REQUIRED=1`, so a box without these is red no matter what the change is.
Install once:

1. `rustup` (stable, minimal profile is enough) and the wasm target:
   `rustup target add wasm32-unknown-unknown`.
2. `npm run esp32sim:fetch` - builds the pinned engine from source and installs
   `desktop/vendor/esp32sim/esp32sim.wasm`, `jit.mjs`, `install.json` and the
   mask ROMs (`esp-rom-elfs`, verified). Takes a few minutes cold. `install.json`
   must show the same number of `patchSha256` entries as the current pin.
3. `node scripts/xtensa-toolchain.mjs` - installs the Xtensa toolchain
   (`esp-16.2.0_20261109` at the time of writing, about 581 MB expanded, cached
   under `~/.cache/tars-toolchain`). Without it the toolchain preconditions fail.
   The gate exports the directory it finds as `XTENSA_CACHE_DIR`; a repo-local
   `.cache/tars-toolchain` is used when it exists, so a checkout can carry its own.

After a pin change, re-run step 2 (and step 3 if the toolchain version moved)
before trusting a green gate. A missing engine or toolchain shows up as a
precondition failure naming the exact command to run.
