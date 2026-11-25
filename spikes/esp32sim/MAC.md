# macOS run (for Ahmed): one command

> **macOS status: UNVERIFIED. Nothing here has been run on a Mac.** Our sandbox is Linux. `mac-run.sh` was tested on Linux only
> (with `ALLOW_NON_MAC=1`; on a Mac that switch is not needed). The upstream esp32sim scripts it calls are written for macOS
> (`shasum`, `DYLD_FALLBACK_LIBRARY_PATH` for rust-lld, the Homebrew-rustc trap), but that is not a test. Expect to fix a small thing.
> Apple Silicon (arm64) is assumed. Do not say "works on macOS" until a Darwin run is in `results/`.

## Install once (about 10 minutes)
1. Xcode command line tools: `xcode-select --install`
2. Node.js 20 or newer: https://nodejs.org (or `brew install node`)
3. Rust through rustup, NOT Homebrew: https://rustup.rs, then open a new Terminal window.
   (A Homebrew `rustc` has no wasm32 standard library.) The script adds the two Rust targets and `llvm-tools` for you.

## Run (Terminal)
```sh
git clone https://github.com/ahmedaymantarboush/Tarboush-Circuit-Studio.git
cd Tarboush-Circuit-Studio
git checkout integration/phase0     # or the branch Main names; needs the PR with mac-run.sh
cd spikes/esp32sim
./mac-run.sh --check                # optional: only checks the tools
./mac-run.sh                        # full run, first time builds the WASM (a few minutes)
```
The private-repo clone uses your normal GitHub sign-in. No window is shown. It clones esp32sim at a pinned commit, applies our patch,
builds the WASM, runs all gates (smoke, pin bridge, S3 + classic, async, perf, JIT, Rust blink, Electron), then the speed tests.

## What you get
The script ends with a SUMMARY: one `ok` line per gate, the speed lines, and `RESULT: PASS` or `RESULT: FAIL`.
If it prints `SETUP PROBLEM: ...` the message says what to install. It does not hide failures.

## Send back (to Main)
- `results/darwin-arm64-run.log` and `results/darwin-arm64-machine.txt` (macOS version and chip are in there)
- `results/darwin-arm64-*.json`
- If it failed, the last 40 lines of the log are enough to start.

## Pass means
`RESULT: PASS`, with `ALL 31 CHECKS PASSED` (Electron), 8 pin-bridge, 2 chip, 5 async, 4 perf, 6 jit checks, and every benchmark row `hello ok`.
What Main wants to see on the Mac specifically: the `busy-wait blink` line (JIT vs interpreter) and the `idle-heavy` line.
Apple Silicon numbers are arm64 and say nothing about Windows x64 (see WINDOWS.md, also unverified).
