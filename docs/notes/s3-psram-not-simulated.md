# S3 PSRAM: measured, wired, and per board

Status: wired and measured on 2026-12-03 on Linux, with the pinned engine and the fetched toolchain. Generic-model; nothing
here is measured against silicon. Ledger: `mcu-psram-not-simulated` (closed, measured); `psram-partially-modelled` (open) for
what is still not there.

## What was wrong

- The option existed and was **on by default for every S3 board**: the checkbox is
  `src/components/SdkConfigModal.tsx` (`CONFIG_SPIRAM_SUPPORT`), the field is `psramEnabled` on `EspSdkConfig`
  (`src/types/circuit.ts`), and `getDefaultSdkConfig` sets `psramEnabled: board.kind.includes('s3') || board.kind.includes('cam')`
  (`src/catalog/mcuCatalog.ts`). Classic ESP32 boards default it off even when the module carries PSRAM.
- It **saved with the project**: `sdkConfig` is on the board record (`src/types/circuit.ts`) and survives the project
  export/import sanitiser (`src/services/exportService.ts`), and the folder save writes the whole project JSON
  (`src/services/projectFolders.ts`).
- It **had no consumer**. `psramEnabled` appeared in exactly those three places and nowhere else in `src`.
- The engine's PSRAM size came from the static kind tuple instead: `psramMb: 0` for `esp32-s3`, for `esp32-devkit-v1` and
  for the C3 in `src/simulation/esp32sim/engineKinds.ts`, and the worker refused any size that differed from the row.

Every S3 board started with the checkbox ticked, the setting followed the project to another machine, and the engine ran with
no PSRAM at all. A project that needed PSRAM behaved as if the memory was not there, and nothing named the option. The
owner's module is an N16R8 with 8 MB octal PSRAM, which is exactly the case that failed silently - and worse, that board's
kind (`esp32-s3-n16r8`) had no engine row at all, so it was not on the engine either.

## What is wired now

