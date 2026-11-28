# esp32sim engine: build provenance record (Linux, one build environment)

Status: record only. Nothing here is enforced in code. No binary is committed. Windows, macOS and real Electron are UNVERIFIED.

This note records what the real ESP32 engine looked like when it was built and tested once on Linux, so a later change can be compared to it. The hashes below depend on the build environment (compiler version, operating system). Another toolchain can give different bytes. They are a check to compare against, not a download pin. Strict enforcement should wait until the toolchain is frozen and a test shows that a wrong hash is refused.

## Sources (pinned in engines/esp32sim/pin.json)
- Engine source: https://github.com/mikroverk/esp32sim.git at commit b27f72a06f2c162ac75c7ddb5daa16a274abd05a (MIT). The build script checks that HEAD equals this commit before building.
- Patch applied: engines/esp32sim/patches/0001-wasm-gpio-pin-bridge-abi.patch, sha256 5f6f66f55bf8178d86530836c29dc8e099e6c5529ff7672e7328de829f4b2570 (checked against pin.json before applying).
- Mask ROMs (Apache-2.0, esp-rom-elfs release 20260528, never committed): archive sha256 caa463d3cbef2430a5a35847c1d9f2f152403b17a802050927ff60c8da54fe46.
  - esp32s3_rev0_rom.elf, 949552 bytes, sha256 c0ce0f338d1de1bdc6efbef1591779a2a42c1ab7d759d3c6ae8ae63a7dd34cfd
  - esp32_rev300_rom.elf, 857500 bytes, sha256 920b70635440517866aab2230964a570d2cf2b676658d93c52fbac108c1cca31

## Build environment
- Linux x86_64, target wasm32-unknown-unknown.
- rustc 1.100.1 (20ddd0171 2026-11-25), cargo 1.100.1 (3acc79c0c 2026-11-05), installed with rustup (minimal profile, stable).
- rustup-init came from https://static.rust-lang.org/rustup/dist/x86_64-unknown-linux-gnu/rustup-init, sha256 b1c8cb14e30889e7e2999e6b69e62d9e9b9ffc0f4df8180564d306d9680e6c55, which matched the .sha256 file published beside it.
- Built with `npm run esp32sim:fetch` (scripts/fetch-esp32sim.mjs) using tools/wasm-build.sh from the pinned source.

## Outputs
Two separate builds gave identical bytes.
- Raw built esp32sim.wasm (4,855,096 bytes): 5242508d8a47dd7c55f0429143e039b95d4de8bc2b3e00d06e1fd5948b1c883d. It declares no linear-memory maximum.
- Installed esp32sim.wasm: 277e787f074d3fb2ddc3f66997b0d2f3de6b9f9dbb38d726b3ecc84f5d67d293. This is the raw file after the install step declares a memory maximum of 2048 pages (see pin.json `memoryMaxPages`; the rewrite is done by scripts/wasm-limits.mjs). It is the file the app loads. install.json stores both hashes as `builtSha256` (raw) and `files` (installed).
- jit.mjs (1793 bytes): a759ae4a3d1ca6ddd91259ede39e34ebda45ff7ccb9c4ceeff0d1423f44ac294, copied from the pinned source.

## Tests run against this build (Linux, integration 52f1116)
All 36 src/__tests__/esp32sim*.test.ts files with ESP32SIM_DIR set to the source checkout: 35 files passed, 1 file skipped. 601 tests passed, 2 skipped, 0 failed. The 2 skipped tests are both in esp32simDebugOldWasm.test.ts and need ESP32SIM_OLD_WASM (an older wasm without the debug exports); that variable was not set, and the test prints a loud skip.

Measured, one run each:
- Classic ESP32 hello sample: 2935 characters on uart0 in 80M cycles, the app printed "Hello world", 413 wasm pages after boot.
- ESP32-S3 hello sample: 3126 characters on usb in 80M cycles, "Hello world" printed.
- Flash sizes: S3 8 MB flash 634 pages after boot, classic 4 MB flash 413 pages (40M cycles each).
- Wrong ROM: the classic engine with the S3 ROM failed, and the S3 engine with the classic ROM failed.

## What this does not show
- Only one operating system and one toolchain version were used.
- The build is reproducible on that machine only.
- The model is a generic one, not a cycle-exact chip.
