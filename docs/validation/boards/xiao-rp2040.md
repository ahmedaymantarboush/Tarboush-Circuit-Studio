# Validation card: Seeed Studio XIAO RP2040 (board)

## Part

- Catalog kind: `xiao-rp2040`
- Manufacturer and part number: Seeed Studio XIAO RP2040, RP2040, 2 MB flash, 264 KB SRAM.
- Header source: Seeed pinout sheet (front) and the wiki pin table.

## Accuracy label

`generic-model`

## Sources

- Seeed Studio XIAO RP2040 getting started page, https://wiki.seeedstudio.com/XIAO-RP2040/, CC-BY-SA-4.0 (Seeed wiki licence page, https://wiki.seeedstudio.com/License/; reference only), opened 2026-11-27 (ledger). Read: the pin table (D0-D3 = GPIO26-GPIO29 = A0-A3, D4 GPIO6 I2C0 SDA, D5 GPIO7 I2C0 SCL, D6 GPIO0 UART TX, D7 GPIO1 UART RX, D8 GPIO2 SPI SCK, D9 GPIO4 MISO, D10 GPIO3 MOSI) and the LED table (USER_LED_R GPIO17, USER_LED_G GPIO16, USER_LED_B GPIO25, RGB_LED data GPIO12 on the Plus).
- Seeed Studio XIAO RP2040 pinout sheet (front), https://files.seeedstudio.com/wiki/XIAO-RP2040/img/XIAO_RP2040_front_pinout.png, CC-BY-SA-4.0 (Seeed wiki licence page, https://wiki.seeedstudio.com/License/; reference only), opened 2026-11-27 (ledger), read as an image: left D0 to D6 = GPIO26 27 28 29 6 7 0; right VBUS, GND, 3.3V-OUT, D10 D9 D8 D7 = GPIO3 4 2 1; D0-D3 marked A0-A3; RGB-R GPIO17, RGB-G GPIO16, RGB-B GPIO25, RGB LED data GPIO12, RUN reset, BOOT QSPI_CSN.
- Raspberry Pi RP2040 datasheet, https://datasheets.raspberrypi.com/rp2040/rp2040-datasheet.pdf, CC-BY-ND-4.0 (stated on page 2 of the datasheet; reference only), opened 2026-11-27 (ledger): GPIO26 to GPIO29 are ADC channels 0 to 3.

## Model

Pin list in `src/catalog/mcuCatalog.ts` (`xiaoRp2040Layout`). 14 castellated pads with the ids the board already had; D0-D3 carry ADC channels 0-3 on GPIO26-GPIO29, D4/D5 are I2C0, D6/D7 are UART0 and D8/D9/D10 are SPI0. `LED_BUILTIN` is GPIO25, the blue channel of the three-pin RGB LED (the other channels are GPIO17 and GPIO16); GPIO25 is not on the header, so the LED only reads back through `digitalRead`.

The audit found nothing to correct on this board: the header order, the GPIO behind each pad, the ADC channels and the LED pin already matched the pinout sheet and the RP2040 datasheet. The board note now records the RGB LED pins and the RUN/BOOT pads.

## Test cases

- `src/__tests__/xiaoPins.test.ts`: both pad columns in order, 14 pads and the unchanged ids, the ADC channels (D0-D3 = 0-3 on GPIO26-29), `LED_BUILTIN` = GPIO25 reading back the level it drives, an I2C scan finding a DS3231 on D4/D5, Serial on the UART pads, 3V3 and 5V through the solver, and a saved project loading every pad without a note.

## Known limits

- The RGB LED is modelled only through its blue channel (`LED_BUILTIN`, GPIO25); the red and green channels (GPIO17, GPIO16) and the addressable RGB LED on GPIO12 are not on the header and are not modelled.
- UNVERIFIED: the RUN and BOOT pads (BOOT is the QSPI chip select) are not modelled.
- Windows and macOS are unverified.

## Status

draft, reviewer: pending QA, date: 2026-11-27
