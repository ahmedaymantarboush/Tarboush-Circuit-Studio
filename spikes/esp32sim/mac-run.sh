#!/bin/sh
# macOS run wrapper. STATUS: UNVERIFIED on a Mac (written and tested only on Linux with ALLOW_NON_MAC=1).
# Checks the tools, adds the Rust targets, runs ./run-all.sh, writes a full log + machine info to results/, prints PASS/FAIL.
#   ./mac-run.sh              full run (builds the WASM the first time, a few minutes)
#   ./mac-run.sh --check      only check the tools, run nothing
set -u
cd "$(dirname "$0")"
OS="$(uname -s)"; ARCH="$(uname -m)"
fail() { echo "SETUP PROBLEM: $1" >&2; exit 2; }
[ "$OS" = Darwin ] || [ "${ALLOW_NON_MAC:-}" = 1 ] || fail "this is $OS, not macOS. Results from here must not be called macOS results."
if [ "$OS" = Darwin ]; then
  xcode-select -p >/dev/null 2>&1 || fail "Xcode command line tools missing. Run: xcode-select --install"
  [ "$ARCH" = arm64 ] || echo "NOTE: $ARCH, not Apple Silicon (arm64). Fine, but label results $ARCH."
fi
command -v node >/dev/null 2>&1 || fail "Node.js missing. Install from https://nodejs.org (20 or newer)."
NODEMAJ="$(node -p 'process.versions.node.split(".")[0]')"
[ "$NODEMAJ" -ge 20 ] || fail "Node $NODEMAJ is too old, need 20 or newer."
command -v git >/dev/null 2>&1 || fail "git missing."
[ -f "$HOME/.cargo/env" ] && . "$HOME/.cargo/env"
command -v rustup >/dev/null 2>&1 || fail "rustup missing. Install from https://rustup.rs (not Homebrew rust), then open a new Terminal."
rustup target add wasm32-unknown-unknown riscv32imc-unknown-none-elf || fail "rustup target add failed"
rustup component add llvm-tools || fail "rustup component add llvm-tools failed"
echo "tools ok: node $(node -v), $(rustc --version), $OS $ARCH"
[ "${1:-}" = --check ] && { echo "CHECK PASSED (nothing was run)"; exit 0; }

mkdir -p results
TAG="$(echo "$OS" | tr 'A-Z' 'a-z')-$ARCH"
LOG="results/$TAG-run.log"
{
  echo "date: $(date -u +%Y-%m-%dT%H:%M:%SZ)"
  echo "git: $(git rev-parse --short HEAD 2>/dev/null) $(git rev-parse --abbrev-ref HEAD 2>/dev/null)"
  [ "$OS" = Darwin ] && { sw_vers; sysctl -n machdep.cpu.brand_string 2>/dev/null; }
  echo "node: $(node -v)  rust: $(rustc --version)"
} > "results/$TAG-machine.txt"
cat "results/$TAG-machine.txt"
sh ./run-all.sh 2>&1 | tee "$LOG"
RC=$?   # tee's status in POSIX sh; pass/fail is decided from the log markers below
echo
echo "=== SUMMARY ($TAG) ==="
bad=0
for m in "ALL 31 CHECKS PASSED" "8 pin-bridge checks passed" "2 chip pin checks passed" "5 async pin-layer checks passed" "4 perf checks passed" "6 jit checks passed" "Done. Send"; do
  if grep -q "$m" "$LOG"; then echo "  ok    $m"; else echo "  MISSING  $m"; bad=1; fi
done
grep -q "HELLO MISSING" "$LOG" && { echo "  FAIL  a benchmark row printed HELLO MISSING"; bad=1; }
echo "--- speed lines (copy these back) ---"
grep -E "busy-wait blink|idle-heavy|warm-up|edge logging|Minsn/s" "$LOG"
if [ $bad -eq 0 ]; then echo "RESULT: PASS on $TAG (this is the first real macOS evidence only if OS is Darwin)"; else echo "RESULT: FAIL on $TAG. Send results/$TAG-run.log back."; exit 1; fi
echo "Send back: results/$TAG-run.log, results/$TAG-machine.txt, results/$TAG-*.json"
