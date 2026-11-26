# Validation card: TTP223 Capacitive Touch Sensor

## Part

- Catalog kind: `ttp223-touch`
- Manufacturer and part number: Tontek TTP223 (catalog part number TTP223B; the sheets are TTP223-BA6 / TTP223N-BA6 and TTP223N).
- Package / dimensions source: none. A module symbol; no outline is drawn.
- Pins in the catalog: VCC, SIG (I/O), GND. The sheets are for the 6-pad IC (Q, VSS, I, AHLB, VDD, TOG) and say nothing about the 3-pin module board, so the module pin order is unverified.

## Accuracy label

`ideal`

## Sources

- TTP223-BA6 / TTP223N-BA6 sheet (copy on techtonions.com), https://oms.techtonions.com/documents/repository/DATASHEETS/Active%20Components/TTP223-BA6-datasheet.pdf (opened, text read, 2026-11-26; proprietary-own, listed in `docs/ledgers/sources.json`): operating voltage 2.0 to 5.5 V, CMOS output Q, direct mode active high by default, low power response up to 220 ms, about 0.5 s stable time after power-on.
- TTP223N sheet, https://www.tontek.com.tw/uploads/product/47/TTP223N_V1.0_EN.pdf (opened, text read, 2026-11-26; listed in `docs/ledgers/sources.json`): same supply range; output sink 8 mA at 0.6 V and source 4 mA at 2.4 V (VDD 3 V); response max 60 ms (fast mode) and 220 ms (low power); toggle mode and active-low options.
- The old catalog link (tontek product/106) is dead and is replaced by the techtonions copy above.

## Model

SIG is an ideal voltage source: 3.3 V while the `touched` toggle is on, 0 V while it is off (direct mode, active high, as the sheets' default). It does not depend on the supply. `ideal`.

## Test cases

- `src/__tests__/touchReedCards.test.ts` - "ttp223-touch: SIG is 3.3 V touched and 0 V untouched".
- `src/__tests__/touchReedCards.test.ts` - "ttp223-touch specs carry the sheet supply range 2.0 to 5.5 V and active-high output; the pin order is not on the sheets".
- `src/__tests__/touchReedCards.test.ts` - "ttp223-touch and reed-switch datasheet links point at opened sources listed in the ledger".

## Known limits

- The high level is fixed at 3.3 V; the sheet's output follows VDD (a 5 V part drives about 5 V). A 5 V sketch reads it as high all the same, but the level is wrong.
- Output current limits (8 mA sink, 4 mA source at 3 V) are not applied: any load is driven.
- No power-on stable time (0.5 s), response time (60 or 220 ms), auto calibration, toggle mode, active-low option, 100 s maximum on time or sensitivity (pad size, Cs).
- The output does not depend on VCC: unpowered, the sensor still drives SIG (this card is on a base without the powered-sensor rule).
- Pin order of the module unverified. Windows and macOS are unverified.

## Status

draft, reviewer: none yet, date: 2026-11-26
