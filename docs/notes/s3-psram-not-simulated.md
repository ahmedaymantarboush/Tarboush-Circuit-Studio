# PSRAM is an option the engine does not have

Status: found by reading the code on 2026-12-03, not by running firmware. Generic-model; nothing here is measured against
silicon. Ledger: `mcu-psram-not-simulated` (open).

## What the code says

- The option exists and is **on by default for every S3 board**: the checkbox is
  `src/components/SdkConfigModal.tsx` (`CONFIG_SPIRAM_SUPPORT`), the field is `psramEnabled` on `EspSdkConfig`
  (`src/types/circuit.ts`), and `getDefaultSdkConfig` sets `psramEnabled: board.kind.includes('s3') || board.kind.includes('cam')`
  (`src/catalog/mcuCatalog.ts`). Classic ESP32 boards default it off even when the module carries PSRAM.
- It **saves with the project**: `sdkConfig` is on the board record (`src/types/circuit.ts`) and survives the project
  export/import sanitiser (`src/services/exportService.ts`), and the folder save writes the whole project JSON
  (`src/services/projectFolders.ts`).
- It **has no consumer**. `psramEnabled` appears in exactly those three places and nowhere else in `src`.
- The engine's PSRAM size comes from the static kind tuple instead: `psramMb: 0` for `esp32-s3`, for `esp32-devkit-v1`
  and for the C3 in `src/simulation/esp32sim/engineKinds.ts`, and the worker refuses any size that differs from the row
  ("PSRAM size does not match the kind", `src/simulation/esp32sim/workerEntry.ts`).

## What that means for a user

Every S3 board starts with the checkbox ticked, the setting follows the project to another machine, and the engine runs
with no PSRAM at all. A project that needs PSRAM therefore behaves as if the memory is not there, and nothing names the
option. The owner's module is an N16R8 with 8 MB octal PSRAM, which is exactly the case that fails silently.

This is a different failure from the one Velxio shows: there the option is real and the message does not point at it; here
the option is inert, so there is nothing to point at.

## What the UI says now

The sdkconfig modal carries a line beside the checkbox, not a tooltip: "Not simulated yet: the engine runs with no PSRAM on
any chip, so this option changes nothing. Known gap `mcu-psram-not-simulated`."

## Before wiring it

- Check the octal addressing in the engine first: which window the emulated PSRAM answers in, and whether it must answer at
  the octal addresses rather than the quad ones. A size that lies about its addressing is worse than no PSRAM.
- Then boot a PSRAM-init image on the S3 kind and read the serial, so the current symptom is pinned by measurement.
- Close the ledger row when the wiring lands, and delete the pinning test in `src/__tests__/sdkPsramClaim.test.ts` that
  asserts the option is inert.
