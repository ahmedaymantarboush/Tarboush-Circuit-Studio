# Validation card: ESP32-H2-DevKitM-1 (board)

## Part

- Catalog kind: `esp32-h2`
- Part: ESP32-H2-DevKitM-1.
- Header source: tables J1 (left) and J3 (right); NC rows are omitted.

## Accuracy label

`generic-model`

## Sources

- Espressif user guide, https://docs.espressif.com/projects/esp-dev-kits/en/latest/esp32h2/esp32-h2-devkitm-1/user_guide.html, proprietary-own, opened 2026-11-27 (ledger). Read: the header block tables.
- arduino-esp32 variant, https://github.com/espressif/arduino-esp32/blob/master/variants/esp32h2/pins_arduino.h, LGPL-2.1, idea-reference-only, opened 2026-11-27 (ledger). Read: default SDA, SCL, SS, MOSI, MISO, SCK and LED numbers.

- Espressif ESP32-H2 series datasheet v1.3, https://www.espressif.com/sites/default/files/documentation/esp32-h2_datasheet_en.pdf, proprietary-own (copyright notice), reference only, opened 2026-11-27 (ledger). Read: the strapping pins (GPIO8, GPIO9 and GPIO25, Table 3-1).

## Model

Layout `esp32H2DevKitLayout`. Bus pins follow the variant: SDA 12, SCL 22, SS 0, MOSI 25, MISO 11, SCK 10, UART on G24/G23. VBAT is passive. ADC channels are GPIO1 to GPIO5 as channels 0 to 4. The RGB LED is GPIO8. Pin ids that exist on both the old and new header keep their id so saved wires stay connected. Repeated supply pins are `3V3_2`, `5V_2` and `GND2` onward.

Strapping pins: GPIO8, GPIO9 and GPIO25 (datasheet Table 3-1); GPIO8 and GPIO9 pick the boot mode, GPIO25 picks the JTAG signal source. GPIO25 was missing before; the pin id and the MOSI type are unchanged.

## Test cases

- `src/__tests__/esp32h2Strapping.test.ts`: exactly GPIO8, GPIO9 and GPIO25 carry a strapping note; the card and ledger cite the datasheet.
- `src/__tests__/c3FamilyHeaders.test.ts` (53 tests for the four boards): both columns in order, unique ids and pin count, SDA/SCL/SPI/UART pin types match the variant, I2C scan, analogRead, Serial and PWM through the engine, saved-project load notes in English and Arabic for removed pins, and these cards with their ledger entries. Before the change 28 failed; analogRead, Serial and PWM passed on the old layout and still pass.

## Known limits

- The only documented revision change (PW-2024-02, crystal and R7) does not change any pin, so there is no version choice.
- Removed ids GPIO6, GPIO7, GPIO18 to GPIO21 load with a note when a saved wire used them.
- SS is GPIO0, which stays a plain pin because a pin has one type.
- SPI: the Arduino runtime does not implement SPI.transfer on any board, so there is no SPI behaviour to compare; the spi_* pin types are tested.
- Windows and macOS are unverified.

## Status

draft, reviewer: pending QA, date: 2026-11-27
