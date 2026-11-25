#!/bin/sh
# One command: build esp32sim to WASM (pinned), run the local gate, the bridge test, and the benchmarks
# (Node and Electron renderer), writing JSON into results/. Linux, macOS, or Windows Git Bash.
#   ./run-all.sh              (set ESP32SIM_DIR to reuse an existing checkout)
set -e
cd "$(dirname "$0")"
HERE="$PWD"
OS="$(uname -s | tr 'A-Z' 'a-z' | sed 's/mingw.*/windows/;s/msys.*/windows/')-$(uname -m)"
PIN=b27f72a06f2c162ac75c7ddb5daa16a274abd05a
DIR="${ESP32SIM_DIR:-$PWD/.esp32sim-src}"
if [ ! -d "$DIR/.git" ]; then git clone https://github.com/mikroverk/esp32sim.git "$DIR"; fi
( cd "$DIR" && git checkout --quiet "$PIN" 2>/dev/null || { git fetch --quiet origin "$PIN" && git checkout --quiet "$PIN"; }
  tools/fetch-rom-elfs.sh web/wasm/fw
  # pin ABI (GPIO/PWM/ADC) is not exported upstream: carry it as a patch, rebuild once after applying
  [ -f wasm/src/gpio.rs ] || { git apply "$HERE/patches/0001-wasm-gpio-pin-bridge-abi.patch" && rm -f web/wasm/esp32sim.wasm; }
  [ -f web/wasm/esp32sim.wasm ] || tools/wasm-build.sh )
# Node on Windows needs a C:/ style path, not /c/...
if command -v cygpath >/dev/null 2>&1; then DIR="$(cygpath -m "$DIR")"; fi
export ESP32SIM_DIR="$DIR"
[ -d node_modules/electron ] || npm install
mkdir -p results
RUN=""; if [ "$(uname -s)" = Linux ] && [ -z "$DISPLAY" ] && command -v xvfb-run >/dev/null 2>&1; then RUN="xvfb-run -a"; fi
echo "== gate: smoke"; node smoke-check.mjs
echo "== gate: pin bridge (patched ABI, C3 fixtures)"; node pin-bridge-check.mjs
echo "== gate: pin ABI on S3 + classic real firmware"; node pin-bridge-chips-check.mjs
echo "== gate: async pin layer (worker_threads)"; node pin-async-check.mjs
echo "== gate: pin performance (warm-up, logging overhead, idle-heavy >= 1x)"; node pin-perf-check.mjs
echo "== gate: JIT on/off equivalence + busy-wait speed"; node pin-jit-check.mjs
echo "== gate: compiled Rust C3 blink"; node rust-blink-check.mjs
echo "== gate: Electron bridge (sandbox + contextIsolation + Worker)"; $RUN npx electron worker/test-main.cjs
echo "== bench: Node"; node bench.mjs 3 5 > "results/$OS-node-3s.json"
echo "== bench: Electron renderer"; $RUN npx electron electron-main.cjs 3 5 | grep '^{' > "results/$OS-electron-renderer-3s.json"
node -e "for (const f of ['node','electron-renderer']) { const j = JSON.parse(require('fs').readFileSync('results/$OS-'+f+'-3s.json','utf8')); console.log(f, j.runtime.platform, j.runtime.arch, j.runtime.cpu||''); for (const r of j.rows) console.log('  ', r.manifest, 'jit='+r.jit, r.minsnPerS+' Minsn/s', r.helloOk ? 'hello ok' : 'HELLO MISSING'); }"
echo "Done. Send the two files in results/ named $OS-*.json back."
