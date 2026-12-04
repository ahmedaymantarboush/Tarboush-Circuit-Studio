# UART part interface (decisions for the part models)

Status: design decision, no code. Owner: integration (lead). Sim writes the part models against this, MCU's engine
side is docs/notes/esp32sim-bus-hook-abi.md. Reuses what exists: `src/simulation/esp32sim/uartRoute.ts`
(`buildUartLinks`, `UartPadRouter`, `drainBoardPad`, the 64 KiB bounds) and `uartPad.ts` (`decodeUartEdges`).
Windows, macOS and real hardware: UNVERIFIED.

## 1. Byte handoff: the router calls a handler registered by compKind

```ts
interface UartPartContext { compId: string; boardId: string; refHz: number; baud: number; gpio: number }
interface UartPartModel {
  /** Called by the router in drain order with bytes the board sent, and the engine cycle (ref ticks) of the LAST byte. */
  receive(bytes: Uint8Array, lastByteCycle: number, ctx: UartPartContext): void;
  /** Called by the engine once per step AFTER receive. What the part wants to transmit now. Never called re-entrantly from receive. */
  take(nowCycle: number, maxBytes: number): { bytes: Uint8Array; baud: number } | null;
  /** Loss the part itself knows about (its own queue), shown next to the router's counts. */
  lost(): number;
}
registerUartPart(compKind: string, make: (ctx: UartPartContext) => UartPartModel): void;
```

The router owns the call; a part never pulls an inbox. `UartInboxView` keeps filling as the debug view.
Reply bytes are returned from `take`, not pushed from inside `receive`, so a part cannot loop back into the engine inside one drain.

## 2. Transmit path: router send, not pad edges

