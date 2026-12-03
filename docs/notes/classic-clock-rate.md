# Classic ESP32: the reported CPU rate and the charged rate disagree

Measured 2026-12-03 on the pinned engine (checkout b27f72a0 with the two pinned patches, local rebuild) against
the repo tree at 81462d86. Linux only; Windows, macOS and real hardware UNVERIFIED.

## The defect

Two numbers describe the same clock and they do not agree:

- What the SoC charges: `SocBus::tick` (esp32/src/bus.rs:642-645) advances the cycle counter by
  `cycles * cpu_scale_half() / 2` per core cycle, and `cpu_scale_half()` (esp32/src/periph.rs:1169-1175)
  reads the modelled clock registers. RTC_CNTL 0x70[28:27] != 1 (XTAL, the reset state) returns 12, so the
  counter advances six reference ticks per instruction; the PLL branch maps CPUPERIOD_SEL 0/1/2 to 6/3/2
  (80/160/240 MHz).
- What the app is told: `pub const CPU_HZ: u64 = 240_000_000` (esp32/src/periph.rs:18), surfaced as
  `S::CPU_HZ` through esp-soc/src/machine.rs and returned by `esp32sim_cpu_hz`.

The same constant is also what device models divide by to turn ticks into microseconds: wifi.rs:95,139,182,581,
i2s.rs:56, ble.rs:20, board/aithinker.rs:14-15.

So the defect has two sizes. For a real IDF classic image the reported 240 MHz is wrong by 1.5x today; for our
bare-metal images it is wrong by 6x. One defect with two sizes and one fix: derive the reported number from the
same call that charges the cycles.

## Measurement 1: the charge is register-driven, not a constant

Same ALU mix on the classic board, built twice - as-is, and with the CPU clock programmed the way IDF does
(RTC_CNTL_OPTIONS0 0x3ff48070 source bits to PLL, DPORT 0x3ff0003c CPUPERIOD_SEL to 240 MHz) before the loop.
Cycles per instruction over six 200,000-cycle windows, JIT on and off identical:

- no clock write: 6.000, 6.000, 6.000, 6.000, 6.000, 6.000
- clock write: 3.788, 1.000, 1.000, 1.000, 1.000, 1.000 (the first window is the setup that ran before the write)

## Measurement 2: what a real IDF image does (JIT on and off identical)

The pinned classic IDF images from the engine checkout - classic-hello-bootloader.bin at 0x1000,
classic-hello-ptable.bin at 0x8000, classic-hello_world.bin at 0x10000 - booted through the rev3.0 ROM ELF:

- ROM: 6.000 ticks per instruction (40 MHz XTAL)
- after the bootloader: 3.000 (80 MHz PLL)
- after the app's clock init: 1.500 (160 MHz, IDF's default for ESP32), steady over the busy stretches of the
  first 24M cycles sampled in 100k steps; "Hello world!" on the console, 2,935 characters
- once the app idles the per-instruction ratio is meaningless, because the counter keeps advancing while the
  core waits

UNVERIFIED: this image is built at the default sdkconfig, so "IDF classic apps run at 240 MHz" is not measured;
160 is. Whether an image configured for 240 reaches 1.000 here was not tested.

## What follows

- The classic boot path should come up at the rate the missing second-stage bootloader would leave (80 MHz PLL),
  not at 240. A bare-metal image replaces that bootloader, so 240 at boot would make it faster than any real
  board running the same image.
- The boot write must not override a real image: an IDF image programs the clock itself.
- The S3 has no register-driven scaling at all (esp32s3/src/periph.rs:56, 1:1 tick), so its 240 MHz constant is
  consistent today and is left out of this change; its lack of scaling is its own gap.
