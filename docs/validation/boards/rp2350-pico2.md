# Validation card: Raspberry Pi Pico 2 (board)

## Part

- Catalog kind: `rp2350-pico2`
- Part: Raspberry Pi Pico 2, RP2350A, 4 MB flash.
- Header source: Figure 2 of the Pico 2 datasheet, "The pinout of the Raspberry Pi Pico 2 board".

## Accuracy label

`generic-model`

## Sources

- Raspberry Pi Pico 2 datasheet, https://datasheets.raspberrypi.com/pico/pico-2-datasheet.pdf, proprietary-own, opened 2026-11-27 (ledger). Read: Figure 2 (pins 1 to 40, GP numbers, defaults, "LED (GP25)"), the feature list (Cortex-M33 or Hazard3 up to 150 MHz, 520 kB SRAM, 4 MB flash, 2 UART, 2 I2C, 2 SPI).

## Model

The catalog shares the Pico layout object. Figure 2 of the Pico 2 shows the same 40 pins in the same order as the Pico, so the header is identical. The LED is GP25, not on the header.

## Test cases

- `src/__tests__/picoFamilyDatasheet.test.ts` (Pico W and Pico 2): 40 pins with the figure label at every physical pin, GPIO set, ADC0 to 2, default UART0, I2C0 and SPI0 roles, 3.3 V logic, card and ledger source. Pico 2 specifics: flash 4096 KB, SRAM 520 KB, 150 MHz, LED on GP25, no Wi-Fi.

## Known limits

- UNVERIFIED: Figure 2 is an image, read from a page rendered at 110 dpi. Alternate functions beyond the defaults are not modelled.
- UNVERIFIED: the catalog lists the Cortex-M33 core. The datasheet says M33 or Hazard3 (RISC-V); the choice is not modelled.
- Hex firmware: there is no RP2350 emulator in this application (rp2040js emulates the RP2040 only), so this board uses the generic ARM/RISC-V hex runner and never the RP2040 runner. Covered by src/__tests__/rpHexRunnerSelect.test.ts.
- The RP2350 chip datasheet (the catalog datasheetUrl) was not opened for this card.
- SWD debug pads and test points are not modelled.
- Windows and macOS are unverified.

## Status

draft, reviewer: pending QA, date: 2026-11-27
