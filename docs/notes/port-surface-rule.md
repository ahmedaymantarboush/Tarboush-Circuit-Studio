# The rule for a simulated peripheral against its port's own surface

Opened 2026-12-10. Applies to every emulated module in the engine, not only `machine.Pin`: anything that mimics a MicroPython port's object must match that port's own type table, and must fail the way the port fails.

Three parts, in order of how much damage the mistake does:

1. **A member the port has and the sim lacks** may be refused, and the refusal must say it is not modelled and name the port. A refusal that says "not modelled" teaches the reader that the simulator is incomplete; that is honest and acceptable.
2. **A call the port rejects** must be rejected here with the same class of exception and the port's own text. Not a notice and a zero. A program that runs here and dies on the board is the worst outcome of the three, because it teaches the wrong thing and the person finds out on hardware.
3. **A member the sim has and the port does not** is a defect to remove, not to keep behind a notice. `p.deinit()` on a Pico is the example: `AttributeError: 'Pin' object has no attribute 'deinit'` on the board, a zero and a notice here, so a program written here cannot be run on the board.

Two more rules that this unit produced, and that belong with the three:

4. **A write is a write.** Where a port's write call sets an output latch and leaves the direction alone, the sim must not set a direction. Measured 2026-12-10: rp2 `machine_pin_call` is `gpio_put(self->id, value)` for an ordinary pin (`ports/rp2/machine_pin.c`), esp32 `machine_pin_call` is `gpio_set_level(index, ...)` (`ports/esp32/machine_pin.c`), and neither touches direction. The one exception on rp2 is an open-drain pin, where `gpio_set_dir(self->id, 1 - value)` means the direction *is* the output state.
5. **Every printed field comes from the state, not from the call that last ran.** A print that reads a mode flag set by the setter will disagree with the port as soon as two calls write different parts of the pad, which is how a PWM pin came to print IN and a released PWM came to print IN.

Where this was measured: the pin surface and the print formats of rp2 and esp32 were read from their port sources on 2026-12-10 and are recorded in `docs/notes/pad-state-model.md`, with the state each operation writes.

The ledgers carry the gaps these rules imply for specific ports (`fw-mpy-pin-*` rows); this note carries the rule itself so the next unit reads it before choosing a shape.
