# Validation card: Adafruit Feather M0 Express (board)

## Part

- Catalog kind: `feather-m0`
- Part: Adafruit Feather M0 Express (product 3403), Microchip ATSAMD21G18A Cortex-M0+ at 48 MHz, 256 KB flash, 32 KB SRAM, 3.3 V logic, USB on the chip.
- Header source: the official Adafruit pinout PDF (16 left pads, 12 right pads) read at 300 dpi, plus the Adafruit SAMD core variant files for the Arduino numbers and the port pin behind each pad.

## Accuracy label

`generic-model`

## Sources

- Adafruit Feather M0 Express pinout PDF, https://raw.githubusercontent.com/adafruit/Adafruit-Feather-M0-Express-PCB/master/Adafruit%20Feather%20M0%20Express%20pinout.pdf, CC BY-SA 3.0 (license.txt in that repo is the Creative Commons Attribution-ShareAlike 3.0 Unported legal code and the README says "Creative Commons Attribution/Share-Alike"), idea-reference only, opened and rendered at 300 dpi 2026-11-27 (ledger). Read: both header columns, the port pin, the Arduino number and the ADC channel of every pad.
- Adafruit SAMD core, variants/feather_m0/variant.h and variant.cpp, https://raw.githubusercontent.com/adafruit/ArduinoCore-samd/master/variants/feather_m0/variant.cpp, LGPL-2.1-or-later (file headers), idea-reference-only, opened 2026-11-27 (ledger). Read: PIN_A0 14 to PIN_A5 19, PIN_A6 44, PIN_A7 45, Wire SDA 20 / SCL 21, SPI MISO 22 / MOSI 23 / SCK 24, Serial1 RX 0 / TX 1, LED_BUILTIN 13, AREF at index 42, and the g_APinDescription port pin and ADC channel of every entry. These numbers are the Arduino pin identity the card uses. Nothing copied.
- Adafruit SAMD core, cores/arduino/wiring_analog.c, https://raw.githubusercontent.com/adafruit/ArduinoCore-samd/master/cores/arduino/wiring_analog.c, LGPL-2.1-or-later (file header), idea-reference-only, opened 2026-11-27 (ledger). Read: `static int _readResolution = 10` and the analogRead remap `if (pin == 6) pin = PIN_A6; else if (pin == 7) pin = PIN_A7; else if (pin <= 5) pin += A0;`.
- Adafruit CircuitPython board definition, ports/atmel-samd/boards/feather_m0_express/pins.c, https://raw.githubusercontent.com/adafruit/circuitpython/main/ports/atmel-samd/boards/feather_m0_express/pins.c, MIT (SPDX header), opened 2026-11-27 (ledger). Read: the pad to port pin map, D9 also being the battery monitor, and NEOPIXEL on PA06.
- Adafruit learn guide, Pinouts page, https://learn.adafruit.com/adafruit-feather-m0-express-designed-for-circuit-python-circuitpython/pinouts, no open grant found on the page (checked 2026-11-27), idea-reference-only (ledger).
- Adafruit product page 3403, https://www.adafruit.com/product/3403, no open grant found on the page (checked 2026-11-27), idea-reference only (ledger).
- Microchip SAM D21/DA1 family datasheet DS40001882H, https://ww1.microchip.com/downloads/aemDocuments/documents/MCU32/ProductDocuments/DataSheets/SAM-D21-DA1-Family-Data-Sheet-DS40001882H.pdf, proprietary-own ("© 2018, Microchip Technology Incorporated ... All Rights Reserved"), idea-reference-only, opened 2026-11-27 (ledger). Read: Cortex-M0+ up to 48 MHz, up to 256 KB flash, 32 KB SRAM, one 12-bit ADC, one 10-bit DAC.

## Model

`featherM0Layout` in `src/catalog/mcuCatalog.ts`, 28 header pads:

