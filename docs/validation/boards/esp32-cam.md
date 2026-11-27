# Validation card: AI-Thinker ESP32-CAM (board)

## Part

- Catalog kind: `esp32-cam`
- Manufacturer and part number: AI-Thinker ESP32-CAM (ESP32 module with OV2640).

## Accuracy label

`generic-model`

## Sources

- ESP32 series datasheet v5.3, https://www.espressif.com/sites/default/files/documentation/esp32_datasheet_en.pdf, proprietary-own, opened 2026-11-26 (ledger). Read: Table 2-1 pin overview (input-only GPIO34/35/36/39, U0RXD GPIO3, U0TXD GPIO1, HS2 SD functions), the strapping table (GPIO0 pull-up, GPIO2 pull-down, MTDI pull-down, MTDO pull-up, GPIO5 pull-up).
- HandsOn Technology ESP32-CAM sheet, https://www.handsontec.com/dataspecs/module/ESP32-CAM.pdf, proprietary-own, opened 2026-11-26 (ledger). Read: the AI-Thinker camera map in the sample (PWDN 32, XCLK 0, SIOD 26, SIOC 27, Y2..Y9 = 5 18 19 21 36 39 34 35, VSYNC 25, HREF 23, PCLK 22) and the flash LED on GPIO4. It has no header pin table.

## Model

Pin list in `src/catalog/mcuCatalog.ts` (`esp32CamLayout`), camera in `AI_THINKER_CAMERA`. The engine runs the firmware on the ESP32 core model.

ADC map (ESP-IDF GPIO guide for the ESP32, https://docs.espressif.com/projects/esp-idf/en/stable/esp32/api-reference/peripherals/gpio.html, Apache-2.0 repo licence, reference only, ledger): ADC1 is GPIO36 to 39 (channels 0 to 3) and GPIO32 to 35 (channels 4 to 7); ADC2 is GPIO4, 0, 2, 15, 13, 12, 14, 27, 25, 26 (channels 0 to 9). The catalog `adc` value is the channel for ADC1 and ADC2 channel n is stored as 10 plus n (GPIO4 is 10, GPIO26 is 19), as on the S2, S3 and C3. A sketch still addresses the pin by its GPIO number. ADC2 cannot be read while Wi-Fi is on (ESP-IDF ADC guidance); UNVERIFIED here: the simulator does not model that limit. Before this the ADC2 pins had no channel, so analogRead on them returned 0 with a notice. Pin ids and types are unchanged.

## Test cases

- `src/__tests__/boardCards.test.ts`: no input-only or flash GPIO on the header, strapping and SD HS2 notes match the datasheet functions, camera map equals the AI-Thinker sample, UART0 on GPIO3/GPIO1. `src/__tests__/resetButton.test.ts` pins that the board has no RST, RESET or EN pin.

## Known limits

- UNVERIFIED: the header order and which pins are 5V, 3V3 and the three GND pads. The AI-Thinker pinout is a picture on vdoc.ai-thinker.com that this run could not open (403), and the HandsOn sheet has no pin table.
- UNVERIFIED: the notes "GPIO16 wired to the PSRAM chip-select" (the ESP32 datasheet shows GPIO16 as CS only for its in-package flash and PSRAM chips, not this module's PSRAM), and "GPIO2 must be LOW or floating to flash" (the datasheet gives only the default pull-down).
- The red status LED (reported on GPIO33 by a third-party page, not opened as a source) is not modelled.
- No EN or RST pin on the header, so the board cannot be reset by a button.
- Windows and macOS are unverified.

## Status

draft, reviewer: pending QA, date: 2026-11-26
