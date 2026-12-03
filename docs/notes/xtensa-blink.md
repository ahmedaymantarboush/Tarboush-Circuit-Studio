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

That factor is a **defect in the model, not a characteristic of emulation**, and it is recorded as an open known gap
(`mcu-classic-ccount-timing-factor`, severity high, in `docs/ledgers/known-gaps.json`). It is exact and repeatable, so it
is not noise; it is unmeasured against silicon, and it is wrong in the direction that matters, because it makes every
ccount-timed loop on the classic run slow. Classic timing is therefore **not representative**, and this note claims no
rate for the classic at all - in particular it does not claim 1 Hz. A test pins the current relation (classic gap about
6x the S3 gap for the same requested half period) so that a fix has to flip that test on purpose instead of the gap
drifting silently.

## What fixing it waits on: the engine rate

The fix is sequenced after the engine's settable CPU frequency (`clock-engine-rate-fixed`), not before it, and it is one pass:
both changes land in the engine's step loop, so doing them separately would re-baseline classic timing twice. The rate
threads through six chips today - esp32 (classic), esp32s3, esp32c3, esp32c6, esp32p4 (both revisions) and esp32s31 - at
193 references counted when the upstream branch was prepared.

The route chosen for the classic part is the physically right one: charge CCOUNT the same per-instruction cycles the model
charges. The cheaper option, charging one cycle for simple instructions, would leave CCOUNT disagreeing with the model
everywhere else, which is a second documented gap rather than a fix.

After that pass these slices are re-measured, one by one: the PWM pad slice (`p0/pwm-pad-servo-v1`), the UART pad-edge
slice (`p0/mcu-uart-pad-edges-v1`), ADC sample timing, and the classic blink in this note (1,200,006 cycles for a
200,000-tick half period today). The pinning test in `src/__tests__/xtensaBlinkFirmware.test.ts` is deleted when the fix
lands, on purpose, because the relation it pins is the defect. Which measurements need real hardware is a separate
decision, taken when the pass starts.

## Limits, stated plainly

- The 1 Hz build is what ships in `firmware/blink`; the gate test builds 200,000- and 400,000-tick variants so the gate
  stays fast. The 1 Hz variant is the same code with a different constant, but no test runs a full second of it. The 1 Hz
  claim is the S3's: on the classic the same firmware is about six times slower in emulated time (the gap above), so the
  classic build is not 1 Hz in the model and is not claimed to be 1 Hz on silicon either.
- The classic timing factor above is unmeasured against silicon; the whole timing claim is generic-model.
- The S3's mask-ROM path is measured and agrees with the direct path, but it is the engine's ROM model, not silicon.
- Windows and macOS: UNVERIFIED. The toolchain, the engine and this test have only been run on Linux x64.
- The test skips loudly, never quietly, when `ESP32SIM_DIR` or the toolchain is missing.

## Process note

The firmware and this harness were developed through the experiments that established the image format, so the test was
written after the blink first ran, not before it. The red-first rule was not followed for this slice. The first red I did
observe was the classic case failing with zero edges when the test still used the IDF bootloader path; switching to the
ROM slot is what made it pass, and that is recorded above as the boot path rather than hidden.
