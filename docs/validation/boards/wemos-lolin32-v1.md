# Validation card: WEMOS LOLIN32 v1.0.0 (board)

## Part

- Catalog kind: `wemos-lolin32-v1` (new kind; the old kind `wemos-lolin32` is now the LOLIN32 Lite, see its card).
- Manufacturer and part number: WEMOS LOLIN32 v1.0.0 (ESP-WROOM-32, 4 MB flash, retired product).
- Header source: schematic V1.0.0, headers P2 (1x16) and P3 (1x20).

## Accuracy label

`generic-model`

## Sources

- LOLIN32 v1.0.0 schematic, https://mischianti.org/wp-content/uploads/2023/11/schematic_wemos_lolin32_v1.0.0.pdf, proprietary-own, opened 2026-11-27 (ledger), rendered and read. P2: 3V3, EN, IO36 (VP), IO39 (VN), IO32, IO33, IO34, IO35, IO25, IO26, IO27, IO14, IO12, IO13, +5V, GND. P3: GND, TXD0, RXD0, 3V3, IO22, IO21, GND, GND, IO19, IO23, IO18, IO5, 3V3, IO17, IO16, IO4, IO0, GND, IO2, IO15. LED2 runs from IO5 through 2k to 3V3.
- LOLIN32 wiki page (archive), https://web.archive.org/web/20181114100348/wiki.wemos.cc/products:lolin32:lolin32, proprietary-own, opened 2026-11-27 (ledger): 26 digital IO, 12 analog inputs, 4 MB flash, 3.3 V IO.

## Model

Pin list in `src/catalog/mcuCatalog.ts` (`lolin32Layout`): P2 on the left, P3 on the right. Repeated supplies have ids `3V3`, `3V3_2`, `3V3_3` and `GND` to `GND5`; the 5V pin has the id `VIN` (label 5V). The LED is on GPIO5 and lights when the pin is LOW (`builtInLedActiveLow`). Before this card the catalog had no v1.0.0 board; the LOLIN32 entry used the generic ESP32 DevKit header.

ADC map (ESP-IDF GPIO guide for the ESP32, https://docs.espressif.com/projects/esp-idf/en/stable/esp32/api-reference/peripherals/gpio.html, Apache-2.0 repo licence, reference only, ledger): ADC1 is GPIO36 to 39 (channels 0 to 3) and GPIO32 to 35 (channels 4 to 7); ADC2 is GPIO4, 0, 2, 15, 13, 12, 14, 27, 25, 26 (channels 0 to 9). The catalog `adc` value is the channel for ADC1 and ADC2 channel n is stored as 10 plus n (GPIO4 is 10, GPIO26 is 19), as on the S2, S3 and C3. A sketch still addresses the pin by its GPIO number. ADC2 cannot be read while Wi-Fi is on (ESP-IDF ADC guidance); UNVERIFIED here: the simulator does not model that limit. Before this the ADC2 pins had no channel, so analogRead on them returned 0 with a notice. Pin ids and types are unchanged.

## Test cases

- `src/__tests__/lolin32Pins.test.ts` (23 tests, shared with the Lite card): both header columns in order, the 26 digital IO count, the VIN id, LED GPIO and polarity, unique ids, analogRead, I2C scan, Serial and PWM readback through the engine on both kinds, the supply pins through the solver, the saved-project load notes in English and Arabic, and both cards. The v1 tests cannot run on the old catalog (no such kind). On the old Lite kind the analogRead, Serial and PWM tests passed before and after; the I2C scan on GPIO19/GPIO23 failed before (those pins were typed SPI, so a DS3231 there was not found) and passes now.

## Known limits

- UNVERIFIED: the physical side each header sits on in the drawing; P2 is placed left and P3 right.
- SPI: the Arduino runtime does not implement SPI.transfer on any board, so there is no SPI behaviour to compare; the spi_* pin types are tested.
- The USB-serial chip, battery charger and 5V switch are not modelled.
- Windows and macOS are unverified.

## Status

draft, reviewer: pending QA, date: 2026-11-27
