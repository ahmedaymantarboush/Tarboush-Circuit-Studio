# A register-level blink for the ESP32-S3 and the classic ESP32

Status: working on both chips, measured on Linux. Generic-model; Windows and macOS UNVERIFIED. This closes the firmware
side of `mcu-no-xtensa-compiler`: the compiler exists now (docs/notes/xtensa-toolchain-fetch.md) and it compiles a blink
that runs on the pinned engine.

## What it is

`firmware/blink/blink.c` writes three registers and times itself with the Xtensa cycle counter. No SDK, no headers, no
library, no network:

| Chip | GPIO base | Enable outputs | Set high | Set low | Clock |
|---|---|---|---|---|---|
| ESP32-S3 | `0x60004000` | `+0x24` `GPIO_ENABLE_W1TS` | `+0x08` `GPIO_OUT_W1TS` | `+0x0C` `GPIO_OUT_W1TC` | `rsr ccount`, 160 MHz |
| classic ESP32 | `0x3FF44000` | same offsets | same | same | `rsr ccount`, 240 MHz |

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

- **ESP32-S3:** `esp32sim_load` kind 3 (app) plus `esp32sim_boot(1)`, the engine's direct app boot: the image is parsed,
  its segment copied into IRAM and the core starts at its entry. No bootloader.
- **Classic ESP32:** the engine has no direct app boot for this chip (`boot_app` refuses), so the image takes the
  software-bootloader slot at flash `0x1000` and the mask ROM loads it and jumps to its entry. No IDF bootloader, no
  partition table and no SDK sit between the ROM and the blink. The ROM's own console output confirms it:
  `load:0x40080000,len:120  entry 0x40080008`.

## Measured (Linux, one run each, JIT off)

| Chip | Half period asked for | Pad edges | Gap between edges |
|---|---|---|---|
| ESP32-S3 | 200,000 ccount ticks | 5, alternating | 200,064, 199,936, 200,064, 199,936 cycles |
| classic ESP32 | 200,000 ccount ticks | 5, alternating | 1,200,006 cycles, four times, identical |

Doubling the requested half period to 400,000 ticks doubles the S3 gap to 400,000 cycles.

The S3 honours a ccount deadline almost exactly (the +-64 cycles are the loop's own overhead around the deadline). The
classic model charges about 6 emulated cycles per instruction while CCOUNT advances one per instruction, so a
ccount-timed blink runs at a sixth of its intended rate in emulated time there. The interval is exact and repeatable, but
the rate is not silicon's; that is a model characteristic to record, not a firmware bug.

## Limits, stated plainly

- The 1 Hz build is what ships in `firmware/blink`; the gate test builds 200,000- and 400,000-tick variants so the gate
  stays fast. The 1 Hz variant is the same code with a different constant, but no test runs a full second of it.
- The classic timing factor above is unmeasured against silicon; the whole timing claim is generic-model.
- Windows and macOS: UNVERIFIED. The toolchain, the engine and this test have only been run on Linux x64.
- The test skips loudly, never quietly, when `ESP32SIM_DIR` or the toolchain is missing.

## Process note

The firmware and this harness were developed through the experiments that established the image format, so the test was
written after the blink first ran, not before it. The red-first rule was not followed for this slice. The first red I did
observe was the classic case failing with zero edges when the test still used the IDF bootloader path; switching to the
ROM slot is what made it pass, and that is recorded above as the boot path rather than hidden.
