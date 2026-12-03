# S3 PSRAM over the SPI1 command path: what the model answers today

Measured on Linux, generic model, engine checkout with the repo patches; the SPI memory code is the unpatched upstream `esp-periph/src/spi_mem.rs`. Real silicon, Windows, macOS: UNVERIFIED. Probe: `firmware/psram/spi-init-probe.c`; test: `src/__tests__/psramSpiInit.test.ts` (a characterization test: it pins today's answers so a fix flips it on purpose).

The command path is not missing. SPI1 with CS1 reaches a PSRAM handler (quad opcodes 0x02/0x38/0x03/0x0b/0xeb, octal 0x8080/0x0000, KGD 0x9f, MR read 0x4040, MR write 0xC0C0). It is not a faithful part, and several of its answers come from nothing.

## Measured (probe prints each result on UART0)
- No reset, no mode-register setup, no OPI or QPI enable: the part works at once. Write 0x38 at 0x100, read 0x03 / 0x00eb / 0x000b give the bytes back with no dummy cycles. An octal-style write (0x8080) and read (0x0000) work the same way. A real part needs the mode set and the dummy/latency cycles right.
- The same part answers as quad (KGD 0x9f: 0d 5d 42 for 8 MB) and as octal (MR0..MR4: 09 0d / 0d 8b / 8b 00 / 00 20 / 20 00) at the same time.
- The MR values are fixed table entries (`psram_mr`), the source says the revision bits are "inferred model choices". MR0 and MR8 writes are the only ones kept.
- An unknown command answers zeros, not an error: a made-up opcode 0x7e7e, and the ID command with its byte doubled (0x9f9f). The reset command 0x00ff completes silently.
- A read of never-written bytes, and a read past the array, return 00000000. The 8 MB last word reads zero.
- The cache window (MMU entry 0x8000, read 0x3C000100) returns the bytes the command path wrote: both share one array, with no cache state between them.
- 2 MB array: the octal MR2 still reads 8b (64 Mbit, 8 MB) while the quad ID says 2 MB. A driver that sizes the part from MR2 would map 8 MB over a 2 MB array. (The engine's own test says "2 MB (quad PSRAM) has no octal code and keeps the reset value": the reset value is the 8 MB code.)
- 2 MB array, write at 0x200000 (just past the end): dropped silently. Write at 0x800000: the engine trapped (`unreachable`) and the emulator was dead. FIXED by engine patch 0005 (below).
- psramMb 0: every command reads 0xff (ID ffffff, MR ffff, data ffffffff), so an absent part looks absent.

## What it means
A driver that sends a real init sequence gets "success" and plausible data in the cases above, and the data was produced by the table or by the array the driver itself wrote, not by a modelled part. The only loud failures are the absent part (0xff) and the engine trap. The simulator pretends on this path.

## Not done
No real ESP-IDF PSRAM init image was run: no IDF build is available here, so this is a hand-written probe of the command shapes the driver uses, not the driver. Nothing changed in the engine.

## Slice 1: a write past the array no longer traps the engine (patch 0005)
Cause confirmed by the fix: the SPI1 dirty-range accounting called `note_written` for a PSRAM write far past a small array, and its previous-page bump indexed `page_ver` unchecked. Now (esp32s3/src/bus.rs) a write that starts outside the array is refused, not counted, and reported through the existing fault ABI (cause 1, write); one that starts inside is clamped to the bytes that landed; the unchecked index is guarded. Measured: 2 MB array, write at 0x200000 and at 0x800000 both finish ("done"), read back zeros, and report {addr, write, cause 1}; the 8 MB control with an in-range write at 0x400000 lands (efbeadde) and reports nothing; a write at exactly 0x800000 on 8 MB is reported. Mutation: removing the clamp and the guard makes the reported-fault assertions fail (2 red). CAVEAT: the reported address is the PSRAM OFFSET the command addressed, not a CPU bus address, so the serial line reads "wrote to 0x00800000" without saying it is a PSRAM offset. Real silicon behaviour for such a write (wrap, ignore, corrupt) is UNKNOWN here; this slice only stops the engine dying and makes the refusal visible.
