import { chooseEsp32Engine, getEsp32simFactory, isEsp32Family, noticeEsp32RomStopped, noticeEsp32StartStopped, romChipFor, setRunnerEngine, safeFallbackBoard, StoppedBoardRunner } from './esp32sim/engineSelect';
import {
  AVRADC,
  AVREEPROM,
  EEPROMMemoryBackend,
  eepromConfig,
  AVRIOPort,
  AVRTimer,
  AVRUSART,
  CPU,
  PinState,
  adcConfig,
  avrInstruction,
  portAConfig,
  portBConfig,
  portCConfig,
  portDConfig,
  portEConfig,
  portFConfig,
  portGConfig,
  portHConfig,
  portJConfig,
  portKConfig,
  portLConfig,
  timer0Config,
  timer1Config,
  timer2Config,
  usart0Config,
} from 'avr8js';
import { GPIOPinState, RP2040 } from 'rp2040js';
const FLASH_START_ADDRESS = 0x10000000;
import type {
  BoardDefinition,
  CpuDebugSnapshot,
  FirmwareBinaryInfo,
  TcsBoard,
} from '../types/circuit';
import type { McuPinDriveState } from './spiceSolver';
import { Stm32F1Runner } from './stm32/runner';
import { SourceFirmwareRuntime, type PeripheralBusCallbacks } from './cPythonRuntime';
import {
  ATMEGA328P_IO,
  AVR_EEPROM_BYTES,
  bin8,
  decodeSreg,
  decodeXpsr,
  hex,
  type BoardMonitor,
  type Monitorable,
  type RegisterEntry,
} from './monitor';

export interface BoardRunner extends Partial<Monitorable> {
  step(dtMs: number): void;
  getPinDrives(): Record<string, McuPinDriveState>;
  getDebugSnapshot(): CpuDebugSnapshot;
  sendSerialRx?(text: string): number | undefined;
  /** Text into one UART port's RX queue (0 = console), returning how many characters were queued: the queue is bounded
      and the rest are lost, so a caller reports the count it got back, never the count it offered. */
  sendUartRx?(port: number, text: string): number;
  /** The UART ports of this runtime whose receive pin is this GPIO: empty when no port listens there. */
  uartRxPortsFor?(gpio: number): number[];
  /** Console UART TX pad edges synthesized by the engine since the last take (empty when no pad is configured). */
  takeUartPadEdges?(): import('./esp32sim/uartPad').UartPadEdge[];
  /** The pad those edges belong to, with its baud and the guest clock the engine reported; null when none is configured. */
  uartPad?(): { gpio: number; baud: number; hz: number } | null;
  /** Engine UART TX records (patch 0007: byte, routed pads, baud per byte) since the last take. Null when the engine
      has no UART hook: the caller stays on the console-edge path above. */
  takeUartTxRecords?(): import('./esp32sim/uartRecords').UartTxRecord[] | null;
  /** A wired part's TX bytes onto a chip pad, toward the UART whose RX route matches (patch 0007). False = not
      delivered (no hook, or the runner is down); never a silent ok. */
  pushUartRx?(gpio: number, baud: number, bytes: number[], onResult?: (accepted: number | null | 'unconfirmed') => void): boolean;
  /** What the UART hook lost or refused so far (cumulative), so it can be shown. */
  uartHookStats?(): { recordsDropped: number; recordsInvalid: number; rxPushed: number; txOverflow: number; rxDropped: number; workerDropped: number };
  /** LEDC/PWM pad edges synthesized by the engine since the last take (empty when nothing drives PWM). */
  takePwmPadEdges?(): import('./esp32sim/ledcPad').PwmPadEdge[];
  /** The guest clock in Hz the engine's cycles are counted in (0 before the engine reports it). Edge consumers need it. */
  guestClockHz?(): number;
  /** Simulated Wi-Fi/BLE radio (ESP32 source runtimes). Null until firmware uses it. */
  getRadio?(): import('./radio').RadioEngine | null;
  dispose?(): void;
  /** Cumulative pacing counters for a worker-backed engine (requested, applied and dropped ms). Absent on a synchronous
      runner, which applies exactly what it is asked for. */
  stats?(): { requestedMs: number; emulatedMs: number; droppedMs: number };
  /** The app's measured pacing for this frame, for a runner whose monitor panel quotes it. Null clears it. */
  setPacing?(snapshot: import('./pacing/verdict').PacingSnapshot | null): void;
  /** Which engine runs this board: a kind for the UI to translate, and words (shown next to the emulation badge). */
  engineKind?: 'esp32sim' | 'interpreter' | 'generic-hex' | 'stopped';
  engineName?: string;
}

const attinyPortBConfig = {
  PIN: 0x16,
  DDR: 0x17,
  PORT: 0x18,
  externalInterrupts: [],
};

/**
 * Real cycle-accurate AVR8 machine-code runner backed by avr8js.
 */
export class Avr8HexRunner implements BoardRunner {
  private cpu: CPU;
  private eeprom?: EEPROMMemoryBackend;
  private flashBytes = new Uint8Array(0);
  private ports: Map<string, AVRIOPort> = new Map();
  private usart: AVRUSART;
  private pinDrives: Record<string, McuPinDriveState> = {};
  private cyclesPerMs = 16000;
  private adc: AVRADC;

