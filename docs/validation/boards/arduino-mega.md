# Validation card: Arduino Mega 2560 Rev3 (board)

## Part

- Catalog kind: `arduino-mega`
- Part: Arduino Mega 2560 Rev3 (A000067), ATmega2560.
- Header source: sections 5.1, 5.2, 5.5 and 5.6 of the Arduino datasheet, ports from the full pinout drawing and the AVR core variant file.

## Accuracy label

`generic-model`

## Sources

- Arduino Mega 2560 Rev3 datasheet A000067, https://docs.arduino.cc/resources/datasheets/A000067-datasheet.pdf, proprietary-own, opened 2026-11-27 (ledger). Read: 5.1 analog header (pins 1 to 24), 5.2 digital header (26 pins), 5.5 and 5.6 the D22 to D53 header, "15 PWM Output".
- Arduino Mega 2560 Rev3 full pinout, https://docs.arduino.cc/resources/pinouts/A000067-full-pinout.pdf, CC-BY-SA-4.0 (footer notice, ledger corrected from proprietary-own), idea-reference-only, opened 2026-11-27 (ledger). Re-read 2026-11-27 as text for the D22 to D53 block (rows, column sides, GND). Read as an image: port names of D0 to D21 and A0 to A15, LED_BUILTIN on PB7. Page 3 also shows the D22 to D53 header as two columns: even numbers on the left, odd on the right, D22/D23 the first pair and D52/D53 the last, with GND below.
- Arduino Mega 2560 Rev3 schematic, https://docs.arduino.cc/resources/schematics/A000067-schematics.pdf, CC-BY-SA-4.0 (footer notice, ledger corrected from proprietary-own), idea-reference-only, opened 2026-11-27 (ledger). Read as an image (page 1, 18x2 header): the Arduino number and ATmega2560 port of every pin from D22 to D53.
- Microchip ATmega640/1280/1281/2560/2561 datasheet, https://ww1.microchip.com/downloads/en/devicedoc/atmel-2549-8-bit-avr-microcontroller-atmega640-1280-1281-2560-2561_datasheet.pdf, proprietary-own, opened 2026-11-27 (ledger). Primary source for the chip: pin configuration and port descriptions (Port A, C, L 8 bits, Port G 6 bits, PD7), SPI on PB0 to PB3, SCL/SDA on PD0/PD1, USART1 to USART3 pins, and the OC0A to OC5C outputs on PB7, PG5, PB5, PB6, PB4, PH6, PE3, PE4, PE5, PH3, PH4, PH5, PL3, PL4, PL5.
- ArduinoCore-avr mega variant `pins_arduino.h`, https://raw.githubusercontent.com/arduino/ArduinoCore-avr/master/variants/mega/pins_arduino.h, LGPL-2.1-or-later (file header), idea-reference-only, opened 2026-11-27 (ledger). Corroboration only: its `digital_pin_to_port_PGM` agrees with every port and bit above. Nothing is taken from it.

## Model

Left column: IOREF, RESET, 3V3, 5V, GND, GND2, VIN (5.1 pins 2 to 8), A0 to A15, D20 (SDA), D21 (SCL), then the two side stacks end. Right column: AREF and GND3 (5.2 pins 3 and 4), D13 down to D0, D14 to D19. Below both stacks sits the D22 to D53 double-row block (see Known limits): left column D22, D24 to D52 and GND4, right column D23, D25 to D53. Gpio is the Arduino pin number (A0 to A15 are 54 to 69). Ports and bits: D0 to D21 and A0 to A15 from the drawing, D22 to D53 from the schematic (each checked to be a real port bit in the ATmega2560 datasheet). PWM: the 15 OC outputs of the ATmega2560 sit on D2 to D13 and D44 to D46, which matches the datasheet's "15 PWM Output"; D44 to D46 are now type pwm. Before this card the catalog lacked IOREF, RESET, the second GND, the digital-header AREF and GND, and D26 to D49 (24 pins). Existing pin ids are unchanged, so saved projects keep their wiring; the board is taller.

## Test cases

- `src/__tests__/megaDatasheet.test.ts`: power and analog header order, digital header order, D0 to D53 and A0 to A15 each with gpio number, port and bit, unique ids and offsets, total pin count, supply, ground, reference and reset types, I2C, UART0 to UART3, SPI and the 15 PWM pins (OC outputs from the ATmega2560 datasheet), the old pin ids saved projects use, LED and voltage, this card and its ledger URLs.
- Existing Mega behaviour tests (analogRead, analogWrite PWM on D2 to D13 and D44 to D46 (these already treated D44 to D46 as PWM by pin number), interrupts, EEPROM) run in the gate.

## Known limits

- The `+5V` and `GND` pins of the D22 to D53 header, and D20 and D21 listed again in 5.2, are the same nets as 5V, GND, SDA and SCL: one pin per net (GND4 for the header ground; the header 5V pin is not modelled).
- Modelled as a double row (layout block, ids unchanged): the D22 to D53 header is drawn as 2x18 rows below the side stacks, D22 and D23 in the top row down to D52 and D53, even numbers in the left column and odd in the right, GND4 under D22. Source: the A000067 full pinout drawing ("Digital pins D22-D53", USB at the top of the drawing). The A000067 schematic header drawing shows the same header as (53,52) at the top, odd left, which is this block turned 180 degrees. Both are drawings: which end of the real board is "top" is UNVERIFIED (no physical board measured). The block is a layout, it does not change any pin number, port or id. The block's position on the 248 px body (below the stacks, not at the board's real right end) is a layout choice, not a measurement.
- UNVERIFIED and not modelled: the ICSP headers, the USB bridge and the second 5V and GND pins.
- Windows and macOS are unverified.

## Status

draft, reviewer: pending QA, date: 2026-11-27

## Sketch names

The sketch names are the Arduino pin numbers from the board's own core variant file: SS 53, MOSI 51, MISO 50, SCK 52, SDA 20, SCL 21, A0 to A15 = 54 to 69, LED_BUILTIN 13 (variants/mega). Pinned by src/__tests__/avrSketchNames.test.ts.
