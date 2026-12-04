// @vitest-environment node
// Real-engine proof for the UART hook (engine patch 0007). Real compiled firmware (firmware/uart/uart.c, bare metal, built
// with the pinned Xtensa toolchain; NOT an IDF or Arduino build) boots on the real S3 engine through its mask ROM, routes
// UART1 to GPIO17/GPIO18 at 9600 baud and sends "$PING\r\n". The engine's TX records carry the bytes, pad and baud; the
// app's router puts them in a NEO-6M's inbox; the part's answer goes back through esp32sim_uart_rx_push and the firmware
// reads it from its RX FIFO and prints it on the console. The negative runs: nobody answers, and an answer sent to a pad
// no UART listens on. In both the firmware reports TIMEOUT and the engine refuses and counts the unrouted push.
// Generic-model engine, Linux only; Windows, macOS and real hardware UNVERIFIED. Needs the engine WITH patch 0007 in
// ESP32SIM_DIR (an engine without the hook skips this loudly), the S3 ROM and the fetched Xtensa toolchain.
import { describe, expect, it } from 'vitest';
import { describeEngine } from './helpers/engineRequired';
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { appImage, checkInstall, elfSegments, toolchainBin } from '../../scripts/xtensa-blink.mjs';
import { buildWasmEmulator } from '../simulation/esp32sim/wasmEmu';
import type { TcsProject, TcsWire } from '../types/circuit';
import { UartPadRouter, routeUartTxRecords, partUartTxTargets } from '../simulation/esp32sim/uartRoute';
import type { UartTxRecord } from '../simulation/esp32sim/uartRecords';

const D = process.env.ESP32SIM_DIR;
const jitPath = path.resolve(__dirname, '../../desktop/vendor/esp32sim/jit.mjs');
const CACHE = process.env.XTENSA_CACHE_DIR ?? path.join(process.env.HOME ?? '/root', '.cache', 'tars-toolchain');
const ROM_ELF = 'web/wasm/fw/esp32s3_rev0_rom.elf';
const wasmPath = D ? path.join(D, 'web/wasm/esp32sim.wasm') : '';
const HOOK_EXPORTS = ['esp32sim_uart_tx_take', 'esp32sim_uart_tx_ptr', 'esp32sim_uart_rx_push', 'esp32sim_uart_drops'];
const TOOLCHAIN = path.join(CACHE, 'xtensa-esp-elf-16.2.0_20261109');
/** Everything this file needs and does not have, each named with the path it looked at. Under ESP32SIM_REQUIRED=1 any entry fails the file. */
const missing: string[] = [];
if (!D) missing.push('ESP32SIM_DIR is not set');
else {
  if (!fs.existsSync(wasmPath)) missing.push(`the engine module ${wasmPath}`);
  else {
    try {
      const ex = WebAssembly.Module.exports(new WebAssembly.Module(fs.readFileSync(wasmPath))).map((e) => e.name);
      const lacking = HOOK_EXPORTS.filter((n) => !ex.includes(n));
      if (lacking.length) missing.push(`UART hook exports ${lacking.join(', ')} in ${wasmPath} (an engine build without patch 0007)`);
    } catch (e) { missing.push(`a readable engine module at ${wasmPath} (${(e as Error).message})`); }
  }
  if (!fs.existsSync(path.join(D, ROM_ELF))) missing.push(`the S3 ROM ${path.join(D, ROM_ELF)}`);
}
if (!fs.existsSync(jitPath)) missing.push(`the JIT host ${jitPath}`);
else {
  // jit.mjs is the vendored host, not part of ESP32SIM_DIR. It must be the one the install record says was fetched, else fail loud.
  const recordPath = path.resolve(__dirname, '../../desktop/vendor/esp32sim/install.json');
  try {
    const want = (JSON.parse(fs.readFileSync(recordPath, 'utf8')) as { files?: Record<string, string> }).files?.['jit.mjs'];
    const got = createHash('sha256').update(fs.readFileSync(jitPath)).digest('hex');
    if (!want) missing.push(`a jit.mjs sha256 in ${recordPath} to check ${jitPath} against`);
    else if (want !== got) missing.push(`the JIT host ${jitPath} matching ${recordPath} (sha256 ${got} is not the recorded ${want})`);
  } catch (e) { missing.push(`a readable install record ${recordPath} to check the JIT host against (${(e as Error).message})`); }
}
if (!fs.existsSync(TOOLCHAIN)) missing.push(`the pinned Xtensa toolchain directory ${TOOLCHAIN} (XTENSA_CACHE_DIR=${process.env.XTENSA_CACHE_DIR ?? '(unset, default ~/.cache/tars-toolchain)'})`);
const ok = missing.length === 0;
const d = describeEngine('esp32simUartHookWasm', ok, `missing: ${missing.join('; ')}`, 'Run: npm run esp32sim:fetch (once 0007 is in the pin) and node scripts/xtensa-toolchain.mjs');
const rd = (f: string) => new Uint8Array(fs.readFileSync(path.join(D!, f)));
const w = (id: string, a: [string, string], b: [string, string]): TcsWire => ({ id, from: { nodeId: a[0], pinId: a[1] }, to: { nodeId: b[0], pinId: b[1] } });
const project = (): TcsProject => ({
  format: 'tarboush-project', version: 1, exportedAt: '', name: 'uart-hook', activeBoardId: 'b',
  boards: [{ id: 'b', boardKind: 'esp32-s3', x: 0, y: 0, activeFileGroupId: 'g', languageMode: 'arduino', serialBaudRate: 115200, libraries: [] }],
  fileGroups: { g: [{ name: 'main.ino', content: '' }] },
  components: [{ id: 'gps', kind: 'neo6m-gps', x: 300, y: 0, props: {} }],
  wires: [w('1', ['b', 'GPIO17'], ['gps', 'RX']), w('2', ['b', 'GPIO18'], ['gps', 'TX'])],
}) as unknown as TcsProject;

