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

## Update 2: Worker + preload bridge prototype (`worker/`)
Question: can esp32sim run with Electron's real security settings and not block the UI?
- `worker/main.cjs`: window with `sandbox:true`, `contextIsolation:true`, `nodeIntegration:false`. Custom `esp32sim-app://` scheme
  serves only an allow-list of files (page, worker, `esp32sim.wasm`, `jit.mjs`) with a strict CSP (`wasm-unsafe-eval` is needed by the WASM JIT).
- `worker/preload.cjs`: bridge exposes only `loadFirmware(name)` and `boardNames()`. Main reads firmware bytes from the allow-listed
  directory (manifest name regex, path must stay inside the fw dir) and sends them over IPC.
- `worker/worker.mjs`: dedicated Web Worker runs the WASM in 2 M-cycle slices and streams serial text to the page.
- `worker/test-main.cjs`: UI-free test, 23 checks, all pass on Linux: isolation flags, no `require/process/Buffer` in the page,
  bridge refuses 6 bad manifest names, S3 and classic ESP32 hello_world print `Hello world!` through the Worker, classic prints the ROM banner and
  2nd stage bootloader, serial arrives in many messages, page event-loop gap under 300 ms (measured 1 to 10 ms), no panic.
  Mutation check: flipping `nodeIntegration` to true makes the gate fail.
- Classic ESP32 hello manifest is ours (`worker/manifests/esp32-classic-hello.json`, board `esp32dev`, 4 MB flash) using the upstream
  classic hello binaries (CC0 app, ESP-IDF 5.5.4) and ROM `esp32_rev300_rom.elf`. Classic hello, Node 22, 3 s: 5.28 M insns, 173 ms wall, 30.5 Minsn/s (JIT off), 17.6 (JIT on). `results/linux-node22-classic-3s.json`.
- Windows: see `WINDOWS.md` and `run-all.sh`. Not run on Windows.
- Still not done: GPIO/pin bridge to the solver, pause/stop UI, packaging the wasm with electron-builder, S3 first-hello timing on a slow disk.
- Test gaps: the sandbox/CSP check runs on Linux Electron 33 only; the `--no-sandbox` flag in `electron-main.cjs` is the benchmark window only (not the bridge app).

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

## GPIO / pin bridge (esp32sim worker -> circuit solver)

Status: prototype, spike branch only. Gate: `ESP32SIM_DIR=... node pin-bridge-check.mjs` (8 checks, real WASM).

**Upstream gap.** The esp32sim WASM C ABI exports no GPIO output, PWM, ADC or edge-log functions (only text `btn`/`gpio` input messages).
The Rust `SocBus` trait has all of them, so `patches/0001-wasm-gpio-pin-bridge-abi.patch` adds a thin `wasm/src/gpio.rs`
(set/release input, pad state, hardware PWM, edge log, ADC raw) and one `Vec<u8>` field on `Emu`. It is applied by `run-all.sh`
to the pinned commit. esp32sim is MIT, so this can be carried as a patch, forked, or offered upstream.

**Layers.**
- `pins/esp32-pins.mjs`: wrapper over the patched WASM (Node or Worker). Edge log = 16-byte records (cycle u64, pin u32, level u32).
- `pins/pinBridge.mjs`: pure mapping + `Esp32PinRunner` (BoardRunner-shaped: `step(dtMs)`, `getPinDrives()` -> `McuPinDriveState` keyed `${boardId}:GPIO${n}`).
  - firmware output: `output` (latch) / hardware `pwm` (LEDC via `pwm_output`) / bit-banged toggling reported as `pwm` with the window-average duty.
  - solver voltage -> firmware input: threshold with hysteresis (VIH 0.75, VIL 0.25 of VDD, assumed, not checked per chip), applied only on change.
  - ADC: `voltsToAdcRaw` linear 12 bit, `esp32sim_adc_set_raw`. Approximation, not the real SAR curve.
- `pins/rv32.mjs`: tiny RV32I assembler for the fixtures (blink, mirror).

**Engine coupling (decision needed).** `simulationEngine.step()` is synchronous; the emulator lives in a Worker. Options:
1. Lockstep (Atomics.wait / SharedArrayBuffer): exact, but blocks the main thread on emulation speed.
2. Async with one frame of latency (recommended): main-thread proxy posts `advance(dt)` + input voltages, returns the last cached
   `getPinDrives()`, accumulates dt while the Worker is busy and reports a real-time factor. Pin latency = one solver frame; sub-frame timing is lost, which the PWM-average mapping partly absorbs.

