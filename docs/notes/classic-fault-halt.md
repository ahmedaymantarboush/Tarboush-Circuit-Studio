# Classic ESP32 and C3: an unmapped access is reported and stops the board

Measured on Linux, generic model, pinned engine b27f72a plus patches 0001, 0002, 0004. Windows, macOS and real hardware: UNVERIFIED.

## What changed
- `take_fault` is implemented on the classic and C3 buses (they already recorded `last_fault`). The cause now travels with it: 1 unmapped, 2 prohibited, 3 misaligned. A fault with no recorded cause is not reported.
- A store that no window answers is `unmapped` on the classic bus (it used to be `prohibited` for every miss). A window that exists but refuses the store stays `prohibited`. The S3 already made this split.
- `halt_on_fault` on the core `Bus` trait (default false, so the S3 is unchanged). The classic and C3 return true. A load, store, instruction fetch or MAC16 load that faults sets the core waiting where it happened, so the exception vector never runs.
- Why in the core: the classic vector points at the ROM, whose handler resets the chip and clears the record. A stop placed above the core step (machine level) was tried first and did nothing.

## Probe (`firmware/timing/fault-probe.c`, `src/__tests__/unmappedFaultClassic.test.ts`)
GPIO2 high proves main ran, a legal store follows, then a store to 0x20000000, then GPIO4 high (reached only if the store returned).
- Before (pinned wasm, no patch 0004): fault null, run stops with rc=5, GPIO2 high, GPIO4 low. The fault is silent.
- After: fault {addr 0x20000000, write, cause 1}, GPIO2 high, GPIO4 low, cycles 2400000 before and after another run slice (the core stopped).
- Controls: no fault address gives GPIO2 high and no fault; a legal address through the same -D path boots and reports nothing.

## Limit
Halting on a recorded fault means firmware with its own exception handler no longer sees the exception. Today it does not really handle it either, because the vector points at the ROM. Modelled exception handlers would be a separate feature.

## The stale-wasm guard
The test copies the engine checkout's fresh cargo artifact into `web/wasm/esp32sim.wasm` and asserts the two sha256 values are equal. A missing artifact fails the suite loudly.

## A bug found on the way
`appImage()` put the checksum on the last data byte whenever the image body was a multiple of 16 bytes, so the ROM rejected the image and rebooted. Two earlier "red" runs of this probe were that, not the fault (the 0x20000000 build is exactly 144 bytes). Fixed (esptool places the checksum at pos + 15 - pos%16), with an environment-free test (`appImageChecksum.test.ts`, red on the old code for the 176 and 192 byte segments).
