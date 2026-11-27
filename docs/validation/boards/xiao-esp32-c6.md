# Validation card: Seeed Studio XIAO ESP32-C6 (board)

## Part

- Catalog kind: `xiao-esp32-c6`
- Manufacturer and part number: Seeed Studio XIAO ESP32-C6, ESP32-C6-MINI-1 module, 4 MB flash, 512 KB SRAM, Wi-Fi 6 and BLE 5.3.
- Header source: Seeed pinout sheet (front) and the wiki pin table.

## Accuracy label

`generic-model`

## Sources

- Seeed Studio XIAO ESP32C6 getting started page, https://wiki.seeedstudio.com/xiao_esp32c6_getting_started/, CC-BY-SA-4.0 (Seeed wiki licence page, https://wiki.seeedstudio.com/License/; reference only), opened 2026-11-27 (ledger). Read: the pin table (D0 GPIO0, D1 GPIO1, D2 GPIO2 ADC, D3 GPIO21 SDIO_DATA1, D4 GPIO22 I2C SDA, D5 GPIO23 I2C SCL, D6 GPIO16 TX, D7 GPIO17 RX, D8 GPIO19 SPI CLK, D9 GPIO20 MISO, D10 GPIO18 MOSI, User Light GPIO15), and the RF switch section (GPIO14 high selects the external antenna, GPIO3 low enables the switch).
- Seeed Studio XIAO ESP32-C6 pinout sheet (front), https://files.seeedstudio.com/wiki/SeeedStudio-XIAO-ESP32C6/img/XIAO_ESP32-C6_front_pinout.png, CC-BY-SA-4.0 (Seeed wiki licence page, https://wiki.seeedstudio.com/License/; reference only), opened 2026-11-27 (ledger), read as an image: left D0 to D6 = GPIO0 1 2 21 22 23 16; right VBUS, GND, 3.3V-OUT, D10 D9 D8 D7 = GPIO18 20 19 17; D0-D2 marked ADC1/A0 to A2; USER_LED GPIO15, BOOT GPIO9, CHIP_EN reset; "RF Logic: GPIO3 Low=Enable, GPIO14 Low=Int/High=Ext".
- Espressif ESP32-C6 series datasheet, https://www.espressif.com/sites/default/files/documentation/esp32-c6_datasheet_en.pdf, proprietary-own (copyright notice, all rights reserved; reference only), opened 2026-11-27 (ledger): pin overview table, GPIO0 to GPIO6 = ADC1_CH0 to ADC1_CH6.

## Model

Pin list in `src/catalog/mcuCatalog.ts` (`xiaoC6Layout`). 14 castellated pads with the ids the board already had; D0-D2 carry ADC1 channels 0-2, D3 (GPIO21) is digital only, D4/D5 are I2C, D6/D7 are UART0 and D8/D9/D10 are SPI. User LED GPIO15.

The audit found nothing to correct on this board: the header order, the GPIO behind each pad, the ADC channels and the user LED already matched the pinout sheet and the chip datasheet. The board note now records the RF switch pins and the SDIO functions that are not on the header.

## Test cases

- `src/__tests__/xiaoPins.test.ts`: both pad columns in order, 14 pads and the unchanged ids, the ADC channels (D0-D2 = ADC1 0/1/2, no other pad analog), the user LED GPIO15, an I2C scan finding a DS3231 on D4/D5, Serial on the UART pads, 3V3 and 5V through the solver, and a saved project loading every pad without a note.

## Known limits

- The RF switch (GPIO14 level, GPIO3 enable) and the internal/external antenna are not modelled: Wi-Fi behaves the same whichever antenna would be selected.
- The SDIO interface on D3-D5 is not modelled; those pads are plain GPIO in the simulator.
- UNVERIFIED: the vendor page lists Wi-Fi 6, BLE 5.3 and 802.15.4; only Wi-Fi and BLE have a model in this simulator.
- Windows and macOS are unverified.

## Status

draft, reviewer: pending QA, date: 2026-11-27
