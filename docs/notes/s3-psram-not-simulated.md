# The S3 PSRAM window, measured and wired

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
  for the C3 in `src/simulation/esp32sim/engineKinds.ts`, and the worker refused any size that differed from the row
  ("PSRAM size does not match the kind", `src/simulation/esp32sim/workerEntry.ts`).

Every S3 board started with the checkbox ticked, the setting followed the project to another machine, and the engine ran with
no PSRAM at all. A project that needed PSRAM behaved as if the memory was not there, and nothing named the option. The
owner's module is an N16R8 with 8 MB octal PSRAM, which is exactly the case that failed silently.

## What is wired now

- `src/simulation/esp32sim/engineKinds.ts`: the `esp32-s3` row carries `psramMb: 8`, the N16R8 module's 8 MB octal part. The
  tuple is per chip, not per board, so every S3 board gets that size and it does not follow the board's module variant.
- `src/simulation/esp32sim/workerPool.ts`: a board whose saved `sdkConfig.psramEnabled === false` sends `psramMb: 0`; an
  untouched project sends nothing and takes the row's size. Only a kind whose row carries PSRAM can be switched off.
- `src/simulation/esp32sim/workerEntry.ts`: the worker accepts the row's size or an explicit `0` when the row carries PSRAM,
  and forwards `psramMb` to the engine. Any other number is still refused with "PSRAM size does not match the kind".
- `src/simulation/esp32sim/asyncRunner.ts`: carries `psramMb` to the worker.

## What was measured

`firmware/psram/psram-probe.c` programs one MMU entry (`0x600C5000 = page 0 | 0x8000`, bit 15 marking the page as PSRAM),
writes 0xdeadbeef through the data-bus window at 0x3C000000, reads it back, and reports on GPIO2 high when the word came
back. `src/__tests__/psramWindow.test.ts` builds it with the pinned toolchain and runs it on the pinned engine. Three runs,
all measured on Linux:

- 8 MB PSRAM with the MMU entry: the store returned and the word written to 0x3C000000 read back (gpio2 high, gpio4 high).
- 8 MB PSRAM, no MMU entry: the store did not return and the word did not read back (gpio2 low, gpio4 low).
- psramMb 0 with the same MMU entry: the store did not return and the word did not read back (gpio2 low, gpio4 low).

GPIO4 is driven high by the probe immediately after the store, so a run that traps on the store is distinguishable from one
that reads something else. The second and third lines are the trap case: without a mapping the store itself does not come
back.

The second line is the one that matters, and it claims less than it first looks: a program that skips the MMU mapping cannot
pass here, which is what the chip enforces. It does not follow that a program which passes here would run on the board - a
driver that never configures the PSRAM part over SPI passes here and would fail on silicon, because that path is not
simulated. The third line says the sdkconfig switch really reaches the engine.

## What is still not modelled (ledger `psram-partially-modelled`)

- **Octal versus quad.** The engine has a size, not a mode: PSRAM over the SPI peripheral, the commands a driver uses to
  configure the part, is not simulated, so octal and quad behave the same here.
- **A cache error is not reported.** With no MMU entry the bus reports `Fault::Unmapped` (`esp32s3/src/bus.rs:750`) and the
  core takes the architectural load/store exception (`emu-core/src/core.rs:9-11`: "an architectural exception was taken
  (vectored); emulation continues normally"), which is why the probe's store never returns. But nothing turns that exception
  into something a user sees: firmware with no handler vectors into whatever is there and the run carries on, so a board that
  hit an unmapped PSRAM window looks idle rather than reporting the error. Measured: the run does not stop within two million
  cycles. (An earlier version of this note said the read silently returned a different value; that was wrong, and the probe's
  GPIO4 line is what corrected it.)
- **The size is fixed per chip.** The `esp32-s3` row says 8 MB whatever module the board carries, so a plain N8 DevKitC-1,
  whose catalog spec line says "None (N8) or 2 MB (N8R2)", is given the same 8 MB.
- **Classic boards still have none.** `esp32-devkit-v1` and the C3 rows keep `psramMb: 0`, so the checkbox is still inert on
  them (it defaults on for `cam` boards, which are classic).

## What the UI says now

The sdkconfig modal carries a line beside the checkbox, not a tooltip: "Simulated on the ESP32-S3: 8 MB in the cache window
at 0x3C000000, reachable once firmware maps it with an MMU entry; untick to run the board with none. Every ESP32-S3 board
gets 8 MB here, including modules with none or 2 MB, other chips still run with none, and PSRAM over the SPI peripheral is
not simulated. Known gap `psram-partially-modelled`."

`src/__tests__/sdkPsramClaim.test.ts` holds that line to the ledger: the closed row must record the measurement above, the
row the modal names must be open, the S3 tuple must carry 8 MB, and the chips without PSRAM must still carry none.
