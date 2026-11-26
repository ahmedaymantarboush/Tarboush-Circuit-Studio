# Validation card: ESP32-S3-CAM N16R8 (board)

## Part

- Catalog kind: `esp32-s3-cam-n16r8`
- Manufacturer and part number: ESP32-S3-WROOM-1-N16R8 module on a Freenove-style camera board (OV2640). The board is not an Espressif product.

## Accuracy label

`generic-model`

## Sources

- ESP32-S3-WROOM-1 and WROOM-1U datasheet v1.8, https://www.espressif.com/sites/default/files/documentation/esp32-s3-wroom-1_wroom-1u_datasheet_en.pdf, proprietary-own, opened 2026-11-26 (ledger). Read: Table 3-1 and footnote b. This verifies the module's GPIO set, the USB pins, TX/RX, the strapping pins and the PSRAM reservation, not the camera board's header.
- ESP32-S3-DevKitC-1 user guide v1.1, https://docs.espressif.com/projects/esp-dev-kits/en/latest/esp32s3/esp32-s3-devkitc-1/user_guide_v1.1.html, proprietary-own, opened 2026-11-26 (ledger). Read to cross-check GPIO19/20 USB and GPIO35/36/37.

## Model

Pin list in `src/catalog/mcuCatalog.ts` (`esp32S3CamLayout`), camera in `S3_CAM_CAMERA`. The engine runs the firmware on the ESP32-S3 core model.

## Test cases

- `src/__tests__/boardCards.test.ts`: only GPIO numbers present in the module table, GPIO35/36/37 reserved, USB D-/D+ on GPIO19/20, TX43/RX44, strapping notes on GPIO0, 3, 45, 46.

## Known limits

- UNVERIFIED: the header order and the single 3V3 / 5V / GND pins. No Espressif page shows this camera board's header; the catalog cites a maker pinout image and a shop page that this run did not open.
- UNVERIFIED: the camera pin map (XCLK 15, SIOD 4, SIOC 5, VSYNC 6, HREF 7, PCLK 13, Y2..Y9 = 11 9 8 10 12 18 17 16), the microSD pins (CLK 39, CMD 38, D0 40), the user LED on GPIO2 and the WS2812 on GPIO48. No page opened for this card shows them.
- The N16R8 module reserves GPIO35/36/37; the header still exposes them with a "do not use" note.
- Windows and macOS are unverified.

## Status

draft, reviewer: pending QA, date: 2026-11-26
