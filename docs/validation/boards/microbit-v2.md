# Validation card: BBC micro:bit V2 and V1 (board)

## Part

- Catalog kind: `microbit-v2` (nRF52833). The same card covers `microbit-v1` (nRF51822, the 1.5 revision).
- Pin source: the micro:bit "Edge connector and pinout" page, pins and signals tables (the V2 and V1 tabs).

## Accuracy label

`generic-model`

## Sources

- micro:bit Edge connector and pinout, https://tech.microbit.org/hardware/edgeconnector/, CC-BY-NC-SA-4.0 (stricter reading, ledger corrected from proprietary-own), idea-reference-only, opened 2026-11-26 and 2026-11-27 (ledger). Read: both pins-and-signals tables (the page shows them under V2 and V1 tabs, V2 first), the V2 note about pin 9 and NFC, and the note that PWM can be active on only 3 pins at once.
- micro:bit MicroPython pin documentation, https://microbit-micropython.readthedocs.io/en/latest/pin.html, MIT (licence of the bbcmicrobit/micropython repo the docs are built from; the page itself shows none), idea-reference-only, opened 2026-11-27 (ledger). Read: the pin type table, read_analog, write_analog, pull defaults.
- micro:bit 1.5 revision, https://tech.microbit.org/hardware/1-5-revision/, CC-BY-NC-SA-4.0 (same dev-docs site, stricter reading), idea-reference-only, opened 2026-11-26 (ledger). Read: nRF51822 (Cortex-M0, 256 KB flash, 16 KB RAM, 16 MHz) and the combined accelerometer and magnetometer.

## Model

Pin lists in `src/catalog/mcuCatalog.ts` (`microbitLayout`). Pins are named by micro:bit number (P0 to P16, P19, P20) plus 3V and GND, with the nRF pin, LED-matrix column, button and NFC notes taken from the tables. Before this card `microbit-v2` was drawn with the Arduino Nano header, which was wrong. The two boards are separate kinds because their MCU, clock and memory differ, which the revision selector does not carry.

## Test cases

- `src/__tests__/microbitAdc.test.ts` (both boards): the six analog pins (P0 to P4, P10) carry an ADC channel; analogRead reads a pot as 10 bit (about 512 at half, near 1023 at the top); MicroPython `pin0.read_analog()` gives 0 to 1023, `read_digital()` and `write_digital()` work, `machine.ADC(Pin(0)).read_u16()` still works.
- `src/__tests__/microbitBoard.test.ts`: pin set, nRF pin per pin for both boards, SPI and I2C and analog pins, LED-matrix columns per board, buttons, 3V and GND, the P9 difference, V1 CPU numbers.

## Known limits

- The Arduino analogRead scale is 10 bit by default (the sandeepmistry arduino-nRF5 core sets `readResolution = 10` in wiring_analog_nRF52.c and wiring_analog_nRF51.c, line 54, opened 2026-11-27: https://raw.githubusercontent.com/sandeepmistry/arduino-nRF5/master/cores/nRF5/wiring_analog_nRF52.c). That core's README lists both the BBC micro:bit and the BBC micro:bit v2 as supported boards (https://raw.githubusercontent.com/sandeepmistry/arduino-nRF5/master/README.md, opened 2026-11-27). Whether a given user's Arduino setup uses that core instead of another micro:bit package stays UNVERIFIED, and the default can be changed in a sketch with analogReadResolution().
- MicroPython `from microbit import *` is only modelled for the pin objects pin0 to pin16, pin19 and pin20 with `read_analog`, `read_digital`, `write_digital` and `write_analog`, plus `sleep(ms)` and `running_time()`. Bad calls are refused with a Sim notice and the pin is left unchanged: wrong argument count, `write_digital` with anything but 0, 1, True or False, `write_analog` with a non-number, a non-finite number or a value outside 0 to 1023 (an integer or a float in range is accepted, on every pin, as the MicroPython docs say for MicroBitDigitalPin), `read_analog` on a digital-only pin (analog pins are pin0 to pin4 and pin10, MicroBitAnalogDigitalPin), and any pin number the board lacks. `read_digital` and `read_analog` put the pin in input mode first. `is_touched`, pull and pulse methods are refused as not modelled. Display, buttons and the rest of the micro:bit module are not modelled. Checked against the micro:bit MicroPython pin docs (opened 2026-11-27, https://microbit-micropython.readthedocs.io/en/latest/pin.html): `read_analog()` returns an integer 0 (0 V) to 1023 (3.3 V); `write_analog(value)` takes an integer or float 0 to 1023; the pin type table (pins 0 to 2 touch, 3, 4 and 10 analog); read_digital defaults to pull-down. UNVERIFIED: what a real micro:bit does on the refused calls (the docs do not say; the notice says only that the simulator refused it).

- The page labels its two tables with V2 and V1 tabs; the V1 table lists only P0.xx pins (nRF51 has port 0 only), and every V1 pin matches the map in `src/__tests__/microbitBoard.test.ts`.
- Not modelled: the page's note that the DAL PWM driver allows PWM on only 3 pins at once. The simulator does not limit the number of PWM pins.
- UNVERIFIED: the physical order of the strips; the pins are drawn in number order.
- UNVERIFIED: V2 CPU, clock and memory (64 MHz, 512 KB, 128 KB) are the catalog's existing values; no page opened for this card shows them.
- Not modelled: the on-board LED matrix, buttons, sensors, microphone, speaker, radio and the separate interface chip. The big rings P0, P1, P2, 3V and GND are single pins here.
- Windows and macOS are unverified.

## Status

draft, reviewer: pending QA, date: 2026-11-27