- **The size comes from the board's own card.** `BoardDefinition.psramKb` (`src/types/circuit.ts`) sits beside `flashKb` and
  `ramKb`, and each S3 board states it from its own spec line: the plain DevKitC-1 2048 (its card says "None (N8) or 2 MB
  (N8R2)"; the R2 module is the one that ships with PSRAM, so it behaves as 2 MB), the N16R8, the S3-CAM N16R8, the XIAO
  ESP32-S3, the Metro ESP32-S3 and the Nano ESP32 8192. The kind's row is the fallback for a card that states nothing.
- **The kind row says which sizes it accepts**: `psramMbChoices` (S3 rows `[0, 2, 8]`, the rest `[0]`), mirroring
  `cpuMhzChoices`. `src/simulation/esp32sim/workerEntry.ts` accepts any declared size and refuses anything else with "PSRAM
  size does not match the kind".
- **Every S3 board in the catalog has its own row and is a ROM kind**, so each one runs on esp32sim instead of the generic
  executor, with its own flash and its own drivable pins: `esp32-s3` (8 MB), `esp32-s3-n16r8` (16 MB), `esp32-s3-cam-n16r8`
  (16 MB, the camera and microSD pins stay drivable because they are GPIO when those are off), `xiao-esp32-s3` (8 MB),
  `metro-esp32-s3` (16 MB) and `arduino-nano-esp32` (16 MB). The octal part owns GPIO33-37, so 35/36/37 are not drivable on
  the two N16R8 rows: a sketch that drove GPIO35 used to blink in the app and be dead on the board.
- **The project's choice reaches the engine**: `workerPool.ts` sends the card's size, or `0` when the saved project has
  `psramEnabled: false`, and only when it differs from the row, so an untouched N16R8 project sends nothing. A card size the
  kind does not declare gets no worker at all rather than a size the engine would refuse. `asyncRunner.ts` carries it.

## What was measured

`firmware/psram/psram-probe.c` programs one MMU entry (`0x600C5000 = page 0 | 0x8000`, bit 15 marking the page as PSRAM),
writes 0xdeadbeef through the data-bus window at 0x3C000000, reads it back, and reports on GPIO2 high when the word came
back; GPIO4 goes high right after the store, so a run that traps on the store is distinguishable from one that reads
something else. `src/__tests__/psramWindow.test.ts` builds it with the pinned toolchain and runs it on the pinned engine.
Four runs, all measured on Linux:

- 8 MB PSRAM with the MMU entry: the store returned and the word written to 0x3C000000 read back (gpio2 high, gpio4 high).
- 2 MB PSRAM with the MMU entry: the same (gpio2 high, gpio4 high), so the plain DevKitC-1's 2 MB default is honoured.
- 8 MB PSRAM, no MMU entry: the store did not return and the word did not read back (gpio2 low, gpio4 low).
- psramMb 0 with the same MMU entry: the store did not return and the word did not read back (gpio2 low, gpio4 low).

The second line is the one that matters, and it claims less than it first looks: a program that skips the MMU mapping cannot
pass here, which is what the chip enforces. It does not follow that a program which passes here would run on the board - a
driver that never configures the PSRAM part over SPI passes here and would fail on silicon, because that path is not
simulated. The third line says the sdkconfig switch really reaches the engine.

The N16R8 kind, on a 16 MB / 8 MB engine, boots the register-level blink through its mask ROM
(`src/__tests__/esp32simN16R8Boot.test.ts`):

- `[measured, Linux] esp32-s3-n16r8 (16 MB flash, 8 MB PSRAM) boots through its mask ROM: ESP-ROM:esp32s3-20210327 / Build:Mar 27 2021 ; 5 edges, gaps 200064,199936,200064,199936 cycles`

## Engine patches: which check to run when

`npm run esp32sim:check-pin` (needs `ESP32SIM_DIR` on a local clone) applies every patch in `engines/esp32sim/pin.json`, in
order, to a throwaway worktree at the pinned commit: run it before pushing any engine patch and before trusting a re-pin.
`npm run esp32sim:fetch` is the install itself, and it now checks each patch before applying it and names the one that does not
fit, so a fresh install fails with the patch name instead of a half-applied tree. A patch's sha256 proves the file has not
changed, not that it applies: both checks exist because 0002 once carried 0001's hunks and every digest still matched.

## What is still not modelled (ledger `psram-partially-modelled`, worst first)

- **A cache error is now reported, and it stops the board.** With no MMU entry the bus records the fault
  (`esp32s3/src/bus.rs`, the write paths now record `Unmapped` for an address nothing answers rather than merging it with
  read-only) and the core takes the architectural load/store exception, which is why the probe's store never returns. The
  engine's ABI now hands that fault to the app (`esp32sim_take_fault`, patch 0002): the serial monitor shows one line naming
  the exact address and the cause, and the board stops there, so firmware cannot carry on past an access the real chip would
  have faulted on. An access inside a cache window (data bus 0x3C000000-0x3DFFFFFF, instruction bus 0x42000000-0x43FFFFFF) is worded as a
  cache error: `esp32sim: cache error: the CPU wrote to 0x3c000000, where the cache MMU has no usable page for it (no entry was
  mapped, or the entry points past the memory this board has); the board stopped there.` The engine gives one cause for both (no
  page returned), so the line does not split them. The measured probe asserts it on a real fault (S3, Linux); QA measured the same line on all six PSRAM rows. Non-cache control, measured by QA: a store to 0x20000000, where nothing on this board answers, gives the plain "no memory or device on this board answers" line with no "cache" in it. (0x50000000 is not a valid example: it is RTC slow memory on the S3 and the store proceeds.) `[measured, Linux] esp32sim: cache error: the CPU wrote to 0x3c000000, where the cache MMU has no usable page for it (no entry was mapped, or the entry points past the memory this board has); the board stopped there.` The control is the same probe with the MMU entry programmed: no line, the store
  returns and the board keeps running. A fault with no recorded cause is not worded at all, and a cause code the engine does
  not define is refused rather than described. **S3 only:** `take_fault` is implemented in `esp32s3/src/soc.rs`; the classic
  ESP32 and the C3 record `last_fault` but do not implement it, so on those chips an unmapped store still prints nothing and
  the board keeps running. `esp32-devkit-v1` runs on esp32sim, so a user there reads silence as "no fault" (ledger
  `fault-surface-s3-only`).
- **Octal versus quad.** The engine has a size, not a mode: PSRAM over the SPI peripheral, the commands a driver uses to
  configure the part, is not simulated, so octal and quad behave the same here.
- **The CAM kind cannot tell camera-on from camera-off.** Its row keeps the camera's data pins drivable because they are
  ordinary GPIO when the camera is off, and the engine kind is one list per board: turn the camera on in a project, drive one
  of its data pins, and it still works here while it is dead on the board (ledger `s3-cam-pins-shared-with-camera`).
- **Classic boards still have none.** `esp32-devkit-v1` and the C3 rows keep `psramMb: 0`, so the checkbox is still inert on
  them (it defaults on for `cam` boards, which are classic), and a board kind with no engine row at all still runs the
  built-in executor (ledger `esp32-cam-s2-no-rom-kind`) - the modal says so rather than promising PSRAM.

## What the UI says now

The sdkconfig modal carries a line beside the checkbox, not a tooltip, and it names the board's own number: "Simulated on
this board: 2 MB of PSRAM in the cache window at 0x3C000000, reachable once firmware maps it with an MMU entry; untick to run
the board with none. PSRAM over the SPI peripheral is not simulated. Known gap `psram-partially-modelled`." On a chip the
engine gives no PSRAM it says "No PSRAM on this board: the engine runs it without PSRAM, so ticking this changes nothing."
On a kind with no engine row it says the board does not run on the esp32sim engine yet, so PSRAM is not simulated there and
the option changes nothing: the first sentence is gated on the row existing, not on the card stating a size.

`src/__tests__/sdkPsramClaim.test.ts` holds that line to the ledger and to the cards: the closed row must record the
measurement above, the row the modal names must be open, each S3 board must state its PSRAM, and the chips without PSRAM must
still carry none.
