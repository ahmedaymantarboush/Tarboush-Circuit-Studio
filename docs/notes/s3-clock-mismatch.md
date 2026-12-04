# ESP32-S3 board stops on the engine: guest CPU frequency 160 MHz vs the engine's fixed 240 MHz

Status: open defect, cause located, not fixed. Found 2026-12-04 against develop dfec7c2c, reproduced on a
production build served by the app's own loopback bridge (`vite preview`, `server/esp32simWeb.mjs`).
Linux, browser only. Windows, macOS, real hardware: UNVERIFIED.

## What happens

An ESP32-S3 board with the engine installed, in HEX mode, with a valid merged flash image, shows the engine chip
`Stopped`. Its title attribute reads "The board is stopped and the firmware does not run. The Sim notice says why;
the engine name in brackets gives the cause. (Stopped (the engine runner could not start))".

The runner does start a Worker (`assets/esp32simWorker.js` is constructed) and then refuses the board:

    Esp32Runner: the configured guest CPU frequency 160000000 Hz is not the rate this engine executes at
    (240000000 Hz); this engine build cannot run the CPU at another frequency

That message is the reason handed to `useFallback(cause='start-failed')` in `createSupervisedEsp32Runner`
(`src/simulation/esp32sim/engineSelect.ts`), which is why the board is stopped rather than run.

## Where the two numbers come from

- The throw: `src/simulation/esp32sim/pinBridge.ts:168`.
- The configured rate: `src/simulation/guestClock.ts:19` `S3_CPU_FREQ_DEFAULT_MHZ = 160`, applied to every
  ESP32-S3 row by `src/simulation/esp32sim/engineKinds.ts:46` (`cpuMhz: S3_CPU_FREQ_DEFAULT_MHZ` in `s3Row`).
- The engine's rate: the pinned build executes at 240 MHz and says so in the message above.
- The row's own choice list is `S3_CPU_FREQ_CHOICES_MHZ = [80, 160, 240]`, so 240 is selectable by hand; the
  default is the value that cannot run.

## Reproduction (no stub anywhere)

1. Build develop, run `npx vite preview` (this loads `server/esp32simWebPlugin.mjs`, so the real bridge serves
   the engine and ROMs; `/__esp32sim/status` answers `{"installed":true,...}` and `/__esp32sim/rom-esp32s3`
   answers 200 with 949552 bytes).
2. Examples -> "ESP32 Weather Station (DHT22)" -> Simulate.
3. Load firmware: a merged ESP32-S3 image, chip id 9, bootloader at 0x0, partition table at 0x8000, padded to
   the board's flash. The image used here is 4194304 bytes built from the engine checkout's `hw/atech/flash-0-1M.bin`
   (chip id 9) padded with 0xFF.
4. "Flash Firmware to ESP32-S3 & Switch to HEX Mode", then Compile & Run.
5. The engine chip reads Stopped and the console carries the 160 vs 240 MHz line.

Images that are NOT valid are refused earlier with precise reasons, which is correct behaviour and worth keeping
in mind when reading a Stopped badge: an app-only image ("this board needs a merged flash image"), a bootloader
built for another chip ("bootloader at 0x0 is built for chip id 32, this board needs 9"), and a merged image cut
short of its partition ("app partition app0 is not entirely inside the file: full partition padding is required").

## What is not established

- Whether the fix belongs in the row default (use the rate the engine executes at), in the engine (implement
  160 and 80 MHz), or in how the choice list is offered. That is a design decision, not made here.
- Whether the C3 path is unaffected: it carries no `cpuMhz`, and no C3 board was reachable in the built bundle to
  confirm it runs (the "Multi-Board: Arduino Uno <-> ESP32-C3 UART Bridge" example did not load).
- Whether the Sim notice carrying the detail is displayed in any panel. The badge title points at it, but the
  output dock's Serial Monitor, Faults, Protocol, Events and Sim views showed nothing about the clock mismatch.

## What the fix looks like in a browser (production build, real engine)

Built with `npx vite build` and served by `npx vite preview`, which loads `server/esp32simWebPlugin.mjs`, so the page
talks to the app's own loopback bridge with the pinned engine, the verified S3 ROM and a real merged image
(`/downloads/s3-valid-4m.bin`, 4 MiB, bootloader 0x0, partition table 0x8000, app 0x10000).

1. A project saved with the old default opens with CPU frequency 160 MHz, and Compile & Run still stops the board. The
   dock now shows the runner's own sentence, verbatim, under the event summary:

       Esp32Runner: the configured guest CPU frequency 160000000 Hz is not the rate this engine executes at
       (240000000 Hz); this engine build cannot run the CPU at another frequency

2. The SDK config picker offers the chip's three rates and says which ones this engine build can execute:
   `80 MHz - unsupported by this engine` (disabled), `160 MHz - unsupported by this engine (saved)` (the saved value,
   still selected and not disabled, so opening the panel never rewrites the project), `240 MHz`.

3. Setting the project to 240 MHz and applying removes the clock error: the worker reaches its ready state. The next
   stop is a different one, tracked as `esp32sim-first-advance-over-advance-timeout`: the first advance took 2546 to
   2718 ms (four runs), over the runner's 2000 ms timer, and the dock showed "The ESP32 worker is unresponsive".

## First-advance cost (node over workerCore, real engine and ROM, same image, one core)

wasm instantiate 87 to 98 ms, engine init 132 to 149 ms, first advance (100 ms of simulated time) 2546 to 2718 ms. The
second advance of the same 100 ms took 47 to 49 ms and ten later ones 30 to 600 ms (display and encoder setup frames
are the slow ones). So the first advance is a one-time cold start (ROM boot and JIT compile), not a slow engine per
frame: steady state runs about 2x real time on one core. The worker was slow, not unresponsive, so the notice wording
was wrong too. The fix gives an engine that has not yet answered one full 100 ms slice a 15 s budget and names the budget in the notice. In a browser the first advance is tiny (about 3000 cycles, 331 ms wall) and the cold cost lands in the second (2853 ms), which is why the budget follows emulated progress and not advance number one.

Browser result with the fix, 240 MHz, `s3-valid-4m.bin`: the toolbar reads `running 0.89x (target 1x, machine limit)` and later `running 1x`, no Stopped, and the Serial Monitor shows the ROM banner, `entry 0x403c98d4`, `CPU freq   : 240 MHz` from the firmware's own boot report, `Setup complete!` and `FreeRTOS tasks started!`. The usb and uart0 console sources both carry the boot text, so some lines appear twice.

A smaller merged image was tried first (`s3-valid-merged.bin`, 1 MiB) and the engine refused it: the app partition is
not padded to the end of the file, so a valid image has to carry the full flash size.
