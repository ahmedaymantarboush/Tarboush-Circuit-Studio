// @vitest-environment node
// Real-WASM proof for the UART pad path (known gap mcu-uart-no-pad-edges): the classic ESP32 hello sample is booted on
// the real engine from ESP32SIM_DIR, its console UART0 bytes are framed onto the U0TXD pad (GPIO1) by the real
// Esp32Runner, and the pad edges are decoded back to the same bytes and routed to a NEO-6M wired to that pad.
// Nothing is committed: the image files and the ROM are read from the pinned checkout and hash-checked. Generic-model:
// the waveform is synthesized from console text, not captured from silicon. Linux only; Windows and macOS UNVERIFIED.
// Needs ESP32SIM_DIR and desktop/vendor/esp32sim/jit.mjs; otherwise SKIPPED LOUDLY.
import { describe, expect, it } from 'vitest';
import { describeEngine } from './helpers/engineRequired';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import type { TcsProject, TcsWire } from '../types/circuit';
import { buildWasmEmulator } from '../simulation/esp32sim/wasmEmu';
import { validateMergedImage, TABLE_OFFSET } from '../simulation/esp32sim/mergedImage';
import { tupleFor } from '../simulation/esp32sim/engineKinds';
import { Esp32Runner } from '../simulation/esp32sim/pinBridge';
import { decodeUartEdges } from '../simulation/esp32sim/uartPad';
import { DEFAULT_CONSOLE_BAUD, UartPadRouter, defaultUartTxGpio } from '../simulation/esp32sim/uartRoute';
import { getBoardDefinition } from '../catalog/mcuCatalog';

const D = process.env.ESP32SIM_DIR;
const jitPath = path.resolve(__dirname, '../../desktop/vendor/esp32sim/jit.mjs');
const FW = 'web/wasm/fw/public/';
const PIN: Record<string, string> = {
  'classic-hello-bootloader.bin': 'faa4ac0961a9ec6c02d865c874c82bfe0a01225491b89d54fe4b7393f712be2a',
  'classic-hello-ptable.bin': '7f00b6c042a89b15b0cac534f82ed988caf29278ff5700b0c511eb1b5bb7c820',
  'classic-hello_world.bin': 'fa4307fe9545e6599155ac38ad61205946b3f56e92890ad10a69c1592e120cdd',
};
const ROM = 'web/wasm/fw/esp32_rev300_rom.elf';
const ROM_SHA = '920b70635440517866aab2230964a570d2cf2b676658d93c52fbac108c1cca31';
const need = ['web/wasm/esp32sim.wasm', ROM, ...Object.keys(PIN).map((f) => FW + f)];
const ok = !!D && need.every((f) => fs.existsSync(path.join(D, f))) && fs.existsSync(jitPath);
const d = describeEngine('esp32simUartPadWasm', ok, 'the pinned engine checkout in ESP32SIM_DIR (web/wasm/esp32sim.wasm, the classic ROM ELF and the three classic-hello images) and desktop/vendor/esp32sim/jit.mjs', 'Run: npm run esp32sim:fetch');
const rd = (f: string) => new Uint8Array(fs.readFileSync(path.join(D!, f)));
const sha = (b: Uint8Array) => crypto.createHash('sha256').update(b).digest('hex');
const TUPLE = tupleFor('esp32-devkit-v1')!;

function pinned(name: string): Uint8Array {
  const b = rd(FW + name);
  const got = sha(b);
  if (got !== PIN[name]) throw new Error(`${name}: sha256 ${got} is not the pinned ${PIN[name]}`);
  return b;
}
function classicImage(): Uint8Array {
  const img = new Uint8Array(TUPLE.flashMb * 1024 * 1024).fill(0xff);
  img.set(pinned('classic-hello-bootloader.bin'), TUPLE.bootloaderOffset);
  img.set(pinned('classic-hello-ptable.bin'), TABLE_OFFSET);
  img.set(pinned('classic-hello_world.bin'), 0x10000);
  return img;
}

const w = (id: string, a: [string, string], b: [string, string]): TcsWire => ({ id, from: { nodeId: a[0], pinId: a[1] }, to: { nodeId: b[0], pinId: b[1] } });
/** The classic DevKit with a NEO-6M whose RX sits on the U0TXD pad (GPIO1), the wiring the routing exists for. */
function rig(): TcsProject {
  return {
    format: 'tarboush-project', version: 1, exportedAt: '', name: 'uart-pad', activeBoardId: 'b',
    boards: [{ id: 'b', boardKind: 'esp32-devkit-v1', x: 0, y: 0, activeFileGroupId: 'g', languageMode: 'espidf', serialBaudRate: 115200, libraries: [] }],
    fileGroups: { g: [{ name: 'main.c', content: '' }] },
    components: [{ id: 'gps', kind: 'neo6m-gps', x: 300, y: 0, props: {} }],
    wires: [w('1', ['b', 'GPIO1'], ['gps', 'RX'])],
  } as unknown as TcsProject;
}

