# Validation card: Raspberry Pi Pico W (board)

## Part

- Catalog kind: `rp2040-pico-w`
- Part: Raspberry Pi Pico W (Rev3 board), RP2040 with the CYW43439 wireless chip.
- Header source: Figure 2 of the Pico W datasheet, "The pinout of the Pico W Rev3 board".

## Accuracy label

`generic-model`

## Sources

- Raspberry Pi Pico W datasheet, https://datasheets.raspberrypi.com/picow/pico-w-datasheet.pdf, proprietary-own, opened 2026-11-27 (ledger). Read: Figure 2 (pins 1 to 40, GP numbers, default UART, I2C, SPI, ADC), section 2.1 (GPIO29, 25, 24, 23 used internally; WL_GPIO0 is the user LED, WL_GPIO1 the SMPS power save pin, WL_GPIO2 VBUS sense), the feature list (2 MB flash, 264 kB SRAM, 133 MHz, 802.11n, Bluetooth 5.2).

## Model

The catalog shares the Pico layout object. Figure 2 of the Pico W shows the same 40 pins in the same order as the Pico, so the header is identical. The user LED is on the wireless chip (WL_GPIO0), so it is not a header pin; the simulator's LED number 100 is its own.

## Test cases

- `src/__tests__/picoFamilyDatasheet.test.ts` (Pico W and Pico 2): 40 pins with the figure label at every physical pin, GPIO set (GPIO0 to 22 and 26 to 28 only), ADC0 to 2, default UART0, I2C0 and SPI0 roles, 3.3 V logic, card and ledger source. Pico W specifics: flash 2048 KB, SRAM 264 KB, 133 MHz, LED is WL_GPIO0 and not a header pin.

## Known limits

- UNVERIFIED: Figure 2 is an image, read from a page rendered at 110 dpi. Alternate functions beyond the defaults are not modelled (one type per pin).
- UNVERIFIED: the LED_BUILTIN value (100) is the simulator's own, not from the arduino-pico core.
- The wireless chip itself (Wi-Fi and Bluetooth behaviour) is not covered by this card, only the header and specs.
- SWD debug pads and test points are not modelled.
- Windows and macOS are unverified.

## Status

draft, reviewer: pending QA, date: 2026-11-27