function buildFirmware(): Uint8Array {
  checkInstall(CACHE);
  const out = fs.mkdtempSync('/tmp/uarthook-');
  const dir = path.resolve(__dirname, '../../firmware/uart');
  const elf = path.join(out, 'uart-s3.elf');
  execFileSync(path.join(toolchainBin(CACHE), 'xtensa-esp32s3-elf-gcc'), ['-nostdlib', '-nostartfiles', '-ffreestanding', '-fno-builtin', '-Os', '-Wall', '-Werror', '-mlongcalls', '-mtext-section-literals', `-T${path.join(dir, 'uart-s3.ld')}`, '-o', elf, path.join(dir, 'start.S'), path.join(dir, 'uart.c')], { stdio: 'pipe', timeout: 60_000 });
  const { entry, segments } = elfSegments(fs.readFileSync(elf));
  return new Uint8Array(appImage({ entry, segments, chipId: 0x0009 }));
}

async function boot() {
  const { createJitHost } = await import(jitPath);
  let wm: any;
  const dec = new TextDecoder();
  const logs: string[] = [];
  const jit = createJitHost(() => wm);
  const { instance } = await WebAssembly.instantiate(rd('web/wasm/esp32sim.wasm'), { env: { ...jit.imports, host_profile_now: () => performance.now(), host_log: (p: number, n: number) => { logs.push(dec.decode(new Uint8Array(wm.memory.buffer).subarray(p, p + n))); } } });
  wm = instance.exports;
  const emu = buildWasmEmulator(wm, { board: 'none', flashMb: 16, psramMb: 8, useJit: false }, logs);
  const flash = new Uint8Array(16 * 1024 * 1024).fill(0xff);
  flash.set(buildFirmware(), 0);
  emu.loadMerged!(rd(ROM_ELF), flash);
  emu.boot!(false);
  return emu;
}