  constructor(
    private board: TcsBoard,
    private boardDef: BoardDefinition,
    firmware: FirmwareBinaryInfo,
    private callbacks: PeripheralBusCallbacks
  ) {
    this.cyclesPerMs = Math.max(1000, boardDef.clockMhz * 1000);
    const progBytes = new Uint8Array(Math.max(32768, firmware.bytes.length + 2));
    progBytes.fill(0xff);
    for (const block of firmware.blocks) {
      const base = block.address;
      for (let i = 0; i < block.data.length; i++) {
        if (base + i < progBytes.length) progBytes[base + i] = block.data[i];
      }
    }
    const progMem = new Uint16Array(progBytes.buffer);
    this.cpu = new CPU(progMem);

    if (boardDef.kind.includes('attiny')) {
      const pb = new AVRIOPort(this.cpu, attinyPortBConfig);
      this.ports.set('B', pb);
      pb.addListener(() => this.syncPortPins('B', pb));
    } else {
      const cfgs: Array<[string, any]> = [
        ['A', portAConfig],
        ['B', portBConfig],
        ['C', portCConfig],
        ['D', portDConfig],
        ['E', portEConfig],
        ['F', portFConfig],
        ['G', portGConfig],
        ['H', portHConfig],
        ['J', portJConfig],
        ['K', portKConfig],
        ['L', portLConfig],
      ];
      for (const [letter, cfg] of cfgs) {
        if (boardDef.pins.some((p) => p.avrPort === letter)) {
          const port = new AVRIOPort(this.cpu, cfg);
          this.ports.set(letter, port);
          port.addListener(() => this.syncPortPins(letter, port));
        }
      }
    }

    this.usart = new AVRUSART(this.cpu, usart0Config, this.boardDef.clockMhz * 1_000_000);
    this.usart.onByteTransmit = (b: number) => {
      const ch = String.fromCharCode(b);
      this.callbacks.onSerialOut(ch);
      this.callbacks.onProtocolEvent({
        bus: 'UART',
        boardId: this.board.id,
        summary: `USART0 TX '${ch === '\n' ? '\\n' : ch}' (0x${b.toString(16)})`,
        detail: `avr8js cycle=${this.cpu.cycles}`,
      });
    };

    new AVRTimer(this.cpu, timer0Config);
    new AVRTimer(this.cpu, timer1Config);
    new AVRTimer(this.cpu, timer2Config);
    this.adc = new AVRADC(this.cpu, adcConfig);
    this.adc.avcc = boardDef.operatingVoltage;
    if (!boardDef.kind.includes('attiny')) {
      this.eeprom = new EEPROMMemoryBackend(AVR_EEPROM_BYTES(boardDef.kind));
      new AVREEPROM(this.cpu, this.eeprom, eepromConfig);
    }
    this.flashBytes = progBytes;
    this.programmedBytes = firmware.totalBytes;

    // ATmega328P SPI, from the datasheet register summary in data space: SPCR 0x4c, SPSR 0x4d, SPDR 0x4e.
    // The Arduino SPI library is compiled AVR code, so it writes these registers itself: a write to SPDR with SPE and
    // MSTR set clocks one byte out and one byte back, and the wire is the parts on the bus, not a constant.
    const SPCR = 0x4c;
    const SPSR = 0x4d;
    const SPDR = 0x4e;
    this.cpu.writeHooks[SPDR] = (value: number) => {
      const spcr = this.cpu.data[SPCR];
      const master = (spcr & 0x40) !== 0 && (spcr & 0x10) !== 0; // SPE and MSTR
      if (!master || !this.callbacks.onSpiByte) return false; // SPI off: the register just holds the byte
      this.cpu.data[SPDR] = this.callbacks.onSpiByte(value & 0xff) & 0xff;
      this.cpu.data[SPSR] = (this.cpu.data[SPSR] | 0x80) & 0xff; // SPIF: the eight bits are done
      // No report here: the engine's spiTransferByte already reports this transfer once, with the parts it reached.
      return true; // the byte went out on the wire; SPDR already holds what came back
    };
    // The library clears SPIF by reading SPSR and then SPDR, so a read of SPDR clears it here.
    this.cpu.readHooks[SPDR] = () => {
      const v = this.cpu.data[SPDR];
      this.cpu.data[SPSR] = this.cpu.data[SPSR] & ~0x80 & 0xff;
      return v;
    };
  }

  private programmedBytes = 0;
  /** The last level reported per GPIO, so a port sync reports an edge only when the level really changed. */
  private lastPinLevel = new Map<number, boolean>();

