# Validation card: Resettable PTC Fuse (60R050, 500 mA hold)

## Part

- Catalog kind: `fuse-500ma`
- Manufacturer and part number: Littelfuse 60R050 PolySwitch resettable PTC (catalog part number was PTC-500MA)
- Package / dimensions source: none. A two-pin symbol (1, 2); the sheet's radial lead drawing is not drawn.

## Accuracy label

`generic-model`

## Sources

- Littelfuse 60R series datasheet (Farnell copy, revised January 1, 2010), https://www.farnell.com/datasheets/578265.pdf (text extracted from the opened PDF, electrical table and temperature rerating table): 60R050 Ihold 0.50 A, Itrip 1.00 A, Vmax 60 Vdc, Imax 40 A, Pd 0.77 W, max time to trip 4.0 s at 2.5 A, R min 0.500 ohm, R 1max 1.170 ohm. Listed in `docs/ledgers/sources.json`.

## Model

A fixed 0.5 ohm resistor (the sheet R min, `resistance` 0.5; the sheet gives no typical value in this revision, only R min 0.500 and R 1max 1.170 after trip). The fuse does not trip, heat or change resistance. The simulator now reports its solved current (`currentMa`) and raises a warning when the current is at or above the hold current (`ptcHoldMa` 500) and a stronger one at or above the trip current (`ptcTripMa` 1000). The warning text says the model does not trip, so a real part would open the circuit and the shown current would not flow. The old catalog link (littelfuse_ptc_60r_datasheet.pdf.pdf) returns an HTML page, and the unused `tripMa` 500 prop mixed up hold and trip.

## Test cases

- `src/__tests__/fuseCard.test.ts` - "below the hold current (49 mA) there is no fuse fault and the fuse reports its current".
- `src/__tests__/fuseCard.test.ts` - "between hold 0.50 A and trip 1.00 A (about 0.59 A) a warning says the current is above the hold current and the model does not trip".
- `src/__tests__/fuseCard.test.ts` - "at or above the trip current 1.00 A (about 1.4 A) the warning names the trip current".
- `src/__tests__/fuseCard.test.ts` - "current just under the hold current (0.45 A) is quiet: the 0.5 ohm fuse and 10.5 ohm load".
- `src/__tests__/fuseCard.test.ts` - "specs and link: 60R050, Ihold 0.50 A, Itrip 1.00 A, Vmax 60 V, Imax 40 A, Pd 0.77 W, Rmin 0.5 and R1max 1.17 ohm, Farnell 578265 sheet".

## Known limits

- No trip: after a fault current the real part opens (resistance rises to the tripped state, Pd 0.77 W) and recovers; the model keeps 0.5 ohm and keeps the current flowing. No trip time (4.0 s at 2.5 A) and no reset.
- Hold current is the 20 C figure. The sheet derates it (0.78 A at -40 C, 0.20 A at 85 C for the 60R050); the model ignores ambient temperature.
- 60 V and 40 A limits are not checked, and the resistance spread (0.500 to 1.170 ohm) is not modelled.
- Windows and macOS are unverified.

## Status

draft, reviewer: pending QA, date: 2026-11-26
