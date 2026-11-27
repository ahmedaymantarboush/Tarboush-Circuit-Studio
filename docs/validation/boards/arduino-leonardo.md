# Validation card: Arduino Leonardo (board)

## Part

- Catalog kind: `arduino-leonardo`
- Part: Arduino Leonardo (A000057), ATmega32U4, 5 V, 16 MHz.
- Header source: the Arduino Leonardo full pinout drawing, with the ArduinoCore-avr leonardo variant header for the core numbers.

## Accuracy label

`generic-model`

## Sources

- Arduino Leonardo full pinout A000057, https://docs.arduino.cc/resources/pinouts/A000057-full-pinout.pdf, CC-BY-SA-4.0 (footer notice, ledger corrected from proprietary-own), idea-reference-only, opened 2026-11-27 (ledger), rendered and read: both header columns, the D and A numbers, the ATmega32U4 port of every pin, the SCL and SDA pins at the top of the digital header, LED_BUILTIN on PC7.
- ArduinoCore-avr leonardo variant, https://raw.githubusercontent.com/arduino/ArduinoCore-avr/master/variants/leonardo/pins_arduino.h, LGPL-2.1-or-later, idea-reference-only, opened 2026-11-27 (ledger). Read: A0 to A11 = 18 to 29, SDA 2, SCL 3, LED_BUILTIN 13, SPI on D14 to D17, digitalPinHasPWM (3, 5, 6, 9, 10, 11, 13), the port and bit tables, analog_pin_to_channel.

## Model

Before this card the Leonardo reused the Uno (ATmega328P) layout. Now: left header IOREF, RESET, 3V3, 5V, GND, GND2, VIN, A0 to A5 (pin 1 NC has no pin). Right header AREF, GND (new id `GND3`), D13 down to D0. All ids the Uno layout had are kept (D0 to D13, A0 to A5, IOREF, RESET, 3V3, 5V, GND, GND2, VIN, AREF); `GND3` is new. The top SCL and SDA pins carry the same nets as D3 and D2, so there is one pin per net.
- Ports: D0 PD2, D1 PD3, D2 PD1, D3 PD0, D4 PD4, D5 PC6, D6 PD7, D7 PE6, D8 PB4, D9 PB5, D10 PB6, D11 PB7, D12 PD6, D13 PC7, A0 to A5 PF7, PF6, PF5, PF4, PF1, PF0. Arduino numbers: A0 to A5 are 18 to 23 (they were 14 to 19).
- Analog: the catalog `adc` value is the Arduino analog index (A0 = 0 ... A11 = 11), not the chip's ADC number. The chip numbers differ (pins_arduino.h analog_pin_to_channel: A0 ADC7, A1 ADC6, A2 ADC5, A3 ADC4, A4 ADC1, A5 ADC0, A6 ADC8, A7 ADC10, A8 ADC11, A9 ADC12, A10 ADC13, A11 ADC9) and are not modelled. D4, D6, D8, D9, D10, D12 are also A6 to A11 (core numbers 24 to 29).
- I2C is on D2 (SDA) and D3 (SCL). A4 and A5 are plain analog pins (they were typed I2C, which is the Uno's layout).
- No SPI pins on the header: SPI is on the ICSP header only (core pins D14 to D17), so D10 to D13 lost their Uno SPI roles. PWM pins are D3 (also SCL), D5, D6, D9, D10, D11, D13.
- analogWrite follows digitalPinHasPWM (3, 5, 6, 9, 10, 11, 13); other pins get a digital level. Before, Leonardo had no PWM table and every pin was treated as PWM with a notice.
- Sketch names A0 to A11 are 18 to 29.

## Test cases

- `src/__tests__/leonardoPins.test.ts`: both header columns in order, unique ids and offsets, supply and ground types, port, bit and number of all 20 I/O pins, analog indices (including A6 to A11 on digital pins), pin roles and no SPI types, LED, analogRead(A0, 18, 0, A5, A6, 24), I2C scan on D2 and D3 and none on A4 and A5, Serial, analogWrite PWM set, direct PORTD, PORTB and PORTC writes, and this card and its ledger entries.
- `src/__tests__/unoDatasheet.test.ts` (one list changed: Leonardo now has GND3) and the existing Uno behaviour tests.

## Known limits

- The core header confirms the SPI numbers on the ICSP header (SS 17, MOSI 16, MISO 14, SCK 15) and the TX and RX LED lines (RX LED PB0 = 17, TX LED PD5 = 30), but the catalog does not model the ICSP header or the LEDs.
- UNVERIFIED: the ICSP header pin order, the USB pins, and the ATmega32U4 datasheet itself (not opened; only the drawing and the core header).
- Not modelled: the PORTE and PORTF registers (D7 and A0 to A5); direct port writes to ports A to D only, the same limit as the Mega's ports E to L. Bit-banged hex files run on the 328P core and are not Leonardo-accurate.
- digitalWrite and digitalRead of the names A6 to A11 (core 24 to 29) are not mapped; analogRead of them is.
- Saved projects that wired an I2C device to A4 and A5, or an SPI device to D10 to D13, on a Leonardo now find no I2C or SPI there. A real Leonardo has none either; the wires are kept.
- Windows and macOS are unverified.

## Status

draft, reviewer: pending QA, date: 2026-11-27

## Sketch names

The sketch names are the Arduino pin numbers from the board's own core variant file: SS 17, MOSI 16, MISO 14, SCK 15, SDA 2, SCL 3, A0 to A11 = 18 to 29, LED_BUILTIN 13 (variants/leonardo). SS 17 and the ICSP SPI numbers have no header pad here; they are sketch names only. Pinned by src/__tests__/avrSketchNames.test.ts.
