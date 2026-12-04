# esp32sim bus hook ABI (design contract)

Status: design contract, written before implementation so the lead and Sim build against the
same shape. No code in this slice. Owner of the engine patch and ABI: mcu-emulation. Owner of
the part models the app side drives: simulation (Sim). The lead integrates.

Closes the engine/ABI half of known gap `xtensa-bus-parts-no-answer`; the mapping and per-bus
state stay in docs/notes/xtensa-peripheral-map.md.

## Ground rules (from the lead and Security, and from how the app already works)

- The engine changes ship as a repo patch file (patch 0007), listed with sha256 in
  `engines/esp32sim/pin.json`. Local only; no upstream PR without the owner.
- Written against the lead's rebased tree (six patches onto upstream bb830068), not the old
  pin b27f72a. Nothing here depends on the rebase; the engine mechanisms it names exist at
  both commits (the lead's read: upstream adds no UART/I2C/SPI/device exports to the wasm ABI,
  so the ABI itself is ours in either tree).
- Upstream #417 bounds seven buffers that grew for as long as a board runs. Every buffer this
  hook adds is bounded from day one, and every drop is counted and readable.
- No invented data. A question the app has not answered is never ACKed, filled with 0xff, or
  dropped silently. The engine waits, or the run stops with a visible cause.
- New exports are optional at the app: presence-checked per export (the `typeof x ===
  'function'` pattern wasmEmu.ts already uses for `esp32sim_out_*`). `REQUIRED_EXPORTS` in
  moduleAbi.ts does not change, so an engine build without the hook still loads and behaves
  as today (console UART only, parts silent).

## What the engine already has (mechanism this hook exposes, not new models)

At both pins, the chip buses decode real routing and call a board hook; the wasm ABI just
never exposes it:

- UART: `BoardModel::uart_tx(cycle, UartRoute, byte)` fires per TX-FIFO write with the route
  decoded from the GPIO matrix and IO_MUX (native U0TXD/U0RXD routes included) and the baud
  read back from the CLKDIV and clock-source registers. `BoardModel::uart_rx(cycle)` is
  polled at device ticks; delivered bytes enter the RX FIFO of the UART whose `rx_pin`
  matches, a baud mismatch outside 3% raises FRM_ERR, unrouted input is dropped
  (esp-soc/src/uart.rs, esp32s3/src/bus.rs:604,1022, esp32/src/bus.rs:333,662;
  cli/tests/uart_endpoint.rs exercises all of it).
- I2C: the controller model runs the IDF command list against attached `I2cDevice`s
  (byte-level `start`/`write`/`read` with ACK returns, esp-periph/src/i2c.rs:12-27).
  A board attaches devices through `BoardModel::i2c_devices()`.
- SPI: `BoardModel::spi_transfer_pins(host, SpiPins, tx, rx_len) -> Vec<u8>` answers one
  complete transaction with physical routes (esp-soc/src/board.rs); GP-SPI is CPU-driven
  phases, transaction-level.
- Camera: `BoardModel::set_camera_picture(RGB888)` / `camera_frame()`; the LCD_CAM engine
  pumps frames from GDMA RX as the upstream boards do.
- ADC: patch 0001 already exposes `esp32sim_adc_set_raw` (one static 12-bit count per pad).
  The engine's continuous sources (`analog_set` with `AnalogSource`) are not in the ABI.

## The one transport pattern

Two directions, both already familiar in the app:

- Engine to app: fixed-size records in an engine-owned buffer, drained with
  `take`/`ptr` pairs exactly like `esp32sim_gpio_events_take`/`_ptr` (patch 0001).
- App to engine: `push`-style functions that queue bounded input for the next device tick.

## UART (slice 1)

Engine patch 0007 adds a wasm-side board wrapper (it delegates to the named board and opts
into `uses_uart_pins`) plus these exports:

```
esp32sim_uart_tx_take(e) -> u32            record count; buffer valid until the next take
esp32sim_uart_tx_ptr(e) -> *const u8
    record, 32 bytes LE:
      u64 cycle        bus cycles (ref_hz base, same epoch as gpio events)
      u64 tx_pins      bit per GPIO the byte transmits on (matrix fan-out + native)
      u32 baud         configured baud at the FIFO write; 0 = none configured
      i32 rx_pin       the UART's routed RX pad, -1 = unrouted
      u32 port         0..2
      u32 byte         the byte
esp32sim_uart_rx_push(e, pin u32, baud u32, ptr, len) -> u32
    accepted byte count (short count = queue full; the caller keeps the rest and it counts
    the loss). Bytes are delivered at a later device tick to the UART whose route's rx_pin
    is `pin`. A baud mismatch raises FRM_ERR on that UART (engine behaviour, kept: it is the
    honest answer a real mismatched wire gives). A pin no UART listens on drops the bytes and
    counts them.
esp32sim_uart_drops(e, which u32) -> u32   cumulative counters: which 0 = tx-record overflow, 1 = rx
    drops (unrouted pin or full queue). Two u32 reads, not one u64: an i64 return arrives over the JS
    boundary as a BigInt and every counter consumer here is a u32.
```

