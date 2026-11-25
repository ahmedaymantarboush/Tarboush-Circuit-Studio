#!/bin/sh
# Linux/macOS (or Windows Git Bash). Builds esp32sim to WASM at a pinned commit, then benchmarks.
# Needs: git, curl, rustup (stable + wasm32-unknown-unknown), node >= 20.
set -e
PIN=b27f72a06f2c162ac75c7ddb5daa16a274abd05a
DIR="${ESP32SIM_DIR:-$PWD/.esp32sim-src}"
if [ ! -d "$DIR/.git" ]; then git clone https://github.com/mikroverk/esp32sim.git "$DIR"; fi
cd "$DIR" && git fetch --quiet origin "$PIN" 2>/dev/null || true; git checkout --quiet "$PIN"
tools/fetch-rom-elfs.sh web/wasm/fw   # Espressif mask ROM ELFs, Apache-2.0, not committed anywhere
tools/wasm-build.sh                  # -> web/wasm/esp32sim.wasm
cd - >/dev/null
export ESP32SIM_DIR="$DIR"
node bench.mjs 3 5                    # Node
# Electron renderer: npm i && npx electron electron-main.cjs 3 5   (add xvfb-run -a on headless Linux)
