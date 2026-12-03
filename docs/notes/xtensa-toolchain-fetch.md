# Xtensa toolchain fetch script: design before code

Status: design only. No script, no download, no pin values yet. Owner: MCU emulation team. This note exists so the
script that follows has its conditions written down where a reviewer can check the code against them, and so the two
values it cannot invent (the release version and its SHA-256) are named as things a verified download must produce.

Closes nothing on its own. The ledger row `mcu-no-xtensa-compiler` stays open until a blink for the ESP32-S3 and the
classic ESP32 is compiled from these artifacts and its blob hash recorded.

## Why a script at all

Only the C3 has firmware compiled from source in the gate today; the S3 and classic pins are checked with a shipped
IDF hello_world. Compiling for Xtensa needs a toolchain we do not have, and the toolchain is far too large to commit
and is GPL (compiler, with the runtime exception) plus GPL binutils. So it is fetched, verified, used, and never
shipped: the app stays free of it, the repo carries the recipe rather than the bytes.

## Conditions the script must meet

From the project's written rules for the engine (`scripts/fetch-esp32sim.mjs`, `engines/esp32sim/pin.json`) and the
lead's conditions of 2026-12-03:

1. Official Espressif artifacts only: the release host the project itself publishes from, https, nothing mirrored.
2. The version and SHA-256 are pinned in `docs/ledgers/sources.json` (URL, version, hash, licence, date) and in a pin
   file the script reads; the script never takes a hash from the same download or manifest as the bytes it checks.
3. The publisher's own checksum is cross-checked against the pinned value, then the SHA-256 of the downloaded bytes is
   checked. A mismatch stops the run and deletes what was downloaded; nothing is extracted or used.
4. No `curl | sh`, no installer, no `sudo`. Extraction is our own reader, rejecting absolute paths, `..` components and
   symlinks that resolve outside the target, with a cap on compressed and expanded bytes, into a cache directory
   outside the repo. The toolchain is never committed and never bundled.
5. The build runs unprivileged with no network, and the compile step is one recorded command.
6. What lands in the repo is the source of the blink, the exact build command, and the SHA-256 of the compiled blob -
   not the blob's provenance by assertion, but by those three things together.
7. The script is reviewed by Security before it is used; the sha of the branch that adds it goes to Security, not the
   binary.

## Verification order (fail closed at each step)

pin loaded and validated -> cache hit checked against the pin (a cache is not trusted because it exists) -> download
with size cap -> publisher checksum -> pinned SHA-256 -> bounded safe extraction -> artifact structure check (expected
directories and the compiler binary, no unexpected absolute links) -> build with network disabled -> blob SHA-256
recorded -> blob kept out of the repo.

## Tests the script needs (node, no network)

- A pin with a missing or malformed field is refused before any download.
- A checksum mismatch (fixture bytes against a wrong pin) refuses and leaves no extracted tree, and the temp download
  is gone.
- A tar fixture with an absolute member path, with `..`, and with a symlink pointing outside the target: each refused.
- A compressed or expanded size over the cap: refused.
- A cache entry whose bytes do not match the pin: refused, not reused.
- The build step runs with no network (the compile command is fixed, and the test asserts the environment it runs in).
- `scripts/check-ledgers.mjs` sees the new `sources.json` entries and their licences.

## Open, and honestly not settled here

- The exact release to pin. Espressif's Xtensa toolchain release names, sizes and hashes must come from a real verified
  download in our environment; inventing a version or a hash here would be the exact failure this script exists to
  prevent. First run of the work after this note: pick the release, download it once under these conditions, and record
  what the download actually produced.
- Licence position. The compiler and binutils are GPL with the runtime exception, the Arduino-ESP32 core is LGPL-2.1 and
  is blocked by the repo's ledger rule until the project makes an explicit decision. A blink built against the Arduino
  core would embed LGPL code; a bare IDF or register-level blink avoids that. This note assumes the latter and says so
  plainly rather than leaving it implicit.
- Whether the blink blob is committed at all, or only rebuilt on demand from source plus the recorded command. Current
  leaning: committed only if it is small, with its source, command and hash beside it; otherwise rebuilt.
