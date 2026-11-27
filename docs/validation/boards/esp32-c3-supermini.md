# Validation card: ESP32-C3 SuperMini (Tenstar, V1601 silkscreen) (board)

## Part

- Catalog kind: `esp32-c3-supermini`
- Part: ESP32-C3 SuperMini (Tenstar, V1601 silkscreen).
- Header source: two 8-pin rows on the NuttX board page.

## Accuracy label

`generic-model`

## Sources

- NuttX ESP32-C3 SuperMini page, https://nuttx.apache.org/docs/latest/platforms/risc-v/esp32c3/boards/esp32c3-supermini/index.html, proprietary-own, opened 2026-11-27 (ledger). Read: the two pin rows and the GPIO8 LED.
- arduino-esp32 variant, https://github.com/espressif/arduino-esp32/blob/master/variants/nologo_esp32c3_super_mini/pins_arduino.h, LGPL-2.1, idea-reference-only, opened 2026-11-27 (ledger). Read: default bus pin numbers and LED.

## Model

Layout `esp32C3SuperMiniLayout`. Left: 5V G 3V3 4 3 2 1 0. Right: 5 6 7 8 9 10 20 21. Bus pins follow the `nologo_esp32c3_super_mini` variant: SDA 8, SCL 9, SS 7, MOSI 6, MISO 5, SCK 4. The LED is GPIO8 and active low (`builtInLedActiveLow`). GPIO18 and GPIO19 are the USB pins and are not broken out. This is not an Espressif board. Pin ids that exist on both the old and new header keep their id so saved wires stay connected. Repeated supply pins are `3V3_2`, `5V_2` and `GND2` onward.

ADC2: GPIO5 is ADC2 channel 0, stored as 10 (ADC1 channels keep their number; ESP-IDF GPIO guide for the ESP32-C3, https://docs.espressif.com/projects/esp-idf/en/stable/esp32c3/api-reference/peripherals/gpio.html, Apache-2.0 repo licence, reference only, ledger). ADC2 cannot be read while Wi-Fi is on; UNVERIFIED here: the simulator does not model that limit. A sketch still addresses the pin by its GPIO number.

## Test cases

- `src/__tests__/c3FamilyHeaders.test.ts` (53 tests for the four boards): both columns in order, unique ids and pin count, SDA/SCL/SPI/UART pin types match the variant, I2C scan, analogRead, Serial and PWM through the engine, saved-project load notes in English and Arabic for removed pins, and these cards with their ledger entries. Before the change 28 failed; analogRead, Serial and PWM passed on the old layout and still pass.

## Known limits

- UNVERIFIED: the NuttX page contradicts itself about which end the USB-C connector is on, so the vertical orientation of the right column is not verifiable.
- UNVERIFIED: pin labels vary by vendor; the model follows the NuttX page and the V1601 rows.
- Removed ids EN, GPIO18, GPIO19 and GND2 load with a note when a saved wire used them.
- Saved wires are kept, not moved.
- SPI: the Arduino runtime does not implement SPI.transfer on any board, so there is no SPI behaviour to compare; the spi_* pin types are tested.
- Windows and macOS are unverified.

## Status

draft, reviewer: pending QA, date: 2026-11-27
