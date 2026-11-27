# Validation card: Arduino Mega 2560 Rev3 (board)

## Part

- Catalog kind: `arduino-mega`
- Part: Arduino Mega 2560 Rev3 (A000067), ATmega2560.
- Header source: sections 5.1, 5.2, 5.5 and 5.6 of the Arduino datasheet, ports from the full pinout drawing and the AVR core variant file.

## Accuracy label

`generic-model`

## Sources

- Arduino Mega 2560 Rev3 datasheet A000067, https://docs.arduino.cc/resources/datasheets/A000067-datasheet.pdf, proprietary-own, opened 2026-11-27 (ledger). Read: 5.1 analog header (pins 1 to 24), 5.2 digital header (26 pins), 5.5 and 5.6 the D22 to D53 header, "15 PWM Output".
- Arduino Mega 2560 Rev3 full pinout, https://docs.arduino.cc/resources/pinouts/A000067-full-pinout.pdf, proprietary-own, opened 2026-11-27 (ledger). Read as an image: port names of D0 to D21 and A0 to A15, LED_BUILTIN on PB7. It does not show the D22 to D53 header.
- ArduinoCore-avr mega variant `pins_arduino.h`, https://raw.githubusercontent.com/arduino/ArduinoCore-avr/master/variants/mega/pins_arduino.h, third-party-unlicensed, idea-reference-only, opened 2026-11-27 (ledger). Read: `digital_pin_to_port_PGM` for the port and bit of D22 to D49 (the drawing and datasheet do not give them).

## Model

Left column: IOREF, RESET, 3V3, 5V, GND, GND2, VIN (5.1 pins 2 to 8), A0 to A15, D20 (SDA), D21 (SCL), D22 to D37, D50 to D53 and GND4. Right column: AREF and GND3 (5.2 pins 3 and 4), D13 down to D0, D14 to D19, D38 to D49. Gpio is the Arduino pin number (A0 to A15 are 54 to 69). Ports and bits: D0 to D21 and A0 to A15 from the drawing, D22 to D49 from the core file, D50 to D53 as before (PB3 to PB0). Before this card the catalog lacked IOREF, RESET, the second GND, the digital-header AREF and GND, and D26 to D49 (24 pins). Existing pin ids are unchanged, so saved projects keep their wiring; the board is taller.

## Test cases

- `src/__tests__/megaDatasheet.test.ts`: power and analog header order, digital header order, D0 to D53 and A0 to A15 each with gpio number, port and bit, unique ids and offsets, total pin count, supply, ground, reference and reset types, I2C, UART0 to UART3, SPI and PWM roles, LED and voltage, this card and its ledger URLs.
- Existing Mega behaviour tests (analogRead, analogWrite PWM on D2 to D13 and D44 to D46, interrupts, EEPROM) run in the gate.

## Known limits

- The `+5V` and `GND` pins of the D22 to D53 header, and D20 and D21 listed again in 5.2, are the same nets as 5V, GND, SDA and SCL: one pin per net (GND4 for the header ground; the header 5V pin is not modelled).
- UNVERIFIED: the datasheet says 15 PWM outputs without naming them. D44 to D46 stay type gpio here; the runtime already drives PWM on them by pin number.
- UNVERIFIED: the AVR core file is an unofficial-licence reference for the port of D22 to D49; the ATmega2560 datasheet was not opened for this card.
- UNVERIFIED: the physical column order of D22 to D53 follows the catalog's sorted numbering, not the 2x18 layout of the real board.
- The ICSP headers, the USB bridge and the second 5V and GND pins are not modelled.
- Windows and macOS are unverified.

## Status

draft, reviewer: pending QA, date: 2026-11-27