**Measured.** Blink fixture on the C3: 200 alternating edges, mean period 4000 cycles as the loop predicts; edge cycles are quantised to the 256-cycle scheduler quantum (single periods 3840/4096).
Not done: the Worker/IPC message layer for pins, real firmware (not hand-assembled) driving pins, S3/classic pin checks, Windows.

**Never ship `electron-main.cjs`.** It is a benchmark harness with nodeIntegration on, contextIsolation off, webSecurity off and no sandbox. Only `worker/main.cjs` has the hardened shape.

### Async pin layer (decided: one frame of latency)
`pins/asyncPinRunner.mjs` (main thread, BoardRunner-shaped) talks to `pins/pinWorkerCore.mjs` (Worker side) by messages
(`init`, `advance{dtMs, volts}` -> `drives{...}`). Gate: `pin-async-check.mjs` (5 checks, real worker_threads Worker).
- `step()` never waits. `getPinDrives()` is cached and **one frame old**: firmware sees solver voltages one frame late, the solver sees pins one frame late.
- While the Worker is busy, dt is coalesced (50 x 1 ms steps became 2 advances). The queue is bounded (`maxQueuedMs`, default 100); the overflow is dropped
  and reported in `stats().droppedMs`, so simulated time lags wall time visibly instead of blocking the UI.
- Cost (corrected after profiling, `pin-perf-check.mjs`): edge logging is NOT the bottleneck (about 2 percent overhead at 80 kHz toggling, `takeEvents` about 0.1 ms per 5 ms frame).
  My earlier "0.1x real time" came from cold start: the first 5 ms frame took about 48 ms while V8 optimised the WASM; steady state is about 11 ms per 5 ms frame (0.45x on this machine, 72 M instructions/s).
  `warmUp()` (a scratch emulator spun before the real one starts) removes the cold start: first frame 11.6 ms.
  Busy-wait speed (JIT evaluation, `pin-jit-check.mjs`, `pin-perf-check.mjs`): `createPinEmu` used to default to the interpreter (`useJit=false`). With the block JIT on (`set_jit(1)`), the C3 1 kHz busy-wait blink goes from 0.45x to about 3.8x real time (8.4x faster; 72-78 to about 584 M insn/s). On the S3 a register delay loop goes from 0.29x to 10.5x (71 to 2517 M insn/s, a best case: tiny loop entirely inside the JIT). JIT is now the default for pins (the Worker uses the default). Edges, cycles, insns and pad state are identical JIT on vs off for the hand blink (delay 1000 and 40000), the compiled Rust blink and the input mirror. Not covered by our tests: S3 pin firmware JIT equivalence (no Xtensa compiler here; upstream has its own JIT differential tests). `jitInsns` reads 0 on the C3 even though the speedup is real (it seems to count Xtensa only). First 5 ms frame with JIT: 6.6 ms (cold interpreter was 48 ms); the JIT adds a few ms of compile on the first frame.
  Approximate JIT timing (`set_approximate_jit_timing`) is NOT used: it trades cycle accuracy for speed (C3 quantum 4096: 1046 M insn/s) and errors on boards that use the GPIO waveform.
  Delay-loop skipping (evaluated, not built): it needs a core change to detect side-effect-free self-loops and clamp the skip to the next timer/interrupt/peripheral deadline. With the JIT already at 3.8x (C3) it is not needed now; revisit only if a measured case stays under 1x.
  Idle-heavy IDF hello_world on C3 with pins observed: about 2.1x. Machine: Intel Xeon 6975P, 1 vCPU, Node 22. Not measured on a Mac or Windows: run `MAC.md` plus `pin-jit-check.mjs` and `pin-perf-check.mjs` there.
  Firmware that sleeps between events (FreeRTOS delay, Arduino `delay()`) runs the fast idle path; firmware that spins in a delay loop does not. No sub-frame accuracy: bit-banged output is a window average.
- The Electron page runs the same core in a module Worker (`worker/pin-worker.mjs`); the Electron gate has 4 `pins:` checks (31 total).

### Compiled firmware
`fixtures/rust-blink` is a no_std Rust blink for riscv32imc (`./fixtures/rust-blink/build.sh`; needs `rustup target add riscv32imc-unknown-none-elf` and `rustup component add llvm-tools`).
`rust-blink-check.mjs` runs it on the C3 emulator: alternating edges on GPIO2, steady period, runner reports pwm ~50 %. S3 and classic have no compiler here: covered by the shipped IDF hello_world only.

### Known gaps
Tracked with owners in `docs/ledgers/known-gaps.json` (checked by `node scripts/check-ledgers.mjs`; self-test `node scripts/known-gaps.check.mjs`). Highlights: console UART has no pad edges, busy-wait firmware is below 1x real time, Windows and macOS unverified.
