# Validation card: STM32 Nucleo-64 F446RE (board)

## Part

- Catalog kind: `nucleo-f446re`
- Part: ST NUCLEO-F446RE (MB1136 family, UM1724).
- Header source: ARDUINO connectors CN5, CN6, CN8, CN9 (Table 19) and the ST morpho connectors CN7 and CN10 (Table 29) of UM1724 Rev 17.

## Accuracy label

`generic-model`

## Sources

- ST UM1724 STM32 Nucleo-64 boards user manual, Rev 17, https://www.st.com/resource/en/user_manual/um1724-stm32-nucleo64-boards-mb1136-stmicroelectronics.pdf, proprietary-own, opened 2026-11-27 (ledger). Read: Table 29 (CN7 and CN10, positions 1 to 38, names only) and its notes 1 to 4.

## Model

Pin ids are the STM32 port pins (PA5). ARDUINO names stay in `arduinoName`. The morpho connectors are modelled from Table 29: every named position is on a catalog pin and each pin lists its positions in `morphoPos` (for example PA0 is CN7-28). A signal on a morpho position and on an ARDUINO connector is one net, so it stays one pin. Morpho-only port pins are typed `gpio` (the table gives names only, no peripheral). PB11 is not present (CN10 pin 18 is "-"). CN7 pins 36 and 38 follow the shipped solder bridge state (PC1, PC0). Old pin ids are unchanged, so saved projects load as before.

## Test cases

- `src/__tests__/nucleoMorpho.test.ts`: every position of Table 29 on the right pin, no pin claims a position the table does not list, exact set of port pins, gpio numbering (A 0, B 16, C 32, D 48, H 80) and uniqueness, types, SWD and BOOT0 notes, saved-project ids.
- `src/__tests__/nucleoPins.test.ts` (existing): Arduino map, analogRead, I2C scan, digital write.

## Known limits

- UNVERIFIED: AGND, VDD, VBAT, E5V, U5V and BOOT0 are passive pins named from the table; no voltage, tie or jumper behaviour is modelled or claimed.
- UNVERIFIED: alternate functions of morpho-only pins (the table lists names only), so no UART, SPI, I2C or ADC type is set on them.
- PA13 and PA14 are shared with the on-board ST-LINK SWD (table note 3).
- The board graphic lists morpho-only pins after the ARDUINO pins, not at their physical positions.
- Windows and macOS are unverified.

## Status

draft, reviewer: pending QA, date: 2026-11-27
