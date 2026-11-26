# S3 sample firmware: ledger draft (NOT approved, NOT added to sources.json)

Status: draft for Security review. Nothing in this note commits a binary. No ledger entry is added until Security decides. Windows and macOS are UNVERIFIED.

## What would be the sample

The esp32sim prebuilt ESP32-S3 hello_world (board "none", 8 MB flash, 2 MB PSRAM per its `web/wasm/fw/hello.json`), from the pinned esp32sim checkout (commit b27f72a06f2c162ac75c7ddb5daa16a274abd05a, MIT). Three files under `web/wasm/fw/public/`:

| file | bytes | sha256 |
| --- | --- | --- |
| hello-bootloader.bin | 20832 | 7efecb4df4463ece11ab286068a505ecd174f66fd4aacc53d887fcb9c18f0579 |
| hello-ptable.bin | 3072 | 7f00b6c042a89b15b0cac534f82ed988caf29278ff5700b0c511eb1b5bb7c820 |
| hello_world.bin | 161712 | d9142e72453e8b71f6903f4dd869a4ee09c34d94cfafcb4f4309f8d2bf9040c9 |

Checked here: both images start with 0xE9 and carry chip id 9 (ESP32-S3) in the header; the app contains the string `v5.5.4` (ESP-IDF version). The sizes and hashes above were computed here from the local checkout.

## Proposed ledger entry (if Security approves a committed copy)

```json
{
  "name": "ESP32-S3 hello_world sample firmware (esp32sim prebuilt, ESP-IDF v5.5.4)",
  "url": "https://github.com/mikroverk/esp32sim",
  "licence": "<composite: see open questions>",
  "use": "data",
  "allowedInRepo": false,
  "notes": "Three prebuilt binaries (bootloader, partition table, app) with the sha256 values in docs/notes/s3-sample-firmware-ledger-draft.md. Test fixture only, never shipped in the app bundle."
}
```

`allowedInRepo` stays false until Security approves.

## Open questions (what I could not verify)

1. Licence inventory. The upstream licence note for the classic hello firmware (`classic-hello-NOTICE.txt`) lists ESP-IDF v5.5.4 and Mbed TLS (Apache-2.0), FreeRTOS (MIT), TLSF (BSD-3-Clause), Xtensa HAL (MIT), newlib (per-file licences), GCC runtime (GPLv3 with GCC Runtime Library Exception 3.1), and says the app source is Espressif's CC0-1.0 hello_world. I found NO S3-specific notice for these three files. I assumed the S3 build links the same families, but I have no link map or ELF for the S3 build, so that is unverified. Someone with the esp32sim rebuild recipe (`examples/hello_world`) would need to produce the S3 inventory from the link map.
2. GPL with exception. The GCC runtime part is GPLv3 with the Runtime Library Exception. The ledger checker (`scripts/check-ledgers.mjs`) rejects a GPL-family licence for anything but idea-reference-only, and its `licence` field is one string from an allow-list. Security has to decide whether this exception-covered runtime is acceptable in a committed fixture, and how to write the licence field. I have not decided this.
3. newlib "per-file licences" is not a licence I can list. It needs a per-file inventory.
4. The Arduino-ESP32 core and its LGPL parts are NOT in this binary (it is an ESP-IDF build, no Arduino core). Unverified from the binary alone; claim comes from the upstream notice and example source.

## Option without a committed binary (my recommendation)

The tests do not need a committed firmware. The real-engine tests already read images from `ESP32SIM_DIR` (the pinned esp32sim checkout) and skip loudly when it is absent. For the S3 sample, a test can read `hello-bootloader.bin`, `hello-ptable.bin`, `hello_world.bin` from that checkout, verify the three sha256 values above, assemble a merged image in memory and boot it. That ships no third-party binary and needs no licence entry beyond the existing esp32sim (MIT) entry. A committed copy is only needed if a demo in the app itself must run offline, and that would also need an Electron activation decision, which is not part of this work.

## Hash pin test (proposed, not written)

If Security picks the no-binary option: a test that fails when any of the three sha256 values differs, so the checkout cannot drift silently.
