# Validation card: Variable Bench Power Supply

## Part

- Catalog kind: `bench-psu`
- Manufacturer and part number: generic ideal adjustable supply, not a real part. The catalog links the TI LM317 sheet; this card does not rely on it and takes no number from it.
- Package / dimensions source: none; the two-pin symbol (+, -) is not a package drawing.

## Accuracy label

`ideal`

## Sources

- No external document. The model is an ideal voltage source, stated below. No datasheet value is used. The 1.2 V to 24 V slider range is a user interface choice, not a rating.

## Model

An ideal voltage source of the `voltage` prop (default 5.0 V) between pin A (+) and pin B (-): a source row in the MNA matrix (`power-vcc` in `src/simulation/spiceSolver.ts`), pin B as the reference. No output resistance, ripple, tolerance, current limit, constant-current mode or sag.

## Test cases

- `src/__tests__/powerCards.test.ts` - "bench-psu: ideal adjustable source, + pin at the voltage prop at 1 kohm and 1 ohm".
- `src/__tests__/powerCards.test.ts` - "rails and the bench supply show no MaxCurrent or numeric current limit, since none is modelled or sourced".

## Known limits

- The catalog used to show `CurrentLimit: 3.0 A`. That was not from a datasheet and was never enforced. It now says none, not enforced.
- A real bench supply has a current limit knob and a CC mode; neither exists here. A 1 ohm load on 24 V draws 24 A without a warning.
- Windows and macOS are unverified.

## Status

draft, reviewer: pending QA, date: 2026-11-26
