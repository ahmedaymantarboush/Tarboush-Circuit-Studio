# I2C pad edges (interpreter path)

Brief 3, 2026-12-02. Sources: UM10204 rev. 6 (protocol and Table 10 timing) and the per-chip ESP-IDF
I2C guides (controller counts, 100/400 kHz bus clocks). Written from spec; no Velxio code.

## What exists now

`src/simulation/esp32sim/i2cPad.ts`:

- `i2cCycleTiming(sclHz, hz)`: SCL period and the UM10204 Table 10 minimums (tLOW, tHIGH, tHD;STA,
  tSU;STA, tSU;DAT, tSU;STO, tBUF) in engine cycles for Standard (100 kHz) and Fast (400 kHz) mode.
  Throws above 400 kHz or when the CPU clock is too low to place edges inside a period.
- `i2cTransactionEdges(segments, opts)`: cycle-stamped SDA/SCL edges for a transaction: START and
  repeated START, 7-bit address + R/W, MSB-first data, per-byte ACK/NACK, STOP. An address NACK on a
  write aborts to STOP with no data clocked, matching UM10204.
- `decodeI2cEdges(edges)`: the inverse, a protocol-state decode (START = SDA falls while SCL is high,
  bits sampled on SCL rising) that needs no clock rate. What any pad observer would see.
- `I2cPadMaster`: one per controller port. Holds the configured bus clock, enforces tBUF between
  transactions, chains a held bus (no STOP) into a repeated START on the next transfer, and releases
  a held bus on `Wire.end()`.

`src/simulation/cPythonRuntime.ts`: `i2cWrite`/`i2cRead` route through the port's pad master when the
engine takes edges, so every Wire transaction emits an edge batch and drives the byte-level
`I2cBus` in the same call: the device state and the edge stream cannot disagree.
`Wire.setClock` re-times the edges; above 400 kHz it clamps to Fast mode with a loud notice (the
ESP32-S3 master caps SCL at 400 kHz too). `Wire.setPins`/`Wire.begin(sda, scl)` set the GPIO-matrix
routing recorded on each batch. `Wire1` exists only on chips with a second I2C controller
(ESP32/S2/S3/P4/H2: 2; C2/C3/C6: 1, per the ESP-IDF guides); on port 1 without `begin(sda, scl)`
nothing is routed, so the transfer NACKs and no edges are emitted.

`src/simulation/simulationEngine.ts`: buffers batches per board (capped at 16384 edges, oldest
dropped with a drop counter) and hands them out through `takeI2cPadEdges(boardId)`.

## Known limits (ledger: interp-i2c-no-pad-edges)

- No multi-master arbitration; no 10-bit addressing.
- A write aborts to STOP on the address NACK, so a mid-write data NACK is not distinguishable from
  an absent device in the edge stream.
- Slave clock stretching is not modelled; the stretch hook logs and proceeds at the master clock.
- Edges are observed state: they are not played into the circuit solver.
- The esp32sim engine path still has no I2C hook at all (`xtensa-bus-parts-no-answer`).

## Tests

- `src/__tests__/esp32simI2cPad.test.ts`: the brief matrix at the unit level (write 1 byte, write 4,
  read 3, repeated START, NACK on absent address, port 1 on different pins, edge times match clock).
- `src/__tests__/i2cPadRuntime.test.ts`: through the real engine on an ESP32-S3: two BH1750s on two
  buses (Wire on GPIO8/9, Wire1 on GPIO1/2), per-port pin stamping, decode agreement with the
  byte-level device, held-bus repeated START, NACK abort-to-STOP, unrouted port 1, setClock re-timing
  and the >400 kHz clamp.
