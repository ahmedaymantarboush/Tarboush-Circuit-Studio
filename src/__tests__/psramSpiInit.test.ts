// @vitest-environment node
// The S3 PSRAM command path over SPI1 (the commands a driver sends before it maps the cache window), measured. The probe
// (firmware/psram/spi-init-probe.c) prints each step's result on UART0. Gated on the engine checkout and the toolchain.
import { describe, expect, it } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { appImage, elfSegments, BLINK_CHIPS, toolchainBin } from '../../scripts/xtensa-blink.mjs';
import { buildWasmEmulator } from '../simulation/esp32sim/wasmEmu';

const D = process.env.ESP32SIM_DIR;
const jitPath = path.resolve(__dirname, '../../desktop/vendor/esp32sim/jit.mjs');
const CACHE = process.env.XTENSA_CACHE_DIR ?? path.join(process.env.HOME ?? '/root', '.cache', 'tars-toolchain');
const REPO = path.resolve(__dirname, '../..');
const ok = !!D && fs.existsSync(path.join(D, 'web/wasm/esp32sim.wasm')) && fs.existsSync(jitPath) && fs.existsSync(path.join(CACHE, 'xtensa-esp-elf-16.2.0_20261109'));
if (!ok) console.warn('[psramSpiInit SKIPPED] set ESP32SIM_DIR and XTENSA_CACHE_DIR');
const d = ok ? describe : describe.skip;
const rd = (f: string) => new Uint8Array(fs.readFileSync(path.join(D!, f)));

function build(pastEnd?: number) {
  const bin = path.join(toolchainBin(CACHE), 'xtensa-esp32s3-elf-');
  const out = fs.mkdtempSync('/tmp/psram-spi-');
  const elf = path.join(out, 'probe.elf');
  execFileSync(`${bin}gcc`, ['-nostdlib', '-nostartfiles', '-ffreestanding', '-fno-builtin', '-Os', '-Wall', '-Werror', '-mlongcalls', '-mtext-section-literals', `-T${path.join(REPO, 'firmware/blink/blink-s3.ld')}`, '-DBLINK_CHIP_S3', ...(pastEnd !== undefined ? [`-DPAST_END=0x${pastEnd.toString(16)}u`] : []), '-o', elf, path.join(REPO, 'firmware/blink/start.S'), path.join(REPO, 'firmware/psram/spi-init-probe.c')], { stdio: 'pipe', timeout: 60_000 });
  const { entry, segments } = elfSegments(fs.readFileSync(elf));
  return appImage({ entry, segments, chipId: BLINK_CHIPS.esp32s3.chipId });
}

export let lastFault: unknown = null;
/** Every notice the engine queued during the run, in order (drained, not just the first). */
export let faults: { addr: number; write: boolean; cause: number }[] = [];
export async function runProbe(psramMb: number, pastEnd?: number) {
  const logs: string[] = []; let w: any; const dec = new TextDecoder();
  const { createJitHost } = await import(jitPath);
  const jit = createJitHost(() => w);
  const { instance } = await WebAssembly.instantiate(rd('web/wasm/esp32sim.wasm'), { env: { ...jit.imports, host_profile_now: () => performance.now(), host_log: (p: number, n: number) => { logs.push(dec.decode(new Uint8Array(w.memory.buffer).subarray(p, p + n))); } } });
  w = instance.exports;
  const emu = buildWasmEmulator(w, { board: 'none', flashMb: 8, psramMb, useJit: false }, logs);
  emu.loadApp!(build(pastEnd)); emu.observe!(true); emu.boot!(true);
  let text = '';
  for (let i = 0; i < 20; i += 1) { try { emu.run(100_000); } catch (e) { text += `[stopped ${String(e)}]`; break; } text += emu.takeSerial!().chunks.filter((c: any) => c.src === 'uart0').map((c: any) => c.data).join(''); if (text.includes('done')) break; }
  faults = []; for (let k = 0; k < 80; k += 1) { const f = (emu as any).takeFault ? (emu as any).takeFault() : null; if (!f) break; faults.push(f); }
  lastFault = faults.length ? faults[faults.length - 1] : null;
  return text;
}
export const causes = () => faults.map((f) => f.cause);

const line = (t: string, tag: string) => (t.split('\n').find((l) => l.startsWith(tag + ' ')) ?? '').slice(tag.length + 1).trim();

