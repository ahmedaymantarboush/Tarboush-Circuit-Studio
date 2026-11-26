# Plan: real Xtensa firmware for ESP32-S3 and classic ESP32

Status: plan only. Nothing here is implemented or verified in the app yet. Author: MCU emulation team, base `integration/phase0` a87fb39.
Windows and macOS are UNVERIFIED for everything below (all measurements were on Linux x64).

## 1. The two separate problems

"Run real firmware" is two jobs, and they need different things:

| Job | What it needs | Today |
|---|---|---|
| A. Run a compiled binary (`.bin` app, bootloader, partition table, or a merged flash image) | An Xtensa core + SoC emulator, and the chip's mask ROM | esp32sim has it (section 2). Not wired into the app. |
| B. Turn a sketch (`.ino` / C++ / IDF project) into that binary | An Xtensa compiler, the Arduino/IDF libraries, a linker and an image packer | Does not exist in the app. The app interprets sketch source (SourceFirmwareRuntime), which is not real firmware. |

Job A is the emulation work and is mostly done upstream. Job B is a toolchain question and is the big one for size, licence and security. Plan: ship A first with binaries the user brings; treat B as a separate, later decision.

## 2. What esp32sim provides at the pinned commit b27f72a06f2c162ac75c7ddb5daa16a274abd05a

Read from the pinned checkout (README, docs/esp32.md, docs/peripherals.md, docs/wasm.md, Cargo.lock) and from our spike (`spikes/esp32sim/README.md`).
- Licence: MIT (c) Eriksson, aliceisjustplaying, Fiumara. Written from ESP-IDF headers, the Xtensa core config shipped with ESP-IDF and the TRMs; QEMU used only to confirm semantics, "no code copied" (their statement, not verified by us).
- Rust workspace, 14 crates, no third-party crates in Cargo.lock (only workspace members). About 17k lines for the Xtensa core (`xtensa-lx7`), 11k for `esp32s3`, 13k for `esp32` (classic), plus shared SoC and peripherals.
- ESP32-S3: 2 x LX7, upstream status "mature". Full base ISA, single-precision FPU, MAC16, PIE. Boots the real mask ROM, the real second-stage bootloader and an unmodified app. GPIO/IO_MUX, LEDC, I2C, GP-SPI2/3, I2S, RMT TX, PCNT, MCPWM, GDMA, SHA/AES/RSA, USB Serial/JTAG, WiFi (virtual AP with the unmodified Espressif blob), BLE through a virtual HCI controller. TWAI not modelled. Compared with real silicon in JTAG lock-step (upstream claim, we did not reproduce it).
- Classic ESP32: 2 x LX6, upstream status "early". Boots the ECO3 mask ROM. Models UART x3, GPIO, LEDC x16, PCNT, MCPWM, SPI2/3, RMT TX, I2C, ADC1/2 (nominal), DAC, touch pads, WiFi, BLE (LE only). Double-precision arithmetic is NOT modelled. RMT receive is NOT implemented. SPI has no bit-level timing.
- Speed (our spike, Node 22 and Electron 33 renderer, hello_world only): S3 about 25 to 35 Minsn/s with its JIT off, about 5 with the wasm JIT on for this small workload; classic about 30 (JIT off). These numbers are skewed (the S3 model skips idle time), so they do not show how heavy firmware will run. Not measured: LVGL-class or WiFi-heavy sketches.
- WebAssembly: one module for every chip. Built size 4,853,074 B for the pinned commit (spike sha256 `d117fe4e...`, 25 s build). Runs in a Web Worker, paced to wall time in slices of up to 2 M cycles.
- Mask ROMs are not in the repo: `esp32s3_rev0_rom.elf` 949,552 B and `esp32_rev300_rom.elf` 857,500 B, from Espressif esp-rom-elfs (Apache-2.0), fetched with SHA-256 pins.
- Already in our repo: `engines/esp32sim/pin.json` plus patch `0001-wasm-gpio-pin-bridge-abi.patch` (GPIO drive/observe, pulls, PWM, pad edge log), `scripts/fetch-esp32sim.mjs` (builds the pinned engine from source into git-ignored `desktop/vendor/esp32sim`, optional add-on), `src/simulation/esp32sim/pinBridge.ts` (+ tests), ledger entries for esp32sim (MIT) and esp-rom-elfs (Apache-2.0). Not yet wired: no BoardRunner for ESP32 uses it.
- Known limit from our earlier study: the console UART is modelled per byte, not per pad, so a serial line wired to another part shows no waveform edges.

## 3. Licence rules (what I found, and one question)

- Repo rule (`docs/ledgers/README.md`): copyleft (AGPL, GPL, SSPL, non-commercial) may only be `idea-reference-only`, `allowedInRepo: false`. Velxio is AGPL: ideas only.
- Working LGPL rule (set by the lead, Nov 26; **Ahmed has not confirmed it**): no stricter written rule exists. LGPL code may be used only unmodified, as a replaceable separate component, with its notice and a source offer, and never bundled without a ledger entry and Security approval. Revisit if Ahmed states a different rule.
- Where LGPL/GPL appears in this area: the Arduino-ESP32 core and some libraries are LGPL-2.1; Espressif's Xtensa GCC is GPL with the runtime exception; GNU binutils is GPL. A firmware image built with the Arduino core embeds LGPL code (esp32sim's own T-Display example ships a source archive for that reason). The Linux-on-ESP32-S3 demo image upstream uses is GPL-3.0: we do not use it.
- Applied to the plan: slices 1 to 5 bundle no third-party binaries. The engine is built from MIT source on the user's machine (already the design). ROM ELFs are downloaded by pinned hash, not committed. Any firmware sample we would commit needs its own ledger entry with licence and notice, and Security approval.

