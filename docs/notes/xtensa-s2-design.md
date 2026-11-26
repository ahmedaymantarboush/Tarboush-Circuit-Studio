# S2 design note: Xtensa BoardRunner (ESP32-S3 and classic ESP32)

Status: DESIGN ONLY (revision 3, after Security changes on 64c352f1 and e6331ba4). No code in this branch except one diagnostic probe script. For Security review before any S2 code.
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
| Worker input | the `init` message carries our `kind` and the image bytes. The worker derives engine board, flash, PSRAM, pins and expected chip from ONE per-kind tuple table (section 5). Integer ranges alone are not the check. |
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

Handle 0 handling (must be tested): `createEmu` must treat 0 as failure, throw with the engine's log lines (already true in `wasmEmu.ts`), the worker reports a bounded error (200 chars), the pool releases the slot, and the factory falls back to the previous runner with the badge saying so. This is class B in the matrix (section 4). Tests: a fake returning 0 yields the fallback; `none` boots. The log text is engine output and is untrusted: shown truncated, as text only.

## 4. Failure matrix (one table; sections 3, 5, 6 and the monitor follow it)
Four outcomes. Nothing else is a failure class in S2. "Stopped" means nothing runs on the board and the reason is shown; it is never a fallback.

| | A. unavailable / refused | B. `esp32sim_new` returns 0 | C. wasm trap (`RuntimeError`, any export) | D. ordinary error return (load, boot or run returns nonzero, or the engine reports an error) |
|---|---|---|---|---|
| When | before any worker: no engine installed, ABI refusal, slot cap, image refused by our checks, ROM missing or not verified | worker init, instance healthy | any wasm call, any phase | D1: before the board is ready (load/boot at init). D2: after ready (run) |
| Wasm instance | never created or never used | healthy, nothing allocated | POISONED. Terminal. | healthy: the engine documents these as returns ("0, or 1 with the reason logged") |
| Further wasm calls | n/a | none; worker terminated | NONE (no free, delete, dispose, observe, takeEvents, setInput, gpio, pwm) | one normal cleanup (free, delete) is allowed, then the worker is terminated |
| Transport / slot | none / released or never taken | terminated / released | terminated after poison is set / released | terminated / released |
| Result | see the exception below; otherwise the previous runner (interpreter or generic-hex) with the reason shown once | previous runner with the engine log lines (truncated 200 chars, text only) | D-like: at start, previous runner with "engine stopped" reason; while running, STOPPED (no mid-run swap, state is lost) | D1: previous runner with the log lines, except a rejected ROM load which is STOPPED. D2: STOPPED, reason shown, no engine swap |
| Monitor | reason text | reason text | "engine stopped (simulated, not the chip)" | D1: reason text. D2: "engine stopped (simulated, not the chip)" plus the engine's log lines as text |

Explicit exception (applies in this table, in section 6 and in the monitor): a binary-mode board whose chip ROM is missing or fails verification is STOPPED. It does not fall back to the generic-hex executor and does not run the binary at all. The same board with no engine installed at all keeps today's labelled generic-hex runner, because that is the existing behaviour and it is labelled "limited, few instructions".
Source-mode boards use the interpreter as today, labelled as such.

### 4.1 Memory growth (measured)
With the memory max rewritten to 400 pages (`scripts/probe-esp32sim-grow.mjs --wasm PATH`; it prints the wasm sha256 and node version; measured: node v22.23.5, wasm sha256 96a9c525dfb01db3d7ecec6e36797bafadfa59a348e146b0887223a240077df6, Linux):

| call | result |
|---|---|
| `esp32c3`, 4 MB | handle, 165 pages |
| `none`, 16 MB flash + 8 MB PSRAM | throws `WebAssembly.RuntimeError: unreachable` at 376 pages, no log line |
| `esp32`, 16 MB flash + 4 MB PSRAM | throws `RuntimeError: unreachable` at 388 pages |

