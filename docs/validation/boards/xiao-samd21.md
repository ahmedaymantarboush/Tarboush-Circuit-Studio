# Validation card: Seeed Studio XIAO SAMD21 (board)

## Part

- Catalog kind: `xiao-samd21`
- Manufacturer and part number: Seeed Studio XIAO SAMD21 (the first XIAO, formerly Seeeduino XIAO), ATSAMD21G18A (ARM Cortex-M0+), 48 MHz, 256 KB flash, 32 KB SRAM, in the 21 x 17.8 mm XIAO form with 14 castellated pads.
- Header source: the Seeed wiki pin map for the pad order, the port line of every pad and the PWM count, and the Seeed-Studio ArduinoCore-samd variant `XIAO_m0` for the Arduino pin numbers, the ADC channels, the I2C/UART/SPI pads and the three on-board LEDs.

## Accuracy label

`generic-model`

## Sources

- Seeed Studio XIAO SAMD21 wiki page, https://wiki.seeedstudio.com/Seeeduino-XIAO/, CC-BY-SA-4.0 (the Seeed wiki licence page https://wiki.seeedstudio.com/License/ states the wiki content is CC BY-SA 4.0; reference only, nothing copied), opened 2026-11-27 (ledger), read as text: the pad order (left D0-D6, right 5V, GND, 3V3, D10, D9, D8, D7), the port line of each pad (D0 PA02, D1 PA04, D2 PA10, D3 PA11, D4 PA08, D5 PA09, D6 PB08, D7 PB09, D8 PA07, D9 PA05, D10 PA06), the function column (D0 A0/DAC with no hardware PWM, D4/D5 SDA/SCL, D6/D7 TX/RX, D8/D9/D10 SCK/MISO/MOSI), the LED rows (D11 PA19 TX_LED, D12 PA18 RX_LED, D13 PA17 USER_LED, all active low, POWER_LED not a GPIO), 5V = VBUS and 3V3 = regulator output, 11 analog inputs, 10 PWM pads (D1-D10), one DAC on D0, 48 MHz, 256 KB flash, 32 KB SRAM.
- Seeed-Studio ArduinoCore-samd `variants/XIAO_m0/variant.h` and `variant.cpp`, https://raw.githubusercontent.com/Seeed-Studio/ArduinoCore-samd/master/variants/XIAO_m0/variant.cpp, LGPL-2.1 (file header; the repository has no top-level LICENSE file and GitHub reports no licence), idea-reference-only, opened 2026-11-27 (ledger). Read for: PINS_COUNT 17, NUM_ANALOG_INPUTS 11, NUM_ANALOG_OUTPUTS 1, PIN_A0 0 to PIN_A10 10, PIN_DAC0 0, ADC_RESOLUTION 12, PIN_WIRE_SDA 4 / SCL 5 (SERCOM2), PIN_SPI_MISO 9 / SCK 8 / MOSI 10 (SERCOM0), PIN_SERIAL1_TX 6 / RX 7 (SERCOM4), LED_BUILTIN 13 with PIN_LED2 12 and PIN_LED3 11, and the `g_APinDescription` table with each pad's port, ADC channel and PWM channel (D0 has `NOT_ON_PWM` and `NOT_ON_TIMER`). Nothing is copied into the repo.
- Seeed-Studio ArduinoCore-samd `cores/arduino/wiring_analog.c`, https://raw.githubusercontent.com/Seeed-Studio/ArduinoCore-samd/master/cores/arduino/wiring_analog.c, LGPL-2.1 (file header), idea-reference-only, opened 2026-11-27 (ledger). Read for `static int _readResolution = 10` (10-bit reads by default from a 12-bit ADC) and for the absence of the Arduino core's `if (ulPin < A0) ulPin += A0;` remap: the fork indexes the pin table by the Arduino pin number.
- Microchip SAM D21/DA1 family datasheet DS40001882H, https://ww1.microchip.com/downloads/aemDocuments/documents/MCU32/ProductDocuments/DataSheets/SAM-D21-DA1-Family-Data-Sheet-DS40001882H.pdf, proprietary-own (last page: "© 2018, Microchip Technology Incorporated ... All Rights Reserved"; reference only), opened 2026-11-27 (ledger, already recorded for the Arduino Zero card). Read: Arm Cortex-M0+ at up to 48 MHz, up to 256 KB flash and 32 KB SRAM, one 12-bit 350 ksps ADC, one 10-bit 350 ksps DAC.

## Model

