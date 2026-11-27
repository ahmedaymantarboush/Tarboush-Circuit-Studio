# Validation card: Raspberry Pi Zero 2 W (board)

## Part

- Catalog kind: `rpi-zero-2w`
- Part: Raspberry Pi Zero 2 W.
- Header source: figure, counts and pins 27/28 on the Raspberry Pi docs page; full 1 to 40 pin order from pinout.xyz (third party), and the pin table in the docs source file (adoc).

## Accuracy label

`generic-model`

## Sources

- Raspberry Pi documentation, GPIO on Raspberry Pi, https://github.com/raspberrypi/documentation/blob/master/documentation/asciidoc/computers/raspberry-pi/gpio-on-raspberry-pi.adoc, proprietary-own, opened 2026-11-27 (ledger). Read: the 40-pin header statement for B+ and later and all Zero models, ID_SD/ID_SC on pins 27 and 28, and the pin table 1 to 40 in the adoc source file. QA reports the rendered page shows only the figure, counts and pins 27/28, so the full order is not claimed from the rendered page.
- pinout.xyz (third party, not Raspberry Pi), https://pi.pinout.xyz/, third-party-unlicensed, idea-reference-only, opened 2026-11-27 (ledger). Read: all 40 pins with name and I2C/SPI/UART/PWM function; corroborates the full pin order.
- Raspberry Pi 4 datasheet, https://datasheets.raspberrypi.com/rpi4/raspberry-pi-4-datasheet.pdf, proprietary-own, opened 2026-11-27 (ledger). Read: the 40-pin header statement and the alternate function table (SDA1, SCL1, SPI0, TXD0, RXD0, PWM0, PWM1).

## Model

`rpi40Layout` in `src/catalog/mcuCatalog.ts`: odd pins on the left, even pins on the right, labels carry the header pin number. The test compares all 40 pins of this board with the vendor table (name, GPIO number, and the I2C, SPI, UART and PWM type where the page names one). No pin differed, so the catalog layout is unchanged.

## Test cases

- `src/__tests__/rpiPinTable.test.ts`: per board, pin order and side, then 40 pin-by-pin checks, then this card and its ledger entries. The tests pass on the old code too, because the shared layout was already correct. `src/__tests__/rpiHeader.test.ts` (existing) still covers GPIO0 to GPIO27.

## Known limits

- UNVERIFIED: the Zero 2 W header is an unpopulated footprint on the real board (product brief); the model draws it populated.
- The header is the same standard layout for all four boards, so they share one layout (`rpi40Layout`). This card records that the layout was checked pin by pin and did not need to change.
- GPIO19 and GPIO16 and GPIO17 have SPI1 and PCM functions that the model does not type; each pin has one type.
- Peripheral behaviour differs per SoC (BCM2711, BCM2837B0, RP1, RP3A0) and is not modelled per board here.
- Windows and macOS are unverified.

## Status

draft, reviewer: pending QA, date: 2026-11-27
