# esp32sim wasm: compiler version beside each hash, and a pinned-toolchain proposal

Status: record and proposal only. Nothing here is enforced in code, no binary is committed, and no script or file is added by this note. Windows, macOS and real Electron are UNVERIFIED.

## Why this note exists
The same source and the same patch set gave different wasm bytes on two machines. A wasm hash means nothing without the compiler that made it. On 2026-12-04 the tracked source diff for patch 0009 hashed the same on three trees (6799a646...), while the built wasm differed. The only difference found was the rustc patch version (1.100.0 against 1.100.1). That is the cause as found by comparing toolchains; no third build was made to rule out anything else.

## Hashes seen, with their toolchain
Pin commit for all rows: bb8300680daa7f399bcbca96957e4c064fcd459d (engines/esp32sim/pin.json). Target wasm32-unknown-unknown.

| Hash | Patches | rustc | Kind | Source of the record |
| --- | --- | --- | --- | --- |
| b87e91ce2f55d9991d270d677a7e7d89ded3f443834775a0a73d13242321b777 | 0001-0008 | 1.100.1 (20ddd0171 2026-11-25) | the web/wasm/esp32sim.wasm file, 5017974 bytes | docs/notes/esp32sim-uart-hook-gate-setup.md, which names this rustc. The PSRAM measurements in docs/notes/s3-psram-one-mode-design.md were taken on this wasm. |
| 9edec5fdec6b9a84fb8009ee2eead60c060a68709ef2898f2111eb20508a0360 | 0001-0009 | 1.100.1 (20ddd0171), cargo 1.100.1 | raw build output | Integration lead's gate build of aca3bf5d, 2026-12-04 |
| 6c85a3df96ff84559f4017387fd0843074cd5bd521fd7cbd88dafde1b5167128 | 0001-0009 | 1.100.1 | installed (raw plus the memory-maximum rewrite) | same build as the row above |
| 673eafcd... (ending ...df5; full value not recorded in the repository) | 0001-0009 | 1.100.0 | reported by Security and MCU from their own builds; raw or installed was not recorded | relayed through main, 2026-12-04 |

Older provenance, pin b27f72a0 and patch 0001 only: docs/notes/esp32sim-build-provenance.md (rustc 1.100.1). Its hashes belong to that older source and do not compare with the rows above.

## What to do with a hash today
Compare it only against a build from the same rustc. A mismatch across rustc versions is expected and is not a finding by itself. A mismatch on the same rustc, same pin and same patch set is a finding.

## Proposal: pin the toolchain (not done; needs a decision)
Idea only, for the owner to accept or refuse:
1. Add a toolchain file in engines/esp32sim naming the exact rustc release (now 1.100.1) and the wasm32-unknown-unknown target, read by the build script.
2. Make the build script print rustc -V and refuse to build when it differs from the file, unless an explicit override flag is given, so a wrong compiler is loud.
3. Record the expected raw and installed hashes beside that rustc version in one place, and compare on every build. Enforcement should wait until two clean builds on the pinned version have matched, and a test shows a wrong hash is refused.
4. The same change must handle the macOS and Windows setup scripts, which today pin rustup-init only (engines/esp32sim/rustup-pins.json), not the compiler. That part stays UNVERIFIED until run on those systems.
Open question: whether strict equality is worth the upkeep every time rustc moves, or whether a recorded hash per rustc version, as in the table above, is enough.
