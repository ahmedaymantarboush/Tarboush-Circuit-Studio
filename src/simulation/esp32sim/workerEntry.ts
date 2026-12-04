// Worker-side message gate. The bundled worker file calls installEsp32simWorker(self, ...). Every message is checked against a
// fixed schema before it reaches the engine: unknown commands, wrong types, out-of-range numbers and oversized payloads are
// dropped without a reply. One init per worker; advance sequence numbers must increase.
import { STEP_MAX_CYCLES } from './pinBridge';
import { appHeaderError, pinsAllowed, tupleFor, ROM_MAX_BYTES, SERIAL_SOURCES, SERIAL_MAX_INPUT, type KindTuple, type SerialSource } from './engineKinds';
import { thresholdChipFor } from './pinBridge';
import { validateMergedImage } from './mergedImage';
import { createPinWorkerHandler, type BootableEmulator, type WorkerMsgIn, type WorkerMsgOut } from './workerCore';

export const LIMITS = { appBytes: 4 * 1024 * 1024, wasmBytes: 16 * 1024 * 1024, pins: 64, maxPin: 48, maxDtMs: 1000, flashMb: 16, idBytes: 64, errorChars: 200 };
/** Largest init image for a kind: a merged image may fill the kind's whole flash (S3 8 MB, classic 4 MB); a raw app image keeps the 4 MiB cap. */
export function appBytesFor(row: KindTuple): number { return row.image === 'merged' ? row.flashMb * 1024 * 1024 : LIMITS.appBytes; }

export interface WorkerScope { onmessage: ((ev: unknown) => unknown) | null; postMessage(m: WorkerMsgOut): void }
export interface WorkerDeps { createEmu: (o: { board: string; flashMb: number; psramMb: number; psramMode?: 1 | 2; wasm: Uint8Array }) => Promise<BootableEmulator>; handler?: undefined }

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);
const intIn = (v: unknown, lo: number, hi: number): v is number => typeof v === 'number' && Number.isInteger(v) && v >= lo && v <= hi;
const pinList = (v: unknown): v is number[] => Array.isArray(v) && v.length <= LIMITS.pins && v.every((p) => intIn(p, 0, LIMITS.maxPin));

