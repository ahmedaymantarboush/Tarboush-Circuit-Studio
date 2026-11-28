# Validation card: PN532 NFC Controller (I2C)

## Part

- Catalog kind: `pn532-nfc`
- Manufacturer and part number: NXP PN532 NFC controller.
- Package / dimensions source: PN532/C1 short form data sheet (Adafruit mirror), page 6 Table 3 pin description, and the PN532 User Manual UM0701-02 section 6.1.1.3 for the I2C interface. The catalog header (GND, VCC, SDA, SCL, SS, IRQ, RST) is a breakout assumption; the Elechouse module is in docs/validation/pn532-elechouse.md.

## Accuracy label

`generic-model`

## Sources

- PN532/C1 short form data sheet rev 1.2, Adafruit mirror, https://cdn-shop.adafruit.com/datasheets/pn532ds.pdf, proprietary-own, accessed 2026-11-26. Listed in docs/ledgers/sources.json.
- PN532 User Manual UM0701-02, https://www.nxp.com/docs/en/user-guide/141520.pdf, proprietary-own, accessed 2026-11-27. Full 200-page PDF opened this run (the earlier fetch only returned the first part). Listed in docs/ledgers/sources.json.
- Adafruit_PN532.h, https://github.com/adafruit/Adafruit-PN532/blob/master/Adafruit_PN532.h, BSD-3-Clause, accessed 2026-11-26. Listed in docs/ledgers/sources.json.

## Model

Register-level device in `src/simulation/devices/i2c.ts` (class `Pn532`) at 7-bit address 0x24, built by `src/simulation/devices/factory.ts`. Facts checked against the sheets:

- The PN532 is an I2C slave with address 0x48 for writes and 0x49 for reads, which is 0x24 as a 7-bit address (user manual, section 6.1.1.3 and the I2C link figure).
- Every I2C read returns a status byte first, with bit 0 set when a response is ready (user manual, I2C link figure, STATUS = 1).
- The ACK frame is 00 00 FF 00 FF 00 (user manual, section 6.2.1.3).
- Supply 2.7 to 5.4 V on VBAT (short form sheet, page 4); the model answers only when VCC is at least 2.7 V.
- I2C, SPI and high speed UART host interfaces (page 2 and 3). Only I2C is modelled.

Command bytes checked in Adafruit_PN532.h (https://github.com/adafruit/Adafruit-PN532, opened 2026-11-26, header constants): host-to-PN532 byte 0xD4 and PN532-to-host byte 0xD5, frame preamble 0x00, start code 0x00 0xFF, postamble 0x00, GetFirmwareVersion 0x02, SAMConfiguration 0x14, RFConfiguration 0x32, InListPassiveTarget 0x4A, InDataExchange 0x40, ISO14443A 106 kbps baud code 0x00, MIFARE read 0x30, Ultralight write 0xA2, default I2C address 0x48 >> 1 = 0x24. The model answers exactly those commands.

Checked against the user manual (opened 2026-11-27): GetFirmwareVersion reply D5 03 IC Ver Rev Support with IC 0x32, Ver 0x01, Rev 0x06, Support 0x07 for V1.6 (7.2.2, p73); SAMConfiguration Mode 1..4, Timeout mandatory in Virtual Card mode, reply D5 15 (7.2.10, p89); RFConfiguration reply D5 33; CfgItem 0x00, 0x03, 0x06 to 0x09 and above 0x0D, a payload of the wrong length for the item (RF field 1 byte, timings 3, MaxRtyCOM 1, MaxRetries 3, analog 0x0A 11, 0x0B 8, 0x0C 3, 0x0D 9) and timing codes above 0x10 in item 2 bytes 2 and 3 are syntax errors (7.3.1, Table 17). The payload values themselves (analog register contents, RF field bits) are accepted without being applied; InListPassiveTarget 106 kbps type A reply NbTg, Tg, SENS_RES, SEL_RES, NFCIDLength, NFCID1 (7.3.5, p116); InDataExchange reply D5 41 Status, Mifare commands 0x30 read 16 bytes and 0xA2 write 4 bytes, status 0x27 for an unknown target and 0x01 when the target does not answer (7.3.8, 7.1 Table 13); syntax error frame 00 00 FF 01 FF 7F 81 00 (6.2.1.5). Unknown commands return that error frame. The tag is an NTAG215 image from the part's `cardUid` and the tag provider.

Still unverified: the status code for a page number beyond the NTAG215 range (the model returns 0x01; the manual does not say what a real NTAG NAK maps to), and SENS_RES 0x0044 / SEL_RES 0x00 as the NTAG215 values (taken from the NTAG215 behaviour, not read in this manual).

## Test cases

- `src/__tests__/i2c.test.ts` - "PN532 + NTAG215: ACK, firmware version, tag discovery, page read/write".
- `src/__tests__/pn532Manual.test.ts` - ten tests: error frame, SAMConfiguration validation, RFConfiguration item, length and timing validation, InDataExchange 0x27 and 0x01, InListPassiveTarget layout, GetFirmwareVersion.
- `src/__tests__/i2c.test.ts` - "an I2C scanner finds only wired AND powered devices".
- `src/__tests__/pinouts.test.ts` - "pn532-nfc: GND VCC SDA SCL SS IRQ RST; I2C 7-bit address 0x24 (PN532 manual: write address 0x48, read address 0x49)".

## Known limits

- Supply loss: the model retains its configuration registers when the supply drops and returns (powered() only gates the bus), so the real part's power-on reset is not modelled. Ledger entry `i2c-models-keep-state-across-supply-loss`.
- Only the commands above are answered; any other command returns the syntax error frame. No MIFARE Classic authentication, no FeliCa, no card emulation, no NFCIP-1 peer mode.
- The IRQ line is a pin only; there is no handshake mechanism. SPI and HSU transports are not modelled.
- Card presence comes from the `cardPresent` and `cardUid` properties and the tag provider, not from an RF field or range.
- Command bytes are checked against Adafruit_PN532.h and the response layouts against the manual (see Model).

## Status

draft, reviewer: pending QA, date: 2026-11-26
