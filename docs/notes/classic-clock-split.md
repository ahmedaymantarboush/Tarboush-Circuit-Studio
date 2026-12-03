# Classic ESP32: the clock we report is now the clock the core runs at

Release note for the engine pin change (patch 0003) and the TypeScript split that goes with it. Generic model, Linux only.
Windows, macOS and real Electron are UNVERIFIED.

## What changed, in plain words

Classic firmware timing was already right for the clock the core actually runs at; what was wrong was that we reported a clock
the core was not running at, and that is why a UI reading 240 MHz next to a 40 MHz core is a defect even when every delay is
correct.

- Only the reported CPU clock on the classic changes: 240 MHz becomes 40 MHz until the app programs the PLL (then 80, 160 or
  240 MHz, following the registers). The S3, C3, C6 and P4 are untouched.
- Timing in ticks and in seconds does not move. A 200,000-ccount delay took 5.000065 ms of emulated time before and takes
  5.000065 ms now (the blink's pad edges, 1,200,006 ticks apart, are 5.000025 ms: the same delay averaged over pad toggles instead of a CCOUNT window).
- The engine counts bus cycles in a fixed 240 MHz reference tick. Seconds come from ticks divided by `refHz`, never by the live
  CPU clock. `WasmEmulator.hz` stays the reference rate, so every existing consumer is unchanged; `cpuHz()` is the live clock.
- The pinned "classic timing defect" test was flipped on purpose. Old assertion: ratio between 5.5 and 6.5, framed as a defect.
  The measured ratio did not move (6.0000); it now asserts 240 MHz / 40 MHz = 6.

## What you will and will not see

This is an API-level change today. No panel shows the engine clock (the catalog text reads `clockMhz`, a different number) and nothing
outside tests calls `cpuHz()` yet, so nobody sees a different number on screen because of this. Showing the clock somewhere is a
separate product decision.

## You must reinstall the engine

The engine pin changed again: `engines/esp32sim/pin.json` went from two patch entries to three (0003 sha256
544f9fdc8875f7cd30c70aef86ac30481dadea676b223a93e837a844cb02ec34; 0001 and 0002 digests are unchanged). After pulling this, run

    npm run esp32sim:fetch

An engine installed before this change lacks the new `esp32sim_ref_hz` export. The app refuses it at the module check with a
message that says to run that command. That the message reaches the screen is not yet verified (ledger row
`engine-stale-install-message-not-on-screen`).

## Not claimed

- `esp_rom_delay_us` was not measured and is not claimed anywhere.
- A real flashed bare-metal board's clock out of reset is a separate question, asked of the MCU agent, not part of this change.
- Reset: boot() again on one instance models a software CPU reset, where the clock configuration survives (the IDF bootloader skips its clock init when the reset reason is a software CPU reset and APB is already up). A power-on reset, which returns to 40 MHz, is not modeled by this API; it would be a new call that names the reset.
- The wifi/i2s/ble timing conversions stay on the 240 MHz reference rate. There is no test hook for the wifi model, so that is checked by reading, not by a test.

## A separate bug found on the way: the app image checksum

While testing PLL writes, one combination (PLL select 0) never produced a pin edge and the core sat at 40 MHz. It looked like an
emulator hang. It was not: `appImage()` in `scripts/xtensa-blink.mjs` placed the image checksum at `Math.ceil(len / 16) * 16 - 1`.
When the body length is already a multiple of 16 that index is the last data byte, so the checksum overwrote it, no longer matched,
and the ROM rejected the image and rebooted forever at its 40 MHz reset clock. No error is shown. Fixed: the checksum byte now
sits after the body (`len + 15 - (len % 16)`, identical for every other length). The old comment claimed the layout was "checked
at two code sizes (119 and 195 bytes)"; both are 7 and 3 bytes past a multiple of 16, so neither could hit the case.

Scope: any image built by that function whose body length is a multiple of 16 failed to boot silently, on every chip it targets,
and the user would see a board resetting in a loop at its reset clock. In this repo that is the test and sample blink builder; the
test `the app image checksum byte sits after the body` pins lengths 32, 64 and 96 (multiples of 16) and others. Other callers (the psramWindow and unmappedFault probe builds) were measured by Security: bodies of 152 and 172 bytes, not multiples of 16, as are the blink builds at every other setting (148 and 212); only the classic PLL 0 blink (208) was, so no earlier result rested on a bad image. scripts/dist.mjs does not call appImage (its grep hit is the Electron AppImage file type).
