# Gate setup for the UART hook real-engine test (patch 0007)

Test: `src/__tests__/esp32simUartHookWasm.test.ts`. Firmware: `firmware/uart/`. Engine patch:
`engines/esp32sim/patches/0007-wasm-uart-hook-abi.patch` (sha256 `9ff078ee4471664600152e06ebbed0fb88290962ae9d803c93bc374e4b146c9a`),
on branch `p0/engine-uart-hook-0007-v1`. Linux only; Windows and macOS UNVERIFIED.

Under `ESP32SIM_REQUIRED=1` the file FAILS, naming the missing path, if any of these is absent. It never skips quietly.

1. Toolchain at the pin's dated directory: `<XTENSA_CACHE_DIR or ~/.cache/tars-toolchain>/xtensa-esp-elf-16.2.0_20261109`
   with `.xtensa-pin.sha256` equal to the pin (`ba3da4d9...74b9`). Install: `node scripts/xtensa-toolchain.mjs`.
   A directory with the same marker under a different name (for example `xtensa-esp-elf-16.2.0`) is refused until it is linked or renamed.
2. `ESP32SIM_DIR` must hold an engine build WITH the hook: `web/wasm/esp32sim.wasm` exporting `esp32sim_uart_tx_take`,
   `esp32sim_uart_tx_ptr`, `esp32sim_uart_rx_push`, `esp32sim_uart_drops`, and `web/wasm/fw/esp32s3_rev0_rom.elf`.
   Once `pin.json` names patch 0007 and the base commit it applies to, `npm run esp32sim:fetch` plus
   `node scripts/esp32sim-fixture.mjs` produce this directory. Until then the current pin has no hook and the test fails by design.
3. `desktop/vendor/esp32sim/jit.mjs` present (installed by `npm run esp32sim:fetch`).

Manual build of a 0007 engine (what produced the evidence; Linux, rustup with wasm32-unknown-unknown):

    git clone https://github.com/mikroverk/esp32sim && cd esp32sim
    git checkout bb8300680daa7f399bcbca96957e4c064fcd459d
    for p in 0001 0002 0003 0004 0005 0006 0007; do git apply --check <repo>/engines/esp32sim/rebase-bb830068/$p-*.patch && git apply <repo>/engines/esp32sim/rebase-bb830068/$p-*.patch; done
    sh tools/wasm-build.sh
    sha256sum web/wasm/esp32sim.wasm      # expect b87e91ce2f55d9991d270d677a7e7d89ded3f443834775a0a73d13242321b777 (reference build: rustc 1.100.1 20ddd0171 2026-11-25, with tools/wasm-rustflags.sh; 5017974 bytes)
    mkdir -p $FX/web/wasm/fw && cp web/wasm/esp32sim.wasm $FX/web/wasm/ && cp <repo>/desktop/vendor/esp32sim/roms/esp32s3_rev0_rom.elf $FX/web/wasm/fw/

Run:

    ESP32SIM_REQUIRED=1 ESP32SIM_DIR=$FX XTENSA_CACHE_DIR=<cache> npx vitest run src/__tests__/esp32simUartHookWasm.test.ts

Expected: 3 passed (positive, no-answer negative, unrouted-pad negative). The wasm sha above is a measured value from one machine and
toolchain; a different rustc gives a different valid digest (rustc 1.100.0 0ef1bc386 gave 187720291390bb69855a44e0c71eda98436d54e303397ebbe9ed4df0d06fa9c0, 5018242 bytes), which is not by itself a failure, but compare it with the cargo artifact
(`target/wasm32-unknown-unknown/release/esp32sim_wasm.wasm`) before trusting a run.

The jit.mjs hash check in esp32simUartHookWasm.test.ts binds jit.mjs to desktop/vendor/esp32sim/install.json, not to the wasm or the pin; the pin binding is the gate's installStatus.
