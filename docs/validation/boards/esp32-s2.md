# Validation card: ESP32-S2-Saola-1 (board)

## Part

- Catalog kind: `esp32-s2`
- Part: ESP32-S2-Saola-1.
- Header source: tables J2 (left, 21 rows) and J3 (right, 21 rows) of the v1.2 user guide page.

## Accuracy label

`generic-model`

## Sources

- Espressif ESP32-S2-Saola-1 user guide, https://docs.espressif.com/projects/esp-dev-kits/en/latest/esp32s2/esp32-s2-saola-1/user_guide_v1.2.html, proprietary-own, opened 2026-11-27 (ledger). Read: J2, J3, the RGB LED on GPIO18, and "This is the first revision of this board released".
- arduino-esp32 esp32s2 variant, https://github.com/espressif/arduino-esp32/blob/master/variants/esp32s2/pins_arduino.h, LGPL-2.1, idea-reference-only, opened 2026-11-27 (ledger). Read: TX 43, RX 44, SDA 8, SCL 9, SS 34, MOSI 35, MISO 37, SCK 36, RGB LED 18.

## Model

Layout `esp32S2SaolaLayout` in `src/catalog/mcuCatalog.ts`. J2 is the left column and J3 the right column as the guide lists them. GPIO1 to GPIO10 are ADC1 channels 0 to 9 and GPIO11 to GPIO20 are ADC2 channels 0 to 9 on the chip (Espressif table). The catalog `adc` number is the Arduino analog index A0 to A19 (GPIO minus 1, as in the arduino-esp32 esp32s2 variant), so GPIO11 has adc 10; the tests assert that map and that only GPIO46 is input only. The RGB LED moves to GPIO18 (`builtInLedGpio` was 2). The old header was the ESP32-S3 DevKitC one and had GPIO47 and GPIO48, which the S2 does not have. analogRead returns 13 bits on this board (runtime, unchanged). Pin ids that exist on both the old and new header keep their id so saved wires stay connected.

## Test cases

- `src/__tests__/s3GroupHeaders.test.ts` (29 tests for the two boards): both columns in order, unique ids and pin count, SDA/SCL/SPI pin types, supply pins and voltages through the solver, analogRead, I2C scan, Serial and PWM/digital output through the engine, saved-project load notes in English and Arabic for removed pins, and these cards with their ledger entries. Before the change 16 failed; the I2C scan, Serial and PWM passed on the old layout and still pass.

## Known limits

- The board has one documented revision, so there is no version choice.
- The on-board RGB LED is modelled as a plain LED on GPIO18.
- Removed ids 3V3_2, GPIO47, GPIO48, GND3 and GND4 load with a visible note per saved wire in English and Arabic; wires are kept, not moved.
- SPI: the Arduino runtime does not implement SPI.transfer on any board, so there is no SPI behaviour to compare; the spi_* pin types are tested.
- Windows and macOS are unverified.

## Status

draft, reviewer: pending QA, date: 2026-11-27
