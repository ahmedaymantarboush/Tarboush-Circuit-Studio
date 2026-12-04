# S3 PSRAM: engine ABI slice plan (plan note, no code)

Status: PLAN FOR SECURITY REVIEW. Nothing here is implemented. Depends on docs/notes/s3-psram-one-mode-design.md (cause 8 here supersedes that note's earlier "cause 4" for a foreign-family command; the design note is corrected to say cause 8 on branch p0/psram-one-mode-design-v1; decisions: one mode per board, board wins, refusal is loud, cause 6 moves). Linux only; silicon, Windows, macOS UNVERIFIED.

## Two slices, in this order, each its own branch, red-first, one gate at a time
### Slice 1: PSRAM mode input and the foreign-family refusal (engine patch 0009 plus app plumbing)
Engine (patch 0009, touches wasm/src/s3.rs, esp-periph/src/spi_mem.rs, and the S3 bus plumbing that owns the SPI memory objects):
- New export `esp32sim_set_psram_mode(e, mode) -> u32`, modelled on `esp32sim_set_spi2_timing` in wasm/src/s3.rs. mode 0 = unspecified (today's behavior, the default), 1 = quad, 2 = octal. Returns 0 on success, nonzero for a non-S3 machine, an unknown mode, or a call after boot. Called after `esp32sim_new`, before `esp32sim_boot`. The existing `esp32sim_new(board, flash_mb, psram_mb)` signature is unchanged, so an older caller and every existing test keep working.
- `SpiMem` gets a `psram_mode` field (SPI1 and SPI0 hold one each, set together). In the PSRAM command match, when the mode is quad the octal family (0x8080, 0x0000, 0x4040, 0xC0C0, 0x00ff) is a foreign command, and when it is octal the quad family (0x02, 0x38, 0x03, 0x0b, 0xeb, 0x9f, 0x66, 0x99, 0x35, 0xc0, 0xf5) is. A foreign command answers 0xff and raises a NEW cause 8 (stops the board, like cause 4), once per distinct command. Unspecified keeps both families answering.
- Source status carried into the code comment: the octal command table defines no quad opcodes (APS6408L Rev 4.0 Sec 8.4; esp_psram CMakeLists v5.5.4 builds one mode). The 0xff answer is the model's, not a measurement of any part, and no source says silicon refuses them. Quad refusing octal words is a model choice (the quad datasheet says nothing about octal words; UNKNOWN), and the notice text says "model choice" for quad boards.
- Engine unit tests (Rust, in esp-periph), red first: quad mode refuses 0x4040/0x8080/0x0000/0xC0C0/0x00ff each alone with cause 8; octal mode refuses each quad opcode alone; unspecified answers all (control); a legal command of the board's own family raises nothing (control); the real quad init sequence on a quad board and the real octal init on an octal board raise nothing (the real driver orders from sources.json). Mutations per command (an arm removed makes its own test red).
App and catalog (separate commits on the same branch):
- Catalog field `psramMode` ('quad' | 'octal' | 'unspecified') on the S3 board defs, next to psramKb. Set 'octal' only for the cards that state it: ESP32-S3-DevKitC-1 N16R8, ESP32-S3-CAM N16R8, Arduino Nano ESP32. All others 'unspecified'.
- engineKinds/workerCore pass it into the worker init message; wasmEmu calls `esp32sim_set_psram_mode` when the export exists (same `typeof` feature check used for `esp32sim_take_fault`) and skips it, saying so once, when it does not. A worker message with an unknown mode is refused at the gate in checkMessage.
- App wording for cause 8 in the fault line, naming the board's mode and the command family.
Tests: the characterization test "PART IS ONE MODE" flips on purpose (for a board with a mode, the octal pair after a quad init is refused with cause 8) with the old behavior kept as the 'unspecified' control; the ledger rows psram-partially-modelled and psram-spi-path-answers-without-init are updated by the lead.

### Slice 2: cause 6 moves from the SPI1 data commands to the window (engine patch 0010)
- Remove the cause-6 raise for SPI1 data commands before a reset or mode write (spi_mem.rs, the `data_cmd && !psram_inited` line), because the real quad driver sends its connected check first (ledger row psram-quad-driver-precheck-raises-false-cause-6). The init flags stay (they drive other behavior only if any; checked in the slice).
- New non-stopping notice for the first cache-window access to PSRAM when no SPI1 PSRAM traffic has been seen in the run. Reuse cause 6 with the window offset as the address; wording says the real ESP-IDF driver initialises the chip inside esp_psram_init before it maps the window (esp_psram.c v5.5.4), a statement about the driver, not about silicon.
- The gate for shipping: scripts/psram-real-image-run.ts must show 0 false cause-6 notices on the four succeeding real runs (octal 8 MB, quad 8 MB, quad 2 MB, and the octal run) and the 0 MB aborts still matching. Engine tests: a window access with no SPI1 traffic raises the notice (and not twice); the same access after any SPI1 PSRAM command raises none (control); the SPI1 pre-reset data commands raise nothing.
- Migration note and ledger: as in the design note.

## Patch and pin handling
Each slice adds one patch file under engines/esp32sim/patches (0009, 0010; 0008 is the P4 test patch). Per rules: `git apply --check` in order on a clean tree at the pin, digests recorded by the lead in pin.json; I do not touch pin.json or the ledger JSON. A wasm built with the patches is compared by sha256 against the lead's artifact before any engine run is trusted (rustc 1.100.0 vs 1.100.1 give different valid hashes).

## Risks and open points
- A new cause means the app's faultLine and faultStops need an entry; a build of the app against an older wasm never sees cause 8, so the feature check above must keep that state quiet.
- Slice 1 changes behavior only for the three boards marked octal. Projects on those boards that sent quad opcodes will stop with cause 8 (migration note).
- The window notice in slice 2 could fire on firmware that maps the window before touching SPI1 in some other structure (a custom early-boot map). The real-image run covers the standard IDF path only; other structures are UNKNOWN.
- Security delta review before any gate; no gate until Main or the lead says so.

Later, not in these slices: the ESP32-S3-WROOM-1 datasheet could justify psramMode 'quad' for the N8R2 card. Not read yet, so N8R2 stays 'unspecified'.
