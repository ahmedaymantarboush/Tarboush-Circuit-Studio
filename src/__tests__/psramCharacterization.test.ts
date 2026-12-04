// @vitest-environment node
// ESP32-S3 PSRAM characterization tests: each one PINS what the model answers TODAY for one claim, so a later fix flips it on
// purpose. They are not claims that silicon behaves this way. Each test names the claim and carries its source status:
//   CONFIRMED / CONTRADICTED / UNKNOWN = what the sources we read say about the model's answer (docs/ledgers/sources.json entries
//   dated 2026-12-04: ESP-IDF v5.5.4 esp_psram, S3 TRM v1.8, APS6408L datasheet Rev 4.0, and the ESP-PSRAM64H datasheet v1.0 from an
//   UNOFFICIAL MIRROR: every claim taken from it is marked "mirror-sourced"). Real silicon, Windows, macOS: UNVERIFIED.
// Firmware: firmware/psram/char-probe.c, one scenario per build (-DSCEN=n), run on the real wasm engine.
import { describe, expect, it } from 'vitest';
import { describeEngine } from './helpers/engineRequired';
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
const d = describeEngine('psramCharacterization', ok, 'the pinned engine checkout in ESP32SIM_DIR (web/wasm/esp32sim.wasm), desktop/vendor/esp32sim/jit.mjs and the fetched Xtensa toolchain in XTENSA_CACHE_DIR', 'Run: npm run esp32sim:fetch and node scripts/xtensa-toolchain.mjs');
const rd = (f: string) => new Uint8Array(fs.readFileSync(path.join(D!, f)));

function build(scen: number) {
  const bin = path.join(toolchainBin(CACHE), 'xtensa-esp32s3-elf-');
  const out = fs.mkdtempSync('/tmp/psram-char-');
  const elf = path.join(out, 'probe.elf');
  execFileSync(`${bin}gcc`, ['-nostdlib', '-nostartfiles', '-ffreestanding', '-fno-builtin', '-Os', '-Wall', '-Werror', '-mlongcalls', '-mtext-section-literals', `-T${path.join(REPO, 'firmware/blink/blink-s3.ld')}`, '-DBLINK_CHIP_S3', `-DSCEN=${scen}`, '-o', elf, path.join(REPO, 'firmware/blink/start.S'), path.join(REPO, 'firmware/psram/char-probe.c')], { stdio: 'pipe', timeout: 60_000 });
  const { entry, segments } = elfSegments(fs.readFileSync(elf));
  return appImage({ entry, segments, chipId: BLINK_CHIPS.esp32s3.chipId });
}

async function run(scen: number, psramMb = 8) {
  const logs: string[] = []; let w: any; const dec = new TextDecoder();
  const { createJitHost } = await import(jitPath);
  const jit = createJitHost(() => w);
  const { instance } = await WebAssembly.instantiate(rd('web/wasm/esp32sim.wasm'), { env: { ...jit.imports, host_profile_now: () => performance.now(), host_log: (p: number, n: number) => { logs.push(dec.decode(new Uint8Array(w.memory.buffer).subarray(p, p + n))); } } });
  w = instance.exports;
  const emu = buildWasmEmulator(w, { board: 'none', flashMb: 8, psramMb, useJit: false }, logs);
  emu.loadApp!(build(scen)); emu.observe!(true); emu.boot!(true);
  let text = '';
  for (let i = 0; i < 20; i += 1) { try { emu.run(100_000); } catch (e) { text += `[stopped ${String(e)}]`; break; } text += emu.takeSerial!().chunks.filter((c: any) => c.src === 'uart0').map((c: any) => c.data).join(''); if (text.includes('done')) break; }
  const faults: { addr: number; write: boolean; cause: number }[] = [];
  for (let k = 0; k < 80; k += 1) { const f = (emu as any).takeFault ? (emu as any).takeFault() : null; if (!f) break; faults.push(f); }
  return { text, faults, causes: faults.map((f) => f.cause) };
}
const line = (t: string, tag: string) => (t.split('\n').find((l) => l.startsWith(tag + ' ')) ?? '').slice(tag.length + 1).trim();

