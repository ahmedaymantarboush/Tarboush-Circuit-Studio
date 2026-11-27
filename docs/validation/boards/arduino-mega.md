# Validation card: Arduino Mega 2560 Rev3 (board)

## Part

- Catalog kind: `arduino-mega`
- Part: Arduino Mega 2560 Rev3 (A000067), ATmega2560.
- Header source: sections 5.1, 5.2, 5.5 and 5.6 of the Arduino datasheet, ports from the full pinout drawing and the AVR core variant file.

## Accuracy label

`generic-model`

## Sources

- Arduino Mega 2560 Rev3 datasheet A000067, https://docs.arduino.cc/resources/datasheets/A000067-datasheet.pdf, proprietary-own, opened 2026-11-27 (ledger). Read: 5.1 analog header (pins 1 to 24), 5.2 digital header (26 pins), 5.5 and 5.6 the D22 to D53 header, "15 PWM Output".
- Arduino Mega 2560 Rev3 full pinout, https://docs.arduino.cc/resources/pinouts/A000067-full-pinout.pdf, CC-BY-SA-4.0 (footer notice, ledger corrected from proprietary-own), idea-reference-only, opened 2026-11-27 (ledger). Read as an image: port names of D0 to D21 and A0 to A15, LED_BUILTIN on PB7. It does not show the D22 to D53 header.
- Arduino Mega 2560 Rev3 schematic, https://docs.arduino.cc/resources/schematics/A000067-schematics.pdf, CC-BY-SA-4.0 (footer notice, ledger corrected from proprietary-own), idea-reference-only, opened 2026-11-27 (ledger). Read as an image (page 1, 18x2 header): the Arduino number and ATmega2560 port of every pin from D22 to D53.
- Microchip ATmega640/1280/1281/2560/2561 datasheet, https://ww1.microchip.com/downloads/en/devicedoc/atmel-2549-8-bit-avr-microcontroller-atmega640-1280-1281-2560-2561_datasheet.pdf, proprietary-own, opened 2026-11-27 (ledger). Primary source for the chip: pin configuration and port descriptions (Port A, C, L 8 bits, Port G 6 bits, PD7), SPI on PB0 to PB3, SCL/SDA on PD0/PD1, USART1 to USART3 pins, and the OC0A to OC5C outputs on PB7, PG5, PB5, PB6, PB4, PH6, PE3, PE4, PE5, PH3, PH4, PH5, PL3, PL4, PL5.
- ArduinoCore-avr mega variant `pins_arduino.h`, https://raw.githubusercontent.com/arduino/ArduinoCore-avr/master/variants/mega/pins_arduino.h, LGPL-2.1-or-later (file header), idea-reference-only, opened 2026-11-27 (ledger). Corroboration only: its `digital_pin_to_port_PGM` agrees with every port and bit above. Nothing is taken from it.

## Model

Left column: IOREF, RESET, 3V3, 5V, GND, GND2, VIN (5.1 pins 2 to 8), A0 to A15, D20 (SDA), D21 (SCL), D22 to D37, D50 to D53 and GND4. Right column: AREF and GND3 (5.2 pins 3 and 4), D13 down to D0, D14 to D19, D38 to D49. Gpio is the Arduino pin number (A0 to A15 are 54 to 69). Ports and bits: D0 to D21 and A0 to A15 from the drawing, D22 to D53 from the schematic (each checked to be a real port bit in the ATmega2560 datasheet). PWM: the 15 OC outputs of the ATmega2560 sit on D2 to D13 and D44 to D46, which matches the datasheet's "15 PWM Output"; D44 to D46 are now type pwm. Before this card the catalog lacked IOREF, RESET, the second GND, the digital-header AREF and GND, and D26 to D49 (24 pins). Existing pin ids are unchanged, so saved projects keep their wiring; the board is taller.

## Test cases

- `src/__tests__/megaDatasheet.test.ts`: power and analog header order, digital header order, D0 to D53 and A0 to A15 each with gpio number, port and bit, unique ids and offsets, total pin count, supply, ground, reference and reset types, I2C, UART0 to UART3, SPI and the 15 PWM pins (OC outputs from the ATmega2560 datasheet), the old pin ids saved projects use, LED and voltage, this card and its ledger URLs.
- Existing Mega behaviour tests (analogRead, analogWrite PWM on D2 to D13 and D44 to D46 (these already treated D44 to D46 as PWM by pin number), interrupts, EEPROM) run in the gate.

## Known limits

- The `+5V` and `GND` pins of the D22 to D53 header, and D20 and D21 listed again in 5.2, are the same nets as 5V, GND, SDA and SCL: one pin per net (GND4 for the header ground; the header 5V pin is not modelled).
- Known deviation (verified from the A000067 schematic, not modelled): the real D22 to D53 header is 2x18 rows with the odd number on the left and the even on the right, top to bottom (53,52), (51,50), (49,48), (47,46), (45,44), (43,42), (41,40), (39,38), (37,36), (35,34), (33,32), (31,30), (29,28), (27,26), (25,24), (23,22). The catalog lists these pins in sorted numbering on two stacks (D22 to D37 and D50 to D53 left, D38 to D49 right) because the layout model has no double-row block. Ids and numbers are right.
- UNVERIFIED and not modelled: the ICSP headers, the USB bridge and the second 5V and GND pins.
- Windows and macOS are unverified.

## Status

draft, reviewer: pending QA, date: 2026-11-27
