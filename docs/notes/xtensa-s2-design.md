# S2 design note: Xtensa BoardRunner (ESP32-S3 and classic ESP32)

Status: DESIGN ONLY. No code in this branch except one probe script. For Security review before any S2 code.
Accuracy label for everything electrical and timing: generic-model (third-party model, not validated against silicon by us). A simulated result is never a real-device measurement.
Windows and macOS: UNVERIFIED (never run). Everything below was measured on Linux, Node, against the pinned engine (esp32sim b27f72a0, `esp32sim.wasm` as built, no memory max).

Builds on `docs/notes/xtensa-real-firmware-plan.md` (approved, fc4cd69b), slice S2, and on the stacked branches rom 066ba68, memmax 33d776e, jitcap 5127b47.

## 1. What exists today (read from the jitcap head)
- `engineSelect.ts`: `SUPPORTED_KINDS` = esp32-c3 and esp32-c3-supermini only. `CHIP_ID` has only C3 (5). `chooseEsp32Engine` returns `esp32sim` only for those kinds with an image in hex mode; everything else is `interpreter` (source mode) or `generic-hex` (binary mode).
- `register.ts`: `C3_PINS` is 0..21 for every board; one factory; one global `WorkerSlots`.
- `workerEntry.ts`: `BOARDS = {'esp32c3'}`, `LIMITS.flashMb 16`, `maxPin 48`, `appBytes 4 MiB`.
- `wasmEmu.ts`: default board `esp32c3`; `esp32sim_new` returning 0 throws `esp32sim_new failed: <logs>`.

## 2. Design: one path, no second selector, no second pool
Xtensa boards go through the same `chooseEsp32Engine` -> `makeEsp32simFactory` -> `createWorkerRunnerFactory` -> one `WorkerSlots`. The changes are data, not new machinery:

| Item | Change |
|---|---|
| `SUPPORTED_KINDS` | add kinds only when the board's engine name and pin map are tested (see 3). Start with `esp32-devkit-v1` (classic) and `esp32-s3` (S3). Other S3 and classic variants stay on their current runner until each has a test. |
| `CHIP_ID` | classic ESP32 = 0, S3 = 9 (ESP_CHIP_ID_ESP32 0x0000, ESP_CHIP_ID_ESP32S3 0x0009). Each value must be confirmed from the real hello_world images in `~/spike/esp32sim/web/wasm/fw/` by a test that reads byte 12..13, not from memory. |
| `pinsFor` | per kind, not `C3_PINS`. Classic: 0..39 (inputs only 34..39). S3: 0..48. Raise `LIMITS.maxPin` from 48 only if a kind needs it; the classic max is 39, S3 max is 48, so no raise. Output list must exclude input-only pins. |
| `BOARDS` in the worker | allow-list of engine board names, mapped from our kind, not taken from the renderer (see 3). |
| `flashMb`, `psramMb` | fixed per kind by our table, not user input. The worker `init` message gets a `psramMb` field with the same integer bound as flash. |
| ROM | loaded by the worker before boot with `esp32sim_load(kind 0)`, bytes from the desktop `romElfs` policy (rom branch): hash checked in main, per-ELF sha256 from `pin.json`, user cache verified again before use (`verifyUserRom`). The renderer never supplies ROM bytes or a path. |
| Pins and thresholds | `pinBridge` already knows `'esp32-s3'` and `'esp32'` thresholds; the runner passes the chip id. |

No new IPC channel that takes a path or a command. The renderer sends only the board id and the image bytes it already sends for C3.

## 3. Engine board names and the S3 handle 0 (measured)
`esp32sim_new(board, flashMb, psramMb)` on the pinned wasm:

| board string | result | note |
|---|---|---|
| `esp32c3` | handle, 165 pages (4 MB flash) | current C3 path |
| `esp32` | handle, 348 pages (4 MB flash, 4 MB PSRAM); 732 pages (16 MB flash, 4 MB PSRAM); 1244 pages (32 MB flash) | classic esp32dev. PSRAM must be 0 or 4; any other value logs a warning and runs with no PSRAM |
| `none` / `bare` | handle, 441 pages (4/0), 762 pages (16/8) | this is the bare ESP32-S3 |
| `esp32s3` | **handle 0**, log `[emu] unknown board 'esp32s3'` | the S3 branch is the fall-through and only accepts: `atech14` (default), `none`, `bare`, `stopwatch`, `waveshare-cam`, `waveshare-lcd4b`, `waveshare-amoled18-v2` (source: esp32s3/src/board/mod.rs) |

Decision: our `esp32-s3` kind maps to engine board `none` (bare S3), not `esp32s3`. Vendor-specific S3 boards (`atech14`, Waveshare) are not our catalog boards and stay unmapped. The mapping lives in one table in `engineSelect.ts`; a kind with no entry is not an esp32sim kind.

Handle 0 handling (must be tested): `createEmu` must treat 0 as failure, throw with the engine's log lines (already true in `wasmEmu.ts`), the worker reports a bounded error (200 chars), the pool releases the slot, and the factory falls back to the previous runner with the badge saying so. A test pins that `esp32s3` yields the fallback, and a second test pins that `none` boots. The log text is engine output and is untrusted: shown truncated, as text only.

