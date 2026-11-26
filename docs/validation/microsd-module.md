# Validation card: MicroSD Card SPI Module

## Part

- Catalog kind: `microsd-module`
- Manufacturer and part number: generic Catalex-style SPI microSD module (3.3 V LDO + level shifters) with a standard-capacity microSD card model.
- Package / dimensions source: module header CS SCK MOSI MISO VCC GND; card behaviour per the SD Physical Layer Simplified Specification.

## Accuracy label

`generic-model`

## Sources

- SD Physical Layer Simplified Specification, SD Association, https://www.sdcard.org/downloads/pls/, proprietary-own, accessed 2026-11-26. Listed in docs/ledgers/sources.json.
- Pin check (2026-11-26): the linked page is the SD Association landing page for the Simplified Specifications, not the specification text, so it does not show the SPI signal list. The module header order CS SCK MOSI MISO VCC GND is UNVERIFIED against a sheet or vendor page; the SPI signal roles (chip select, clock, data in, data out) are standard SD SPI mode.

## Model

Card-level SPI protocol model in `src/simulation/sd.ts` (command/response state machine) with a virtual FAT32 image (`src/simulation/fat32.ts`), driven by the SPI host model (`src/simulation/sdHost.ts`) from firmware SD/SdFat library calls. The SPI command/response set is taken from the public SD Physical Layer Simplified Specification; the full SD specification is not an open document and was not used. Modelled from the Simplified Specification:

- SPI mode entry on CMD0 with CS low, CMD8 voltage check (SD v2 response), ACMD41 init loop to ready; R1/R3/R7 response formats.
- Block read CMD17 and write CMD24 at 512-byte blocks with data tokens and busy responses.
- A real FAT32 layout (boot sector, FAT, root directory, cluster chain) so the firmware's SD library walks actual filesystem structures; file contents round-trip through writes.
- Module-level detail: the card is behind the module's level shifters, so behaviour follows the 5 V or 3.3 V rail the module is fed.

## Test cases

- `src/__tests__/sd-host.test.ts` — SD library end-to-end: init, file write and read-back through the SPI host into the virtual FAT32 card.
- `src/__tests__/demoSamples.test.ts` — "Data Logger to SD Card really writes to the wired card".
- `src/__tests__/pinouts.test.ts` — "microsd-module: CS SCK MOSI MISO VCC GND".

## Known limits

- SD mode (4-bit native) and CMD6 switch-function timing are not modelled; SPI mode only.
- No card-capacity classes beyond standard capacity (no SDHC block addressing variant), no CRC checking, no write-wear or erase timing.
- The virtual card never fills (capacity limits not enforced).

## Status

released, reviewer: simulation team, date: 2026-11-26
