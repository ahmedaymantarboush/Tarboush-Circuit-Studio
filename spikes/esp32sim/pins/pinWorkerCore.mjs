// Worker side of the async pin layer. Transport-agnostic: `post(msg)` sends to the main thread.
// Messages in: {cmd:'init', board, boardId, app (Uint8Array), outputPins, inputPins, vdd, flashMb}
//              {cmd:'advance', seq, dtMs, volts:{pin:volts}}
//              {cmd:'dispose'}
// Messages out: {t:'ready'} | {t:'drives', seq, drives, cycles, emuMs, wallMs} | {t:'error', message}
import { Esp32PinRunner } from './pinBridge.mjs';

export function createPinWorkerHandler({ createEmu }) {
  let runner = null, volts = {};
  return async function handle(msg, post) {
    try {
      if (msg.cmd === 'init') {
        const emu = await createEmu({ board: msg.board, flashMb: msg.flashMb || 4 });
        emu.warmUp(msg.board);   // let V8 optimise the core before the first real frame (first frame was ~4x slower)
        emu.loadApp(msg.app); emu.boot();
        runner = new Esp32PinRunner({ emu, boardId: msg.boardId, outputPins: msg.outputPins || [], inputPins: msg.inputPins || [], vdd: msg.vdd || 3.3, chip: msg.chip, readPinVoltage: (p) => volts[p] ?? 0 });
        post({ t: 'ready' });
      } else if (msg.cmd === 'advance') {
        if (!runner) throw new Error('advance before init');
        volts = msg.volts || {};
        const t0 = performance.now();
        runner.step(msg.dtMs);
        post({ t: 'drives', seq: msg.seq, drives: runner.getPinDrives(), cycles: runner.stats().cycles, emuMs: msg.dtMs, wallMs: performance.now() - t0 });
      } else if (msg.cmd === 'dispose') {
        if (runner) runner.dispose(); runner = null;
      }
    } catch (e) { post({ t: 'error', message: String((e && e.message) || e) }); }
  };
}