## 4. Memory growth failure (measured, with the memmax rewrite)
With the memory max rewritten to 400 pages (`scripts/probe-esp32sim-grow.mjs`, uses `scripts/wasm-limits.mjs`):

| call | result |
|---|---|
| `esp32c3`, 4 MB | handle returned, 165 pages (under the cap) |
| `none`, 16 MB flash + 8 MB PSRAM | **throws `WebAssembly.RuntimeError: unreachable`** at 376 pages; no log line, no handle |
| `esp32`, 16 MB flash + 4 MB PSRAM | **throws `RuntimeError: unreachable`** at 388 pages |

So a refused `memory.grow` is a wasm trap (Rust allocation abort), not a null handle. The instance still answers `esp32sim_alloc` afterwards, but a trap in Rust can leave allocator and global state half-updated. Rule: after any trap the instance is dead. Design:
1. The worker wraps `esp32sim_new`, `esp32sim_load`, `esp32sim_boot` and `esp32sim_run` in a catch. Any `RuntimeError` is an `engine-trap` error: report, then terminate the worker. No retry on the same instance, no reuse by another board.
2. The pool releases the slot on terminate (already the rule for errors); the runner then fails the board, with the monitor saying "engine stopped: out of memory or internal error (simulated, not the chip)".
3. Before creating, main-side checks refuse sizes that cannot fit under the declared max: S2 chooses per-kind flash and PSRAM so the measured pages stay below `memoryMaxPages` 2048 (largest measured: 1244 pages at 32 MB flash; the S2 table caps at 16 MB flash, 732 pages). Growth after boot (heap use in the engine) is NOT measured. UNVERIFIED: how many extra pages a running Xtensa firmware needs. S2 adds a boot-and-run test on the real hello_world images that records the final page count.
4. A real cargo build with a linker `--max-memory` is UNVERIFIED (no Rust toolchain here). The post-build rewrite is what was tested. The trap behaviour above is for the rewritten module.

## 5. Image handling (extends `validateEsp32Image`, still structural only)
- Per-kind chip id check, per-kind max size from our flash table (not a flat 4 MiB).
- Accept an app image (`0xE9`), as C3 does. Merged flash images (bootloader + table + app) and separate files are a later UI step; the first S2 branch accepts the app image and uses the engine's `esp32sim_load` kinds 1 to 3 only with bytes the app builds from our own pinned bootloader, if any. If we do not have a licensed bootloader to ship, S2 accepts only a merged flash image (kind 5) and says so. Open question for the lead: is a user-supplied bootloader acceptable? This note does not decide it.
- Bounds, magic and chip checks happen in main/renderer before the bytes reach the worker, and again in `workerEntry` (it already re-validates sizes).

## 6. UI honesty
- Badge text stays from `esp32simEngineName`: "esp32sim engine (generic-model, not cycle-exact hardware)". New for S2: the badge never says "ESP32-S3" alone; it says "ESP32-S3 (simulated)".
- Fallback to `interpreter` or `generic-hex` keeps its own labels ("Source interpreter (not the real chip)", "Limited built-in executor"). A fallback after an engine failure must show the reason once, not silently swap engines.
- Missing ROM, hash mismatch, or no engine: the board does not run firmware and says why. It must not quietly run the interpreter on a binary.
- Wi-Fi, BLE, timing and analog values from this engine are generic-model. S2 exposes none of them to the solver (that is S3/S5), so no electrical claim is made in S2.
- Doc wording fix to carry into the plan doc: S3 and classic boards use the interpreter in source mode, and binary-mode boards that are not on esp32sim use the limited generic-hex executor.

## 7. Threat points for Security
1. Renderer-chosen strings reaching the engine: board name comes only from our kind table.
2. Resource: slots global, per-kind flash/PSRAM fixed, memory max declared, trap kills the worker.
3. ROM: only through the verified desktop path; never committed; Apache-2.0 files.
4. Engine log text and error text: bounded, rendered as text.
5. JIT: unchanged caps from jitcap (block 256 KiB, 4096 modules, 16 MiB live, table growth cap, section allow-list).
6. No network, no nested worker, CSP unchanged from S1.

## 8. Test plan (tests first, mutation checks)
- `engineSelect`: S3 and classic kinds choose `esp32sim` only with image + installed; unknown kinds do not; mutation: add a kind without a pin map and expect a failing test.
- Board map: `esp32s3` -> not allowed; `none` -> boots (real engine, skipped LOUDLY if wasm or ROM missing).
- Handle 0: fake engine returning 0 -> fallback and slot released.
- Trap: fake engine throwing `RuntimeError` in new/run -> worker terminated, slot released, no reuse. Plus a real-engine test with a 400-page max that must see the trap (reproduces section 4).
- Chip id: read from real hello_world images (both chips) and assert 0 and 9.
- Pins: classic outputs exclude 34..39; S3 max pin 48.
- Hello world on both chips prints `Hello world!` through the real path (needs ROM).
- All 3 gate parts on the exact sha, deterministic (no timing assertions).

## 9. Not done, not verified
- No S2 code. Windows and macOS never run. Real cargo build with linker max: not done. Post-boot heap growth of real firmware: not measured. Whether `none` S3 needs PSRAM set for the firmware we test: not checked. Classic chip id 0 and S3 chip id 9 are from the ESP-IDF header, to be confirmed by the test above.