- Left header, 16 pads top to bottom: RST, 3V, AREF, GND, A0, A1, A2, A3, A4, A5, SCK, MOSI, MISO, RX, TX, GND.
- Right header, 12 pads, starting four rows lower than the left top exactly as the diagram draws it: VBAT, EN, VBUS, D13, D12, D11, D10, D9, D6, D5, SCL, SDA. There is no GND pad in the right column.
- Arduino numbers and port pins: A0 PA02 (channel 0), A1 PB08 (2), A2 PB09 (3), A3 PA04 (4), A4 PA05 (5), A5 PB02 (10), SCK PB11 (24), MOSI PB10 (23), MISO PA12 (22), RX PA11 (0, also A10), TX PA10 (1, also A11), D13 PA17 (13, the red LED), D12 PA19, D11 PA16, D10 PA18, D9 PA07 (9, also A7, channel 7), D6 PA20, D5 PA15, SCL PA23 (21), SDA PA22 (20), AREF PA03 (no Arduino number).
- The ADC channel of each pad is recorded, so an analog read of a pad reads that pad's voltage.
- The right header starts four rows lower because that is how the diagram draws the two columns: the right top pad sits level with A0, not with RST. `dualHeaderPins` gained a fifth argument for that offset, and its height now measures both columns so a lower right header cannot be cut off (on this board both columns end at the same row, so the change keeps the height at 300 and cannot be told apart by a mutation; the height assertion pins the value); the other Feather-style layouts are untouched.

### Diagram numbers versus core numbers

The pinout diagram and the Adafruit SAMD core disagree, and the core wins because a sketch's number indexes the core's pin table:

- The diagram prints SDA 26, SCL 27, MISO 28, MOSI 29 and SCK 30. The core's `variants/feather_m0/variant.h` numbers those pads SDA 20 (`PIN_WIRE_SDA`), SCL 21 (`PIN_WIRE_SCL`), MISO 22, MOSI 23 and SCK 24, and `variant.cpp` maps them to PA22, PA23, PA12, PB10 and PB11. `digitalWrite(26, ...)` on this board reaches PA27 (the TX LED), not SDA, so the catalog uses 20/21 and 22/23/24 and the diagram numbers are recorded only as a cross-check.
- The diagram prints "41/A12" for AREF, while `variant.cpp` puts AREF at index 42 (the 41 is the Arduino Zero's AREF number). AREF is a passive pad here and carries no Arduino number.
- Every other number the two sources print agrees (A0-A5 = 14-19, RX 0, TX 1, D5-D13 = 5-13, A6 44, A7 45).

## Simulation

- `analogRead` follows the Adafruit SAMD core, which is not the generic SAM rule: `analogRead(0..5)` reads A0..A5, `analogRead(6)` is A6 and `analogRead(7)` is A7, and any number of 8 or more is a pin number, so `analogRead(9)` reads the D9 pad (its variant entry carries ADC channel 7).
- `A6` and `A7` are defined as 44 and 45 like the core's variant, so `analogRead(A7)` reads D9. A6 is PA06, the pad behind the D8 NeoPixel data line, and D8 is not on a header: `analogRead(6)` and `analogRead(A6)` return 0 with a notice that A6 is not modelled.
- Reads are 10 bits by default (`static int _readResolution = 10`); `analogReadResolution(12)` gives the ADC's 12 bits.

## Test cases

- `src/__tests__/featherM0Datasheet.test.ts` (new, red first: the board and the card did not exist): left and right column order, 28 pads with no GND in the right column, the four-row offset, power and control types, A0-A5 numbers and channels, SPI/UART/I2C numbers, D5-D13 numbers with A7 on D9, board facts, the analog rules above (0, 7, 9, A6/A7), the 12-bit read, LED_BUILTIN 13, and the card and ledger.
- Mutation checks (each restored afterwards): removing `feather-m0` from the 10-bit ADC default fails 4 tests, dropping the four-row offset fails 1, dropping the `analogRead(7)` remap fails 1, removing the `A6`/`A7` constants fails 1, putting the diagram's SCK 30 or SDA 26 back as pin numbers fails the numbering test, and relabelling AREF as "AREF/A12" fails the AREF test.

## Known limits

- UNVERIFIED: the header current limits and the charge/indicator LED wiring; Windows and macOS stay unverified.
- Not modelled: the D8/A6 NeoPixel pad (PA06), the bottom-edge GND and 3.3V pads, the SWD pads, the SPI flash chip, the CHG LED, USB, the battery charger.
- AREF is a passive pad: it cannot be used as an ADC input here.
- 5 V tolerance: none. The board is 3.3 V logic.

## Status

draft, reviewer: pending QA, date: 2026-11-27

## Sketch names

The sketch names are the Arduino pin numbers from the board's own core variant file: SS 16 (the core sets it to A2, for reference only), MOSI 23, MISO 22, SCK 24, SDA 20, SCL 21, LED_BUILTIN 13 (adafruit variants/feather_m0/variant.h). Pinned by src/__tests__/coreSketchNames.test.ts.
