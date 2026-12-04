# S3 PSRAM: one mode per board (design note, no code)

Status: DESIGN FOR REVIEW. No engine or catalog change is made by this note. Linux only; real silicon, Windows, macOS UNVERIFIED.
Sources: docs/ledgers/sources.json entries dated 2026-12-04 (ESP-IDF v5.5.4 esp_psram, S3 TRM v1.8, APS6408L Rev 4.0, ESP-PSRAM64H v1.0 from an UNOFFICIAL MIRROR: mirror-sourced claims are marked). Ground truth below is a real ESP-IDF v5.5.4 esp_psram_init image run on the pinned engine.

## What the real driver does against the model (measured)
Real images: ESP-IDF v5.5.4 (git 735507283d5b2f9fb363a1901172dbd9e847945d), app only calls esp_psram_is_initialized and esp_psram_get_size, built for esp32s3 with SPIRAM_MODE_OCT and with SPIRAM_MODE_QUAD, 40 MHz. Booted through the mask ROM on the lead's wasm (sha256 b87e91ce...b777), 8 MB flash.
- octal image, 8 MB part: boots, "SPI SRAM memory test OK", initialized=1 size=8388608, no notice.
- quad image, 8 MB and 2 MB part: boots, memory test OK, initialized=1 with the right size, BUT the engine raises two cause-6 notices (PSRAM command 2 write, command 3 read). The real quad driver sends a data write/read (the "is it connected" check, 0x02/0x03 in SPI mode) BEFORE its 0x66/0x99/0x35, per esp_psram_impl_ap_quad.c. So today's cause 6 is a false alarm on the real driver. The mirror datasheet says the part powers up in SPI mode, so those commands are legal; it also asks for a user reset to finish init. Whether the check before the reset works on silicon: UNKNOWN.
- octal image, 0 MB part: the real driver prints "PSRAM chip is not connected, or wrong PSRAM line mode" and aborts. Same for the quad image. This matches the source.
- octal image, 2 MB part: the model answers the octal write/read check, then the MR read is 0xff (cause 4), so the driver gets size 0 and the app dies with StoreProhibited. A real octal driver on a quad-only part would stop at the check ("not connected, or wrong PSRAM line mode"). The model's failure is later and unrelated.
Not measurable yet: the wrong-family case on one board (octal image on a quad part and the reverse) because the model has one part that answers both.

## How the mode is fixed
Today: the engine ABI is esp32sim_new(board, flashMb, psramMb), with no mode. The catalog has psramKb and the mode only as free text in the card.
Card text for the S3 boards: DevKitC-1 "None (N8) or 2 MB (N8R2)" (mode not stated), DevKitC-1 N16R8 and S3-CAM N16R8 "8 MB Octal SPI", XIAO ESP32-S3 Sense "8 MB" (not stated), Adafruit Metro ESP32-S3 "8 MB" (not stated), Arduino Nano ESP32 "8 MB (octal)".

Proposal:
1. A board field psramMode: 'quad' | 'octal' | 'unspecified', in the catalog next to psramKb. The board is the hardware, so the board decides; a first-command-family rule is rejected because a wrong first command would silently pick the mode.
2. Cards that state the mode (N16R8, S3-CAM N16R8, Nano ESP32: octal) get it now. Cards that do not (DevKitC-1 N8R2, XIAO Sense, Metro) stay 'unspecified' until the board's own datasheet says it (for example the ESP32-S3-WROOM-1 datasheet could justify 'quad' for N8R2 later; not read yet, so UNKNOWN now). No value is inferred from the size. 'unspecified' keeps today's behavior (both families answer) and says so once per run.
3. Engine side: one new ABI input for the mode (an engine patch, a separate slice, ABI addition only). With a mode set, a command of the other family is an unmodelled command: 0xff and a new cause 8, which stops the board (the ABI plan note defines it; this note's earlier "cause 4" is superseded). The 0xff is the model's answer, not a measurement of any part. That is the loud form of what real firmware sees on silicon: the driver's own check fails with "not connected, or wrong PSRAM line mode". Source: the octal command table defines no quad opcodes (APS6408L Sec 8.4); one mode per Kconfig choice (esp_psram CMakeLists v5.5.4); the quad part ignoring octal words is UNKNOWN, so for quad boards the refusal is a model choice, labeled that way in the notice.
4. If the firmware's driver family disagrees with the board, the board wins and the run shows it: the first foreign command raises cause 8 and the serial line names the board mode and the command family.

## Pick B revised by the real-driver evidence
Cause 6 on the SPI1 path must change: the real quad driver legitimately sends data commands before its reset. Proposal: drop cause 6 for SPI1 data commands used before a reset or mode write (it fires on correct firmware), and keep one non-stopping notice only for a cache-window access when no SPI1 init traffic has been seen at all in the run, citing the esp_psram.c ordering (chip init inside esp_psram_init before the MMU map). Whether that window notice also fires on correct firmware is checked with the same real images before it ships.

## Migration note (draft text)
"The simulated ESP32-S3 PSRAM is now one chip type per board (quad or octal), not both at once. Projects whose firmware sends commands of the other type, for example an octal driver on a quad board, now stop with a PSRAM command error instead of getting an answer. Check the PSRAM mode in your sdkconfig (SPIRAM_MODE_QUAD or SPIRAM_MODE_OCT) against your board. Boards whose card does not state the PSRAM type keep the old behavior until it is confirmed."
Ledger: psram-spi-path-answers-without-init (update), psram-partially-modelled (update), new row: "quad driver's pre-reset data commands raise cause 6" until that slice lands.

## Open
- Quad boards: which S3 cards are quad with a stated source.
- 2 MB octal case: should a density the octal table lacks refuse the check (as the real driver would see a quad part) instead of answering the write/read check.