  public getMonitor(): BoardMonitor {
    const d = this.cpu.data;
    const reg = (name: string, value: number, bits = 8, address?: number, note?: string): RegisterEntry => ({ name, value, bits, address, note });
    const pair = (name: string, lo: number) => reg(name, d[lo] | (d[lo + 1] << 8), 16, lo);
    const sreg = this.cpu.SREG;
    const core: RegisterEntry[] = [
      reg('PC', this.cpu.pc * 2, 16, undefined, `word address ${hex(this.cpu.pc, 16)}`),
      reg('SP', this.cpu.SP, 16),
      reg('SREG', sreg, 8, 0x5f, decodeSreg(sreg)),
      pair('X (R27:R26)', 26),
      pair('Y (R29:R28)', 28),
      pair('Z (R31:R30)', 30),
    ];
    const gpr = Array.from({ length: 32 }, (_, i) => reg(`R${i}`, d[i], 8, i));
    const named = this.boardDef.kind.match(/uno|nano|pro-mini|atmega328|atmega168|mini/) ? ATMEGA328P_IO : null;
    const io: RegisterEntry[] = named
      ? named.map(([a, n]) => reg(n, d[a], 8, a, bin8(d[a])))
      : Array.from({ length: 0xe0 }, (_, i) => i + 0x20)
          .filter((a) => d[a] !== 0)
          .map((a) => reg(`IO@${hex(a)}`, d[a], 8, a, bin8(d[a])));
    return {
      engine: 'avr8js cycle-accurate AVR',
      level: 'emulated',
      summary: [
        ['Cycles', String(this.cpu.cycles)],
        ['Clock', `${this.boardDef.clockMhz} MHz`],
        ['Flash programmed', `${this.programmedBytes} B / ${this.boardDef.flashKb * 1024} B`],
        ['SRAM', `${this.boardDef.ramKb * 1024} B`],
        ['EEPROM', this.eeprom ? `${this.eeprom.memory.length} B` : 'not emulated'],
      ],
      groups: [
        { id: 'core', title: 'CPU core', entries: core },
        { id: 'gpr', title: 'General registers R0–R31', entries: gpr },
        { id: 'io', title: named ? 'I/O registers (ATmega328P map)' : 'I/O registers (non-zero)', entries: io },
      ],
      regions: [
        { id: 'flash', label: 'Flash (program)', base: 0, size: this.boardDef.flashKb * 1024, used: this.programmedBytes, readable: true },
        { id: 'regs', label: 'Registers + I/O (data 0x00–0xFF)', base: 0, size: Math.min(0x100, d.length), readable: true },
        { id: 'sram', label: 'SRAM', base: 0x100, size: Math.min(this.boardDef.ramKb * 1024, Math.max(0, d.length - 0x100)), readable: true },
        ...(this.eeprom ? [{ id: 'eeprom', label: 'EEPROM', base: 0, size: this.eeprom.memory.length, readable: true }] : []),
      ],
      variables: [],
      tasks: [],
    };
  }

  public readMemory(regionId: string, offset: number, length: number): Uint8Array {
    const out = new Uint8Array(length).fill(regionId === 'flash' || regionId === 'eeprom' ? 0xff : 0);
    const src =
      regionId === 'flash' ? { buf: this.flashBytes, base: 0 }
      : regionId === 'eeprom' && this.eeprom ? { buf: this.eeprom.memory, base: 0 }
      : regionId === 'regs' ? { buf: this.cpu.data, base: 0 }
      : regionId === 'sram' ? { buf: this.cpu.data, base: 0x100 }
      : null;
    if (!src) return out;
    for (let i = 0; i < length; i++) {
      const v = src.buf[src.base + offset + i];
      if (v !== undefined) out[i] = v;
    }
    return out;
  }

  private syncPortPins(letter: string, port: AVRIOPort): void {
    for (const p of this.boardDef.pins) {
      if (p.avrPort === letter && p.avrBit !== undefined) {
        const st = port.pinState(p.avrBit);
        const drive: McuPinDriveState = {
          mode:
            st === PinState.InputPullUp
              ? 'input_pullup'
              : st === PinState.Input
              ? 'input'
              : 'output',
          digitalHigh: st === PinState.High,
          pwmDuty: st === PinState.High ? 1 : 0,
        };
        this.pinDrives[`${this.board.id}:${p.id}`] = drive;
        if (p.gpioNumber !== undefined) {
          this.pinDrives[`${this.board.id}:GPIO${p.gpioNumber}`] = drive;
          // Compiled firmware reaches clocked parts the same way source code does: an edge, reported once, on the
          // same onPinWrite path. Without this a 74HC595's latch clock never moves for a .hex build, so the byte
          // shifts in and the outputs never follow. Only a level change is reported, because a part that shifts on a
          // high level (the 595 shifts on every high call) would otherwise shift once per port sync.
          const last = this.lastPinLevel.get(p.gpioNumber);
          if (last !== drive.digitalHigh) {
            this.lastPinLevel.set(p.gpioNumber, drive.digitalHigh);
            this.callbacks.onPinWrite?.(p.gpioNumber, drive.digitalHigh);
          }
        }
      }
    }
  }

