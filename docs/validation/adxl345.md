# Validation card: ADXL345 3-Axis Accelerometer (I2C)

## Part

- Catalog kind: `adxl345`
- Catalog name and part number: ADXL345 3-Axis Accelerometer, ADXL345.
- Pins in the catalog: VCC, GND, SCL, SDA. The sheet's part also has INT1, INT2, CS and SDO/ALT ADDRESS; the catalog part has none of them, so the address is 0x53 (the sheet's address with ALT ADDRESS grounded; 0x1D is the other) unless `props.i2cAddress` overrides it. The ids are the catalog's; this card does not check them against the sheet's pin table. Ledger entry `adxl345-model-limits`.

## Accuracy label

`generic-model`

## Sources

- Analog Devices ADXL345 datasheet, Rev. 0 (May 2009), https://www.sparkfun.com/datasheets/Sensors/Accelerometer/ADXL345.pdf, proprietary-own, opened 2026-11-28 (listed in docs/ledgers/sources.json). Read: specifications (supply, sensitivity Table 1), the register map (Table 16) and register definitions (BW_RATE and Table 6, POWER_CTL, DATA_FORMAT, OFSx, INT_SOURCE, FIFO_CTL, FIFO_STATUS), data format and justify, FIFO modes (Table 19), watermark and overrun text, I2C addressing. Only Rev. 0 was reachable (analog.com did not answer), so later revisions may differ in details this card does not know.

## Model

An I2C device in `src/simulation/devices/i2c.ts` (`Adxl345`), wired through `factory.ts`:

- Address 0x53 (or `props.i2cAddress`). It answers with SDA and SCL wired and VS at 2.0 V or more (the sheet's lowest VS). The supply is sampled on every simulation tick; losing it restores every reset value.
- Registers 0x00 to 0x39: DEVID reads E5h. THRESH_TAP to TAP_AXES, BW_RATE, POWER_CTL, INT_ENABLE, INT_MAP, DATA_FORMAT and FIFO_CTL store a written value, keeping only the bits the sheet shows (BW_RATE 1Fh, POWER_CTL 3Fh, DATA_FORMAT EFh, TAP_AXES 0Fh); the other bits read 0 (UNVERIFIED for the reserved ones). Read only registers and reserved addresses take no write. The pointer moves up one register for each further byte of a read or write.
- Reset values from Table 16: BW_RATE 0Ah, INT_SOURCE 02h, everything else 0. The part starts in standby (Measure = 0) and takes no sample until POWER_CTL bit 3 is set. Sleep (bit 2) takes no sample.
- Samples are taken at the BW_RATE code's rate: 3200 Hz for 0Fh, halved for each code down to 6.25 Hz for 06h (Table 6). Codes below 06h are not in the sheet (UNVERIFIED): 6.25 Hz is used.
- Each sample is the props `ax`, `ay`, `az` (g; defaults 0, 0, 1), plus the offset OFSx (two's complement, 15.6 mg per LSB), times the sensitivity: 256, 128, 64 or 32 LSB per g at +-2, 4, 8 or 16 g in 10 bit mode, 256 LSB per g at every range in FULL_RES (10 to 13 bit). The value is clipped to the output width (the sheet says data is clipped; it rolls over only at +-16 g, which the model does not do) and is right justified with sign extension, or left justified when Justify is set.
- Bypass mode: DATAx holds the newest sample. DATA_READY (INT_SOURCE bit 7) is set by a sample whatever INT_ENABLE says and is cleared by reading the data registers; overrun (bit 0) is set when a sample replaces unread data. FIFO mode keeps the first 32 samples and sets overrun when full; stream and trigger modes keep the newest 32. Any read touching a data register takes one entry (single byte reads too) and clears overrun. Watermark (bit 1) is set while the entries are at or above the FIFO_CTL samples value. FIFO_STATUS holds the entry count.
- Writing FIFO_CTL with the bypass mode bits clears the FIFO (the sheet: bypass mode clears FIFO) and it stays empty (the overrun flag is cleared with it: UNVERIFIED); data reads in bypass use only the live registers. Setting Sleep clears a pending DATA_READY and keeps it clear while asleep, also in the FIFO modes (the sheet: Sleep suppresses DATA_READY and stops FIFO data); the FIFO entries already held stay and show again when Sleep is cleared (UNVERIFIED: the sheet does not say).
- FIFO entries survive standby (Measure cleared): UNVERIFIED, the sheet text read does not say. Taking one FIFO entry on a single byte read of a data register as well as on a burst read is UNVERIFIED: the sheet says the FIFO pops after a data read, and a multi byte read is its recommended way.
- One tick adds at most 40 sample periods to the timer, enough to end in the state a longer step would give (the FIFO holds 32); the timer stays finite for any step, including Number.MAX_VALUE.

## Test cases

- `src/__tests__/adxl345Model.test.ts`: DEVID, reset values, register masks, read only and reserved addresses, the pointer walk, Table 6 rates, standby, Sleep, the period of a rate code, sensitivity at each range in 10 bit and FULL_RES, two's complement, both justifications, clipping, offsets, DATA_READY, overrun, FIFO and stream behaviour, per-read entry removal, watermark, empty FIFO, FIFO and stream to bypass (status 0, nothing returns on re-enable, live data), Sleep with pending data and with FIFO entries, Number.MAX_VALUE steps then a 1 ms step, supply loss, nonfinite, negative and huge steps, and Uno sketches through the engine (DEVID, the three props, below the minimum supply, no wires to the bus).
- `src/__tests__/labelCards.test.ts` checks the card label and the classifier level.

## Known limits

- Not modelled: tap, double tap, activity, inactivity and free-fall detection (the registers store values and do nothing), self-test, the INT1 and INT2 pins, SPI, trigger mode (it behaves as stream: there is no trigger event), the 33rd FIFO entry of the output filter, and rollover at +-16 g.
- FIFO entries survive standby (UNVERIFIED), the single byte read pop is UNVERIFIED (see Model). Data registers in standby read the last sample or 0 (UNVERIFIED), and whether the I2C pointer walks past 0x39 is not in the text read.
- No noise, offset error, temperature drift, bandwidth filter or low power mode (the LOW_POWER bit is stored only), no supply current and no I2C timing.
- No upper VS cutoff (the sheet gives none) and the supply is compared with ground (the model assumes GND is grounded).
- Windows and macOS are unverified.

## Status

draft, reviewer: pending QA, date: 2026-11-28