// What the model answers where it implements nothing, and what it says about it. 0xff is the MODEL'S answer there (the value an
// undriven bus reads), a model choice and not a measurement of any part, and every place that returns it raises a notice (cause 4,
// or 5 for an access outside the array) in the same breath. Cause 6 marks a command used before any reset or mode-register write.
// Linux, generic model; real silicon UNVERIFIED, and what a real part does for any of these is UNKNOWN.
d('S3 PSRAM over the SPI1 command path: the model owns up to what it does not implement', () => {
  it('8 MB: a driver that never resets or configures the part still gets bytes, and each use before reset says so (cause 6)', async () => {
    const t = await runProbe(8);
    console.log(`[measured, Linux] psramMb 8\n${t}\ncauses ${JSON.stringify(causes())}`);
    expect(line(t, 'kgd_009f'), 'the quad known-good-die answer, with the 8 MB density code').toBe('0d5d42');
    expect(line(t, 'mr_4040 02'), 'the octal MR2 for 8 MB').toBe('8b00');
    expect(line(t, 'rd_03'), 'written with 0x38, read with 0x03').toBe('44332211');
    expect(line(t, 'rd_0000')).toBe('88776655');
    expect(line(t, 'window_0x100'), 'the cache window reads what the command path wrote').toBe('44332211');
    // the exact notice sequence: 4 unknown 0x9f9f, 6 for each distinct data command used before the reset (0x38, 0x03, 0x0b, 0xeb),
    // 4 the doubled 0x0b0b, 6 for 0x8080, 0x0000, 0x02, then 5 the write at the array end, 4 the made-up 0x7e7e, 5 the read there.
    // Nothing after the reset command raises a 6: the reset clears the flag, and a stuck flag would add 6s here.
    expect(causes()).toEqual([4, 6, 6, 6, 6, 4, 6, 6, 6, 5, 4, 5]);
  }, 60_000);

  it('8 MB: an unknown command answers 0xff (the model\'s answer) and raises cause 4 for it', async () => {
    const t = await runProbe(8);
    expect(line(t, 'bogus_7e7e'), 'a made-up opcode: 0xff, no longer plausible zeros').toBe('ffffffff');
    expect(line(t, 'kgd_9f9f(doubled)')).toBe('ffffff');
    expect(line(t, 'rd_0b0b(doubled)')).toBe('ffffffff');
    expect(faults.filter((f) => f.cause === 4).map((f) => f.addr).sort((a, b) => a - b), 'the command words 0x0b0b, 0x7e7e, 0x9f9f').toEqual([0x0b0b, 0x7e7e, 0x9f9f]);
    expect(line(t, 'rd_03_unwritten'), 'never-written bytes inside the array are zero, and that is no notice').toBe('00000000');
    expect(line(t, 'rd_03_past_end'), 'a read past the array is 0xff, with cause 5').toBe('ffffffff');
    expect(faults.some((f) => f.cause === 5 && !f.write && f.addr === 0x800000)).toBe(true);
  }, 60_000);

  it('2 MB: there is no octal density code, so MR reads are 0xff and raise cause 4 (the old 8b answer was wrong)', async () => {
    const t = await runProbe(2, 0x200000);
    expect(line(t, 'mr_4040 02'), 'no longer says 64 Mbit for a 2 MB array').toBe('ffff');
    expect(line(t, 'kgd_009f'), 'while the quad ID says 2 MB').toBe('0d5d02');
    expect(faults.some((f) => f.cause === 4 && f.addr === 0x4040)).toBe(true);
  }, 60_000);

  it('2 MB: a write past the array is refused and reported as cause 5 with the PSRAM offset; the engine keeps running', async () => {
    const near = await runProbe(2, 0x200000);
    expect(near).toContain('done');
    expect(faults.filter((f) => f.cause === 5 && f.write), 'just past the end').toEqual([{ addr: 0x200000, write: true, cause: 5 }]);
    expect(faults.some((f) => f.cause === 1), 'the old cause-1 report is gone').toBe(false);
    const far = await runProbe(2, 0x800000);
    expect(far, 'a write 6 MB past the end used to trap the whole engine').not.toContain('EngineTrap');
    expect(far).toContain('done');
    expect(faults.filter((f) => f.cause === 5 && f.write)).toEqual([{ addr: 0x800000, write: true, cause: 5 }]);
  }, 60_000);

  it('8 MB: an in-range write lands and raises no cause 5 (the negative control); the end of the array is outside it', async () => {
    const t = await runProbe(8, 0x400000);
    expect(line(t, 'rd_03_past_end'), 'the write inside the array landed').toBe('efbeadde');
    expect(faults.filter((f) => f.cause === 5)).toEqual([]);
    await runProbe(8);
    expect(faults.filter((f) => f.cause === 5 && f.write)).toEqual([{ addr: 0x800000, write: true, cause: 5 }]);
  }, 60_000);

  it('0 MB: no part on the board; reads are 0xff, and that case raises no notice (left unflagged on purpose, see the note)', async () => {
    const t = await runProbe(0);
    expect(line(t, 'kgd_009f')).toBe('ffffff');
    expect(line(t, 'mr_4040 02')).toBe('ffff');
    expect(line(t, 'rd_03')).toBe('ffffffff');
    expect(causes().filter((c) => c >= 4)).toEqual([]);
  }, 60_000);
});
