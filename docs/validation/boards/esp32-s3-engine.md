# Validation card: ESP32-S3 run engine (esp32sim, merged flash image) (engine)

## Part

- Catalog kind: `esp32-s3` (engine board `none`, the bare ESP32-S3; the `esp32s3` board name is not an engine board).
- What this card covers: the optional esp32sim engine running a user-supplied merged flash image of an ESP32-S3 through the pinned mask ROM. It does not cover source sketches: those still run on the source interpreter, which is not the real chip.

## Accuracy label

`generic-model`

## Sources

- esp32sim, https://github.com/mikroverk/esp32sim, MIT, pinned commit b27f72a06f2c162ac75c7ddb5daa16a274abd05a (`engines/esp32sim/pin.json`, ledger). Third-party engine, built from source by `npm run esp32sim:fetch`. Its claims about S3 coverage are upstream's; we did not reproduce them.
- Espressif esp-rom-elfs, https://github.com/espressif/esp-rom-elfs, Apache-2.0, release 20260528, archive and per-ELF SHA-256 pinned in `engines/esp32sim/pin.json` (ledger). Never committed. The desktop serves `esp32s3_rev0_rom.elf` only when its size and hash match that pin.

## Model

- An S3 board in firmware-binary mode uses the engine only when all hold: the engine is installed and verified, the desktop returned the pinned S3 ROM, and the loaded file passes the merged-image shape check (bootloader at 0, partition table at 0x8000, factory or ota_0 app, chip id 9). When the engine is installed and any of these fails (the ROM is missing or failed its check, the image is refused, the runner cannot start, or the engine fails while running), the S3 is stopped: nothing steps, no pin moves, and one Sim notice names the cause. It does not fall back to the built-in executor. When the engine is not installed the S3 stays on the limited built-in executor, and only the badge says so (no engine-unavailable Sim notice; a firmware-block validation notice can still appear when the blocks are bad).
- ROM transport: one fixed desktop call with no arguments, answered only to the app frame, hash and ELF checked against `pin.json` before the bytes leave the main process. The desktop's reply to a failed ROM call is one of three fixed path-free messages (the app code receives it, but the board's Sim notice does not show it, see Known limits): two for a failed load ("The ESP32-S3 ROM is not installed." when the file is missing, "The ESP32-S3 ROM failed its check." for any other failure) and a third configuration message ("The ESP32-S3 ROM is not configured.") when the desktop has no ROM directory or policy. The renderer never supplies a path, a name or a hash. The worker accepts a merged kind only with a ROM.
- Pins: the S3 row of `KIND_TUPLES` (GPIO 0 to 21 and 26 to 48). This is the physical range, not a module pin map.
- The badge names the engine that actually runs.

## Test cases

- `src/__tests__/esp32simS3Activate.test.ts`: S3 choice needs engine, ROM and merged image; merged-image validation on S3 and the C3 raw image unchanged; the init message carries kind, engine board `none`, the ROM and the S3 pins, and a C3 init carries no ROM; refused images and missing ROMs stop the board with a Sim notice; a stale ROM is cleared; the pool makes no worker without a ROM.
- `src/__tests__/esp32simSelect.test.ts` and `src/__tests__/esp32simStart.test.ts`: the engine choice, the stopped board and its Sim notice, and the fallback when the engine is absent.
- `src/__tests__/esp32simRomIpc.test.ts`: the ROM channel, origin, arguments, changed or missing ROM, missing policy, and the repo pin policy.
- `src/__tests__/esp32simMergedImage.test.ts` and `src/__tests__/esp32simKinds.test.ts`: merged-image rules and kind rows (already landed).

## Known limits

- UNVERIFIED: no real S3 firmware was booted for this card. The engine and ROM are not installed in the build environment (no Rust toolchain, no `esp32sim:fetch`), so the real-engine tests (`esp32simMergedBoot`, `esp32simS3Sample`) were skipped loudly. Selection, validation, ROM transport and fallback are tested with fakes only.
- UNVERIFIED: ESP image chip id 9 for the S3 comes from the ESP-IDF header per the kind row; it is not read from a real image here.
- UNVERIFIED: speed on heavy firmware, and the upstream claims about S3 peripherals.
- Not modelled or not wired: classic ESP32 (this card covers the S3 only: in the tree this card describes, the engine's ROM-backed kinds list holds only the S3, so a classic ESP32 image stays on the built-in executor; a separate classic ROM channel is pending and will change that, after which a classic board with the engine installed and its ROM missing is stopped, as the S3 is, and this line must be revised then), sketch compilation, UART pad waveforms, ADC calibration. The engine is third-party and not validated against silicon by us.
- The desktop reads `engines/esp32sim/pin.json` next to the app. If it is missing, the desktop's ROM call answers "The ESP32-S3 ROM is not configured." (that text is the desktop reply; the page does not show it). With the engine installed the S3 is stopped, and the board's Sim notice says "the pinned ESP32-S3 ROM is missing or failed its check" for every ROM failure alike (not installed, failed its check, not configured), because activateEsp32sim does not pass the reply text on. The one other wording is "this desktop build cannot supply the ESP32-S3 ROM", used when the desktop has no ROM call at all (an old desktop build). The built-in executor applies only when the engine is not installed.
- Windows and macOS are unverified.

## Status

draft, reviewer: pending QA, date: 2026-11-27
