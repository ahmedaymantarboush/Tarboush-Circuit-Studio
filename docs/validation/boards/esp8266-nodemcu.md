# Validation card: NodeMCU DevKit v1.0 (ESP-12E) (board)

## Part

- Catalog kind: `esp8266-nodemcu`
- Part: NodeMCU DevKit v1.0 with the ESP-12 module (ESP8266), the NODE MCU TEAM schematic. The cover page reads ver 1.0 25/01/2015; the title blocks on pages 5 and 7 (the pages used for the header and the divider) read ver 0.9 20/11/2014.
- Header source: schematic page 5, "IO CONN", headers J1 and J2 (THT_Male_P_1x15 each).

## Accuracy label

`generic-model`

## Sources

- NodeMCU DevKit v1.0 schematic, https://github.com/nodemcu/nodemcu-devkit-v1.0/raw/master/NODEMCU_DEVKIT_V1.0.PDF, MIT (the vendor repo's LICENSE, Copyright (c) 2014 NODE MCU TEAM, https://raw.githubusercontent.com/nodemcu/nodemcu-devkit-v1.0/master/LICENSE, opened 2026-11-27), opened 2026-11-27 (ledger; referenced for names and connections, not copied), page 5 rendered and read as an image. J1 pins 1 to 15: A0 (ADC_EX), ADC, RESV, GPIO10 (SD_D3, D12), GPIO9 (SD_D2, D11), SPI_INT (SD_D1), SPI_MOSI (SD_CMD), SPI_MISO (SD_D0), SPI_CLK (SD_CLK), GND, VDD3V3, EN, nRST, GND, VDD5V. J2 pins 1 to 15: D0 GPIO16, D1 GPIO5, D2 GPIO4, D3 GPIO0, D4 GPIO2 (TXD1), VDD3V3, GND, D5 GPIO14 (HSPICLK), D6 GPIO12 (HSPIQ), D7 GPIO13 (RXD2, HSPID), D8 GPIO15 (TXD2, HSPICS), D9 RXD0 (GPIO3), D10 TXD0 (GPIO1), GND, VDD3V3. Page 2 (ESP-12 core pin names and the boot notes), page 7 (ADC divider).

## Model

Left column is J1 and right column is J2, each in pin order, 30 pins. Before this card the board had 20 pins (9 left, 11 right) in a different order, with no SD_D1, SD_CMD, SD_D0, SD_CLK or ADC pins, one 3V3 and no extra grounds. Ids kept: A0, RSV, GND, GPIO10, GPIO9, EN, RST, 3V3, VIN, GPIO16 to GPIO1, so saved wires stay connected. New ids: ADC, SD1, CMD, SD0, CLK, GND2, GND3, GND4, 3V3_2, 3V3_3. The four flash pins and the raw ADC pin are passive. The LED stays on GPIO2.

## Test cases

- `src/__tests__/nodemcuPins.test.ts`: J1 and J2 order, 30 pins with the old ids kept, the D labels, GPIO numbers, bus pin types, passive pins, supplies and four grounds, the LED, and a before-and-after guard: analogRead(A0), I2C scan (DS3231 on GPIO4 and GPIO5), Serial, analogWrite and digitalWrite, the 3V3 pins and VIN through the solver with every GND pin as return, and this card and its ledger source.
- `src/__tests__/d1MiniPins.test.ts` (existing, unchanged): the NodeMCU still has GPIO9, GPIO10, RSV and EN.

## Known limits

- UNVERIFIED: the schematic does not print GPIO numbers for SD_D1, SD_CMD, SD_D0, SD_CLK (it shows SPI_INT, SPI_MOSI, SPI_MISO, SPI_CLK), so those four pins are passive, not gpio.
- UNVERIFIED: which edge of a real board J1 and J2 sit on, and the USB end. The schematic is not a board drawing.
- Not modelled: the A0 header pin goes through a divider (R13 220k to the ADC pin, R14 100k to ground, page 7), so the real header A0 reads 100/320 of its voltage; the catalog A0 pin still goes straight to the ADC and the raw ADC header pin is passive. The existing analogRead tests keep their behaviour.
- Not modelled: the USB-UART bridge, auto-program circuit, reset and flash keys, power regulator (page 3, 4, 6).
- The schematic is the vendor design from 2015. Clone boards (Amica, Lolin V3, CH340 variants) differ and are not covered.
- Windows and macOS are unverified.

## Status

draft, reviewer: pending QA, date: 2026-11-27
