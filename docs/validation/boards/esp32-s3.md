# Validation card: ESP32-S3-DevKitC-1 (board)

## Part

- Catalog kind: `esp32-s3`
- Manufacturer and part number: Espressif ESP32-S3-DevKitC-1 (ESP32-S3-WROOM-1 module). The kind models 8 MB flash, which fits the N8 and N8R2 parts in the guide's module table (both marked EOL there).
- Header source: the DevKitC-1 user guide v1.1, header tables J1 and J3 (22 pins each). The `esp32-s3-n16r8` kind shares this layout and has its own card.

## Accuracy label

`generic-model`

## Sources

- ESP32-S3-DevKitC-1 user guide v1.1, https://docs.espressif.com/projects/esp-dev-kits/en/latest/esp32s3/esp32-s3-devkitc-1/user_guide_v1.1.html, proprietary-own, opened 2026-11-27 (ledger). Read: module table (N16R8, N8, N8R2 flash and PSRAM), the note that GPIO35/36/37 are not available on Octal SPI flash/PSRAM modules, J1 and J3, the RGB LED revision note.

- ESP-IDF GPIO and RTC GPIO programming guide for the ESP32-S3, https://docs.espressif.com/projects/esp-idf/en/stable/esp32s3/api-reference/peripherals/gpio.html, Apache-2.0 (esp-idf repo LICENSE; rendered footer not separately checked), reference only, opened 2026-11-27 (ledger). Read: the ADC channel column.

## Model

Pin list and order in `src/catalog/mcuCatalog.ts` (`esp32S3Layout`, no PSRAM reservations). Specs now read `PSRAM: None (N8) or 2 MB (N8R2)`. Before this card they read `8 MB Octal`, which matches no 8 MB flash part in the guide (only N16R8 has 8 MB PSRAM).

ADC map (same for `esp32-s3-n16r8` and `esp32-s3-cam-n16r8`): GPIO1 to GPIO10 are ADC1 channels 0 to 9, GPIO11 to GPIO20 are ADC2 channels 0 to 9. The catalog `adc` value is the channel for ADC1 and 10 plus the channel for ADC2 (GPIO11 is 10, GPIO20 is 19), as on the ESP32-S2. A sketch still addresses the pin by its GPIO number. Before this, GPIO3 and GPIO8 to GPIO20 had no channel, so analogRead on them returned 0 with a notice. Pin ids are unchanged. ADC2 cannot be read while Wi-Fi is on (ESP-IDF ADC guidance); UNVERIFIED here: the simulator does not model that limit.

## Test cases

- `src/__tests__/esp32s3AdcMap.test.ts`: every exposed GPIO1 to GPIO20 has its ESP-IDF channel on the three S3 DevKit boards, ids unchanged, card and ledger cite the table.
- `src/__tests__/esp32s3PlainCard.test.ts`: J1 and J3 order, no Octal PSRAM claim in the specs and flash 8192 KB, the card names its source, N8R2 and the UNVERIFIED line.

## Known limits

- UNVERIFIED: the guide does not say whether the N8R2 PSRAM is quad or octal. GPIO35/36/37 stay unreserved here because the guide reserves them only for Octal modules. If the user has an Octal part, use the `esp32-s3-n16r8` kind.
- UNVERIFIED: the pin types shown (adc, i2c, spi labels) are the catalog default mapping, not shown in J1/J3.
- The RGB LED revision (GPIO48 initial, GPIO38 v1.1) is selectable through the board revision option; see `src/__tests__/boardRevisions.test.ts`.
- The ESP32 run engine entry for this kind uses 4 MB flash and no PSRAM; not changed here.
- Windows and macOS are unverified.

## Status

draft, reviewer: pending QA, date: 2026-11-27