/** Returns the message when it matches the schema, else null (and the reason for a refused init, to report). */
export function checkMessage(raw: unknown): { msg: WorkerMsgIn | null; refuse?: string } {
  const m = isObj(raw) && 'data' in raw && isObj(raw.data) ? raw.data : raw;
  if (!isObj(m)) return { msg: null };
  if (m.cmd === 'dispose') return { msg: { cmd: 'dispose' } };
  if (m.cmd === 'advance' || m.cmd === 'step') {
    if (!intIn(m.seq, 0, 0x7fffffff)) return { msg: null };
    if (m.cmd === 'advance' && (typeof m.dtMs !== 'number' || !Number.isFinite(m.dtMs) || m.dtMs <= 0 || m.dtMs > LIMITS.maxDtMs || !isObj(m.volts))) return { msg: null };
    if (m.cmd === 'step' && !intIn(m.cycles, 1, STEP_MAX_CYCLES)) return { msg: null, refuse: `step: cycles must be an integer from 1 to ${STEP_MAX_CYCLES}` };
    let volts: Record<number, number> | undefined;
    if (m.cmd === 'advance' || m.volts !== undefined) {
      if (!isObj(m.volts)) return { msg: null };
      const keys = Object.keys(m.volts);
      if (keys.length > LIMITS.pins) return { msg: null };
      volts = {};
      for (const k of keys) {
        const v = (m.volts as Record<string, unknown>)[k];
        if (!/^\d{1,2}$/.test(k) || !intIn(Number(k), 0, LIMITS.maxPin) || typeof v !== 'number' || !Number.isFinite(v) || v < -10 || v > 10) return { msg: null };
        volts[Number(k)] = v;
      }
    }
    if (m.cmd === 'step') return { msg: { cmd: 'step', seq: m.seq, cycles: m.cycles as number, ...(volts ? { volts } : {}) } };
    return { msg: { cmd: 'advance', seq: m.seq, dtMs: m.dtMs as number, volts: volts! } };
  }
  if (m.cmd === 'debug-snap') {
    if (!intIn(m.seq, 0, 0x7fffffff) || (m.core !== 0 && m.core !== 1)) return { msg: null };
    return { msg: { cmd: 'debug-snap', seq: m.seq, core: m.core } };
  }
  if (m.cmd === 'serial-in') {
    // console input: rebuilt from checked fields only, so nothing else from the message reaches the engine
    if (typeof m.src !== 'string' || !(SERIAL_SOURCES as readonly string[]).includes(m.src)) return { msg: null, refuse: 'serial-in: unknown source' };
    if (typeof m.data !== 'string' || m.data.length < 1 || m.data.length > SERIAL_MAX_INPUT) return { msg: null, refuse: 'serial-in: text must be 1 to 1024 characters' };
    return { msg: { cmd: 'serial-in', src: m.src as SerialSource, data: m.data } };
  }
  if (m.cmd === 'init') {
    // The row for `kind` is the only source of engine board, flash, PSRAM, chip and pins. Fields in the message must AGREE with it.
    const row = tupleFor(m.kind);
    if (!row) return { msg: null, refuse: 'unsupported board kind' };
    if (m.board !== row.engineBoard) return { msg: null, refuse: 'board does not match the kind' };
    if (typeof m.boardId !== 'string' || m.boardId.length === 0 || m.boardId.length > LIMITS.idBytes) return { msg: null, refuse: 'bad board id' };
    if (!(m.app instanceof Uint8Array) || m.app.length === 0 || m.app.length > appBytesFor(row)) return { msg: null, refuse: 'bad app image size' };
    if (row.image === 'merged') {
      // Classic and S3: the user's whole flash image, checked for shape here (never for compatibility or trust), and the chip ROM.
      if (!(m.rom instanceof Uint8Array) || m.rom.length < 4 || m.rom.length > ROM_MAX_BYTES) return { msg: null, refuse: 'chip ROM missing or out of bounds: this board is stopped without it' };
      if (m.rom[0] !== 0x7f || m.rom[1] !== 0x45 || m.rom[2] !== 0x4c || m.rom[3] !== 0x46) return { msg: null, refuse: 'chip ROM is not an ELF file' };
      const v = validateMergedImage(m.app, row);
      if (!v.ok) return { msg: null, refuse: `image refused: ${v.reason}` };
    } else {
      if (m.rom !== undefined) return { msg: null, refuse: 'a ROM is not accepted for this board kind' };
      const bad = appHeaderError(m.app, row);
      if (bad) return { msg: null, refuse: bad };
    }
    if (!(m.wasm instanceof Uint8Array)) return { msg: null, refuse: 'wasm bytes missing' };
    if (m.wasm.length === 0 || m.wasm.length > LIMITS.wasmBytes) return { msg: null, refuse: 'wasm bytes size out of bounds' };
    if (!pinList(m.outputPins) || !pinList(m.inputPins)) return { msg: null, refuse: 'bad pin list' };
    if (!pinsAllowed(row, m.outputPins, m.inputPins)) return { msg: null, refuse: 'pin not allowed for this board kind' };
    if (m.vdd !== undefined && (typeof m.vdd !== 'number' || !Number.isFinite(m.vdd) || m.vdd < 1 || m.vdd > 5.5)) return { msg: null, refuse: 'bad vdd' };
    if (m.flashMb !== undefined && m.flashMb !== row.flashMb) return { msg: null, refuse: 'flash size does not match the kind' };
    // A kind may be asked for any PSRAM size it declares (the board's card, or 0 for the sdkconfig box unticked); anything else
    // is refused, so no arbitrary number reaches the engine.
    if (m.psramMb !== undefined && (typeof m.psramMb !== 'number' || !row.psramMbChoices.includes(m.psramMb))) return { msg: null, refuse: `PSRAM size does not match the kind: it takes ${row.psramMbChoices.join(', ')} MB` };
    // PSRAM chip type: 1 (quad) or 2 (octal) only, and only for a kind that has PSRAM. Anything else is refused, so no arbitrary
    // number reaches the engine and a board without PSRAM is never told a chip type.
    if (m.psramMode !== undefined && (m.psramMode !== 1 && m.psramMode !== 2 || !row.psramMbChoices.some((c) => c > 0))) return { msg: null, refuse: 'bad PSRAM mode: 1 (quad) or 2 (octal), on a kind with PSRAM' };
    // Synthesized console UART TX pad: both fields together or neither; the baud stays inside a sane UART range.
    // The TX pad must be a pin number in range, a real output of this kind (never an input-only or flash pin) AND a configured output pin.
    if (m.uartTxPin !== undefined && (!intIn(m.uartTxPin, 0, LIMITS.maxPin) || !(m.outputPins as number[]).includes(m.uartTxPin) || !row.outputs.includes(m.uartTxPin))) return { msg: null, refuse: 'the UART TX pin must be a configured output pin allowed for this board kind' };
    if (m.uartBaud !== undefined && !intIn(m.uartBaud, 300, 4_000_000)) return { msg: null, refuse: 'bad UART baud (300..4000000)' };
    if ((m.uartTxPin === undefined) !== (m.uartBaud === undefined)) return { msg: null, refuse: 'the UART TX pin and baud must come together' };
    // Guest CPU frequency: only a frequency this kind can actually run (guestClock.ts). The row's list is the bound, so no
    // arbitrary number from a message reaches the engine, and a project value the chip cannot run is refused loudly.
    if (m.cpuMhz !== undefined && (!Array.isArray(row.cpuMhzChoices) || typeof m.cpuMhz !== 'number' || !row.cpuMhzChoices.includes(m.cpuMhz))) {
      return { msg: null, refuse: 'CPU frequency is not one this board kind can run' };
    }
    return { msg: { cmd: 'init', board: row.engineBoard, flashMb: row.flashMb, psramMb: (m.psramMb as number | undefined) ?? row.psramMb, boardId: m.boardId, app: m.app, outputPins: m.outputPins, inputPins: m.inputPins, vdd: m.vdd as number | undefined, image: row.image, chip: thresholdChipFor(row.chip), rom: row.image === 'merged' ? (m.rom as Uint8Array) : undefined, wasm: m.wasm, uartTxPin: m.uartTxPin as number | undefined, uartBaud: m.uartBaud as number | undefined, cpuMhz: m.cpuMhz as number | undefined, ...(m.psramMode !== undefined ? { psramMode: m.psramMode as 1 | 2 } : {}) } as WorkerMsgIn };
  }
  return { msg: null };
}