  public step(dtMs: number): void {
    // Sync external input voltages into AVR PIN registers
    for (const p of this.boardDef.pins) {
      if (p.avrPort && p.avrBit !== undefined) {
        const port = this.ports.get(p.avrPort);
        // Both plain inputs and INPUT_PULLUP pins follow the externally driven level. The solver stamps the
        // internal pull-up, so an open pin reads HIGH and a button to GND reads LOW. avr8js does not model the
        // pull-up itself: its PIN bit stays 0 until setPin() is called.
        if (port) {
          const st = port.pinState(p.avrBit);
          if (st === PinState.Input || st === PinState.InputPullUp) {
            port.setPin(p.avrBit, this.callbacks.readPinVoltage(p.id) >= 2.2);
          }
        }
      }
      // Feed the ADC multiplexer with the real node voltage (volts, as avr8js expects).
      if (p.adcChannel !== undefined && p.avrPort) {
        this.adc.channelValues[p.adcChannel] = this.callbacks.readPinVoltage(p.id);
      }
    }

    // analogReference(EXTERNAL) (ADMUX REFS=00): the conversion range is the AREF pin voltage. avr8js already handles
    // AVcc (REFS=01) and the 1.1 V bandgap (REFS=11). An unconnected AREF reads 0 V; fall back to the board voltage
    // rather than dividing by zero.
    if (this.boardDef.pins.some((p) => p.id === 'AREF')) {
      const aref = this.callbacks.readPinVoltage('AREF');
      this.adc.aref = aref > 0.05 ? aref : this.boardDef.operatingVoltage;
    }

    // Real time: dtMs of simulated time = dtMs x clock cycles. A very long frame (background tab) is capped at 100 ms
    // of CPU time so the UI cannot freeze.
    const cappedMs = Math.min(100, Math.max(0, dtMs));
    const targetCycles = Math.round(cappedMs * this.cyclesPerMs);
    const end = this.cpu.cycles + targetCycles;
    while (this.cpu.cycles < end) {
      avrInstruction(this.cpu);
      this.cpu.tick();
    }
    for (const [letter, port] of this.ports.entries()) {
      this.syncPortPins(letter, port);
    }
  }

  /** Characters into the AVR's USART receiver, returning how many it kept. avr8js answers per byte - false when the
      receiver is busy or disabled, undefined when it takes the byte - and the old version threw that answer away, so the
      count a line could report was unknown when it was only unread. */
  public sendSerialRx(text: string): number {
    let kept = 0;
    for (let i = 0; i < text.length; i++) {
      if (this.usart.writeByte(text.charCodeAt(i), true) !== false) kept++;
    }
    return kept;
  }

  public getPinDrives(): Record<string, McuPinDriveState> {
    return this.pinDrives;
  }

  public getDebugSnapshot(): CpuDebugSnapshot {
    const regs: Record<string, string | number> = {};
    for (let i = 16; i <= 23; i++) {
      regs[`R${i}`] = `0x${(this.cpu.data[i] ?? 0).toString(16).padStart(2, '0')}`;
    }
    regs['SREG'] = `0x${this.cpu.SREG.toString(16).padStart(2, '0')}`;
    return {
      boardId: this.board.id,
      engine: 'avr8js Cycle-Accurate CPU',
      pc: this.cpu.pc * 2,
      sp: this.cpu.SP,
      cycles: this.cpu.cycles,
      halted: false,
      registers: regs,
    };
  }
}

/**
 * RP2040 Cortex-M0+ real machine-code emulator backed by rp2040js.
 */
export class Rp2040HexRunner implements BoardRunner {
  private rp: RP2040;
  private stepCarry = 0;
  private programmedBytes = 0;
  private pinDrives: Record<string, McuPinDriveState> = {};

  constructor(
    private board: TcsBoard,
    private boardDef: BoardDefinition,
    firmware: FirmwareBinaryInfo,
    private callbacks: PeripheralBusCallbacks
  ) {
    this.rp = new RP2040();
    this.programmedBytes = firmware.totalBytes;
    this.rp.flash.fill(0xff);
    for (const block of firmware.blocks) {
      const off = block.address >= FLASH_START_ADDRESS ? block.address - FLASH_START_ADDRESS : block.address;
      for (let i = 0; i < block.data.length; i++) {
        if (off + i >= 0 && off + i < this.rp.flash.length) {
          this.rp.flash[off + i] = block.data[i];
        }
      }
    }
    // Load vector table SP & Reset Vector directly so bare flash images boot immediately
    const sp = this.rp.flashView.getUint32(0, true);
    const resetPc = this.rp.flashView.getUint32(4, true);
    this.rp.core.SP = sp && sp !== 0xffffffff ? sp : 0x20042000;
    this.rp.core.PC = resetPc && resetPc !== 0xffffffff ? resetPc & ~1 : FLASH_START_ADDRESS;

    for (let i = 0; i < this.rp.gpio.length; i++) {
      // Enable SIO function by default for bare Thumb demos if not overwritten
      this.rp.gpio[i].ctrl = 5;
      this.rp.gpio[i].addListener(() => this.syncGpio(i));
    }
    this.rp.uart[0].onByte = (b: number) => {
      this.callbacks.onSerialOut(String.fromCharCode(b));
    };
  }

