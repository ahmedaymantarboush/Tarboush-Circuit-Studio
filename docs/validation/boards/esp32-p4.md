# Validation card: ESP32-P4-Function-EV-Board (board)

## Part

- Catalog kind: `esp32-p4`
- Manufacturer and part number: Espressif ESP32-P4-Function-EV-Board, versions v1.5.2 (default) and v1.4.
- Header source: the user guides' Header Block table J1 (40 pins).

## Accuracy label

`generic-model`

## Sources

- ESP32-P4-Function-EV-Board user guide v1.5.2, https://docs.espressif.com/projects/esp-dev-kits/en/latest/esp32p4/esp32-p4-function-ev-board/user_guide.html, proprietary-own, opened 2026-11-26 (ledger). Read: J1 table, the notes on GPIO0, GPIO1 and GPIO45, Hardware Revision Details.
- ESP32-P4-Function-EV-Board user guide v1.4, https://docs.espressif.com/projects/esp-dev-kits/en/latest/esp32p4/esp32-p4-function-ev-board/user_guide_v1.4.html, proprietary-own, opened 2026-11-26 (ledger). Read: J1 table (pins 27 and 28 are GPIO24 and GPIO25).

## Model

Pin list in `src/catalog/mcuCatalog.ts` (`p4HeaderPins`), revisions in `P4_REVISIONS`. Before this card the catalog board used the ESP32-S3 DevKitC-1 header, which was wrong for this board. The engine runs the firmware on the catalog's RISC-V core entry; this card covers the pinout.

## Test cases

- `src/__tests__/p4Board.test.ts`: all 40 header positions in guide order for v1.5.2 and v1.4, unique pin ids, UART0 on GPIO37 and GPIO38, notes on GPIO0, 1, 45, the two revisions with English and Arabic labels, unknown revision gives the default.

## Known limits

- UNVERIFIED: which column each header number is drawn in. The guides give the numbering only; odd numbers are placed left and even right, as on a standard 2x20 header.
- UNVERIFIED: ADC channels, other pin functions and the board's on-board parts (audio codec, Ethernet PHY, MIPI, SD slot, ESP32-C6 module) are not modelled; the pins show GPIO numbers only.
- Not modelled: the v1.5.2 changes of the debug USB port (USB Serial/JTAG replaces the USB-to-UART port) and the added USB OTG breakout.
- GPIO0, GPIO1 and GPIO45 are no-connection by default on the board; the catalog lists them with a note about the resistor move.
- Windows and macOS are unverified.

## Status

draft, reviewer: pending QA, date: 2026-11-26
