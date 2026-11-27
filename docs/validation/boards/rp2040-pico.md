# Validation card: Raspberry Pi Pico (board)

## Part

- Catalog kind: `rp2040-pico`
- Part: Raspberry Pi Pico (Rev3 board), RP2040.
- Header source: Figure 2 and section 2.1 of the Raspberry Pi Pico datasheet.

## Accuracy label

`generic-model`

## Sources

- Raspberry Pi Pico datasheet, https://datasheets.raspberrypi.com/pico/pico-datasheet.pdf, proprietary-own, opened 2026-11-27 (ledger entry added with this card). Read: Figure 2 (pins 1 to 40 with GP numbers and default UART, I2C, SPI and ADC functions), section 2.1 (VBUS 40, VSYS 39, 3V3_EN 37, 3V3 36, ADC_VREF 35, AGND 33, RUN 30; GPIO23, 24, 25 and 29 are used on the board).

## Model

Left edge, pins 1 to 20: GP0, GP1, GND, GP2, GP3, GP4, GP5, GND, GP6 to GP9, GND, GP10 to GP13, GND, GP14, GP15. Right edge from the top, pins 40 down to 21: VBUS, VSYS, GND, 3V3_EN, 3V3, ADC_VREF, GP28, AGND, GP27, GP26, RUN, GP22, GND, GP21, GP20, GP19, GP18, GND, GP17, GP16. GP26 to GP28 are ADC0 to ADC2. Defaults modelled: UART0 on GP0/GP1, I2C0 on GP4/GP5, SPI0 on GP16 (RX), GP17 (CSn), GP18 (SCK), GP19 (TX). The LED is GPIO25 and is not on the header. The catalog already matched the figure; this card adds the test that pins it.

## Test cases

- `src/__tests__/picoDatasheet.test.ts`: 40 pins and unique ids, offsets and gpio numbers, every physical pin 1 to 40 against a table copied from Figure 2, the missing on-board GPIOs, power and control types, ADC channels, default UART, I2C and SPI types, voltage, this card and its ledger URL.

## Known limits

- UNVERIFIED: Figure 2 is an image; it was read from a rendered page at 130 dpi. The text of section 2.1 confirms the seven non-GPIO pins and their numbers only.
- Each pin has one type, so the alternate functions in the figure (for example GP2 as I2C1 SDA or SPI0 SCK) are not modelled.
- Pico W and Pico 2 share the layout object in the catalog but have their own datasheets and are not covered by this card.
- The SWD debug pads and test points are not modelled.
- Windows and macOS are unverified.

## Status

draft, reviewer: pending QA, date: 2026-11-27
