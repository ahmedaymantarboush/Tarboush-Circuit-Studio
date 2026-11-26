# Validation card: Power Inductor

## Part

- Catalog kind: `inductor`
- Manufacturer and part number: Bourns SRN6045-101M (catalog part number IND-100uH)
- Package / dimensions source: none. The two pins are a symbol, not a package drawing (the sheet shows a 6.0 mm by 6.0 mm body; not modelled).

## Accuracy label

`ideal`

## Sources

- Bourns SRN6045 series datasheet, https://www.bourns.com/docs/Product-Datasheets/srn6045.pdf (electrical table read), row SRN6045-101M: 100 uH, tolerance 20 percent, test frequency 0.796 MHz, SRF 5 MHz typ, DCR 0.494 ohm max, Irms 0.7 A, Isat 0.8 A (inductance drops 30 percent at Isat). Listed in `docs/ledgers/sources.json`.
- The previous catalog figures (DCR 0.18 ohm, Isat 2.2 A) are not on that sheet row and were replaced with the sheet values.

## Model

An ideal inductor in `src/simulation/spiceSolver.ts`: trapezoidal companion model (backward Euler on the first step after a breakpoint), L from `inductanceMh` if set, otherwise `inductanceUh` in microhenries (default 100). In a DC operating point it is a 0.25 ohm resistor, an engine convention, not a sheet value. No DCR, no saturation, no SRF, no tolerance.

## Test cases

- `src/__tests__/inductorCard.test.ts` - "inductanceUh 100000 (100 mH) with 100 ohm: resistor node 63 percent of 5 V at 1 ms (tau 1 ms)".
- `src/__tests__/inductorCard.test.ts` - "the default 100 uH (tau 1 us) is settled to 5 V at 1 ms".
- `src/__tests__/inductorCard.test.ts` - "inductanceMh still overrides inductanceUh".
- `src/__tests__/inductorCard.test.ts` - "100 uH +/-20 percent, DCR 0.494 ohm max, Irms 0.7 A, Isat 0.8 A".
- `src/__tests__/solverCore.test.ts` - "RL step: resistor node reaches 63% of 5 V after 1 ms (inductor flux, not a resistor)".
- `src/__tests__/solverCore.test.ts` - "RL settles to DC: inductor as short, source delivers 50 mA".

## Known limits

- No winding resistance: the real part has up to 0.494 ohm, so the model overstates current in a DC path and understates loss.
- No saturation: above Isat (0.8 A) the real inductance drops 30 percent; the model keeps L constant and raises no fault.
- No Irms heating limit, no self-resonance at 5 MHz.
- The 0.25 ohm DC operating point value is an engine convention.
- Windows and macOS are unverified.

## Status

draft, reviewer: pending QA, date: 2026-11-26
