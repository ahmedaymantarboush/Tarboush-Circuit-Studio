# Validation card: Axial Resistor

## Part

- Catalog kind: `resistor`
- Manufacturer and part number: generic axial resistor (catalog part number RES-AXIAL-1/4W). The catalog links a Yageo CFR datasheet; this card does not rely on it.
- Package / dimensions source: none. The two pins A and B are a symbol, not a package drawing.

## Accuracy label

`ideal`

## Sources

- No external document. The model is Ohm's law, stated below. No datasheet value is used.

## Model

A linear conductance 1/R between pins A and B in the MNA matrix (`stampResistor` in `src/simulation/spiceSolver.ts`), R taken from the `resistance` prop in ohms (default 220). The value is exact: no tolerance, no temperature coefficient, no power limit, no parasitic inductance or capacitance. When the noise option is on, a Johnson-Nyquist noise current is added (see `src/__tests__/noiseModel.test.ts`).

## Test cases

- `src/__tests__/golden/circuits.test.ts` - "divider 10k/10k from 5 V gives 2.5 V".
- `src/__tests__/golden/circuits.test.ts` - "divider 1k/3k from 5 V gives 3.75 V (unequal ratio)".
- `src/__tests__/golden/circuits.test.ts` - "ideal 5 V source across 1 ohm sits at 5 V (fixed in p0/solver-core: true MNA source rows)".
- `src/__tests__/noiseModel.test.ts` - "off: every frame is exactly the clean divider value".

## Known limits

- The catalog shows Power 0.25 W, Tolerance +/-5 percent and TempCoeff +/-200 ppm/C. None of these is modelled and none was verified against a datasheet page for this card. No power-rating fault is raised for an overloaded resistor.
- No self-heating, no voltage coefficient, no high-frequency behaviour.
- Windows and macOS are unverified.

## Status

draft, reviewer: pending QA, date: 2026-11-26
