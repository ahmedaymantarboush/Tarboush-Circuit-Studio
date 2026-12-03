# Classic ESP32 and C3: an unmapped access is reported and stops the board

Measured on Linux, generic model, pinned engine b27f72a plus patches 0001, 0002, 0004 (0004-classic-fault-halt-and-c3-report). Windows, macOS and real hardware: UNVERIFIED.

## What changed
- `take_fault` is implemented on the classic and C3 buses (they already recorded `last_fault`). The C3 reports the fault and its cause; the C3 core does NOT halt, because `halt_on_fault` is read only by the Xtensa core and the C3 is RISC-V. After the report the C3 core still traps. No C3 firmware probe has run: UNVERIFIED. The cause now travels with it: 1 unmapped, 2 prohibited, 3 misaligned. A fault with no recorded cause is not reported.
- A store that no window answers is `unmapped` on the classic bus (it used to be `prohibited` for every miss). A window that exists but refuses the store stays `prohibited`. The S3 already made this split.
- `halt_on_fault` on the core `Bus` trait (default false, so the S3 is unchanged). The classic returns true. A load, store, instruction fetch or MAC16 load that faults sets the core waiting where it happened, so the exception vector never runs. The halt is a WAITI state with PS.EXCM set: it is permanent only while nothing above EXCM level and no NMI fires. Interrupts 1-3 stay masked, which is why the test holds. "Stops the board" is true with that qualifier.
- Why in the core: the classic vector points at the ROM, whose handler resets the chip and clears the record. A stop placed above the core step (machine level) was tried first and did nothing.

## Probe (`firmware/timing/fault-probe.c`, `src/__tests__/unmappedFaultClassic.test.ts`)
GPIO2 high proves main ran, a legal store follows, then a store to 0x20000000, then GPIO4 high (reached only if the store returned).
- Before (pinned wasm, no patch 0004): fault null, run stops with rc=5, GPIO2 high, GPIO4 low. The fault is silent.
- After: fault {addr 0x20000000, write, cause 1}, GPIO2 high, GPIO4 low, cycles 2400000 before and after another run slice (the core stopped).
- Cause 2: a store into IROM (0x40000000) and into DROM (0x3f400000) report cause 2 and halt. This is the test that kills a `store_miss` that always says unmapped.
- Controls: no fault address gives GPIO2 high and no fault; a legal address through the same -D path boots and reports nothing.

## JIT: unproven
The JIT helper `h_raise_mem` (xtensa-lx7/src/jit/mod.rs), `build()` in block.rs for a first-fetch fault and the S3 `pie.rs` are not converted to the halt. The fault test runs with useJit false and true and both pass, but the store runs once and is interpreted either way. A separate review ran a hot loop with the fault at iteration 300,000, JIT off and on, store and load, and all four halted at the same cycle with the right address; that cannot prove the JIT compiled that loop. UNPROVEN, not verified.

## Limit
Halting on a recorded fault means firmware with its own exception handler no longer sees the exception. Today it does not really handle it either, because the vector points at the ROM. Modelled exception handlers would be a separate feature.

## The stale-wasm guard
The test copies the engine checkout's fresh cargo artifact into `web/wasm/esp32sim.wasm` and asserts the two sha256 values are equal. A missing artifact fails the suite loudly.

## A bug found on the way
`appImage()` put the checksum on the last data byte whenever the image body was a multiple of 16 bytes, so the ROM rejected the image and rebooted. Two earlier "red" runs of this probe were that, not the fault (the 0x20000000 build is exactly 144 bytes). Fixed (esptool places the checksum at pos + 15 - pos%16), with an environment-free test (`appImageChecksum.test.ts`, red on the old code for the 176 and 192 byte segments).
