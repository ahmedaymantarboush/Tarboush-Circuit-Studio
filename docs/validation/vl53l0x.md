# Validation card: VL53L0X Laser ToF Distance (I2C)

## Part

- Catalog kind: `vl53l0x`
- Catalog name and part number: VL53L0X Laser ToF Distance (I2C), VL53L0X.
- Pins in the catalog: VCC, GND, SCL, SDA. The sheet's part also has XSHUT and GPIO1; the catalog part has neither (the sheet says XSHUT must be driven, GPIO1 is the interrupt output). The ids are the catalog's; this card does not check them against the sheet's pin table. Ledger entry `vl53l0x-driver-derived-model`.

## Accuracy label

`generic-model`

## Sources

- ST VL53L0X datasheet DocID029104 Rev 2 (April 2018), https://www.st.com/resource/en/datasheet/vl53l0x.pdf (proprietary-own, listed in docs/ledgers/sources.json). The st.com download did not answer; the copy read was the Pololu-hosted https://www.pololu.com/file/0J1187/vl53l0x.pdf, whose first page identifies itself as DocID029104 Rev 2. This card does not claim that mirror is byte for byte the ST download. Opened 2026-11-28. Used for: address 0x52 write (7 bit 0x29), Table 4 reference registers, AVDD 2.6 V to 3.5 V (2.8 V typical), the 33 ms typical timing budget.
- Pololu vl53l0x-arduino driver, https://github.com/pololu/vl53l0x-arduino (MIT, listed in docs/ledgers/sources.json), VL53L0X.h and VL53L0X.cpp on master at commit 9f3773cb48d4e4e844d689cfc529a06f96d1d264 (2022-04-06), opened 2026-11-28. Used for: the register names and addresses, and the order of the register accesses in `init`, `readRangeSingleMillimeters`, `startContinuous`, `stopContinuous`, `performSingleRefCalibration`, `getSpadInfo` and `setAddress`. The driver says its register list comes from ST's API (vl53l0x_device.h) and its sequences follow the API. No code is copied. ST's own API manual UM2039 could not be downloaded.
- Everything in the ranging part of the model is therefore derived from that driver's behaviour, not from the sheet and not from silicon. It is UNVERIFIED on a real chip.

## Model

An I2C device in `src/simulation/devices/i2c.ts` (`Vl53l0x`), wired through `factory.ts`:

- Address 0x29 (or `props.i2cAddress`), changed by a write to register 0x8A (low 7 bits, the driver's `setAddress`). It answers with SDA and SCL wired and VCC at 2.6 V or more (the sheet's AVDD minimum). The supply is sampled on every simulation tick; losing it restores the reset registers, page 0 and the default address, and stops ranging.
- Registers are 8 bit, with the index byte first and the pointer moving up one register for each byte (multi byte values are MSB first, as the sheet says). Register 0xFF selects a page; the driver uses pages 0, 1, 6 and 7. Each page is a store of written bytes. Page 0 has the behaviours below, and page 7 has one more: the SPAD poll register 0x83. Pages 1 and 6 are plain storage. Nothing written reads 0 (UNVERIFIED: real registers have defaults).
- Datasheet Table 4 at reset: 0xC0 reads EE, 0xC1 AA, 0xC2 10 (read only), 0x51 reads 0x0099 and 0x61 reads 0x0000 (both ordinary registers).
- SYSRANGE_START (0x00): the start bit clears at once and the register reads 0. Written 0x01 starts a single shot measurement; 0x02 starts back to back ranging, 0x04 timed ranging with the period from the 32 bit register at 0x04 in ms (not below the budget; the driver multiplies by the oscillator value in 0xF8, which reads 0 here, so the period is the plain ms value); 0x00 stops; 0x01 while ranging continuously stops it without a new measurement. 0x01 written in the middle of a single shot cancels it (UNVERIFIED: the driver never does this). With SYSTEM_SEQUENCE_CONFIG (0x01) at 0x01 or 0x02, a start with bit 0 set is a calibration run: the status is set at once and no range is taken.
- A measurement takes 33 ms (the sheet's typical budget; the budget registers are not decoded). It takes the `distanceMm` prop (default 280) at its end, rounds it and clips it to 0 to 65535 (65535 if not finite), stores it high byte first at 0x1E (RESULT_RANGE_STATUS + 10, where the driver reads it), and sets RESULT_INTERRUPT_STATUS (0x13, read only) to 4. A write of 1 to bit 0 of SYSTEM_INTERRUPT_CLEAR (0x0B) clears it.
- SPAD info (the driver's getSpadInfo: page 6 then page 7, write 0 to 0x83, poll 0x83 on page 7): on page 7, after 0 is written to 0x83 it reads non zero at once, so the poll ends, and 0x92 reads 0, so the driver sees a reference SPAD count of 0 and type 0. 0x83 on pages 0, 1 and 6 is an ordinary register. The stop variable (page 1, 0x91) is a plain register that reads 0 until written. These two are chip specific values that the model does not have.
- One tick completes at most one measurement and keeps the leftover time; non finite, zero and negative steps are ignored.

## Test cases

- `src/__tests__/vl53l0xModel.test.ts` (27 tests): the Table 4 values and the read only identification registers, unlisted registers, pages, single shot timing at 32.9 and 33.1 ms, rounding and clipping of the distance, the range being taken at the end, the interrupt clear, back to back, timed and the 32 bit period, the stop paths, the calibration runs, the getSpadInfo replay on pages 6 and 7, 0x83 special on page 7 only, a mid single shot start write, the address write, supply loss, no ranging while unpowered, non finite, negative and huge steps, and Uno sketches through the engine, one of which replays the behaviour-essential part of the driver's init() order, written out independently (model id, 0x88, stop variable, signal rate limit, getSpadInfo, SPAD map, GPIO config, both reference calibrations, stop variable restore) and then ranges; the driver's tuning table (about 80 register writes) and the timing budget get and set are NOT replayed, so a driver that depends on them is untested, and others that replay the single shot register sequence (280 mm, the `distanceMm` prop, 2.8 V, 2.5 V, no wires, and the address change).
- `src/__tests__/labelCards.test.ts` checks the card label and the classifier level.

## Known limits

- Derived from the Pololu driver, not from the sheet or a chip (see Sources). A driver or library that uses other registers, the histogram mode, the signal rate limits, the sequence steps, VCSEL periods, the timing budget registers or the offset and crosstalk registers gets plain stored values and no effect on ranging.
- The range is the prop and nothing else: no noise, target colour, ambient light, range status byte (0x14 reads 0), 8190 mm out of range value, error rate or 30 to 2000 mm limit.
- No XSHUT or GPIO1 pin, no 2V8 mode logic beyond storing 0x89, and no interrupt pin.
- No upper AVDD cutoff, and the supply is compared with ground (the model assumes GND is grounded).
- Windows and macOS are unverified.

## Status

draft, reviewer: pending QA, date: 2026-11-28
