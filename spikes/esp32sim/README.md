# esp32sim WASM in Electron: spike (branch p0/esp32sim-spike)

Isolated experiment. Not wired into the app. Keep off `integration/phase0` until reviewed.

Question: can esp32sim (https://github.com/mikroverk/esp32sim, MIT) run as WebAssembly inside
Circuit Studio's Electron shell, and how fast (Minsn/s) does it run hello_world?

## What was done
- Built esp32sim at pinned commit `b27f72a06f2c162ac75c7ddb5daa16a274abd05a` to
  `esp32sim.wasm` (4,853,074 B, sha256 `d117fe4e3151aef5db29f54040372b46f550b717f52e9227bfacbd78d0c46551`)
  with the project's own `tools/wasm-build.sh` (rustc 1.100.0 stable, no changes needed, 25 s release build).
- Ran the stock ESP-IDF hello_world (the project's committed demo images, boots mask ROM, then bootloader, then app)
  for S3 (`hello`, Xtensa LX7) and C3 (`c3-hello`, RISC-V). Both print `Hello world!`, 0 panics.
- Harness `bench-core.mjs` times only the run loop (not module compile or firmware load), median of 5.
  Same call into the module as esp32sim's `tools/wasm-test.mjs`. Same JIT host (`web/wasm/jit.mjs`).
- Ran it three ways: Node 22 (V8 12.4), Electron 33.4.11 as Node, Electron 33.4.11 hidden renderer
  (Chromium 130, V8 13.0). Electron 33 is the version in `desktop/package.json`.

## Results (Linux x64, 1 vCPU Xeon 6975P-C, 3 emulated seconds, median of 5)
| runtime | board | JIT | insns | wall | Minsn/s | x real time |
|---|---|---|---|---|---|---|
| Node 22 | S3 hello | on | 4.29 M | 902 ms | 4.8 | 3.3 |
| Node 22 | S3 hello | off | 4.29 M | 124 ms | 34.7 | 24.2 |
| Node 22 | C3 hello | on | 480 M | 1299 ms | 369 | 2.3 |
| Node 22 | C3 hello | off | 480 M | 1260 ms | 381 | 2.4 |
| Electron 33 renderer | S3 hello | on | 4.29 M | 1297 ms | 3.3 | 2.3 |
| Electron 33 renderer | S3 hello | off | 4.29 M | 126 ms | 34.1 | 23.8 |
| Electron 33 renderer | C3 hello | on | 480 M | 1338 ms | 359 | 2.2 |
| Electron 33 renderer | C3 hello | off | 480 M | 1170 ms | 410 | 2.6 |
| Electron 33 as Node | S3 hello | off | 4.29 M | 131 ms | 32.7 | 22.8 |
| Electron 33 as Node | C3 hello | off | 480 M | 1203 ms | 399 | 2.5 |
Raw JSON: `results/`. Longer runs (30 s S3, 8 s C3) in `results/linux-node22-long.txt`: S3 25 Minsn/s (JIT off), 4.9 (JIT on); C3 388 / 383.

## How to read the numbers (important)
1. "Minsn/s on hello_world" is not one number. S3 hello_world is mostly idle after printing; the S3 model skips idle
   (WFI) time, so only 4.3 M instructions execute in 3 emulated seconds and the rate is dominated by startup/compile.
   The C3 model counts idle-loop instructions (480 M = 160 MHz x 3 s), so its 370-410 Minsn/s is a speed
   of the interpreter loop, not of useful work. Do not compare S3 and C3 rows with each other.
2. The wasm JIT is slower on this tiny workload (about 0.8 s of one-off warm-up per run). It is designed for heavy
   firmware (esp32sim docs/speed-plan.md reports 2 to 4x gains on LVGL/SID demos). Not measured here.
3. Real time: S3 boots to `Hello world!` in about 70 ms wall (16.7 ms emulated) with JIT off. Both chips run 2 to 24x faster
   than real time on one vCPU for this workload. Not a stand-in for a real application firmware.
4. esp32sim's own docs claim 103 to 217 Minsn/s (wasm under V8 / native) on its benchmark set. Our C3 rate is higher
   because it counts idle instructions. We did not reproduce their heavy-workload numbers.

## NOT verified
- **Windows was not run.** The sandbox is Linux. The WASM bytes are platform independent and Electron 33 on Windows
  uses the same Chromium 130 / V8 13.0, so a similar rate is expected, but that is an inference. The build commands
  need Git Bash (the fetch/build scripts are `sh`). Run `build-and-bench.sh` and
  `npx electron electron-main.cjs 3 5` on a Windows machine and add the JSON to `results/`.
- Hidden renderer used `nodeIntegration` and `webSecurity:false`, and Electron `--no-sandbox` (container). A production
  integration must run the module in a Worker with a preload/IPC bridge, contextIsolation on, sandbox on. Not done.
- Only hello_world on S3 and C3. Classic ESP32 (LX6) has no hello manifest in the upstream repo; the Circuit Studio's
  ESP32 DevKit would need one (board `esp32`, rom `esp32_rev300_rom.elf`; fetched but not run).
- No GPIO, no peripherals bridged to Circuit Studio's SPICE solver. Spike does not touch `src/`.

## Licensing / hygiene
- esp32sim: MIT (c) Eriksson, aliceisjustplaying, Fiumara. Not vendored here (pinned and cloned on demand).
- Mask ROM ELFs: Espressif esp-rom-elfs, Apache-2.0, downloaded, not committed. Firmware binaries not copied.
- No AGPL code used.
- Suggested accuracy label if adopted: needs a decision by the lead. It runs the real mask ROM, bootloader and app on a
  model written by a third party, not validated against silicon by Circuit Studio: `generic-model` is the safe claim today.
