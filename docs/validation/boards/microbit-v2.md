# Validation card: BBC micro:bit V2 and V1 (board)

## Part

- Catalog kind: `microbit-v2` (nRF52833). The same card covers `microbit-v1` (nRF51822, the 1.5 revision).
- Pin source: the micro:bit "Edge connector and pinout" page, pins and signals tables (table 1 is V2, table 2 is V1).

## Accuracy label

`generic-model`

## Sources

- micro:bit Edge connector and pinout, https://tech.microbit.org/hardware/edgeconnector/, opened 2026-11-26 (ledger). Read: both pins-and-signals tables, the V2 note about pin 9 and NFC.
- micro:bit 1.5 revision, https://tech.microbit.org/hardware/1-5-revision/, opened 2026-11-26 (ledger). Read: nRF51822 (Cortex-M0, 256 KB flash, 16 KB RAM, 16 MHz) and the combined accelerometer and magnetometer.

## Model

Pin lists in `src/catalog/mcuCatalog.ts` (`microbitLayout`). Pins are named by micro:bit number (P0 to P16, P19, P20) plus 3V and GND, with the nRF pin, LED-matrix column, button and NFC notes taken from the tables. Before this card `microbit-v2` was drawn with the Arduino Nano header, which was wrong. The two boards are separate kinds because their MCU, clock and memory differ, which the revision selector does not carry.

## Test cases

- `src/__tests__/microbitBoard.test.ts`: pin set, nRF pin per pin for both boards, SPI and I2C and analog pins, LED-matrix columns per board, buttons, 3V and GND, the P9 difference, V1 CPU numbers.

## Known limits

- UNVERIFIED: the table order (first V2, second V1) is inferred from the pin names; only the nRF52833 has port 1.
- UNVERIFIED: the physical order of the strips; the pins are drawn in number order.
- UNVERIFIED: V2 CPU, clock and memory (64 MHz, 512 KB, 128 KB) are the catalog's existing values; no page opened for this card shows them.
- Not modelled: the on-board LED matrix, buttons, sensors, microphone, speaker, radio and the separate interface chip. The big rings P0, P1, P2, 3V and GND are single pins here.
- Windows and macOS are unverified.

## Status

draft, reviewer: pending QA, date: 2026-11-26
