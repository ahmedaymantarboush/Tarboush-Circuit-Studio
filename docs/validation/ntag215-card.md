# Validation card: NTAG215 NFC Card / Tag

## Part

- Catalog kind: `ntag215-card`
- Manufacturer and part number: NXP NTAG215 (NFC Forum Type 2 tag, ISO/IEC 14443-3A), passive card/sticker form.
- Package / dimensions source: card form factor; antenna and chip per the NXP datasheet.

## Accuracy label

`generic-model`

## Sources

- NTAG213/215/216 datasheet, NXP, https://www.nxp.com/docs/en/data-sheet/NTAG213_215_216.pdf, proprietary-own, accessed 2026-11-26. Listed in docs/ledgers/sources.json.
- Pin check (2026-11-26, NXP sheet text opened): NTAG215 is a passive tag; the sheet's pin table is for the chip's antenna contacts (LA, LB) on the SOT500-4 package, not a header. The catalog part has no pins, which matches a card or sticker. Nothing about pins is claimed beyond that.

## Model

Memory-map model in `src/simulation/devices/i2c.ts` (`ntag215Memory`, exercised through the `Pn532` reader model; placement/range coupling in `simulationEngine.nfcTagInRange`). Datasheet parameters:

- 540 bytes total EEPROM in 4-byte pages (135 pages); 504 bytes user memory in pages 4-129. Page reads wrap per the datasheet READ command (16 bytes from any start page); pages above 134 NAK.
- WRITE (0xA2) allowed to pages 4-129 only; pages 0-2 (UID, lock bytes) and 130-134 (dynamic lock, config) are read-only, matching the datasheet memory organization.
- 7-byte UID with NXP manufacturer byte 0x04; cascade byte 0x88 with BCC0 = 0x88 ^ UID0 ^ UID1 ^ UID2 (checked in the golden).
- Capability container at page 3: E1 10 3E 00. Byte 2 value 0x3E encodes a data area of 0x3E x 8 = 496 bytes (the NDEF-usable area), not the 540 B total memory.
- NDEF text record is laid out from page 4 as a Type 2 TLV (the reader's NDEF parse path).
- Read range: the 2–4 cm figure and the 3 cm `readRangeCm` prop default are model defaults chosen for a PN532-class antenna, not datasheet numbers (the datasheet specifies the RF interface, not a guaranteed read range).

## Test cases

- `src/__tests__/i2c.test.ts` — "PN532 + NTAG215: ACK, firmware version, tag discovery, page read/write": closed-form frame checks; page 3 reads back E1 10 3E 00; tag removal ends discovery (D5 4B 00); BCC0 golden.
- `src/__tests__/pinouts.test.ts` — "ntag215-card: datasheet identity (7-byte NXP UID, 3 cm default read range)".

## Known limits

- RF coupling, anticollision timing and field strength are presence-only (a range check), not a 13.56 MHz model.
- Static/dynamic lock bits are stored but write-protection side effects beyond the page-range rules are not modelled; no password/PACK authentication (NTAG215 PWD_AUTH), no originality signature check.
- Memory content resets with the sim; no persistence across sessions.

## Status

released, reviewer: simulation team, date: 2026-11-26
