# Validation card: Electrolytic Capacitor

## Part

- Catalog kind: `capacitor-electrolytic`
- Manufacturer and part number: generic aluminum electrolytic (catalog part number CAP-ELEC-100uF), specs taken from the Nichicon UVR series sheet. No rated voltage is set on the part.
- Package / dimensions source: none. The two pins (+ (A), - (K)) are a symbol, not a package drawing.

## Accuracy label

`ideal`

## Sources

- Nichicon UVR series datasheet (CAT.8100M), https://www.nichicon.com/getmedia/fbce3bfe-2a92-4d81-8c8d-1bee760e082f/e-uvr.pdf (specification table read): rated capacitance 1 to 22000 uF, tolerance +/-20 percent at 120 Hz and 20 C, tan delta max 0.08 to 0.28 at 120 Hz for 6.3 to 100 V ratings, leakage current limit, operating range -40 to +85 C. Listed in `docs/ledgers/sources.json`.
- The sheet gives tan delta, not ESR. The earlier catalog figure ESR 0.2 ohm is not on it and was removed.

## Model

The capacitor equation i = C dv/dt with trapezoidal integration (same engine as `capacitor-ceramic`), C from `capacitanceUf` (default 100). Open in a DC operating point. Additionally, when the part is polarized (default true) and the + (A) pin is more than 0.5 V below the - (K) pin, a warning `rev-cap-<id>` is raised with the measured reverse voltage. The 0.5 V threshold is an engine choice, not a sheet value. Fix in this change: the check read only the placed component's own props, so a catalog part placed without props never raised the warning; it now reads the catalog default (polarized true) with the component's props over it.

## Test cases

- `src/__tests__/electrolyticCard.test.ts` - "5 V forward: no warning".
- `src/__tests__/electrolyticCard.test.ts` - "5 V reversed: warning".
- `src/__tests__/electrolyticCard.test.ts` - "0.7 V reversed raises the warning, 0.4 V reversed does not (the 0.5 V threshold is an engine choice, not a sheet value)".
- `src/__tests__/electrolyticCard.test.ts` - "the part defaults to polarized: an explicit polarized false turns the warning off".
- `src/__tests__/electrolyticCard.test.ts` - "range, tolerance and loss tangent are the sheet values and the unsourced ESR figure is gone".
- `src/__tests__/electrolyticCard.test.ts` - "the datasheet link is the live Nichicon UVR sheet".
- `src/__tests__/golden/circuits.test.ts` - "RC charge, R=10k C=10uF (tau 0.1 s): within 5 percent of 5(1-e^(-t/tau)) at 0.2 s, 0.4 s, 1 s".

## Known limits

- Ideal: no ESR, no tan delta loss, no leakage (the sheet allows 0.03CV after 1 minute), no tolerance, no temperature behaviour.
- No rated voltage on the part, so no overvoltage warning. Reverse voltage only warns; the capacitor keeps acting as a normal capacitor.
- The catalog slider range is 1 to 4700 uF, narrower than the series.
- Numerical floor: the capacitor's companion conductance is never below 1e-7 S (a 10 Mohm path) and C is never below 1 nF in the solver. Only a capacitor under about 2 nF at a 20 ms step can touch the floor, and `src/__tests__/capFloor.test.ts` shows it adds no DC leak (1 nF in series with 100 Mohm reads under 1 mV at steady state) and that 1 nF into 10 Mohm follows 5 x exp(-t/RC) within 3 percent. The floor itself is an engine choice, not a sheet value.
- Windows and macOS are unverified.

## Status

draft, reviewer: pending QA, date: 2026-11-26
