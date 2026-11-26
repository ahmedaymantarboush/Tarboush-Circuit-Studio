# Validation card: VCC 3.3V Rail Source

## Part

- Catalog kind: `power-3v3`
- Manufacturer and part number: generic ideal rail, not a real part. The catalog links a regulator sheet (LM7805 or LM1117); this card does not rely on it.
- Package / dimensions source: none; the two-pin symbol is not a package drawing.

## Accuracy label

`ideal`

## Sources

- No external document. The model is an ideal voltage source, stated below. No datasheet value is used.

## Model

An ideal voltage source of the `voltage` prop (default 3.3 V) on pin OUT, referenced to circuit ground: a source row in the MNA matrix (`power-vcc` in `src/simulation/spiceSolver.ts`). No tolerance, ripple, output resistance, current limit or dropout.

## Test cases

- `src/__tests__/powerCards.test.ts` - "power-5v and power-3v3 hold 5.0 V and 3.3 V at 1 kohm and 1 ohm (no current limit)".
- `src/__tests__/golden/circuits.test.ts` - "ideal 5 V source across 1 ohm sits at 5 V (fixed in p0/solver-core: true MNA source rows)".

## Known limits

- The catalog used to show `MaxCurrent` 1.0 A, which is not from any datasheet and was never enforced. It now shows `CurrentLimit: none (ideal source, not enforced)`. There is no current limit and no overload fault.
- It is not a regulator: no dropout, line or load regulation. See `docs/validation/reg-7805.md` for a regulator model.
- Windows and macOS are unverified.

## Status

draft, reviewer: pending QA, date: 2026-11-26
