# Analog drive hook (solver)

A component pin can be driven from outside the solver through the same pin-drive map the MCU pins use, keyed `${componentId}:${pinId}` (not a board pin):

- `mode: 'dac'`, `dacVoltage`: a voltage source of that many volts above the part's `refPin` (ground when `refPin` is absent). With `seriesOhm` above 0 and finite it is a Norton source behind that resistance (floored at 0.01 ohm like every resistor); otherwise it is ideal.
- `mode: 'load'`, `loadOhms`, `refPin`: a resistor from the pin to the reference pin (floored at 0.01 ohm).
- No entry: the pin is Hi-Z.

Ignored entries: a `refPin` the part does not have, both terminals on one net (the same pin, or pins joined by wires; an ideal `dac` above 0.4 V there also raises a critical short fault), a `dac` voltage that is NaN or beyond 1000 V, a `load` without a finite positive resistance or without `refPin`.

Relative sources get their own matrix rows (V(pin) - V(ref) = volts, with the current returning through the reference pin). They are outside the ground-referenced short and contention checks. A relative source whose two pins are already held by fixed supplies is checked once (contradiction above 0.6 V raises a critical fault) and adds no row. Two relative sources on the same unordered pin pair are compared with the sign flipped for the reversed orientation: a disagreement above 0.6 V raises a fault and the second is dropped. Timers, regulators and logic outputs count as run-time levels and are not judged.

Tests: `src/__tests__/analogDrive.test.ts`. Known limits are in the ledger entry `analog-drive-hook-limits`.
