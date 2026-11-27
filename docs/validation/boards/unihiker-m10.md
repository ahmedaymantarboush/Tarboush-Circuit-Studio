# Validation card: DFRobot UNIHIKER M10 (board)

## Part

- Catalog kind: `unihiker-m10`
- Manufacturer and part number: DFRobot UNIHIKER M10, SKU DFR0706.
- Header source: the edge connector (micro:bit-compatible numbering), P0 to P16, P19, P20, 3V3 and GND.

## Accuracy label

`generic-model`

## Sources

- UNIHIKER M10 schematic (DFR0706), https://www.unihiker.com/wiki/HardwareReference/assets/UNIHIKER-M10-Schematic.pdf, proprietary-own, opened 2026-11-27 (ledger). Read: the edge connector page (pads P0 to P16, P19, P20; MISO/P14, MOSI/P15, SCK/P13, SDA/P20, SCL/P19, KA/P5, KB/P11, ADC/P0, ADC/P3, ADC/P4).
- PinPong library pages, proprietary-own, opened 2026-11-27 (ledger): analog input (12-bit ADC on P0, P1, P2, P3, P4, P10, P21, P22), https://www.unihiker.com/wiki/LanguageReference/PinPong_Library/DigitalIOAndAnlogIO/3_Analog_Input_ADC_/ ; PWM (10-bit; P0, P2, P3, P8, P9, P10, P16, P21, P22, P23; P8/P9 and P2/P10 are groups that cannot be mixed), .../4_Analog_Output_PWM_/ ; UART (P0 RX, P3 TX), .../Communication/1_Serial_Port_UART_/ ; SPI (SPI0 P1 SCK, P10 MISO, P2 MOSI; SPI1 P13 SCK, P14 MISO, P15 MOSI), .../Communication/3_SPI_Serial_Peripheral_Interface_/
- DFRobot wiki, https://wiki.dfrobot.com/dfr0706-en/ , opened 2026-11-27: edge pin numbers are micro:bit compatible, 19 independent I/O.

## Model

Pin list in `src/catalog/mcuCatalog.ts` (`unihikerLayout`). Before this card the catalog board used the Raspberry Pi 40-pin header (GPIO2, GPIO3 and so on), which the M10 does not have, and had no analog pins at all, so `analogRead` read 0 on every pin. Pin ids are `P<n>` and the sketch-visible number is the UNIHIKER pin number. The six edge ADC pins carry their number as the ADC channel. SPI and I2C pin types follow the schematic (SPI1 on P13/P14/P15, I2C on P19/P20); the PinPong SPI0 and UART pairs and the PWM pins are in each pin's note, because a pin has one type.

## Test cases

- `src/__tests__/unihikerBoard.test.ts` (8 tests): the pin set, `gpioNumber`, an exact per-pin table (type, ADC channel, note), types, ADC pins, notes (PWM, UART, SPI0, shared PWM groups, I2C, buttons), supply pins, and that the Raspberry Pi 5 header is unchanged.
- `src/__tests__/unihikerRegression.test.ts` (5 tests): analogRead, I2C scan, UART output and PWM readback through the engine, and the saved-project load note. Before the change: analogRead read 0 and the PWM readback read 0 (no analog pins), I2C and UART worked. After: analogRead of a half-way pot reads 2048 (12 bit), the PWM readback is about 2055, I2C and UART still work.

## Known limits

- UNVERIFIED: the physical order of the edge pads and which side each is drawn on; the pins are placed in micro:bit order.
- UNVERIFIED: the Gravity 3-pin ports (P21 to P23) and the on-board parts (L LED on P25, buttons, buzzer, IMU) are not on the header and are not modelled as board pins. The wiki says the edge connector on the back has no electrical connection; this card follows the schematic, which lists the pads.
- UNVERIFIED: the SPI pair on P1/P10/P2 (SPI0) is given in a note only; the pin type follows SPI1 from the schematic.
- A sketch that reads a pin the header does not have (analogRead(21), P22, the L LED on P25) gets 0 with no notice: those Gravity and onboard pins are not board pins here. Kept as a named limit.
- A Python sketch runs through the same engine as the other Cortex-A boards; the Linux side is not emulated.
- Saved projects with wires on the old Raspberry Pi header ids (GPIO2 and so on) load with a visible note per wire end in English and Arabic (the generic missing-pin diagnostic); wires are kept, not moved.
- Windows and macOS are unverified.

## Status

draft, reviewer: pending QA, date: 2026-11-27
