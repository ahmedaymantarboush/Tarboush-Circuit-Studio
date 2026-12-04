// @vitest-environment node
// Real-engine end-to-end for the UART part models (ledger row uart-hook-never-drives-part-models). Real compiled bare-metal S3 firmware
// (firmware/uartparts/uartparts.c; NOT IDF or Arduino) runs on the real esp32sim wasm WITH patch 0007. A real SimulationEngine owns the
// routing: the engine's TX records go through routeUartTxRecords and driveRecordParts into the registered part models (SIM800L, DFPlayer,
// NEO-6M), and what a model answers goes back through partUartTx and esp32sim_uart_rx_push into the firmware's RX FIFO, which prints it.
// Generic-model engine and parts, Linux only; Windows, macOS and real hardware UNVERIFIED. Under ESP32SIM_REQUIRED=1 a missing piece fails
// naming it (no skip).
import { expect, it } from 'vitest';
import { describeEngine } from './helpers/engineRequired';
import fs from 'node:fs';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { appImage, checkInstall, elfSegments, toolchainBin } from '../../scripts/xtensa-blink.mjs';
import { buildWasmEmulator } from '../simulation/esp32sim/wasmEmu';
import type { TcsProject, TcsWire } from '../types/circuit';
import { SimulationEngine } from '../simulation/simulationEngine';
import { dfFrame } from '../simulation/esp32sim/uartParts/dfplayer';
import '../simulation/esp32sim/uartParts';
import { registerUartPart, unregisterUartPart, type UartPartModel } from '../simulation/esp32sim/uartPartRegistry';
import { Neo6mModel } from '../simulation/esp32sim/uartParts/neo6m';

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
const d = describeEngine('esp32simUartParts', ok, `missing: ${missing.join('; ')}`, 'Run: npm run esp32sim:fetch (once 0007 is in the pin) and node scripts/xtensa-toolchain.mjs');
const rd = (f: string) => new Uint8Array(fs.readFileSync(path.join(D!, f)));
const w = (id: string, a: [string, string], b: [string, string]): TcsWire => ({ id, from: { nodeId: a[0], pinId: a[1] }, to: { nodeId: b[0], pinId: b[1] } });
type Kind = { kind: string; rx: string; tx: string; props?: Record<string, unknown> };
const SIM800L: Kind = { kind: 'sim800l-gsm', rx: 'RXD', tx: 'TXD' };
const DFPLAYER: Kind = { kind: 'dfplayer-mp3', rx: 'RX', tx: 'TX' };
const NEO6M: Kind = { kind: 'neo6m-gps', rx: 'RX', tx: 'TX', props: { lat: 30.0444, lon: 31.2357 } };
/** firmware TX (GPIO17) -> part RX; part TX -> board pad `answerPad` (18 is the UART1 RX route, anything else is a pad no UART listens on); none = part TX unwired. */
const project = (k: Kind, answerPad: number | null, extra?: Kind): TcsProject => ({
  format: 'tarboush-project', version: 1, exportedAt: '', name: 'uart-parts', activeBoardId: 'b',
  boards: [{ id: 'b', boardKind: 'esp32-s3', x: 0, y: 0, activeFileGroupId: 'g', languageMode: 'arduino', serialBaudRate: 115200, libraries: [] }],
  fileGroups: { g: [{ name: 'main.ino', content: '' }] },
  components: [{ id: 'part', kind: k.kind, x: 300, y: 0, props: k.props ?? {} }, ...(extra ? [{ id: 'part2', kind: extra.kind, x: 300, y: 200, props: extra.props ?? {} }] : [])],
  wires: [w('1', ['b', 'GPIO17'], ['part', k.rx]), ...(answerPad === null ? [] : [w('2', ['part', k.tx], ['b', `GPIO${answerPad}`])]),
    ...(extra ? [w('3', ['b', 'GPIO17'], ['part2', extra.rx]), ...(answerPad === null ? [] : [w('4', ['part2', extra.tx], ['b', `GPIO${answerPad}`])])] : [])],
}) as unknown as TcsProject;

