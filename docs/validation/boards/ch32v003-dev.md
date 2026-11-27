# Validation card: WCH CH32V003F4P6 (board)

## Part

- Catalog kind: `ch32v003-dev`
- Part: WCH CH32V003F4P6, QingKe RV32EC, TSSOP20, 3.3 V or 5 V supply.
- Pin order source: WCH CH32V003DS0 V1.8 TSSOP20 pin table. Arduino numbering: openwch arduino_core_ch32 variant.

## Accuracy label

`generic-model`

## Sources

- WCH CH32V003 datasheet CH32V003DS0 V1.8, https://ch32-riscv-ug.github.io/CH32V003/datasheet_en/CH32V003DS0.PDF, proprietary-own (no open grant found), opened 2026-11-27 (ledger). Read: 48 MHz, 16 KB CodeFlash, 2 KB SRAM, TSSOP20 pins 1 (PD4) to 20 (PD3), FT (5 V tolerant) marks on PC1, PC2, PC5 and PC6.
- openwch variant_CH32V003F4.cpp, https://raw.githubusercontent.com/openwch/arduino_core_ch32/main/variants/CH32V00x/CH32V003F4/variant_CH32V003F4.cpp, BSD-3-Clause (file header, ledger corrected from proprietary-own), idea-reference-only. Read for digitalPin[] order D0 PA1 to D17 PD7 and the A0 to A7 pin comments.
- openwch variant_CH32V003F4.h, https://raw.githubusercontent.com/openwch/arduino_core_ch32/main/variants/CH32V00x/CH32V003F4/variant_CH32V003F4.h, BSD-3-Clause (file header), idea-reference-only. Read: LED_BUILTIN is PNUM_NOT_DEFINED, ADC_RESOLUTION 10.
- openwch wiring_analog.h, https://raw.githubusercontent.com/openwch/arduino_core_ch32/main/cores/arduino/wiring_analog.h, LGPL-2.1-or-later (file header, ledger corrected), idea-reference-only. Read: analogRead default 10 bits, analogReadResolution() settable.

## Model

- TSSOP20 package drawn as two columns: left pins 1 to 10, right pins 20 down to 11, each labelled with the package pin number. 18 I/O pins, VSS and VDD.
- `gpio` is the core digitalPin[] index (D0 PA1, D1 PA2, D2 to D5 PC0 to PC3, D6 PC4, D7 to D9 PC5 to PC7, D10 PD0 to D17 PD7).
- Types: USART PD5 (TX) and PD6 (RX); I2C PC1 (SDA) and PC2 (SCL); SPI PC5 (SCK), PC6 (MOSI), PC7 (MISO); ADC on PA1, PA2, PC4, PD2, PD3, PD4.
- Only PC1, PC2, PC5 and PC6 are 5 V tolerant. PD7 is NRST after reset. No on-board LED: LED_BUILTIN gives the no-LED notice.
- analogRead scales to 10 bits (0 to 1023); analogReadResolution(12) gives the 12-bit scale.

## Test cases

- `src/__tests__/ch32v003Pins.test.ts`: pin order and labels, digitalPin indices, A0 to A7 names, UART, I2C, SPI and ADC types, FT pins, VDD and VSS, no LED, saved C3 projects, analogRead at 10 bits and 12 bits, I2C scan on PC1 and PC2, digitalWrite on PC6 to PC7, LED_BUILTIN notice.
- `src/__tests__/ch32v003Card.test.ts`: this card and its ledger entries.

## Known limits

- UNVERIFIED: the numeric value of the core A0 to A7 constants. The simulator uses the digital pin number for them; the variant file was read for the pin comments only.
- UNVERIFIED: the datasheetUrl in the catalog (a wch-ic.com page) was not opened. The datasheet read for this card is the ch32-riscv-ug.github.io copy.
- Not modelled: timers, the 48 MHz clock tree and the option bytes.
- Binary firmware runs on the generic subset, not a RV32EC model.
- Windows and macOS are unverified.

## Status

draft, reviewer: pending QA, date: 2026-11-27