  private syncGpio(gpioNum: number): void {
    const pin = this.rp.gpio[gpioNum];
    if (!pin) return;
    const st = pin.value;
    const isOut = st === GPIOPinState.High || st === GPIOPinState.Low;
    const drive: McuPinDriveState = {
      mode: isOut ? 'output' : st === GPIOPinState.InputPullUp ? 'input_pullup' : 'input',
      digitalHigh: st === GPIOPinState.High,
      pwmDuty: st === GPIOPinState.High ? 1 : 0,
    };
    this.pinDrives[`${this.board.id}:GPIO${gpioNum}`] = drive;
    this.pinDrives[`${this.board.id}:GP${gpioNum}`] = drive;
  }

  public step(dtMs: number): void {
    // 2000 steps per simulated ms, exactly: no minimum per call (it made slow motion run 15x too fast), the fraction carries over.
    const want = Math.max(0, dtMs) * 2000 + this.stepCarry;
    const steps = Math.min(40_000, Math.floor(want));
    this.stepCarry = steps >= 40_000 ? 0 : want - steps;
    for (let i = 0; i < steps; i++) {
      this.rp.step();
    }
    for (let i = 0; i < 29; i++) {
      this.syncGpio(i);
    }
  }

  public getPinDrives(): Record<string, McuPinDriveState> {
    return this.pinDrives;
  }

  public getMonitor(): BoardMonitor {
    const c = this.rp.core;
    const r = (name: string, value: number, note?: string): RegisterEntry => ({ name, value: value >>> 0, bits: 32, note });
    const gpio: RegisterEntry[] = this.rp.gpio.slice(0, 30).map((g, i) => ({
      name: `GPIO${i}`, value: g.ctrl & 0x1f, bits: 8,
      note: `FUNCSEL=${g.ctrl & 0x1f}${(g.ctrl & 0x1f) === 5 ? " (SIO)" : ""} · ${GPIOPinState[g.value]}`,
    }));
    return {
      engine: 'rp2040js ARM Cortex-M0+',
      level: 'emulated',
      summary: [
        ['Cycles', String(c.cycles)],
        ['Flash programmed', `${this.programmedBytes} B / ${this.rp.flash.length} B`],
        ['SRAM', `${this.rp.sram.length} B`],
      ],
      groups: [
        {
          id: 'core',
          title: 'Core registers',
          entries: [
            ...Array.from({ length: 13 }, (_, i) => r(`R${i}`, c.registers[i])),
            r('SP', c.SP), r('LR', c.LR), r('PC', c.PC), r('xPSR', c.xPSR, decodeXpsr(c.xPSR)),
          ],
        },
        { id: 'gpio', title: 'GPIO control', entries: gpio },
      ],
      regions: [
        { id: 'flash', label: 'Flash (XIP)', base: FLASH_START_ADDRESS, size: this.rp.flash.length, used: this.programmedBytes, readable: true },
        { id: 'sram', label: 'SRAM', base: 0x20000000, size: this.rp.sram.length, readable: true },
      ],
      variables: [],
      tasks: [],
    };
  }

  public readMemory(regionId: string, offset: number, length: number): Uint8Array {
    const buf = regionId === 'flash' ? this.rp.flash : regionId === 'sram' ? this.rp.sram : null;
    const out = new Uint8Array(length).fill(regionId === 'flash' ? 0xff : 0);
    if (buf) for (let i = 0; i < length; i++) if (buf[offset + i] !== undefined) out[i] = buf[offset + i];
    return out;
  }

  public getDebugSnapshot(): CpuDebugSnapshot {
    const regs: Record<string, string | number> = {};
    for (let i = 0; i < 8; i++) {
      regs[`R${i}`] = `0x${(this.rp.core.registers[i] >>> 0).toString(16).padStart(8, '0')}`;
    }
    return {
      boardId: this.board.id,
      engine: 'rp2040js ARM Cortex-M0+',
      pc: this.rp.core.PC >>> 0,
      sp: this.rp.core.SP >>> 0,
      cycles: this.rp.core.cycles,
      halted: false,
      registers: regs,
    };
  }
}

/**
 * Lightweight ARM Cortex-M Thumb-1/2 + RISC-V RV32I binary runner for STM32 & ESP32-C3/S3 HEX/BIN/ELF files.
 */
export class GenericArmRiscvHexRunner implements BoardRunner {
  engineKind?: 'esp32sim' | 'interpreter' | 'generic-hex' | 'stopped';
  engineName?: string;
  private flash = new Map<number, number>();
  private ram = new Map<number, number>();
  private regs = new Int32Array(32);
  private pc = 0;
  private cycles = 0;
  private stepCarry = 0;
  private zFlag = false;
  private pinDrives: Record<string, McuPinDriveState> = {};
  private stmGpioOdr: Record<number, number> = {};
  private espGpioOut = 0;

