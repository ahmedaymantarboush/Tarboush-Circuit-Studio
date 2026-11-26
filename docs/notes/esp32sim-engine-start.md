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
