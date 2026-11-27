# Validation card: Adafruit Feather nRF52840 Express (board)

## Part

- Catalog kind: `nrf52840-feather`
- Part: Adafruit Feather nRF52840 Express (product 4062), Nordic nRF52840 Cortex-M4F at 64 MHz, 1 MB flash, 256 KB RAM, 3.3 V logic.
- Header source: the official Adafruit pinout PDF (left header 16 pins, right header 12 pins) and the Adafruit core variant files for the Arduino numbers.

## Accuracy label

`generic-model`

## Sources

- Adafruit Feather nRF52840 pinout PDF, https://raw.githubusercontent.com/adafruit/Adafruit-nRF52-Bluefruit-Feather-PCB/master/Adafruit%20Feather%20nRF52840%20pinout.pdf, CC BY-SA per the repository README (no licence file in the repo), reference only, opened and rendered 2026-11-27 (ledger). Read: both header columns with the nRF port pin and Arduino number of every pin.
- Adafruit_nRF52_Arduino feather_nrf52840_express variant.h and variant.cpp, LGPL-2.1-or-later (file headers), idea-reference-only, opened 2026-11-26 (ledger). Read: Arduino numbers, the nRF pin map, A0 to A5 = 14 to 19, I2C 22 and 23, SPI 24 to 26, Serial1 0 and 1, LED_BUILTIN 3. Nothing copied. (The earlier ledger entries called these files proprietary; the licence is corrected in this change.)
- Adafruit learn guide, Pinouts page, https://learn.adafruit.com/introducing-the-adafruit-nrf52840-feather/pinouts, no licence text found on the page, idea-reference-only, opened 2026-11-27 (ledger). Read: D2/NFC2 ships as GPIO, power pins, any GPIO can be PWM, AREF and A6.

## Model

`nrfFeatherLayout` in `src/catalog/mcuCatalog.ts`. One pin was missing and is added:
- The left header has 16 pins; the catalog had 15. The last pin, D2 (nRF P0.10, NFC2), was missing, and the earlier text wrongly said D2 is not on a header. It is now `D2` (Arduino number 2, plain GPIO as shipped). New id, so no saved wire changes.
- Everything else matched the PDF in order: left RST, 3V3, AREF, GND, A0 to A5, SCK, MOSI, MISO, RX, TX, D2; right VBAT, EN, USB (VBUS), 13, 12, 11, 10, 9, 6, 5, SCL, SDA; and every nRF port pin and Arduino number.
- Pins not on a header and not in the catalog: D3 red LED, D4 blue LED, D7 switch, D8 NeoPixel, the battery monitor, NFC1.

## Test cases

- `src/__tests__/nrf52840Card.test.ts` (new): left and right header order from the PDF, D2, no off-header pins, 28 pins, AREF, this card and its ledger entries, and the corrected LGPL licence entries. The D2 and 16-pin tests failed on the old code (red first).
- `src/__tests__/nrf52840Pins.test.ts` (existing, small edits): D2 added to the Arduino-number map; the old assertion that the edge order is UNVERIFIED now asserts that the board names the official PDF.

## Known limits

- UNVERIFIED: the NFC function of D2 is not modelled; no nRF52840 firmware runs on a real core here.
- Not modelled: the on-board LEDs D3 and D4, the switch D7, the NeoPixel D8, the QSPI flash, USB, the charger.
- AREF is shown as a passive pin (the guide says it cannot be used with the ADC).
- Windows and macOS are unverified.

## Status

draft, reviewer: pending QA, date: 2026-11-27