const imageCache = new Map<string, Uint8Array>();
function buildFirmware(txBytes: number[], waitSpins: number, idleSpins: number): Uint8Array {
  const key = `${txBytes.join(',')}/${waitSpins}/${idleSpins}`;
  const hit = imageCache.get(key);
  if (hit) return hit;
  checkInstall(CACHE);
  const out = fs.mkdtempSync('/tmp/uartparts-');
  const dir = path.resolve(__dirname, '../../firmware/uartparts');
  const elf = path.join(out, 'uartparts-s3.elf');
  const tx = txBytes.length ? `${txBytes.map((b) => `0x${b.toString(16)}`).join(',')},` : '';
  execFileSync(path.join(toolchainBin(CACHE), 'xtensa-esp32s3-elf-gcc'), ['-nostdlib', '-nostartfiles', '-ffreestanding', '-fno-builtin', '-Os', '-Wall', '-Werror', '-mlongcalls', '-mtext-section-literals', `-DTX_BYTES=${tx}`, `-DWAIT_SPINS=${waitSpins}u`, `-DIDLE_SPINS=${idleSpins}u`, `-T${path.join(dir, 'uart-s3.ld')}`, '-o', elf, path.join(dir, 'start.S'), path.join(dir, 'uartparts.c')], { stdio: 'pipe', timeout: 60_000 });
  const { entry, segments } = elfSegments(fs.readFileSync(elf));
  const img = new Uint8Array(appImage({ entry, segments, chipId: 0x0009 }));
  imageCache.set(key, img);
  return img;
}

async function boot(txBytes: number[], waitSpins: number, idleSpins: number) {
  const { createJitHost } = await import(jitPath);
  let wm: any;
  const dec = new TextDecoder();
  const logs: string[] = [];
  const jit = createJitHost(() => wm);
  const { instance } = await WebAssembly.instantiate(rd('web/wasm/esp32sim.wasm'), { env: { ...jit.imports, host_profile_now: () => performance.now(), host_log: (p: number, n: number) => { logs.push(dec.decode(new Uint8Array(wm.memory.buffer, p, n))); } } } as never);
  wm = instance.exports;
  const emu = buildWasmEmulator(wm, { board: 'none', flashMb: 16, psramMb: 8, useJit: false }, logs);
  const flash = new Uint8Array(16 * 1024 * 1024).fill(0xff);
  flash.set(buildFirmware(txBytes, waitSpins, idleSpins), 0);
  emu.loadMerged!(rd(ROM_ELF), flash);
  emu.boot!(false);
  return emu;
}

interface Priv { runners: Map<string, unknown>; routeUartPads(): void; uartPartPowered: (id: string) => boolean; uartRouter: { replyStats(id: string): { cut: number; handed: number; refused: number; faulted: number } } }
interface Run { faulted2: number; consoleText: string; rxHex: string | null; log: string[]; handed: number; refused: number; cut: number; drops: { txOverflow: number; rxDropped: number } | null; stepsRun: number; refHz: number }
/** One real run. `power(step, text)` is polled every step and returns whether the part is powered. */
async function run(opts: { part: Kind; answerPad: number | null; tx: number[]; waitSpins?: number; idleSpins?: number; extra?: Kind; power?: (step: number, inboxSeen: boolean) => boolean; maxSteps?: number; stepCycles?: number; stopOn?: RegExp }): Promise<Run> {
  const emu = await boot(opts.tx, opts.waitSpins ?? 20_000_000, opts.idleSpins ?? 300_000);
  expect(emu.uartHook()).toBe(true);
  const engine = new SimulationEngine(project(opts.part, opts.answerPad, opts.extra) as never);
  const p = engine as unknown as Priv;
  let powered = true;
  p.uartPartPowered = () => powered;
  // The real wasm emulator behind the BoardRunner surface the engine uses on the records path. pushUartRx is the hook's own export.
  p.runners.set('b', {
    family: 'esp32',
    takeUartTxRecords: () => emu.uartTxRecords(),
    pushUartRx: (gpio: number, baud: number, bytes: number[], cb?: (n: number | null | 'unconfirmed') => void) => { const n = emu.uartRxPush(gpio, baud, Uint8Array.from(bytes)); cb?.(n); return n !== null; },
    getDebugSnapshot: () => ({ cycles: emu.cycles() }),
    guestClockHz: () => emu.refHz,
    uartHookDrops: () => emu.uartHookDrops(),
  });
  let consoleText = '';
  let steps = 0;
  const stop = opts.stopOn ?? /RX:|TIMEOUT/;
  for (; steps < (opts.maxSteps ?? 700); steps++) {
    emu.run(opts.stepCycles ?? 1_000_000);
    consoleText += emu.takeSerial!().chunks.filter((c) => c.src === 'uart0').map((c) => c.data).join('');
    if (opts.power) powered = opts.power(steps, (engine as unknown as { uartRouter: { inbox(id: string): { bytes: number } | undefined } }).uartRouter.inbox('part') !== undefined);
    p.routeUartPads();
    if (stop.test(consoleText)) break;
  }
  const st = p.uartRouter.replyStats('part');
  const log = engine.getProtocolEvents().filter((e) => e.bus === 'UART').map((e) => `${e.summary} | ${e.detail}`);
  const m = /RX:([0-9a-f]*)/.exec(consoleText);
  return { faulted2: p.uartRouter.replyStats('part2').faulted, consoleText, rxHex: m ? m[1] : null, log, handed: st.handed, refused: st.refused, cut: st.cut, drops: emu.uartHookDrops(), stepsRun: steps, refHz: emu.refHz };
}
const ascii = (hex: string): string => hex.replace(/../g, (h) => String.fromCharCode(parseInt(h, 16)));
const bytesOf = (s: string): number[] => Array.from(s, (c) => c.charCodeAt(0));

