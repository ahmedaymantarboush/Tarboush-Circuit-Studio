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

## Measurement 3: what firmware reads as CCOUNT

A bare-metal probe spins until CCOUNT (rsr 240) has advanced N, then raises GPIO2 as an end marker, so the engine-side
number is the reference cycles elapsed when the loop finished. Two targets per chip, differenced so boot overhead cancels:

- classic: 240,000 ccounts -> 1,616,292 reference cycles; 480,000 -> 3,057,444; slope 6.0048 reference cycles per ccount
- S3 control: 240,000 -> 245,000; 480,000 -> 485,000; slope 1.0000

CCOUNT advances one per instruction on both chips. On classic the reference counter advances six per ccount, so the
240,000-ccount loop a sketch writes for a 1 ms delay takes 6.735 ms of emulated time on classic and 1.021 ms on the S3.

## What follows

- Firmware timing is internally consistent, not wrong: a classic core priced at 40 MHz is right for a chip whose clock
  registers say XTAL, and its ccount-timed delays are right for that core. The 200,000-ccount loop taking 5 ms is a
  40 MHz loop.
- The defect is the report. `esp32sim_cpu_hz` and the UI say 240 MHz while the SoC charges 40. Report-only fix: the rate
  must come from the same call that charges the cycles (`480_000_000 / cpu_scale_half()`), so the two cannot disagree.
- The boot write is dropped: a bare-metal image with no second-stage bootloader genuinely sits at the XTAL rate, and when
  a real image is booted its own bootloader (80 MHz PLL) and app (160 MHz) program the clock already.
- The S3 has no register-driven scaling (esp32s3/src/periph.rs:56, 1:1 tick), so its constant is consistent today; its
  lack of scaling is its own gap.
- Open, and its own ledger row: whether a real flashed board given the same naked image sits at 40 MHz too. If flashing
  always brings a bootloader that leaves 80 or 240, our 40 MHz is a fidelity gap against the hardware a user compares
  us to even though every delay is internally consistent.

## Answer: is a bare-metal classic image's 40 MHz a gap against hardware?

No. On a real ESP32 the mask ROM runs the CPU at 40 MHz XTAL, and the second-stage bootloader is what raises it.
ESP-IDF `components/bootloader_support/src/bootloader_clock_init.c` (master) says so twice: the wait-for-UART comment
reads "This is not needed on power on reset, when ROM bootloader is running at 40 MHz", and `bootloader_clock_configure()`
is the 2nd-stage bootloader's own call that sets `CONFIG_BOOTLOADER_CPU_CLK_FREQ_MHZ`. A naked image flashed at 0x1000
replaces that bootloader, so the ROM jumps to it at 40 MHz: the same image runs at 40 MHz on hardware, which is what the
engine prices. When a real image with its bootloader is booted instead, the engine follows it - 6.000 ticks per
instruction through ROM, 3.000 after the bootloader (80 MHz PLL), 1.500 after the app's clock init (160 MHz, IDF's
default for ESP32) - so both image kinds are faithful.

What is still wrong is only the reported rate, which is `mcu-classic-clock-two-numbers`.

Source: https://github.com/espressif/esp-idf/blob/master/components/bootloader_support/src/bootloader_clock_init.c
