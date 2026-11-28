# Validation card: SparkFun Thing Plus ESP32-C6 (board)

## Part

- Catalog kind: `thing-plus-esp32-c6`
- Part: SparkFun Thing Plus ESP32-C6 (WRL-22924), ESP32-C6-WROOM-1-N16 module (RISC-V at 160 MHz, 16 MB flash per the repository README), 3.3 V logic, Feather-form headers, Qwiic connector, microSD, LiPo charger and fuel gauge, one WS2812 RGB LED.
- Header source: the board's own Eagle schematic and board files for the pad order and the chip pin behind each pad, and the arduino-esp32 variant file for the Arduino numbers.

## Accuracy label

`generic-model`

## Sources

- Thing_Plus_ESP32_C6.sch, https://raw.githubusercontent.com/sparkfun/SparkFun_Thing_Plus_ESP32_C6/main/Hardware/Thing_Plus_ESP32_C6.sch, CC-BY-SA-4.0 (the notice inside the schematic; the repository has no LICENSE.md, raw.githubusercontent.com returned 404; reference only), opened 2026-11-28 (ledger): parsed for the nets on J1 and every chip pin.
- Thing_Plus_ESP32_C6.brd, https://raw.githubusercontent.com/sparkfun/SparkFun_Thing_Plus_ESP32_C6/main/Hardware/Thing_Plus_ESP32_C6.brd, CC-BY-SA-4.0 (same basis; reference only), opened 2026-11-28 (ledger): parsed for the 28 pad positions.
- README.md of the same repository, https://raw.githubusercontent.com/sparkfun/SparkFun_Thing_Plus_ESP32_C6/main/README.md, no open grant found (reference only), opened 2026-11-28 (ledger): the 16 MB flash.
- arduino-esp32 variants/sparkfun_esp32c6_thing_plus/pins_arduino.h, https://raw.githubusercontent.com/espressif/arduino-esp32/master/variants/sparkfun_esp32c6_thing_plus/pins_arduino.h, LGPL-2.1 (the arduino-esp32 repository licence; reference only), opened 2026-11-28 (ledger).
- esp-idf soc_caps.h for the ESP32-C6, https://raw.githubusercontent.com/espressif/esp-idf/master/components/soc/esp32c6/include/soc/soc_caps.h, Apache-2.0 OR MIT (file header; reference only), opened 2026-11-28 (ledger): SOC_GPIO_PIN_COUNT 31.
- The ADC1 channel numbers (GPIO0 to GPIO6 = channels 0 to 6) rest on the Espressif ESP32-C6 datasheet entry already in the ledger from the XIAO ESP32-C6 audit (read 2026-11-27); it was not opened again for this card.

## Model

- Left header (16 pads, top to bottom): RESET (the ESP_EN net), 3V3, LED_DO (the pad the library calls AREF/NC; its net is the RGB LED data out, not a GPIO), GND, A0 to A5 (IO0 to IO5, ADC1 channels 0 to 5), SCK IO19, MOSI (the board's PICO) IO20, MISO (POCI) IO21, RX IO17, TX IO16, IO9 (the pad the library calls FREEBIE; its net is the BOOT button).
- Right header (12 pads), starting four rows lower (the board file ends both headers on the same row): VBAT, EN (the regulator enable, VREG_EN), VBUS, then the pads SparkFun names GPIO0 to GPIO6, which are chip pins IO18, IO22, IO11, IO10, IO8, IO23 and IO15, then SCL IO7 and SDA IO6.
- Arduino numbers: every pad is its chip GPIO number (the ESP32 core). Sketch names: SS 5, MOSI 20, MISO 21, SCK 19, SDA 6, SCL 7, TX 16, RX 17, A0 to A6 = 0 to 6 (A6 is the SDA pad), LED_BUILTIN 54 (31 GPIOs + RGB pin 23).
- Conflict recorded: the core's SS is 5, which is the A5 pad. The pad the schematic marks as chip select (!CS!) is IO18 (pad GPIO0, the microSD chip select). The sketch name follows the core; the pad types do not mark either as SPI chip select.
- LED_BUILTIN 54 is not a chip pin: the core points it at the RGB LED. The catalog LED pin is IO23, the WS2812 data input in the schematic, so a sketch that writes LED_BUILTIN does not light anything in the simulator.
- ADC: A0 to A5 only; the SDA pad is also ADC1 channel 6 on the chip (the core's A6) but is typed as I2C and has no channel in the catalog.

## Test cases

- `src/__tests__/thingPlusEsp32C6.test.ts`: both columns in order, the four-row offset, the GPIO and ADC channel of every pad, pad types, chip facts, the sketch names, analogRead on a pot at A0 and A5, an I2C scan on SDA and SCL, and the ledger and card entries.

## Known limits

- The WS2812 (IO23 and LED_DO), the microSD, the charger, the fuel gauge, the Qwiic connector and the boot button are not modelled.
- UNVERIFIED: which of IO4, IO5, IO8, IO9 and IO15 are strapping pins on this board (the Espressif datasheet was not opened for this card), so the pads carry no strapping note.
- UNVERIFIED: the pad order is what the Eagle files show; no photo or product page was opened, so a later board revision may differ.
- Windows and macOS are UNVERIFIED.

## Status

draft, reviewer: pending QA, date: 2026-11-28
