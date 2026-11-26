# Validation card: TTP223 Capacitive Touch Sensor

## Part

- Catalog kind: `ttp223-touch`
- Manufacturer and part number: Tontek TTP223 (catalog part number TTP223B; the sheets are TTP223-BA6 / TTP223N-BA6 and TTP223N).
- Package / dimensions source: none. A module symbol; no outline is drawn.
- Pins in the catalog: VCC, SIG (I/O), GND. The sheets are for the 6-pad IC (Q, VSS, I, AHLB, VDD, TOG) and say nothing about the 3-pin module board, so the module pin order is unverified.

## Accuracy label

`ideal`

## Sources

- TTP223-BA6 / TTP223N-BA6 sheet (copy on techtonions.com), https://oms.techtonions.com/documents/repository/DATASHEETS/Active%20Components/TTP223-BA6-datasheet.pdf (opened, text read, 2026-11-26; proprietary-own, listed in `docs/ledgers/sources.json`): operating voltage 2.0 to 5.5 V, CMOS output Q, active high or low as a pad option (the sheet does not name a default), low power response up to 220 ms, about 0.5 s stable time after power-on.
- TTP223N sheet, https://www.tontek.com.tw/uploads/product/47/TTP223N_V1.0_EN.pdf (opened, text read, 2026-11-26; listed in `docs/ledgers/sources.json`): same supply range; output sink 8 mA at 0.6 V and source 4 mA at 2.4 V (VDD 3 V); response max 60 ms (fast mode) and 220 ms (low power); toggle mode and active-low options. Its pin table sets direct mode as the default (TOG = 0); the active-high default comes from the AHLB row of that table (AHLB = 0).
- The old catalog link (tontek product/106) is dead and is replaced by the techtonions copy above.

## Model

SIG is an ideal voltage source: VDD (the solved VCC to GND voltage) while the `touched` toggle is on, 0 V while it is off (direct mode and active high, the TTP223N sheet's pin-table defaults TOG = 0 and AHLB = 0; the BA6 sheet only offers active high or low as a pad option; CMOS output). It is driven only while VCC to GND is inside 2.0 to 5.5 V (TTP223-BA6 sheet); outside that range or with VCC unwired, SIG floats and the warning `sensor-unpowered-<id>` is raised (the powered-sensor rule). `ideal`.

## Test cases

- `src/__tests__/touchReedCards.test.ts` - "ttp223-touch: SIG follows VDD when touched ..." plus the VDD levels at 3.3, 2.0 and 5.5 V and the unpowered cases (1.5 V, 6 V, VCC unwired).
- `src/__tests__/touchReedCards.test.ts` - "ttp223-touch specs carry the sheet supply range 2.0 to 5.5 V and active-high output; the pin order is not on the sheets".
- `src/__tests__/touchReedCards.test.ts` - "ttp223-touch and reed-switch datasheet links point at opened sources listed in the ledger".

## Known limits

- The 2.0 to 5.5 V window is a hard edge; the real part's behaviour just outside it is not on the sheet.
- Output current limits (8 mA sink, 4 mA source at 3 V) are not applied: any load is driven.
- No power-on stable time (0.5 s), response time (60 or 220 ms), auto calibration, toggle mode, active-low option, 100 s maximum on time or sensitivity (pad size, Cs).
- Pin order of the module unverified. Windows and macOS are unverified.

## Status

draft, reviewer: none yet, date: 2026-11-26