async function engine() {
  const { createJitHost } = await import(jitPath);
  const logs: string[] = []; let w: any;
  const dec = new TextDecoder();
  const jit = createJitHost(() => w);
  const { instance } = await WebAssembly.instantiate(rd('web/wasm/esp32sim.wasm'), {
    env: { ...jit.imports, host_profile_now: () => performance.now(), host_log: (p: number, n: number) => { logs.push(dec.decode(new Uint8Array(w.memory.buffer).subarray(p, p + n))); } },
  });
  w = instance.exports;
  return buildWasmEmulator(w, { board: 'esp32', flashMb: TUPLE.flashMb, useJit: false }, logs);
}

d('console UART on the real engine reaches the pad and a wired part', () => {
  it('boots the classic hello sample, frames its console bytes on GPIO1, decodes them back and routes them to the part', async () => {
    const rom = rd(ROM);
    if (sha(rom) !== ROM_SHA) throw new Error(`${ROM}: sha256 ${sha(rom)} is not the pinned ${ROM_SHA}`);
    const img = classicImage();
    expect(validateMergedImage(img, TUPLE).ok).toBe(true);
    const emu = await engine();
    emu.loadMerged!(rom, img); emu.boot(false);

    const txGpio = defaultUartTxGpio(getBoardDefinition('esp32-devkit-v1'));
    expect(txGpio).toBe(1); // U0TXD of the classic ESP32, the pad the router frames onto
    const runner = new Esp32Runner({ emu, boardId: 'b', outputPins: [1], chip: 'esp32', uartTxPin: txGpio });
    const router = new UartPadRouter({ powered: () => true });
    router.sync(rig(), 'b', txGpio!);

    const enc = new TextEncoder();
    let consoleText = '';
    let sent = 0;
    const padEdges: Array<{ cycle: number; level: number }> = [];
    let sawPadDrive = false;
    const drainPad = () => {
      const e = runner.takeUartPadEdges();
      if (e.length) padEdges.push(...e);
      router.drain('b', e, runner.clockHz, DEFAULT_CONSOLE_BAUD, runner.getDebugSnapshot().cycles); // the production path: a frame in flight is held
      const drv = runner.getPinDrives()['b:GPIO1'];
      if (drv && drv.mode === 'pwm') sawPadDrive = true;
    };
    for (let i = 0; i < 60; i++) {
      runner.step(10);
      const b = emu.takeSerial!();
      for (const ch of b.chunks) {
        if (ch.src !== 'uart0') continue;
        consoleText += ch.data;
        const bytes = Array.from(enc.encode(ch.data));
        sent += bytes.length;
        runner.sendUart(bytes, DEFAULT_CONSOLE_BAUD);
      }
      drainPad();
      if (consoleText.includes('Hello world!')) break;
    }
    // Let the queued frames play out: the pad is slower than the emulator's console.
    for (let i = 0; i < 40 && padEdges.length < sent * 10; i++) { runner.step(10); drainPad(); }

    expect(consoleText).toContain('Hello world!');
    expect(sent).toBeGreaterThan(400);
    expect(padEdges.length).toBeGreaterThan(0); // the pad actually showed a waveform
    expect(sawPadDrive).toBe(true); // and the bridge drove the pad from it
    const decoded = decodeUartEdges(padEdges, DEFAULT_CONSOLE_BAUD, { hz: runner.clockHz });
    const back = new TextDecoder().decode(Uint8Array.from(decoded.bytes));
    expect(back).toContain('Hello world!'); // the pad carries the console text, not a placeholder
    expect(back).toBe(consoleText); // and carries it byte for byte
    expect(decoded.framingErrors).toBe(0);
    const inbox = router.inbox('gps');
    expect(inbox?.text).toContain('Hello world!'); // the part wired to the pad received it
    expect(inbox?.overflow).toBe(0);
    console.log(`[measured, Linux, one run] classic hello over the UART pad: ${sent} console bytes -> ${padEdges.length} pad edges on GPIO1 -> decoded back identical; NEO-6M inbox ${inbox?.bytes} bytes; guest clock ${runner.clockHz} Hz; baud ${DEFAULT_CONSOLE_BAUD}; esp32sim.wasm sha256 ${sha(rd('web/wasm/esp32sim.wasm'))}; ROM sha256 ${ROM_SHA}`);
  }, 180_000);
});
