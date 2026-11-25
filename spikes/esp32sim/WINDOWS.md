# Windows run: one command

> **Windows status: UNVERIFIED. Nothing here has been run on Windows.** Ahmed uses a Mac (see MAC.md), so he cannot be the Windows test.
> Wine is not proof. A real Windows x64 machine or VM is needed (options in docs/notes/mcu-esp32-docs-study.md). Until a run is recorded in results/, say "unverified on Windows".

Why: the speed numbers so far are from Linux. This gives the same numbers on a real Windows machine.
**This file has not been run on Windows by us. Expect to fix a small thing.** If it fails, send the last 30 lines.

## Install once (about 15 minutes)
1. Git for Windows (includes Git Bash): https://git-scm.com/download/win
2. Node.js 20 or newer (LTS): https://nodejs.org
3. Rust: https://rustup.rs, then in a normal terminal run `rustup target add wasm32-unknown-unknown`.
   Rust on Windows also asks for the "Visual Studio Build Tools" (C++ workload). Accept that; it is a likely requirement
   (inference: Rust build scripts compile for Windows even when the final target is WASM).

## Run (open **Git Bash**, not PowerShell)
```sh
git clone -b p0/esp32-io https://github.com/ahmedaymantarboush/Tarboush-Circuit-Studio.git
cd Tarboush-Circuit-Studio/spikes/esp32sim
./run-all.sh
```
It downloads esp32sim (a pinned MIT commit) and Espressif's ROM files, builds the WASM module (a few minutes),
runs 27 checks (Electron sandbox, Worker, S3 and classic ESP32 hello_world), then the speed test in Node and in an Electron window.
It opens no visible window. It needs no GitHub login except for the private repo clone (use your usual Git sign-in).

## What to send back
The two files it writes into `results/` named `windows-*-node-3s.json` and `windows-*-electron-renderer-3s.json`, and the
printed summary. Also say the Windows version and CPU.

## Pass means
`ALL 27 CHECKS PASSED` and every line in the summary says `hello ok`.
