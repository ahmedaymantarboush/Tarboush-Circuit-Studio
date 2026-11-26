# Validation card: 5.1 V Zener Diode (1N4733A)

## Part

- Catalog kind: `diode-zener-5v1`
- Manufacturer and part number: Vishay 1N4733A (catalog part number 1N4733A)
- Package / dimensions source: none. A two-pin symbol (A, K); the sheet's package is DO-41, not drawn.

## Accuracy label

`generic-model`

## Sources

- Vishay 1N4728A to 1N4761A datasheet, https://www.vishay.com/docs/85816/1n4728a.pdf (page 1 ratings and page 2 table read as images): 1N4733A VZ 5.1 V nom. at IZT 49 mA, ZZT 7 ohm typ at 49 mA, ZZK 550 ohm max at 1 mA, IZM 178 mA max, Ptot 1300 mW, VF 1.2 V max at 200 mA. Listed in `docs/ledgers/sources.json`.

## Model

Forward: a Shockley junction with Vf 0.7 V at 5 mA (shared diode default, n 1.8 assumed; the sheet gives only the 1.2 V maximum at 200 mA). Reverse: a Thevenin branch V = VKNEE + I x ZZT above the knee, with ZZT = 7 ohm (`zenerImpedanceOhm`) and VKNEE = VZ - IZT x ZZT = 5.1 - 0.049 x 7 = 4.757 V (`zenerTestMa` 49), so the voltage is exactly VZ 5.1 V at 49 mA. The earlier model put the knee at VZ with a 10 ohm slope, which read 5.1 V at zero current and 5.6 V at 49 mA. A zener without these two props keeps the old 10 ohm, knee at VZ behaviour.

## Test cases

- `src/__tests__/zenerCard.test.ts` - "at the test current IZT (about 49 mA) the voltage is VZ 5.1 V within 0.05 V".
- `src/__tests__/zenerCard.test.ts` - "dynamic resistance between 25 mA and 49 mA is ZZT 7 ohm typ, within 1 ohm".
- `src/__tests__/zenerCard.test.ts` - "forward at about 200 mA stays at or below the sheet maximum VF 1.2 V".
- `src/__tests__/zenerCard.test.ts` - "catalog specs: VZ 5.1 V at 49 mA, Ptot 1300 mW (not 1 W), IZM 178 mA".
- `src/__tests__/golden/circuits.test.ts` - "zener 1N4733A reverse breakdown: 12 V through 1k (about 6.9 mA) gives 5.1 V - (49 - 6.9) mA x 7 ohm = 4.81 V. DERIVED ..." (a model-derived value, not a sheet value).

## Known limits

- Linear breakdown above the knee only: the model is a straight line through the sheet's two numbers (5.1 V at 49 mA, ZZT 7 ohm). Away from 49 mA it is an extrapolation, not a sheet value: at 6.9 mA it gives 4.81 V and at 1 mA 4.76 V, and the sheet gives no voltage at those currents. The sheet's soft knee (ZZK 550 ohm max at 1 mA, a higher slope at low current) is not modelled, so at low current the real voltage falls faster than the line: the model reads higher than the part, by an amount this sheet does not let us state. Treat any zener reading far from 49 mA as approximate. Tolerance (5 percent), temperature coefficient and leakage (IR 10 uA at 1 V) are not modelled.
- No power or current limit: Ptot 1300 mW and IZM 178 mA are not checked, so a zener without a series resistor is not flagged.
- Catalog Power was 1 W, changed to the sheet's Ptot 1300 mW (JEDEC rates the 1N47xx at 1 W; this sheet says 1300 mW with leads at ambient). Only this sheet was opened.
- The 7 ohm and 49 mA figures are for the 5.1 V part; another zener value needs its own props.
- Windows and macOS are unverified.

## Status

draft, reviewer: pending QA, date: 2026-11-26
