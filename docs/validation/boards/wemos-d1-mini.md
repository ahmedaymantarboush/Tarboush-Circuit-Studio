# Validation card: WEMOS D1 mini (board)

## Part

- Catalog kind: `wemos-d1-mini`
- Manufacturer and part number: WEMOS (LOLIN) D1 mini v3.1.0, ESP8266EX, 4 MB flash.
- Header source: schematic V3.0.0, header P1 (2 x 8).

## Accuracy label

`generic-model`

## Sources

- LOLIN D1 mini v3.1.0 page, https://docs.wemos.cc/en/latest/d1/d1_mini_3.1.0.html, proprietary-own, opened 2026-11-27 (ledger). Read: pin table (TX, RX, A0, D0 GPIO16, D1 GPIO5 SCL, D2 GPIO4 SDA, D3 GPIO0, D4 GPIO2 BUILTIN_LED, D5 GPIO14 SCK, D6 GPIO12 MISO, D7 GPIO13 MOSI, D8 GPIO15 SS, G, 5V, 3V3, RST), "11 digital IO", "1 analog input (3.2V max input)", versions V3.1.0, V3.0.0, V2.3.0, V2.2.0.
- WEMOS D1 mini schematic V3.0.0, https://docs.wemos.cc/en/latest/_static/files/sch_d1_mini_v3.0.0.pdf, proprietary-own, opened 2026-11-27 (ledger), rendered and read: header P1 pins 1 to 8 RST, A0, D0, D5, D6, D7, D8, 3V3; pins 16 to 9 TX, RX, D1, D2, D3, D4, GND, 5V.

## Model

Pin list in `src/catalog/mcuCatalog.ts` (`d1MiniLayout`). Before this card the board reused the NodeMCU layout, so it showed GPIO9, GPIO10, RSV and EN pins the D1 mini does not have, in the wrong order, and no 5V label. Now 16 pins: left RST, A0, D0, D5, D6, D7, D8, 3V3; right TX, RX, D1, D2, D3, D4, GND, 5V. Pin ids that exist on both boards are unchanged (GPIO16 and so on). The 5V pin keeps the id `VIN` (label 5V) so saved wires stay connected. The NodeMCU layout is untouched.

## Test cases

- `src/__tests__/nodemcuAdcDivider.test.ts` also covers the D1 mini divider (declared values, 527 at half travel, clip at 3.3 V).
- `src/__tests__/d1MiniPins.test.ts` (15 tests): both header columns in order, the GPIO number of each D pin, 11 digital IO plus A0, the four removed pins, bus pin types, the NodeMCU layout unchanged, analogRead(A0) (527 at half travel after the divider change; it was 505..518), I2C scan (DS3231 on GPIO4/GPIO5), Serial, PWM and digital output readback through the engine, the 3V3 and 5V supply through the solver, and the saved-project load note (English and Arabic) for the four removed pins. Before the change the six header and note tests failed; the analogRead, I2C, UART and PWM tests passed on the old layout and still pass.

## Known limits

- UNVERIFIED: the V3.1.0 schematic (its link serves an HTML page); the V3.0.0 schematic was used for the header order, and the V3.1.0 pin table matches it.
- UNVERIFIED: revisions V2.3.0 and V2.2.0 are listed on the vendor page but their pin tables were not opened, so they are not selectable.
- Modelled: A0 goes through R1 220k and R2 100k on the V3.0.0 schematic (rendered and read), so the ADC node sees 100/320 of the pin voltage against the ESP8266EX 0 to 1.0 V TOUT range (datasheet 4.9, https://www.espressif.com/sites/default/files/documentation/0a-esp8266ex_datasheet_en.pdf). Half of 3.3 V reads 527 and 3.3 V clips at 1023. The source is treated as ideal. UNVERIFIED: the V3.1.0 vendor page's stated A0 input range was not opened for this change.
- SPI: the Arduino runtime does not implement SPI.transfer on any board, so there is no SPI behaviour to compare before and after; the spi_* pin types are tested.
- The ESP-12F module's own pins (GPIO9, GPIO10 and the flash pins) are not on the header and are not modelled.
- Saved projects with wires on GPIO9, GPIO10, RSV or EN load with a visible note per wire in English and Arabic; wires are kept, not moved.
- Windows and macOS are unverified.

## Status

draft, reviewer: pending QA, date: 2026-11-27
