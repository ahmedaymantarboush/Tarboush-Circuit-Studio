# UART hook records to Sim's part models: the contract the hook side needs

Status: proposal from the engine/ABI owner. Nothing here is implemented. Windows, macOS and real hardware: UNVERIFIED.
Branch base: p0/xtensa-uart-hook-app-v2 (7b432ebe). Related: docs/notes/uart-part-interface.md, docs/notes/esp32sim-bus-hook-abi.md.

## The gap (measured)
On the hook records path, `routeUartTxRecords` ends in `router.deliverTo(link, bytes)`. That fills the per-component
inbox only. It never calls the registered `UartPartModel.receive`, and nothing calls `take`. `receive` runs only inside
`UartPadRouter.drain()` (the console-edge path). So a part model registered with `registerUartPart` does not see bytes
from a hook engine and cannot answer through it. The console-edge fallback passes the runner without `pushUartRx`
(parts receive-only there, no reply claimed).

## What the hook side provides per step
- `UartTxRecord[]` (uartRecords.ts): byte, baud (0 = engine could not decode, refuse), cycle (ref ticks), port, tx pad set.
- `recordTxGpios(r)` gives the pads; `router.liveLinks(project, boardId, gpio)` gives the powered links.
- The reply goes back through `SimulationEngine.partUartTx(compId, bytes: number[], baud): boolean`. `true` means
  handed to the engine, NOT delivered. The engine's answer arrives later as a logged event ("accepted n of m" or a refusal).
  A refusal (unrouted pad, no hook, baud mismatch) is logged, never silent.

## What Sim's side must do (the contract)
1. Per step, per link, call `model.receive(bytes: Uint8Array, lastByteCycle, ctx)` once with the bytes of that link in
   record order, after the baud filter already applied in routeUartTxRecords. `lastByteCycle` is the cycle of the last
   record for that link. ctx.baud is the record baud, not a default.
2. Then call `model.take(nowCycle, maxBytes)` once, after all receives for the step, never inside receive.
3. If `take` returns bytes, send them with `partUartTx(compId, Array.from(bytes), baud)`. Treat the boolean as
   "handed over". Do not count it as delivered. Count delivery only from the engine's result event.
4. If the engine has no hook, `partUartTx` returns false and logs. Sim must not retry silently or claim a reply.
5. Bounds: `take` is capped by UART_PART_OUTBOX_MAX_BYTES and one rx_push admits at most UART_RX_PUSH_MAX_BYTES. Excess is
   dropped and counted via `model.lost()`, never queued without bound.
6. Do not call the runner's `pushUartRx` directly. Its signature is (gpio, baud, number[], onResult) and it is async.
   Sim's `UartPadSource.pushUartRx(gpio, baud, Uint8Array): number` is synchronous. They are different shapes on purpose.

## Interface decision for the lead
Either (a) Sim adds a records-driven drive of receive/take inside routeUartTxRecords' caller in simulationEngine.ts and
uses partUartTx for replies (smallest change, my recommendation), or (b) the runner grows a sync-count adapter. (b) cannot
be honest: the real count is only known after the worker round trip.

## Acceptance tests the hook owner will want
- Positive: firmware writes a byte at 9600 on a pad wired to a registered part; the part's `receive` sees that byte and baud.
- Reply: the part's `take` returns bytes; the engine's rx result event reports accepted n of n; firmware reads them.
- Negative: part answers on a TX pin wired to no board pin: refused and logged. No hook: refused and logged.
- Baud mismatch: part not called, mismatch counted.
