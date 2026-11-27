# Build boundary for compiling a sketch to an ESP32-S3 image (design note, no code)

Status: proposal. Option A is Main's working assumption. The final call is Ahmed's, because it makes users install a toolchain. Nothing here is implemented.

## Goal
Let a user run an Arduino sketch on the emulated Xtensa CPU (esp32sim) by building it to a merged flash image, the same kind of image `validateMergedImage` already accepts for `esp32-s3`.

## Feasibility check (2026-11-27, Linux sandbox, not Windows or macOS)
- arduino-cli 1.6.0 plus the Espressif `esp32:esp32` core compiled a blink and Serial sketch for `esp32:esp32:esp32s3` with `-e` in about 55 s on one CPU.
- The output included `*.merged.bin` (4 MiB, chip id 9 in the header).
- `validateMergedImage` returned ok for it against the `esp32-s3` kind tuple.
- Booting that image in esp32sim is UNVERIFIED: no engine or ROM was installed there.
- The core and toolchains were about 2.4 GB on disk. Windows and macOS are unverified.

## Boundary rules
1. The compiler is never bundled or downloaded by the app on its own. The user picks an absolute path to their own `arduino-cli`. Nothing is searched on PATH.
2. Spawn with `shell: false`, an argument array, and a fixed subcommand set (`compile` with the fixed FQBN, `-e`, `--output-dir` inside an app-owned temp directory).
3. Minimal environment: only what arduino-cli needs (HOME or the data dirs, PATH to system essentials). No tokens, no app secrets, no inherited env.
4. Bounds: wall-clock timeout, output size cap, log size cap, and a cap on the produced image size. On any bound, kill the whole process tree.
5. The renderer only says "build this project". It never sends a path, an argument, an FQBN or an environment. The main process owns all of those.
6. Per-project consent: the first build of a project asks the user, because a sketch build runs code from installed platform packages and platform.txt hooks.
7. Downloads (the esp32 core, about 2 GB of downloads and 2.4 GB on disk) use arduino-cli's own index and download mechanism, only after the user agrees, with the size shown first, and the download is cached so it happens once per user, not per project. The app adds no other network path.
8. The built image goes through `validateMergedImage` before it reaches the worker. A failed image is a loud error, never a fallback to behavioural mode without a badge.
9. Output files are read from the app-owned directory only. Symlinks are rejected.

## Known problems
- platform.txt prebuild hooks run bash. On Windows this needs a shell the user may not have. UNVERIFIED how arduino-cli 1.6.0 handles it there.
- Licences: arduino-cli is GPL-3.0 and the Espressif Arduino core is LGPL-2.1. Because the user installs them and we only spawn them, we do not link or ship them. Ahmed should confirm this reading. The toolchain licences were not audited here.
- The first build is slow and large. The UI must show progress and allow cancel.
- Libraries a sketch uses are installed by the user in arduino-cli, not by us.

## Sources opened 2026-11-27
- https://github.com/arduino/arduino-cli/
- https://docs.arduino.cc/arduino-cli/commands-reference/arduino-cli_compile
- https://docs.arduino.cc/arduino-cli/platform-specification
- https://espressif.github.io/arduino-esp32/package_esp32_index.json
- https://github.com/espressif/arduino-esp32/blob/master/platform.txt
- https://github.com/espressif/arduino-esp32/blob/master/LICENSE.md
