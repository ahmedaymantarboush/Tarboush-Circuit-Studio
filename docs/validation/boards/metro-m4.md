# Validation card: Adafruit Metro M4 Express (board)

## Part

- Catalog kind: `metro-m4`
- Part: Adafruit Metro M4 Express (SAMD51), ATSAMD51J19 Cortex-M4F, 3.3 V logic, 120 MHz, 512 KB flash, 192 KB SRAM, native USB.
- Header source: the Adafruit Metro M4 Express pinout drawing for the pad order and the port pin of each pad, with the Adafruit SAMD core variants/metro_m4 for the Arduino numbers.

## Accuracy label

`generic-model`

## Sources

- Adafruit Metro M4 Express pinout diagram, https://raw.githubusercontent.com/adafruit/Adafruit-Metro-M4-Express-PCB/master/Adafruit%20Metro%20M4%20Express%20Pinout.pdf, CC-BY-SA 3.0 (license.txt in the repository is the CC BY-SA 3.0 Unported legal code), idea-reference-only, opened 2026-11-27 (ledger). Read as text and as a 300 dpi render: the power header (an unlabeled first pin, IOREF, RST, 3.3, 5V, GND, GND, VIN), the analog header A0 to A5 with their port pins, the right header SCL, SDA, AREF, GND, D13 to D8 and D7 to D0 with their port pins, the ICSP header MISO 24, SCK 25, MOSI 26.
- Adafruit SAMD core, variants/metro_m4 variant.h and variant.cpp, https://raw.githubusercontent.com/adafruit/ArduinoCore-samd/master/variants/metro_m4/variant.cpp, LGPL-2.1-or-later (file headers), idea-reference-only, opened 2026-11-27 (ledger). Read: PIN_A0 14 to PIN_A7 21, PIN_WIRE_SDA 22, PIN_WIRE_SCL 23, PIN_SPI_MISO 24, PIN_SPI_SCK 25, PIN_SPI_MOSI 26, SS = PIN_A2, LED_BUILTIN 13, and the pin table with the port pin and ADC channel of each entry.

## Model

- New board (before this card the catalog had no Metro M4). Left column: IOREF, RESET, 3V3, 5V, GND, GND2, VIN, A0 to A5, then MISO, SCK, MOSI. Right column: SCL, SDA, AREF, GND3, D13 down to D0. 34 pads.
- Judgment: the ICSP header's 5V, RESET and GND are the nets of the power header, so only MISO, SCK and MOSI get pads (one pin per net). The unlabeled first pin of the power header has no pad.
- Numbers come from the core. The diagram and the core agree on D0 to D13 (0 to 13), A0 to A5 (14 to 19), MISO 24, SCK 25, MOSI 26. The SDA and SCL pads are PB02 and PB03, which the core numbers twice: 20 and 21 (A6 and A7, printed on the diagram as "20/A6" and "21/A7") and 22 and 23 (PIN_WIRE_SDA and PIN_WIRE_SCL, "same as sda" and "same as scl" in variant.cpp). The pad carries the Wire number (SDA 22, SCL 23), and analogRead of 6, 7, A6, A7, 20 or 21 reads the same pad. The Wire entries 22 and 23 are SERCOM pad entries with no ADC channel in variant.cpp (only 20 and 21 are analog), so analogRead(22), analogRead(23), analogRead(SDA) and analogRead(SCL) return 0 with an "is not an analog input" notice. digitalWrite and digitalRead of 20 and 21 are not mapped.
- ADC channels in the catalog are the core's SAMD51 channel numbers: A0 0, A1 5, A2 6, A3 4, A4 2, A5 3, SDA 14, SCL 15. Reads are 10 bits by default.
- analogRead follows wiring_analog.c: 0 to 5 are A0 to A5, 6 is A6 (the SDA pad), 7 is A7 (the SCL pad), and a number of 8 or more is a pin number.
- Sketch names: A0 14 ... A5 19, A6 20, A7 21, SDA 22, SCL 23, MISO 24, SCK 25, MOSI 26, SS 16 (core: SS = PIN_A2), LED_BUILTIN 13.
- Roles: I2C on the SDA and SCL pads, UART D0 RX and D1 TX, SPI on the ICSP pads. 3.3 V logic and pads are not 5 V tolerant. LED_BUILTIN is D13.

## Test cases

- `src/__tests__/metroM4Datasheet.test.ts`: both columns in order and 34 pads, unique ids and offsets, supply types, the core number of every pad, the ADC channels, roles, the port pin in every label, voltage and clock, analogRead(A0, 14, 0, A5, 5, A6, 6, 20, A7, 7, 21), the zero reads with a notice for 22, 23, SDA and SCL, the sketch names, an I2C scan on SDA and SCL, LED_BUILTIN on D13, 10-bit reads, and this card and its ledger entries.
- Mutation checks (each restored afterwards): removing `metro-m4` from the 10-bit ADC default, dropping the 6 and 7 remap, treating 22 and 23 as analog aliases of 20 and 21, changing the SDA pad number, changing SS from A2, removing the A7 constant, and changing an ADC channel each make a test fail.

## Known limits

- UNVERIFIED: the unlabeled first pin of the power header (taken as not connected), what IOREF is wired to, the USB host port, the QSPI flash, the NeoPixel (PB22, pin 40), the RX and TX LEDs, the SWD header, the second SPI on D10 to D12 and the SAMD51 datasheet for this board.
- DAC outputs on A0 and A1 are listed but not modelled.
- Windows and macOS are unverified.

## Status

draft, reviewer: pending QA, date: 2026-11-27