d('real firmware reads a part model reply through the records-to-part path', () => {
  it('SIM800L: the firmware sends AT+CSQ, the model answers, the firmware reads the echo and the +CSQ/OK lines', async () => {
    const r = await run({ part: SIM800L, answerPad: 18, tx: bytesOf('AT+CSQ\r') });
    expect(r.rxHex, r.consoleText).not.toBeNull();
    expect(ascii(r.rxHex!)).toBe('AT+CSQ\r\r\n+CSQ: 20,0\r\n\r\nOK\r\n');
    expect(r.handed).toBeGreaterThan(0);
    expect(r.log.some((l) => /accepted \d+ of \d+/.test(l)), r.log.join('\n')).toBe(true);
    expect(r.drops).toEqual({ txOverflow: 0, rxDropped: 0 });
    console.log(`[measured, Linux, one run] SIM800L: firmware read ${JSON.stringify(ascii(r.rxHex!))} after ${r.stepsRun} steps; handed ${r.handed} bytes`);
  }, 240_000);

  it('DFPlayer: the firmware sends a volume query frame, the model answers with the 10-byte volume frame', async () => {
    const q = Array.from(dfFrame(0x43, 0, 0));
    const r = await run({ part: DFPLAYER, answerPad: 18, tx: q });
    expect(r.rxHex, r.consoleText).not.toBeNull();
    const got = r.rxHex!.match(/../g)!.map((h) => parseInt(h, 16));
    // the whole frame: a wrong parameter, command, feedback byte or checksum fails (30 is the model's documented default volume)
    expect(got).toEqual(Array.from(dfFrame(0x43, 30, 0)));
    console.log(`[measured, Linux, one run] DFPlayer: firmware read ${got.map((b) => b.toString(16).padStart(2, '0')).join(' ')}`);
  }, 240_000);

  it('NEO-6M: the firmware sends nothing and still reads an unprompted GGA sentence', async () => {
    const r = await run({ part: NEO6M, answerPad: 18, tx: [], waitSpins: 0x7fffffff, maxSteps: 700 });
    expect(r.rxHex, r.consoleText).not.toBeNull();
    const text = ascii(r.rxHex!);
    // position from the props set in this test (lat 30.0444, lon 31.2357), not the 0,0 a props bug would give; and a valid NMEA checksum
    const gga = /^\$(GPGGA,[^*]*)\*([0-9A-F]{2})\r\n/.exec(text);
    expect(gga, text).not.toBeNull();
    expect(gga![1]).toContain(',3002.6640,N,03114.1420,E,1,');
    expect(gga![2]).toBe([...gga![1]].reduce((x, ch) => x ^ ch.charCodeAt(0), 0).toString(16).toUpperCase().padStart(2, '0'));
    expect(r.cut).toBe(0);
    console.log(`[measured, Linux, one run] NEO-6M: unprompted read ${JSON.stringify(text)} after ${r.stepsRun} steps (refHz ${r.refHz})`);
  }, 240_000);

  it('NEGATIVE: the part answers on a pad no UART listens on: refused by the engine, the firmware reads nothing', async () => {
    const r = await run({ part: SIM800L, answerPad: 19, tx: bytesOf('AT+CSQ\r') });
    expect(r.consoleText).toContain('TIMEOUT');
    expect(r.consoleText).not.toContain('RX:');
    expect(r.handed, 'the part did answer: the model handed bytes to the engine').toBeGreaterThan(0); // TIMEOUT alone also comes from a part that never got the command
    expect(r.log.some((l) => /accepted 0 of \d+|not delivered/i.test(l)), r.log.join('\n')).toBe(true);
  }, 240_000);

  it('NEGATIVE: the part TX is not wired to any board pin: nothing is claimed delivered and the fault is logged', async () => {
    const r = await run({ part: SIM800L, answerPad: null, tx: bytesOf('AT+CSQ\r') });
    expect(r.consoleText).toContain('TIMEOUT');
    expect(r.refused).toBeGreaterThan(0);
    expect(r.log.some((l) => /nothing was delivered|no pin|not wired/i.test(l)), r.log.join('\n')).toBe(true);
  }, 240_000);

  // PHASE-DEPENDENT: the echo leaves in the same step as the command (before the 10 ms reply is due) and a step is 1M ticks (about 4 ms at 240 MHz), so the
  // cut lands between echo and reply. A larger step size (or a different reply delay) can break this test without the code being wrong; it is not step-size independent.
  it('NEGATIVE: the part loses power after the command and before its reply is due: no stale reply reaches the firmware, even after power returns', async () => {
    let cutAtStep = -1;
    const r = await run({
      part: SIM800L, answerPad: 18, tx: bytesOf('AT+CSQ\r'),
      power: (step, seen) => {
        if (seen && cutAtStep < 0) cutAtStep = step; // the part received the command: cut now, the reply is due 10 ms (about 2 steps) later
        if (cutAtStep < 0) return true;
        return step >= cutAtStep + 40; // off for 40 steps (well past the due time), then on again
      },
      idleSpins: 60_000_000, maxSteps: 900, // the firmware keeps listening through the outage and after power returns, so a stale reply would be read
    });
    expect(cutAtStep).toBeGreaterThanOrEqual(0);
    expect(r.cut, 'bytes the router cut at power loss').toBeGreaterThan(0);
    const heard = r.rxHex ? ascii(r.rxHex) : '';
    // The echo went out before the cut (the model echoes at the last byte); the reply, due 10 ms later, must never arrive, not even after power returns.
    expect(heard).toBe('AT+CSQ\r');
    expect(heard).not.toContain('OK');
  }, 240_000);

  it('NEO-6M loses power before its first sentence and gets it back much later: the sentence comes a full second after power-on, not at the old schedule', async () => {
    let off = false;
    const r = await run({
      part: NEO6M, answerPad: 18, tx: [], waitSpins: 0x7fffffff, maxSteps: 900,
      power: (step) => { off = step >= 100 && step < 300; return !off; }, // the original first sentence is due at about step 240
    });
    expect(r.rxHex, r.consoleText).not.toBeNull();
    expect(ascii(r.rxHex!).startsWith('$GPGGA,')).toBe(true);
    // fresh model at power-on: its clock starts at step 300, so the first byte cannot come before step 300 + 1 s (240 steps of 1M ticks at 240 MHz)
    expect(r.stepsRun).toBeGreaterThanOrEqual(300 + r.refHz / 1_000_000 - 5);
  }, 240_000);

  it('FAULT: a part model that throws mid-run is stopped and reported; the firmware and the other part carry on', async () => {
    let takes = 0;
    unregisterUartPart('neo6m-gps');
    registerUartPart('neo6m-gps', (ctx) => {
      const real = new Neo6mModel(ctx);
      const m: UartPartModel = { receive: (b) => real.receive(b), lost: () => 0, take: (n, max) => { if (++takes >= 2) throw new Error('model bug'); return real.take(n, max); } };
      return m;
    });
    try {
      const r = await run({ part: SIM800L, extra: NEO6M, answerPad: 18, tx: bytesOf('AT+CSQ\r') });
      expect(takes).toBeGreaterThanOrEqual(2);
      expect(r.faulted2).toBe(1); // stopped once, not retried every step
      expect(r.log.some((l) => /stopped/i.test(l) && l.includes('part2')), r.log.join('\n')).toBe(true);
      expect(r.rxHex, r.consoleText).not.toBeNull();
      expect(ascii(r.rxHex!)).toBe('AT+CSQ\r\r\n+CSQ: 20,0\r\n\r\nOK\r\n'); // the healthy part still answered the firmware
    } finally {
      unregisterUartPart('neo6m-gps');
      registerUartPart('neo6m-gps', (ctx) => new Neo6mModel(ctx));
    }
  }, 240_000);
});
