# Validation card: ESP32-C6-DevKitC-1 (v1.1 and v1.2) (board)

## Part

- Catalog kind: `esp32-c6`
- Part: ESP32-C6-DevKitC-1 (v1.1 and v1.2).
- Header source: tables J1 (left) and J3 (right); the NC row of each is omitted.

## Accuracy label

`generic-model`

## Sources

- Espressif user guide, https://docs.espressif.com/projects/esp-dev-kits/en/latest/esp32c6/esp32-c6-devkitc-1/user_guide.html, proprietary-own, opened 2026-11-27 (ledger). Read: the header block tables.
- arduino-esp32 variant, https://github.com/espressif/arduino-esp32/blob/master/variants/esp32c6/pins_arduino.h, LGPL-2.1, idea-reference-only, opened 2026-11-27 (ledger). Read: default SDA, SCL, SS, MOSI, MISO, SCK and LED numbers.

## Model

Layout `esp32C6DevKitLayout`. Bus pins follow the variant: SDA 23, SCL 22, SS 18, MOSI 19, MISO 20, SCK 21, UART on G16/G17. The RGB LED is GPIO8. ADC channels are GPIO0 to GPIO6 as channels 0 to 6. Pin ids that exist on both the old and new header keep their id so saved wires stay connected. Repeated supply pins are `3V3_2`, `5V_2` and `GND2` onward.

## Test cases

- `src/__tests__/c3FamilyHeaders.test.ts` (53 tests for the four boards): both columns in order, unique ids and pin count, SDA/SCL/SPI/UART pin types match the variant, I2C scan, analogRead, Serial and PWM through the engine, saved-project load notes in English and Arabic for removed pins, and these cards with their ledger entries. Before the change 28 failed; analogRead, Serial and PWM passed on the old layout and still pass.

## Known limits

- Hardware versions v1.1 and v1.2 share this header, so they are not selectable.
- The RGB LED is modelled as a plain LED on GPIO8.
- Saved wires are kept, not moved.
- SPI: the Arduino runtime does not implement SPI.transfer on any board, so there is no SPI behaviour to compare; the spi_* pin types are tested.
- Windows and macOS are unverified.

## Status

draft, reviewer: pending QA, date: 2026-11-27