  constructor(
    private board: TcsBoard,
    private boardDef: BoardDefinition,
    private firmware: FirmwareBinaryInfo,
    private callbacks: PeripheralBusCallbacks
  ) {
    for (const block of firmware.blocks) {
      for (let i = 0; i < block.data.length; i++) {
        this.flash.set((block.address + i) >>> 0, block.data[i]);
      }
    }
    if (boardDef.family === 'arm-cortex-m' || boardDef.family === 'arm-cortex-a') {
      const sp = this.read32(firmware.baseAddress);
      const rv = this.read32(firmware.baseAddress + 4);
      this.regs[13] = sp || 0x20005000;
      this.pc = rv ? rv & ~1 : firmware.baseAddress;
    } else {
      this.pc = firmware.entryPoint || firmware.baseAddress;
    }
  }

  private read8(addr: number): number {
    const u = addr >>> 0;
    return this.flash.get(u) ?? this.ram.get(u) ?? 0;
  }

  private read16(addr: number): number {
    return this.read8(addr) | (this.read8(addr + 1) << 8);
  }

  private read32(addr: number): number {
    const u = addr >>> 0;
    if (u === 0x60004004) return this.espGpioOut;
    if ((u & 0xffff0000) === 0x40010000 || (u & 0xffff0000) === 0x40020000) {
      return this.stmGpioOdr[u & 0xfffffc00] ?? 0;
    }
    return (
      (this.read8(u) |
        (this.read8(u + 1) << 8) |
        (this.read8(u + 2) << 16) |
        (this.read8(u + 3) << 24)) >>>
      0
    );
  }

  private write32(addr: number, val: number): void {
    const u = addr >>> 0;
    const v = val >>> 0;
    // ESP32 GPIO_OUT / W1TS / W1TC MMIO
    if (u === 0x60004004) {
      this.espGpioOut = v;
      this.syncEspGpio();
      return;
    }
    if (u === 0x60004008) {
      this.espGpioOut |= v;
      this.syncEspGpio();
      return;
    }
    if (u === 0x6000400c) {
      this.espGpioOut &= ~v;
      this.syncEspGpio();
      return;
    }
    // STM32 GPIO ODR (offset 0x0C on F1, 0x14 on F4) & BSRR
    if ((u & 0xffff0000) === 0x40010000 || (u & 0xffff0000) === 0x40020000) {
      const portBase = u & 0xfffffc00;
      const off = u & 0x3ff;
      if (off === 0x0c || off === 0x14) {
        this.stmGpioOdr[portBase] = v;
        this.syncStmPort(portBase, v);
      } else if (off === 0x10 || off === 0x18) {
        const cur = this.stmGpioOdr[portBase] ?? 0;
        const next = (cur | (v & 0xffff)) & ~((v >>> 16) & 0xffff);
        this.stmGpioOdr[portBase] = next;
        this.syncStmPort(portBase, next);
      }
      return;
    }
    // UART FIFO write heuristic
    if (u === 0x60000000 || u === 0x40013804) {
      this.callbacks.onSerialOut(String.fromCharCode(v & 0xff));
      return;
    }
    this.ram.set(u, v & 0xff);
    this.ram.set(u + 1, (v >>> 8) & 0xff);
    this.ram.set(u + 2, (v >>> 16) & 0xff);
    this.ram.set(u + 3, (v >>> 24) & 0xff);
  }

  private syncEspGpio(): void {
    for (let g = 0; g < 32; g++) {
      const high = (this.espGpioOut & (1 << g)) !== 0;
      const drv: McuPinDriveState = { mode: 'output', digitalHigh: high, pwmDuty: high ? 1 : 0 };
      this.pinDrives[`${this.board.id}:GPIO${g}`] = drv;
    }
  }

  private syncStmPort(portBase: number, odr: number): void {
    const portMap: Record<number, string> = {
      0x40010800: 'A',
      0x40010c00: 'B',
      0x40011000: 'C',
      0x40020000: 'A',
      0x40020400: 'B',
      0x40020800: 'C',
    };
    const letter = portMap[portBase] ?? 'C';
    for (let b = 0; b < 16; b++) {
      const high = (odr & (1 << b)) !== 0;
      const drv: McuPinDriveState = { mode: 'output', digitalHigh: high, pwmDuty: high ? 1 : 0 };
      this.pinDrives[`${this.board.id}:P${letter}${b}`] = drv;
      if (letter === 'C' && b === 13) {
        this.pinDrives[`${this.board.id}:GPIO45`] = drv;
      }
    }
  }

  public step(dtMs: number): void {
    // 2000 steps per simulated ms, exactly: no minimum per call (it made slow motion run 15x too fast), the fraction carries over.
    const want = Math.max(0, dtMs) * 2000 + this.stepCarry;
    const steps = Math.min(40_000, Math.floor(want));
    this.stepCarry = steps >= 40_000 ? 0 : want - steps;
    const isArm = this.boardDef.family === 'arm-cortex-m' || this.boardDef.family === 'arm-cortex-a';

    for (let s = 0; s < steps; s++) {
      this.cycles++;
      if (isArm) {
        this.stepThumb();
      } else {
        this.stepRiscV();
      }
    }
  }

