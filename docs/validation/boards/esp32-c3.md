# Validation card: ESP32-C3-DevKitM-1 (board)

## Part

- Catalog kind: `esp32-c3`
- Part: ESP32-C3-DevKitM-1.
- Header source: tables J1 (left) and J3 (right), 15 pins each.

## Accuracy label

`generic-model`

## Sources

- Espressif user guide, https://docs.espressif.com/projects/esp-dev-kits/en/latest/esp32c3/esp32-c3-devkitm-1/user_guide.html, proprietary-own, opened 2026-11-27 (ledger). Read: the header block tables.
- arduino-esp32 variant, https://github.com/espressif/arduino-esp32/blob/master/variants/esp32c3/pins_arduino.h, LGPL-2.1, idea-reference-only, opened 2026-11-27 (ledger). Read: default SDA, SCL, SS, MOSI, MISO, SCK and LED numbers.

## Model

Layout `esp32C3DevKitLayout` in `src/catalog/mcuCatalog.ts`. Bus pins follow the variant: SDA 8, SCL 9, SS 7, MOSI 6, MISO 5, SCK 4, UART on G21/G20. The RGB LED is GPIO8. The board has no documented revisions. Pin ids that exist on both the old and new header keep their id so saved wires stay connected. Repeated supply pins are `3V3_2`, `5V_2` and `GND2` onward.

ADC2: GPIO5 is ADC2 channel 0, stored as 10 (ADC1 channels keep their number; ESP-IDF GPIO guide for the ESP32-C3, https://docs.espressif.com/projects/esp-idf/en/stable/esp32c3/api-reference/peripherals/gpio.html, Apache-2.0 repo licence, reference only, ledger). ADC2 cannot be read while Wi-Fi is on; UNVERIFIED here: the simulator does not model that limit. A sketch still addresses the pin by its GPIO number.

## Test cases

- `src/__tests__/c3FamilyHeaders.test.ts` (53 tests for the four boards): both columns in order, unique ids and pin count, SDA/SCL/SPI/UART pin types match the variant, I2C scan, analogRead, Serial and PWM through the engine, saved-project load notes in English and Arabic for removed pins, and these cards with their ledger entries. Before the change 28 failed; analogRead, Serial and PWM passed on the old layout and still pass.

## Known limits

- The on-board RGB LED is modelled as a plain LED on GPIO8.
- Saved projects with wires on pins the new header lacks load with a visible note per wire; wires are kept.
- SPI: the Arduino runtime does not implement SPI.transfer on any board, so there is no SPI behaviour to compare; the spi_* pin types are tested.
- Windows and macOS are unverified.

## Status

draft, reviewer: pending QA, date: 2026-11-27