d('S3 PSRAM characterization: what the model answers today, with each claim\'s source status', () => {
  it('PART IS ONE MODE: after a real quad init the same part still answers octal commands. Source: CONTRADICTED (octal part: datasheet command table has no quad opcodes; S3 builds one mode per Kconfig choice). Quad part ignoring octal words: UNKNOWN', async () => {
    const r = await run(1);
    console.log(`[measured, Linux] scenario 1\n${r.text}\ncauses ${JSON.stringify(r.causes)}`);
    expect(r.text, 'the probe ran to the end').toContain('done');
    expect(line(r.text, 'quad_rd_eb'), 'the quad write/read works after the quad init (positive control)').toBe('44332211');
    expect(line(r.text, 'oct_rd_0000'), 'an octal write 0x8080 and read 0x0000 to the SAME part also work: the part is quad and octal at once').toBe('88776655');
    expect(line(r.text, 'oct_mr2'), 'the octal MR2 (8 MB) is answered by the part that was just put in quad mode').toBe('8b00');
    expect(r.causes, 'no notice: after the quad init nothing says the octal words are foreign').toEqual([]);
    const absent = await run(1, 0);
    expect(line(absent.text, 'oct_rd_0000'), 'negative control: with no PSRAM on the board the same probe reads 0xff, so the probe can see a refusal').toBe('ffffffff');
  }, 60_000);

  it('WAIT CYCLES: 0x0b and 0xeb answer the same bytes with the wrong dummy count. Source: CONTRADICTED, mirror-sourced (ESP-PSRAM64H v1.0: 0x0b needs 8 wait cycles, 0xeb 6, 0x03 0)', async () => {
    const r = await run(2);
    console.log(`[measured, Linux] scenario 2\n${r.text}\ncauses ${JSON.stringify(r.causes)}`);
    expect(r.text, 'the probe ran to the end').toContain('done');
    expect(line(r.text, 'user1_after_last'), 'control: the programmed dummy length (8 cycles, stored as 7) really sits in the register file, so the probe does program it').toBe('07000000');
    expect(line(r.text, 'user_bit29_after_dummy31'), 'control: the dummy-phase enable (USER bit 29) is set when a dummy count is programmed').toBe('01000000');
    expect(line(r.text, 'user_bit29_after_dummy0'), 'control: and clear when none is, so the probe separates the two').toBe('00000000');
    for (const tag of ['rd_0b_dummy8_right', 'rd_0b_dummy0_wrong', 'rd_0b_dummy31_wrong', 'rd_eb_dummy6_right', 'rd_eb_dummy0_wrong', 'rd_eb_dummy20_wrong', 'rd_03_dummy8_wrong']) {
      expect(line(r.text, tag), `${tag}: the bytes come back whatever the dummy count (the right counts are the positive controls)`).toBe('44332211');
    }
    expect(r.causes, 'no notice for any wrong count').toEqual([]);
    const absent = await run(2, 0);
    expect(line(absent.text, 'rd_0b_dummy8_right'), 'negative control: with no PSRAM the same read is 0xff').toBe('ffffffff');
  }, 60_000);

  it('NO CACHE COHERENCY: a store through the window is visible to SPI1 at once, with no write-back. Source: CONFIRMED gap (TRM 4.3.3.3 lists write-back, clean, invalidate); the S3 timing of a real write-back: UNKNOWN', async () => {
    const r = await run(3);
    console.log(`[measured, Linux] scenario 3\n${r.text}\ncauses ${JSON.stringify(r.causes)}`);
    expect(r.text, 'the probe ran to the end').toContain('done');
    expect(line(r.text, 'window_rd'), 'the window reads its own store').toBe('d4c3b2a1');
    expect(line(r.text, 'spi1_rd_03_after_window_store'), 'SPI1 sees it at once: one shared array, no cache state').toBe('d4c3b2a1');
    expect(r.causes).toEqual([]);
    const absent = await run(3, 0);
    expect(absent.text, 'negative control: with no PSRAM the window store faults and the run stops before any SPI1 read, so the probe can see a refusal').not.toContain('spi1_rd_03_after_window_store');
    expect(absent.causes).toEqual([1]);
  }, 60_000);

  it('WINDOW BEFORE INIT: with one MMU entry and no SPI1 traffic the window works and the model raises ONE non-stopping window notice (cause 6, slice 2; it was no notice before). Source: UNKNOWN (TRM silent); the real driver (esp_psram.c, v5.5.4) never maps before the chip init', async () => {
    const r = await run(4);
    console.log(`[measured, Linux] scenario 4\n${r.text}\ncauses ${JSON.stringify(r.causes)}`);
    expect(r.text, 'the probe ran to the end').toContain('done');
    expect(line(r.text, 'window_rd_no_spi1'), 'the word 0xcafe0001 written to the window reads back').toBe('0100feca');
    expect(r.causes, 'slice 2: the first window access with no SPI1 PSRAM traffic is said once, and says it is about the driver, not silicon').toEqual([6]);
    const absent = await run(4, 0);
    expect(line(absent.text, 'window_rd_no_spi1'), 'negative control: with no PSRAM the window does not give the word back').not.toBe('0100feca');
  }, 60_000);

  it('REAL QUAD DRIVER ORDER: the data write/read check before 0x66/0x99/0x35 raises NO notice any more (slice 2 removed the two SPI1 cause-6 false positives). Source: the order is CONFIRMED from esp_psram_impl_ap_quad.c v5.5.4; that silicon refuses the early check is NOT stated by any source', async () => {
    const r = await run(5);
    console.log(`[measured, Linux] scenario 5\n${r.text}\ncauses ${JSON.stringify(r.causes)}`);
    expect(r.text, 'the probe ran to the end').toContain('done');
    expect(line(r.text, 'check_rd_03'), 'the check reads back the reference word 0x5a6b7c8d').toBe('8d7c6b5a');
    expect(line(r.text, 'after_init_rd_eb'), 'the quad write/read after the init works (positive control)').toBe('44332211');
    expect(r.faults, 'slice 2: the check before the reset is what the real driver sends, so it is no longer a cause 6 (it was two false positives)').toEqual([]);
    const absent = await run(5, 0);
    expect(line(absent.text, 'check_rd_03'), 'negative control: with no PSRAM the check reads 0xff, which is how the real driver says "not connected"').toBe('ffffffff');
  }, 60_000);

  it('REAL OCTAL DRIVER ORDER ON A 2 MB (QUAD) PART: the write/read check passes and only the MR2 read is refused (cause 4), so the driver cannot size the part. Source: the order is CONFIRMED from esp_psram_impl_octal.c v5.5.4; a real octal driver on a quad part failing its connected check is the source\'s own message, but what a quad part answers to octal words is UNKNOWN', async () => {
    const r = await run(6, 2);
    console.log(`[measured, Linux] scenario 6\n${r.text}\ncauses ${JSON.stringify(r.causes)}`);
    expect(r.text, 'the probe ran to the end').toContain('done');
    expect(line(r.text, 'check_rd_0000'), 'the octal check reads back 0x5a6b7c8d on a part that is 2 MB quad').toBe('8d7c6b5a');
    expect(line(r.text, 'mr2_read'), 'the MR2 read is the 0xff model answer, so size comes out 0').toBe('ffff');
    expect(r.faults.map((f) => ({ cause: f.cause, addr: f.addr })), 'cause 4 on the MR read, and the MR0 write before the check counts as init so no cause 6').toEqual([{ cause: 4, addr: 0x4040 }]);
    const eight = await run(6, 8);
    expect(line(eight.text, 'mr2_read'), 'positive control: on 8 MB the same MR2 read answers the density code').toBe('8b00');
    expect(eight.causes).toEqual([]);
  }, 60_000);
});
