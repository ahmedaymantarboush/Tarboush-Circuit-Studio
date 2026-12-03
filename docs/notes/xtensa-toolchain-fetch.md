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

## The release: which one, and why (2026-12-03)

First, the finding that decides the rest. No ESP-IDF version is pinned anywhere in this repo. The one IDF build path,
`server/idfBuild.mjs`, deliberately builds with the user's own installed ESP-IDF (`IDF_PATH` in the local settings) and
reads `ESP_IDF_VERSION` at run time; it pins nothing and is not meant to. So a blink cannot inherit an IDF version from
the repo, and choosing a toolchain "to match our IDF" would be choosing against a version we do not have.

That settles the shape of the blink rather than the toolchain: it is register-level, needs the compiler and binutils and
no IDF headers, and therefore no Arduino-ESP32 core and no LGPL question. If an IDF-built blink is ever wanted, pinning
an IDF release comes first, and the toolchain line follows from it - in that order, not the other way round.

With no IDF constraint, the toolchain is chosen on its own merits: a current stable line whose assets publish checksums.

- Release: crosstool-NG tag `esp-16.2.0_20261109`, published 2026-11-10T14:07:21Z, `prerelease: false`, `draft: false`.
- Why this one: it is the current stable line (GCC 16.2, dated 2026-11-09), and every asset in it publishes a sha256
  digest in the release metadata, so the pinned value can be cross-checked against a value that did not come down with
  the bytes. The newest tag is not the reason it was chosen; publishing checksums is.
- Asset for this environment: `xtensa-esp-elf-16.2.0_20261109-x86_64-linux-gnu.tar.gz`, GitHub-published digest
  `sha256:ba3da4d9459bedc951793220bbb57cdaa21a5e9c6e3d292aaece7fda451c74b9`. The gzip twin is the one pinned because
  Node's zlib decompresses gzip in-process with a bounded output length; the xz twin is not used and is not recorded
  here, so nobody later reaches for the wrong one.
- Ruling, stated rather than implied: this fetch builds a blink on a Linux x86_64 host only. It is not a general
  installer, and no Windows or macOS host is supported by it - those stay UNVERIFIED, as everything in this area does.
- Verified from the bytes (2026-12-03): the official asset was downloaded in our build environment, 169,923,417 bytes,
  and sha256 of those bytes is ba3da4d9459bedc951793220bbb57cdaa21a5e9c6e3d292aaece7fda451c74b9 - exactly the digest
  GitHub publishes for the asset. That makes it verified-from-bytes, and it becomes a pin when it is written into
  `docs/ledgers/sources.json` with its licence and date; until then it is a verified candidate.
- Expanded size, measured: streaming gunzip of the real asset produces 581,447,680 bytes (555 MiB), a 3.4:1 ratio. A
  512 MiB expanded cap therefore refused the real toolchain outright - a bound that refuses the real artefact is a wall,
  not a bound. The caps are now 2 GiB expanded, a 20:1 compression-ratio ceiling checked while decompressing, and the
  compressed-byte cap on the input; the ratio catches a bomb and the absolute cap catches a legitimate giant, and neither
  is relied on alone. Decompression streams to a temp file rather than holding both buffers, and the sha256 of the
  compressed bytes is checked before anything is decompressed. They were read from the release metadata through the assets
  endpoint (`/releases/440443109/assets`, pages 2 and 3, parsed as JSON rather than read as a truncated blob). A pin is
  written only after the script's own verified download produces the same bytes, cross-checked against Espressif's own
  `.sha256` asset for that file as well. If the two disagree, the run stops and the lead hears about it; a second mirror
  is not tried.

## Open, and honestly not settled here

- The pin itself. The release and asset are chosen above; the hashes stay candidates until the script's own download
  reproduces them and Espressif's `.sha256` asset agrees. A value nobody verified is worse than no value.
- Decompression bounds, and the limit that reads stronger than it is: the compressed-byte cap bounds the INPUT only.
  gzip expands about 1000:1, so 512 MiB in could be hundreds of GiB out, and the expanded cap inside `readTarBounded`
  runs after decompression, which is too late. The gunzip step must enforce the expanded cap itself (`maxOutputLength`
  or a streaming counter that aborts at the cap), refuse concatenated members and trailing bytes after the stream,
  check the sha256 of the compressed bytes before decompressing, and stream to a temp file rather than holding both
  buffers.
- Licence position. The compiler and binutils are GPL with the runtime exception, the Arduino-ESP32 core is LGPL-2.1 and
  is blocked by the repo's ledger rule until the project makes an explicit decision. A blink built against the Arduino
  core would embed LGPL code; a bare IDF or register-level blink avoids that. This note assumes the latter and says so
  plainly rather than leaving it implicit.
- Whether the blink blob is committed at all, or only rebuilt on demand from source plus the recorded command. Current
  leaning: committed only if it is small, with its source, command and hash beside it; otherwise rebuilt.
