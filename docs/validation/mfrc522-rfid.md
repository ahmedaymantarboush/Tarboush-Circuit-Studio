# Validation card: MFRC522 13.56MHz RFID Reader (SPI)

## Part

- Catalog kind: `mfrc522-rfid`
- Catalog name and part number: MFRC522 13.56MHz RFID Reader (SPI), MFRC522.
- Pins in the catalog: SDA, SCK, MOSI, MISO, GND, RST, VCC. The ids are the catalog's; this card does not check them against a datasheet pin table.

## Accuracy label

`generic-model`

## Sources

- None opened for this card. No datasheet figure, register map or timing is used: the model is a library-level behaviour, not a chip model. The datasheet link in the catalog is only the part's reference link.

## Model

Library-call model for the MFRC522 Arduino library class (`MFRC522 rfid(SS, RST)`, in `src/simulation/cPythonRuntime.ts`) plus a wiring check in `src/simulation/devices/spi.ts` (`rfidReader`). The reader is found only when the module is wired and powered for that object: SDA on the sketch's SS GPIO, SCK, MOSI and MISO on the board's SPI pins, RST on the sketch's RST GPIO when the sketch gave one, a real wire on GND, and VCC minus GND of at least 2.5 V. The 2.5 V limit is UNVERIFIED against the datasheet (no datasheet was opened; the catalog lists 3.3 V). With a reader found and the `cardPresent` prop set, `PICC_IsNewCardPresent()` returns true once per card placed in the field and `PICC_ReadCardSerial()` then fills `uid.size` and `uid.uidByte` from the `cardUid` prop (a Tag Read event is logged on the NFC bus). Otherwise both return false. An MFRC522 sketch never reads a PN532 part and a PN532 sketch never reads this part. `PICC_HaltA()` and `PCD_StopCrypto1()` are accepted quietly. `PCD_Authenticate` returns an error status (never OK; the error code value 1 is UNVERIFIED) and raises a Sim notice, and `PICC_GetType` and every other library call raise a Sim notice saying it is not implemented. The SPI register protocol is not simulated and the card is a prop, not a modelled tag.

## Test cases

- `src/__tests__/mfrc522.test.ts` - UID read with the module wired and powered, 7-byte UID, no card, a card that stays in the field is new once and again after it leaves, ReadCardSerial without a presence check does not read, no cross-chip read in either direction with a PN532, unmodelled calls are loud while halt is quiet, PCD_Authenticate returns an error status and is loud, PICC_GetType gives a notice.
- `src/__tests__/labelCards.test.ts` - "mfrc522-rfid card: generic-model, pins match the catalog, classifier level is firmware-api".

## Known limits

- No SPI register protocol, no authentication (the call returns an error status), no block or sector read/write, no write of tag data, no dump, no PICC type detection. Those calls raise a Sim notice.
- The wiring check looks at nets and one supply threshold, not SPI timing, clock polarity or the level of the signals.
- Only the miguelbalboa MFRC522 library call names are handled. Windows and macOS are unverified.

## Status

draft, reviewer: pending QA, date: 2026-11-26
