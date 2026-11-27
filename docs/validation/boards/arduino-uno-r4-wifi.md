# Validation card: Arduino UNO R4 WiFi (board)

## Part

- Catalog kind: `arduino-uno-r4-wifi`
- Part: Arduino UNO R4 WiFi (ABX00087), Renesas RA4M1 (Cortex-M4) at 48 MHz, 5 V logic, with an ESP32-S3 module (3.3 V) for Wi-Fi and Bluetooth.
- Header source: the ABX00087 datasheet connector tables and the full pinout drawing.

## Accuracy label

`generic-model`

## Sources

- ABX00087 datasheet, https://docs.arduino.cc/resources/datasheets/ABX00087-datasheet.pdf, proprietary-own, opened 2026-11-27 (ledger). Read: the RA4M1 runs at a fixed 5 V; section 12.1 JANALOG pins 1 to 14; section 12.2 JDIGITAL pins 1 to 18 (SCL, SDA, AREF, GND, D13 to D0); PWM marked on D3, D5, D6, D9, D10, D11; A4 and A5 are the main I2C bus.
- ABX00087 full pinout, https://docs.arduino.cc/resources/pinouts/ABX00087-full-pinout.pdf, CC-BY-SA-4.0 (page 1 footer grants CC BY SA 4.0), idea-reference-only, opened 2026-11-27 (ledger), page 1 rendered and read: the RA4M1 port of each pin, DAC on A0, SDA and SCL as D18 and D19 (P101, P100).
- ArduinoCore-renesas UNOWIFIR4 variant, https://raw.githubusercontent.com/arduino/ArduinoCore-renesas/main/variants/UNOWIFIR4/pins_arduino.h, MIT (repo LICENSE read), idea-reference-only, opened 2026-11-27 (ledger). Read: A0 to A5 = 14 to 19, DAC = A0.
- ArduinoCore-renesas analog.cpp, https://raw.githubusercontent.com/arduino/ArduinoCore-renesas/main/cores/arduino/analog.cpp, MIT, idea-reference-only, opened 2026-11-27 (ledger). Read: the requested analogRead resolution starts at 10 bits.

## Model

The Uno R4 WiFi already used the Uno header. Checked against the two Arduino documents it matches pin for pin: JANALOG IOREF, RESET, 3V3, 5V, GND, GND2, VIN, A0 to A5 (BOOT has no pin); JDIGITAL AREF, GND, D13 to D0. SCL and SDA on the digital header carry the nets of A5 and A4, so there is one pin per net (as for the Uno). Three things changed:
- The JDIGITAL GND pin (id `GND3`, joined to GND by the solver) is now present. It was missing.
- The pins no longer carry ATmega port names (`avrPort`, `avrBit`). They were wrong for an RA4M1 (for example A4 is P101, not PC4). Nothing read them on an arm-cortex-m board; the ports are listed in the test file and here instead.
- analogRead starts at 10 bits, as the core does. It started at 12 bits (full scale 4095, mid about 2048). `analogReadResolution(12)` still gives 12 bits.
- RA4M1 ports: A0 P014, A1 P000, A2 P001, A3 P002, A4 P101, A5 P100; D0 P301, D1 P302, D2 P104, D3 P105, D4 P106, D5 P107, D6 P111, D7 P112, D8 P304, D9 P303, D10 P103, D11 P411, D12 P410, D13 P102.
- Roles: I2C on A4 and A5; UART on D0 and D1; SPI on D10 to D13; PWM on D3, D5, D6, D9 (D10 and D11 also have PWM but keep their SPI types); LED_BUILTIN D13; 5 V.

## Test cases

- `src/__tests__/unoR4WifiPins.test.ts`: both header columns in order, ground types, Arduino numbers and analog indices, no AVR port fields, pin roles, 10-bit analogRead (5 V reads 1023, a mid pot about 512), `analogReadResolution(12)`, I2C scan on A4 and A5, Serial, analogWrite on D3, and this card and its ledger entries.
- `src/__tests__/unoDatasheet.test.ts` (one list changed: the R4 now has GND3) and `src/__tests__/r4RadioFlags.test.ts` (unchanged).

## Known limits

- UNVERIFIED: the DAC on A0 (analogWrite(A0)), the OPAMP on A1 to A3, the Qwiic connector (Wire1), the ESP32-S3 header and the LED matrix are not modelled.
- UNVERIFIED: analogWrite on a pin without a timer. The core's PwmOut fails there and the pin is unchanged; the simulator treats every pin as PWM on this board.
- The datasheet marks D10 and D11 as PWM; the catalog gives them the SPI types (the same choice as the Uno).
- Binary firmware runs on the generic Thumb subset, not an RA4M1 model.
- Saved projects keep every pin id; only `GND3` is new.
- Windows and macOS are unverified.

## Status

draft, reviewer: pending QA, date: 2026-11-27
