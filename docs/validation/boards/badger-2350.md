# Validation card: Pimoroni Badger 2350 (board)

## Part

- Catalog kind: `badger-2350`
- Part: Pimoroni Badger 2350 (Badgeware Badger), RP2350A dual Cortex-M33 at 250 MHz, 520 KB SRAM, 16 MB QSPI flash, 8 MB PSRAM, 2.7 in e-paper, RM2 Wi-Fi and Bluetooth, 3.3 V logic.
- It has no Pico-style header. The user-reachable connector is the Qw/ST socket (3V3, GND, SDA, SCL); the other pins are on-board nets listed so a sketch can use them.

## Accuracy label

`generic-model`

## Sources

- Pimoroni badger2350 board/pins.csv, https://raw.githubusercontent.com/pimoroni/badger2350/main/board/pins.csv, MIT (repository LICENSE file, Copyright (c) 2026 Pimoroni Ltd), not copied, opened 2026-11-27 (ledger). Read: every net to GPIO number.
- Pimoroni product page, https://shop.pimoroni.com/products/badger-2350, no open licence, facts only, opened 2026-11-27 (ledger). Read: display, RP2350A, 250 MHz, 520 KB SRAM, 16 MB flash, 8 MB PSRAM, RM2 radio, buttons, connectors.
- Adafruit product page https://www.adafruit.com/product/6464 (existing ledger entry): RM2 Wi-Fi and Bluetooth.

## Model

`badgerLayout` in `src/catalog/mcuCatalog.ts`. The audit found the pin map correct: all 25 GPIO nets of pins.csv (CL0 to CL3 on GPIO0 to 3, SDA 4, SCL 5, buttons, e-paper SPI on 17 to 19 with DC 20, RES 21, BUSY 16, VBUS_DETECT 12, RTC_ALARM 13, VBAT_SENSE 26, POWER_EN 27, SENSE_1V1 28), the I2C, SPI and ADC types, and no GPIO25 LED. The specs match the product page. Changes: the specs now state the display resolution (264 x 176) and the 16 MB flash, and name the sources. The licence record of pins.csv was wrong ("proprietary-own"); it is MIT. No pin changed.

- Runtime family lists: `badger-2350` is already in the two arduino-pico kind regexes in `src/simulation/cPythonRuntime.ts` (`isPico()`, about line 3917, and the `round`/`roundf` check, about line 4741). I searched the rest of `src` for the kind and found no other list that names it.

## Test cases

- `src/__tests__/badgerCard.test.ts` (new): clock, SRAM, flash, PSRAM and voltage, radio and USB flags, display size, CHARGE_STAT absent, this card, the corrected MIT licence entry and the product page facts in the ledger. The ledger and display tests were red before the change.
- `src/__tests__/badger2350Pins.test.ts` (existing): the full pins.csv map, labels, types and regressions.

## Known limits

- UNVERIFIED: the on-screen order of the pins (the board has no header).
- Not in the catalog: CHARGE_STAT (an expander line, EXT_GPIO2) and the RM2 radio lines (GPIO23 to 25 and 29 are not in pins.csv).
- Not modelled: the e-paper panel, battery and charger, RTC, case lighting, SWD.
- Hex firmware: there is no RP2350 emulator in this application (rp2040js emulates the RP2040 only), so this board uses the generic hex runner and never the RP2040 runner (src/__tests__/rpHexRunnerSelect.test.ts).
- Windows and macOS are unverified.

## Status

draft, reviewer: pending QA, date: 2026-11-27