With the hook (MCU's `esp32sim_uart_rx_push(partTxGpio, partBaud, bytes)`) the part's bytes go to the engine, which frames them,
delivers them to the UART whose rx pad matches and raises FRM_ERR on a baud mismatch (the honest answer of a wrong wire).
`uartFrameEdges` is NOT used to feed the engine. Without the hook (an engine build that lacks it) parts are receive-only, as today;
a part that cannot answer says so (no invented reply).

## 3. Time base: engine cycles

Records carry the engine cycle on the reference clock (240 MHz ticks, `refHz`). A part schedules its behaviour in engine time:
a reply due `d` seconds after a request is sent when `nowCycle >= requestCycle + d * refHz`. Never the solver dt (0.02 s): that only
decides how soon the next drain can deliver. Baud-accurate timing therefore holds at any sim speed.

## 4. Cadence and backpressure: per engine step, never stall

Stepping is once per runner step (chunks of at most MAX_CHUNK_MS = 20 ms of sim time), where `routeUartPads` already runs.
Nothing stalls the engine. Every loss is counted and shown:
- engine TX records: more than 65536 undrained records drops the oldest complete ones, counted (`esp32sim_uart_drops(0)`);
- per-drain bound 64 KiB per link: the excess drops, `UartDelivery.dropped`;
- part inbox 64 KiB: oldest drops first, `UartInboxView.overflow`;
- reply path: `rx_push` short count leaves the rest in a 64 KiB per-part outbox; past it the newest drop and `lost()` counts them;
- a part that has a nonzero loss must not word its output as a complete conversation (for example "N bytes lost" next to the log).

## Part model facts (generic-model, review round 4)
- `lost()` is one unit: reply bytes the part wanted to send and could not hold. Input a part discarded is counted apart (`inputDropped()`). The router carries a part's `lost()` across a power-off cut (`replyStats().lost`), and counts what the part still held (`queued()`, optional) in `cut`.
- NEO-6M: with lat/lon missing, non-numeric or out of range (outside -90..90 and -180..180) it sends no-fix sentences (GGA quality 0, 00 satellites; RMC status V), never a clamped fix. Its baud is a fixed 9600.
- SIM800L: a command ends only at a carriage return; a line feed alone never ends one. The sent-SMS log keeps the first 64 messages and counts the rest (`smsDropped()`). Replies use the board's baud.
- DFPlayer: replies are always sent at a fixed 9600 baud, whatever baud the board uses. Play track 0 is rejected (no state change, no acknowledgement, counted).

## Records path drives the part models
With the engine UART hook (records path), `SimulationEngine.routeUartPads` calls `UartPadRouter.driveRecordParts` after routing: `receive` once per part that has bytes (record order, record cycle and baud), then `take` once per live part every step (a GPS talks without input), and the bytes go out through `partUartTx` at the baud `take()` returned. Times are ref ticks (the engine cycle counter, `guestClockHz`); with no clock the parts are not driven and the log says so. `partUartTx` returning true means handed to the engine, not delivered: `replyStats().handed` counts it, `delivered` stays 0 on this path, and delivery shows only in the engine's own result log line. A refused send is counted in `refused` and not retried. A part that lost power is cut (its held bytes counted in `cut`) and starts fresh at power-on. Fake-engine tests only: no real firmware read a reply through this path. Windows, macOS, real hardware: UNVERIFIED.

### Records path: faults, floods, boards (review)
- A part model that throws in its factory, `receive` or `take` does not stop the engine step: the exception is caught, `replyStats().faulted` counts it, one log line names the part and the site, and the part is quarantined (its model dropped, its `lost()` kept). It is not driven again until its next power-on after a power-off; a part that never loses power stays stopped for the run. Other parts keep being driven.
- A part is handed at most 16 KiB (`UART_PART_RECEIVE_STEP_MAX_BYTES`) per step; the rest is counted in `rxDropped` and logged. The SIM800L and DFPlayer output queues keep a running byte count (the per-byte re-sum made a 64 KiB input cost about 0.6 s; it is now about 21 ms for 64 KiB and 2.6 ms for the 16 KiB cap, measured on this 1 vCPU Linux host; other machines unverified).
- A part is driven by one board only, the first board that drove it, because each engine counts its own ref ticks. Bytes from another board to the same part are not given to it and are counted in `otherBoard`. The part context (`refHz`, `gpio`, `baud`) is one shared object refreshed on every step.
- Ownership is re-derived on every pass: a part whose owner board has no runner, or whose wiring no longer reaches that board (rewired at runtime, TX target or a link built from the current project), is released (its held bytes counted in `cut`, its `lost()` kept) and the board that now drives it starts a fresh model. Whether a part is still wired to its owner board is recomputed from the current project on the pads that board's links used (cached per project and its wires and components arrays), so an unrelated edit with an idle firmware keeps an RX-only part's state; only a positive loss of the wire releases it. The target cache cannot see an in-place `wires.push` on the same array; the app replaces the project object on every edit and nothing in `src` pushes in place.
- `queued()` and `lost()` that throw or return nonsense count as 0 everywhere (cut, `replyStats`). Project edits (`updateProjectTopology`) do not clear the router; creating the runners (`initRunners`) does, because new engines count cycles from zero.

## MAX485 and the direction pin (generic-model)

- `UartPartContext.pinVolts(pinId)` is optional and pull-style like props: the solver voltage on one of the part's own pins, read when needed, never cached. The engine (`wiredPinVolts` in simulationEngine.ts) hands `undefined` for a pin with no wire (the solver reports 0 V there, which is not a driven low), and a part treats `undefined` as floating, never as 0 V.
- MAX485 (`max485-rs485`): DI is the driver input (board TX, `uart_rx`), RO the receiver output (board RX, `uart_tx`), DE/RE a gpio. High (>= 2.0 V) is transmit, low (<= 0.8 V) is receive, floating is receive, in between holds the previous direction (the datasheet leaves it undefined). Direction is sampled once per `receive()` call, so a change takes effect with a one-step lag; counters only (`diAccepted`, `diIgnored`). The part never sends: no A/B side exists in the catalog. Receiver fail-safe: an open receiver input reads logic-high (datasheet General Description, a family statement); nothing is claimed about an idle or undriven terminated bus.
- Test evidence: the real SimulationEngine with a fake runner. No real firmware ran against the MAX485. Windows, macOS, real hardware: UNVERIFIED.
- Baud: SIM800L autobauding accepts only the 8 listed rates (1200, 2400, 4800, 9600, 19200, 38400, 57600, 115200); the model does not require the host to send A/a first and does not check 8N1. The MAX485 carries `maxDataRate`, never `Baud`.
