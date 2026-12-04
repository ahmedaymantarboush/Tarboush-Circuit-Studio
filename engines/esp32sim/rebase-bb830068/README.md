# Patches 0001-0006 rebased onto upstream esp32sim bb8300680daa7f399bcbca96957e4c064fcd459d

NOT the pin. `pin.json` still names b27f72a06f2c162ac75c7ddb5daa16a274abd05a and the patches next to it; nothing reads this directory.
These six patches, in order, apply with plain `git apply` onto bb830068 (no conflicts) and carry the same changes. Measured on Linux
with `cargo test -p <crate>`: esp-periph 218 tests in 10 binaries, esp32s3 260 in 17, esp32c3 106 in 15, esp32 316 in 13, no failures;
`tools/wasm-build.sh` builds. The app-side suites (vitest) have NOT been run against a wasm built from this base.
It exists so the bus hook (patch 0007) and the pin bump (which also brings upstream #417) can land as one slice.
Windows, macOS and real hardware: UNVERIFIED.

## Patch 0007: UART hook (wasm ABI)

`0007-wasm-uart-hook-abi.patch`, sha256 `9ff078ee4471664600152e06ebbed0fb88290962ae9d803c93bc374e4b146c9a`. Still NOT the pin: `pin.json` is untouched.
Applies with plain `git apply` after 0001-0006 onto bb830068 (checked in order on a clean worktree). Adds `esp-soc/src/uart_hook.rs`
(a forwarding `BoardModel` that records UART TX as 32-byte records and queues host bytes), `SocBus::uart_rx_routed`
(S3, classic, C3, C6), four wasm exports (`esp32sim_uart_tx_take`, `_tx_ptr`, `_rx_push`, `_drops`) and a `dev-dependency` on emu-core for the wasm tests.
Contract: `docs/notes/esp32sim-bus-hook-abi.md` on the app branch.

- `esp32sim_uart_rx_push` accepts bytes only when some UART's RX is routed to that pad right now. Otherwise it returns 0 and counts the bytes in
  `esp32sim_uart_drops(e, 1)`. A nonzero return means queued for the UART, not that the firmware read them.
- Verified on Linux: `cargo test -p esp32sim --test uart_hook` 7 passed, `cargo test -p esp32sim-wasm --lib uart` 3 passed (S3 only).
  The wrapper is installed on S3, classic ESP32, C3 and C6; only the S3 has been exercised. Classic, C3, C6: UNVERIFIED beyond compiling.
- Wasm built from the patched tree: sha256 `187720291390bb69855a44e0c71eda98436d54e303397ebbe9ed4df0d06fa9c0` (equal to the cargo artifact).
- Real firmware (bare-metal C, `firmware/uart/uart.c`, NOT an IDF or Arduino build) on the S3: `src/__tests__/esp32simUartHookWasm.test.ts`.
- P4 and S31 have no hook: their exports return 0 records and refuse and count every push.
- Not run: the full `cargo test` of every crate with 0007; Windows, macOS, real hardware: UNVERIFIED.
