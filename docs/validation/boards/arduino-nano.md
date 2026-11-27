# Validation card: Arduino Nano (board)

## Part

- Catalog kind: `arduino-nano`
- Part: Arduino Nano (A000005), ATmega328P, 30-pin header.
- Header source: the Arduino Nano full pinout drawing, with the A000005 datasheet for names.

## Accuracy label

`generic-model`

## Sources

- Arduino Nano full pinout (A000005), https://docs.arduino.cc/resources/pinouts/A000005-full-pinout.pdf, CC-BY-SA-4.0 (footer notice, ledger corrected from proprietary-own), idea-reference-only, opened 2026-11-27 (ledger). Read: both columns with D and A numbers and port names, A6 and A7 as ADC6 and ADC7 only, LED_BUILTIN on PB5, VIN 7 to 12 V.
- Arduino Nano datasheet A000005, https://docs.arduino.cc/resources/datasheets/A000005-datasheet.pdf, proprietary-own, opened 2026-11-27 (ledger). Read: section 5 pinout tables and the power tree. Its tables omit AREF and list Reset and GND at other positions than the drawing, so only the drawing decides order.
- ArduinoCore-avr variants/standard/pins_arduino.h, https://raw.githubusercontent.com/arduino/ArduinoCore-avr/master/variants/standard/pins_arduino.h, LGPL-2.1-or-later (file header), idea-reference-only, nothing copied, opened 2026-11-27 (ledger). Read: PIN_A0 (14) to PIN_A7 (21).

## Model

The catalog 'left' column is the D12 side, top to bottom: D12, D11, D10, D9, D8, D7, D6, D5, D4, D3, D2, GND, RESET, D0 (RX), D1 (TX). The 'right' column is the D13 side: D13, 3V3, AREF, A0 to A5, A6, A7, 5V, RESET, GND, VIN. Arduino numbers: D0 to D13 are 0 to 13, A0 to A5 are 14 to 19. Port and bit follow the drawing (PB0 to PB5, PC0 to PC5, PD0 to PD7). The catalog already matched the drawing; this card adds the test that pins it. The Pro Mini layout is built from these pins, so its existing tests also guard them.

## Test cases

- `src/__tests__/nanoDatasheet.test.ts`: both column orders, unique ids, offsets and gpio numbers, port and bit of all 20 digital and analog pins, Arduino numbers and ADC channels, A6/A7 analog only, SPI, UART, I2C and PWM roles, supply, ground, reset and AREF types, LED and voltage, this card and its ledger URLs.
- Existing Nano and Pro Mini tests (`proMiniPins.test.ts` and the behaviour tests) run in the gate and are unchanged.

## Known limits

- A6 and A7 use the digital numbers 20 and 21. The drawing gives none; the Arduino AVR core confirms them (variants/standard/pins_arduino.h, PIN_A6 (20), PIN_A7 (21), included by the Nano's eightanaloginputs variant).
- UNVERIFIED: I2C on A4 (SDA, PC4) and A5 (SCL, PC5) is shown on the drawing's second page only; no ATmega328P-specific Nano I2C test beyond the Uno model.
- Drawing page 2 shows SDA on A4/PC4 and SCL on A5/PC5 (also labelled D18 and D19); the I2C roles are read from that page.
- The datasheet tables disagree with the drawing (AREF missing, Reset and GND positions); the drawing is used.
- The USB bridge, ICSP header, TX and RX LEDs and the 3.3 V regulator limits are not modelled.
- Windows and macOS are unverified.

## Status

draft, reviewer: pending QA, date: 2026-11-27

## Sketch names

The sketch names are the Arduino pin numbers from the board's own core variant file: SS 10, MOSI 11, MISO 12, SCK 13, SDA 18, SCL 19, A6 20, A7 21, LED_BUILTIN 13 (variants/eightanaloginputs, which includes variants/standard). Pinned by src/__tests__/avrSketchNames.test.ts.