Bounds: TX buffer 65536 records (2 MiB; a 100 ms batch at 115200 baud is ~1150 bytes, so
overflow means the app stopped draining - it drops oldest-complete records and counts). RX
queue 64 KiB total across pins.

App side (worker + uartRoute.ts, Sim's part models):

- When the exports exist, the pad framing source switches from "console text at a guessed
  baud on the board's U0TXD default" (today, uartRoute.ts DEFAULT_CONSOLE_BAUD) to the TX
  records: real byte, real baud, real pad set per byte. The console stream keeps feeding the
  serial monitor unchanged; the monitor text and the part feed no longer share a guess.
- A part's answer (Sim's model, e.g. the NEO-6M's NMEA stream) goes back with
  `esp32sim_uart_rx_push(partTxGpio, partBaud, bytes)`. The worker knows the pad from the
  net and the baud from the part's config; the engine's own route match + FRM_ERR rule is
  the check that the wiring and baud are right.
- Evidence bar for slice 1: real firmware (an IDF/Arduino build, not a register poke) on
  UART1 rerouted to GPIO17 at 9600 writes bytes; the TX records show pin 17 at 9600; a
  NEO-6M wired to that net receives them; its answer pushed through rx_push is read by the
  firmware from the RX FIFO. On the real engine, on this repo's test path
  (src/__tests__/esp32simUartPadWasm.test.ts is the pattern).

## I2C (slice 2, the spike; this is the open design question)

The recorded question (xtensa-peripheral-map.md): one advance runs a batch of engine cycles
and the app only sees results after it returns, so an app-side slave cannot ACK inside the
batch that carries the transaction. Options considered:

- A. Engine-side generic register-file device configured over the ABI. No round trip, but it
  duplicates the app's 18 TS models in Rust and cannot carry behavioural models (measurement
  timing, FIFOs, state machines). Rejected as the primary mechanism.
- B. Yield-and-answer. The engine's I2C model suspends at the byte that needs an app-side
  device, the run returns early (precedent: `take_host_event` + `RunUntil::Yield` in
  esp-soc/src/soc.rs), the app answers from the TS model, the next run resumes the
  transaction. Chosen for the spike. It keeps Sim's TS models the single source of truth and
  makes the ACK the part's real answer per byte.
- C. Post-decode SDA/SCL edges after the batch. Already rejected in the mapping note: the
  firmware read its NACK/0xff inside the batch, so a late answer changes nothing.

ABI shape for B (final record fields are the spike's to confirm):

```
esp32sim_i2c_attach(e, bus u32, addr u32) -> u32     0 ok; 1 bad bus/addr; 2 table full (16 devices)
esp32sim_i2c_detach(e, bus u32, addr u32)
esp32sim_i2c_req_take(e) -> u32  /  esp32sim_i2c_req_ptr(e) -> *const u8
    request record, 32 bytes LE:
      u64 id           correlation token the answer echoes
      u64 cycle
      u32 bus          0..1
      u32 addr         7-bit
      u32 op           0 = start(write), 1 = start(read), 2 = data byte written, 3 = data byte requested, 4 = stop
      u32 byte         the byte for op 2, else 0
      u32 seq          transaction sequence number (a repeated start keeps it)
      u32 _pad
esp32sim_i2c_answer(e, id u64, ack u32, byte u32) -> u32
    0 accepted. ack=0 NAK, 1 ACK; byte is the data for op 3. Answering an unknown id is an
    error (return 1), never silently ignored.
```

Honesty rules: while a request is unanswered the engine does not clock further bytes of that
transaction; `esp32sim_run` returns a distinct stop code when it is parked on one, and the
worker treats a run that cannot resume as a visible fault, not as a NACK. If the app detaches
or the board resets with a transaction parked, the engine completes it as NACK + bus free
(what silicon shows when a device is removed mid-transfer) and counts it.

Spike questions to answer with measurements, not opinions: suspend/resume exactness at byte
boundaries in the command-list model; interrupt and timeout state while parked; repeated
starts; 10-bit addressing (not modelled upstream - stays a gap, recorded); worker round-trip
cost per transaction at 100/400 kHz and what that does to a 60 fps solver frame.

## SPI (hook shape only; owner decision recorded before a slice)

`spi_transfer_pins` already delivers whole transactions with routes; the answer (MISO) must
return inside the same call, so this is the I2C problem at MHz clocks. Shape, if the owner
approves a slice:

```
esp32sim_spi_attach(e, host u32, cs_pin u32) -> u32
esp32sim_spi_req_take/ptr                          (cycle, host, pins, tx bytes, rx_len, id)
esp32sim_spi_answer(e, id, ptr, len)
```

Same yield-and-answer pattern as I2C, parked after the TX phase and before the RX clocks.
The spike question is cost: an SD card at 20 MHz cannot yield per transaction in real time,
so SD likely needs an engine-side model (as the classic adapter's sd.ts stays TS-side on the
interpreter path). That decision is recorded as the owner's, with the I2C spike's numbers as
input. Not part of slices 1-2.

## Camera (hook shape)

```
esp32sim_camera_set_picture(e, w u32, h u32, ptr) -> u32   RGB888, w*h*3 bytes
```

Maps to `BoardModel::set_camera_picture`; the engine's camera engine then produces frames in
the sensor's register-selected format as upstream boards do. The app side is Sim's ov2640
part (its "scene" is the source). A part reading frames without a picture set gets the
engine's existing synthetic pattern, labelled as today (gap s3cam-no-fps-limit-synthetic-frames
stays open).

