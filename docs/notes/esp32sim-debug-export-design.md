# esp32sim debug export: real PC, SP and registers (design, item A)

Status: DESIGN ONLY. No engine code, no wasm, no binary is part of this note. Written for review before any build.
Accuracy label of anything this feeds: generic-model. A value read from the simulated core is a simulator state, not a measurement from a real device.

## Problem
`CpuDebugSnapshot` for esp32sim cannot carry a real PC, SP or register set. The wasm exports (pinned engine b27f72a) have no read for them, so the app now reports pc, sp and registers as `unavailable` (branch p0/s2-s4-snap-v1). Cycles and insns are real.

## What the engine already has (checked in the source at b27f72a)
- `emu_core::Core` has `pc()`, `insn_count()` and `regs(&self, out: &mut Vec<(&'static str, u32)>)`.
- Xtensa (`xtensa-lx7/src/core.rs`): `regs()` returns the 16 visible address registers of the current window by name, plus `ps` and `wb`.
- RISC-V (`riscv-rv32/src/state.rs`): `x: [u32; 32]`.
- `esp-soc` machine holds `cores` (one or two); the wasm `Emu` wraps `MachineKind`.
- Not found: any wasm export that returns them. So the change is: one small read-only export, no change to execution.

## Proposed export (read-only, no engine behaviour change)
1. `esp32sim_core_count(e) -> u32`: 1 or 2.
2. `esp32sim_pc(e, core) -> u32`: PC of that core, or 0xFFFFFFFF if `core` is out of range.
3. `esp32sim_regs_take(e, core) -> u32`: fills an internal list for that core from `Core::regs()` and returns the count (0 if out of range). Then `esp32sim_regs_name_ptr/len(e, i)` and `esp32sim_regs_value(e, i)`. Same take-then-index shape as the existing `out_take/out_kind/out_ptr/out_len`, so no new memory model.
4. SP: Xtensa SP is a1 (register `a1`) in the windowed ABI, RISC-V SP is x2. The app reads it from the register list by name. The engine does not need a separate SP export.
5. The exports never write guest state, never run the core, and cap the list at 64 entries.

## App side
- `wasmEmu.ts`: a feature test (`typeof exports.esp32sim_pc === 'function'`), as is already done for `esp32sim_insns`. An older wasm without the exports keeps working and the snapshot stays `unavailable`.
- `Esp32Runner.getDebugSnapshot()`: pc, sp and registers from the exports. Only fields actually read are removed from `unavailable`.
- Worker path: the pin worker must send a snapshot message (a bounded, validated shape) because the main thread cannot read worker memory. A new `snapshot` request and a `snapshotData` reply, with a size and field-count check in `workerEntry` like the existing messages.
- A poisoned engine: no call after poison (same rule as the other exports). The snapshot then says unavailable.
- Values are shown as read from the simulator. The label stays "generic-model".

## Tests (red-first)
- Fake-export tests: present, absent (old wasm), out-of-range core, a throwing export (poison), more than 64 entries (refused), a bad name pointer (refused).
- A real-engine test, skipped LOUDLY without ESP32SIM_DIR: boot the S3 hello app, assert the PC is inside the app/ROM range and changes between two runs; SP is a 16-byte aligned address in SRAM range.
- Mutation checks on the bounds and the "remove from unavailable only if read" rule.

## The wasm rebuild: what is needed, and why it needs review first
- A rebuilt `esp32sim.wasm` is a binary. Nothing is committed to this repo. The app already loads the wasm from `ESP32SIM_DIR`, so the rebuilt file lives in the engine checkout, not here.
- The engine change is a patch to the MIT engine at b27f72a. It must be reviewed as exact code (the Rust diff) by Security before building.
- Toolchain seen in the sandbox: rustc 1.100.0 with the wasm32-unknown-unknown target installed. Nothing needs to be downloaded for the build. Cargo may fetch crates, so the build must be run with the crates already vendored or offline, and the lock file compared. If crates are missing, STOP and add a ledger entry before downloading anything.
- Ledger entry (to write once the build exists): source commit b27f72a plus the patch hash, rustc version, command line, output sha256, size, licence (MIT engine, crates listed from Cargo.lock), and who reviewed which code.
- Reproducibility is not yet shown. The build must be run twice and the two sha256 values compared. If they differ, say so in the ledger.
- Windows and macOS builds and runs are UNVERIFIED.

## Risks and open questions
- Reading registers while a JIT block is mid-run: the exports are only called between `esp32sim_run` calls (the same rule as the gpio reads). Needs a test that proves it.
- Xtensa window rotation: `regs()` shows the current window only. The snapshot will say so. Backtraces are out of scope.
- Does the project want the patch upstream (a PR to the engine) or carried as a local patch? That is the user's decision and is not assumed here.
- Out of scope: a debugger UI, breakpoints, writes to registers or memory, activation.

## Review asks
Security: the 5 exports (bounds, no writes, poison rule), the patch scope, the build and ledger plan.
QA: the test list above, especially the old-wasm path and the real-engine PC checks.
