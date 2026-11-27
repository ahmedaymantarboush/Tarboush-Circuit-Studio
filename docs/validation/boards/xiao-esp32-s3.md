# Validation card: Seeed Studio XIAO ESP32-S3 (Sense) (board)

## Part

- Catalog kind: `xiao-esp32-s3`
- Manufacturer and part number: Seeed Studio XIAO ESP32-S3 (the catalog entry is the Sense variant: ESP32-S3R8, 8 MB flash, 8 MB PSRAM, OV2640 camera and microSD on a B2B connector).
- Header source: Seeed pinout sheet (front) and the wiki pin table for the S3 / S3 Sense.

## Accuracy label

`generic-model`

## Sources

- Seeed Studio XIAO ESP32-S3 getting started page, https://wiki.seeedstudio.com/xiao_esp32s3_getting_started/, CC-BY-SA-4.0 (Seeed wiki licence page, https://wiki.seeedstudio.com/License/; reference only), opened 2026-11-27 (ledger). Read: the pin table (D0-D5 = GPIO1-GPIO6, D6 GPIO43 TX, D7 GPIO44 RX, D8 GPIO7 SCK, D9 GPIO8 MISO, D10 GPIO9 MOSI, D11 GPIO42, D12 GPIO41 on the B2B connector, USER_LED GPIO21), the Sense microSD table (CS GPIO21, SCK GPIO7, MISO GPIO8, MOSI GPIO9) and camera table (XCLK GPIO10, data GPIO11-GPIO18, SDA GPIO40, SCL GPIO39, VSYNC GPIO38, HREF GPIO47, Y9 GPIO48), and the caution that GPIO41/42 have no ADC.
- Seeed Studio XIAO ESP32-S3 pinout sheet (front), https://files.seeedstudio.com/wiki/SeeedStudio-XIAO-ESP32S3/img/XIAO_ESP32-S3_front_pinout.png, CC-BY-SA-4.0 (Seeed wiki licence page, https://wiki.seeedstudio.com/License/; reference only), opened 2026-11-27 (ledger), read as an image: left D0 to D6 = GPIO1 2 3 4 5 6 43; right VBUS, GND, 3.3V-OUT, D10 D9 D8 D7 = GPIO9 8 7 44; D0-D10 marked ADC1/A0 to ADC1/A10; D4 I2C_SDA, D5 I2C_SCL; USER_LED GPIO21, BOOT GPIO0, CHIP_PU reset, LNA_IN.
- Espressif ESP32-S3 series datasheet, https://www.espressif.com/sites/default/files/documentation/esp32-s3_datasheet_en.pdf, proprietary-own (copyright notice, all rights reserved; reference only), opened 2026-11-27 (ledger): pin overview table, GPIO1 to GPIO10 = ADC1_CH0 to ADC1_CH9.

## Model

Pin list in `src/catalog/mcuCatalog.ts` (`xiaoS3Layout`). 14 castellated pads with the ids the board already had. Every analog pad now carries its ADC1 channel: D0-D5 = channels 0-5 (GPIO1-GPIO6) and D8, D9, D10 = channels 6, 7, 8 (GPIO7-GPIO9). Before this card only D0-D3 were declared analog, so `analogRead(5)`, `analogRead(7)`, `analogRead(8)` and `analogRead(9)` returned 0 with a "not an analog input" notice on pads the vendor pinout sheet marks ADC1. The user LED (GPIO21) and the UART/SPI/I2C pads are unchanged.

## Test cases

- `src/__tests__/xiaoPins.test.ts`: both pad columns in order, 14 pads and the unchanged ids, the ADC1 channel of every analog pad, `analogRead(7)` on a pot at D8 and `analogRead(9)` on a pot at D10 (both about 2048 of 4095 at half travel), the user LED reading back through `LED_BUILTIN`, an I2C scan finding a DS3231 on D4/D5, Serial on the UART pads, 3V3 and 5V through the solver, and a saved project loading every pad without a note. The two analogRead tests failed before the ADC channels were added.

## Known limits

- The Sense B2B connector is not modelled: D11 (GPIO42), D12 (GPIO41), the OV2640 camera wiring (GPIO10-GPIO18, GPIO38-GPIO40, GPIO47, GPIO48) and the microSD wiring (CS GPIO21, SCK GPIO7, MISO GPIO8, MOSI GPIO9) have no pads in the simulator.
- UNVERIFIED: on the Sense, GPIO21 is shared by the user LED and the microSD chip select, so a card written to the SD card also lights the LED; the simulator only drives the LED.
- The ESP32-S3 core itself is emulated by the ESP32 engine, not by this card.
- Windows and macOS are unverified.

## Status

draft, reviewer: pending QA, date: 2026-11-27
