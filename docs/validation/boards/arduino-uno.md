# Validation card: Arduino Uno R3 (board)

## Part

- Catalog kind: `arduino-uno`
- Part: Arduino UNO R3 (A000066), ATmega328P.
- Header source: section 5 "Connector Pinouts" of the Arduino datasheet, JANALOG and JDIGITAL.

## Accuracy label

`generic-model`

## Sources

- Arduino UNO R3 datasheet A000066, https://docs.arduino.cc/resources/datasheets/A000066-datasheet.pdf, proprietary-own, opened 2026-11-27 (ledger). Read: 5.1 JANALOG pins 1 to 14 and 5.2 JDIGITAL pins 1 to 18 (names, functions), "IOREF connected to 5V".
- Microchip ATmega328P datasheet (DS40002061B), https://ww1.microchip.com/downloads/en/DeviceDoc/ATmega48A-PA-88A-PA-168A-PA-328-P-DS-DS40002061B.pdf, proprietary-own, opened 2026-11-27 (ledger entry added with this card; it was only the catalog link before). Read: the PDIP-28 pin figure with port and alternate names (PD0 RXD, PD1 TXD, PC4 ADC4/SDA, PC5 ADC5/SCL, PB5 SCK, OC2B, OC0B and others).

## Model

The left header is JANALOG pins 2 to 14 (pin 1 is NC and has no pin). The right header goes from AREF (JDIGITAL 16) and GND (15, id `GND3`) down through D13 to D0. JDIGITAL pins 17 and 18 carry the same nets as A4 and A5 ("duplicated"), so they are one pin each (A4, A5). `GND3` was missing before this card: the real digital header has a ground pin next to AREF. It is on the same net as GND and GND2 (the solver already joins GND2 to GND4 with GND). Gpio = Arduino pin number (D0 to D13, A0 to A5 = 14 to 19), port and bit from the ATmega328P port names.

## Test cases

- `src/__tests__/unoDatasheet.test.ts`: JANALOG order, JDIGITAL order, unique ids and offsets, supply and ground types, SPI and I2C roles, port and bit of all 20 pins, UART and PWM roles, LED D13, 5 V tolerance, this card and its ledger entries.
- `src/__tests__/pinouts.test.ts` (existing, one list updated for GND3) and the existing Uno behaviour tests (analogRead, I2C, UART, SPI types, PWM).

## Known limits

- UNVERIFIED: the Arduino datasheet calls D0 and D1 plain digital pins; the UART type comes from the ATmega328P port names RXD and TXD.
- UNVERIFIED: the ICSP header, the USB bridge pins and the reset circuit are not modelled.
- Boards that reuse the Uno layout (Uno R4 WiFi, Due, Zero; the Leonardo now has its own card) are not covered by this card and still lack the digital GND pin until checked against their own documents.
- Windows and macOS are unverified.

## Status

draft, reviewer: pending QA, date: 2026-11-27

## Sketch names

The sketch names are the Arduino pin numbers from the board's own core variant file: SS 10, MOSI 11, MISO 12, SCK 13, SDA 18, SCL 19, A6 20, A7 21, LED_BUILTIN 13 (variants/standard). The Uno has no A6/A7 pads; the core still defines the names. Pinned by src/__tests__/avrSketchNames.test.ts.
