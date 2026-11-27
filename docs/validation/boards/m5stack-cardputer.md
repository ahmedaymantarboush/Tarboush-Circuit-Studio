# Validation card: M5Stack Cardputer-Adv (Stamp-S3A, ESP32-S3FN8) (board)

## Part

- Catalog kind: `m5stack-cardputer`
- Part: M5Stack Cardputer-Adv (Stamp-S3A, ESP32-S3FN8).
- Header source: the EXT 2.54-14P table of the vendor PinMap, plus the HY2.0-4P port.

## Accuracy label

`generic-model`

## Sources

- M5Stack Cardputer-Adv docs, https://docs.m5stack.com/en/core/Cardputer-Adv, proprietary-own, opened 2026-11-27 (ledger). Read: the EXT 2.54-14P table (RESET G3, 5VIN, INT G4, GND, BUSY G6, 5VOUT, SCK G40, G8 I2C_SDA, MOSI G14, G9 I2C_SCL, MISO G39, G13 UART_TX, CS G5, G15 UART_RX), the HY2.0-4P port (GND, 5V, G2, G1), and the on-board signal map.

## Model

Layout `m5CardputerLayout`: 7 rows of the EXT table (left = odd pins, right = even pins) and a last row with the port signals G1 and G2. The old header was the ESP32-S3 DevKitC one, whose pins are mostly wired to the LCD, audio, keyboard and microSD on this device. The right-column 5V pin keeps the id `5V` (label 5VIN); 5VOUT is new. SDA and SCL are G8 and G9, UART is G13 and G15. LCD (G33 to G38), audio (G8, G9, G41, G42, G43, G46), IR (G44), battery ADC (G10), keyboard INT (G11) and microSD (G12, G14, G39, G40) are on-board and not header pins. Pin ids that exist on both the old and new header keep their id so saved wires stay connected.

## Test cases

- `src/__tests__/s3GroupHeaders.test.ts` (29 tests for the two boards): both columns in order, unique ids and pin count, SDA/SCL/SPI pin types, supply pins and voltages through the solver, analogRead, I2C scan, Serial and PWM/digital output through the engine, saved-project load notes in English and Arabic for removed pins, and these cards with their ledger entries. Before the change 16 failed; the I2C scan, Serial and PWM passed on the old layout and still pass.

## Known limits

- UNVERIFIED: the on-board LED GPIO (`builtInLedGpio` 21 is unchanged; the page shows only an RGB LED behind the G38 power switch).
- UNVERIFIED: which drawing side each column is on.
- 5VIN and 5VOUT are both modelled as 5 V supplies; the power path and the G38 RGB switch are not modelled.
- Removed ids (29 of the old S3 header pins, including 3V3, RST and GPIO0) load with a visible note per saved wire in English and Arabic; wires are kept, not moved.
- SPI: the Arduino runtime does not implement SPI.transfer on any board, so there is no SPI behaviour to compare; the spi_* pin types are tested.
- Windows and macOS are unverified.

## Status

draft, reviewer: pending QA, date: 2026-11-27