/** Run the firmware; `answer` is called once with the records seen so far and returns what to push back, and where. */
async function run(answer: (recs: UartTxRecord[], emu: Awaited<ReturnType<typeof boot>>) => { pin: number; bytes: number[] } | null) {
  const emu = await boot();
  expect(emu.uartHook()).toBe(true);
  const recs: UartTxRecord[] = [];
  let consoleText = '';
  let pushed: { pin: number; accepted: number | null } | null = null;
  for (let i = 0; i < 400; i++) {
    emu.run(1_000_000);
    recs.push(...(emu.uartTxRecords() ?? []));
    consoleText += emu.takeSerial!().chunks.filter((c) => c.src === 'uart0').map((c) => c.data).join('');
    if (!pushed && recs.filter((r) => r.port === 1).length >= 7) {
      const a = answer(recs, emu);
      if (a) pushed = { pin: a.pin, accepted: emu.uartRxPush(a.pin, 9600, Uint8Array.from(a.bytes)) };
      else pushed = { pin: -1, accepted: null };
    }
    if (/RX:|TIMEOUT/.test(consoleText)) break;
  }
  return { emu, recs, consoleText, pushed };
}

d('real firmware on the real S3 engine reaches a part through the UART hook', () => {
  it('the firmware sends $PING at 9600 on GPIO17, the NEO-6M inbox gets it, the part answer is read from the RX FIFO', async () => {
    const proj = project();
    const router = new UartPadRouter({ powered: () => true });
    const ANSWER = Array.from(new TextEncoder().encode('$GPGGA,1*5F'));
    let inbox: string | undefined;
    const { emu, recs, consoleText, pushed } = await run((all, e) => {
      const routed = routeUartTxRecords(router, proj, 'b', all.filter((r) => r.port === 1), { partBauds: () => [9600] });
      expect(routed.mismatches).toEqual([]);
      inbox = router.inbox('gps')?.text;
      const target = partUartTxTargets(proj, 'gps')[0];
      expect(target).toMatchObject({ boardId: 'b', boardPin: 'GPIO18', gpio: 18 });
      void e;
      return { pin: target.gpio, bytes: ANSWER };
    });
    const p1 = recs.filter((r) => r.port === 1);
    expect(new TextDecoder().decode(Uint8Array.from(p1.slice(0, 7).map((r) => r.byte)))).toBe('$PING\r\n');
    for (const r of p1.slice(0, 7)) {
      expect(r.txPinsLo & (1 << 17)).not.toBe(0); // GPIO17
      expect(Math.abs(r.baud - 9600) / 9600).toBeLessThan(0.03);
      expect(r.rxPin).toBe(18);
    }
    expect(inbox).toBe('$PING\r\n'); // the part model's inbox, through the app router
    expect(pushed).toEqual({ pin: 18, accepted: ANSWER.length });
    expect(consoleText).toContain('RX:$GPGGA,1*5F'); // the firmware read the part's answer from its RX FIFO
    expect(emu.uartHookDrops()).toEqual({ txOverflow: 0, rxDropped: 0 });
    console.log(`[measured, Linux, one run] bare-metal S3 firmware: ${p1.length} TX records on UART1/GPIO17 at ${p1[0].baud} baud; NEO-6M inbox "${JSON.stringify(inbox)}"; answer ${ANSWER.length} bytes accepted; console: ${JSON.stringify(consoleText.trim())}`);
  }, 240_000);

  it('NEGATIVE: no part answers: the firmware reports TIMEOUT and nothing is claimed delivered', async () => {
    const { consoleText, pushed, recs } = await run(() => null);
    expect(recs.filter((r) => r.port === 1).length).toBeGreaterThanOrEqual(7);
    expect(consoleText).toContain('TIMEOUT');
    expect(consoleText).not.toContain('RX:');
  }, 240_000);

  it('NEGATIVE: an answer pushed to a pad no UART listens on is refused, counted, and the firmware reads nothing', async () => {
    const { emu, consoleText, pushed } = await run(() => ({ pin: 7, bytes: [0x24, 0x47, 0x50] }));
    expect(pushed).toEqual({ pin: 7, accepted: 0 }); // not "accepted 3": nothing listens on GPIO7
    expect(emu.uartHookDrops()).toEqual({ txOverflow: 0, rxDropped: 3 });
    expect(consoleText).toContain('TIMEOUT');
    expect(consoleText).not.toContain('RX:');
  }, 240_000);
});