export function installEsp32simWorker(scope: WorkerScope, deps: WorkerDeps): void {
  let wasm: Uint8Array | null = null;
  let inited = false;
  let lastSeq = -1;
  let lastDebugSeq = -1; // its own counter: a snapshot must not eat the run sequence
  let disposed = false;
  const post = (m: WorkerMsgOut): void => {
    scope.postMessage(m.t === 'error' ? { t: 'error', message: String(m.message).slice(0, LIMITS.errorChars) } : m);
  };
  const handle = createPinWorkerHandler({ createEmu: (o) => deps.createEmu({ board: o.board, flashMb: o.flashMb, psramMb: o.psramMb, ...(o.psramMode !== undefined ? { psramMode: o.psramMode } : {}), wasm: wasm as Uint8Array }) });
  scope.onmessage = async (ev: unknown) => {
    if (disposed) return;
    const { msg, refuse } = checkMessage(ev);
    if (!msg) { if (refuse) post({ t: 'error', message: `${/^(serial-in|step)/.test(refuse) ? 'message' : 'init'} refused: ${refuse}` }); return; }
    if (msg.cmd === 'init') {
      if (inited) { post({ t: 'error', message: 'init refused: already initialised' }); return; }
      inited = true;
      wasm = (msg as unknown as { wasm: Uint8Array }).wasm;
    } else if (msg.cmd === 'dispose') {
      disposed = true;
    } else if (msg.cmd === 'advance' || msg.cmd === 'step') {
      if (msg.seq <= lastSeq) return;
      lastSeq = msg.seq;
    }
    if (msg.cmd === 'debug-snap') {
      if (msg.seq <= lastDebugSeq) return;
      lastDebugSeq = msg.seq;
    }
    await handle(msg, post);
  };
}