So a refused grow is a trap (class C), not handle 0 (class B). The probe makes no call after the trap. Nothing is claimed about the state of a trapped instance: it is poisoned and the application never calls it again (4.2).

Preflight (class A, main side): per-kind flash and PSRAM are fixed by the tuple table and capped at 16 MB flash (732 pages measured) so the instance sits below `memoryMaxPages` 2048. Growth after boot is NOT measured (UNVERIFIED); S2 adds a real-firmware boot test that records the final page count. A real cargo build with a linker max is UNVERIFIED (no Rust toolchain here); the rewrite is what was tested.

### 4.2 Poison: no wasm call after a trap, including cleanup
Today `wasmEmu.ts` calls `esp32sim_free` in a `finally` (`withBytes`) and `workerCore` calls `dispose` on failure. After a trap both would call into a poisoned instance. Design:
1. One guard at the innermost boundary, in `wasmEmu.ts`: every export is reached only through `call(name, ...args)`. State `poisoned: boolean`.
2. `call` when poisoned: does not invoke the export; throws `EnginePoisoned`. `call` catches any exception thrown by an export (a `RuntimeError`, or an exception coming back through a host import), sets `poisoned = true` BEFORE rethrowing as `EngineTrap`.
3. Cleanup calls (`esp32sim_free` in `withBytes` finally, `esp32sim_delete`, `dispose`) go through `callCleanup`, which is a no-op when poisoned (never an invocation, never a throw that would mask the original error).
4. All emulator methods use the guard: loadApp/load, boot, run, cycles, insns, observe, takeEvents, setInput, gpio, pwm, hz, set_jit, dispose.
5. The worker, on `EngineTrap` or `EnginePoisoned`, posts one bounded error, skips its own dispose, then terminates the transport; the pool releases the slot.
6. Tests (deterministic, call-count, no timing): wrap the raw exports in a counting spy. Make an export throw `RuntimeError` at: new, load, boot, run, observe, takeEvents, setInput, gpio, pwm. After each, call every method and the cleanup paths; assert the spy count is frozen from the moment of the trap (zero export calls after). Mutation: remove the poison check from `callCleanup` and expect the free-after-trap test to fail.

## 5. One input contract: user-supplied merged flash image (decision)
S2 starts with ONE input only: a merged flash image the user selects, flash offset 0 in the file = flash offset 0 in the chip. The user's bootloader bytes are accepted for local simulation only: same hostile-input sandbox and bounds, never uploaded, never redistributed, never described as trusted. No bundled bootloader. A bundled one comes later, only after an ESP-IDF and toolchain pin, a licence inventory, a NOTICE entry and hashes (ESP-IDF bootloader is Apache-2.0 per Espressif's docs; not a reason to skip the inventory). Separate-file loading (engine load kinds 1 to 3) is out of scope for S2.

### 5.1 Per-kind tuple (single source of truth, used on both sides)
| our kind | engine board | flash MB | PSRAM MB | chip name / expected chip id | bootloader offset | outputs | inputs-only |
|---|---|---|---|---|---|---|---|
| `esp32-devkit-v1` | `esp32` | 4 | 0 | esp32 / 0x0000 | 0x1000 | 0..39 minus 34..39 | 34..39 |
| `esp32-s3` | `none` | 4 | 0 | esp32s3 / 0x0009 | 0x0000 | 0..48 | none |
Bootloader offsets come from the engine source (`BOOTLOADER_OFFSET`: classic 0x1000 in esp32/src/soc.rs; the trait default 0 for S3 in esp-soc/src/soc.rs). Chip ids are from the ESP-IDF header and must be confirmed by a test reading the real images. Other S3 and classic kinds are added row by row, each with its tests. PSRAM 0 first; a PSRAM row needs its own page-count measurement.
Observed in the engine source: for the classic and S3 chips `Soc::check_image` is the default that accepts everything, so `esp32sim_load` kind 5 does NOT validate these images. All validation is ours.

