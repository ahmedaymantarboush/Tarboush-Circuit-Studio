# A register-level blink for the ESP32-S3 and the classic ESP32

Status: working on both chips, measured on Linux, both S3 boot paths checked against each other. Generic-model; Windows
and macOS UNVERIFIED; nothing run on hardware. This closes the firmware
side of `mcu-no-xtensa-compiler`: the compiler exists now (docs/notes/xtensa-toolchain-fetch.md) and it compiles a blink
that runs on the pinned engine.

## What it is

`firmware/blink/blink.c` writes three registers and times itself with the Xtensa cycle counter. No SDK, no headers, no
library, no network:

| Chip | GPIO base | Enable outputs | Set high | Set low | Clock |
|---|---|---|---|---|---|
| ESP32-S3 | `0x60004000` | `+0x24` `GPIO_ENABLE_W1TS` | `+0x08` `GPIO_OUT_W1TS` | `+0x0C` `GPIO_OUT_W1TC` | `rsr ccount`, 160 MHz |
| classic ESP32 | `0x3FF44000` | same offsets | same | same | `rsr ccount`, 40 MHz out of reset (PLL 80/160/240 once programmed) |

The pin is GPIO2 (the classic DevKit V1's onboard LED; a free pad on the S3). The half period is `CPU_HZ / 2` cycles, so
the committed firmware blinks at 1 Hz, and it waits for an absolute CCOUNT deadline rather than counting loop iterations,
so the interval does not depend on how expensive the loop body is.

`firmware/blink/start.S` sets the stack, zeroes `.bss` and calls `main`. The linker scripts put code and read-only data
in IRAM and data, bss and the stack in DRAM, so no flash mapping is involved on either chip.

## How it is built and packed

`scripts/xtensa-blink.mjs` runs the fetched toolchain (`-nostdlib -nostartfiles -ffreestanding -Os -mtext-section-literals`),
reads the ELF's entry and `PT_LOAD` segments, and packs an ESP application image: a 24-byte header, an 8-byte header plus
data per segment, then the checksum byte. Nothing is committed prebuilt; the test builds it and asserts the bytes.

Two details were measured against the real mask ROM, not assumed:

- **Segment lengths must be a multiple of 4.** The IDF 5.5.4 bootloader answers "invalid segment length 0x77" for a
  119-byte segment; esptool writes the padded length for the same reason.
- **The checksum is the XOR of the segment DATA only, seeded `0xEF`, and it sits at the last byte of the body rounded up
  to 16 bytes** (`align16(body) - 1`), not immediately after the data. Both readers were probed with a byte pattern and
  both reported the byte they read at that index: the classic mask ROM at two code sizes (119 and 195 bytes), and the
  IDF second-stage bootloader. A checksum over the headers as well, or at `body.length`, is refused by both. This is
  derived from behaviour, not from a published format description, and it is measured for a single-segment image; a
  multi-segment image is untested.

## How each chip boots it

- **ESP32-S3, direct:** `esp32sim_load` kind 3 (app) plus `esp32sim_boot(1)`, the engine's direct app boot: the image is
  parsed, its segment copied into IRAM and the core starts at its entry. This is the engine's shortcut and it skips the
  ROM, so it is the less faithful of the two S3 paths.
- **ESP32-S3, through its mask ROM (measured):** the same image sits at flash `0x0`, where the S3 ROM looks for a
  bootable image, and `esp32sim_boot(0)` runs the ROM. The ROM prints `entry 0x40370008` and the blink runs with edges
  `200064, 199936, 200064, 199936` - identical, cycle for cycle, to the direct path. Both paths are in the test, so the
  shortcut is checked against the faithful one rather than trusted.
- **Classic ESP32:** the engine has no direct app boot for this chip (`boot_app` refuses), so the image takes the
  software-bootloader slot at flash `0x1000` and the mask ROM loads it and jumps to its entry. The ROM's own console
  output confirms it: `load:0x40080000,len:120  entry 0x40080008`.

### Boot-path caveats, stated rather than implied

- There is no partition table and no IDF application here: the image is a single app image written at the offset each
  ROM reads, not a factory-partition layout. So neither path says anything about how an ESP-IDF app boots, and a
  regression in IDF boot (partition lookup, second-stage bootloader, OTA selection) would not show up here.
- The classic path is a mask-ROM boot of our own image out of the bootloader slot, which is faithful to the ROM's own
  loader but is not an IDF second-stage bootloader: no `esp_image` verification beyond the checksum, no partition scan.
- The image header's SPI mode, flash size and flash speed bytes are constants this harness writes (mode 0, size 2 = 4 MB)
  and nobody has tried them on silicon. They are not read back or verified here; the engine parses the header without
  acting on them.
- Nothing in this note was run on hardware. Every timing figure below is the generic model's.

## Measured (Linux, one run each, JIT off)

| Chip | Path | Half period asked for | Pad edges | Gap between edges |
|---|---|---|---|---|
| ESP32-S3 | direct app boot | 200,000 ccount ticks | 5, alternating | 200,064, 199,936, 200,064, 199,936 cycles |
| ESP32-S3 | mask ROM from flash 0x0 | 200,000 ccount ticks | 5, alternating | 200,064, 199,936, 200,064, 199,936 cycles (identical) |
| classic ESP32 | mask ROM from the 0x1000 slot | 200,000 ccount ticks | 5, alternating | 1,200,006 cycles, four times, identical |

Doubling the requested half period to 400,000 ticks doubles the S3 gap to 400,000 cycles.

The S3 honours a ccount deadline almost exactly (the +-64 cycles are the loop's own overhead around the deadline). The
classic model charges about 6 emulated cycles per instruction while CCOUNT advances one per instruction, so a
ccount-timed blink runs at a sixth of its intended rate in emulated time there.

That factor is **not** a defect in the timing, and the gap `mcu-classic-ccount-timing-factor` is closed. CCOUNT counts CPU clock
cycles and the classic core runs at 40 MHz out of reset, so the delay is 200,000 / 40 MHz = 5.000 ms, which is what the
model produced. The earlier reading assumed 240 MHz. What was wrong was the clock we reported; see
`docs/notes/classic-clock-split.md`. The test that used to pin "the defect" was flipped on purpose: it now asserts the ratio
equals the S3 clock over the classic clock (240 / 40 = 6).

## The engine rate

The settable CPU frequency for the other chips (`clock-engine-rate-fixed`) is separate work. It no longer gates a classic
CCOUNT fix, because there is nothing to fix in classic timing; the classic now reports its live clock through `cpu_hz`.

## Limits, stated plainly

- The 1 Hz build is what ships in `firmware/blink`; the gate test builds 200,000- and 400,000-tick variants so the gate
  stays fast. The 1 Hz variant is the same code with a different constant, but no test runs a full second of it. The 1 Hz
  claim is the S3's: the classic runs the same CCOUNT count at 40 MHz out of reset, six times longer than the S3's 240 MHz, so the
  classic build is about 0.17 Hz at its reset clock and no rate is claimed for silicon.
- The classic timing is unmeasured against silicon; the whole timing claim is generic-model.
- The S3's mask-ROM path is measured and agrees with the direct path, but it is the engine's ROM model, not silicon.
- Windows and macOS: UNVERIFIED. The toolchain, the engine and this test have only been run on Linux x64.
- The test skips loudly, never quietly, when `ESP32SIM_DIR` or the toolchain is missing.

## Process note

The firmware and this harness were developed through the experiments that established the image format, so the test was
written after the blink first ran, not before it. The red-first rule was not followed for this slice. The first red I did
observe was the classic case failing with zero edges when the test still used the IDF bootloader path; switching to the
ROM slot is what made it pass, and that is recorded above as the boot path rather than hidden.
