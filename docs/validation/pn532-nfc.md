# Validation card: PN532 NFC Controller (I2C)

## Part

- Catalog kind: `pn532-nfc`
- Manufacturer and part number: NXP PN532 NFC controller.
- Package / dimensions source: PN532/C1 short form data sheet (Adafruit mirror), page 6 Table 3 pin description, and the PN532 User Manual UM0701-02 section 6.1.1.3 for the I2C interface. The catalog header (GND, VCC, SDA, SCL, SS, IRQ, RST) is a breakout assumption; the Elechouse module is in docs/validation/pn532-elechouse.md.

## Accuracy label

`generic-model`

## Sources

- PN532/C1 short form data sheet rev 1.2, Adafruit mirror, https://cdn-shop.adafruit.com/datasheets/pn532ds.pdf, proprietary-own, accessed 2026-11-26. Listed in docs/ledgers/sources.json.
- PN532 User Manual UM0701-02, https://www.nxp.com/docs/en/user-guide/141520.pdf, proprietary-own, accessed 2026-11-26. Only the first part of the manual was readable in the fetch; the command list was not. Listed in docs/ledgers/sources.json.
- Adafruit_PN532.h, https://github.com/adafruit/Adafruit-PN532/blob/master/Adafruit_PN532.h, BSD-3-Clause, accessed 2026-11-26. Listed in docs/ledgers/sources.json.

## Model

Register-level device in `src/simulation/devices/i2c.ts` (class `Pn532`) at 7-bit address 0x24, built by `src/simulation/devices/factory.ts`. Facts checked against the sheets:

- The PN532 is an I2C slave with address 0x48 for writes and 0x49 for reads, which is 0x24 as a 7-bit address (user manual, section 6.1.1.3 and the I2C link figure).
- Every I2C read returns a status byte first, with bit 0 set when a response is ready (user manual, I2C link figure, STATUS = 1).
- The ACK frame is 00 00 FF 00 FF 00 (user manual, section 6.2.1.3).
- Supply 2.7 to 5.4 V on VBAT (short form sheet, page 4); the model answers only when VCC is at least 2.7 V.
- I2C, SPI and high speed UART host interfaces (page 2 and 3). Only I2C is modelled.

Command bytes checked in Adafruit_PN532.h (https://github.com/adafruit/Adafruit-PN532, opened 2026-11-26, header constants): host-to-PN532 byte 0xD4 and PN532-to-host byte 0xD5, frame preamble 0x00, start code 0x00 0xFF, postamble 0x00, GetFirmwareVersion 0x02, SAMConfiguration 0x14, RFConfiguration 0x32, InListPassiveTarget 0x4A, InDataExchange 0x40, ISO14443A 106 kbps baud code 0x00, MIFARE read 0x30, Ultralight write 0xA2, default I2C address 0x48 >> 1 = 0x24. The model answers exactly those commands.

Still unverified: the IC byte 0x32 and version 1.6 in the GetFirmwareVersion response (the library only reads the 32-bit word, so the header does not give the byte layout), and the response layouts of the other commands (the PN532 user manual command chapter was not readable in the fetch). The tag is an NTAG215 image from the part's `cardUid` and the tag provider.

## Test cases

- `src/__tests__/i2c.test.ts` - "PN532 + NTAG215: ACK, firmware version, tag discovery, page read/write".
- `src/__tests__/i2c.test.ts` - "an I2C scanner finds only wired AND powered devices".
- `src/__tests__/pinouts.test.ts` - "pn532-nfc: GND VCC SDA SCL SS IRQ RST; I2C 7-bit address 0x24 (PN532 manual: write address 0x48, read address 0x49)".

## Known limits

- Only the commands above are answered; any other command returns a bare acknowledgement of its code. No MIFARE Classic authentication, no FeliCa, no card emulation, no NFCIP-1 peer mode.
- The IRQ line is a pin only; there is no handshake mechanism. SPI and HSU transports are not modelled.
- Card presence comes from the `cardPresent` and `cardUid` properties and the tag provider, not from an RF field or range.
- Command bytes are checked against Adafruit_PN532.h; the IC byte, version and response layouts are not verified against the manual (see Model).

## Status

draft, reviewer: pending QA, date: 2026-11-26