### 5.2 Worker enforcement (not just integer ranges)
- The `init` message has `kind` + image. The worker looks `kind` up in the tuple table (unknown kind = refuse). If the message also carries board/flash/PSRAM/pin/chip fields, each must equal the table row exactly, or the message is refused. The worker creates the engine from the table row only.
- The worker re-runs the full image check (5.3) itself. Main-side checks are for early, friendly errors; the worker does not trust them.
- Output pins must be a subset of the row's outputs, input pins a subset of outputs plus inputs-only.
- Tests send inconsistent tuples straight to the worker and expect refusal and no engine call: classic kind with board `none`; S3 kind with flash 16; classic with PSRAM 8; pin 40 on classic; output on pin 36 of classic; classic kind with an S3 image (chip id 9); S3 kind with a classic image.

### 5.3 Merged image check (structural; this is shape, not compatibility)
Profile: the explicit default layout only. Bootloader at the kind's offset (classic 0x1000, S3 0x0), partition table at 0x8000 (one 4 KiB sector), apps from the table. Images with the table anywhere else, and any newer-IDF bootloader or partition-table descriptor layout that this profile does not describe, are EXCLUDED and refused as "unsupported layout". We do not parse layouts we have not verified against fixtures and the ESP-IDF partition-tables guide.
Size: at least 0x10000 + 24 bytes and at most the kind's flash bytes. Rules (all checked in the worker):
1. Bootloader image at its offset: byte 0 = 0xE9; chip id at +12 equals the tuple; segment count 1..16; the segment walk (8-byte header + data per segment, then the checksum byte padded to 16 and, when the header's hash-appended flag is set, 32 more bytes) must END strictly before 0x8000 and inside the file. The byte-12 check alone is never enough for a merged blob.
2. Partition table at 0x8000: 32-byte entries, magic 0xAA 0x50, at most 95; the table ends at the MD5 entry (0xEB 0xEB) or a blank entry (all 0xFF). Anything else is refused. Entries after the end marker must be blank (0xFF) to 0x9000.
3. Alignment: every partition offset is 4 KiB aligned; app-type (type 0) partition offsets are 64 KiB (0x10000) aligned; app sizes are 4 KiB aligned (and non-zero). Offsets and sizes must not overflow and must lie inside the flash size. No two entries overlap, and none overlaps 0x0 to 0x9000.
4. Presence: at least one factory (subtype 0x00) or ota_0 (subtype 0x10) app entry exists, lies completely inside the file (its whole partition size, not just its start), and passes the app check below. If no such app passes, the image is refused.
5. App check, for every app-type entry whose start lies inside the file: byte 0 = 0xE9; chip id equals the tuple; segment count 1..16; the segment walk plus the checksum byte (padded to 16) plus the hash when the hash-appended flag is set must end inside BOTH its partition (offset + size) and the file. Other OTA slots (ota_1 and so on) may be absent (start at or past the end of the file) or entirely blank (first 4 KiB all 0xFF); such a slot is accepted and not checked. A non-blank slot is checked like any app, and a partly present one is refused.
6. Secure boot and flash encryption are NOT simulated. An encrypted image fails the plain-magic checks and is refused. Secure-boot signature blocks: the per-version trailer layout is not yet verified by me against fixtures or the documentation, so S2 makes NO detection claim. Policy until fixtures exist: "signed-image support is unsupported and unverified". A signed image that passes the rules above is not detected as signed; it may fail at boot, and that shows as serial output. The code slice must add fixtures and the documented trailer layouts before any detection is claimed.
7. Not checked, and never claimed: the image checksum value, the SHA-256 value, sdkconfig compatibility, whether the firmware is trusted. "Image shape OK" is the strongest statement. The UI never says "compatible" or "valid firmware".
8. Boot problems with a structurally fine image: an ordinary nonzero return from load, boot or run, or an engine error, is outcome D of section 4 (before or after the board is ready). A thrown exception is C. A firmware or bootloader error that is only printed (for example "invalid header") is serial output, shown as serial output, not as a verdict from us. A boot-progress timeout is NOT designed (no timing assertions): S2 shows "running" and the serial output only.

### 5.4 ROM
Loaded by the worker with `esp32sim_load(kind 0)` from bytes the desktop returns after the per-ELF sha256 check (`romElfs`, `verifyUserRom`). The renderer never sends ROM bytes or a path.

## 6. UI honesty (follows the matrix)
- Badge: "ESP32-S3 (simulated, generic-model, not cycle-exact hardware)", never the chip name alone. Source boards keep "Source interpreter (not the real chip)"; binary-mode boards not on esp32sim keep "Limited built-in executor (generic, few instructions)".
- Follows the matrix: A, B, C-at-start and D1 show the previous runner plus the reason, once. C-while-running and D2 stop the board with "engine stopped (simulated, not the chip)". No silent engine swap. Exception: missing or unverified ROM on a binary-mode board is STOPPED. It never falls back to generic-hex and the binary is not run at all. The matrix above is the contract; this section adds no other fallback. (Boards with no engine installed at all keep today's separately labelled runner; that is not an esp32sim failure path.)
- Image refused: the reason from 5.3 is shown. A passed structural check is shown as "image shape OK", not as compatible.
- Wi-Fi, BLE, analog and timing are generic-model. S2 exposes no electrical or timing value to the solver (S3/S5), so no electrical claim is made in S2.
- Plan-doc wording fix to carry: S3 and classic boards use the interpreter in source mode, and binary-mode boards not on esp32sim use the limited generic-hex executor.

## 7. Threat points for Security
1. Renderer-chosen strings: the engine board name comes only from the tuple table; the worker rederives everything from `kind`.
2. Resources: global slots, fixed per-kind flash and PSRAM, declared memory max, terminal poison on trap.
3. User-supplied bootloader and image: hostile bytes, local simulation only, bounded, no upload, no redistribution, never called trusted.
4. ROM: only through the verified desktop path; never committed.
5. Engine log and error text: truncated, rendered as text.
6. JIT: caps from jitcap (see jitcap-v2).
7. No network, no nested worker, CSP unchanged from S1.

## 8. Test plan (tests first, mutation checks; all 3 gate parts on the exact sha)
- Matrix: one test per column and cell: A (including the missing-ROM STOPPED exception and the no-engine generic-hex case), B, C (start and running), D1 and D2 (nonzero load/boot/run returns, a rejected ROM load is STOPPED, one cleanup call allowed).
- Poison: section 4.2 call-count tests, all methods and cleanup paths, plus the mutation named there.
- Tuple: section 5.2 inconsistent tuples sent directly to the worker. Mutation: loosen the worker check to integer ranges and expect these to fail.
- Image: each rule in 5.3 with a failing sample (bad magic, wrong chip, bootloader walk past 0x8000, app walk past its partition, app walk past the file, table overlap, 4 KiB-aligned but not 64 KiB-aligned app offset, entry past flash, no factory/ota_0, truncated factory partition, partly present OTA slot, non-default table location, size limit), and passing samples with absent and blank OTA slots and a passing merged image built in the test from real hello_world data when present (skips LOUDLY with console.warn when absent).
- Chip ids read from the real images and compared to the table.
- Board map: `esp32s3` string is never sent (class B test with a fake returning 0); `none` boots on the real engine (skip loudly if absent).
- Hello world on both chips through the real path (needs ROM); records the final page count.
- Pins: classic outputs exclude 34..39; S3 max pin 48.
- No timing assertions.

## 9. Not done, not verified
- No S2 code. Windows and macOS never run. Real cargo build with linker max: not done. Post-boot heap growth of real firmware: not measured. Chip ids 0 and 9 not yet read from real images. Partition-table and signature-block rules are from the ESP-IDF formats as I know them; the code slice must check them against real images and the ESP-IDF documentation before they are final. Classic and S3 PSRAM rows: not designed.
