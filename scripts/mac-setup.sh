#!/bin/bash
# One command for a Mac (Apple Silicon or Intel): checks prerequisites, installs the Rust toolchain if missing
# (pinned rustup-init, SHA-256 checked), builds the real ESP32 / ESP32-S3 engine, builds the web app and opens
# the desktop app. Everything is logged to ./mac-setup.log: send that file back if a step fails.
#
#   ./scripts/mac-setup.sh              set up and open the app
#   ./scripts/mac-setup.sh --package    set up, then build the .dmg / .zip into release/desktop (no launch)
#   ./scripts/mac-setup.sh --no-engine  skip the engine build (the app falls back to the built-in interpreter)
#   ./scripts/mac-setup.sh --no-launch  set up only
#
# STATUS: written and tested on Linux only (syntax, step logic, hash pins). It has NOT been run on a Mac.
set -u
cd "$(dirname "$0")/.." || exit 1
ROOT="$(pwd)"
LOG="$ROOT/mac-setup.log"
PACKAGE=0; ENGINE=1; LAUNCH=1
for a in "$@"; do
  case "$a" in
    --package) PACKAGE=1; LAUNCH=0 ;;
    --no-engine) ENGINE=0 ;;
    --no-launch) LAUNCH=0 ;;
    -h|--help) sed -n 2,12p "$0"; exit 0 ;;
    *) echo "unknown option: $a (try --help)"; exit 2 ;;
  esac
done
exec > >(tee -a "$LOG") 2>&1
step() { printf '\n== %s\n' "$*"; }
fail() { printf '\nFAILED: %s\n' "$1"; [ -n "${2:-}" ] && printf 'What to do: %s\n' "$2"; printf 'Full log: %s (send this file back)\n' "$LOG"; exit 1; }
echo "Tarboush Circuit Studio Mac setup, $(date)"
echo "NOTE: this script has only been tested on Linux. macOS behaviour is unverified."

step "System"
[ "$(uname -s)" = "Darwin" ] || fail "this script is for macOS (found $(uname -s))" "On Linux use: npm ci && node scripts/fetch-esp32sim.mjs && npm run desktop"
ARCH="$(uname -m)"
case "$ARCH" in
  arm64) TARGET=aarch64-apple-darwin ;;
  x86_64) TARGET=x86_64-apple-darwin ;;
  *) fail "unsupported CPU: $ARCH" ;;
esac
# A Terminal running under Rosetta reports x86_64 on an Apple Silicon Mac; use the hardware answer.
if [ "$ARCH" = "x86_64" ] && [ "$(sysctl -n hw.optional.arm64 2>/dev/null || echo 0)" = "1" ]; then
  echo "This Terminal runs under Rosetta on an Apple Silicon Mac. Using the native arm64 toolchain."
  TARGET=aarch64-apple-darwin
fi
echo "macOS $(sw_vers -productVersion 2>/dev/null), CPU $ARCH, Rust host target $TARGET"

step "Xcode command line tools (git, compiler)"
xcode-select -p >/dev/null 2>&1 || fail "Xcode command line tools are not installed." "Run: xcode-select --install   (a window opens, click Install, wait, then run this script again)"
command -v git >/dev/null 2>&1 || fail "git was not found." "Run: xcode-select --install"
echo "ok: $(git --version)"

step "Node.js 22 or newer"
if ! command -v node >/dev/null 2>&1; then
  fail "Node.js is not installed." "Install Node 22 (LTS) from https://nodejs.org (the macOS .pkg), open a NEW Terminal window, then run this script again. It is not installed for you because the installer needs your password."
fi
NODE_MAJOR="$(node -p 'process.versions.node.split(".")[0]')"
[ "$NODE_MAJOR" -ge 22 ] || fail "Node $(node -v) is too old (need 22 or newer)." "Install Node 22 (LTS) from https://nodejs.org, open a NEW Terminal window, run this script again."
echo "ok: node $(node -v), npm $(npm -v)"

if [ "$ENGINE" = 1 ]; then
  step "Rust toolchain (needed once, to build the ESP32 engine)"
  [ -f "$HOME/.cargo/env" ] && . "$HOME/.cargo/env"
  if command -v rustup >/dev/null 2>&1 && command -v cargo >/dev/null 2>&1; then
    echo "ok: $(rustc --version) (rustup found)"
  else
    command -v cargo >/dev/null 2>&1 && fail "cargo is installed without rustup (for example from Homebrew). The engine needs rustup's wasm32 target." "Run: brew uninstall rust   then run this script again; it installs rustup for you."
    command -v curl >/dev/null 2>&1 || fail "curl was not found."
    echo "Rust is not installed. Installing rustup (minimal profile) from the pinned release."
    PIN="$ROOT/engines/esp32sim/rustup-pins.json"
    REL="$(node -p "require('$PIN').release")"
    WANT="$(node -p "require('$PIN').targets['$TARGET'].sha256")"
    BASE="$(node -p "require('$PIN').base")"
    TMPD="$(mktemp -d)"; RI="$TMPD/rustup-init"
    curl --proto '=https' --tlsv1.2 -fsSL -o "$RI" "$BASE/$REL/$TARGET/rustup-init" || fail "could not download rustup-init $REL" "Check your internet connection and run this script again."
    GOT="$(shasum -a 256 "$RI" | cut -d' ' -f1)"
    [ "$GOT" = "$WANT" ] || fail "rustup-init checksum mismatch (got $GOT, expected $WANT). Nothing was run." "Do not continue. Send the log back."
    echo "checksum ok: $GOT"
    chmod +x "$RI"
    "$RI" -y --profile minimal --default-toolchain stable -t wasm32-unknown-unknown --no-modify-path || fail "rustup-init failed"
    rm -rf "$TMPD"
    . "$HOME/.cargo/env" || fail "rustup installed but $HOME/.cargo/env is missing"
    echo "ok: $(rustc --version)"
  fi
  rustup target add wasm32-unknown-unknown || fail "could not add the wasm32-unknown-unknown target"
fi

step "App dependencies (npm ci)"
npm ci || fail "npm ci failed" "Check your internet connection; if it says EACCES, do not use sudo: fix npm permissions or send the log."
( cd desktop && npm ci ) || fail "desktop npm ci failed"

if [ "$ENGINE" = 1 ]; then
  step "ESP32 / ESP32-S3 engine (clones the pinned source, builds it, downloads the pinned ROMs; takes a while)"
  node scripts/fetch-esp32sim.mjs || fail "the engine build failed" "Send the log back. The app still works without the engine (built-in interpreter): run this script again with --no-engine."
  node scripts/fetch-esp32sim.mjs --status
fi

if [ "$PACKAGE" = 1 ]; then
  step "Build the Mac app (.dmg and .zip, unsigned)"
  node scripts/package-mac.mjs || fail "packaging failed"
  echo; echo "DONE. Files are in $ROOT/release/desktop"
  echo "To open an unsigned app the first time: right-click the app, choose Open, then Open again."
  exit 0
fi

step "Build the web app"
npm run build:web || fail "the web build failed"

if [ "$LAUNCH" = 1 ]; then
  step "Open the desktop app"
  echo "A window opens. Close it to end this script. Log: $LOG"
  ( cd desktop && npm start ) || fail "the desktop app exited with an error"
else
  echo; echo "DONE. Start the app later with: npm run desktop"
fi
