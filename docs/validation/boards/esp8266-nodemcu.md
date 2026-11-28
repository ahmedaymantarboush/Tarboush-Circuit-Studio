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
- `src/__tests__/nodemcuAdcDivider.test.ts`: the declared divider, clipping at 3.3 V, 527 at half travel, 264 at a quarter, the D1 mini unchanged, the GPIO15 note. The A0 expectations in nodemcuPins.test.ts and analogRead.test.ts changed from 505..518 to 527.
- `src/__tests__/d1MiniPins.test.ts` (existing, unchanged): the NodeMCU still has GPIO9, GPIO10, RSV and EN.
- Flash-line pins: GPIO9 and GPIO10 (SD2 and SD3 on the header) are the SDIO_DATA_2 and SDIO_DATA_3 lines, which Tables 4-1 and 4-2 of the ESP8266EX datasheet (https://www.espressif.com/sites/default/files/documentation/0a-esp8266ex_datasheet_en.pdf, ledger) also give as SPIHD and SPIWP; GPIO6 to GPIO11 are the SDIO/SPI group. That the module's flash chip sits on these lines is UNVERIFIED in this repo (the datasheet does not say it), so the catalog notes say 'UNVERIFIED' and warn not to use them as plain I/O. GPIO16 is pin 8 (XPD_DCDC) in Table 2-1 and is the deep-sleep wake-up pin; the ESP8266 Arduino core reference (https://arduino-esp8266.readthedocs.io/en/latest/reference.html, ledger) says interrupts work on any GPIO except GPIO16 and software PWM works on pins 0 to 16; GPIO0, GPIO2 and MTDO (GPIO15) select the boot mode (note under Table 2-1). Pin ids unchanged. The D1 mini exposes none of GPIO6 to GPIO11.

## Known limits

- UNVERIFIED: the schematic does not print GPIO numbers for SD_D1, SD_CMD, SD_D0, SD_CLK (it shows SPI_INT, SPI_MOSI, SPI_MISO, SPI_CLK), so those four pins are passive, not gpio.
- UNVERIFIED: which edge of a real board J1 and J2 sit on, and the USB end. The schematic is not a board drawing.
- Modelled: header A0 goes through R13 220k and R14 100k (schematic page 7), so the ADC node sees 100/320 of the pin voltage, and the ESP8266EX TOUT range is 0 to 1.0 V (datasheet 4.9, https://www.espressif.com/sites/default/files/documentation/0a-esp8266ex_datasheet_en.pdf). 3.3 V at A0 therefore clips at 1023 and the 3.3 V half point reads 527. The source is treated as ideal: the 320 kohm load is not fed back into the net, so a high-impedance source reads low. The raw ADC header pin is still passive. The Wemos D1 mini keeps its older VDD-linear behaviour (its own schematic shows the same 220k/100k, not changed here).
- Imported custom boards are not trusted: the runtime ignores an adcDivider whose resistors or full scale are missing, not finite, or not positive (rTop may be 0), shows one notice, and reads the pin directly against the supply voltage. Tested with 10 JSON-imported bad shapes and 4 direct ones, plus a valid custom divider and 1e308 ohm resistors.
- GPIO15 carries a strapping note (schematic page 2: GPIO15 must keep LOW on every boot, reset and wakeup).
- Not modelled: the USB-UART bridge, auto-program circuit, reset and flash keys, power regulator (page 3, 4, 6).
- The schematic is the vendor design from 2015. Clone boards (Amica, Lolin V3, CH340 variants) differ and are not covered.
- Windows and macOS are unverified.

## Status

draft, reviewer: pending QA, date: 2026-11-27