## 4. Slice breakdown

Each slice is a small branch, tests first, all 3 gate parts green on the exact sha, reviewed by QA and Security. Accuracy label for everything electrical and timing: generic-model (third-party model, not validated against silicon by us).

S0. Decisions and ledger (docs only). Get Ahmed to confirm the working LGPL rule, confirm the label, where the engine lives (optional build vs shipped), and whether ROM download at first use is acceptable. Add ledger entries for anything new. Test: ledger checker.

S1. Engine as an app asset, loaded safely. Build script gives a reproducible `esp32sim.wasm` + sha256 recorded in `pin.json`; app serves it from the allow-listed loopback origin; Worker owns the instance. CSP: today `script-src 'self'` has no `'wasm-unsafe-eval'`; WebAssembly compile needs it, and esp32sim's JIT needs it. Add it only for the worker response (header on that file), not the page, and Security reviews. Tests (node, no network): the instance boots S3 and classic hello_world and prints `Hello world!` (needs the ROM ELFs via `ESP32SIM_DIR`, skipped with a loud message if absent, never silently green); CSP builder test pins that page CSP is unchanged and worker CSP has exactly the one extra token.

S2. Load real firmware into a board. UI and IPC to pick bootloader, partition table, app (or one merged image) and the chip's ROM; size and magic-byte checks; strict manifest name rules like the spike bridge. New `BoardRunner` for `esp32-devkit` and S3 boards that runs the Worker in slices; monitor says engine, chip, label generic-model, and what is not modelled. Loud failure when the engine, ROM or bootloader is missing, never a silent fallback to the interpreter (the monitor must say which engine is running). Tests: runner with fake worker; mutation checks on size limits and missing-file errors.

S3. Pins to the solver. Connect `pinBridge.ts` to the new runner: GPIO out/in, pulls, LEDC PWM, ADC voltage in. Tests: blink with a committed tiny image or the upstream CC0 hello binaries (ledger entry first); solver sees the LED node toggle; input pad change reaches firmware.

S4. Serial, run control, debug. Serial monitor in and out, pause/step/speed (speed slider already exists for other boards), debug snapshot (PC, core state; limited). Tests: serial round trip, pause stops cycles exactly, speed cap deterministic (as for STM32).

S5. Peripheral coverage for parts. Map esp32sim I2C, SPI, I2S and UART to our parts and to the radio engine. Decide WiFi: esp32sim has its own virtual AP and network; our radio engine is a separate API-level model. Two models in one app is a risk: pick one per board and label it, never mix. Close the UART-pad-edge gap if a part needs it.

S6. Sketch compilation (Job B), only after S0 decisions. Options, none verified by me:
- B1 user-installed toolchain: detect `arduino-cli` or PlatformIO on PATH, run it as an external process from Electron main with a fixed argument list and project-folder confinement, load its outputs. Nothing bundled, no copyleft in our tree. Needs a sandboxed process runner and a Security review. Simplest.
- B2 bundle Espressif Xtensa GCC + core libs: GPL/LGPL components, hundreds of MB, per-OS binaries. Blocked by the ledger rule unless the lead and Security allow a separate download. Not recommended.
- B3 compile to WebAssembly inside the app (LLVM/Clang with Xtensa support): I did not find a ready wasm build; size and maintenance unknown. Research only, no claim.
- B4 keep the interpreter for source-level runs, and label it `generic-model` "not real firmware". Already the case.
Recommendation: S1 to S5 first (binaries from the user), then B1.

## 5. Test strategy
- Unit tests in node with the real wasm (like the spike's 23 checks) for boot, serial, GPIO, PWM; gate-safe by taking ROM path from `ESP32SIM_DIR` and failing loudly when it is missing (never a quiet skip counted as pass).
- Golden console lines and instruction/interrupt counters only where upstream pins them; we do not claim cycle accuracy.
- Mutation checks on every guard (size caps, missing ROM, CSP tokens, label text).
- Security tests: bad manifest names, oversized images, path escape, the Worker cannot reach `require`/`process` (the spike pinned this).
- Real hardware comparison is UNVERIFIED: no board here. Any claim that a simulated pin or serial result equals a real device must not be made.

## 6. Risks and what stays unverified
- Classic ESP32 core is "early" upstream; no double-precision. S3 is the safer first target.
- Speed on heavy firmware is unmeasured. A sketch with WiFi or a display may run slower than real time; the monitor must show it (as the STM32 runner does).
- CSP change for wasm (section 4, S1) widens the attack surface slightly: scope to the worker only.
- Memory: PSRAM and flash images (4 to 16 MB, PSRAM up to 8 MB) live in wasm memory; need caps and a clear error.
- Upstream churn: the pin is exact; moving it needs a new review.
- Build needs Rust, `git`, `sh`: the optional-engine design keeps it off users who do not opt in. Windows needs Git Bash (spike note), unverified.
- Two radio models (esp32sim's and ours) can disagree; see S5.
- Third-party code claims ("no QEMU code copied") are upstream's word.
- ROM ELF redistribution: Apache-2.0 allows it, but we plan to download, not bundle; if bundled, add NOTICE and ledger.
- Security approval is required before any third-party binary (wasm artifact, ROMs, firmware samples, toolchain) ships with the app.

## 7. Not done / not verified in this plan
Nothing was built or run for this document beyond reading the pinned checkout and our earlier spike results. No Windows or macOS run. No heavy-firmware speed number. No compiler option was tested.

## 8. Coordination
The lead owns activation of the esp32sim registration files (esp32sim-reg). This plan's slices must not touch those files until that lands; slice order is agreed through Main.
