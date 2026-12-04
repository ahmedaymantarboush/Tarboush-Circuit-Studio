# Patches 0001-0006 rebased onto upstream esp32sim bb8300680daa7f399bcbca96957e4c064fcd459d

NOT the pin. `pin.json` still names b27f72a06f2c162ac75c7ddb5daa16a274abd05a and the patches next to it; nothing reads this directory.
These six patches, in order, apply with plain `git apply` onto bb830068 (no conflicts) and carry the same changes. Measured on Linux
with `cargo test -p <crate>`: esp-periph 218 tests in 10 binaries, esp32s3 260 in 17, esp32c3 106 in 15, esp32 316 in 13, no failures;
`tools/wasm-build.sh` builds. The app-side suites (vitest) have NOT been run against a wasm built from this base.
It exists so the bus hook (patch 0007) and the pin bump (which also brings upstream #417) can land as one slice.
Windows, macOS and real hardware: UNVERIFIED.