## ADC (hook shape)

`esp32sim_adc_set_raw` (patch 0001) already injects a static count. The missing piece is a
time-varying source: `esp32sim_adc_set_source(e, pin, kind, ...)` over the engine's
`AnalogSource`. Deferred until a part needs more than a static count; no slice proposes it
now.

## Discovery and versioning

Per-export presence checks, no version counter: the app probes each export it uses and falls
back per feature (UART records absent -> today's console-text framing; i2c attach absent ->
today's silent NACK, which the app labels). moduleAbi.ts REQUIRED_EXPORTS stays unchanged.

## Test and evidence plan per slice

- Tests first, with an observed red before the implementation, per the standing rule.
- Mutation checks on the engine patch (drop the route decode, drop the baud match, drop the
  bound) each produce red tests.
- wasm rebuilt from the patched tree and its sha256 confirmed against the cargo artifact
  before any app-side test trusts it (the stale-wasm lesson).
- The static gate runs on the exact sha pushed
  (`ESP32SIM_DIR=... node scripts/gate.mjs --only=static`, `GATE PART PASSED`).
- Windows, macOS and real hardware stay UNVERIFIED.

## Baud check limits (app side, ledger text)

- A part with no Baud spec in its catalog entry (SIM800L, MAX485, DFPlayer today) receives any baud. A wrong
  baud is NOT detected for it. The missing spec is a catalog gap, not a model decision.
- `uartPartBauds` takes every number in the spec string. A range such as "9600-57600" or "up to 3 Mbps" parses
  to the wrong set (it fails safe: toward not-delivered, never toward a false delivery).
- An HC-05 at 115200 is refused unless `props.baud` says so.

## Result semantics of a part answer push (app side)

`accepted: N` is the engine's count. `null` = the worker has no UART hook. `'unconfirmed'` = the bytes were posted
but no answer came (the 256-pending cap, or the worker went away): logged "not confirmed", and a late result is
still honoured. Held log lines are flushed on the next drain even when nothing new arrives.

## Implemented as patch 0007 (engine side), and what was and was not verified

- `esp32sim_uart_rx_push` accepts bytes only when some UART's RX is routed to the pad right now (the chip's own `uart_route`
  per port, exposed as `SocBus::uart_rx_routed`). Otherwise it returns 0 and the bytes are counted in `esp32sim_uart_drops(e, 1)`;
  a chip that cannot say is treated the same. A nonzero return means queued for that UART, not read by the firmware. `drops(1)`
  therefore counts queue-full and unrouted-pad refusals together. (An earlier draft let an unrouted push return "accepted" with
  nothing counted; that would have made the app print "Delivered" for bytes no UART could see. It was reproduced on a built
  mutant wasm and the real-firmware test killed it.)
- The wrapper (`esp-soc/src/uart_hook.rs`) is installed on the S3, classic ESP32, C3 and C6. Only the S3 has been exercised
  (crate tests and a real-firmware run). Classic, C3 and C6 compile with it and are UNVERIFIED beyond that. The P4 and S31 have
  no hook: their exports return no records and refuse and count every push.
- The firmware used as evidence (`firmware/uart/uart.c`) is bare-metal C built with the pinned Xtensa toolchain: real compiled
  code doing real register accesses on the real S3 engine. It is NOT an IDF or Arduino build. This repo has no IDF build path
  (the only firmware builder is the register-level one in `scripts/xtensa-blink.mjs`, and IDF is not fetched or pinned), so an
  IDF run is not available here. The NEO-6M side in that test is the app's router and inbox plus a fixed answer, not Sim's
  response model.
- `src/__tests__/esp32simUartHookWasm.test.ts` fails, naming the missing path, under `ESP32SIM_REQUIRED=1` when the engine lacks
  the hook exports, the ROM, the JIT host or the pinned toolchain directory. It skips loudly otherwise.