  private stepThumb(): void {
    const hw = this.read16(this.pc);
    const curPc = this.pc;
    this.pc += 2;
    if ((hw & 0xf800) === 0x4800) {
      // LDR rt, [pc, #imm8*4]
      const rt = (hw >> 8) & 7;
      const imm = (hw & 0xff) * 4;
      const addr = ((curPc + 4) & ~3) + imm;
      this.regs[rt] = this.read32(addr);
    } else if ((hw & 0xf800) === 0x6800) {
      const rt = hw & 7;
      const rn = (hw >> 3) & 7;
      const imm = ((hw >> 6) & 0x1f) * 4;
      this.regs[rt] = this.read32((this.regs[rn] >>> 0) + imm);
    } else if ((hw & 0xf800) === 0x6000) {
      const rt = hw & 7;
      const rn = (hw >> 3) & 7;
      const imm = ((hw >> 6) & 0x1f) * 4;
      this.write32((this.regs[rn] >>> 0) + imm, this.regs[rt]);
    } else if ((hw & 0xffc0) === 0x4040) {
      const rd = hw & 7;
      const rm = (hw >> 3) & 7;
      this.regs[rd] ^= this.regs[rm];
      this.zFlag = this.regs[rd] === 0;
    } else if ((hw & 0xf800) === 0x3800) {
      const rd = (hw >> 8) & 7;
      const imm = hw & 0xff;
      this.regs[rd] = (this.regs[rd] - imm) | 0;
      this.zFlag = this.regs[rd] === 0;
    } else if ((hw & 0xff00) === 0xd100) {
      if (!this.zFlag) {
        let off = hw & 0xff;
        if (off & 0x80) off -= 256;
        this.pc = curPc + 4 + off * 2;
      }
    } else if ((hw & 0xf800) === 0xe000) {
      let off = hw & 0x7ff;
      if (off & 0x400) off -= 2048;
      this.pc = curPc + 4 + off * 2;
    }
  }

  private stepRiscV(): void {
    const insn = this.read32(this.pc);
    const curPc = this.pc;
    this.pc += 4;
    if (insn === 0) return;

    const opcode = insn & 0x7f;
    const rd = (insn >> 7) & 31;
    const funct3 = (insn >> 12) & 7;
    const rs1 = (insn >> 15) & 31;
    const rs2 = (insn >> 20) & 31;

    if (opcode === 0x37) {
      // LUI
      if (rd !== 0) this.regs[rd] = insn & 0xfffff000;
    } else if (opcode === 0x13 && funct3 === 0) {
      // ADDI
      let imm = insn >> 20;
      if (rd !== 0) this.regs[rd] = (this.regs[rs1] + imm) | 0;
    } else if (opcode === 0x23 && funct3 === 2) {
      // SW
      let imm = ((insn >> 25) << 5) | ((insn >> 7) & 0x1f);
      if (imm & 0x800) imm |= ~0xfff;
      this.write32((this.regs[rs1] + imm) >>> 0, this.regs[rs2]);
    } else if (opcode === 0x63) {
      // BNE / BEQ
      const imm12 = (insn >> 31) & 1;
      const imm11 = (insn >> 7) & 1;
      const imm10_5 = (insn >> 25) & 0x3f;
      const imm4_1 = (insn >> 8) & 0xf;
      let off = (imm12 << 12) | (imm11 << 11) | (imm10_5 << 5) | (imm4_1 << 1);
      if (off & 0x1000) off |= ~0x1fff;
      const taken = funct3 === 1 ? this.regs[rs1] !== this.regs[rs2] : this.regs[rs1] === this.regs[rs2];
      if (taken) this.pc = curPc + off;
    } else if (opcode === 0x6f) {
      // JAL
      const imm20 = (insn >> 31) & 1;
      const imm10_1 = (insn >> 21) & 0x3ff;
      const imm11 = (insn >> 20) & 1;
      const imm19_12 = (insn >> 12) & 0xff;
      let off = (imm20 << 20) | (imm19_12 << 12) | (imm11 << 11) | (imm10_1 << 1);
      if (off & 0x100000) off |= ~0xfffff;
      if (rd !== 0) this.regs[rd] = this.pc;
      this.pc = curPc + off;
    }
    this.regs[0] = 0;
  }

  public getPinDrives(): Record<string, McuPinDriveState> {
    return this.pinDrives;
  }

  public getMonitor(): BoardMonitor {
    const isArm = this.boardDef.family === 'arm-cortex-m' || this.boardDef.family === 'arm-cortex-a';
    const names = isArm
      ? ['R0', 'R1', 'R2', 'R3', 'R4', 'R5', 'R6', 'R7', 'R8', 'R9', 'R10', 'R11', 'R12', 'SP', 'LR', 'PC']
      : ['zero', 'ra', 'sp', 'gp', 'tp', 't0', 't1', 't2', 's0', 's1', 'a0', 'a1', 'a2', 'a3', 'a4', 'a5', 'a6', 'a7', 's2', 's3', 's4', 's5', 's6', 's7', 's8', 's9', 's10', 's11', 't3', 't4', 't5', 't6'];
    const entries: RegisterEntry[] = names.map((n, i) => ({ name: n, value: this.regs[i] >>> 0, bits: 32 }));
    entries.push({ name: 'PC', value: this.pc >>> 0, bits: 32 });
    const addrs = [...this.flash.keys()];
    const lo = addrs.length ? Math.min(...addrs) : this.firmware.baseAddress;
    const hi = addrs.length ? Math.max(...addrs) + 1 : lo;
    return {
      engine: isArm ? 'Thumb binary runner (subset)' : 'RV32 binary runner (subset)',
      level: 'experimental',
      summary: [
        ['Cycles', String(this.cycles)],
        ['Image', `${this.firmware.fileName} · ${this.firmware.totalBytes} B @ ${hex(this.firmware.baseAddress, 32)}`],
      ],
      groups: [{ id: 'core', title: isArm ? 'Core registers' : 'Integer registers', entries }],
      regions: [
        { id: 'flash', label: 'Flash image', base: lo, size: Math.max(1, hi - lo), used: this.firmware.totalBytes, readable: true },
        { id: 'ram', label: 'RAM (written bytes)', base: 0x20000000, size: 0x10000, readable: true },
      ],
      variables: [],
      tasks: [],
    };
  }

