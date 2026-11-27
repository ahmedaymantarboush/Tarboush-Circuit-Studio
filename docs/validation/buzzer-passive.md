# Validation card: Passive Piezo Buzzer (Murata PKM13EPYH4000-A0)

## Part

- Catalog kind: `buzzer-passive`
- Manufacturer and part number: Murata PKM13EPYH4000-A0 piezoelectric sounder. JUDGMENT CALL: the catalog had no part (PIEZO-PAS, linked to a Murata product category page, specs "20 Hz to 10 kHz, 85 dB" backed by nothing). Murata's PKM13EPYH4000-A0 is the common 12.6 mm passive piezo disc and has a sheet that opens, so the part is now named as that, visibly, in the name and the part number. A different passive buzzer has its own capacitance: set `capacitanceNf`.
- Package / dimensions source: none. A two-pin symbol (+, -); the sheet's 12.6 mm body is not drawn.

## Accuracy label

`generic-model`

## Sources

- Murata specification JGB40-1586A (issued 2017-12-26), https://doc.platan.ru/pdf/datasheets/murata/SPEC-PKM13EPYH4000-A0.pdf_1517839212000.pdf (a third-party mirror of the Murata document; pages 1, 2 and the dimension drawing read): maximum input +-15.0 V o-p, capacitance 5.5 nF +-30 percent at 1 kHz, SPL 70 dB min at 0.1 m (+-1.5 V o-p, 4 kHz square). Listed in `docs/ledgers/sources.json`.

## Model

A 5.5 nF capacitor between the two pins (`capacitanceNf`), using the same trapezoidal transient stamp as `capacitor` (the stamp, state update and sub-stepping check now use one `isCapLike` test). There is no DC path and no steady current. The old model was a 180 ohm resistor with a flat 12 mA added to the supply total. The 12 mA is gone; nothing is added to the supply total for this part. It still reports `active` when the voltage across it exceeds 1.5 V (unchanged, a display flag for the audio toggle). A warning appears above the sheet maximum input of 15 V (`maxInputV`).

## Test cases

- `src/__tests__/passiveBuzzerCard.test.ts` - "there is no DC path: 5 V through 1 kohm settles at the full 5 V across the piezo (the old 180 ohm model read 0.76 V)".
- `src/__tests__/passiveBuzzerCard.test.ts` - "it charges with the sheet capacitance 5.5 nF: through 1 Mohm, after 5 ms the voltage is 5 x (1 - exp(-5 ms / 5.5 ms)) = 2.99 V within 0.2 V".
- `src/__tests__/passiveBuzzerCard.test.ts` - "the steady DC draw is not a flat 12 mA: with 5 V settled, the total supply current is under 1 mA".
- `src/__tests__/passiveBuzzerCard.test.ts` - "a piezo wired between a series resistor and ground, both pins connected, is not flagged as a short or a floating subcircuit".
- `src/__tests__/passiveBuzzerCard.test.ts` - "above the sheet maximum input of 15 V o-p a warning names 15 V; 14 V gives none".
- `src/__tests__/passiveBuzzerCard.test.ts` - "a single coarse 5 ms frame through 1 Mohm (dt close to tau 5.5 ms) still lands on the exact 2.98 V, not the 2.38 V of one backward-Euler step: the piezo takes the reactive-element time stepping".
- `src/__tests__/passiveBuzzerCard.test.ts` - "a piezo with only one pin wired is a floating subcircuit (DC-open like a capacitor), and says so".
- `src/__tests__/passiveBuzzerCard.test.ts` - "a diode charging the piezo (1 Mohm bleed, 1 ms frames) never rings above the 5 V source: the stiff diode cut-off is caught for the piezo like for a capacitor".
- `src/__tests__/passiveBuzzerCard.test.ts` - "specs and link: PKM13EPYH4000-A0, 5.5 nF +-30 % at 1 kHz, 15 V o-p max, 70 dB min; no 85 dB or 20 Hz to 10 kHz".
- `src/__tests__/passiveBuzzerAlternating.test.ts` - "steady 5 V from a pin stays silent", "a PWM pin sounds, directly and through a series resistor", "a one-way ramp never reverses", transistor-switched BJT and MOSFET cases, the 48-net loud fault, unrelated grounded transistors, a P-channel high-side switch and more.

## Known limits

- A pure capacitor. A real disc has a mechanical resonance (the part number suggests about 4 kHz, but the pages read do not state it), series resistance and acoustic output; none are modelled, and no sound is produced by the simulator itself.
- The 5.5 nF value has a +-30 percent tolerance, not modelled. The 15 V limit is peak to peak and checked as the instantaneous voltage across the part.
- The charge and discharge current of a drive signal is real but small (C dV/dt); it is not added to the supply total.
- The `active` display flag follows an alternating drive, not a DC level: a differential swing between the two terminals of at least 1.5 V (the sheet's SPL test level, +-1.5 V o-p), computed by superposition over the resistor network: each PWM pin (what `tone()` sets, duty 0.5; the node solve holds only the mean) is taken alone at its peak with ground, supplies and other pins held fixed, so a rail bias adds nothing and dividers to a rail or ground attenuate; or a terminal voltage that reverses by more than 0.5 V between frames (held 0.1 s). Steady DC and a one-way ramp are silent. Only resistors are in the network (other parts on those nets are ignored), the 5.5 nF load is left out so a swing through very large resistors is overstated, the largest pin counts. A piezo switched by a transistor (the transistor's C/E or D/S must sit on one of the piezo's own non-fixed terminals, never on ground or a supply net; BJT base or MOSFET gate reached by a PWM net with at least 0.7 V of swing for a BJT, the part's `vth` for a MOSFET) reads the on-state voltage as the swing (the larger of the mean-solve voltage across the piezo and the span from the transistor's far switched pin to the piezo's other terminal, so a half-on PMOS still reads its full rail); that is an estimate and an info fault `buzzer-switched-estimate-<id>` says so. Known limit: a piezo wired from the transistor's collector node (a pull-up load net) to ground toggles between about 0 and 5 V on real hardware but reads silent here, with no fault, because the on-state span is 0 (the emitter is on GND and the piezo's other terminal is GND, so the transistor switches only the piezo's own + terminal) and the mean solve is about 0.06 V; pinned by an `it.fails` test. A network above 48 unknown nets raises a warning fault `buzzer-swing-unsolved-<id>` and reads silent. Two PWM pins on the two terminals each count at full peak with no phase, so a bridge drive with equal duty reads active (conservatively, even in phase). The frame-to-frame rule samples at the frame rate, so a source faster than the frame rate can alias; the 0.5 V and 0.1 s values are not sheet values. The simulator makes no sound itself.
- Frames far longer than the time constant (for example a 10 ms frame with 1 kohm and 5.5 nF) can end in a "did not converge" fault. A ceramic capacitor does the same, so this is a solver limit shared with all capacitors, not specific to the piezo.
- The sheet is read from a third-party mirror, not murata.com.
- Windows and macOS are unverified.

## Status

draft, reviewer: pending QA, date: 2026-11-26
