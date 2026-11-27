# Validation card: Adafruit Feather M4 Express (board)

## Part

- Catalog kind: `feather-m4`
- Part: Adafruit Feather M4 Express (product 3857), Microchip ATSAMD51J19 Cortex-M4F at 120 MHz, 512 KB flash, 192 KB SRAM, 3.3 V logic, USB on the chip.
- Header source: the official Adafruit pinout PDF (16 left pads, 12 right pads) read at 300 dpi, plus the Adafruit SAMD core variant files for the Arduino number and the port pin behind each pad.

## Accuracy label

`generic-model`

## Sources

- Adafruit Feather M4 Express pinout PDF, https://raw.githubusercontent.com/adafruit/Adafruit-Feather-M4-Express-PCB/master/Adafruit%20Feather%20M4%20Express%20Pinout.pdf, CC BY-SA 3.0 (license.txt in that repo is the Creative Commons Attribution-ShareAlike 3.0 Unported legal code and the README says "Creative Commons Attribution/Share-Alike"), idea-reference only, opened and rendered at 300 dpi 2026-11-27 (ledger). Read: both header columns, the port pin and the Arduino number of every pad, and the top-edge NeoPixel pad.
- Adafruit SAMD core, variants/feather_m4/variant.h and variant.cpp, https://raw.githubusercontent.com/adafruit/ArduinoCore-samd/master/variants/feather_m4/variant.cpp, LGPL-2.1-or-later (file headers), idea-reference-only, opened 2026-11-27 (ledger). Read: NUM_DIGITAL_PINS 20, NUM_ANALOG_INPUTS 6, LED_BUILTIN 13, PIN_NEOPIXEL 8, PIN_A0 14 to PIN_A5 19, PIN_A6 20, PIN_DAC0 14, PIN_DAC1 15, Serial1 RX 0 / TX 1, SPI MISO 23 / MOSI 24 / SCK 25, Wire SDA 21 / SCL 22, AREF at index 31, and the g_APinDescription port pin and ADC channel of every entry. These numbers are the Arduino pin identity the card uses. Nothing copied.
- Adafruit SAMD core, cores/arduino/wiring_analog.c, https://raw.githubusercontent.com/adafruit/ArduinoCore-samd/master/cores/arduino/wiring_analog.c, LGPL-2.1-or-later (file header), idea-reference-only, opened 2026-11-27 (ledger). Read: `static int _readResolution = 10` and the analogRead remap `if (pin == 6) pin = PIN_A6; else if (pin == 7) pin = PIN_A7; else if (pin <= 5) pin += A0;`.
- Adafruit CircuitPython board definition, ports/atmel-samd/boards/feather_m4_express/pins.c, https://raw.githubusercontent.com/adafruit/circuitpython/main/ports/atmel-samd/boards/feather_m4_express/pins.c, MIT (SPDX header), opened 2026-11-27 (ledger). Read: the pad to port pin map and the NeoPixel on PB03.
- Adafruit learn guide, Pinouts page, https://learn.adafruit.com/adafruit-feather-m4-express-atsamd51/pinouts, no open grant found on the page (checked 2026-11-27), idea-reference-only (ledger).
- Adafruit product page 3857, https://www.adafruit.com/product/3857, no open grant found on the page (checked 2026-11-27), idea-reference only (ledger).
- Microchip SAM D5x/E5x family datasheet DS60001507, https://ww1.microchip.com/downloads/aemDocuments/documents/MCU32/ProductDocuments/DataSheets/SAM-D5x-E5x-Family-Data-Sheet-DS60001507.pdf, proprietary-own, idea-reference-only, opened 2026-11-27 (ledger). Read: Cortex-M4F up to 120 MHz, 512 KB flash, 192 KB SRAM, two 12-bit ADCs (ADC0 and ADC1), one 12-bit two-channel DAC.

## Model

`featherM4Layout` in `src/catalog/mcuCatalog.ts`, 28 header pads:

- Left header, 16 pads top to bottom: RESET, 3.3V, AREF, GND, A0, A1, A2, A3, A4, A5, SCK, MOSI, MISO, D0, D1, D4.
- Right header, 12 pads, starting four rows lower than the left top exactly as the diagram draws it (its top pad is level with A0): VBAT, EN, VBUS, D13, D12, D11, D10, D9, D6, D5, SCL, SDA. There is no GND pad in the right column.
- Arduino numbers and port pins: A0 PA02 (channel 0), A1 PA05 (5, also DAC1), A2 PB08 (2), A3 PB09 (3), A4 PA04 (4), A5 PA06 (6), SCK PA17 (25), MOSI PB23 (24), MISO PB22 (23), D0 PB17 (0, Serial1 RX), D1 PB16 (1, Serial1 TX), D4 PA14 (4), D13 PA23 (13, the red LED), D12 PA22, D11 PA21, D10 PA20, D9 PA19, D6 PA18, D5 PA16, SCL PA13 (22), SDA PA12 (21), AREF PA03 (index 31, no Arduino number).
- Unlike the Feather M0, the diagram and the core agree on every number here: the diagram prints A1 15 / PA05, SDA 21 / PA12, SCL 22 / PA13, MISO 23 / PB22, MOSI 24 / PB23 and SCK 25 / PA17, which is exactly what `variant.h` and `variant.cpp` say. The numbers in the catalog are the core's, and the diagram is the cross-check.
- The right header starts four rows lower because that is how the diagram draws the two columns. `dualHeaderPins` takes that offset as its fifth argument and its height measures both columns, so a lower right header cannot be cut off.

## Simulation

- `analogRead` follows the Adafruit SAMD core: `analogRead(0..5)` reads A0..A5, `analogRead(6)` is A6, and any number of 7 or more is a pin number. This variant defines `PIN_A6` (20) but no `PIN_A7`, so there is no A7 pad.
- A6 is PB01, ADC channel 13, the battery voltage divider ("A6, D20 - VDiv!" in the variant table). It is not on a header, so `analogRead(6)` and `analogRead(A6)` return 0 with a notice that A6 is not modelled.
- Reads are 10 bits by default (`static int _readResolution = 10`); `analogReadResolution(12)` gives 12 bits, which both of the chip's ADCs (ADC0 and ADC1) support.

## Test cases

- `src/__tests__/featherM4Datasheet.test.ts` (new, red first: the board and the card did not exist): left and right column order, 28 pads with no GND in the right column, the four-row offset and the height, power and control types, AREF, A0-A5 numbers and the SAMD51 channels (0, 5, 2, 3, 4, 6), SPI/I2C/Serial1 numbers, D5-D13 numbers, board facts, the analog rules above (0, 4, 6, A6, 12-bit), LED_BUILTIN 13, and the card and ledger.
- Mutation checks (each restored afterwards): removing `feather-m4` from the 10-bit ADC default, dropping the four-row offset, dropping the `analogRead(6)` branch, and removing the `A6` constant each make a test fail.

## Known limits

- UNVERIFIED: the header current limits, the charge LED wiring and the QSPI flash lines; Windows and macOS stay unverified.
- Not modelled: the NeoPixel pad (Arduino pin 8, PB03), the A6 battery divider pad, the bottom-edge GND and 3.3V pads, the SWD pads, the QSPI flash, the CHG LED, USB, the battery charger.
- AREF is a passive pad: it cannot be used as an ADC input here.
- 5 V tolerance: none. The board is 3.3 V logic.

## Status

draft, reviewer: pending QA, date: 2026-11-27
