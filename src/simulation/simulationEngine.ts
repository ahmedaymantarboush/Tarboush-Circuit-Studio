import { necFrame, necRepeatFrame, necLevelAt, parseNecCode, NEC_REPEAT_PERIOD_US } from './necIr';
import type {
  BoardDefinition,
  CircuitTelemetry,
  ComponentDefinition,
  CpuDebugSnapshot,
  ProtocolEvent,
  TcsBoard,
  TcsProject,
} from '../types/circuit';
import { getBoardDefinition, activeLowLedLit } from '../catalog/mcuCatalog';
import { getComponentDefinition } from '../catalog/componentCatalog';
import { createBoardRunner, type BoardRunner } from './mcuEmulators';
import { StoppedBoardRunner } from './esp32sim/engineSelect';
import type { PeripheralBusCallbacks, I2cPadEdgeBatch } from './cPythonRuntime';
import { I2cBusFactory, I2cOutputs, buildNets, type I2cDeviceCache } from './devices/factory';
import { type UartPadSource, UartPadRouter, DEFAULT_CONSOLE_BAUD, consoleRxPad, consoleTxPad, drainBoardPad, uartPartPowered, routeUartTxRecords, partUartTxTargets, uartPartBauds } from './esp32sim/uartRoute';
import { uartPartFactory } from './esp32sim/uartPartRegistry';
import { PwmPadTap, servoAngleFromPulse } from './esp32sim/pwmMeasure';
import { dhtReading } from './sensorNoise';
import { SpiBusFactory } from './devices/spi';
import { I2sRouter } from './devices/i2s';
import { deriveCameraSpec, type CameraVisualState } from './camera';
import { buildComponentMonitor, type BoardMonitor, type ComponentMonitorEntry } from './monitor';
import {
  createSpiceMemory,
  solveCircuitElectricalNetwork,
  type McuRuntimePinMap,
  type SpiceMemoryState,
} from './spiceSolver';

export interface ScopeSample {
  tMs: number;
  channels: [number, number, number, number];
}

export interface LogicSample {
  tMs: number;
  bits: number; // 8-bit bitmask
}

export interface PeripheralVisualState {
  lcdLines: Record<string, string[]>; // componentId -> lines
  oledText: Record<string, string[]>; // componentId -> lines
  neopixels: Record<string, Array<[number, number, number]>>; // componentId -> rgb array
  servoAngles: Record<string, number>; // componentId -> degrees 0..180
  shiftRegisterBits: Record<string, number>; // componentId -> 8-bit
  cameras: Record<string, CameraVisualState>; // boardId -> on-board camera state
  oledFrames: Record<string, { version: number; pixels: Uint8Array }>; // componentId -> 128x64 frame from the display controller
}

/** Shortest gap between two UART pad protocol lines of the same board (a console dump is thousands of edges a frame). */
const UART_EVENT_MIN_GAP_MS = 500;

export class SimulationEngine {
  private runners = new Map<string, BoardRunner>();
  /** Console UART TX pad edges -> the uart-device parts wired to that pad (uartRoute.ts). One router for every board. */
  private uartRouter = new UartPadRouter({ powered: (id) => this.uartPartPowered(id), pinVolts: (id, pin) => this.wiredPinVolts(id, pin) });
  private lastUartEventMs = new Map<string, number>();
  /** Firmware TX bytes that reached a wired part's RX (record path), per part: what a part model answers to. */
  /** The bytes live in the router's bounded inbox; this is only what a part model needs to know about them. */
  private partUartInboxes = new Map<string, { boardId: string; boardPin: string; gpio: number; port: number; bauds: number[] }>();
  private uartEvKeys = new Map<string, { lastMs: number; pending: number; held?: { boardId: string; summary: string; detail: string } }>();
  private uartHookSeen = new Map<string, { lost: number }>();
  private uartOverflowSeen = new Map<string, number>();
  /** LEDC/PWM pad edges per board pin -> a measured pulse (pwmMeasure.ts). The first consumer of takePwmPadEdges. */
  private pwmTap = new PwmPadTap();
  private radioListeners = new Set<(e: import('./radio').RadioEvent) => void>();
  /** Every radio event from every board (simulated). Returns unsubscribe. */
  public subscribeRadio(l: (e: import('./radio').RadioEvent) => void): () => void { this.radioListeners.add(l); return () => this.radioListeners.delete(l); }
  /** Radio of the given board, else the first board whose firmware has started one. */
  public getRadio(boardId?: string): import('./radio').RadioEngine | null {
    const own = boardId ? this.runners.get(boardId)?.getRadio?.() : null;
    if (own) return own;
    for (const r of this.runners.values()) { const x = r.getRadio?.(); if (x) return x; }
    return null;
  }
  /** 74HC595 state per part id: sr is the shift register, latch the storage register (bit 0 = QA). Powers up cleared. */
  private shiftRegs = new Map<string, { sr: number; latch: number }>();
  /** CD4017 counters: the count (0 to 9) and the last clock level seen (undefined until the first sample). */
  /** VS1838B remotes: the key frames sent so far (start time, marks and spaces in us, whether the receiver was powered when it started) and whether the key is held. */
  private irTx = new Map<string, { held: boolean; txs: Array<{ startMs: number; frame: number[]; powered: boolean }>; lastStartMs: number }>();
  private cd4017s = new Map<string, { n: number; clk: boolean | undefined; ce: boolean | undefined }>();
  private i2c = new Map<string, I2cBusFactory>();
  private i2cCache: I2cDeviceCache = new Map(); // shared by every board's bus and the project-wide analog outputs
  private i2cOutputs?: I2cOutputs;
  private spi = new Map<string, SpiBusFactory>();
  private i2s = new Map<string, I2sRouter>();
  private spiceMem: SpiceMemoryState = createSpiceMemory();
  private latestTelemetry: CircuitTelemetry;
  private pinRefresh?: { key: string; telemetry: CircuitTelemetry };
  private pinRefreshSolves = 0;
  /** How many DC re-solves digitalRead/pinMode asked for (cached reads do not count). */
  getPinRefreshSolveCount(): number { return this.pinRefreshSolves; }
  private serialLogs: Record<string, string> = {};
  /** What the serial panel shows: board output with the simulator's own notice lines (a skipped statement) in order.
      Kept apart from serialLogs, which is board output only. */
  private serialDisplay: Record<string, string> = {};
  private protocolEvents: ProtocolEvent[] = [];
  /** Synthesized I2C pad edges per board, newest last. Capped like the serial log so a chatty bus cannot grow memory without bound. */
  private i2cPadEdgeBatches: Record<string, { batches: I2cPadEdgeBatch[]; edges: number; droppedEdges: number }> = {};
  private static readonly I2C_PAD_EDGE_CAP = 16384;
  private scopeBuffer: ScopeSample[] = [];
  private logicBuffer: LogicSample[] = [];
  private simTimeMs = 0;
  private peripheralState: PeripheralVisualState = {
    lcdLines: {},
    oledText: {},
    neopixels: {},
    servoAngles: {},
    shiftRegisterBits: {},
    cameras: {},
    oledFrames: {},
  };
  private lcdCursor: Record<string, { x: number; y: number }> = {};
  private oledPending: Record<string, string[]> = {};

  /**
   * Copy of the solver memory for a throwaway DC solve. Only the plain-number records are copied; behavioral (SDK)
   * part instances hold live closures and are never cloned, so the scratch solve starts them fresh and the real
   * instances in this.spiceMem are left untouched.
   */
  private scratchSpiceMemory(): SpiceMemoryState {
    const m = this.spiceMem;
    return {
      capacitorVoltages: { ...m.capacitorVoltages },
      diodeVoltages: { ...m.diodeVoltages },
      capacitorCurrents: { ...m.capacitorCurrents },
      inductorCurrents: { ...m.inductorCurrents },
      inductorVoltages: { ...m.inductorVoltages },
      adaptiveStepSec: m.adaptiveStepSec,
      simTimeSec: m.simTimeSec,
      behaviors: {},
    };
  }

  constructor(
    private project: TcsProject,
    private customBoards: BoardDefinition[] = [],
    private customComponents: ComponentDefinition[] = []
  ) {
    this.latestTelemetry = solveCircuitElectricalNetwork(
      project,
      {},
      this.spiceMem,
      0.016,
      customBoards,
      customComponents
    );
    this.initRunners();
  }

  private initRunners(): void {
    this.runners.clear();
    this.uartRouter.clear(); // new engines count their own cycles from zero: part models, queues and ownership of the old ones are meaningless
    this.shiftRegs.clear();
    this.cd4017s.clear();
    this.driveLevels.clear();
    this.boardLeds = {};
    for (const board of this.project.boards) this.createRunner(board);
  }

  /**
   * Give up every board runner. The app builds a new engine per run, and a runner that is dropped without this keeps its
   * worker slot: the pool then refuses that board its own slot on a later run, which on a ROM kind is a stopped board with
   * "no esp32sim worker is available". Nothing else in the engine holds a worker, so this is the whole of the teardown.
   */
  public dispose(): void {
    for (const r of this.runners.values()) { try { void r.dispose?.(); } catch { /* already gone */ } }
    this.runners.clear();
  }

  /** Hardware reset of one board: fresh CPU / interpreter state, serial log kept. */
  public resetBoard(boardId: string): void {
    const board = this.project.boards.find((b) => b.id === boardId);
    if (!board) return;
    this.runners.get(boardId)?.dispose?.();
    delete this.boardLeds[boardId];
    for (const [k, v] of this.driveLevels) if (v.board === boardId) this.driveLevels.delete(k); // a reset board no longer holds its old pin levels
    this.createRunner(board);
    this.appendSerial(boardId, '\r\n--- RESET ---\r\n');
  }