  public readMemory(regionId: string, offset: number, length: number): Uint8Array {
    const out = new Uint8Array(length).fill(regionId === 'flash' ? 0xff : 0);
    if (regionId === 'flash') {
      const addrs = [...this.flash.keys()];
      const base = addrs.length ? Math.min(...addrs) : this.firmware.baseAddress;
      for (let k = 0; k < length; k++) out[k] = this.flash.get((base + offset + k) >>> 0) ?? 0xff;
    } else if (regionId === 'ram') {
      for (let k = 0; k < length; k++) out[k] = this.ram.get((0x20000000 + offset + k) >>> 0) ?? 0;
    }
    return out;
  }

  public getDebugSnapshot(): CpuDebugSnapshot {
    const regs: Record<string, string | number> = {};
    for (let i = 0; i < 8; i++) {
      regs[this.boardDef.family.includes('arm') ? `R${i}` : `X${i}`] =
        `0x${(this.regs[i] >>> 0).toString(16).padStart(8, '0')}`;
    }
    return {
      boardId: this.board.id,
      engine: `${this.boardDef.familyLabel} Binary Executor`,
      pc: this.pc >>> 0,
      sp: this.regs[13] >>> 0,
      cycles: this.cycles,
      halted: false,
      registers: regs,
    };
  }
}

export function createBoardRunner(
  board: TcsBoard,
  boardDef: BoardDefinition,
  code: string,
  callbacks: PeripheralBusCallbacks
): BoardRunner {
  if (board.languageMode === 'hex' && board.firmwareBinary && board.firmwareBinary.totalBytes > 0) {
    if (chooseEsp32Engine(board, boardDef) === 'esp32sim') {
      // Optional engine: a failure on a C3 falls back to the built-in runner so the board is never left without one.
      try {
        const r = getEsp32simFactory()?.(board, boardDef, callbacks);
        if (r) { setRunnerEngine(r, 'esp32sim'); return r; }
      } catch { /* fall through */ }
      // A ROM kind whose engine was chosen but could not start stops loudly, same rule as a missing ROM (QA on c6ebfed):
      // real CPU simulation or a stopped board, never a silent pretend run on the generic executor.
      if (romChipFor(boardDef.kind) !== null) {
        noticeEsp32StartStopped(board, boardDef, callbacks);
        return new StoppedBoardRunner(board, boardDef, 'start-failed');
      }
    }
    // Design section 4: a binary-mode board whose chip ROM is missing or unverified is STOPPED. It does not
    // fall back to the generic-hex executor and the image does not run; one loud Sim notice says why.
    if (chooseEsp32Engine(board, boardDef) === 'stopped') {
      noticeEsp32RomStopped(board, boardDef, callbacks);
      return new StoppedBoardRunner(board, boardDef, 'rom-missing');
    }
    if (boardDef.family === 'avr8') {
      return new Avr8HexRunner(board, boardDef, board.firmwareBinary, callbacks);
    }
    // rp2040js emulates the RP2040 chip (Cortex-M0+) only. Choose by chip so xiao-rp2040 gets it too.
    // RP2350 boards (rp2350-pico2, badger-2350) must never run on the RP2040 emulator: no RP2350 emulator exists, so they take the generic runner.
    if (/^RP2040/.test(boardDef.cpu) || boardDef.kind.startsWith('rp2040')) {
      return new Rp2040HexRunner(board, boardDef, board.firmwareBinary, callbacks);
    }
    if (boardDef.kind === 'stm32f103-bluepill') {
      return new Stm32F1Runner(board, boardDef, board.firmwareBinary, callbacks);
    }
    const isEsp = isEsp32Family(boardDef);
    const g = new GenericArmRiscvHexRunner(board, boardDef, (isEsp ? safeFallbackBoard(board, callbacks).firmwareBinary : board.firmwareBinary)!, callbacks);
    if (isEsp) setRunnerEngine(g, 'generic-hex', true);
    return g;
  }

  const src = new SourceFirmwareRuntime(board, boardDef, code, board.languageMode, callbacks);
  if (isEsp32Family(boardDef)) setRunnerEngine(src as unknown as BoardRunner, 'interpreter', true);
  return src;
}
