# esp32sim debug export: real PC, SP and registers (design, item A, revision 2)

Status: DESIGN ONLY. No engine code, no wasm and no binary is part of this note. Revision 2 merges the Security and QA review lists on revision 1 (1fba673d).
Accuracy label of anything this feeds: generic-model. A value read from the simulated core is a simulator state, not a measurement from a real device.
Windows and macOS are UNVERIFIED. Everything below was checked on Linux only.

## Problem
`CpuDebugSnapshot` for esp32sim cannot carry a real PC, SP or register set: the wasm has no read for them. The app now reports pc, sp and registers as `unavailable` (branch p0/s2-s4-snap-v2, 1cc45e1d). `insns` is real when the wasm has `esp32sim_insns` and omitted when it does not. The worker path does NOT transport `insns` today (the worker posts cycles only), so the worker-path snapshot has no insns.

## What the engine already has (read in the source at b27f72a plus the existing local patch)
- `emu_core::Core` has `pc()`, `insn_count()` and `regs(&self, out: &mut Vec<(&'static str, u32)>)`.
- Xtensa `regs()` (xtensa-lx7/src/core.rs): names `a0`..`a15` of the CURRENT window, then `ps`, `wb`. SP is `a1`.
- RISC-V `regs()` (riscv-rv32/src/core.rs:44): `X[1..]` (names `ra`, `sp`, `gp`, ... NOT `x0`/`zero`), then `mstatus`. SP is the register NAMED `sp` (x2). It is never `a1`: on RISC-V `a1` is x11. The per-chip rule is by name from the list, and the name set is checked below.
- `Machine.cores: Vec<S::Core>` (esp-soc machine): one or two cores depending on the chip. The wasm `Emu` wraps `MachineKind` (several chips), so the export needs a per-variant dispatch. This match is the part Security must read closely.
- No export exists today that returns any of this. The change is read-only exports. Execution is not touched.
- The engine checkout already carries a LOCAL patch (git status: `wasm/src/gpio.rs` added, `wasm/src/lib.rs` modified, 147 insertions, 1 deletion; `git diff` sha256 prefix 5f6f66f5). This item adds a second patch on top of that one. Both hashes go in the ledger.

## Exports: six functions (the first revision said five)
All take the `Emu*`. None run the core, write guest state or allocate guest memory. All are called ONLY between `esp32sim_run` calls, never from inside a JIT callback.

| function | returns | invalid input |
| --- | --- | --- |
| `esp32sim_core_count(e)` | 1 or 2 | never invalid for a live `e` |
| `esp32sim_pc(e, core)` | PC of that core | out-of-range core: see "two sentinels" |
| `esp32sim_regs_take(e, core)` | register count (0..=64) for that core, and the internal list is filled | out-of-range core: 0 and the list is emptied |
| `esp32sim_regs_name_ptr(e, i)` | pointer to the name bytes | `i >= count` or no take yet: null (0) |
| `esp32sim_regs_name_len(e, i)` | name length in bytes | `i >= count` or no take yet: 0 |
| `esp32sim_regs_value(e, i)` | the register value as u32 | `i >= count` or no take yet: 0 AND the name_len is 0, so the caller treats it as absent, not zero |

Rules:
- Two sentinels, kept apart. `esp32sim_pc` returns a PC and has no in-band error: a real PC can be 0xFFFFFFFF. So the validity of `core` is decided by the CALLER first through `core_count`, and `esp32sim_pc` for an out-of-range core returns 0 and is never used by the app (the app does not call it unless `core < count`). A test shows that a real PC of 0xFFFFFFFF (set through the fake) is shown as 0xffffffff and not as "unavailable". `regs_take` signals an invalid core with count 0, which is unambiguous because a valid core always has at least one register.
- Count cap: the engine truncates to 64 entries. The app accepts 64 and REFUSES 65 or more (a bad engine is a poison-class failure, not a clipped list).
- Name form: ASCII `[a-z][a-z0-9_]*`, 1 to 16 bytes. The app refuses a name with any other byte (control characters, non-ASCII, empty, too long). A name is copied out as a JS string immediately.
- Pointer lifetime: a name pointer is valid until the NEXT `esp32sim_regs_take` or `esp32sim_delete` for that `e`. The app copies all names and values during one synchronous pass and never keeps a pointer. Calling index functions without a take, after a take for another core (the list belongs to the LAST take), or after a second take, returns the invalid-index results above. It never reads stale memory.
- Values are u32. The app converts with `>>> 0` on every read so a value with the top bit set is not negative (tests: 0x7FFFFFFF, 0x80000000, 0xFFFFFFFF).
- Never signed, never float, no 64-bit reads.