Left column: D0 to D6. Right column: 5V, GND, 3V3, then D10, D9, D8, D7. 14 pads in all, as on the board. D0 to D10 are Arduino pins 0 to 10 and A0 to A10 are the same numbers, so `analogRead(0)` and `analogRead(A0)` both read the D0 pad; each pad carries its ADC channel (D0 channel 0, D1 channel 4, D2 channel 18, D3 channel 19, D4 channel 16, D5 channel 17, D6 channel 2, D7 channel 3, D8 channel 7, D9 channel 5, D10 channel 6), so `analogRead(1)` is the D1 pad on channel 4, not channel 1. D0 is also the 10-bit DAC pad, so it is one pin labelled `D0/A0/DAC` rather than a second pad, and it is the only pad with no PWM channel: the 10 PWM pads are D1 to D10 and their tilde lives in the label, because a catalog pin has one type and D4/D5, D6/D7 and D8/D9/D10 are typed as the I2C, UART and SPI pads they also are. D4 and D5 are the only I2C pads, D6 and D7 the UART, D8, D9 and D10 the SPI pads. The 5V pad is VBUS (USB power in or out), not a regulator input, and 3V3 is the regulator output. The board is 3.3 V and no pad is 5 V tolerant.

The on-board LEDs are not pads. LED_BUILTIN is Arduino pin 13 on PA17 (the user LED), with the TX and RX LEDs on pins 11 and 12 (PA19 and PA18); all three are active low. The catalog models the user LED as an internal LED on pin 13 so a sketch can drive `LED_BUILTIN` without a pad existing for it, and marks the board `builtInLedActiveLow`.

Analog reads follow the Seeed SAMD core: 10 bits by default and `analogReadResolution(12)` for the ADC's full 12 bits. The XIAO SAMD21 is deliberately not on the simulator's SAM branch (the one the Due and the Zero use): that branch treats a number below A0 as an analog channel, which is right on a board whose A0 is pin 14 or 54 and wrong here, where A0 is pin 0 and the channel belongs to the pad. The 10-bit default is set for this board on its own line, from the Seeed core's `_readResolution`.

Judgment calls recorded here:
- The wiki's function column calls D13 "SCL1" (PA17). The Seeed core's variant defines one Wire interface only, SERCOM2 on D4/D5, and its variant table puts PA17 on TCC2 as the user LED; there is no `Wire1` and no SCL1 pin in the core, so D13 is modelled as the user LED and not as a second I2C bus. Same class of documentation conflict as the Zero's D8/D9 "SDA2/SCL2" labels.
- The wiki page also documents the newer XIAO SAMD21 Plus (16 extra back-side pads, RGB LED on PA27, battery management). This card covers the original 14-pad board only; the Plus pads are not modelled.
- D0 is labelled with both its analog and its DAC role in one pin, as the Zero's A0 is.

## Test cases

- `src/__tests__/xiaoSamd21Datasheet.test.ts`: the two pad columns in board order; D0-D10 on Arduino pins 0-10 with the ADC channel table above and the DAC label on D0; I2C on D4/D5 only, UART on D6/D7, SPI on D8/D9/D10; the 10 PWM pads D1-D10 with D0 the only pad without a tilde and typed analog; 14 pads with unique ids, offsets and pin numbers; 3.3 V with no 5 V-tolerant pad and the default set; the 5V pad as VBUS; 48 MHz, 256 KB, 32 KB, LED_BUILTIN on pin 13, active low, reading back what it is driven with; `analogRead(0)` on the D0 pad and `analogRead(1)` on the D1 pad at 10 bits, and `analogReadResolution(12)` giving 12 bits; the card and ledger URLs and licences.
- Mutation-checked: putting the board back on the SAM branch makes the `analogRead(1)` case fail (it would look for channel 1 and find nothing), dropping the 10-bit default makes the two default-width cases fail, and moving a pad to another ADC channel or another type fails its case.
- The other boards' cards and the XIAO ESP32/RP2040 entries are unchanged; the full gate runs them all.

## Known limits

- UNVERIFIED: the SWD pads (PA30/PA31), the reset pads, the battery pads on the underside of the Plus, the three on-board LEDs' exact series resistors and the Type-C power path are not modelled.
- The SAMD21 is not emulated; this card covers the board wiring, pad names, ADC channels and the analogRead mapping only. The DAC, the SERCOM pin mux and the 12-bit write resolution are not modelled electrically.
- The XIAO SAMD21 Plus is out of scope (see the judgment calls).
- Windows and macOS are unverified.

## Status

draft, reviewer: pending QA, date: 2026-11-27

## Sketch names

The sketch names are the Arduino pin numbers from the board's own core variant file: SS 4, MOSI 10, MISO 9, SCK 8, SDA 4, SCL 5, LED_BUILTIN 13 (Seeed variants/XIAO_m0/variant.h). SS and SDA are both 4 in the core. Pinned by src/__tests__/coreSketchNames.test.ts.
