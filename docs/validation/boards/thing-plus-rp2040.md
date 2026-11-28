# Validation card: SparkFun Thing Plus RP2040 (board)

## Part

- Catalog kind: `thing-plus-rp2040`
- Part: SparkFun Thing Plus RP2040 (SPX-17745), RP2040 dual Cortex-M0+ at 133 MHz with 16 MB (128 Mbit) QSPI flash, 3.3 V logic, Feather-form headers, Qwiic connector, microSD, LiPo charger and fuel gauge, one WS2812 and one blue LED.
- Header source: the board's own Eagle schematic and board files for the pad order and the GPIO behind each pad, and the arduino-pico variant file for the Arduino numbers.

## Accuracy label

`generic-model`

## Sources

- RP2040_Thing_Plus.sch, https://raw.githubusercontent.com/sparkfun/SparkFun_Thing_Plus-RP2040/main/Hardware/RP2040_Thing_Plus.sch, CC-BY-SA-4.0 (LICENSE.md in the repository and the schematic page notice; reference only), opened 2026-11-28 (ledger): parsed for the nets on J7, J8 and every RP2040 pin, and rendered.
- RP2040_Thing_Plus.brd, https://raw.githubusercontent.com/sparkfun/SparkFun_Thing_Plus-RP2040/main/Hardware/RP2040_Thing_Plus.brd, CC-BY-SA-4.0 (same basis; reference only), opened 2026-11-28 (ledger): parsed for the pad order and the position of both headers.
- arduino-pico variants/sparkfun_thingplusrp2040/pins_arduino.h, https://raw.githubusercontent.com/earlephilhower/arduino-pico/master/variants/sparkfun_thingplusrp2040/pins_arduino.h, LGPL-2.1 (the arduino-pico repository licence; reference only), opened 2026-11-28 (ledger).

## Model

- Left header (J7, 16 pads): RESET, 3V3, AVDD, GND, A0 to A3 (GPIO26 to GPIO29, ADC0 to ADC3), NC1 and NC2 (pads 9 and 10, which have no net in the schematic or the board file), SCK GPIO2, MOSI (COPI) GPIO3, MISO (CIPO) GPIO4, RX GPIO1, TX GPIO0, WS2812_DO (the on-board LED's data out, not a GPIO).
- Right header (J8, 12 pads), starting four rows lower (the board file puts J8 pad 1 10.16 mm below J7 pad 1, both ending on the same row): VBAT, EN, VBUS, D16 to D22 (GPIO16 to GPIO22), SCL1 (GPIO7), SDA1 (GPIO6).
- Arduino numbers: every pad is its GPIO number (the arduino-pico core). LED_BUILTIN 25. Sketch names: SS 31 (SPI0 SS, no pad), MOSI 3, MISO 4, SCK 2, SDA 16, SCL 17, A0 to A3 = 26 to 29.
- Conflict between the schematic and the core, recorded here: the pads the schematic calls I2C1_SCL and I2C1_SDA (GPIO7 and GPIO6, also the Qwiic pair) are the core's Wire1. The core's Wire, and the sketch names SDA and SCL, are I2C0 on GPIO16 and GPIO17. The model types D16 and D17 as the I2C pads, and SCL1 and SDA1 as plain GPIO. The schematic net of GPIO7 is also tied to GPIO23 (net I2C1_SCL/GPIO23); GPIO23 has no pad of its own.
- ADC: A0 to A3 are channels 0 to 3; nothing else has one.

## Test cases

- `src/__tests__/thingPlusRp2040.test.ts`: both columns in order, the four-row offset, the GPIO and ADC channel of every pad, pad types, chip facts, the sketch names, analogRead on a pot at A0 and A3, an I2C scan on D16 and D17, round(), and the ledger and card entries.

## Known limits

- The NeoPixel (GPIO8), BATT_ALERT (GPIO24), the microSD and flash lines, the fuel gauge, the charger and the JTAG header are not modelled.
- UNVERIFIED: the two unconnected pads 9 and 10 are what the 2021 Eagle files (version v10) show; the product page was not opened, so a later board revision may differ.
- Windows and macOS are UNVERIFIED.

## Status

draft, reviewer: pending QA, date: 2026-11-28
