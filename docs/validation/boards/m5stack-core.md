# Validation card: M5Stack Core (Basic) (board)

## Part

- Catalog kind: `m5stack-core`
- Manufacturer and part number: M5Stack Core Basic (ESP32-D0WDQ6-V3, 16 MB flash, 2.0 inch ILI9342C display).
- Header source: the M-Bus table of the vendor page.

## Accuracy label

`generic-model`

## Sources

- M5Stack Core Basic docs, https://docs.m5stack.com/en/core/Basic, proprietary-own, opened 2026-11-27 (ledger). Read: the M-Bus table (pins 1 to 30: GND x3, G35, G36, RST/EN, G23 MOSI, G25 DAC/SPK, G19 MISO, G26 DAC, G18 SCK, 3V3, G3 RXD0, G1 TXD0, G16 RXD2, G17 TXD2, G21 SDA, G22 SCL, G2, G5, G12 I2S_SK, G13 I2S_WS, G15 I2S_OUT, G0 I2S_MK, HPWR x3, G34 I2S_IN, 5V, BAT); the LCD and TF card map (G23, G19, G18, G14 CS, G27 DC, G33 RST, G32 BL, G4 TF CS); buttons G39, G38, G37; speaker on G25; Grove port A G21 and G22; "15 x broken-out IO pins".

## Model

Pin list in `src/catalog/mcuCatalog.ts` (`m5coreLayout`): the 30 M-Bus pins, left column the odd pins and right column the even pins as the table lists them. The 5V pin keeps the id `VIN` and G36 keeps the id `VP` so saved wires stay connected; the third GND and the HPWR pins have new ids. HPWR and BAT are passive. G25 and G26 carry DAC labels, G35, G36 and G34 are input-only ADC pins, and the I2S functions are in the labels. Before this card the board used the generic ESP32 DevKit header (G4, G14, G27, G32, G33 and G39/VN header pins, which on the Core are wired to the LCD, TF card and buttons and are not on the bus).

## Test cases

- `src/__tests__/m5coreHeader.test.ts` (14 tests): both columns in order, 30 pins and unique ids, 20 GPIO, the LCD/TF/button GPIOs absent, bus pin types, HPWR and BAT passive, analogRead, I2C scan, Serial and PWM readback through the engine, 3V3 and 5V through the solver, the saved-project load notes in English and Arabic for the six removed pins, and this card. Before the change the 8 header, note and card tests failed; analogRead, I2C, Serial and PWM passed on the old layout and still pass.

## Known limits

- UNVERIFIED: the on-board LED on GPIO2 (`builtInLedGpio` is unchanged; the vendor page shows no user LED).
- UNVERIFIED: which side each column is drawn on (the page lists LEFT and RIGHT columns; the model follows them).
- The LCD, TF card, buttons, speaker, IP5306 power chip and the Grove port are on-board parts, not header pins, and are not modelled as board pins.
- HPWR and BAT behaviour is not modelled; 5V is treated as a 5 V supply.
- SPI: the Arduino runtime does not implement SPI.transfer on any board, so there is no SPI behaviour to compare; the spi_* pin types are tested.
- Saved projects with wires on GPIO4, GPIO14, GPIO27, GPIO32, GPIO33 or VN load with a visible note per wire in English and Arabic; wires are kept, not moved.
- Windows and macOS are unverified.

## Status

draft, reviewer: pending QA, date: 2026-11-27
