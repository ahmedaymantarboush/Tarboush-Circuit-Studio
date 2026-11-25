# macOS run (for Ahmed): one command

Status: **not run on a Mac by us.** The sandbox we work in is Linux. What we did check: the Linux run of the same scripts passes
(smoke, 8 + 2 pin checks, 27 Electron checks), and the upstream esp32sim scripts we call are written for macOS (they use `shasum`,
and `wasm-build.sh` sets `DYLD_FALLBACK_LIBRARY_PATH` for rust-lld, and notes the Homebrew-rustc trap). Expect to fix a small thing.

## Install once
1. Xcode command line tools: `xcode-select --install` (Rust's build scripts need the system linker).
2. Node.js 20 or newer: https://nodejs.org (or `brew install node`).
3. Rust through rustup, not Homebrew: https://rustup.rs, then `rustup target add wasm32-unknown-unknown`.
   (A Homebrew `rustc` has no wasm32 standard library; the build script uses rustup's toolchain on purpose.)

## Run (Terminal)
```sh
git clone -b p0/esp32-io https://github.com/ahmedaymantarboush/Tarboush-Circuit-Studio.git
cd Tarboush-Circuit-Studio/spikes/esp32sim
./run-all.sh
```
It clones esp32sim at a pinned commit, applies `patches/0001-*.patch`, builds the WASM (a few minutes), runs the gates
(smoke, pin bridge, Electron sandbox + Worker bridge), then the speed tests. No window is shown. The private-repo clone uses your normal GitHub sign-in.

## Send back
`results/darwin-*-node-3s.json`, `results/darwin-*-electron-renderer-3s.json`, the printed summary, and `sw_vers` + chip (e.g. Apple M2).
Apple Silicon numbers are for arm64 and are a different measurement from Windows x64. They do not prove Windows works.

## Pass means
`ALL 27 CHECKS PASSED` (Electron), `8 pin-bridge checks passed`, `2 chip pin checks passed`, and every summary line says `hello ok`.
