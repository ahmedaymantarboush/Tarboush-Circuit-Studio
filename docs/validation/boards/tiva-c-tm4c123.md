# Validation card: TI Tiva-C LaunchPad (TM4C123GXL, board)

## Part

- Catalog kind: `tiva-c-tm4c123`
- Part: TI EK-TM4C123GXL Tiva C Series TM4C123G LaunchPad, TM4C123GH6PM Cortex-M4F at 80 MHz, 256 KB flash, 32 KB SRAM, 3.3 V logic.
- Header source: the LaunchPad user's manual SPMU296, Tables 2-3 to 2-6 (J1 to J4).

## Accuracy label

`generic-model`

## Sources

- SPMU296, https://www.ti.com/lit/ug/spmu296/spmu296.pdf, TI proprietary: the document's Important Notice allows use only for developing with TI products and prohibits other reproduction, so reference only (ledger). Read: Tables 2-2 (switches and RGB LED), 2-3 to 2-6 (J1 to J4 with port pin, AIN function and on-board function), the bill of materials (R9, R10 are 0 ohm parts) and the schematic page (PD0-R9-PB6, PD1-R10-PB7).
- TM4C123GH6PM datasheet, https://www.ti.com/lit/ds/symlink/tm4c123gh6pm.pdf, same TI notice, reference only, opened 2026-11-27 (ledger). Read: section 10.1 and 24.13.1, "All GPIO signals are 5-V tolerant when configured as inputs except for PD4, PD5, PB0 and PB1, which are limited to 3.6 V".
- Energia tivac-core pins_energia.h (existing ledger entry) for the sketch pin numbers.

## Model

`tivaLayout` in `src/catalog/mcuCatalog.ts`. The audit against SPMU296 found the header table correct: all 40 pins in the J1, J3 (left) and J2, J4 (right) order, every port pin, every AIN number, the UART1, SSI0, I2C0 and I2C1 types, the RGB LED (PF1 red, PF2 blue, PF3 green), SW1 on PF4 and SW2 on PF0, and the R9 and R10 links. One defect was found and fixed:
- 5 V tolerance. The board was marked 5 V tolerant for every pin ("5V tol"), with the note "flags unverified". The datasheet says PB0 and PB1 (J1.3, J1.4) are limited to 3.6 V. Now every GPIO pin carries `fiveVoltTolerant` (true, false for PB0 and PB1) and the board default is false, so 5 V on PB0 or PB1 raises the existing "5V on a 3.3V pin" warning and the other GPIOs do not. No pin id changed.

## Test cases

- `src/__tests__/tivaCard.test.ts` (new): PB0 and PB1 not tolerant (red on the old catalog), all other GPIOs tolerant, board default false, supply pin types, R9 and R10 links, this card and its two ledger entries.
- `src/__tests__/tivaPins.test.ts` and `tivaEnergiaNames.test.ts` (existing) keep pinning the header order, AIN numbers, types and Energia numbers.

## Known limits

- UNVERIFIED: the AINx analog mode is not 5 V tolerant (datasheet section 23). The simulator does not know a pin's mode, so it only applies the digital rule.
- The RESET pin is left without a tolerance flag (no datasheet statement read for it).
- SPMU296 Table 2-5 prints Tiva pin 92 for PD1; Table 2-4 and the datasheet say 62. Not used by the catalog.
- Removing R9 and R10 is not modelled. PWM pins are not typed as PWM. USB, the debug interface and the other on-board parts are not modelled.
- Windows and macOS are unverified.

## Status

draft, reviewer: pending QA, date: 2026-11-27
