# esp32sim engine: when it runs and what is checked

The optional esp32sim engine runs a board only when all of these hold: the engine is installed and its files match the recorded hashes, the board is an ESP32-C3 or C3 SuperMini, the board is in firmware-binary mode, and the loaded image passes the structural check below. Anything else keeps the runner the board had before.

## What the image check covers (structural only)

Raw `.bin` format, recorded size equal to the byte count, 24 bytes to 4 MB, every value a byte, app-image magic 0xE9, chip id 5 (ESP32-C3) at offset 12, a nonzero entry point, at least one segment, and every segment header and body inside the file.

It does not cover: a segment-count limit, load-address ranges, the image checksum byte, or the optional SHA-256 trailer. It does not prove the firmware is trusted or correct. The engine decides whether the image boots.

## Fallback

A refused image, a failed worker start, a worker error, or a rejected readiness promise all give one loud "Sim" notice and the limited built-in executor. The built-in executor never receives unchecked `firmware.blocks`: blocks are capped (4096 blocks, 4 MB in total, byte values, 32-bit addresses) and replaced by an empty list with a notice if they fail. After the runner is disposed, a late failure creates nothing.

## Badge

The engine name shown next to the emulation badge comes from the runner that was actually created (`engineName`), never from the eligibility check.

Windows and macOS are unverified until a person runs them.

## Memory maximum and what is still UNVERIFIED

- The installer declares a linear-memory maximum (pin.json `memoryMaxPages`, 2048 pages = 128 MiB) in the installed wasm and checks it with `WebAssembly.validate` before writing install.json. The app refuses a module that does not define exactly one non-shared 32-bit memory with a declared maximum within that ceiling.
- UNVERIFIED: what the real engine does when `memory.grow` fails at the maximum (trap, abort, or a stopped board). It has not been run to the limit. The Xtensa slice (S2) must test this and surface it as a stopped board with a clear reason, not as a silent success.
- Found while measuring: on the pinned wasm, `esp32sim_new` for board `esp32s3` returns handle 0 (no emulator). S2 must handle it; today only the C3 kinds are activated, so nothing reaches it.
