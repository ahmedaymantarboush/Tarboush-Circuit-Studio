# Validation card: WEMOS LOLIN32 Lite (board)

## Part

- Catalog kind: `wemos-lolin32` (kept for the Lite because its name and LED GPIO22 were already the Lite's; saved projects stay connected). The full LOLIN32 v1.0.0 is `wemos-lolin32-v1`.
- Manufacturer and part number: WEMOS LOLIN32 Lite (retired product).
- Header source: none from the vendor (see Known limits).

## Accuracy label

`generic-model`

## Sources

- LOLIN32 Lite wiki page (archive), https://web.archive.org/web/20181114100401/https:/wiki.wemos.cc/products:lolin32:lolin32_lite, proprietary-own, opened 2026-11-27 (ledger): 19 digital IO, 6 analog inputs, 4 MB flash, battery connector.
- arduino-esp32 variant lolin32-lite, https://github.com/espressif/arduino-esp32/blob/master/variants/lolin32-lite/pins_arduino.h, LGPL-2.1, idea-reference-only, opened 2026-11-27 (ledger): LED_BUILTIN 22, SDA 19, SCL 23, SS 5, MOSI 23, MISO 19, SCK 18, TX 1, RX 3. Pin numbers only, no code copied.
- Pin list (third party), https://www.espboards.dev/esp32/lolin32-lite/, proprietary-own, opened 2026-11-27 (ledger): 26 pins in the order GND, 3V3, IO0, IO2, IO4, IO5, IO12, IO13, IO14, IO15, IO16, IO17, IO18, IO19, IO22, IO23, IO25, IO26, IO27, IO32, IO33, EN, IO34, IO35, IO36, IO39.

## Model

Pin list in `src/catalog/mcuCatalog.ts` (`lolin32LiteLayout`): the third-party list split into two columns of 13, in that order. Bus pin types follow the variant file: GPIO19 is typed I2C SDA and GPIO23 I2C SCL (they are also MISO and MOSI, a pin has one type), GPIO18 SCK, GPIO5 CS. The LED is GPIO22 (as before). The board's specs show a "Pinout source" line saying UNVERIFIED. Before this card the board used the generic ESP32 DevKit header (SDA 21, SCL 22, GPIO1, GPIO3 and a 5V pin).

ADC map (ESP-IDF GPIO guide for the ESP32, https://docs.espressif.com/projects/esp-idf/en/stable/esp32/api-reference/peripherals/gpio.html, Apache-2.0 repo licence, reference only, ledger): ADC1 is GPIO36 to 39 (channels 0 to 3) and GPIO32 to 35 (channels 4 to 7); ADC2 is GPIO4, 0, 2, 15, 13, 12, 14, 27, 25, 26 (channels 0 to 9). The catalog `adc` value is the channel for ADC1 and ADC2 channel n is stored as 10 plus n (GPIO4 is 10, GPIO26 is 19), as on the S2, S3 and C3. A sketch still addresses the pin by its GPIO number. ADC2 cannot be read while Wi-Fi is on (ESP-IDF ADC guidance); UNVERIFIED here: the simulator does not model that limit. Before this the ADC2 pins had no channel, so analogRead on them returned 0 with a notice. Pin ids and types are unchanged.

## Test cases

- `src/__tests__/lolin32Pins.test.ts` (shared with the v1 card; on the old layout the Lite I2C scan on GPIO19/GPIO23 failed because those pins were typed SPI, analogRead, Serial and PWM passed): LED GPIO22, the four bus pin types, the pin set and the UNVERIFIED specs line, analogRead, I2C scan on GPIO19/GPIO23, Serial and PWM readback, the 3V3 supply, the load notes (English and Arabic) for the pins the Lite no longer has, and this card.

## Known limits

- UNVERIFIED: the pin set and the header order. No vendor schematic or pin table was found. The set and order come from a third-party list, which also disagrees with the vendor wiki (the list has 23 GPIOs and no GPIO1 or GPIO3; the wiki says 19 digital IO and gives no pin table), and it shows no 5V pin. Treat the layout as a best available list, not a vendor drawing.
- UNVERIFIED: the LED polarity (taken as active high, unchanged from before).
- The Serial pins TX 1 and RX 3 are not on this header; Serial still works because it does not depend on a header pin in the engine (tested).
- SPI: the Arduino runtime does not implement SPI.transfer on any board, so there is no SPI behaviour to compare.
- Saved projects with wires on GPIO21, GPIO1, GPIO3 or VIN load with a visible note per wire in English and Arabic; wires are kept, not moved.
- Windows and macOS are unverified.

## Status

draft, reviewer: pending QA, date: 2026-11-27