## Selected core and architecture
A snapshot is for ONE core: core 0 by default (which core runs the user's app is not checked here and must be read from the engine before the UI labels it). The snapshot carries `core: 0|1` and `arch: 'xtensa'|'riscv'` (derived from the engine kind that the app already has, not from the register names). Registers from two cores are never mixed in one list: the app takes core 0, reads the pc and regs, and only then, if asked, takes core 1 in a separate snapshot. `core_count` is read first. On C3 (one core) core 1 is `unavailable`. On S3 (two cores) core 1 is real. A count of 0 or more than 2 is refused as an engine failure.
SP: Xtensa from `a1`, RISC-V from `sp`. If that name is not in the list the SP is `unavailable`, never 0.

## Feature test of the whole group
The app checks all six exports together. If ANY of the six is missing the whole group is treated as absent, so a mixed partial wasm (pc without regs, or regs without pc) shows pc, sp and registers as `unavailable` and nothing is partly real. A test for each partial direction.
The "old wasm" test also runs against the REAL pinned module (b27f72a esp32sim.wasm in ESP32SIM_DIR), which has none of the six: the snapshot stays `unavailable` and the module still boots.

## Poison rule
After the engine is poisoned (any export threw earlier) none of the six is called. The snapshot reports `unavailable` for pc, sp and registers, with no retry and no throw. A test calls the snapshot on a poisoned engine and counts export calls (must be zero).

## Worker path
The pin worker must carry the snapshot because the main thread cannot read worker memory.
- New request `snapshot {seq}` and reply `snapshotData {seq, core, arch, pc, sp, regs}`. The request is ordered AFTER the run/advance message in the worker queue, so the snapshot reflects the state after the run that was sent before it. A message-order test in workerEntry proves this.
- The worker builds the reply from validated reads. The MAIN-THREAD receiver validates it AGAIN (a worker can be wrong or hostile): all numbers integers in 0..=0xFFFFFFFF (NaN, fractions, negatives, Infinity refused); `core` 0 or 1; `arch` one of two strings; at most 64 registers; names match the name form; no extra fields (the object is rebuilt from the checked fields); the register map is a `Map` (or a null-prototype object), so a name like `__proto__` or `constructor` can never reach a plain object. A reply that fails any check is dropped and the snapshot says `unavailable`.
- A reply for a request older than the latest one, or one that arrives after dispose, is dropped.
- A worker that never answers: the snapshot says `unavailable` (not the last value, which could be minutes old). The last good value is never shown as current.
- `insns` is still not transported over the worker path. This note does not claim it is.

## App side
- `wasmEmu.ts`: feature test over the six exports, as `esp32sim_insns` already does.
- `Esp32Runner.getDebugSnapshot()` and the worker runner set a field `unavailable` only when it was not read. A field that was read is removed from the list. A partly read snapshot (pc read, registers refused) lists only what failed.
- Display is the already merged `snapshotText`; it needs no change.

## Tests (red-first) and mutants
Deterministic fake-export tests:
1. SP per chip: Xtensa a1; RISC-V `sp` (and never `a1`, which is x11); a list without the name gives SP unavailable.
2. Unsigned: 0x7FFFFFFF, 0x80000000, 0xFFFFFFFF for pc and for a register.
3. core_count first; core 1 on one-core, unavailable; two-core real; count 0 and 3 refused.
4. Index misuse: `i >= count`, index without a take, stale list after a take for the other core, double take. Name length cap; non-UTF8 and control characters refused.
5. Exactly 64 registers accepted, 65 refused.
6. Mixed partial wasm in both directions.
7. Old wasm against the REAL pinned module.
8. Worker reply validation (NaN, fraction, negative, extra fields, `__proto__` and `constructor` names, wrong types, more than 64), late reply after dispose, older request dropped, never-answering worker, and message order in workerEntry.
9. Poison: no export called, no throw.
Real-engine tests (skipped LOUDLY without ESP32SIM_DIR, and I will report whether they ran and what they printed):
- Determinism, not "the PC changes" (a WFI idle loop makes that false). Two fresh boots run to the same instruction count give the same PC and registers. Runs to different early instruction counts differ.
- S3 reset values are compared with the Technical Reference Manual and the test says at which point they are read. The SP alignment is read after a named number of cycles, not at reset.
- A C3 real test (one core).
Mutants: core bounds, 64 off-by-one, unavailable-only-if-read, per-chip SP name, unsigned conversion, poison guard, reply validation, late-reply drop. Every survivor gets a boundary test or is argued as equivalent in the report.

## Build: facts measured here
- `rustc --version --verbose`: `rustc 1.100.0 (0ef1bc386 2026-11-09)`, commit-hash 0ef1bc386059596dada8fb65b50425aab2ea637a, host x86_64-unknown-linux-gnu, LLVM 23.1.5. `cargo --version`: `cargo 1.100.0 (3acc79c0c 2026-11-05)`. Toolchain list: `stable-x86_64-unknown-linux-gnu (active, default)`. (QA doubted 1.100.0. This is the verbatim output of the tool in this sandbox. I did not verify it against any other source.)
- `rustup target list --installed`: `riscv32imc-unknown-none-elf`, `wasm32-unknown-unknown`, `x86_64-unknown-linux-gnu`.
- Cargo.lock (sha256 prefix 05676230f37c443f1959) lists 14 packages: emu-core, esp-periph, esp-soc, esp32, esp32c3, esp32c6, esp32p4, esp32s3, esp32s31, esp32sim, esp32sim-wasm, esp32sim-wasm-jit, riscv-rv32, xtensa-lx7. None has a `source` line, so ALL are local path crates of the engine. There are no registry crates, no vendor directory and no cargo registry on this machine. So the build needs no crate download. If cargo ever asks to fetch anything, STOP and write a ledger entry first.
- Licence inventory: the workspace licence is MIT (Cargo.toml `[workspace.package]`, licence MIT, copyright line in LICENSE). Each crate inherits it unless its own Cargo.toml says otherwise. I will list each crate's `license` field and any notice file in the ledger entry; I have not yet checked all 14 individually, so this is UNVERIFIED until then.
- Features: default = `cache-inline` (wasm/Cargo.toml). The release profile is opt-level 3. The target is wasm32-unknown-unknown, crate type cdylib. The exact command and the feature list are recorded in the ledger with the output sha256.
- Reproducibility is NOT shown. The build is run twice and the two sha256 values are compared and recorded, including a difference if there is one.
- Nothing built is committed to the repo. `ESP32SIM_DIR` is used by TESTS only (they skip loudly without it). The app does not read it. How a rebuilt module would reach the app is NOT decided here and needs its own ledger and review.

## Ledger entry (written once a build exists, not now)
Source commit b27f72a; hash of the existing local patch; hash of this new patch; Cargo.lock sha256; rustc and cargo versions; target; features; exact command; output sha256 and size (twice); licence per crate; who reviewed which exact code.

## Revision 3 additions (Security and QA, second round)
- Take semantics: the LAST take wins. A stale index that is valid in the new list returns the new list's value. A failed take (core out of range) clears the list. No pointer is kept anywhere. Tested natively (see the patch tests).
- Explicit availability: every snapshot reply carries, per field (pc, sp, registers), whether it was read. For an old wasm, or a failed, refused or timed-out read, the field is marked unavailable and its value is not shown. An absent value is never a valid zero.
- Old-module test: keep a copy of the pinned b27f72a wasm OUTSIDE the repo under its sha256. The test loads that file and fails LOUDLY on a hash mismatch (it never passes on the wrong file).
- Real-engine test: every name returned by `regs()` on S3 and on C3 passes the app's name validator.
- Determinism means: the same sequence of run calls with the same arguments gives the same PC and registers. It does not mean "same instruction count".
- One outstanding snapshot request at a time, with a timeout in milliseconds. Tests: a duplicate reply with the same seq is dropped, and a reused seq is refused.
- The app never calls `regs_value` with an index at or past the count returned by the take. A test checks that with a call-recording fake.

## The Rust patch (written, not built, not applied to the real engine checkout)
File: docs/notes/patches/esp32sim-debug-export.patch (unified diff, `patch -p1`, against the engine checkout that already carries the gpio patch). 6 files. 214 added lines and 1 changed line (the `Emu { ... }` constructor gains one field). Nothing else is touched.
- wasm/src/debug.rs (new): the six exports and the 64 cap.
- wasm/src/machine.rs: three read-only methods on the `MachineApi` trait, implemented once for `Machine<S>` (reads `cores`) and once for the P4 + C6 pair (delegates to the P4 only).
- wasm/src/lib.rs: the `debug` module and one `dbg_regs` field on `Emu`.
- wasm/Cargo.toml and Cargo.lock: the `emu-core` path crate added as a dependency of `esp32sim-wasm`. It is already in the workspace, so no new package and no download. The only Cargo.lock change is one line.
- wasm/tests/debug.rs (new): native tests.
Checks done (all offline, Linux): `cargo check --offline -p esp32sim-wasm --target wasm32-unknown-unknown` passed (a type check, no wasm file is kept or used). `cargo test --offline -p esp32sim-wasm --test debug` 5 passed, plus a unit test in debug.rs for the 64 cap, 1 passed. These ran in a scratch copy of the engine at ~/spike/esp32sim-dbg, not in the real checkout. The patch applies cleanly (`patch -p1 --dry-run`) to the real checkout's files.
Patch sha256: fcc46ddbb68664bc9104a258071c0e63ed5eb87cc545fd49869fa29f8526dfcb. The existing gpio patch (`git diff` of the real checkout) sha256: 5f6f66f55bf8178d86530836c29dc8e099e6c5529ff7672e7328de829f4b2570.
Process: the Rust code was written first and the tests after, so it was NOT red-first. Mutants show the tests can fail: removing the clear on a failed take, an index wrapped with `% 18` (on both value and name length), a `core + 1` read in pc, and a cap of 65 were all killed (the first round missed the wrap, the pc core and the cap, so I added a test for each). One mutant survives as equivalent: changing `core >= count` to `core > count` in `regs_take`, because `core_regs` bounds-checks again and the list stays empty.
What the native tests do NOT cover: a real PC after code has run (no ROM is loaded), JIT interaction (the exports only read between runs, and no test proves it yet), the app and worker side. The cap of 64 is checked on the helper only, because no chip here has more than 18 registers.
Licences, per crate `license` field in Cargo.toml: esp32, esp32c3, esp32c6, esp32p4, esp32s3, esp32s31, emu-core, esp-soc, esp-periph, riscv-rv32, xtensa-lx7, esp32sim-wasm-jit and the cli all say `license.workspace = true`, and the workspace says `MIT`. The `esp32sim-wasm` crate does too. esp-periph also holds a file `LICENSE-ADC` that is the Apache License 2.0 text. It is not yet known which source file it covers, so that is OPEN and goes to the ledger as an open question. I did not read every source file header.

## Decisions kept
- The engine patch stays LOCAL. No upstream PR without the user's approval. No download without a ledger entry.
- Out of scope: a debugger UI, breakpoints, any write to registers or memory, backtraces (Xtensa `regs()` shows the current window only, and the snapshot says so), activation.

## Review asks
Security: the six exports and the per-chip dispatch, the patch scope, pointer lifetime, the main-thread validation, the build and ledger plan.
QA: the test and mutant list above.
