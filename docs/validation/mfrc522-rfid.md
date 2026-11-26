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

Library-call model in `src/simulation/cPythonRuntime.ts` for the MFRC522 Arduino library class (`MFRC522 rfid(SS, RST)`). With the `cardPresent` prop set, `PICC_IsNewCardPresent()` returns true once per card placed in the field and `PICC_ReadCardSerial()` then fills `uid.size` and `uid.uidByte` from the `cardUid` prop (a Tag Read event is logged on the NFC bus). Without a card both return false. `PICC_HaltA()` and `PCD_StopCrypto1()` are accepted quietly. Every other library call (for example `PICC_DumpToSerial`, authentication, block read and write) raises a Sim notice saying it is not implemented. The part does not read the SPI pins: wiring and power are not checked, the register protocol is not simulated, and the card is a prop, not a modelled tag.

## Test cases

- `src/__tests__/mfrc522.test.ts` - UID read with a card present, no card, a card that stays in the field is new once, unmodelled calls are loud while halt is quiet, ReadCardSerial without a prior presence check does not read.
- `src/__tests__/labelCards.test.ts` - "mfrc522-rfid card: generic-model, pins match the catalog, classifier level is firmware-api".

## Known limits

- No SPI register protocol, no authentication, no block or sector read/write, no write of tag data, no dump. Those calls raise a Sim notice.
- Wiring (SDA/SCK/MOSI/MISO), power and RST are not checked by the landed model; the part answers library calls even if nothing is wired.
- Only the miguelbalboa MFRC522 library call names are handled. Windows and macOS are unverified.

## Status

draft, reviewer: pending QA, date: 2026-11-26
