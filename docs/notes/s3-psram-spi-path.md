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

## Slice 3: the model says what it does not implement (patch 0006, supersedes the "today" answers above)
The "Measured" list above is the state BEFORE this slice. After it (same probe, Linux, generic model):
- An unknown command (0x7e7e, doubled 0x9f9f, doubled 0x0b0b) reads 0xff and raises cause 4. 0xff is the MODEL'S answer (what an undriven bus reads). It is a model choice, not a measurement of any part. What a real part drives is UNKNOWN.
- 2 MB array: the octal MR reads (0x4040) read 0xff and raise cause 4. The old 8b answer (64 Mbit) was wrong: the octal driver has no 2 MB code. Density mapping caveat: the code table (1/3/5/7 = 4/8/16/32 MB, else 0) is from a 2023 ESP-IDF commit (https://github.com/espressif/esp-idf/commit/e3fea3ad7133bb820e2f5316ea827ad310cb5f73); the v5.5.4 file would not fetch, so the pinned IDF version was NOT read.
- Cause 5: a PSRAM access outside the array. A write starting outside is refused (as in slice 1); a read past the end returns 0xff, the model's answer. The address is stated as a PSRAM offset ("PSRAM offset 0x...") in the serial line. This replaces the slice-1 cause-1 report.
- Cause 6: a data command (0x02/0x38/0x8080/0x03/0x0b/0xeb/0x0000) used before any reset (0x00ff) or mode-register write (0xC0C0). The model still answers correctly for what it implements, so cause 6 is reported once per distinct command and the board KEEPS RUNNING; the serial monitor line says so. A reset clears the flag. This is how the "used without reset or mode enable" state shows in normal use: it prints in the serial monitor, not only here.
- Causes 4 and 5 STOP the board (the app rule: a surfaced fault stops it). Cause 6 does not.
- Each cause is queued once per distinct command (or direction), up to 64, and drained one per run window after any real bus fault.
- Exact notice sequence for the probe on 8 MB: 4,6,6,6,6,4,6,6,6,5,4,5 (test-pinned). Nothing after the reset raises a 6.
- Classic ESP32 quad adapter: a transaction shape the model does not implement answers 0xff and raises cause 7 (model gap; the board keeps running). Classic raises no other notice, and its past-the-array read is still 0. Covered by an engine unit test (esp32 `psram_spi_malformed_phases_answer_ff_and_say_so_as_cause_7`), not by the app UI.
- NOT flagged on purpose: a board with no PSRAM (psramMb 0) reads 0xff for everything without any notice. That 0xff is what an absent part looks like, and stopping every probe of an absent part would break legitimate firmware.
- Engine unit tests that pinned the old 2 MB answer (8b) were flipped on purpose in esp-periph (`cs1_quad_id_tracks_capacity...`, `opi_psram_mr2_*`). esp-periph 135, esp32s3 158 and esp32c3 57 lib tests pass. esp32 lib: 196 pass, 1 fails (`psram::tests::sram_miss_dispatch_preserves_window_and_absent_faults`, write8 returns Unmapped where the test expects Prohibited). It is in code this slice does not touch; not confirmed whether it fails on the bare pin too.
- UNVERIFIED: the notice lines have not been seen rendered in the app UI, only through the probe, unit tests and the faultLine wording.
- Still UNKNOWN: silicon behaviour for every case above. No real ESP-IDF PSRAM init image was run.
