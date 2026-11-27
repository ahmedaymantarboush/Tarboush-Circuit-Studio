# Validation card: Arduino Pro Mini 3.3V/8MHz (board)

## Part

- Catalog kind: `arduino-pro-mini-3v3`
- Part: SparkFun Arduino Pro Mini DEV-11114, ATmega328P, 3.3V.
- Header source: Pin table and board notes of the SparkFun Pro Mini sheet.

## Accuracy label

`generic-model`

## Sources

- SparkFun Arduino Pro Mini (DEV-11114) datasheet, https://cdn.sparkfun.com/assets/c/6/2/2/1/ProMini8MHzv2.pdf, proprietary-own, opened 2026-11-27 (ledger). Read: left edge TX0 RXI RST GND 2..9, right edge RAW GND RST VCC A3 A2 A1 A0 13 12 11 10, A4/A5/A6/A7 on the inner pads with port, ADC and peripheral names; "User (D13): Green"; "Raw: 3.3V-16V (4V-12V recommended)"; "VCC: 3.3V".
- The 5V (DEV-11113) and 3.3V (DEV-11114) sheets have identical pin tables (compared 2026-11-27); they differ in Raw range, VCC and clock.

## Model

Left edge, right edge and the four inner pads in the order of the sheet. No 3V3, 5V, VIN or AREF pin, because the board has none (old projects wired to them load with a note, English and Arabic). RAW is passive: the regulator is not simulated. VCC is 3.3V. A6 and A7 are analog-input only. LED on D13, no USB.

## Test cases

- `src/__tests__/proMiniPins.test.ts` (existing, both kinds): left and right edge order, no 3V3/5V/VIN/AREF pin, no USB and LED D13, A6/A7 input only, VCC through the solver (5 V and 3.3 V), RAW passive and drives nothing, saved projects with the removed pin ids.

## Known limits

- RAW to VCC regulation, the reset circuit and the FTDI header are not modelled.
- The sheet gives names only; pin electrical limits are not read from it.
- Windows and macOS are unverified.

## Status

draft, reviewer: pending QA, date: 2026-11-27

## Sketch names

The sketch names are the Arduino pin numbers from the board's own core variant file: SS 10, MOSI 11, MISO 12, SCK 13, SDA 18, SCL 19, A6 20, A7 21, LED_BUILTIN 13 (variants/eightanaloginputs). Pinned by src/__tests__/avrSketchNames.test.ts.