  private createRunner(board: TcsProject['boards'][number]): void {
    {
      const boardDefForBus = getBoardDefinition(board.boardKind, this.customBoards, board.revision);
      const startTime = this.i2c.get(board.id)?.['ctx']?.startTime ?? new Date();
      this.i2s.set(
        board.id,
        new I2sRouter(
          {
            project: () => this.project,
            voltage: (c, p) => this.latestTelemetry.nodeVoltages[`${c}:${p}`] ?? 0,
            customComponents: this.customComponents,
          },
          board.id,
          boardDefForBus,
        ),
      );
      this.i2c.set(
        board.id,
        new I2cBusFactory(
          {
            project: () => this.project,
            voltage: (c, p) => this.latestTelemetry.nodeVoltages[`${c}:${p}`] ?? 0,
            nfcTag: () => this.nfcTagInRange(),
            customComponents: this.customComponents,
            startTime,
            notice: (summary, detail) => {
              this.protocolEvents.unshift({ id: `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`, timeMs: Math.round(this.simTimeMs), bus: 'Sim', boardId: board.id, summary, detail });
              if (this.protocolEvents.length > 80) this.protocolEvents.pop();
            },
          },
          board.id,
          boardDefForBus,
          this.i2cCache,
        ),
      );
      this.spi.set(
        board.id,
        new SpiBusFactory(
          {
            project: () => this.project,
            voltage: (c, p) => this.latestTelemetry.nodeVoltages[`${c}:${p}`] ?? 0,
            customComponents: this.customComponents,
          },
          board.id,
          boardDefForBus,
        ),
      );
      const def = getBoardDefinition(board.boardKind, this.customBoards, board.revision);
      const files = this.project.fileGroups[board.activeFileGroupId] ?? [];
      const mainFile = files[0]?.content ?? '';
      if (!this.serialLogs[board.id]) this.serialLogs[board.id] = '';

      const boardCallbacks: PeripheralBusCallbacks = {
        onRadioEvent: (e) => { for (const l of [...this.radioListeners]) l(e); },
        onSerialOut: (txt) => {
          this.appendSerial(board.id, txt);
          // Multi-board cross-UART forwarding if UART TX is wired to another board's RX!
          this.forwardUartCrossTalk(board.id, txt);
        },
        // A skipped statement's one line: shown in the serial panel, never counted as board output.
        onSerialNotice: (txt) => { this.appendSerialNotice(board.id, txt); },
        onProtocolEvent: (ev) => {
          this.protocolEvents.unshift({
            ...ev,
            id: `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
            timeMs: Math.round(this.simTimeMs),
          });
          if (this.protocolEvents.length > 80) this.protocolEvents.pop();
        },
        onI2cPadEdges: (batch) => {
          const b = (this.i2cPadEdgeBatches[batch.boardId] ??= { batches: [], edges: 0, droppedEdges: 0 });
          b.batches.push(batch);
          b.edges += batch.edges.length;
          while (b.edges > SimulationEngine.I2C_PAD_EDGE_CAP && b.batches.length) {
            const old = b.batches.shift()!;
            b.edges -= old.edges.length;
            b.droppedEdges += old.edges.length;
          }
        },
        refreshPinLevels: (driveKey) => {
          // Same drives and the same solved circuit as the last refresh: nothing can have changed, skip the solve.
          if (driveKey !== undefined && this.pinRefresh && this.pinRefresh.key === driveKey && this.pinRefresh.telemetry === this.latestTelemetry) return;
          // DC-only solve on a copy of the solver memory: it never advances time or capacitor state.
          const drives: McuRuntimePinMap = {};
          for (const r of this.runners.values()) Object.assign(drives, r.getPinDrives());
          Object.assign(drives, this.shiftRegisterDrives(), this.i2cPinDrives());
          this.dropCameraOwnedDrives(drives);
          this.latestTelemetry = solveCircuitElectricalNetwork(
            this.project, drives, this.scratchSpiceMemory(), 0.016, this.customBoards, this.customComponents, { dcOp: true }
          );
          this.pinRefreshSolves++;
          this.pinRefresh = driveKey === undefined ? undefined : { key: driveKey, telemetry: this.latestTelemetry };
        },
        readPinVoltage: (pinIdOrGpio) => {
          if (typeof pinIdOrGpio === 'string') {
            return this.latestTelemetry.nodeVoltages[`${board.id}:${pinIdOrGpio}`] ?? 0;
          }
          const matched = def.pins.find((p) => p.gpioNumber === pinIdOrGpio);
          if (matched) {
            return this.latestTelemetry.nodeVoltages[`${board.id}:${matched.id}`] ?? 0;
          }
          return 0;
        },
        readDistanceCm: () => {
          const us = this.project.components.find((c) => c.kind === 'hcsr04');
          return us ? Number(us.props?.distanceCm ?? 42) : Number.NaN; // no sensor in the project: no echo
        },
        readDht: (pin, type) => {
          // The part answers only when its DATA pin shares a net with the sketch's pin, its kind matches the DHT type
          // given to the constructor, and it is powered (AM2302 supply min 3.3 V, datasheet section 7).
          const pinDef = def.pins.find((p) => p.gpioNumber === pin);
          if (!pinDef) return null;
          const net = buildNets(this.project);
          const boardNet = net(board.id, pinDef.id);
          const kind = type === 22 || type === 21 ? 'dht22' : type === 11 ? 'dht11' : null;
          if (!kind) return null;
          const volts = (id: string, p: string) => this.latestTelemetry.nodeVoltages[`${id}:${p}`] ?? 0;
          // An unwired GND pin reads 0 V in the solver, which would look like a good ground: the part needs a real wire on GND.
          const gndWired = (id: string) => this.project.wires.some((w) => (w.from.nodeId === id && w.from.pinId === 'GND') || (w.to.nodeId === id && w.to.pinId === 'GND'));
          const dht = this.project.components.find(
            (c) => c.kind === kind && net(c.id, 'SDA') === boardNet && gndWired(c.id) && volts(c.id, 'VCC') - volts(c.id, 'GND') >= (kind === 'dht22' ? 3.3 : 3.0)
          );
          if (!dht) return null;
          return dhtReading(this.project, this.simTimeMs, dht); // seeded repeatability noise on a found, powered dht22 when noise is on
        },
        readIr: (pin, sinceMs) => {
          // The receiver answers only when its OUT pin shares a net with the sketch's pin and it is powered (sheet: 2.7 to 5.5 V).
          const pinDef = def.pins.find((p) => p.gpioNumber === pin);
          if (!pinDef) return null;
          const net = buildNets(this.project);
          const boardNet = net(board.id, pinDef.id);
          for (const c of this.project.components) {
            if (c.kind !== 'ir-receiver' || net(c.id, 'SIG') !== boardNet || !this.irPowered(c.id)) continue;
            const t = this.irTx.get(c.id)?.txs.find((x) => x.powered && x.startMs >= sinceMs - 1e-9 && this.simTimeMs >= x.startMs + x.frame.reduce((a, b) => a + b, 0) / 1000);
            if (t) return { frame: t.frame, startMs: t.startMs, endMs: t.startMs + t.frame.reduce((a, b) => a + b, 0) / 1000 };
          }
          return null;
        },
        readNfcUid: () => this.readNfcUid(),
        readMfrc522: (ss, rst) => { const id = this.spi.get(board.id)!.rfidReader(ss, rst); return id ? this.nfcTagInRange(id)?.uid ?? null : null; },
        i2cBus: (sda, scl) => this.i2c.get(board.id)!.bus(sda, scl),
        sdCard: (cs, sck, mosi, miso) => this.spi.get(board.id)!.sdCard(cs, sck, mosi, miso),
        sdDefaultCs: () => this.spi.get(board.id)!.defaultCsGpio(),
        i2sRouter: () => this.i2s.get(board.id)!,
        onLcdCommand: (cmd) => {
          const lcds = this.project.components.filter((c) => c.kind.startsWith('lcd-'));
          for (const lcd of lcds) {
            const cDef = getComponentDefinition(lcd.kind, this.customComponents);
            const rows = Number(lcd.props?.rows ?? cDef.defaultProps.rows ?? 2);
            const cols = Number(lcd.props?.cols ?? cDef.defaultProps.cols ?? 16);
            if (!this.peripheralState.lcdLines[lcd.id] || cmd.type === 'clear' || cmd.type === 'init') {
              this.peripheralState.lcdLines[lcd.id] = Array.from({ length: rows }, () =>
                ' '.repeat(cols)
              );
              this.lcdCursor[lcd.id] = { x: 0, y: 0 };
            }
            if (cmd.type === 'cursor') {
              this.lcdCursor[lcd.id] = { x: cmd.x ?? 0, y: cmd.y ?? 0 };
            } else if (cmd.type === 'print' && cmd.text) {
              const cur = this.lcdCursor[lcd.id] ?? { x: 0, y: 0 };
              const lines = [...this.peripheralState.lcdLines[lcd.id]];
              const rowIdx = Math.max(0, Math.min(rows - 1, cur.y));
              const lineChars = lines[rowIdx].padEnd(cols, ' ').split('');
              for (let i = 0; i < cmd.text.length && cur.x + i < cols; i++) {
                lineChars[cur.x + i] = cmd.text[i];
              }
              lines[rowIdx] = lineChars.join('');
              this.peripheralState.lcdLines[lcd.id] = lines;
              cur.x += cmd.text.length;
            }
          }
        },
        onOledCommand: (cmd) => {
          const oleds = this.project.components.filter((c) => c.kind.startsWith('oled-'));
          for (const o of oleds) {
            if (cmd.type === 'clear') {
              this.oledPending[o.id] = [];
            } else if (cmd.type === 'text' && cmd.text) {
              const buf = this.oledPending[o.id] ?? [];
              const textParts = cmd.text.split('\n').filter((s) => s.length > 0);
              buf.push(...textParts);
              this.oledPending[o.id] = buf.slice(-6);
            } else if (cmd.type === 'display') {
              this.peripheralState.oledText[o.id] = [...(this.oledPending[o.id] ?? [])];
            }
          }
        },
        onNeoPixelUpdate: (pixels) => {
          const neos = this.project.components.filter((c) => c.kind.startsWith('neopixel-'));
          for (const n of neos) {
            this.peripheralState.neopixels[n.id] = pixels;
          }
        },
        onServoAngle: (_gpio, angle) => {
          const servos = this.project.components.filter((c) => c.kind.startsWith('servo-'));
          for (const s of servos) {
            this.peripheralState.servoAngles[s.id] = angle;
          }
        },
        cameraSpec: () => deriveCameraSpec(this.project, board.id, def),
        onCameraState: (st) => {
          this.peripheralState.cameras[board.id] = st;
        },
        onShiftOut: (val, meta) => {
          const net = this.nets();
          const gpioNet = (gpio: number) => {
            const pin = def.pins.find((p) => p.gpioNumber === gpio);
            return pin ? net(board.id, pin.id) : null;
          };
          const dataNet = gpioNet(meta.dataGpio);
          const clockNet = gpioNet(meta.clockGpio);
          if (!dataNet || !clockNet) return;
          for (const r of this.project.components) {
            if (r.kind !== 'ic-74hc595') continue;
            // Only the register whose SER and SRCLK are wired to the pins the sketch used sees the bits.
            if (net(r.id, 'SER') !== dataNet || net(r.id, 'SRCLK') !== clockNet) continue;
            if (!this.shiftRegPowered(r.id)) continue;
            const st = this.shiftRegState(r.id);
            if (this.shiftRegCleared(r.id)) { st.sr = 0; continue; } // SRCLR low overrides the shift clock
            for (let i = 0; i < 8; i++) {
              const bit = meta.msbFirst ? (val >> (7 - i)) & 1 : (val >> i) & 1;
              st.sr = ((st.sr << 1) | bit) & 0xff; // the newest bit enters QA, the oldest ends in QH
            }
          }
        },
        onSpiByte: (mosi, pins) => this.spiTransferByte(board, def, mosi, pins),
        onPinWrite: (gpio, high) => {
          if (def.internalLed && gpio === def.internalLed.gpio) this.boardLeds[board.id] = high;
          const pin = def.pins.find((p) => p.gpioNumber === gpio);
          if (!pin) return;
          const net = this.nets();
          const pinNet = net(board.id, pin.id);
          this.driveLevels.set(pinNet, { board: board.id, high, volts: high ? def.operatingVoltage : 0 }); // the level the sketch last wrote on this net (the solver telemetry lags by a frame)
          this.cd4017PinWrite(pinNet);
          for (const r of this.project.components) {
            if (r.kind !== 'ic-74hc595') continue;
            const st = this.shiftRegState(r.id);
            // Bit-banged shifting: a rising edge on SRCLK shifts the level currently on SER into QA (datasheet function table).
            if (high && net(r.id, 'SRCLK') === pinNet && this.shiftRegPowered(r.id) && !this.clearHeldLow(r.id, net(r.id, 'SRCLR'))) {
              const serNet = net(r.id, 'SER');
              const level = this.driveLevels.get(serNet)?.high
                ?? ((this.latestTelemetry.nodeVoltages[`${r.id}:SER`] ?? 0) > 0.5 * (this.latestTelemetry.nodeVoltages[`${r.id}:VCC`] ?? 0));
              st.sr = ((st.sr << 1) | (level ? 1 : 0)) & 0xff;
            }
            if (high && net(r.id, 'RCLK') === pinNet && this.shiftRegPowered(r.id)) {
              st.latch = st.sr; // storage register loads on the rising edge of RCLK
              this.peripheralState.shiftRegisterBits[r.id] = st.latch;
            }
            if (!high && net(r.id, 'SRCLR') === pinNet && this.shiftRegPowered(r.id)) st.sr = 0; // SRCLR is active low, asynchronous
          }
        },
      };
      // A board whose runner cannot be built stops only that board, loudly, in every language mode (the same rule the
      // esp32sim hex path already follows): one Sim notice says why, and the constructor never throws out of the engine.
      let runner: BoardRunner;
      try {
        runner = createBoardRunner(board, def, mainFile, boardCallbacks);
      } catch (e) {
        boardCallbacks.onProtocolEvent({
          bus: 'Sim', boardId: board.id,
          summary: `${def.shortName}: the simulation runner could not start (${e instanceof Error ? e.message.slice(0, 120) : String(e).slice(0, 120)})`,
          detail: 'The board is stopped: nothing runs and no pins move. Fix the cause named above and the board runs again.',
        });
        runner = new StoppedBoardRunner(board, def, 'start-failed');
      }
      this.runners.set(board.id, runner);
    }
  }

  /** Level each board's sketch last wrote per net. Keyed by net; the board is kept so a board reset drops only its own writes. */
  private driveLevels = new Map<string, { board: string; high: boolean; volts?: number }>();
  private boardLeds: Record<string, boolean> = {};
  private netsCache?: { project: TcsProject; wires: unknown; wireCount: number; net: ReturnType<typeof buildNets> };
  /** Net lookup for the current project, rebuilt only when the project or its wires change (it runs on every GPIO edge). */
  private nets() {
    const c = this.netsCache;
    if (c && c.project === this.project && c.wires === this.project.wires && c.wireCount === this.project.wires.length) return c.net;
    const net = buildNets(this.project);
    this.netsCache = { project: this.project, wires: this.project.wires, wireCount: this.project.wires.length, net };
    return net;
  }

  private shiftRegState(id: string) {
    let st = this.shiftRegs.get(id);
    if (!st) { st = { sr: 0, latch: 0 }; this.shiftRegs.set(id, st); }
    return st;
  }

  private shiftRegPowered(id: string): boolean {
    const v = (p: string) => this.latestTelemetry.nodeVoltages[`${id}:${p}`] ?? 0;
    return v('VCC') >= 2 && v('VCC') - v('GND') >= 2; // supply range 2 V to 6 V (datasheet)
  }

  /**
   * One byte clocked out by a board's SPI peripheral in master mode, and the byte the wire gave back.
   *
   * The byte goes onto the nets the board's own spi_mosi and spi_sck pads are wired to: every 74HC595 whose SER and
   * SRCLK sit on those two nets shifts it in, exactly as it would from eight clock edges. The byte that comes back is
   * read off the part whose QH' (serial out) sits on the board's spi_miso net, one bit per clock, before that part
   * shifts. So the value read is the part's own shift register and not a constant, and a case where the clock never
   * toggles reads back wrong rather than passing: that is what the clock mutant proves.
   */
  private spiTransferByte(board: TcsBoard, def: BoardDefinition, mosi: number, pins?: { sck?: number; mosi?: number; miso?: number }): number {
    const net = this.nets();
    // A bus the program configured itself (machine.SPI(0, sck=..., mosi=..., miso=...)) names its own pads; a bus the board
    // declares (Arduino SPI.h) uses the board's spi_sck/spi_mosi/spi_miso pads. The gpio numbers come from the program, so an
    // entry the board does not have is not a net and the transfer gets nothing back rather than a default pad's answer.
    const pinNet = (gpio: number | undefined) => {
      if (gpio === undefined) return null;
      const pin = def.pins.find((p) => p.gpioNumber === gpio);
      return pin ? net(board.id, pin.id) : null;
    };
    const spiNet = (type: string) => {
      const given = pins ? (type === 'spi_sck' ? pins.sck : type === 'spi_mosi' ? pins.mosi : pins.miso) : undefined;
      if (given !== undefined) return pinNet(given);
      const pin = def.pins.find((p) => p.type === type);
      return pin ? net(board.id, pin.id) : null;
    };
    const sckNet = spiNet('spi_sck');
    const mosiNet = spiNet('spi_mosi');
    const misoNet = spiNet('spi_miso');
    if (!sckNet || !mosiNet) return 0;
    const parts = this.project.components.filter((r) => r.kind === 'ic-74hc595'
      && net(r.id, 'SER') === mosiNet && net(r.id, 'SRCLK') === sckNet
      && this.shiftRegPowered(r.id) && !this.clearHeldLow(r.id, net(r.id, 'SRCLR')));
    const reader = misoNet ? parts.find((r) => net(r.id, 'QH') === misoNet) : undefined;
    let received = 0;
    for (let i = 7; i >= 0; i--) {
      if (reader) received |= ((this.shiftRegState(reader.id).sr >> 7) & 1) << i;
      const bit = (mosi >> i) & 1;
      for (const r of parts) {
        const st = this.shiftRegState(r.id);
        st.sr = ((st.sr << 1) | bit) & 0xff;
      }
    }
    this.protocolEvents.unshift({
      id: `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
      timeMs: Math.round(this.simTimeMs),
      bus: 'SPI',
      boardId: board.id,
      summary: `SPI master: sent 0x${(mosi & 0xff).toString(16).padStart(2, '0')}, received 0x${(received & 0xff).toString(16).padStart(2, '0')}`,
      detail: `${parts.length} part(s) on the bus${reader ? `, ${reader.id} answering on MISO` : ', nothing wired to MISO'}`,
    });
    if (this.protocolEvents.length > 80) this.protocolEvents.pop();
    return received;
  }

  /** SRCLR low right now: the level the sketch just wrote if a GPIO drives that net, else the last solved voltage. */
  private clearHeldLow(id: string, srclrNet: string): boolean {
    const w = this.driveLevels.get(srclrNet);
    return w === undefined ? this.shiftRegCleared(id) : !w.high;
  }

  private shiftRegCleared(id: string): boolean {
    const v = (p: string) => this.latestTelemetry.nodeVoltages[`${id}:${p}`] ?? 0;
    return v('SRCLR') < 0.3 * v('VCC');
  }

  /**
   * CD4017 (onsemi MC14017B). Input levels are VIL max / VIH min from the DC table at 5, 10 and 15 V (1.5/3.5, 3/7, 4/11 V), as a fraction of VDD
   * interpolated between those supplies and held outside them; the band between is undefined on silicon, so the previous level is kept.
   */
  private cd4017Level(volts: number, vdd: number, prev: boolean | undefined): boolean {
    const at = (a: number, b: number, c: number): number => (vdd <= 5 ? a : vdd >= 15 ? c : vdd <= 10 ? a + ((b - a) * (vdd - 5)) / 5 : b + ((c - b) * (vdd - 10)) / 5);
    const vil = at(0.3, 0.3, 4 / 15) * vdd;
    const vih = at(0.7, 0.7, 11 / 15) * vdd;
    if (volts >= vih) return true;
    if (volts <= vil) return false;
    return prev ?? false;
  }

  private cd4017Supply(id: string): number {
    const v = (p: string) => this.latestTelemetry.nodeVoltages[`${id}:${p}`] ?? 0;
    return v('VDD') - v('VSS');
  }

  /** Supply range 3 V to 18 V (sheet). */
  private cd4017Powered(id: string): boolean {
    const vdd = this.cd4017Supply(id);
    return vdd >= 3 && vdd <= 18;
  }

  /** One input right now: the level a GPIO just wrote on that net if one drives it, else the last solved voltage. */
  private cd4017In(id: string, pin: string, prev: boolean | undefined): boolean {
    const net = this.nets()(id, pin);
    const w = this.driveLevels.get(net);
    const v = (p: string) => this.latestTelemetry.nodeVoltages[`${id}:${p}`] ?? 0;
    // A board pin drives its own logic voltage (a 5 V pin on a 10 V part is below VIH): judge that voltage, not the bare "high".
    if (w !== undefined) return w.volts === undefined ? w.high : this.cd4017Level(w.volts - v('VSS'), this.cd4017Supply(id), prev);
    return this.cd4017Level(v(pin) - v('VSS'), this.cd4017Supply(id), prev);
  }

  private irPowered(id: string): boolean {
    const v = (p: string) => this.latestTelemetry.nodeVoltages[`${id}:${p}`] ?? 0;
    const gndWired = this.project.wires.some((w) => (w.from.nodeId === id && w.from.pinId === 'GND') || (w.to.nodeId === id && w.to.pinId === 'GND'));
    const supply = v('VCC') - v('GND');
    return gndWired && supply >= 2.7 && supply <= 5.5; // sheet: operating voltage 2.7 to 5.5 V
  }

  /** The key control: a press sends the full NEC frame of the selected code at once, and while the key stays held a repeat frame follows every 110 ms (start to start). */
  private irTick(dtMs: number): void {
    const now = this.simTimeMs;
    for (const c of this.project.components) {
      if (c.kind !== 'ir-receiver') continue;
      let st = this.irTx.get(c.id);
      if (!st) { st = { held: false, txs: [], lastStartMs: -1e9 }; this.irTx.set(c.id, st); }
      const held = c.props?.held === true;
      const code = parseNecCode(String(c.props?.lastNecCode ?? ''));
      if (held && code) {
        if (!st.held) {
          const startMs = now - dtMs;
          st.txs.push({ startMs, frame: necFrame(code.address, code.command), powered: this.irPowered(c.id) });
          st.lastStartMs = startMs;
        } else if (now - st.lastStartMs >= NEC_REPEAT_PERIOD_US / 1000) {
          const startMs = st.lastStartMs + NEC_REPEAT_PERIOD_US / 1000;
          st.txs.push({ startMs, frame: necRepeatFrame(), powered: this.irPowered(c.id) });
          st.lastStartMs = startMs;
        }
      }
      st.held = held && !!code;
      st.txs = st.txs.filter((t) => now - t.startMs < 1000);
    }
  }

  /** OUT of every powered VS1838B: high (VCC) when idle, low during each burst of a frame in flight right now. */
  private irDrives(): McuRuntimePinMap {
    const drives: McuRuntimePinMap = {};
    for (const c of this.project.components) {
      if (c.kind !== 'ir-receiver' || !this.irPowered(c.id)) continue;
      const st = this.irTx.get(c.id);
      const low = !!st && st.txs.some((t) => t.powered && !necLevelAt(t.frame, (this.simTimeMs - t.startMs) * 1000));
      drives[`${c.id}:SIG`] = { mode: 'output', digitalHigh: !low, pwmDuty: 0 };
    }
    return drives;
  }

  private cd4017State(id: string) {
    let st = this.cd4017s.get(id);
    if (!st) { st = { n: 0, clk: undefined, ce: undefined }; this.cd4017s.set(id, st); }
    return st;
  }

  /** A GPIO wrote a level on `pinNet`: apply it to every CD4017 whose CLK, RESET or CLOCK ENABLE sits on that net (exact edges, none lost between frames). */
  private cd4017PinWrite(pinNet: string): void {
    const net = this.nets();
    for (const r of this.project.components) {
      if (r.kind !== 'ic-cd4017') continue;
      const st = this.cd4017State(r.id);
      if (!this.cd4017Powered(r.id)) continue;
      if (net(r.id, 'RST') === pinNet && this.cd4017In(r.id, 'RST', undefined)) st.n = 0; // RESET is asynchronous: Q0 at once
      if (net(r.id, 'CLK_EN') === pinNet) {
        // Truth table, last row: CLOCK high and CLOCK ENABLE falling advances the count, like a rising clock edge with enable low.
        const ce = this.cd4017In(r.id, 'CLK_EN', st.ce);
        const fell = st.ce === true && !ce;
        st.ce = ce;
        if (fell && st.clk === true && !this.cd4017In(r.id, 'RST', undefined)) st.n = (st.n + 1) % 10;
      }
      if (net(r.id, 'CLK') === pinNet) {
        const level = this.cd4017In(r.id, 'CLK', st.clk); // the pin's voltage against this part's input levels, not the bare write
        const rising = level && st.clk !== true;
        st.clk = level;
        const ce = this.cd4017In(r.id, 'CLK_EN', st.ce);
        st.ce = ce;
        if (rising && !this.cd4017In(r.id, 'RST', undefined) && !ce) st.n = (st.n + 1) % 10;
      }
    }
  }

  /** Once per frame: counters whose pins are driven by the solved circuit (no GPIO on the net) count the rising clock edge seen since the last frame (one at most). */
  private cd4017Sample(): void {
    for (const r of this.project.components) {
      if (r.kind !== 'ic-cd4017') continue;
      const st = this.cd4017State(r.id);
      if (!this.cd4017Powered(r.id)) { st.n = 0; st.clk = undefined; continue; } // power lost: the count is lost
      const rst = this.cd4017In(r.id, 'RST', false);
      const ce = this.cd4017In(r.id, 'CLK_EN', st.ce);
      const clk = this.cd4017In(r.id, 'CLK', st.clk);
      const rose = st.clk === false && clk && !ce; // rising CLOCK with CLOCK ENABLE low
      const fell = st.ce === true && !ce && clk && st.clk === true; // CLOCK ENABLE falling while CLOCK is high (truth table, last row); one count per frame at most
      if (rst) st.n = 0;
      else if (rose || fell) st.n = (st.n + 1) % 10;
      st.clk = clk;
      st.ce = ce;
    }
  }

  /** Q0..Q9 follow the count and Cout is high for counts 0 to 4 (sheet truth table). An unpowered part drives nothing. */
  private cd4017Drives(): McuRuntimePinMap {
    const drives: McuRuntimePinMap = {};
    for (const r of this.project.components) {
      if (r.kind !== 'ic-cd4017' || !this.cd4017Powered(r.id)) continue;
      const st = this.cd4017State(r.id);
      for (let i = 0; i < 10; i++) drives[`${r.id}:Q${i}`] = { mode: 'output', digitalHigh: st.n === i, pwmDuty: 0 };
      drives[`${r.id}:CO`] = { mode: 'output', digitalHigh: st.n < 5, pwmDuty: 0 };
    }
    return drives;
  }

  /** Output drives for every 74HC595: QA..QH follow the storage register, QH' follows the shift register, OE high floats them. */
  /** The project-wide analog outputs of I2C parts (the MCP4725), created on first use. */
  private outputs(): I2cOutputs {
    return (this.i2cOutputs ??= new I2cOutputs({
      project: () => this.project,
      voltage: (c, p) => this.latestTelemetry.nodeVoltages[`${c}:${p}`] ?? 0,
      nfcTag: () => null,
      customComponents: this.customComponents,
      startTime: new Date(),
    }, this.i2cCache));
  }

  /** Pins that I2C devices drive (MPU-6050 INT). Only components that have the pin and sit on a board's bus appear. */
  private i2cPinDrives(): McuRuntimePinMap {
    const drives: McuRuntimePinMap = {};
    for (const f of this.i2c.values()) Object.assign(drives, f.pinDrives());
    Object.assign(drives, this.outputs().drives());
    return drives;
  }

  private shiftRegisterDrives(): McuRuntimePinMap {
    const drives: McuRuntimePinMap = {};
    for (const r of this.project.components) {
      if (r.kind !== 'ic-74hc595') continue;
      const v = (p: string) => this.latestTelemetry.nodeVoltages[`${r.id}:${p}`] ?? 0;
      const vcc = v('VCC');
      if (!this.shiftRegPowered(r.id)) continue;
      const st = this.shiftRegState(r.id);
      if (this.shiftRegCleared(r.id)) st.sr = 0; // level-held SRCLR clears the shift register
      const oeHigh = v('OE') > 0.5 * vcc;
      if (!oeHigh) {
        'ABCDEFGH'.split('').forEach((ch, i) => {
          drives[`${r.id}:Q${ch}`] = { mode: 'output', digitalHigh: ((st.latch >> i) & 1) === 1, pwmDuty: 0 };
        });
      }
      drives[`${r.id}:QH*`] = { mode: 'output', digitalHigh: ((st.sr >> 7) & 1) === 1, pwmDuty: 0 };
    }
    Object.assign(drives, this.irDrives()); // the VS1838B outputs
    Object.assign(drives, this.cd4017Drives()); // the CD4017 counters ride with the other logic ICs that the engine decides per pin
    return drives;
  }

  /** Take every board's LEDC/PWM pad edges and measure pulses from them. Taken even when nothing measures, so the
      runner's queue cannot grow behind a tap nobody reads. */
  private routePwmPads(): void {
    for (const [boardId, runner] of this.runners) {
      const edges = runner.takePwmPadEdges?.() ?? [];
      if (edges.length) this.pwmTap.feed(boardId, edges, runner.guestClockHz?.() ?? 0);
    }
  }

  /** The GPIO of the board pin a servo's SIG line is on, for matching a measured pulse to the part. */
  private servoSignalPin(peer: { nodeId: string; pinId: string }): number | undefined {
    const board = this.project.boards.find((b) => b.id === peer.nodeId);
    if (!board) return undefined;
    return getBoardDefinition(board.boardKind, this.customBoards, board.revision).pins.find((p) => p.id === peer.pinId)?.gpioNumber;
  }

  /** Solver voltage on a part pin, or undefined when no wire touches the pin: the solver reports 0 V for an unwired pin, which is
      not a driven low, so an unwired pin is floating here (the part decides what floating means). */
  private wiredPinVolts(compId: string, pinId: string): number | undefined {
    const wired = this.project.wires.some((w) => (w.from.nodeId === compId && w.from.pinId === pinId) || (w.to.nodeId === compId && w.to.pinId === pinId));
    return wired ? this.latestTelemetry.nodeVoltages[`${compId}:${pinId}`] : undefined;
  }

  /** A UART part receives bytes only while it is powered (uartRoute.uartPartPowered: the 1.7 V module floor, which is
      not the per-module minimum; an unwired supply reads 0 V and delivers nothing). */
  private uartPartPowered(compId: string): boolean {
    const comp = this.project.components.find((c) => c.id === compId);
    if (!comp) return false;
    let def: ComponentDefinition;
    try { def = getComponentDefinition(comp.kind, this.customComponents); } catch { return false; }
    return uartPartPowered(def, (pin) => this.latestTelemetry.nodeVoltages[`${compId}:${pin}`] ?? 0);
  }

  /** Console UART TX pad edges of every esp32sim board: decoded and delivered to the uart-device parts on that pad, with
      one protocol-log line per board per half second (a console dump is thousands of edges a frame). */
  private routeUartPads(): void {
    this.flushHeldUartNotes();
    for (const [boardId, runner] of this.runners) {
      this.noteUartHookLosses(boardId, runner);
      // Record path (patch 0007): the engine decoded byte, pads and baud. Null = no hook, fall back to console edges.
      const records = runner.takeUartTxRecords?.() ?? null;
      if (records !== null) {
        const routed = routeUartTxRecords(this.uartRouter, this.project, boardId, records, { partBauds: (id) => uartPartBauds(this.project, id, { components: this.customComponents }) });
        const nb = (n: number) => `${n} byte${n === 1 ? '' : 's'}`;
        if (routed.noPad) this.uartNote(boardId, `${boardId}:nopad`, `${boardId} UART TX routed to no pin`, `The firmware transmitted ${nb(routed.noPad)} on a UART routed to no pin: no part can answer.`, routed.noPad);
        for (const m of routed.mismatches) this.uartNote(boardId, `${m.link.compId}:mismatch`, `${boardId} -> ${m.link.compKind} UART RX not delivered`, `Baud mismatch: the firmware sent at ${m.sent.join('/')} baud, ${m.link.compId} runs at ${m.expected.join('/')} baud: ${nb(m.count)} not delivered (a real UART would read garbage or framing errors).`, m.count);
        for (const m of routed.unconfigured) this.uartNote(boardId, `${m.link.compId}:unconf`, `${boardId} -> ${m.link.compKind} UART RX not delivered`, `The firmware's UART had no baud configured when it wrote: baud unknown, ${nb(m.count)} not delivered to ${m.link.compId}.`, m.count);
        for (const d of routed.deliveries) {
          this.uartNote(boardId, `${d.link.compId}:rx`, `${boardId} -> ${d.link.compKind} UART RX`, `${nb(d.bytes.length)} at ${d.bauds.join('/')} baud (UART${d.port}) on GPIO${d.link.gpio}`, d.bytes.length);
          const ib = this.partUartInboxes.get(d.link.compId) ?? { boardId, boardPin: d.link.boardPin, gpio: d.link.gpio, port: d.port, bauds: [] };
          for (const bd of d.bauds) if (!ib.bauds.includes(bd)) ib.bauds.push(bd);
          this.partUartInboxes.set(d.link.compId, ib);
          const over = this.uartRouter.inbox(d.link.compId)?.overflow ?? 0;
          if (over > (this.uartOverflowSeen.get(d.link.compId) ?? 0)) {
            this.uartOverflowSeen.set(d.link.compId, over);
            this.uartNote(boardId, `${d.link.compId}:overflow`, `${d.link.compKind} UART inbox overflow`, `${d.link.compId} did not read its UART input fast enough: ${over} byte${over === 1 ? '' : 's'} dropped so far (inbox bound reached).`);
          }
        }
        this.driveUartParts(boardId, runner, routed);
        continue; // the hook path owns the pad; the console-edge drain below is the no-hook fallback
      }
      // The console-edge fallback gets the runner WITHOUT its pushUartRx: the router's collectReplies calls that with a Uint8Array and
      // expects an immediate count, while this runner's pushUartRx takes number[] and answers asynchronously (partUartTx). Handing
      // it over would throw, so on this path parts stay receive-only and no reply is claimed (uart-part-interface.md section 2).
      const padSource: UartPadSource = { uartPad: runner.uartPad?.bind(runner), takeUartPadEdges: runner.takeUartPadEdges?.bind(runner), getDebugSnapshot: runner.getDebugSnapshot?.bind(runner) };
      const drain = drainBoardPad(this.uartRouter, this.project, boardId, padSource);
      if (!drain || !drain.deliveries.length) continue;
      const last = this.lastUartEventMs.get(boardId);
      if (last !== undefined && this.simTimeMs - last < UART_EVENT_MIN_GAP_MS) continue;
      this.lastUartEventMs.set(boardId, this.simTimeMs);
      const first = drain.deliveries[0];
      this.protocolEvents.unshift({
        id: `${Date.now()}-uart-pad`,
        timeMs: Math.round(this.simTimeMs),
        bus: 'UART',
        boardId,
        summary: `${boardId} -> ${drain.deliveries.map((d) => d.link.compKind).join(', ')} UART RX`,
        detail: `${first.bytes.length} bytes at ${drain.baud} baud on GPIO${drain.gpio}${first.dropped ? `, ${first.dropped} dropped` : ''}${first.framingErrors ? `, ${first.framingErrors} framing errors` : ''}`,
      });
      if (this.protocolEvents.length > 80) this.protocolEvents.pop();
    }
  }

  private partTargetCache: { project: unknown; wires: unknown; components: unknown; targets: Map<string, ReturnType<typeof partUartTxTargets>> } | null = null;
  /** Targets of a part's TX net, cached per project object plus its wires and components arrays (the net build is not free and runs every step).
      The app replaces the project object on every edit (App.tsx only calls updateProjectTopology when the `project` state changes, and the AI
      changes work on a clone); an in-place wires.push on the same arrays is the one edit this key cannot see, and nothing in src does that. */
  private partTargets(compId: string): ReturnType<typeof partUartTxTargets> {
    if (!this.partTargetCache || this.partTargetCache.project !== this.project || this.partTargetCache.wires !== this.project.wires || this.partTargetCache.components !== this.project.components) this.partTargetCache = { project: this.project, wires: this.project.wires, components: this.project.components, targets: new Map() };
    let t = this.partTargetCache.targets.get(compId);
    if (!t) { t = partUartTxTargets(this.project, compId, { boards: this.customBoards, components: this.customComponents }); this.partTargetCache.targets.set(compId, t); }
    return t;
  }

  /** Record path, after routing: hand the step's bytes to the part models and send what they answer (contract: uart-records-to-part-model-contract.md).
      Times are ref ticks: the engine cycle counter and the engine guest clock. Without a clock nothing is converted, so nothing is driven. */
  private driveUartParts(boardId: string, runner: BoardRunner, routed: ReturnType<typeof routeUartTxRecords>): void {
    const comps = this.project.components.filter((c) => uartPartFactory(c.kind));
    if (!comps.length) return;
    const hz = runner.guestClockHz?.() ?? 0;
    const cycles = runner.getDebugSnapshot?.()?.cycles;
    if (!(hz > 0) || typeof cycles !== 'number') { this.uartNote(boardId, `${boardId}:noclock`, `${boardId} UART parts not driven`, `The engine reports no guest clock or cycle count, so part models cannot be given ref ticks: they are not driven (no reply is claimed).`); return; }
    const parts = comps.map((c) => {
      const targets = this.partTargets(c.id).filter((t) => t.boardId === boardId);
      return { compId: c.id, kind: c.kind, gpio: targets[0]?.gpio ?? -1, baud: uartPartBauds(this.project, c.id, { components: this.customComponents })?.[0] ?? 9600, attached: targets.length > 0, targetBoards: this.partTargets(c.id).map((t) => t.boardId) };
    });
    this.uartRouter.driveRecordParts(this.project, boardId, cycles, hz, parts, routed.deliveries, (id, bytes, baud) => this.partUartTx(id, bytes, baud),
      (id, kind, detail) => this.uartNote(boardId, `${id}:${kind}`, `${id} UART part ${kind === 'fault' ? 'stopped' : kind === 'rxcap' ? 'input capped' : 'on another board'}`, detail),
      (id) => this.runners.has(id));
  }

  private pushUartEvent(boardId: string, summary: string, detail: string): void {
    this.protocolEvents.unshift({ id: `${Date.now()}-uart-rec-${Math.random().toString(36).slice(2, 7)}`, timeMs: Math.round(this.simTimeMs), bus: 'UART', boardId, summary, detail });
    if (this.protocolEvents.length > 80) this.protocolEvents.pop();
  }

  /** One UART line per key per UART_EVENT_MIN_GAP_MS: a busy bus must not push every other protocol event out of the
      80-line log. What was held back is counted into the next line for that key, never dropped silently. */
  /** Pins already reported as camera-owned in this run: one line per pin, because a drive inside loop() would bury everything else. */
  private cameraPinNotes = new Set<string>();
  /** boardId -> owned pins the sketch has tried to drive this run, shown in the camera panel. */
  private cameraConflicts: Record<string, number[]> = {};

  /**
   * Drop drives on pins the board's camera owns while it is initialized, and say so once per pin per run.
   *
   * On the board the sensor holds those pads, so a digitalWrite there does nothing; the app used to move the pin anyway, which
   * taught a behaviour the hardware does not have (ledger s3-cam-pins-shared-with-camera). The owned set comes from the camera
   * model, which knows the board's camera wiring, and is empty whenever the camera is off or was deinitialized.
   */
  private dropCameraOwnedDrives(drives: McuRuntimePinMap): void {
    for (const [boardId, st] of Object.entries(this.peripheralState.cameras)) {
      if (!st?.initialized || !st.ownedPins?.length) continue;
      for (const pin of st.ownedPins) {
        const key = `${boardId}:GPIO${pin}`;
        if (!(key in drives)) continue;
        delete drives[key];
        const seen = (this.cameraConflicts[boardId] ??= []);
        if (!seen.includes(pin)) seen.push(pin);
        const noteKey = `${boardId}:cam${pin}`;
        if (this.cameraPinNotes.has(noteKey)) continue;
        this.cameraPinNotes.add(noteKey);
        this.protocolEvents.unshift({
          id: `${Date.now()}-camera-pin-${Math.random().toString(36).slice(2, 7)}`,
          timeMs: Math.round(this.simTimeMs),
          bus: 'Sim',
          boardId,
          summary: `GPIO${pin} is owned by the camera`,
          detail: `The sketch drives GPIO${pin}, which the camera on this board owns while it is initialized: the write does nothing, as on the board.`,
        });
        if (this.protocolEvents.length > 80) this.protocolEvents.pop();
      }
    }
  }

  private uartNote(boardId: string, key: string, summary: string, detail: string, count = 1): void {
    const k = this.uartEvKeys.get(key) ?? { lastMs: -Infinity, pending: 0 };
    if (this.simTimeMs - k.lastMs < UART_EVENT_MIN_GAP_MS) { k.pending += count; k.held = { boardId, summary, detail }; this.uartEvKeys.set(key, k); return; }
    this.pushUartEvent(boardId, summary, k.pending ? `${detail} (+${k.pending} more held back since the last line)` : detail);
    k.lastMs = this.simTimeMs; k.pending = 0; k.held = undefined;
    this.uartEvKeys.set(key, k);
  }

  /** A line that was held back is shown once its gap has passed, even if nothing new arrives for its key: the last held
      text (it carries the latest counts) goes out with how many were held. Called at the start of every drain. */
  private flushHeldUartNotes(): void {
    for (const [, k] of this.uartEvKeys) {
      if (!k.held || this.simTimeMs - k.lastMs < UART_EVENT_MIN_GAP_MS) continue;
      this.pushUartEvent(k.held.boardId, k.held.summary, k.pending ? `${k.held.detail} (+${k.pending} more held back since the last line)` : k.held.detail);
      k.lastMs = this.simTimeMs; k.pending = 0; k.held = undefined;
    }
  }

  /** What the hook lost or refused, shown when it grows: the counters are not worth having if nobody sees them. */
  private noteUartHookLosses(boardId: string, runner: BoardRunner): void {
    const st = runner.uartHookStats?.();
    if (!st) return;
    const lost = st.recordsDropped + st.recordsInvalid + st.txOverflow + st.rxDropped + st.workerDropped;
    const seen = this.uartHookSeen.get(boardId)?.lost ?? 0;
    if (lost <= seen) return;
    this.uartHookSeen.set(boardId, { lost });
    this.uartNote(boardId, `${boardId}:hooklost`, `${boardId} UART hook losses`, `UART hook: ${st.recordsDropped} records dropped (queue full), ${st.recordsInvalid} invalid records, ${st.txOverflow} engine TX overflow, ${st.rxDropped} part bytes the engine dropped, ${st.workerDropped} cut at the worker frame bound.`, 0);
  }

  /** A wired part's answer onto its TX net, toward the chip UART whose RX route matches (patch 0007). True = handed
      to a worker; the log says "delivered" only when the worker's accepted count comes back, and says how short it was.
      A TX net on several board pads is pushed to every one of them. */
  public partUartTx(compId: string, bytes: number[], baud: number): boolean {
    const targets = partUartTxTargets(this.project, compId, { boards: this.customBoards, components: this.customComponents });
    const n = `${bytes.length} byte${bytes.length === 1 ? '' : 's'}`;
    if (!targets.length) { this.uartNote('', `${compId}:notarget`, `${compId} answer not delivered`, `${compId} answered ${n} at ${baud} baud, but its TX pin drives no board pin: nothing was delivered.`, bytes.length); return false; }
    let handed = false;
    for (const t of targets) {
      const runner = this.runners.get(t.boardId);
      const gone = () => this.uartNote(t.boardId, `${compId}:${t.boardPin}:nohook`, `${compId} answer not delivered`, `${compId} answered ${n} at ${baud} baud on ${t.boardId}:${t.boardPin}, but the engine has no UART hook (patch 0007) or is not running: nothing was delivered.`, bytes.length);
      if (!runner?.pushUartRx) { gone(); continue; }
      const ok = runner.pushUartRx(t.gpio, baud, bytes, (accepted) => {
        if (accepted === 'unconfirmed') return this.uartNote(t.boardId, `${compId}:${t.boardPin}:unconf`, `${compId} answer not confirmed`, `${compId} answered ${n} at ${baud} baud on ${t.boardId}:${t.boardPin}: the bytes were sent to the engine but no answer has come back (the worker may be slow, busy or no longer running), so they may or may not have arrived. A late answer is still logged.`, bytes.length);
        if (accepted === null) return gone();
        if (accepted >= bytes.length) this.uartNote(t.boardId, `${compId}:${t.boardPin}:tx`, `${compId} -> ${t.boardId} UART RX`, `Delivered: the engine accepted ${accepted} of ${bytes.length} bytes at ${baud} baud into GPIO${t.gpio}.`, bytes.length);
        else this.uartNote(t.boardId, `${compId}:${t.boardPin}:short`, `${compId} -> ${t.boardId} UART RX short`, `The engine accepted ${accepted} of ${bytes.length} bytes at ${baud} baud into GPIO${t.gpio}: ${bytes.length - accepted} byte${bytes.length - accepted === 1 ? '' : 's'} lost (engine RX queue full).`, bytes.length - accepted);
      });
      if (!ok) { gone(); continue; }
      handed = true;
    }
    return handed;
  }

  /** What the firmware sent a wired part (record path): the bytes, drained, with the bauds, port and overflow. Null when
      nothing arrived since the last take. The part model answers to this, then calls partUartTx. */
  public takePartUartInbox(compId: string): { boardId: string; boardPin: string; gpio: number; port: number; bauds: number[]; bytes: number[]; overflow: number } | null {
    const ib = this.partUartInboxes.get(compId);
    if (!ib) return null;
    this.partUartInboxes.delete(compId);
    const overflow = this.uartRouter.inbox(compId)?.overflow ?? 0;
    return { ...ib, bytes: this.uartRouter.take(compId), overflow };
  }

  /** Console bytes leaving one board's console TX pad onto a wire that reaches another board's UART RX pad.
      Delivery is the engine's own: the bytes go onto the receiving chip's wired GPIO (pushUartRx), where that chip's
      pin-to-UART mapping decides which UART reads them, and the line is written from the push result, never before it.
      A receiver with no pin-level RX hook (the AVR path) takes the bytes at its console UART, and only when the wire
      reaches that pad; its line says the queue was written, not that the pin delivered. */
  private forwardUartCrossTalk(sourceBoardId: string, text: string): void {
    const bytes = Array.from(new TextEncoder().encode(text));
    if (!bytes.length) return;
    const source = this.project.boards.find((b) => b.id === sourceBoardId);
    if (!source) return;
    const txPad = consoleTxPad(getBoardDefinition(source.boardKind, this.customBoards, source.revision));
    if (!txPad) return;
    const net = buildNets(this.project);
    const txNet = net(sourceBoardId, txPad.id);
    const baud = Number(source.serialBaudRate) > 0 ? Number(source.serialBaudRate) : DEFAULT_CONSOLE_BAUD;
    const n = `${bytes.length} byte${bytes.length === 1 ? '' : 's'}`;
    for (const target of this.project.boards) {
      if (target.id === sourceBoardId) continue;
      const def = getBoardDefinition(target.boardKind, this.customBoards, target.revision);
      for (const pad of def.pins) {
        if (pad.type !== 'uart_rx' || typeof pad.gpioNumber !== 'number') continue;
        if (net(target.id, pad.id) !== txNet) continue;
        const key = `${sourceBoardId}:${target.id}:${pad.id}`;
        const undelivered = (why: string) => this.uartNote(target.id, `${key}:none`, `${sourceBoardId} -> ${target.id} ${pad.id} not delivered`, `${n} printed on ${sourceBoardId} reach ${target.id}:${pad.id} on the wire, but ${why}: nothing was delivered.`, bytes.length);
        const runner = this.runners.get(target.id);
        if (!runner) { undelivered(`${target.id} is not running`); continue; }
        if (runner.pushUartRx) {
          let handed = false;
          try {
            handed = runner.pushUartRx(pad.gpioNumber, baud, bytes, (accepted) => {
              if (accepted === 'unconfirmed') return this.uartNote(target.id, `${key}:unconf`, `${sourceBoardId} -> ${target.id} ${pad.id} not confirmed`, `${n} at ${baud} baud were pushed onto GPIO${pad.gpioNumber}, but the engine has not answered: they may or may not have arrived. A late answer is still logged.`, bytes.length);
              if (accepted === null) return this.uartNote(target.id, `${key}:nohook`, `${sourceBoardId} -> ${target.id} ${pad.id} not delivered`, `${n} at ${baud} baud were pushed onto GPIO${pad.gpioNumber}, but the engine accepted none of them: nothing was delivered.`, bytes.length);
              if (accepted >= bytes.length) return this.uartNote(target.id, key, `${sourceBoardId} -> ${target.id} GPIO${pad.gpioNumber} RX`, `Delivered: the engine accepted ${accepted} of ${bytes.length} bytes at ${baud} baud onto GPIO${pad.gpioNumber} (${pad.id}); which UART reads them is the chip's own pin mapping.`, bytes.length);
              this.uartNote(target.id, `${key}:short`, `${sourceBoardId} -> ${target.id} GPIO${pad.gpioNumber} RX short`, `The engine accepted ${accepted} of ${bytes.length} bytes at ${baud} baud onto GPIO${pad.gpioNumber}: ${bytes.length - accepted} lost (RX queue full).`, bytes.length - accepted);
            });
          } catch { handed = false; }
          if (!handed) undelivered('the engine refused the push');
          continue;
        }
        const ports = runner.uartRxPortsFor?.(pad.gpioNumber) ?? [];
        if (runner.sendUartRx && ports.length) {
          // The count in the line is the queue's answer, per port, never the number offered, and the unit is the one the
          // queue holds: characters. A byte count here would invent loss for every non-ASCII character the firmware
          // prints, because one character is several bytes on the wire and one slot in this queue.
          const offered = text.length;
          for (const port of ports) {
            const name = port === 0 ? 'UART0 (console)' : `UART${port}`;
            const queued = runner.sendUartRx(port, text);
            const k = `${key}:p${port}`;
            if (queued >= offered) this.uartNote(target.id, k, `${sourceBoardId} -> ${target.id} ${name} RX`, `Queued ${queued} of ${offered} characters into ${target.id}'s ${name} receive queue on GPIO${pad.gpioNumber} at ${baud} baud. This runtime carries UART as text, so the bytes are queued as characters and the line timing is not modelled.`, offered);
            else this.uartNote(target.id, `${k}:short`, `${sourceBoardId} -> ${target.id} ${name} RX short`, `Queued ${queued} of ${offered} characters into ${target.id}'s ${name} receive queue on GPIO${pad.gpioNumber} at ${baud} baud: ${offered - queued} lost (RX queue full).`, offered - queued);
          }
          continue;
        }
        const rxPad = consoleRxPad(def);
        if (runner.sendSerialRx && rxPad && rxPad.id === pad.id) {
          // The AVR path hands characters to the emulator's USART receiver, which answers per character: the line reads
          // that answer and reports what the receiver kept, the same shape as the pin-level push one path over.
          const kept = runner.sendSerialRx(text) ?? text.length;
          if (kept >= text.length) this.uartNote(target.id, key, `${sourceBoardId} -> ${target.id} ${pad.id} RX queue`, `Queued ${kept} of ${text.length} characters into ${target.id}'s console UART receiver at ${baud} baud (this board's engine has no pin-level RX hook, so the receiver's own answer is the count).`, text.length);
          else this.uartNote(target.id, `${key}:short`, `${sourceBoardId} -> ${target.id} ${pad.id} RX queue short`, `Queued ${kept} of ${text.length} characters into ${target.id}'s console UART receiver at ${baud} baud: ${text.length - kept} lost (receiver busy or disabled).`, text.length - kept);
          continue;
        }
        undelivered(`this board's engine has no RX path to that pin`);
      }
    }
  }

  /** The NFC tag in range of the first reader: an NTAG215 card on the canvas, or the reader's own "tag present" toggle. */
  private nfcTagInRange(readerId?: string): { uid: string; ndefText: string } | null {
    // The PN532 path (I2C and Adafruit_PN532) reads only a PN532 part; an MFRC522 object names its own wired reader.
    const reader = readerId ? this.project.components.find((c) => c.id === readerId && c.kind === 'mfrc522-rfid') : this.project.components.find((c) => c.kind === 'pn532-nfc');
    if (!reader) return null;
    const rd = getComponentDefinition(reader.kind, this.customComponents);
    const rcx = reader.x + rd.width / 2;
    const rcy = reader.y + rd.height / 2;
    for (const tag of this.project.components) {
      if (tag.kind !== 'ntag215-card') continue;
      const td = getComponentDefinition(tag.kind, this.customComponents);
      const rangePx = Number(tag.props?.readRangeCm ?? td.defaultProps.readRangeCm ?? 3) * 10;
      const dx = Math.max(0, Math.abs(tag.x + td.width / 2 - rcx) - rd.width / 2);
      const dy = Math.max(0, Math.abs(tag.y + td.height / 2 - rcy) - rd.height / 2);
      if (Math.hypot(dx, dy) <= rangePx) {
        return { uid: String(tag.props?.uid ?? td.defaultProps.uid), ndefText: String(tag.props?.ndefText ?? td.defaultProps.ndefText ?? '') };
      }
    }
    return reader.props?.cardPresent ? { uid: String(reader.props.cardUid ?? '04:A3:29:7B:1C:40:80'), ndefText: 'Hello NFC' } : null;
  }

  private readNfcUid(): string | null {
    return this.nfcTagInRange()?.uid ?? null;
  }

  /** Reset buttons wired RST/EN <-> GND reset their board on press (rising edge). */
  private resetPressed = new Set<string>();
  private pollResetButtons(): void {
    for (const btn of this.project.components) {
      if (btn.kind !== 'pushbutton-reset') continue;
      const pressed = Boolean(btn.props?.pressed);
      const was = this.resetPressed.has(btn.id);
      if (pressed && !was) {
        this.resetPressed.add(btn.id);
        for (const w of this.project.wires) {
          const peer =
            w.from.nodeId === btn.id ? w.to : w.to.nodeId === btn.id ? w.from : null;
          if (!peer || !this.runners.has(peer.nodeId)) continue;
          if (['RST', 'RESET', 'EN'].includes(peer.pinId)) this.resetBoard(peer.nodeId);
        }
      } else if (!pressed && was) {
        this.resetPressed.delete(btn.id);
      }
    }
  }

  private dcOpReinitPending = false;

  public updateProjectTopology(project: TcsProject): void {
    this.project = project;
    // Circuit edited while running/paused: snap to the new DC operating point next solve.
    this.dcOpReinitPending = true;
  }

  public sendSerialInput(boardId: string, text: string): void {
    this.runners.get(boardId)?.sendSerialRx?.(text);
    this.appendSerial(boardId, `> ${text}\r\n`);
  }

  /** Test seam: put a runner on a board without starting firmware, so a step can be driven by a fake. The engine
      itself never calls this; it exists because the per-step routing call has no other way to be observed. */
  __setRunnerForTest(boardId: string, runner: BoardRunner): void { this.runners.set(boardId, runner); }

  public step(dtMs: number): void {
    this.simTimeMs += dtMs;
    this.irTick(dtMs);
    this.cd4017Sample();
    for (const f of this.i2c.values()) {
      f.tick(dtMs);
      for (const d of f.displays()) {
        if (this.peripheralState.oledFrames[d.id]?.version !== d.version) this.peripheralState.oledFrames[d.id] = { version: d.version, pixels: d.frame() };
      }
    }
    this.outputs().tick(dtMs);
    this.pollResetButtons();
    const allPinDrives: McuRuntimePinMap = {};

    for (const runner of this.runners.values()) {
      runner.step(dtMs);
      Object.assign(allPinDrives, runner.getPinDrives());
    }
    this.routeUartPads();
    this.routePwmPads();
    Object.assign(allPinDrives, this.shiftRegisterDrives(), this.i2cPinDrives());
    this.dropCameraOwnedDrives(allPinDrives);

    // Update interactive PWM servos connected to PWM pins
    for (const comp of this.project.components) {
      if (comp.kind.startsWith('servo-')) {
        const sigWire = this.project.wires.find(
          (w) =>
            (w.from.nodeId === comp.id && w.from.pinId === 'SIG') ||
            (w.to.nodeId === comp.id && w.to.pinId === 'SIG')
        );
        if (sigWire) {
          const peer = sigWire.from.nodeId === comp.id ? sigWire.to : sigWire.from;
          const drv = allPinDrives[`${peer.nodeId}:${peer.pinId}`];
          // A servo reads the high time of each frame, so a measured pulse wins when the pad edges give one (a real
          // 1-2 ms pulse, which survives a duty that averages to something else). A kind with no stated pulse range in
          // the catalog keeps the averaged-duty mapping: the measurement is not turned into an angle for it.
          const gpio = this.servoSignalPin(peer);
          const hz = this.runners.get(peer.nodeId)?.guestClockHz?.() ?? 0;
          const measured = gpio === undefined ? null : this.pwmTap.measure(peer.nodeId, gpio, hz);
          const fromPulse = measured?.pulseUs == null ? null : servoAngleFromPulse(comp.kind, measured.pulseUs);
          if (fromPulse !== null) {
            this.peripheralState.servoAngles[comp.id] = Math.round(fromPulse);
          } else if (drv && drv.mode === 'pwm') {
            this.peripheralState.servoAngles[comp.id] = Math.round(drv.pwmDuty * 180);
          }
        }
      }
    }

    this.latestTelemetry = solveCircuitElectricalNetwork(
      this.project,
      allPinDrives,
      this.spiceMem,
      dtMs / 1000,
      this.customBoards,
      this.customComponents,
      { reinitFromDcOp: this.dcOpReinitPending, neopixelPixels: (id) => this.peripheralState.neopixels[id] }
    );
    this.dcOpReinitPending = false;

    // Parts with firmware-driven audio state (mic level, amplifier gain / output level)
    for (const router of this.i2s.values()) {
      for (const [id, st] of Object.entries(router.snapshot())) {
        this.latestTelemetry.componentStates[id] = { ...(this.latestTelemetry.componentStates[id] ?? {}), ...st };
      }
    }

    // Record Oscilloscope channels (CH1-CH4 from oscilloscope pod or active board first 4 driven/wired pins)
    const ch = this.sampleOscilloscopeChannels();
    this.scopeBuffer.push({ tMs: Math.round(this.simTimeMs), channels: ch });
    if (this.scopeBuffer.length > 240) this.scopeBuffer.shift();

    // Record 8-ch Logic Analyzer bits
    let bits = 0;
    const activeBoard =
      this.project.boards.find((b) => b.id === this.project.activeBoardId) ?? this.project.boards[0];
    if (activeBoard) {
      const def = getBoardDefinition(activeBoard.boardKind, this.customBoards, activeBoard.revision);
      const gpios = def.pins.filter((p) => p.gpioNumber !== undefined).slice(0, 8);
      gpios.forEach((p, idx) => {
        const v = this.latestTelemetry.nodeVoltages[`${activeBoard.id}:${p.id}`] ?? 0;
        if (v >= 1.65) bits |= 1 << idx;
      });
    }
    this.logicBuffer.push({ tMs: Math.round(this.simTimeMs), bits });
    if (this.logicBuffer.length > 240) this.logicBuffer.shift();
  }

  private sampleOscilloscopeChannels(): [number, number, number, number] {
    const scopeComp = this.project.components.find((c) => c.kind === 'oscilloscope-probe');
    if (scopeComp) {
      return [
        this.latestTelemetry.nodeVoltages[`${scopeComp.id}:CH1`] ?? 0,
        this.latestTelemetry.nodeVoltages[`${scopeComp.id}:CH2`] ?? 0,
        this.latestTelemetry.nodeVoltages[`${scopeComp.id}:CH3`] ?? 0,
        this.latestTelemetry.nodeVoltages[`${scopeComp.id}:CH4`] ?? 0,
      ];
    }
    const activeBoard =
      this.project.boards.find((b) => b.id === this.project.activeBoardId) ?? this.project.boards[0];
    if (!activeBoard) return [0, 0, 0, 0];

    // Pick wired signal pins on the active board first
    const wiredPins: string[] = [];
    for (const w of this.project.wires) {
      if (w.from.nodeId === activeBoard.id && !wiredPins.includes(w.from.pinId)) {
        wiredPins.push(w.from.pinId);
      } else if (w.to.nodeId === activeBoard.id && !wiredPins.includes(w.to.pinId)) {
        wiredPins.push(w.to.pinId);
      }
    }
    const def = getBoardDefinition(activeBoard.boardKind, this.customBoards, activeBoard.revision);
    for (const p of def.pins) {
      if (wiredPins.length >= 4) break;
      if (p.type !== 'vcc' && p.type !== 'gnd' && !wiredPins.includes(p.id)) {
        wiredPins.push(p.id);
      }
    }
    return [
      this.latestTelemetry.nodeVoltages[`${activeBoard.id}:${wiredPins[0] ?? ''}`] ?? 0,
      this.latestTelemetry.nodeVoltages[`${activeBoard.id}:${wiredPins[1] ?? ''}`] ?? 0,
      this.latestTelemetry.nodeVoltages[`${activeBoard.id}:${wiredPins[2] ?? ''}`] ?? 0,
      this.latestTelemetry.nodeVoltages[`${activeBoard.id}:${wiredPins[3] ?? ''}`] ?? 0,
    ];
  }

  /** Active-low on-board LEDs (Blue Pill PC13): lit only while the firmware drives the pin low, so they come from the drive state, not the net voltage. */
  private activeLowBoardLeds(): Record<string, boolean> | undefined {
    let out: Record<string, boolean> | undefined;
    for (const board of this.project.boards) {
      const def = getBoardDefinition(board.boardKind, this.customBoards);
      if (!def.builtInLedActiveLow || def.builtInLedGpio === undefined) continue;
      const pin = def.pins.find((p) => p.gpioNumber === def.builtInLedGpio);
      const drive = pin ? this.runners.get(board.id)?.getPinDrives()[`${board.id}:${pin.id}`] : undefined;
      (out ??= {})[board.id] = activeLowLedLit(drive);
    }
    return out;
  }

  public getTelemetry(): CircuitTelemetry {
    this.latestTelemetry.boardLeds = this.boardLeds; // on-board LEDs (Pico, Pico W internal LEDs and the Blue Pill's active-low LED): ONE map, same object, updated as the firmware writes
    Object.assign(this.boardLeds, this.activeLowBoardLeds()); // active-low LEDs come from the drive state at read time
    return this.latestTelemetry;
  }

  /** Board output only: what the program printed. A simulator notice (a skipped statement) is never in here. */
  public getSerialLogs(): Record<string, string> {
    return this.serialLogs;
  }

  /** What the serial panel shows: board output with the simulator's own notice lines in program order. Anything that
      reads the log as program output uses getSerialLogs(), which never carries a notice. */
  public getSerialDisplay(): Record<string, string> {
    return this.serialDisplay;
  }

  private appendSerial(boardId: string, text: string): void {
    this.serialLogs[boardId] = ((this.serialLogs[boardId] ?? '') + text).slice(-12000);
    this.serialDisplay[boardId] = ((this.serialDisplay[boardId] ?? '') + text).slice(-14000);
  }

  /** A notice line in the serial panel (a skipped statement): it never joins the board's output. */
  private appendSerialNotice(boardId: string, text: string): void {
    this.serialDisplay[boardId] = ((this.serialDisplay[boardId] ?? '') + text).slice(-14000);
  }

  /** Drain the synthesized I2C pad edges for a board (cycle-stamped SDA/SCL transitions per controller port). */
  public takeI2cPadEdges(boardId: string): { batches: I2cPadEdgeBatch[]; droppedEdges: number } {
    const b = this.i2cPadEdgeBatches[boardId];
    if (!b) return { batches: [], droppedEdges: 0 };
    const out = { batches: b.batches, droppedEdges: b.droppedEdges };
    delete this.i2cPadEdgeBatches[boardId];
    return out;
  }

  public getProtocolEvents(): ProtocolEvent[] {
    return this.protocolEvents;
  }

  public getScopeSamples(): ScopeSample[] {
    return this.scopeBuffer;
  }

  public getLogicSamples(): LogicSample[] {
    return this.logicBuffer;
  }

  public getPeripheralState(): PeripheralVisualState {
    // The camera panel says which owned pins the sketch is driving, so a student whose LED stopped working sees why without
    // reading the protocol log. Cleared for a board whose camera is off: a drive there is not a conflict.
    for (const [boardId, pins] of Object.entries(this.cameraConflicts)) {
      const st = this.peripheralState.cameras[boardId];
      if (!st) continue;
      st.conflictPins = st.initialized ? [...pins] : [];
    }
    return this.peripheralState;
  }

  public getCpuSnapshots(): CpuDebugSnapshot[] {
    return Array.from(this.runners.values()).map((r) => r.getDebugSnapshot());
  }

  public getBoardMonitor(boardId: string): BoardMonitor | null {
    return this.runners.get(boardId)?.getMonitor?.() ?? null;
  }

  /** A board's cumulative pacing counters (worker-backed boards only), for the speed readout. Null when the board is synchronous. */
  public getBoardPacing(boardId: string): { requestedMs: number; emulatedMs: number; droppedMs: number } | null {
    return this.runners.get(boardId)?.stats?.() ?? null;
  }

  /** Hand each board its own pacing snapshot (the aggregate where none is given; null clears), so a monitor panel judges the board it sits under. */
  public setPacing(snapshot: import('./pacing/verdict').PacingSnapshot | null, byBoard?: Record<string, import('./pacing/verdict').PacingSnapshot>): void {
    for (const [id, r] of this.runners) r.setPacing?.(byBoard?.[id] ?? snapshot);
  }

  /** Which engine runs a board, from the runner that was actually created; null for boards that name none. */
  public getBoardEngine(boardId: string): { kind: 'esp32sim' | 'interpreter' | 'generic-hex' | 'stopped'; name: string } | null {
    const r = this.runners.get(boardId);
    return r?.engineKind && r.engineName ? { kind: r.engineKind, name: r.engineName } : null;
  }

  public readBoardMemory(boardId: string, regionId: string, offset: number, length: number): Uint8Array {
    return this.runners.get(boardId)?.readMemory?.(regionId, offset, length) ?? new Uint8Array(length);
  }

  public getComponentMonitor(): ComponentMonitorEntry[] {
    return buildComponentMonitor(this.project, this.latestTelemetry, this.customComponents);
  }

  public getSimTimeMs(): number {
    return this.simTimeMs;
  }
}
