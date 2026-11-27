# Validation card: Teensy 4.0 (board)

## Part

- Catalog kind: `teensy-40`
- Part: PJRC Teensy 4.0, NXP i.MX RT1062 (Cortex-M7, 600 MHz), 2 MB flash, 1024 KB RAM, 3.3 V logic.
- Header source: the official PJRC front card (edge pins) and back card (pads 24 to 39).

## Accuracy label

`generic-model`

## Sources

- Teensy 4.0 front card, https://www.pjrc.com/teensy/card10a_rev2_web.pdf, proprietary (PJRC publication, no licence text; reference only, ledger licence field proprietary-own), opened and rendered 2026-11-27 (ledger). Read: the bottom edge GND, 0 to 12 and the top edge Vin, GND, 3.3V, 23 down to 13, each with its analog, serial, I2C, SPI, PWM and audio badges.
- Teensy 4.0 back card, https://www.pjrc.com/teensy/card10b_rev2_web.pdf, same status, opened 2026-11-27 (ledger). Read: pads 24 to 39, PWM badges, "signal pins are not 5V tolerant".
- PJRC Teensyduino core pins_arduino.h (teensy4), opened 2026-11-26 (ledger): A0 to A13 = 14 to 27, LED_BUILTIN 13.
- PJRC Teensy 4.0 product page, opened 2026-11-26 (ledger): LED on pin 13, 31 PWM pins, 3 I2C, 3 SPI, 7 serial ports.

## Model

`teensy40Layout` in `src/catalog/mcuCatalog.ts`. Left edge: GND, then pins 0 to 12, then the pads A10 to A13 (24 to 27), 28 to 31. Right edge: VIN, GND, 3V3, then 23 down to 13, then the pads 32 to 39. Every edge pin matches the front card, in order. The earlier card note said the edge order came only from a BETA web page; the official card now confirms it, and the board text says so. Nothing in the pin list changed (all ids stay).
- Types: Wire 18 SDA0 (A4) and 19 SCL0 (A5), SPI 10 CS, 11 MOSI, 12 MISO, 13 SCK, Serial1 0 RX1 and 1 TX1, PWM on 2 to 9, 28, 29, 33 to 39, A0 to A13 are pins 14 to 27, LED 13. All of these agree with the cards.
- No signal pin is 5 V tolerant; VIN is the 3.6 to 5.5 V input.

## Test cases

- `src/__tests__/teensy40Card.test.ts` (new): the board text names the official cards (failed before this change), Wire, SPI, Serial1, PWM, pads A10 to A13, voltage, speed, memory, and this card with both ledger entries.
- `src/__tests__/teensyPins.test.ts` (existing): edge order, 40 unique numbers, analog numbers, saved-project wire notes, analogRead, I2C scan, LED_BUILTIN.

## Known limits

- UNVERIFIED: the on-screen order of the bottom pads 24 to 39 (the back card shows pairs by number, not a single row order).
- One type per pin, so the audio, CAN, extra serial, Wire1 and Wire2, S/PDIF, MQS and the second roles are only in labels or missing. Serial1 is not modelled (labels only). Pins 14, 15, 18, 19, 22 and 23 are also PWM on the real board.
- UNVERIFIED: no Teensy firmware is run on a real i.MX RT1062 core; the language modes use the generic Arduino model.
- Windows and macOS are unverified.

## Status

draft, reviewer: pending QA, date: 2026-11-27
