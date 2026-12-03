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
  lastFault = (emu as any).takeFault ? (emu as any).takeFault() : null;
  return text;
}

const line = (t: string, tag: string) => (t.split('\n').find((l) => l.startsWith(tag + ' ')) ?? '').slice(tag.length + 1).trim();

// CHARACTERIZATION, not a claim of correctness: these pin what the model does today, including the places where it answers
// with data nothing produced. A fix has to flip them on purpose. Linux, generic model; real silicon UNVERIFIED.
d('S3 PSRAM over the SPI1 command path (what the model answers today)', () => {
  it('8 MB: a driver that never resets or configures the part gets a working device, and the window sees the same bytes', async () => {
    const t = await runProbe(8);
    console.log(`[measured, Linux] psramMb 8\n${t}`);
    expect(line(t, 'kgd_009f'), 'the quad known-good-die answer, with the 8 MB density code').toBe('0d5d42');
    expect(line(t, 'mr_4040 02'), 'the octal MR2 answers at the same time, on the same part').toBe('8b00');
    expect(line(t, 'rd_03'), 'written with 0x38, read with 0x03: no mode was ever enabled, no dummy cycles sent').toBe('44332211');
    expect(line(t, 'rd_00eb')).toBe('44332211');
    expect(line(t, 'rd_0000'), 'an octal-style write then read, still no mode switch').toBe('88776655');
    expect(line(t, 'window_0x100'), 'the cache window reads what the command path wrote').toBe('44332211');
  }, 60_000);

  it('8 MB: a command the model does not know answers zeros, and a doubled opcode is "unknown"', async () => {
    const t = await runProbe(8);
    expect(line(t, 'bogus_7e7e'), 'a made-up opcode returns data (zeros), not an error').toBe('00000000');
    expect(line(t, 'kgd_9f9f(doubled)'), 'the ID command with its byte doubled falls into the same zeros').toBe('000000');
    expect(line(t, 'rd_0b0b(doubled)')).toBe('00000000');
    expect(line(t, 'rd_03_unwritten'), 'never-written bytes read as zero').toBe('00000000');
    expect(line(t, 'rd_03_past_end'), 'a read past the array is zeros, not an error').toBe('00000000');
  }, 60_000);

  it('2 MB: the octal MR2 still says 64 Mbit (8 MB) for a 2 MB array', async () => {
    const t = await runProbe(2, 0x200000);
    expect(line(t, 'mr_4040 02'), 'a driver that sizes the part from MR2 would map 8 MB over 2 MB').toBe('8b00');
    expect(line(t, 'kgd_009f'), 'while the quad ID says 2 MB').toBe('0d5d02');
  }, 60_000);

  it('2 MB: a write past the array is refused and reported; the engine keeps running', async () => {
    const near = await runProbe(2, 0x200000);
    expect(near).toContain('done');
    expect(line(near, 'rd_03_past_end'), 'nothing was stored past the end').toBe('00000000');
    expect(lastFault, 'just past the end is reported too').toEqual({ addr: 0x200000, write: true, cause: 1 });
    const far = await runProbe(2, 0x800000);
    expect(far, 'a write 6 MB past the end used to trap the whole engine ("unreachable")').not.toContain('EngineTrap');
    expect(far).toContain('done');
    expect(line(far, 'rd_03_past_end')).toBe('00000000');
    expect(lastFault, 'the refused write is reported with the PSRAM offset it addressed').toEqual({ addr: 0x800000, write: true, cause: 1 });
  }, 60_000);

  it('8 MB: an in-range write lands and reports no fault (the negative control)', async () => {
    const t = await runProbe(8, 0x400000);
    expect(line(t, 'rd_03_past_end'), 'the write inside the array landed').toBe('efbeadde');
    expect(lastFault, 'and nothing was reported').toBeNull();
    await runProbe(8);
    expect(lastFault, 'a write at exactly the end of an 8 MB array is outside it').toEqual({ addr: 0x800000, write: true, cause: 1 });
  }, 60_000);

  it('0 MB: every command reads 0xff, the bus-idle answer, so a part that is not there looks absent', async () => {
    const t = await runProbe(0);
    expect(line(t, 'kgd_009f')).toBe('ffffff');
    expect(line(t, 'mr_4040 02')).toBe('ffff');
    expect(line(t, 'rd_03')).toBe('ffffffff');
  }, 60_000);
});
