import { necDecode, necRecord, NEC_GAP_US } from './necIr';
import { resolveGuestCpuMhz, guestCpuChoicesMhz, guestCpuDefaultMhz } from './guestClock';
import { RadioEngine } from './radio';
import { WL, type RadioScenario, type RadioEvent } from './radio/types';
import { capCount, cleanMs } from './caps';
import { BoschCal, compensateH, compensateP, compensateT } from './devices/bosch';
import type {
  BoardDefinition,
  CpuDebugSnapshot,
  LanguageMode,
  ProtocolEvent,
  TcsBoard,
} from '../types/circuit';
import type { McuPinDriveState } from './spiceSolver';
import type { BoardMonitor, MemoryRegion, Monitorable, RegisterEntry } from './monitor';
import type { I2cBus } from './devices/i2c';
import { I2cPadMaster, I2C_MAX_SCL_HZ, type I2cPadEdge } from './esp32sim/i2cPad';
import { Gfx } from './devices/gfx';
import { cpuPinSet, type CpuPinDef } from '../catalog/cpuPinSets';
import type { SdCard } from './devices/sd';
import { sdSpiInit, SpiBlockIO } from './sdHost';
import { mountFat32 } from './fat32';
import type { I2sFormat, I2sPins, I2sRouter } from './devices/i2s';
import { getHostFrameSource } from '../services/hostFrames';
import { FRAME_SIZES, PIXEL_FORMATS, VirtualCamera, ESP_ERR_NOT_FOUND, ESP_ERR_INVALID_STATE, ESP_ERR_NO_MEM, type CameraVisualState } from './camera';
import { MPY_BUILTIN_NAMES } from './mpyBuiltins';
import { PadStore, padInit, padRepr, padWriteHigh, padWriteLow, padToggle, padWriteValue, type PadPort, type PadState } from './mpyPad';

/** One transaction's synthesized I2C pad edges (generic-model, from the byte stream at the configured bus clock, UM10204 timing), tagged with the controller and the GPIO-matrix pin mapping. A pad observer (logic analyzer, a second MCU) reads these. */
export interface I2cPadEdgeBatch {
  boardId: string;
  /** I2C controller: 0 or 1 (ESP32-S3 TRM, I2C chapter: I2C0 and I2C1). */
  port: number;
  sdaGpio?: number;
  sclGpio?: number;
  /** The configured bus clock the edge times came from. */
  sclHz: number;
  edges: I2cPadEdge[];
}

/** The prefix every skipped-statement notice line carries in the serial log: distinct and greppable, so a notice can
    never be read as program output. */
export const SIM_SKIP_PREFIX = '[SIM-SKIP]';

/** The one place a transpiler `__note("...")` is stamped with the source line it stands for (the skip notice rule: the
    runtime prints `[SIM-SKIP] line N: <what>` once per distinct skip). Only a line whose whole code is one note call is
    stamped: the emitted C still carries program text, and a program string can read like a note
    (`print('__note("hello")')`), which must reach the board exactly as written. A note built inside a longer generated
    line is stamped where it is built (noteAt below). A note with no line to name stays unstamped. */
const NOTE_ONLY = /^(\s*)__note\("((?:[^"\\]|\\.)*)"\)(;?)$/;
const stampNotes = (l: string, at: number): string => {
  const m = NOTE_ONLY.exec(l);
  return m ? `${m[1]}__note("${m[2]}", ${at})${m[3]}` : l;
};
/** A note stamped as it is built, for the generated lines that hold more than the note (a hoisted lambda). */
const noteAt = (text: string, at: number): string => `__note(${JSON.stringify(text)}, ${at})`;

export interface PeripheralBusCallbacks {
  /** Optional project scenario for the simulated Wi-Fi/BLE radio (virtual APs, hosts, BLE peripherals). */
  radioScenario?: () => RadioScenario | undefined;
  /** Every radio event (state, scan, packets). Simulated: generic-model / visual-only. */
  onRadioEvent?: (e: RadioEvent) => void;
  onSerialOut: (text: string) => void;
  /** A line the simulator puts in the serial log that the program did not print (a skipped statement, prefixed with
      SIM_SKIP_PREFIX). Kept apart from onSerialOut so nothing that reads the log as program output sees it. */
  onSerialNotice?: (text: string) => void;
  onProtocolEvent: (ev: Omit<ProtocolEvent, 'id' | 'timeMs'>) => void;
  readPinVoltage: (pinIdOrGpio: string | number) => number;
  /** Re-solve the DC levels with the pin drives as they are right now, so a read straight after pinMode() sees the pull-up. */
  /** `driveKey` identifies the drives being solved: the host may skip the solve when the key and the solved circuit are unchanged since the last refresh. */
  refreshPinLevels?: (driveKey?: string) => void;
  readDistanceCm?: () => number;
  /** The first IR frame (marks and spaces in microseconds) that a VS1838B-type receiver on `gpio` has fully recorded since `sinceMs`, or null: nothing wired, unpowered, or no frame finished yet. */
  readIr?: (gpio: number, sinceMs: number) => { frame: number[]; startMs: number; endMs: number } | null;
  /** DHT library read for a sensor on `pin` of the given type (11, 21 or 22): null when nothing valid answers (wrong pin, wrong type, unpowered). */
  readDht?: (pin: number, type: number) => { tempC: number; humidity: number } | null;
  readNfcUid?: () => string | null;
  /** UID of the card in range of the MFRC522 module wired and powered for `MFRC522 rfid(ss, rst)`, or null. */
  readMfrc522?: (ssGpio: number, rstGpio?: number) => string | null;
  onLcdCommand?: (cmd: { type: 'init' | 'clear' | 'cursor' | 'print'; x?: number; y?: number; text?: string }) => void;
  onOledCommand?: (cmd: { type: 'clear' | 'text' | 'rect' | 'pixel' | 'display'; x?: number; y?: number; w?: number; h?: number; text?: string; size?: number }) => void;
  onNeoPixelUpdate?: (pixels: Array<[number, number, number]>) => void;
  onServoAngle?: (gpio: number, angle: number) => void;
  onShiftOut?: (value: number, meta: { dataGpio: number; clockGpio: number; msbFirst: boolean }) => void;
  /** One byte clocked out by the board's own SPI peripheral in master mode, returning the byte the wire gave back.
      The parts on the bus shift it in and answer on MISO, so a read is the part's own value and not a constant. */
  onSpiByte?: (mosi: number, pins?: { sck?: number; mosi?: number; miso?: number }) => number;
  /** Fired when a GPIO output level changes (digitalWrite and friends), so clocked parts see every edge, not just the level at the end of a tick. */
  onPinWrite?: (gpio: number, high: boolean) => void;
  onBuzzerFreq?: (freqHz: number) => void;
  onCameraState?: (state: CameraVisualState) => void;
  /** Wiring-derived spec for a standalone camera part, when the board itself has no on-board camera. */
  cameraSpec?: () => import('../types/circuit').CameraSpec | undefined;
  /** The I2C bus this board's SDA/SCL are wired to (devices attach only when wired AND powered). */
  i2cBus?: (sdaGpio?: number, sclGpio?: number) => I2cBus;
  /** Synthesized pad edges for every I2C transaction the firmware runs (one call per transaction). */
  onI2cPadEdges?: (batch: I2cPadEdgeBatch) => void;
  /** I2S routing to wired microphones / amplifiers. */
  i2sRouter?: () => I2sRouter;
  /** The SD card wired to this board's SPI bus with CS on the given GPIO (null when not wired/powered). */
  sdCard?: (csGpio: number, sckGpio?: number, mosiGpio?: number, misoGpio?: number) => SdCard | null;
  /** Default chip-select GPIO for SD.begin() with no argument (board's SS pin). */
  sdDefaultCs?: () => number | undefined;
}

/** True when the board's chip has two I2C controllers (I2C0 and I2C1). The C2/C3/C6 chips have one; every other esp32* board in the catalog has two. */
function hasSecondI2cController(boardDef: BoardDefinition): boolean {
  const k = boardDef.kind;
  if (!k.includes('esp32')) return false;
  return !/esp32-?c[236]/.test(k);
}

/** The pin number of an on-board LED the board does not have: driving it is a notice, never another pin. */
const NO_LED = -1;
/** Where a board's external pins live in the pad store: above bank0, clear of every gpio a chip has. */
const EXT_PIN_BASE = 100;
const INVALID_PIN = -2; // a pin-shaped name the board lacks (PK19): drives and reads nothing, and is not the no-LED case

/** Value kind of a declared scalar: 'c' char, 'i' integer, 'f' floating point. */
type ValKind = 'c' | 'i' | 'f' | 'b' | 'u8' | 'i8' | 'u16' | 'i16' | 'u32' | 'i32' | 'int' | 'uint';

interface Token {
  type: 'id' | 'num' | 'str' | 'op' | 'punct' | 'eof';
  long?: boolean;
  uns?: boolean;
  value: string;
  line: number;
  /** A one-character 'x' literal: a C char, not a string. */
  chr?: boolean;
  /** b"..." / rb"...": the literal is a bytes value, not text. */
  bytes?: boolean;
}

type ExprNode =
  | { kind: 'num'; value: number; float?: boolean; long?: boolean; uns?: boolean; single?: boolean }
  | { kind: 'str'; value: string; bytes?: boolean }
  | { kind: 'chr'; value: number }
  | { kind: 'id'; name: string }
  | { kind: 'arr'; elements: ExprNode[] }
  | { kind: 'unary'; op: string; arg: ExprNode }
  | { kind: 'postfix'; op: '++' | '--'; arg: ExprNode }
  | { kind: 'bin'; op: string; left: ExprNode; right: ExprNode }
  | { kind: 'assign'; op: string; target: ExprNode; value: ExprNode }
  | { kind: 'call'; callee: ExprNode; args: ExprNode[] }
  | { kind: 'member'; obj: ExprNode; prop: string }
  | { kind: 'index'; obj: ExprNode; idx: ExprNode }
  | { kind: 'ternary'; cond: ExprNode; t: ExprNode; f: ExprNode };

type StmtNode =
  | { kind: 'block'; body: StmtNode[]; line: number }
  | { kind: 'var'; name: string; init?: ExprNode; line: number; rest?: StmtNode[]; isChar?: boolean; ty?: 'i' | 'f'; wk?: ValKind; ptr?: boolean; dbl?: boolean; isStatic?: boolean }
  | { kind: 'expr'; expr: ExprNode; line: number }
  | { kind: 'if'; cond: ExprNode; thenBranch: StmtNode; elseBranch?: StmtNode; line: number }
  | { kind: 'while'; cond: ExprNode; body: StmtNode; line: number }
  | { kind: 'doWhile'; body: StmtNode; cond: ExprNode; line: number }
  | { kind: 'for'; init?: StmtNode; cond?: ExprNode; post?: ExprNode; body: StmtNode; line: number }
  | { kind: 'switch'; expr: ExprNode; cases: Array<{ test?: ExprNode; body: StmtNode[] }>; line: number }
  | { kind: 'return'; value?: ExprNode; line: number }
  | { kind: 'try'; body: StmtNode[]; handlers: Array<{ types: string[]; name?: string; body: StmtNode[] }>; orelse?: StmtNode[]; fin?: StmtNode[]; line: number }
  | { kind: 'raise'; value?: ExprNode; line: number }
  | { kind: 'break'; line: number }
  | { kind: 'continue'; line: number }
  | { kind: 'fn'; name: string; params: string[]; ptypes?: Array<ValKind | undefined>; defaults?: Array<ExprNode | undefined>; pptr?: boolean[]; pref?: boolean[]; variadic?: boolean; retTy?: ValKind; body: StmtNode[]; line: number };

interface TaskFrame {
  stmts: StmtNode[];
  ip: number;
  scope: Map<string, any>;
  loopKind?: 'while' | 'for' | 'doWhile';
  /** A switch body: break leaves it, continue passes through to the enclosing loop. */
  isSwitch?: boolean;
  cond?: ExprNode;
  post?: ExprNode;
  loopPhase?: 'cond' | 'body' | 'post';
  /** A try statement: this frame runs its body, then a matching handler, else or finally block (tryPhase). */
  tryNode?: Extract<StmtNode, { kind: 'try' }>;
  tryPhase?: 'body' | 'handler' | 'else' | 'finally';
  tryOuter?: Map<string, any>;
  /** The exception being handled (a bare raise re-raises it). */
  tryExc?: PyException;
  /** What the finally block resumes with: an exception to re-raise or a break/continue to carry on. */
  tryPending?: PyException | BreakSignal | ContinueSignal;
}

/** Hard limits for source-mode FreeRTOS: live tasks, and the work all tasks share in one step (a task that makes tasks cannot make one step unbounded). */
const MAX_LIVE_TASKS = 32;
const STEP_OP_BUDGET = 36000;

interface CooperativeTask {
  name: string;
  stack: TaskFrame[];
  sleepUntilMs: number;
  finished: boolean;
  returnValue?: any;
  /** Made by xTaskCreate: its finished record is reclaimed at the end of the step. */
  spawned?: boolean;
  /** The scheduler's own Arduino tasks. Set only by the scheduler: never derived from `name`, which xTaskCreate lets a program choose freely. */
  role?: 'arduino_setup' | 'arduino_loop';
}

/**
 * avr-libc dtostrf digits (avr-libc 1.7.1 libc/stdlib dtoa_prf.c and ftoa_engine.S, opened; later versions UNVERIFIED): the double is a 32-bit float,
 * the engine keeps at most 8 significant digits (digits = prec + 1 + exponent, clamped to 1..8), rounds half up on the exact value of the float,
 * and dtoa_prf fills every further place with '0'. When the first digit sits one place past the last printed one, a 5 or more prints 1 there.
 */
function avrDtostrf(val: number, prec: number): string {
  const dv = new DataView(new ArrayBuffer(4));
  dv.setFloat32(0, val);
  const bits = dv.getUint32(0);
  const neg = (bits >>> 31) === 1;
  const be = (bits >>> 23) & 0xff;
  const frac = bits & 0x7fffff;
  const mant = BigInt(be === 0 ? frac : frac | 0x800000);
  const e2 = (be === 0 ? 1 : be) - 150; // value = mant * 2^e2
  let digits: string; // exact decimal digits, no leading zeros
  let pointShift: number; // number of digits after the decimal point in `digits`
  if (mant === 0n) { digits = '0'; pointShift = 0; }
  else if (e2 >= 0) { digits = (mant << BigInt(e2)).toString(); pointShift = 0; }
  else { digits = (mant * 5n ** BigInt(-e2)).toString(); pointShift = -e2; }
  let exp = mant === 0n ? 0 : digits.length - 1 - pointShift;
  const count = Math.max(1, Math.min(8, prec + 1 + exp));
  let buf = digits.slice(0, count).padEnd(count, '0').split('');
  let carry = false;
  if (mant !== 0n && digits.length > count && digits.charCodeAt(count) >= 53) {
    let i = count - 1;
    for (; i >= 0; i--) {
      if (buf[i] === '9') buf[i] = '0';
      else { buf[i] = String.fromCharCode(buf[i].charCodeAt(0) + 1); break; }
    }
    if (i < 0) { buf = ['1', ...buf.slice(0, count - 1).map(() => '0')]; buf.push('0'); exp += 1; carry = true; }
  }
  let nd = prec + 1 + exp;
  if (carry && buf[0] === '1') nd -= 1;
  nd = Math.max(1, Math.min(8, nd));
  let out = neg ? '-' : '';
  const top = exp > 0 ? exp : 0;
  const cell = (p: number): string => (p <= exp && p > exp - nd && exp - p < buf.length ? buf[exp - p] : '0');
  for (let p = top; p >= -prec; p--) {
    if (p === -1) out += '.';
    out += cell(p);
  }
  if (prec === 0) out = out.replace('.', '');
  if (exp === -prec - 1 && (buf[0] > '5' || (buf[0] === '5' && !carry))) out = out.slice(0, -1) + '1';
  return out;
}

/**
 * Lexical scope chain. A block's scope sees (and assigns to) its parents' variables; `declare` creates a new
 * (possibly shadowing) variable. Plain `Map` copies lost every assignment made inside an `if` / loop body.
 */
class Scope extends Map<string, any> {
  /** Names that live in another scope (a `static` local keeps its storage between calls). */
  private links?: Map<string, Scope>;
  /** MicroPython def scopes: names declared `global` (an assignment to any other new name makes a local). */
  pyGlobals?: Set<string>;
  constructor(private parent?: Scope) {
    super();
  }
  root(): Scope {
    return this.parent ? this.parent.root() : this;
  }
  declare(name: string, value: any): this {
    super.set(name, value);
    return this;
  }
  link(name: string, holder: Scope): void {
    (this.links ??= new Map()).set(name, holder);
  }
  /** A reference parameter: every read and write of the name goes to the caller's storage slot (T &x bound to g[1], s.a or a). */
  private refs?: Map<string, { get: () => any; set: (v: any) => void }>;
  bindRef(name: string, get: () => any, set: (v: any) => void): void {
    (this.refs ??= new Map()).set(name, { get, set });
  }
  override has(name: string): boolean {
    return super.has(name) || this.links?.has(name) === true || (this.parent?.has(name) ?? false);
  }
  override get(name: string): any {
    const r = this.refs?.get(name);
    if (r) return r.get();
    if (super.has(name)) return super.get(name);
    const l = this.links?.get(name);
    return l ? l.get(name) : this.parent?.get(name);
  }
  override set(name: string, value: any): this {
    const r = this.refs?.get(name);
    if (r) { r.set(value); return this; }
    const l = this.links?.get(name);
    if (!super.has(name) && l) l.set(name, value);
    else if (super.has(name) || !this.parent?.has(name)) super.set(name, value);
    else this.parent.set(name, value);
    return this;
  }
}

/** A C char value. Prints as its character, counts as its code in arithmetic and comparisons. NUL is kept as the number 0. */
/** Plain char is signed on AVR and unsigned on ESP32 (set by the running board). Only the numeric value changes; the stored byte and the printed character do not. */
let SIGNED_CHAR = false;
/** A pointer into an array: the array object and an element offset (p = a + 2, &a[i], p++). Offset 0 into a plain array stays the array itself. */
class CPtr {
  constructor(public arr: any[], public off: number) {}
}

/** Pointer arithmetic: array/pointer +- integer gives a pointer; pointer - pointer gives the element distance. Undefined when not a pointer operation. */
function ptrArith(op: string, l: unknown, r: unknown): CPtr | number | undefined {
  const isP = (v: unknown): v is any[] | CPtr => Array.isArray(v) || v instanceof CPtr;
  const base = (v: any[] | CPtr): [any[], number] => (v instanceof CPtr ? [v.arr, v.off] : [v, 0]);
  if (op === '+' && isP(l) && typeof r === 'number') { const [a, o] = base(l); return new CPtr(a, o + Math.trunc(r)); }
  if (op === '+' && isP(r) && typeof l === 'number') { const [a, o] = base(r); return new CPtr(a, o + Math.trunc(l)); }
  if (op === '-' && isP(l) && typeof r === 'number') { const [a, o] = base(l); return new CPtr(a, o - Math.trunc(r)); }
  if (op === '-' && isP(l) && isP(r)) { const [a, o] = base(l); const [b, q] = base(r); if (a === b) return o - q; }
  return undefined;
}

/** A string literal or C string used as a pointer: its characters (codes plus the NUL), remembering the string so p - s can be told apart. */
function strToCharArray(str: string): any[] {
  const a: any[] = Array.from(str, (c) => mkChar(c.charCodeAt(0)));
  a.push(0);
  for (const [k, v] of [['__esz', 1], ['__float', false], ['__chr', true], ['__src', str]] as const) Object.defineProperty(a, k, { value: v, enumerable: false, configurable: true });
  return a;
}

class CChar {
  constructor(public code: number) {}
  toString(): string { return String.fromCharCode(this.code); }
  /** Numeric value of the char: signed on AVR (200 is -56). */
  num(): number { return SIGNED_CHAR ? (this.code << 24) >> 24 : this.code; }
  valueOf(): number { return this.num(); }
  [Symbol.toPrimitive](hint: string): string | number { return hint === 'string' ? this.toString() : this.num(); }
}
const mkChar = (n: number): number | CChar => ((n & 0xff) === 0 ? 0 : new CChar(n & 0xff));

/** A MicroPython bytes value. The payload is one character per byte (0-255), never decoded text, because b"\\xc3\\xa9" is two
 * bytes and python prints b'\\xc3\\xa9': with decoded text len would be 1 and print would be wrong. toString is python's repr so
 * a site that formats the value without knowing about it shows b'ab' rather than [object Object]. */
class PyBytes {
  constructor(public readonly data: string) {}
  get length(): number { return this.data.length; }
  byte(i: number): number { return this.data.charCodeAt(i); }
  slice(from: number, to?: number): PyBytes { return new PyBytes(this.data.slice(from, to)); }
  toString(): string { return pyBytesRepr(this.data); }
}
/** A range value: start, stop and step, as python keeps them. It has a length and an index but no items of its own, so
 * list(), sum() and a for loop read it through length/at instead of a materialised array. toString is python3's repr, so a
 * site that formats the value without knowing about it prints range(0, 3) rather than [object Object]. */
class PyRange {
  constructor(public readonly start: number, public readonly stop: number, public readonly step: number) {}
  get length(): number { return this.step > 0 ? Math.max(0, Math.ceil((this.stop - this.start) / this.step)) : Math.max(0, Math.ceil((this.start - this.stop) / -this.step)); }
  at(i: number): number { return this.start + (i < 0 ? i + this.length : i) * this.step; }
  /** python's membership: a whole number inside the range and on a step boundary; anything else is not in it. */
  has(x: any): boolean {
    if (typeof x !== 'number' || !Number.isInteger(x)) return false;
    if (this.step > 0 ? x < this.start || x >= this.stop : x > this.start || x <= this.stop) return false;
    return (x - this.start) % this.step === 0;
  }
  /** python3's range equality: the same sequence. Empty ranges are equal to each other, a one-item range compares by its
   * start alone, and otherwise the start and the step must match. */
  equals(o: any): boolean {
    if (!(o instanceof PyRange)) return false;
    if (this.length !== o.length) return false;
    if (this.length === 0) return true;
    if (this.start !== o.start) return false;
    if (this.length === 1) return true;
    return this.step === o.step;
  }
  toString(): string { return this.step === 1 ? `range(${this.start}, ${this.stop})` : `range(${this.start}, ${this.stop}, ${this.step})`; }
}
/** A tuple value: an immutable sequence. It exists so tuple(), divmod() and the reads that need a sequence have something to
 * hold. The tuple literal is a separate slice: a literal needs the transpiler to stop skipping the statement, which it does
 * today with a note, so nothing here is reachable from `(1, 2)` yet. */
class PyTuple {
  constructor(public readonly items: any[]) {}
  get length(): number { return this.items.length; }
  at(i: number): any { return this.items[i < 0 ? i + this.items.length : i]; }
  /** python's tuple equality is item by item, and a tuple is never equal to a list. */
  equals(o: any): boolean {
    if (!(o instanceof PyTuple) || o.items.length !== this.items.length) return false;
    return this.items.every((v, i) => seqElemEq(v, o.items[i], 0));
  }
  toString(): string { return '(' + this.items.map((v) => pyRepr(v)).join(', ') + (this.items.length === 1 ? ',)' : ')'); }
}
/** Element equality inside a sequence: lists and tuples compare item by item, everything else through charEq. The depth cap
 * keeps a self-referential list from recursing forever, the same way listEq's budget does. */
/** Ordering of two tuples: item by item, shorter-is-smaller when one is a prefix. Numbers and one-character strings compare
 * directly; anything else returns null, so the caller raises the TypeError python3 raises rather than inventing an order. */
function pyTupleCmp(a: PyTuple, b: PyTuple): number | null {
  const n = Math.min(a.items.length, b.items.length);
  for (let i = 0; i < n; i++) {
    const x = a.items[i]; const y = b.items[i];
    if (seqElemEq(x, y, 0)) continue;
    const xn = typeof x === 'number' ? x : x instanceof CChar ? x.num() : undefined;
    const yn = typeof y === 'number' ? y : y instanceof CChar ? y.num() : undefined;
    if (xn !== undefined && yn !== undefined) return xn < yn ? -1 : 1;
    return null;
  }
  return a.items.length - b.items.length;
}
function seqElemEq(a: any, b: any, depth: number): boolean {
  if (depth > 8) return false;
  if (a instanceof PyTuple || b instanceof PyTuple) return a instanceof PyTuple && b instanceof PyTuple && a.items.length === b.items.length && a.items.every((v, i) => seqElemEq(v, b.items[i], depth + 1));
  if (Array.isArray(a) || Array.isArray(b)) return Array.isArray(a) && Array.isArray(b) && a.length === b.length && a.every((v, i) => seqElemEq(v, b[i], depth + 1));
  return charEq(a, b);
}
/** python's repr of a bytes value: printable ASCII stays, the quote and the backslash are escaped, the rest is \\xNN. The quote
 * python shows is the one that needs no escaping, so b"it's" prints b"it's". */
function pyBytesRepr(data: string): string {
  const quote = data.includes("'") && !data.includes('"') ? '"' : "'";
  let out = 'b' + quote;
  for (const ch of data) {
    const c = ch.charCodeAt(0);
    if (c === 0x5c) out += '\\\\';
    else if (ch === quote) out += '\\' + quote;
    else if (c === 0x09) out += '\\t';
    else if (c === 0x0a) out += '\\n';
    else if (c === 0x0d) out += '\\r';
    else if (c >= 0x20 && c < 0x7f) out += ch;
    else out += '\\x' + c.toString(16).padStart(2, '0');
  }
  return out + quote;
}

const PIN_NAME_RE = /^P[A-K]\d{1,2}$/; // STM32 / Tiva port pin names: PA0, PB11, PC13

class ReturnSignal {
  constructor(public value: any) {}
}
/** MicroPython built-in exception classes and their base class (the hierarchy `except` matches along). */
/** Standard-library modules the simulator does not model: reading an attribute of one is a notice. */
// Words the emitted code can carry as an identifier that python never reads as a name: its own keywords, and the C words the
// translator keeps (auto). A read of one of these is not an undefined name.
const PY_NOT_A_NAME = new Set(['False','None','True','and','as','assert','async','await','break','class','continue','def','del',
  'elif','else','except','finally','for','from','global','if','import','in','is','lambda','nonlocal','not','or','pass','raise',
  'return','try','while','with','yield','auto','sizeof','__note','__global']);

// Names python binds itself, so a read of one is never a NameError. Not a complete builtin table: the names a program is
// likely to read as a value, plus every exception class (PY_EXC_PARENT) and every module this runtime names.
// The builtin names come from the documented MicroPython list (see mpyBuiltins.ts) plus the module's own `__name__`, which the
// interpreter binds in every module. A hand list here is what let `compile` and `delattr` read as undefined.
const PY_BUILTIN_NAMES = new Set<string>([...MPY_BUILTIN_NAMES, '__name__']);

const PY_UNMODELLED_MODULES = new Set(['sys', 'usys', 'os', 'uos', 'gc', 'io', 'uio', 'json', 'ujson', 're', 'ure', 'struct', 'ustruct', 'binascii', 'ubinascii', 'collections', 'ucollections', 'random', 'urandom', 'hashlib', 'uhashlib',
  // esp is the ESP32's own module (esp.flash_size, esp.osdebug): a read of one of its members printed 0 with nothing on the Sim
  // bus, the same silent 0 as machine.freq (PI-P3). Its members are functions, so a read is always a notice.
  'esp', 'esp32']);
/**
 * The MicroPython machine module's functions that this simulator does not model, each with what the real call does, so the notice
 * can say which one it was instead of the generic "did not model this". The list is extmod/modmachine.c's globals table plus the
 * rp2 port's extras, read 2026-12-09; Pin, PWM, ADC, freq and idle are handled separately because they are modelled or answered.
 */
const MACHINE_CALLS: Record<string, string> = {
  reset: 'restarting the board',
  soft_reset: 'a soft reset',
  bootloader: 'entering the bootloader',
  reset_cause: 'reporting the cause of the last reset',
  unique_id: 'reading the board unique id (MicroPython returns a bytes object, and this runtime has no bytes value for it)',
  lightsleep: 'light sleep',
  deepsleep: 'deep sleep',
  disable_irq: 'masking interrupts',
  enable_irq: 'unmasking interrupts',
  time_pulse_us: 'timing a pulse on a pin',
  bitstream: 'bit-banging a bit stream on a pin',
  mem8: 'raw 8-bit memory access',
  mem16: 'raw 16-bit memory access',
  mem32: 'raw 32-bit memory access',
  mem_backup: 'backup memory access',
  dht_readinto: 'reading a DHT sensor into a buffer',
};
/** The machine module's classes this simulator does not model (extmod/modmachine.c globals table, read 2026-12-09). */
const MACHINE_CLASSES = new Set(['Signal', 'Timer', 'RTC', 'WDT', 'I2C', 'SoftI2C', 'SPI', 'SoftSPI', 'UART', 'ADCBlock', 'DAC', 'I2S', 'CAN', 'SDCard', 'USBDevice', 'PinBase']);
const PY_EXC_PARENT: Record<string, string> = {
  BaseException: '', Exception: 'BaseException', KeyboardInterrupt: 'BaseException', SystemExit: 'BaseException', GeneratorExit: 'BaseException',
  ArithmeticError: 'Exception', ZeroDivisionError: 'ArithmeticError', OverflowError: 'ArithmeticError', AssertionError: 'Exception', AttributeError: 'Exception',
  EOFError: 'Exception', ImportError: 'Exception', LookupError: 'Exception', IndexError: 'LookupError', KeyError: 'LookupError', MemoryError: 'Exception', NameError: 'Exception',
  OSError: 'Exception', RuntimeError: 'Exception', NotImplementedError: 'RuntimeError', StopIteration: 'Exception', SyntaxError: 'Exception', TypeError: 'Exception', ValueError: 'Exception', UnicodeError: 'ValueError',
};
/** A raised Python exception: it travels as a JS throw until an except clause (or the end of the program) takes it. str(e) and print(e) show the message. */
class PyException {
  constructor(public name: string, public msg: string) {}
  toString(): string { return this.msg; }
}
const NO_CLASS_CALL = Symbol('no class call');
const PY_NEVER_RAISED = new Set(['NameError', 'AttributeError', 'KeyError', 'TypeError', 'OSError', 'OverflowError', 'MemoryError', 'StopIteration', 'ImportError', 'EOFError', 'NotImplementedError', 'UnicodeError', 'SyntaxError']);
const excMatches = (name: string, type: string): boolean => { for (let n: string | undefined = name; n; n = PY_EXC_PARENT[n]) if (n === type) return true; return false; };
/** A number known (from declared types) to be a float: Serial prints it with decimals even when it is whole, like Arduino (3.00). */
/** Library methods whose C++ return type is float. */
const FLOAT_LIBRARY_METHODS = new Set(['getFloat', 'getDouble', 'readTemperature', 'readHumidity', 'readPressure', 'readAltitude', 'computeHeatIndex', 'convertCtoF', 'convertFtoC']);
class CFloat { constructor(readonly v: number) {} }
/** A va_list: the variadic arguments of the running call and how many have been read */
class VaState { constructor(public items: any[], public i = 0) {} }
/**
 * First obvious Python syntax error: an unterminated string, unbalanced brackets, or a block statement without its colon.
 * Deliberately small: it only reports what it is sure about, so working code is never flagged.
 */
function pythonSyntaxIssue(code: string): { line: number; text: string } | null {
  const stack: Array<{ ch: string; line: number }> = [];
  const pairs: Record<string, string> = { ')': '(', ']': '[', '}': '{' };
  const lines = code.split(/\r?\n/);
  let triple: string | null = null;
  for (let ln = 0; ln < lines.length; ln++) {
    const line = lines[ln];
    let i = 0;
    let colonDepth0 = false;
    const startDepth = stack.length;
    while (i < line.length) {
      if (triple) {
        const end = line.indexOf(triple, i);
        if (end < 0) { i = line.length; break; }
        i = end + 3; triple = null; continue;
      }
      const c = line[i];
      if (c === '#') break;
      if (c === '"' || c === "'") {
        if (line.startsWith(c.repeat(3), i)) { triple = c.repeat(3); i += 3; continue; }
        let j = i + 1;
        while (j < line.length && line[j] !== c) j += line[j] === '\\' ? 2 : 1;
        if (j >= line.length) return { line: ln + 1, text: 'unterminated string' };
        i = j + 1; continue;
      }
      if ('([{'.includes(c)) stack.push({ ch: c, line: ln + 1 });
      else if (')]}'.includes(c)) {
        const top = stack.pop();
        if (!top || top.ch !== pairs[c]) return { line: ln + 1, text: `unmatched "${c}"` };
      } else if (c === ':' && stack.length === 0) colonDepth0 = true;
      i++;
    }
    const t = line.trim();
    if (startDepth === 0 && stack.length === 0 && !triple && /^(def|class|if|elif|else|for|while|try|except|finally|with)\b/.test(t) && !t.endsWith('\\') && !colonDepth0) {
      return { line: ln + 1, text: 'expected ":" at the end of the statement' };
    }
  }
  if (stack.length) return { line: stack[stack.length - 1].line, text: `"${stack[stack.length - 1].ch}" was never closed` };
  return null;
}

/** Deep copy of a user struct value (C struct assignment and by-value passing copy every member, arrays included). Other values pass through. */
function cloneStruct(v: any): any {
  if (v === null || typeof v !== 'object' || !(v as any).__isStruct) return v;
  const out: Record<string, any> = {};
  for (const k of Object.keys(v)) {
    const m = v[k];
    out[k] = Array.isArray(m) ? cloneArr(m) : cloneStruct(m);
  }
  Object.defineProperty(out, '__isStruct', { value: true, enumerable: false });
  if (v.__ty) Object.defineProperty(out, '__ty', { value: v.__ty, enumerable: false });
  if (v.__kd) Object.defineProperty(out, '__kd', { value: v.__kd, enumerable: false });
  if (v.__lay !== undefined) Object.defineProperty(out, '__lay', { value: v.__lay, enumerable: false });
  return out;
}
function cloneArr(a: any[]): any[] {
  const out = a.map((x) => (Array.isArray(x) ? cloneArr(x) : cloneStruct(x)));
  for (const k of ['__esz', '__float', '__chr']) if ((a as any)[k] !== undefined) Object.defineProperty(out, k, { value: (a as any)[k], enumerable: false, configurable: true });
  return out;
}

class BreakSignal {}
class ContinueSignal {}
class YieldSleepSignal {
  constructor(public durationMs: number) {}
}

/** ESP32-S3 measurable input range per attenuation, mV: 0 dB, 2.5 dB, 6 dB, 12 dB (ESP-IDF v4.4 ESP32-S3 ADC doc, and the ESP FAQ for 12 dB). */
const S3_ADC_RANGE_MV = [950, 1250, 1750, 3100];

/**
 * ESP32-S3 ADC1 curve-fitting error terms, attenuation 0..3, each term [coefficient, divisor, sign], copied from esp-idf v5.3
 * components/esp_adc/esp32s3/curve_fitting_coefficients.c (adc1_error_coef_atten and adc1_error_sign). atten0..2 use three terms and
 * atten3 uses five; the divisors are the 1e16 and 1e15 the C writes as doubles and converts to uint64 there. The error the terms give is
 * in mV and is subtracted from the first-step voltage, as cali_raw_to_voltage does.
 */
const S3_ADC_CAL_ERR: ReadonlyArray<ReadonlyArray<readonly [bigint, bigint, number]>> = [
  [[27856531419538344n, 10000000000000000n, -1], [50871540569528n, 10000000000000000n, -1], [9798249589n, 1000000000000000n, 1]],
  [[29831022915028695n, 10000000000000000n, -1], [49393185868806n, 10000000000000000n, -1], [101379430548n, 10000000000000000n, 1]],
  [[23285545746296417n, 10000000000000000n, -1], [147640181047414n, 10000000000000000n, -1], [208385525314n, 10000000000000000n, 1]],
  [[644403418269478n, 1000000000000000n, -1], [644334888647536n, 10000000000000000n, -1], [1297891447611n, 10000000000000000n, 1], [70769718n, 1000000000000000n, -1], [13515n, 1000000000000000n, 1]],
];

/**
 * Width kind of a declared integer scalar, so values wrap like the C type. 'int'/'uint' are 32 bits except on AVR (16).
 * Not modelled (undefined): 64-bit types, plain char (a char value), pointers, classes.
 */
function widthKind(words: string[]): ValKind | undefined {
  const has = (...n: string[]) => n.some((w) => words.includes(w));
  const longs = words.filter((w) => w === 'long').length;
  if (has('bool', 'boolean')) return 'b';
  if (has('uint8_t', 'byte') || (has('char') && has('unsigned'))) return 'u8';
  if (has('int8_t') || (has('char') && has('signed'))) return 'i8';
  if (has('int64_t', 'uint64_t') || longs >= 2) return undefined;
  if (has('uint16_t') || (has('short') && has('unsigned'))) return 'u16';
  if (has('int16_t', 'short')) return 'i16';
  if (has('uint32_t', 'size_t') || (longs === 1 && has('unsigned'))) return 'u32';
  if (has('int32_t') || longs === 1) return 'i32';
  if (has('int', 'signed', 'unsigned')) return has('unsigned') ? 'uint' : 'int';
  return undefined;
}

/** Kind of a declared scalar from its type words: plain char is 'c'; integer types their width kind; float and double 'f'; pointers and classes undefined. */
function scalarKind(words: string[]): ValKind | undefined {
  if (words.includes('*')) return undefined;
  if (words.includes('char') && !words.includes('unsigned') && !words.includes('signed')) return 'c';
  if (words.some((w) => w === 'float' || w === 'double')) return 'f';
  return widthKind(words) ?? varScalarType(words);
}

/** Wrap an integer to a C width. intBits is the width of plain int (16 on AVR, 32 elsewhere). */
function wrapWidth(kind: ValKind, v: number, intBits: number): number {
  if (!Number.isFinite(v)) return kind === 'b' ? (Number.isNaN(v) ? 1 : 1) : 0;
  if (kind === 'b') return v !== 0 ? 1 : 0;
  const t = Math.trunc(v);
  const bits = kind === 'u8' || kind === 'i8' ? 8 : kind === 'u16' || kind === 'i16' ? 16 : kind === 'int' || kind === 'uint' ? intBits : 32;
  const signed = kind === 'i8' || kind === 'i16' || kind === 'i32' || kind === 'int';
  const mod = 2 ** bits;
  let r = ((t % mod) + mod) % mod;
  if (signed && r >= mod / 2) r -= mod;
  return r;
}

/** Convert a value for a destination of the given kind. A char stored in a non-char destination becomes its number; integer kinds wrap to their width. */
function coerceKind(kind: ValKind | undefined, v: unknown, intBits = 32): unknown {
  if (kind === 'c') return toCharValue(v);
  if (kind === undefined) return v;
  if (kind === 'f') return v instanceof CChar ? v.num() : v;
  if (typeof v === 'number' || v instanceof CChar) {
    const n = v instanceof CChar ? v.num() : v;
    return kind === 'i' ? Math.trunc(n) : wrapWidth(kind, n, intBits);
  }
  return v;
}

/** 'f' for float/double, 'i' for integer-like scalar types, undefined for anything else (classes, structs). */
function varScalarType(words: string[]): 'i' | 'f' | undefined {
  if (words.some((w) => w === 'float' || w === 'double')) return 'f';
  if (words.some((w) => ['int', 'long', 'short', 'char', 'byte', 'bool', 'boolean', 'unsigned', 'signed', 'size_t'].includes(w) || /^u?int\d+_t$/.test(w))) return 'i';
  return undefined;
}

/** Element size in bytes of a declared array's type words ('const', 'unsigned', 'char', '*' ...). Null when the type is not a plain number type. */
function elementTypeOf(words: string[]): { size: number; float: boolean } | null {
  if (words.includes('*')) return { size: 0, float: false }; // pointer: sized per board at run time (2 on AVR, 4 elsewhere)
  const has = (...n: string[]) => n.some((w) => words.includes(w));
  if (has('float')) return { size: 4, float: true };
  if (has('double')) return { size: 8, float: true };
  if (has('char', 'int8_t', 'uint8_t', 'byte', 'bool', 'boolean')) return { size: 1, float: false };
  if (has('short', 'int16_t', 'uint16_t')) return { size: 2, float: false };
  if (has('int64_t', 'uint64_t') || words.filter((w) => w === 'long').length >= 2) return { size: 8, float: false };
  if (has('int', 'long', 'int32_t', 'uint32_t', 'size_t', 'unsigned', 'signed')) return { size: 4, float: false };
  return null;
}

const C_TYPE_KEYWORDS = new Set([
  'void', 'int', 'char', 'float', 'double', 'long', 'short', 'bool', 'boolean', 'byte',
  'uint8_t', 'uint16_t', 'uint32_t', 'int8_t', 'int16_t', 'int32_t', 'size_t',
  'unsigned', 'signed', 'const', 'static', 'volatile', 'extern', 'struct', 'auto', 'va_list',
  'String', 'ledc_timer_config_t', 'ledc_channel_config_t', 'i2c_config_t',
  'gpio_config_t', 'esp_err_t', 'BaseType_t', 'TaskHandle_t', 'QueueHandle_t',
  'Servo', 'SPISettings', 'LiquidCrystal_I2C', 'LiquidCrystal', 'Adafruit_SSD1306',
  'Adafruit_MPU6050', 'sensors_event_t', 'RTC_DS3231', 'RTC_DS1307', 'DateTime', 'Adafruit_SH1106G', 'Adafruit_SH110X',
  'camera_config_t', 'camera_fb_t', 'sensor_t', 'framesize_t', 'pixformat_t',
  'Adafruit_NeoPixel', 'DHT', 'Adafruit_PN532', 'MFRC522', 'MPU6050', 'Adafruit_BME280', 'Adafruit_BMP280',
  'BLEScan', 'BLEScanResults', 'BLEAdvertisedDevice', 'HTTPClient', 'WiFiClient', 'Preferences',
]);

/** Library classes that can be declared without parentheses: `Servo s;`, `MPU6050 mpu;`, `RTC_DS3231 rtc;`. */
const DEFAULT_CONSTRUCTED = new Set(['Servo', 'MPU6050', 'Adafruit_MPU6050', 'RTC_DS3231', 'RTC_DS1307', 'DateTime', 'Adafruit_BME280', 'Adafruit_BMP280', 'HTTPClient', 'WiFiClient', 'BLEScanResults', 'BLEAdvertisedDevice', 'Preferences']);

/** Used when the project defines no radio scenario. Open AP so legacy esp_wifi_connect() demos still connect. */
const DEFAULT_RADIO_SCENARIO: RadioScenario = {
  wifi: { aps: [{ ssid: 'VirtualAP-2.4GHz', auth: 'open', channel: 6, rssi: -45,
    dhcp: { ip: '192.168.4.12', gateway: '192.168.4.1', netmask: '255.255.255.0', dns: '192.168.4.1' }, connectDelayMs: 800, internet: true }],
    hosts: [{ name: 'example.test', ip: '203.0.113.10', latencyMs: 60, http: { 'GET /': { status: 200, body: 'Hello from a virtual host' } } }] },
  ble: { peripherals: [{ address: 'AA:BB:CC:00:00:01', name: 'Virtual-HR-Sensor', rssi: -62, connectable: true, services: [{ uuid: '180d', characteristics: [{ uuid: '2a37', props: { read: true, notify: true }, value: [0, 72] }] }] }] },
};

/** Text from arduino-esp32 HTTPClient::errorToString (HTTPClient.cpp); empty for non-error codes. */
function httpErrorToString(code: number): string {
  switch (code) {
    case -1: return 'connection refused';
    case -2: return 'send header failed';
    case -3: return 'send payload failed';
    case -4: return 'not connected';
    case -5: return 'connection lost';
    case -6: return 'no stream';
    case -7: return 'no HTTP server';
    case -8: return 'too less ram';
    case -9: return 'Transfer-Encoding not supported';
    case -10: return 'Stream write error';
    case -11: return 'read Timeout';
    default: return '';
  }
}

function preprocessCCode(raw: string): { code: string; defines: Map<string, string> } {
  const defines = new Map<string, string>();
  const lines = raw.replace(/\r\n/g, '\n').split('\n');
  const outLines: string[] = [];

  for (let line of lines) {
    // Strip // comments while keeping string literals intact
    let inStr = false;
    let quoteChar = '';
    let stripped = '';
    for (let i = 0; i < line.length; i++) {
      const ch = line[i];
      if (inStr) {
        stripped += ch;
        if (ch === '\\' && i + 1 < line.length) {
          stripped += line[++i];
        } else if (ch === quoteChar) {
          inStr = false;
        }
      } else {
        if (ch === '"' || ch === "'") {
          inStr = true;
          quoteChar = ch;
          stripped += ch;
        } else if (ch === '/' && line[i + 1] === '/') {
          break;
        } else {
          stripped += ch;
        }
      }
    }
    line = stripped;

    const trimmed = line.trim();
    if (trimmed.startsWith('#define ')) {
      const rest = trimmed.slice(8).trim();
      const fnMatch = /^([A-Za-z_]\w*)\(([^)]*)\)\s+(.+)$/.exec(rest);
      if (fnMatch) {
        // Function-like macro skipped from defines map, handled natively or inline
        outLines.push('');
        continue;
      }
      const valMatch = /^([A-Za-z_]\w*)\s+(.+)$/.exec(rest);
      if (valMatch) {
        defines.set(valMatch[1], valMatch[2].trim());
      } else if (/^[A-Za-z_]\w*$/.test(rest)) {
        defines.set(rest, '1');
      }
      outLines.push('');
      continue;
    }
    if (trimmed.startsWith('#include') || trimmed.startsWith('#pragma') || trimmed.startsWith('#ifdef') || trimmed.startsWith('#ifndef') || trimmed.startsWith('#endif')) {
      outLines.push('');
      continue;
    }
    outLines.push(line);
  }

  let code = outLines.join('\n').replace(/\/\*[\s\S]*?\*\//g, (m) => '\n'.repeat(m.split('\n').length - 1));

  // Apply simple object-like #define substitutions iteratively
  for (let pass = 0; pass < 3; pass++) {
    for (const [k, v] of defines.entries()) {
      const re = new RegExp(`\\b${k}\\b`, 'g');
      code = code.replace(re, v);
    }
  }
  // Adafruit_BMP280 / Adafruit_BME280 header enums used through the scope operator, e.g. Adafruit_BMP280::MODE_NORMAL.
  code = code.replace(/\b(Adafruit_BM[EP]280)::([A-Z][A-Z0-9_]*)\b/g, (m, cls: string, name: string) => {
    const v = BOSCH_ENUMS[cls]?.[name];
    return v === undefined ? m : String(v);
  });
  return { code, defines };
}

const PLACEMENT_ATTRIBUTES = new Set(['IRAM_ATTR', 'ICACHE_RAM_ATTR', 'DRAM_ATTR', 'RTC_DATA_ATTR', 'RTC_NOINIT_ATTR', 'EXT_RAM_ATTR', 'PROGMEM', 'IRAM_ATTR_']);
const BOSCH_COMMON: Record<string, number> = {
  MODE_SLEEP: 0, MODE_FORCED: 1, MODE_NORMAL: 3, MODE_SOFT_RESET_CODE: 0xb6,
  SAMPLING_NONE: 0, SAMPLING_X1: 1, SAMPLING_X2: 2, SAMPLING_X4: 3, SAMPLING_X8: 4, SAMPLING_X16: 5,
  FILTER_OFF: 0, FILTER_X2: 1, FILTER_X4: 2, FILTER_X8: 3, FILTER_X16: 4,
};
const BOSCH_ENUMS: Record<string, Record<string, number>> = {
  Adafruit_BMP280: { ...BOSCH_COMMON, STANDBY_MS_1: 0, STANDBY_MS_63: 1, STANDBY_MS_125: 2, STANDBY_MS_250: 3, STANDBY_MS_500: 4, STANDBY_MS_1000: 5, STANDBY_MS_2000: 6, STANDBY_MS_4000: 7 },
  Adafruit_BME280: { ...BOSCH_COMMON, STANDBY_MS_0_5: 0, STANDBY_MS_62_5: 1, STANDBY_MS_125: 2, STANDBY_MS_250: 3, STANDBY_MS_500: 4, STANDBY_MS_1000: 5, STANDBY_MS_10: 6, STANDBY_MS_20: 7 },
};

// The prefixes a MicroPython string literal can carry. The tokenizer skips one of these when a quote follows it, so the prefix
// is part of the literal instead of a name.
const PY_STRING_PREFIXES = new Set(['b', 'B', 'r', 'R', 'u', 'U', 'rb', 'rB', 'Rb', 'RB', 'br', 'bR', 'Br', 'BR']);
/** Notices for a prefixed string literal whose modelled value can differ from python. A bytes literal is a real bytes value (see
 * PyBytes): its text, length, index, comparison and truth match python, so it says nothing. A raw string still has its backslashes
 * processed, so its text and length can differ, and that is what is left to notice here. u"..." is text in both languages. */
function prefixedLiteralNotes(line: string): string[] {
  const notes: string[] = [];
  const skip = (from: number): number => {
    const q = line[from];
    let j = from + 1;
    while (j < line.length && line[j] !== q) { if (line[j] === '\\') j++; j++; }
    return Math.min(j + 1, line.length);
  };
  let i = 0;
  while (i < line.length) {
    const ch = line[i];
    if (ch === '#') break; // a comment runs to the end of the line
    if (ch === '"' || ch === "'") { i = skip(i); continue; } // an unprefixed literal: nothing to say
    if (!/[A-Za-z_]/.test(ch)) { i++; continue; }
    const start = i;
    let id = '';
    while (i < line.length && /[A-Za-z0-9_]/.test(line[i])) id += line[i++];
    const q = line[i];
    if ((q !== '"' && q !== "'") || !/^(?:[bB][rR]|[rR][bB]|[bBrRuU])$/.test(id)) continue; // a name, not a prefix
    const end = skip(i);
    const body = line.slice(i + 1, end - 1);
    const raw = /[rR]/.test(id);
    i = end;
    // A bytes literal is a bytes value now, so it has nothing to say: print, len, index, comparison and truth all match python.
    // A raw string still has its backslashes processed here, which is the one prefix shape left that differs.
    if (raw && body.includes('\\')) {
      notes.push('a raw string (r"...") is modelled with its backslashes processed, so its text and length differ from python');
    }
  }
  return notes;
}
function tokenizeC(code: string): Token[] {
  const tokens: Token[] = [];
  let i = 0;
  let line = 1;
  // The prefix the tokenizer skipped immediately before this position, so the literal that follows knows whether it is bytes.
  let pendingPrefix: string | null = null;
  const twoCharOps = ['==', '!=', '<=', '>=', '&&', '||', '++', '--', '+=', '-=', '*=', '/=', '%=', '|=', '&=', '^=', '<<', '>>', '->', '::'];

  while (i < code.length) {
    const ch = code[i];
    if (ch === '\n') {
      line++;
      i++;
      continue;
    }
    if (/\s/.test(ch)) {
      i++;
      continue;
    }
    if (ch === '"' || ch === "'") {
      const q = ch;
      i++;
      // a triple-quoted string opens with three quotes and runs to the next three, so a docstring or a multi-line help text is one
      // literal. Read as a single-quoted string it ended at the second quote, which made print("""ab""") print nothing at all
      const triple = code[i] === q && code[i + 1] === q;
      if (triple) i += 2;
      let s = '';
      while (i < code.length && (triple ? !(code[i] === q && code[i + 1] === q && code[i + 2] === q) : code[i] !== q)) {
        if (code[i] === '\\' && i + 1 < code.length) {
          const esc = code[++i];
          if (esc === 'n') s += '\n';
          else if (esc === 'r') s += '\r';
          else if (esc === 't') s += '\t';
          else if (esc === 'a') s += '\x07';
          else if (esc === 'b') s += '\b';
          else if (esc === 'v') s += '\v';
          else if (esc === 'f') s += '\f';
          // \xNN, \uNNNN and \UNNNNNNNN are the ways a MicroPython program puts a non-ASCII character or a raw byte into a
          // string, so they are decoded rather than left as text: the old code kept the letter and dropped the backslash, which
          // made both print and len wrong with no notice. A malformed escape keeps its backslash, like python.
          else if (esc === 'x' && /^[0-9a-fA-F]{2}$/.test(code.slice(i + 1, i + 3))) { s += String.fromCharCode(parseInt(code.slice(i + 1, i + 3), 16)); i += 2; }
          else if (esc === 'u' && /^[0-9a-fA-F]{4}$/.test(code.slice(i + 1, i + 5))) { s += String.fromCharCode(parseInt(code.slice(i + 1, i + 5), 16)); i += 4; }
          else if (esc === 'U' && /^[0-9a-fA-F]{8}$/.test(code.slice(i + 1, i + 9)) && parseInt(code.slice(i + 1, i + 9), 16) <= 0x10ffff) { s += String.fromCodePoint(parseInt(code.slice(i + 1, i + 9), 16)); i += 8; }
          // an octal escape is one to three octal digits, and \0 is the one-digit case
          else if (/[0-7]/.test(esc)) { const m = /^[0-7]{1,3}/.exec(code.slice(i, i + 3))!; s += String.fromCharCode(parseInt(m[0], 8)); i += m[0].length - 1; }
          else if (esc === '\\' || esc === '"' || esc === "'") s += esc;
          else s += '\\' + esc;
        } else {
          if (code[i] === '\n') line++;
          s += code[i];
        }
        i++;
      }
      i += triple ? 3 : 1; // closing quotes
      // NUL prefix keeps a string literal like "-" or "*" from ever matching the operator of the same spelling in the parser
      const bytesLit = pendingPrefix !== null && /[bB]/.test(pendingPrefix);
      pendingPrefix = null;
      // a one-character bytes literal is bytes, not a char: b'a' printed a and b'a' == b"a" was False because the chr flag won.
      // The !triple clause is intent only for now: a one-character triple-quoted literal is a string in MicroPython, but no test in this
      // branch tells that apart from a char, so it guards the reading rather than an observed behaviour
      tokens.push({ type: 'str', value: `\u0000${s}`, line, ...(q === "'" && s.length === 1 && !bytesLit && !triple ? { chr: true } : {}), ...(bytesLit ? { bytes: true } : {}) });
      continue;
    }
    if (/[0-9]/.test(ch) || (ch === '.' && /[0-9]/.test(code[i + 1] ?? ''))) {
      let num = '';
      if (ch === '0' && (code[i + 1] === 'x' || code[i + 1] === 'X')) {
        num = '0x';
        i += 2;
        while (i < code.length && /[0-9a-fA-F]/.test(code[i])) num += code[i++];
      } else if (ch === '0' && (code[i + 1] === 'b' || code[i + 1] === 'B')) {
        num = '0b';
        i += 2;
        while (i < code.length && /[01]/.test(code[i])) num += code[i++];
      } else {
        while (i < code.length && /[0-9.]/.test(code[i])) num += code[i++];
        // decimal exponent: 1e3, 2.5e-3, 5E+9 (only when digits follow, so an identifier suffix is never eaten)
        if ((code[i] === 'e' || code[i] === 'E') && /^[+-]?[0-9]/.test(code.slice(i + 1, i + 3))) {
          num += code[i++];
          if (code[i] === '+' || code[i] === '-') num += code[i++];
          while (i < code.length && /[0-9]/.test(code[i])) num += code[i++];
        }
      }
      let longSuffix = false;
      let floatSuffix = false;
      let unsSuffix = false;
      while (i < code.length && /[uUlLfF]/.test(code[i])) { if (/[uU]/.test(code[i])) unsSuffix = true; if (/[lL]/.test(code[i])) longSuffix = true; if (/[fF]/.test(code[i]) && !/^0[xXbB]/.test(num)) floatSuffix = true; i++; } // strip C suffixes (L is remembered: the literal is long)
      tokens.push({ type: 'num', value: num, line, ...(longSuffix ? { long: true } : {}), ...(unsSuffix ? { uns: true } : {}), ...(floatSuffix ? { single: true } : {}) });
      continue;
    }
    if (/[A-Za-z_]/.test(ch)) {
      let id = '';
      while (i < code.length && /[A-Za-z0-9_]/.test(code[i])) id += code[i++];
      // A string prefix belongs to the literal that follows it, so it is not a name: b"ab" is one literal, and reading the b as a
      // name printed 0 and said "b is not defined". f-strings are expanded before this tokenizer runs, so f is not in the set.
      if (PY_STRING_PREFIXES.has(id) && (code[i] === '"' || code[i] === "'")) { pendingPrefix = id; continue; }
      tokens.push({ type: 'id', value: id, line });
      continue;
    }
    const three = code.slice(i, i + 3); // `===` / `!==` are the MicroPython `is` / `is not` (the translator writes them); C has no such operator
    if (three === '===' || three === '!==') { tokens.push({ type: 'op', value: three, line }); i += 3; continue; }
    const two = code.slice(i, i + 2);
    if (twoCharOps.includes(two)) {
      tokens.push({ type: 'op', value: two, line });
      i += 2;
      continue;
    }
    if ('+-*/%&|^~!<>=?:.@$'.includes(ch)) {
      tokens.push({ type: 'op', value: ch, line });
      i++;
      continue;
    }
    if ('(){}[],;'.includes(ch)) {
      tokens.push({ type: 'punct', value: ch, line });
      i++;
      continue;
    }
    i++;
  }
  tokens.push({ type: 'eof', value: '', line });
  // Placement attributes change where code or data lives in flash and RAM, not what it does: skip them.
  return tokens.filter((t) => !(t.type === 'id' && PLACEMENT_ATTRIBUTES.has(t.value)));
}

/** A member of a user struct: its name, a user struct type or an inline struct, and array dimensions. */
interface StructField { name: string; utype?: string; nested?: StructField[]; dims?: ExprNode[]; ty?: 'i' | 'f'; kd?: ValKind; words?: string[]; ptr?: boolean; unsafe?: boolean }

class CParser {
  private pos = 0;
  /** User struct types by name (fields) and enum type names (null: plain int). */
  private userTypes = new Map<string, StructField[] | null>();
  /** layouts[i] is the member list of struct values tagged \0lay:i, so sizeof(value) can be answered per board */
  layouts: StructField[][] = [];
  get types(): Map<string, StructField[] | null> { return this.userTypes; }
  /** Names declared as pointers to user structs, so "->" is only flagged on those (library structs such as camera frames are fine). */
  private userPtrs = new Set<string>();
  /** Places where the parser had to guess; the runtime shows them as Sim notices, never silently. */
  readonly issues: Array<{ line: number; text: string }> = [];
  /** Local reference aliases in scope: name of `T &r = target;` to the target expression. */
  private aliases = new Map<string, ExprNode>();
  /** Python precedence: comparisons bind looser than | ^ & (in C they bind tighter). */
  pyPrec = false;
  constructor(private tokens: Token[]) {}

  private peek(offset = 0): Token {
    return this.tokens[Math.min(this.pos + offset, this.tokens.length - 1)];
  }
  private next(): Token {
    return this.tokens[Math.min(this.pos++, this.tokens.length - 1)];
  }
  private match(val: string): boolean {
    if (this.peek().value === val) {
      this.pos++;
      return true;
    }
    return false;
  }

  private isTypeStart(): boolean {
    const t = this.peek();
    if (t.type !== 'id') return false;
    if (C_TYPE_KEYWORDS.has(t.value)) return true;
    if (this.userTypes.has(t.value) && (this.peek(1).type === 'id' || this.peek(1).value === '*' || this.peek(1).value === '&')) return true;
    // Heuristic: type_t name ...
    if (t.value.endsWith('_t') && this.peek(1).type === 'id') return true;
    return false;
  }

  private skipTypeQualifiers(): void {
    while (
      this.peek().type === 'id' &&
      (C_TYPE_KEYWORDS.has(this.peek().value) || this.peek().value.endsWith('_t') || (this.userTypes.has(this.peek().value) && (this.peek(1).type === 'id' || this.peek(1).value === '&' || this.peek(1).value === '*')))
    ) {
      this.next();
    }
    for (;;) {
      if (this.peek().value === '*' || this.peek().value === '&') this.next();
      else if ((this.peek().value === 'const' || this.peek().value === 'volatile') && this.pos > 0 && this.tokens[this.pos - 1].value === '*') this.next(); // char *const p
      else break;
    }
  }

  parseProgram(): StmtNode[] {
    const stmts: StmtNode[] = [];
    while (this.peek().type !== 'eof') {
      const s = this.parseTopOrStmt();
      if (s) {
        stmts.push(s);
        if (s.kind === 'var' && s.rest) stmts.push(...s.rest);
      }
    }
    return stmts;
  }

  private protoDefaults = new Map<string, Array<ExprNode | undefined>>();

  private parseTopOrStmt(): StmtNode | null {
    const line = this.peek().line;
    if (this.peek().value === ';') {
      this.next();
      return null;
    }

    const td = this.tryParseTypeDecl();
    if (td.handled) return td.stmt;

    // Look ahead for function declaration/definition: <type...> <name>(...) { ... }
    if (this.isTypeStart()) {
      const save = this.pos;
      this.skipTypeQualifiers();
      // `Type name(args);` with expression arguments is an object declaration (`Servo s(9);`, `Adafruit_SSD1306 d(128, 64, &Wire, -1);`),
      // not a function: a real parameter list starts with `)` or a type.
      const first = this.peek(2);
      const looksLikeParams = first.value === ')' || first.value === 'void' || (first.type === 'id' && this.userTypes.has(first.value)) || (first.type === 'id' && (C_TYPE_KEYWORDS.has(first.value) || first.value.endsWith('_t')));
      if (this.peek().type === 'id' && this.peek(1).value === '(' && !looksLikeParams) {
        this.pos = save;
        return this.parseVarDecl(true);
      }
      if (this.peek().type === 'id' && this.peek(1).value === '(') {
        const retWords = this.tokens.slice(save, this.pos).map((t) => t.value);
        const fnName = this.next().value;
        this.next(); // '('
        const params: string[] = [];
        const ptypes: Array<ValKind | undefined> = [];
        const defaults: Array<ExprNode | undefined> = [];
        const pptr: boolean[] = [];
        const pref: boolean[] = [];
        let variadic = false;
        while (this.peek().value !== ')' && this.peek().type !== 'eof') {
          if (this.peek().value === 'void' && this.peek(1).value === ')') {
            this.next();
            break;
          }
          if (this.peek().value === '.' && this.peek(1).value === '.' && this.peek(2).value === '.') { this.next(); this.next(); this.next(); variadic = true; break; }
          const pStart = this.pos;
          this.skipTypeQualifiers();
          const pWords = this.tokens.slice(pStart, this.pos).map((t) => t.value);
          if (pWords.some((w) => this.userTypes.get(w)) && pWords.includes('*')) this.issues.push({ line: this.peek().line, text: 'struct passed by pointer is not supported by the simulator: the function works on a copy' });
          if (this.peek().type === 'id') {
            params.push(this.next().value);
            this.aliases.delete(params[params.length - 1]);
            ptypes.push(this.peek().value === '[' ? undefined : scalarKind(pWords));
            defaults.push(undefined);
            pptr.push(pWords.includes('*'));
            pref.push(pWords.includes('&') && !pWords.includes('const')); // T& p: writes reach the caller's variable (const T& cannot write)
          }
          if (this.peek().value === '[') {
            while (this.peek().value !== ']' && this.peek().type !== 'eof') this.next();
            this.match(']');
          }
          if (this.peek().value === '=' && defaults.length) {
            // default argument: int add(int a, int b = 10)
            this.next();
            defaults[defaults.length - 1] = this.parseTernary();
          }
          if (!this.match(',')) break;
        }
        this.match(')');
        const protoKey = `${fnName}/${params.length}`;
        if (this.peek().value === '{') {
          const block = this.parseBlock();
          // a default given only on the prototype (declared above, defined below) still applies
          const pd = this.protoDefaults.get(protoKey);
          const merged = defaults.map((d, i) => d ?? pd?.[i]);
          return { kind: 'fn', name: fnName, params, ptypes, ...(pptr.some(Boolean) ? { pptr } : {}), ...(pref.some(Boolean) ? { pref } : {}), ...(variadic ? { variadic: true } : {}), ...(merged.some(Boolean) ? { defaults: merged } : {}), retTy: scalarKind(retWords), body: block.body, line };
        }
        // Forward prototype; skip ';'
        if (defaults.some(Boolean)) this.protoDefaults.set(protoKey, defaults);
        this.match(';');
        return null;
      }
      this.pos = save;
    }
    return this.parseStmt();
  }

  private parseBlock(): { kind: 'block'; body: StmtNode[]; line: number } {
    const line = this.peek().line;
    this.match('{');
    const body: StmtNode[] = [];
    const outerAliases = new Map(this.aliases);
    while (this.peek().value !== '}' && this.peek().type !== 'eof') {
      const s = this.parseStmt();
      if (s) {
        body.push(s);
        if (s.kind === 'var' && s.rest) body.push(...s.rest);
      }
    }
    this.match('}');
    this.aliases = outerAliases;
    return { kind: 'block', body, line };
  }

  private parseStmt(): StmtNode | null {
    const t = this.peek();
    const line = t.line;
    if (t.value === ';') {
      this.next();
      return null;
    }
    if (t.value === '{') return this.parseBlock();
    if (t.value === 'if') {
      this.next();
      this.match('(');
      const cond = this.parseExpr();
      this.match(')');
      const thenBranch = this.parseStmt() ?? { kind: 'block', body: [], line };
      let elseBranch: StmtNode | undefined;
      if (this.match('else')) {
        elseBranch = this.parseStmt() ?? { kind: 'block', body: [], line };
      }
      return { kind: 'if', cond, thenBranch, elseBranch, line };
    }
    if (t.value === '__try') {
      this.next();
      const body = this.parseBlock().body;
      const handlers: Array<{ types: string[]; name?: string; body: StmtNode[] }> = [];
      let orelse: StmtNode[] | undefined;
      let fin: StmtNode[] | undefined;
      for (;;) {
        const k = this.peek().value;
        if (k === '__except') {
          this.next(); this.match('(');
          const types: string[] = [];
          while (this.peek().value !== ')' && this.peek().type !== 'eof') { const v = this.next().value; if (v !== ',') types.push(v); }
          this.match(')');
          const name = this.match('__as') ? this.next().value : undefined;
          handlers.push({ types, ...(name ? { name } : {}), body: this.parseBlock().body });
        } else if (k === '__else') { this.next(); orelse = this.parseBlock().body; }
        else if (k === '__finally') { this.next(); fin = this.parseBlock().body; }
        else break;
      }
      return { kind: 'try', body, handlers, ...(orelse ? { orelse } : {}), ...(fin ? { fin } : {}), line };
    }
    if (t.value === '__raise') {
      this.next();
      const value = this.peek().value === ';' ? undefined : this.parseExpr();
      this.match(';');
      return { kind: 'raise', ...(value ? { value } : {}), line };
    }
    if (t.value === 'switch' && this.peek(1).value === '(') {
      this.next();
      this.match('(');
      const sexpr = this.parseExpr();
      this.match(')');
      this.match('{');
      const cases: Array<{ test?: ExprNode; body: StmtNode[] }> = [];
      while (this.peek().value !== '}' && this.peek().type !== 'eof') {
        let test: ExprNode | undefined;
        if (this.peek().value === 'case') { this.next(); test = this.parseExpr(); this.match(':'); }
        else if (this.peek().value === 'default') { this.next(); this.match(':'); }
        else if (cases.length === 0) { this.issues.push({ line: this.peek().line, text: 'statements before the first case of a switch never run' }); this.next(); continue; }
        else { this.next(); continue; }
        const cbody: StmtNode[] = [];
        while (this.peek().value !== 'case' && this.peek().value !== 'default' && this.peek().value !== '}' && this.peek().type !== 'eof') {
          const st = this.parseStmt();
          if (st) { cbody.push(st); if (st.kind === 'var' && st.rest) cbody.push(...st.rest); }
        }
        cases.push({ test, body: cbody });
      }
      this.match('}');
      return { kind: 'switch', expr: sexpr, cases, line };
    }
    if (t.value === 'while') {
      this.next();
      this.match('(');
      const cond = this.parseExpr();
      this.match(')');
      const body = this.parseStmt() ?? { kind: 'block', body: [], line };
      return { kind: 'while', cond, body, line };
    }
    if (t.value === 'do') {
      this.next();
      const body = this.parseStmt() ?? { kind: 'block', body: [], line };
      this.match('while');
      this.match('(');
      const cond = this.parseExpr();
      this.match(')');
      this.match(';');
      return { kind: 'doWhile', body, cond, line };
    }
    if (t.value === 'for') {
      this.next();
      this.match('(');
      {
        // range-for: for (T x : arr) / for (T &x : arr) over an array, desugared to an indexed loop
        const p0 = this.pos;
        this.skipTypeQualifiers();
        if (this.peek().type === 'id' && this.peek(1).value === ':') {
          const words = this.tokens.slice(p0, this.pos).map((tk) => tk.value);
          const vname = this.next().value;
          this.next(); // ':'
          const seq = this.parseExpr();
          this.match(')');
          const ri = `__ri${line}_${p0}`;
          const idNode = { kind: 'id', name: ri } as ExprNode;
          const elem = { kind: 'index', obj: seq, idx: idNode } as ExprNode;
          const outerAliases = new Map(this.aliases);
          const isRef = words.includes('&') && !words.includes('const');
          const notVar = seq.kind !== 'id';
          if (notVar) this.issues.push({ line, text: 'range-based for over something other than a plain array variable is not supported by the simulator: the loop does not run' });
          let decl: StmtNode;
          if (isRef && !notVar) {
            this.aliases.set(vname, elem);
            decl = { kind: 'expr', expr: { kind: 'num', value: 0 }, line };
          } else {
            this.aliases.delete(vname);
            const plain = words.includes('char') && !words.includes('unsigned') && !words.includes('signed') && !words.includes('*');
            const ty = varScalarType(words);
            decl = { kind: 'var', name: vname, init: elem, line, ...(plain ? { isChar: true } : {}), ...(ty ? { ty } : {}), ...(!plain && widthKind(words) ? { wk: widthKind(words) } : {}) };
          }
          const inner = this.parseStmt() ?? { kind: 'block', body: [], line };
          this.aliases = outerAliases;
          const count = notVar ? ({ kind: 'num', value: 0 } as ExprNode) : ({ kind: 'bin', op: '/', left: { kind: 'call', callee: { kind: 'id', name: 'sizeof' }, args: [seq] }, right: { kind: 'call', callee: { kind: 'id', name: 'sizeof' }, args: [{ kind: 'index', obj: seq, idx: { kind: 'num', value: 0 } }] } } as ExprNode);
          return {
            kind: 'for',
            init: { kind: 'var', name: ri, init: { kind: 'num', value: 0 }, line, ty: 'i' },
            cond: { kind: 'bin', op: '<', left: idNode, right: count },
            post: { kind: 'assign', op: '+=', target: idNode, value: { kind: 'num', value: 1 } },
            body: { kind: 'block', body: [decl, inner], line },
            line,
          };
        }
        this.pos = p0;
      }
      let init: StmtNode | undefined;
      if (this.peek().value !== ';') {
        if (this.isTypeStart()) {
          init = this.parseVarDecl(false) ?? undefined;
        } else {
          init = { kind: 'expr', expr: this.parseExpr(), line };
          this.match(';');
        }
      } else {
        this.next();
      }
      const cond = this.peek().value !== ';' ? this.parseExpr() : undefined;
      this.match(';');
      const post = this.peek().value !== ')' ? this.parseExpr() : undefined;
      this.match(')');
      const body = this.parseStmt() ?? { kind: 'block', body: [], line };
      return { kind: 'for', init, cond, post, body, line };
    }
    if (t.value === 'return') {
      this.next();
      const value = this.peek().value !== ';' ? this.parseExpr() : undefined;
      this.match(';');
      return { kind: 'return', value, line };
    }
    if (t.value === 'break') {
      this.next();
      this.match(';');
      return { kind: 'break', line };
    }
    if (t.value === 'continue') {
      this.next();
      this.match(';');
      return { kind: 'continue', line };
    }
    const td = this.tryParseTypeDecl();
    if (td.handled) return td.stmt;
    if (this.isTypeStart()) {
      return this.parseVarDecl(true);
    }
    const expr = this.parseExpr();
    this.match(';');
    return { kind: 'expr', expr, line };
  }

  /** `[N]` after a declarator: returns the size expression (undefined for `[]`), skipping any further dimensions. */
  private parseArrayDims(): { present: boolean; size?: ExprNode; sizes: ExprNode[] } {
    if (this.peek().value !== '[') return { present: false, sizes: [] };
    const sizes: ExprNode[] = [];
    let first: ExprNode | undefined;
    let n = 0;
    while (this.peek().value === '[') {
      this.next();
      let size: ExprNode | undefined;
      if (this.peek().value !== ']') {
        try {
          size = this.parseExpr();
        } catch {
          while (this.peek().value !== ']' && this.peek().type !== 'eof') this.next();
        }
      }
      this.match(']');
      if (n++ === 0) first = size;
      if (size) sizes.push(size);
    }
    // sizes lists every given dimension; a leading empty one (a[][3] = {...}) leaves the first size unknown.
    return { present: true, size: first, sizes: first ? sizes : [] };
  }

  private parseVarDecl(consumeMultiple: boolean): StmtNode | null {
    const line = this.peek().line;
    const startPos = this.pos;
    const typeFirst = this.peek().value;
    this.skipTypeQualifiers();
    if (this.peek().type !== 'id') {
      while (this.peek().value !== ';' && this.peek().type !== 'eof') this.next();
      this.match(';');
      return null;
    }
    const typeWords = this.tokens.slice(startPos, this.pos).map((t) => t.value);
    const userT = typeWords.find((w) => this.userTypes.has(w));
    if (userT && this.userTypes.get(userT) && typeWords.includes('*')) this.issues.push({ line, text: 'pointer to a struct is not supported by the simulator: "->" and *p on it will not reach the struct' });
    if (userT && this.userTypes.get(userT) === null) typeWords.push('int'); // enum type: a plain int
    const name = this.next().value;
    this.aliases.delete(name); // a new variable shadows an alias of the same name
    if (userT && this.userTypes.get(userT) && typeWords.includes('*')) this.userPtrs.add(name);
    const dims = this.parseArrayDims();
    let init: ExprNode | undefined;
    if (typeWords.includes('&') && !typeWords.includes('*') && !dims.present && this.peek().value === '=') {
      // local reference: T &r = target;
      this.next();
      const target = this.parseExpr();
      const base = (e: ExprNode): boolean => e.kind === 'id' || (e.kind === 'index' && base(e.obj)) || (e.kind === 'member' && base(e.obj));
      if ((target.kind === 'id' || target.kind === 'index' || target.kind === 'member') && base(target)) {
        // subscripts are evaluated once, here: hidden variables hold them, so a later change of i does not move the alias
        const hidden: StmtNode[] = [];
        const fix = (e: ExprNode): ExprNode => {
          if (e.kind === 'member') return { kind: 'member', obj: fix(e.obj), prop: e.prop };
          if (e.kind !== 'index') return e;
          const obj = fix(e.obj);
          if (e.idx.kind === 'num' || e.idx.kind === 'chr') return { kind: 'index', obj, idx: e.idx };
          const hn = `__al${name}_${this.pos}_${hidden.length}`;
          hidden.push({ kind: 'var', name: hn, init: e.idx, line, ty: 'i' });
          return { kind: 'index', obj, idx: { kind: 'id', name: hn } };
        };
        this.aliases.set(name, fix(target));
        this.match(';');
        if (!hidden.length) return null;
        const [first, ...others] = hidden as Array<Extract<StmtNode, { kind: 'var' }>>;
        return { ...first, rest: others };
      }
      if (!typeWords.includes('const')) this.issues.push({ line, text: `reference "${name}" to something other than a variable, array element or member is not supported by the simulator: it works on a copy` });
      init = target;
    } else if (this.match('=')) {
      if (this.peek().value === '{') {
        init = this.parseStructOrArrayInit();
      } else {
        init = this.parseExpr();
      }
    } else if (this.peek().value === '(') {
      // C++ constructor e.g. LiquidCrystal_I2C lcd(0x27, 16, 2);
      this.next();
      const args: ExprNode[] = [];
      while (this.peek().value !== ')' && this.peek().type !== 'eof') {
        args.push(this.parseExpr());
        if (!this.match(',')) break;
      }
      this.match(')');
      init = { kind: 'call', callee: { kind: 'id', name: typeFirst }, args };
    }

    const structFields = userT && !typeWords.includes('*') && !dims.present ? this.userTypes.get(userT) : undefined;
    if (structFields) init = this.fillStruct(structFields, init);
    const elemFields = userT && !typeWords.includes('*') && dims.present ? this.userTypes.get(userT) : undefined;
    if (elemFields) {
      // arrays of structs: each element is its own struct; missing elements are zeroed
      if (init && init.kind === 'arr') {
        const elems = init.elements.map((e) => this.fillStruct(elemFields, e));
        const n = dims.size && dims.size.kind === 'num' ? dims.size.value : elems.length;
        while (elems.length < n) elems.push(this.defaultStruct(elemFields));
        init = { kind: 'arr', elements: elems };
      } else if (!init && dims.size) {
        init = { kind: 'call', callee: { kind: 'id', name: '__structarr' }, args: [dims.size, this.defaultStruct(elemFields)] };
      }
    }
    if (!init && dims.present && dims.size) init = { kind: 'call', callee: { kind: 'id', name: '__newarr' }, args: dims.sizes };
    if (!init && DEFAULT_CONSTRUCTED.has(typeFirst)) init = { kind: 'call', callee: { kind: 'id', name: typeFirst }, args: [] };
    if (!init && typeFirst === 'String' && !typeWords.includes('*')) init = { kind: 'str', value: '' }; // String q; is the empty String, not 0
    if (!init && /(_config_t|^sensors_event_t)$/.test(typeFirst)) init = { kind: 'call', callee: { kind: 'id', name: '__struct' }, args: [] };
    if (init && init.kind === 'arr' && dims.present && dims.size && dims.size.kind === 'num' && dims.sizes.length === 1 && Number.isInteger(dims.size.value) && dims.size.value > init.elements.length && dims.size.value <= 1 << 16) {
      // int h[5] = {1, 2}: the array has 5 elements, the rest zero (not 2)
      init = { kind: 'arr', elements: [...init.elements, ...Array.from({ length: dims.size.value - init.elements.length }, () => ({ kind: 'num', value: 0 }) as ExprNode)] };
    }
    if (init && init.kind === 'arr' && dims.present && dims.size && dims.size.kind !== 'num' && dims.sizes.length === 1) {
      // int h[N] = {1, 2} or h[2 + 3]: the size is an expression (a const or constant arithmetic), resolved when the declaration runs
      init = { kind: 'call', callee: { kind: 'id', name: '__padarr' }, args: [init, dims.size] };
    }
    if (init && dims.present) {
      const et = elementTypeOf(typeWords);
      if (et) {
        const isChar = typeWords.includes('char') && !typeWords.includes('signed') && !typeWords.includes('*');
        // char nm[16] = "hi": a NUL-padded 16-element char array, so sizeof, strcat and memset see a real buffer
        if (isChar && init.kind === 'str' && dims.present && !dims.size) dims.size = { kind: 'num', value: init.value.length + 1 }; // char s[] = "hello": 6 bytes with the NUL
        if (isChar && init.kind === 'str' && dims.size) init = { kind: 'call', callee: { kind: 'id', name: '__strbuf' }, args: [init, dims.size] };
        init = { kind: 'call', callee: { kind: 'id', name: '__tag' }, args: [init, { kind: 'num', value: et.size }, { kind: 'num', value: et.float ? 1 : 0 }, { kind: 'num', value: isChar ? 1 : 0 }, { kind: 'str', value: widthKind(typeWords) ?? '' }, { kind: 'num', value: typeWords.includes('*') ? 1 : 0 }] };
      }
    }

    const rest: StmtNode[] = [];
    if (consumeMultiple) {
      while (this.match(',')) {
        while (this.peek().value === '*' || this.peek().value === '&') this.next();
        if (this.peek().type !== 'id') break;
        const n = this.next().value;
        const d2 = this.parseArrayDims();
        let extra: ExprNode | undefined;
        if (this.match('=')) extra = this.peek().value === '{' ? this.parseStructOrArrayInit() : this.parseExpr();
        if (!extra && d2.present && d2.size) extra = { kind: 'call', callee: { kind: 'id', name: '__newarr' }, args: d2.sizes };
        if (!extra && DEFAULT_CONSTRUCTED.has(typeFirst)) extra = { kind: 'call', callee: { kind: 'id', name: typeFirst }, args: [] };
        if (!extra && typeFirst === 'String' && !d2.present && !typeWords.includes('*')) extra = { kind: 'str', value: '' };
        if (!extra && /(_config_t|^sensors_event_t)$/.test(typeFirst)) extra = { kind: 'call', callee: { kind: 'id', name: '__struct' }, args: [] };
        const restPlain = !d2.present && !typeWords.includes('*');
        const restTy: 'i' | 'f' | undefined = !restPlain ? undefined : varScalarType(typeWords);
        rest.push({ kind: 'var', name: n, init: extra, line, ...(typeWords.includes('static') ? { isStatic: true } : {}), ...(restPlain && typeWords.includes('char') && !typeWords.includes('unsigned') && !typeWords.includes('signed') ? { isChar: true } : {}), ...(restTy ? { ty: restTy } : {}), ...(restPlain && widthKind(typeWords) ? { wk: widthKind(typeWords) } : {}), ...(restPlain && typeWords.includes('double') ? { dbl: true } : {}) });
      }
    }
    this.match(';');
    const plainChar = typeWords.includes('char') && !typeWords.includes('unsigned') && !typeWords.includes('signed') && !typeWords.includes('*') && !dims.present;
    const scalar = !dims.present && !typeWords.includes('*');
    const ty: 'i' | 'f' | undefined = !scalar ? undefined : varScalarType(typeWords);
    return { kind: 'var', name, init, line, ...(typeWords.includes('static') ? { isStatic: true } : {}), ...(plainChar ? { isChar: true } : {}), ...(ty ? { ty } : {}), ...(scalar && !plainChar && widthKind(typeWords) ? { wk: widthKind(typeWords) } : {}), ...(typeWords.includes('*') && !dims.present ? { ptr: true } : {}), ...(scalar && typeWords.includes('double') ? { dbl: true } : {}), ...(rest.length ? { rest } : {}) };
  }

  /** struct / union / enum definitions, with typedef. Registers the type; enums become int constants. */
  private tryParseTypeDecl(): { handled: boolean; stmt: StmtNode | null } {
    const no = { handled: false, stmt: null };
    const line = this.peek().line;
    const isTypedef = this.peek().value === 'typedef';
    const p = isTypedef ? 1 : 0;
    const kw = this.peek(p).value;
    if (this.peek(p).type !== 'id' || !['struct', 'union', 'enum'].includes(kw)) return no;
    let q = p + 1;
    let name: string | undefined;
    if (this.peek(q).type === 'id' && this.peek(q + 1).value === '{') name = this.peek(q++).value;
    if (kw === 'union' && this.peek(q).value === '{') this.issues.push({ line, text: 'union is not supported by the simulator: members do not share storage' });
    if (this.peek(q).value !== '{') {
      // `typedef struct S Alias;` names an existing type; `struct S s;` is an ordinary declaration.
      if (isTypedef && this.peek(q).type === 'id' && this.peek(q + 1).type === 'id' && this.peek(q + 2).value === ';') {
        const existing = this.userTypes.get(this.peek(q).value);
        this.userTypes.set(this.peek(q + 1).value, existing === undefined ? null : existing);
        this.pos += q + 3;
        return { handled: true, stmt: null };
      }
      return no;
    }
    this.pos += q;
    if (kw === 'enum') {
      const consts: StmtNode[] = [];
      this.match('{');
      let prev: ExprNode | undefined;
      while (this.peek().value !== '}' && this.peek().type !== 'eof') {
        const cname = this.next().value;
        let val: ExprNode = prev ? { kind: 'bin', op: '+', left: prev, right: { kind: 'num', value: 1 } } : { kind: 'num', value: 0 };
        if (this.match('=')) val = this.parseExpr();
        consts.push({ kind: 'var', name: cname, init: val, line, ty: 'i' });
        prev = { kind: 'id', name: cname };
        if (!this.match(',')) break;
      }
      this.match('}');
      if (name) this.userTypes.set(name, null);
      if (isTypedef && this.peek().type === 'id') this.userTypes.set(this.next().value, null);
      this.match(';');
      if (consts.length === 0) return { handled: true, stmt: null };
      const [first, ...rest] = consts;
      return { handled: true, stmt: { ...(first as Extract<StmtNode, { kind: 'var' }>), rest } };
    }
    const fields = this.parseStructBody();
    if (name) this.userTypes.set(name, fields);
    if (isTypedef) {
      while (this.peek().type === 'id') { this.userTypes.set(this.next().value, fields); if (!this.match(',')) break; }
      this.match(';');
      return { handled: true, stmt: null };
    }
    // `struct S { ... } a, b;` declares variables of the new type.
    const vars: StmtNode[] = [];
    while (this.peek().type === 'id') {
      vars.push({ kind: 'var', name: this.next().value, init: this.defaultStruct(fields), line });
      if (!this.match(',')) break;
    }
    this.match(';');
    if (vars.length === 0) return { handled: true, stmt: null };
    const [first, ...rest] = vars;
    return { handled: true, stmt: { ...(first as Extract<StmtNode, { kind: 'var' }>), rest } };
  }

  /** Reads `{ members }` of a struct; supports `int a, b;`, arrays, user struct members and inline nested structs. */
  private parseStructBody(): StructField[] {
    const fields: StructField[] = [];
    this.match('{');
    while (this.peek().value !== '}' && this.peek().type !== 'eof') {
      const kw = this.peek().value;
      if ((kw === 'struct' || kw === 'union') && (this.peek(1).value === '{' || (this.peek(1).type === 'id' && this.peek(2).value === '{'))) {
        this.next();
        if (this.peek().value !== '{') this.next();
        const inner = this.parseStructBody();
        const isUnion = kw === 'union';
        while (this.peek().type === 'id') { fields.push({ name: this.next().value, nested: inner, ...(isUnion ? { unsafe: true } : {}) }); if (!this.match(',')) break; }
        this.match(';');
        continue;
      }
      let utype: string | undefined;
      const start = this.pos;
      while (this.peek().type === 'id' && this.peek(1).type !== 'eof' && !(this.peek(1).value === ';' || this.peek(1).value === ',' || this.peek(1).value === '[' || this.peek(1).value === ':')) {
        if (this.userTypes.has(this.peek().value)) utype = this.peek().value;
        this.next();
      }
      while (this.peek().value === '*') this.next();
      if (this.pos === start && this.peek().type !== 'id') { this.next(); continue; }
      const ptr = this.tokens.slice(start, this.pos).some((t) => t.value === '*');
      const typeToks = this.tokens.slice(start, this.pos).map((t) => t.value).filter((w) => w !== 'const' && w !== 'volatile' && w !== 'static' && w !== 'struct' && w !== '*');
      for (;;) {
        if (this.peek().type !== 'id') break;
        const fname = this.next().value;
        const d = this.parseArrayDims();
        let bitField = false;
        if (this.match(':')) { bitField = true; this.issues.push({ line: this.peek().line, text: `bit-field "${fname}" is not supported by the simulator: it is stored as a whole number` }); this.parseExpr(); }
        const memberTy = !utype && !ptr && !d.present ? varScalarType(this.tokens.slice(start, this.pos).map((t) => t.value)) : undefined;
        fields.push({ name: fname, words: typeToks, ...(ptr ? { ptr: true } : {}), ...(bitField ? { unsafe: true } : {}), ...(utype && !ptr ? { utype } : {}), ...(d.present && d.size ? { dims: d.sizes } : {}), ...(d.present && !d.size ? { unsafe: true } : {}), ...(memberTy ? { ty: memberTy } : {}), ...(!utype && !ptr && !d.present && scalarKind(this.tokens.slice(start, this.pos).map((t) => t.value)) ? { kd: scalarKind(this.tokens.slice(start, this.pos).map((t) => t.value)) } : {}) });
        if (!this.match(',')) break;
        while (this.peek().value === '*') this.next();
      }
      while (this.peek().value !== ';' && this.peek().value !== '}' && this.peek().type !== 'eof') this.next();
      this.match(';');
    }
    this.match('}');
    return fields;
  }

  private fieldsOf(f: StructField): StructField[] | null | undefined {
    return f.nested ?? (f.utype ? this.userTypes.get(f.utype) : undefined);
  }

  private tyPair(fields: StructField[]): ExprNode[] {
    const spec = fields.filter((f) => f.ty).map((f) => `${f.name}:${f.ty}`).join(',');
    const kd = fields.filter((f) => f.kd).map((f) => `${f.name}:${f.kd}`).join(',');
    this.layouts.push(fields);
    const lay: ExprNode[] = [{ kind: 'str', value: '\u0000lay' } as ExprNode, { kind: 'str', value: String(this.layouts.length - 1) } as ExprNode];
    return [...lay, ...(spec ? [{ kind: 'str', value: '\u0000ty' } as ExprNode, { kind: 'str', value: spec } as ExprNode] : []), ...(kd ? [{ kind: 'str', value: '\u0000kd' } as ExprNode, { kind: 'str', value: kd } as ExprNode] : [])];
  }

  private defaultStruct(fields: StructField[]): ExprNode {
    return { kind: 'call', callee: { kind: 'id', name: '__struct' }, args: [...fields.flatMap((f) => [{ kind: 'str', value: f.name } as ExprNode, this.defaultField(f)]), ...this.tyPair(fields)] };
  }

  private defaultField(f: StructField): ExprNode {
    if (f.dims) return { kind: 'call', callee: { kind: 'id', name: '__newarr' }, args: f.dims };
    const sub = this.fieldsOf(f);
    return sub ? this.defaultStruct(sub) : { kind: 'num', value: 0 };
  }

  /** Complete a struct initialiser: designated or positional, nested, with missing members zeroed. */
  private fillStruct(fields: StructField[], init: ExprNode | undefined): ExprNode {
    if (!init) return this.defaultStruct(fields);
    const given = new Map<string, ExprNode>();
    if (init.kind === 'call' && init.callee.kind === 'id' && init.callee.name === '__struct') {
      for (let i = 0; i + 1 < init.args.length; i += 2) if (!(init.args[i] as { value: string }).value.startsWith('\u0000')) given.set((init.args[i] as { value: string }).value, init.args[i + 1]);
    } else if (init.kind === 'arr') {
      init.elements.forEach((e, i) => { if (fields[i]) given.set(fields[i].name, e); });
    } else return init; // another struct value (copy), leave as is
    return {
      kind: 'call', callee: { kind: 'id', name: '__struct' },
      args: [...fields.flatMap((f) => {
        const g = given.get(f.name);
        const sub = this.fieldsOf(f);
        const v = g === undefined ? this.defaultField(f) : sub && !f.dims ? this.fillStruct(sub, g) : g;
        return [{ kind: 'str', value: f.name } as ExprNode, v];
      }), ...this.tyPair(fields)],
    };
  }

  private parseStructOrArrayInit(): ExprNode {
    this.match('{');
    const elements: ExprNode[] = [];
    const objFields: Array<[string, ExprNode]> = [];
    let isStruct = false;
    let arrIdx = 0;

    const value = (): ExprNode => (this.peek().value === '{' ? this.parseStructOrArrayInit() : this.parseExpr());
    // Merge `.a.b = v` into an existing `.a` struct (or start one), so `.master.clk_speed = 1, .master.mode = 2` works at any depth.
    const isStructNode = (n: ExprNode) => n.kind === 'call' && n.callee.kind === 'id' && n.callee.name === '__struct';
    const insert = (fields: Array<[string, ExprNode]>, path: string[], v: ExprNode): void => {
      const [head, ...tail] = path;
      if (tail.length === 0) { fields.push([head, v]); return; }
      let entry = fields.find(([k, n]) => k === head && isStructNode(n));
      if (!entry) { entry = [head, { kind: 'call', callee: { kind: 'id', name: '__struct' }, args: [] }]; fields.push(entry); }
      const node = entry[1] as Extract<ExprNode, { kind: 'call' }>;
      const inner: Array<[string, ExprNode]> = [];
      for (let i = 0; i + 1 < node.args.length; i += 2) inner.push([(node.args[i] as { value: string }).value, node.args[i + 1]]);
      insert(inner, tail, v);
      node.args = inner.flatMap(([k, x]) => [{ kind: 'str', value: k } as ExprNode, x]);
    };
    const put = (path: string[], v: ExprNode) => insert(objFields, path, v);

    while (this.peek().value !== '}' && this.peek().type !== 'eof') {
      if (this.peek().value === '.') {
        isStruct = true;
        const path: string[] = [];
        while (this.peek().value === '.') {
          this.next();
          path.push(this.next().value);
        }
        this.match('=');
        put(path, value());
      } else if (this.peek().value === '[') {
        // C99 array designator: [3] = v
        this.next();
        const idxExpr = this.parseExpr();
        this.match(']');
        this.match('=');
        if (idxExpr.kind === 'num') arrIdx = Math.max(0, Math.trunc(idxExpr.value));
        const v = value();
        while (elements.length < arrIdx) elements.push({ kind: 'num', value: 0 } as ExprNode);
        elements[arrIdx] = v;
        arrIdx++;
      } else {
        const v = value();
        elements[arrIdx] = v;
        arrIdx++;
      }
      if (!this.match(',')) break;
    }
    this.match('}');
    if (isStruct) {
      return {
        kind: 'call',
        callee: { kind: 'id', name: '__struct' },
        args: objFields.flatMap(([k, v]) => [{ kind: 'str', value: k }, v]),
      };
    }
    return { kind: 'arr', elements };
  }

  private parseExpr(): ExprNode {
    return this.parseAssign();
  }

  private parseAssign(): ExprNode {
    const left = this.parseTernary();
    const op = this.peek().value;
    if ((op === '<<' || op === '>>') && this.peek(1).value === '=' && this.peek(1).type === this.peek().type) {
      // compound shift: x >>= n is x = x >> n (the lexer yields the operator and the '=' as two tokens)
      this.next(); this.next();
      const right = this.parseAssign();
      return { kind: 'assign', op: op + '=', target: left, value: right } as ExprNode;
    }
    if (['=', '+=', '-=', '*=', '/=', '%=', '|=', '&=', '^='].includes(op)) {
      this.next();
      const right = this.parseAssign();
      return { kind: 'assign', op, target: left, value: right };
    }
    return left;
  }

  private parseTernary(): ExprNode {
    const cond = this.parseOr();
    if (this.match('?')) {
      const t = this.parseExpr();
      this.match(':');
      const f = this.parseTernary();
      return { kind: 'ternary', cond, t, f };
    }
    return cond;
  }

  private parseOr(): ExprNode {
    let left = this.parseAnd();
    while (this.match('||')) {
      left = { kind: 'bin', op: '||', left, right: this.parseAnd() };
    }
    return left;
  }

  private parseAnd(): ExprNode {
    const operand = (): ExprNode => (this.pyPrec ? this.parseEq() : this.parseBitOr());
    let left = operand();
    while (this.match('&&')) {
      left = { kind: 'bin', op: '&&', left, right: operand() };
    }
    return left;
  }

  private parseBitOr(): ExprNode {
    let left = this.parseBitXor();
    while (this.match('|')) {
      left = { kind: 'bin', op: '|', left, right: this.parseBitXor() };
    }
    return left;
  }

  /** Python: == != < <= > >= sit between `and` and `|` (C puts them under & ^ |). */
  private parseEq(): ExprNode {
    if (!this.pyPrec) return this.parseEqC();
    let left = this.parseBitOr();
    while (['==', '!=', '===', '!==', '<', '<=', '>', '>='].includes(this.peek().value)) {
      const op = this.next().value;
      left = { kind: 'bin', op, left, right: this.parseBitOr() };
    }
    return left;
  }

  private parseBitXor(): ExprNode {
    let left = this.parseBitAnd();
    while (this.match('^')) {
      left = { kind: 'bin', op: '^', left, right: this.parseBitAnd() };
    }
    return left;
  }

  private parseBitAnd(): ExprNode {
    const operand = (): ExprNode => (this.pyPrec ? this.parseShift() : this.parseEqC());
    let left = operand();
    while (this.match('&')) {
      left = { kind: 'bin', op: '&', left, right: operand() };
    }
    return left;
  }

  private parseEqC(): ExprNode {
    let left = this.parseRel();
    while (this.peek().value === '==' || this.peek().value === '!=' || this.peek().value === '===' || this.peek().value === '!==') {
      const op = this.next().value;
      left = { kind: 'bin', op, left, right: this.parseRel() };
    }
    return left;
  }

  private parseRel(): ExprNode {
    let left = this.parseShift();
    while (['<', '<=', '>', '>='].includes(this.peek().value)) {
      const op = this.next().value;
      left = { kind: 'bin', op, left, right: this.parseShift() };
    }
    return left;
  }

  private parseShift(): ExprNode {
    let left = this.parseAdd();
    while ((this.peek().value === '<<' || this.peek().value === '>>') && !(this.peek(1).value === '=' && this.peek(1).type === this.peek().type)) {
      const op = this.next().value;
      left = { kind: 'bin', op, left, right: this.parseAdd() };
    }
    return left;
  }

  private parseAdd(): ExprNode {
    let left = this.parseMul();
    while (this.peek().value === '+' || this.peek().value === '-') {
      const op = this.next().value;
      left = { kind: 'bin', op, left, right: this.parseMul() };
    }
    return left;
  }

  private parseMul(): ExprNode {
    let left = this.parseUnary();
    while (['*', '/', '%', '@'].includes(this.peek().value)) {
      const op = this.next().value;
      left = { kind: 'bin', op, left, right: this.parseUnary() };
    }
    return left;
  }

  private parseUnary(): ExprNode {
    const v = this.peek().value;
    if (['!', '-', '+', '~', '++', '--', '*', '&'].includes(v)) {
      this.next();
      return { kind: 'unary', op: v, arg: this.parseUnary() };
    }
    // Handle C casts such as (int)x, (unsigned char)x, (long long)x, (const char*)x, (uint8_t*)p
    if (v === '(') {
      let k = 1;
      const words: string[] = [];
      while (this.peek(k).type === 'id' && (C_TYPE_KEYWORDS.has(this.peek(k).value) || this.peek(k).value.endsWith('_t'))) words.push(this.peek(k++).value);
      while (words.length && (this.peek(k).value === '*' || this.peek(k).value === '&')) words.push(this.peek(k++).value);
      if (words.length && this.peek(k).value === ')') {
        this.pos += k + 1;
        const operand = this.parseUnary();
        return { kind: 'call', callee: { kind: 'id', name: '__cast' }, args: [{ kind: 'str', value: words.join(' ') }, operand] };
      }
    }
    return this.parsePower();
  }

  /** Python a ** b (written $ by the MicroPython transpiler): binds tighter than a unary minus on its left, right-associative. */
  private parsePower(): ExprNode {
    const base = this.parsePostfix();
    if (this.peek().value === '$') {
      this.next();
      return { kind: 'bin', op: '$', left: base, right: this.parseUnary() };
    }
    return base;
  }

  private parsePostfix(): ExprNode {
    let expr = this.parsePrimary();
    while (true) {
      if (this.match('(')) {
        const args: ExprNode[] = [];
        if (expr.kind === 'id' && expr.name === 'sizeof' && this.peek().type === 'id' && C_TYPE_KEYWORDS.has(this.peek().value)) {
          // sizeof(<type words>): kept as text, sized per board at run time
          const words: string[] = [];
          while (this.peek().value !== ')' && this.peek().type !== 'eof') words.push(this.next().value);
          this.match(')');
          expr = { kind: 'call', callee: expr, args: [{ kind: 'str', value: '\u0000type:' + words.join(' ') }] };
          continue;
        }
        if (expr.kind === 'id' && expr.name === 'va_arg') {
          // va_arg(ap, <type words>): the type is kept as text
          const ap = this.parseExpr();
          this.match(',');
          const words: string[] = [];
          while (this.peek().value !== ')' && this.peek().type !== 'eof') words.push(this.next().value);
          this.match(')');
          expr = { kind: 'call', callee: expr, args: [ap, { kind: 'str', value: '\u0000type:' + words.join(' ') }] };
          continue;
        }
        while (this.peek().value !== ')' && this.peek().type !== 'eof') {
          args.push(this.parseExpr());
          if (!this.match(',')) break;
        }
        this.match(')');
        if (expr.kind === 'id' && expr.name === 'sizeof' && args.length === 1 && args[0]?.kind === 'id' && this.userTypes.get(args[0].name)) { expr = { kind: 'call', callee: expr, args: [{ kind: 'str', value: '\u0000type:' + args[0].name }] }; continue; }
        expr = { kind: 'call', callee: expr, args };
      } else if (this.peek().value === '.' || this.peek().value === '->' || this.peek().value === '::') {
        if (this.peek().value === '->' && expr.kind === 'id' && this.userPtrs.has(expr.name)) this.issues.push({ line: this.peek().line, text: 'pointer to a struct ("->") is not supported by the simulator: this access does not follow the pointer' });
        this.next();
        const prop = this.next().value;
        expr = { kind: 'member', obj: expr, prop };
      } else if (this.match('[')) {
        const idx = this.parseExpr();
        this.match(']');
        expr = { kind: 'index', obj: expr, idx };
      } else if (this.peek().value === '++' || this.peek().value === '--') {
        const op = this.next().value as '++' | '--';
        expr = { kind: 'postfix', op, arg: expr };
      } else {
        break;
      }
    }
    return expr;
  }

  private parsePrimary(): ExprNode {
    const t = this.next();
    if (t.type === 'num') {
      let val = 0;
      if (t.value.startsWith('0x') || t.value.startsWith('0X')) val = parseInt(t.value.slice(2), 16);
      else if (t.value.startsWith('0b') || t.value.startsWith('0B')) val = parseInt(t.value.slice(2), 2);
      else val = parseFloat(t.value);
      const isFloat = !/^0[xXbB]/.test(t.value) && /[.eE]|[fF]$/.test(t.value);
      return { kind: 'num', value: Number.isFinite(val) ? val : 0, ...(isFloat ? { float: true } : {}), ...(isFloat && (t as any).single ? { single: true } : {}), ...(t.long ? { long: true } : {}), ...(t.uns ? { uns: true } : {}), ...(/^0[xXbB]/.test(t.value) ? { hex: true } : {}) };
    }
    if (t.type === 'str') {
      if (t.chr) return { kind: 'chr', value: t.value.charCodeAt(1) };
      return { kind: 'str', value: t.value.slice(1), ...(t.bytes ? { bytes: true } : {}) };
    }
    if (t.value === '(') {
      const e = this.parseExpr();
      this.match(')');
      return e;
    }
    if (t.type !== 'id') this.issues.push({ line: t.line, text: t.type === 'eof' ? 'unexpected end of file' : `unexpected "${t.value}"` });
    const alias = this.aliases.get(t.value);
    if (alias) return structuredClone(alias); // a local reference (int &r = x): every use of r is a use of x
    return { kind: 'id', name: t.value };
  }
}

/**
 * Translate MicroPython subset cleanly into C-like AST or execute statements directly.
 * Converts indented Python into braced statements so the unified cooperative task scheduler runs both!
 */
/** Apply fn to the parts of a line that are outside '...' and "..." string literals. */
function mapOutsideStrings(line: string, fn: (code: string) => string): string {
  let out = '';
  let buf = '';
  let q = '';
  for (let i = 0; i < line.length; i++) {
    const c = line[i];
    if (q) {
      out += c;
      if (c === '\\' && i + 1 < line.length) out += line[++i];
      else if (c === q) q = '';
    } else if (c === '"' || c === "'") {
      out += fn(buf);
      buf = '';
      q = c;
      out += c;
    } else buf += c;
  }
  return out + fn(buf);
}

/** `if x: stmt`, `else: stmt`, `while c: stmt`, `for ...: stmt` on one line become a header line and an indented body line. */
function splitOneLineBlocks(lines: string[]): string[] {
  const res: string[] = [];
  for (const raw of lines) {
    const t = raw.trim();
    if (!/^(if|elif|else|while|for|def|except|finally|try)\b/.test(t) || t.startsWith('#')) { res.push(raw); continue; }
    let depth = 0;
    let q = '';
    let at = -1;
    for (let i = 0; i < t.length; i++) {
      const c = t[i];
      if (q) { if (c === '\\') i++; else if (c === q) q = ''; continue; }
      if (c === '"' || c === "'") q = c;
      else if (c === '#') break;
      else if (c === '(' || c === '[' || c === '{') depth++;
      else if (c === ')' || c === ']' || c === '}') depth--;
      else if (c === ':' && depth === 0) { at = i; break; }
    }
    const rest = at >= 0 ? t.slice(at + 1).trim() : '';
    if (at < 0 || !rest || rest.startsWith('#')) { res.push(raw); continue; }
    const ind = raw.length - raw.trimStart().length;
    res.push(' '.repeat(ind) + t.slice(0, at + 1));
    res.push(' '.repeat(ind + 4) + rest);
  }
  return res;
}

const mkList = (items: any[]): any[] => { Object.defineProperty(items, '__pylist', { value: true, enumerable: false }); return items; };
const isPyList = (v: unknown): v is any[] => Array.isArray(v) && (v as any).__pylist === true;
/** Longest MicroPython list the simulator keeps (a real board runs out of heap far earlier). */
const MAX_PY_LIST = 10000;
/** A member name that would reach JS machinery (inherited from Object.prototype or a prototype link) instead of a field the simulator models. */
const hostDenied = (obj: object, prop: string): boolean => (prop in Object.prototype || prop === 'prototype' || prop === '__proto__') && !Object.prototype.hasOwnProperty.call(obj, prop);
const MAX_PY_REPR = 2000;
const MAX_PY_REPR_NODES = 5000;


/** x.toFixed(p) for x >= 0 with Python's rounding: exact decimal value of the double, ties to even (JS rounds an exact tie up). */
function fixedHalfEven(x: number, p: number): string {
  const dv = new DataView(new ArrayBuffer(8));
  dv.setFloat64(0, x);
  const hi = dv.getUint32(0); const lo = dv.getUint32(4);
  const expBits = (hi >>> 20) & 0x7ff;
  let m = (BigInt(hi & 0xfffff) << 32n) | BigInt(lo);
  let e: number;
  if (expBits === 0) e = -1074; else { m |= 1n << 52n; e = expBits - 1075; }
  const scale = 10n ** BigInt(p);
  let n: bigint;
  if (e >= 0) n = (m << BigInt(e)) * scale;
  else {
    const num = m * scale; const den = 1n << BigInt(-e);
    n = num / den; const r2 = (num % den) * 2n;
    if (r2 > den || (r2 === den && (n & 1n) === 1n)) n += 1n;
  }
  let digits = n.toString();
  if (p === 0) return digits;
  digits = digits.padStart(p + 1, '0');
  return digits.slice(0, digits.length - p) + '.' + digits.slice(digits.length - p);
}

/** Python format-spec and %-format engine. Returns the text, or { err } when the spec or value is outside what is modelled (the caller raises a notice and uses a fallback). */
type FmtResult = string | { err: string };
const CAP: { err: string } = { err: `the result would be longer than ${MAX_PY_LIST} characters` };
function pyFormatField(v: any, specIn: string, conv: string): FmtResult {
  const num = (x: any): number | undefined => (typeof x === 'number' ? x : undefined);
  let value = v instanceof CChar ? String.fromCharCode(v.num()) : v;
  // A modelled native object (a module, a class) formats as the text MicroPython prints for it: f"{machine}" is
  // <module 'machine'> and before this it fell through every branch below and printed nothing. Only objects carrying
  // __mpyNativeRepr take this path: a Python class instance also carries __pyRepr, and its {p} has to keep using __str__
  // (mpyClass.test.ts caught that when this check was written against __pyRepr).
  let fromRepr = false;
  if (value && typeof value === 'object' && !isPyList(value)) { const nativeRepr = mpyNativeReprOf(value); if (nativeRepr !== undefined) { value = nativeRepr; fromRepr = true; } }
  if (conv === 'r' && !fromRepr) value = typeof value === 'string' ? `'${value}'` : value;
  if (typeof value === 'boolean') value = specIn === '' || conv === 'r' || conv === 's' ? (value ? 'True' : 'False') : Number(value); // a bool formats as its bare name with no spec (also !r), as the int 1 or 0 with one
  // A WLAN object is not a value this engine can format. !s took the String(value) fall-through and printed [object Object] with
  // nothing on the Sim bus; it shows the same repr pyRepr gives instead (reviewer B, block 1 on 3cf0cd75b).
  if (conv === 's' && typeof value !== 'string') value = value === undefined ? 'None' : (value as any).__mpyWlan !== undefined ? '<WLAN object>' : isPyList(value) ? pyRepr(value) : typeof value === 'boolean' ? (value ? 'True' : 'False') : typeof value === 'number' ? mpyNumText(value) : String(value);
  const m = /^(?:(.)?([<>=^]))?([+\- ])?(#)?(0)?(\d+)?([,_])?(?:\.(\d+))?([bdeEfFosxX%])?$/s.exec(specIn);
  if (!m) return { err: `the format spec ${JSON.stringify(specIn)} is not modelled` };
  const [, fill0, align0, sign = '-', alt, zero, widthS, group, precS, type] = m;
  const width = widthS ? Number(widthS) : 0;
  const prec = precS !== undefined ? Number(precS) : undefined;
  if (width > MAX_PY_LIST || (prec !== undefined && prec > 100)) return { err: `a width or precision above ${MAX_PY_LIST} (100 for the precision) is not modelled` };
  let body: string;
  let numeric = false;
  let neg = false;
  if (typeof value === 'string' || value === undefined || isPyList(value)) {
    const text = typeof value === 'string' ? value : value === undefined ? 'None' : pyRepr(value);
    if (type && type !== 's') return { err: `the format code ${type} needs a number (ValueError in MicroPython)` };
    if (sign !== '-' || alt || group || (zero && !align0 && false)) return { err: 'a sign, # or grouping with text is not allowed (ValueError in MicroPython)' };
    body = prec !== undefined ? text.slice(0, prec) : text;
  } else if (typeof value === 'number') {
    numeric = true;
    if (type === 's') return { err: 'the format code s needs text (ValueError in MicroPython)' };
    if (!Number.isFinite(value)) {
      // inf, -inf and nan with no type, f or e (lower case) and a plain sign and no zero padding; the other codes and flags are not modelled (CPython and MicroPython may differ there)
      if (!((type ?? '') === '' || type === 'f' || type === 'e') || sign !== '-' || zero || prec !== undefined && (type ?? '') === '' || group || alt) return { err: 'inf and nan with this format code or flag are not modelled' };
    }
    neg = value < 0 || Object.is(value, -0);
    const a = Math.abs(value);
    const intLike = Number.isInteger(value);
    const t = type ?? (intLike ? 'd' : '');
    const groupify = (digits: string): string => (group ? digits.replace(/\B(?=(\d{3})+(?!\d))/g, group) : digits);
    if (!Number.isFinite(value)) body = Number.isNaN(value) ? 'nan' : 'inf';
    else switch (t) {
      case 'd': {
        if (!intLike) return { err: 'the format code d needs an integer (ValueError in MicroPython)' };
        if (prec !== undefined) return { err: 'a precision with d is not allowed (ValueError in MicroPython)' };
        if (!Number.isSafeInteger(a)) return { err: 'an integer beyond 2**53 is not modelled' };
        body = groupify(String(a)); break;
      }
      case 'x': case 'X': case 'o': case 'b': {
        if (!intLike || !Number.isSafeInteger(a)) return { err: `the format code ${t} needs an integer within 2**53` };
        if (prec !== undefined || group) return { err: 'a precision or grouping with this code is not allowed' };
        const radix = t === 'o' ? 8 : t === 'b' ? 2 : 16;
        body = a.toString(radix); if (t === 'X') body = body.toUpperCase();
        if (alt) body = (t === 'o' ? '0o' : t === 'b' ? '0b' : t === 'X' ? '0X' : '0x') + body;
        break;
      }
      case 'f': case 'F': case '%': {
        const x = t === '%' ? a * 100 : a;
        if (x >= 1e21) return { err: 'a number this large with f is not modelled' };
        const fixed = fixedHalfEven(x, prec ?? 6);
        const [ip, fp] = fixed.split('.');
        body = groupify(ip) + (fp !== undefined ? '.' + fp : alt ? '.' : '') + (t === '%' ? '%' : '');
        break;
      }
      case 'e': case 'E': {
        if (group) return { err: 'grouping with e is not allowed' };
        const pe = prec ?? 6;
        const long = a.toExponential(Math.min(100, pe + 40));
        const lm = /^(\d)(?:\.(\d+))?e/.exec(long);
        const tail = lm ? (lm[2] ?? '').slice(pe) : '';
        if (/^50*$/.test(tail)) return { err: 'an exact tie in e formatting (round half to even) is not modelled' };
        body = a.toExponential(pe).replace(/e([+-])(\d)$/, 'e$10$2');
        if (t === 'E') body = body.toUpperCase();
        break;
      }
      default: {
        // no type on a non-integer: Python's repr. Only plain forms match between engines.
        if (prec !== undefined || group) return { err: 'a precision or grouping without a type on a float is not modelled' };
        if (a !== 0 && (a < 1e-4 || a >= 1e16)) return { err: 'a float this small or large prints in exponent form, which is not modelled' };
        body = String(a);
      }
    }
  } else {
    return { err: 'this value cannot be formatted here' };
  }
  const signStr = numeric ? (neg ? '-' : sign === '+' ? '+' : sign === ' ' ? ' ' : '') : '';
  let fill = fill0 ?? ' ';
  let align = align0 ?? (numeric ? '>' : '<');
  if (zero && !align0) { fill = '0'; align = '='; }
  const total = signStr.length + body.length;
  const padN = Math.max(0, width - total);
  const pad = fill.repeat(padN);
  if (signStr.length + body.length + padN > MAX_PY_LIST) return { err: `the result would be longer than ${MAX_PY_LIST} characters` };
  if (align === '<') return signStr + body + pad;
  if (align === '^') { const l = Math.floor(padN / 2); return fill.repeat(l) + signStr + body + fill.repeat(padN - l); }
  if (align === '=') { if (!numeric) return { err: 'the = alignment needs a number (ValueError in MicroPython)' }; return signStr + pad + body; }
  return pad + signStr + body;
}

/** str.format: positional {} and {0} fields with !r/!s and a spec. Returns text or { err }. */
function pyStrFormat(fmt: string, args: any[]): FmtResult {
  let out = '';
  let auto = 0;
  let manual = false;
  for (let i = 0; i < fmt.length; i++) {
    const c = fmt[i];
    if (c === '{') {
      if (fmt[i + 1] === '{') { if (out.length + 1 > MAX_PY_LIST) return CAP; out += '{'; i++; continue; }
      const close = fmt.indexOf('}', i);
      if (close < 0) return { err: "a '{' without a closing '}' (ValueError in MicroPython)" };
      const field = fmt.slice(i + 1, close);
      if (field.includes('{')) return { err: 'a nested {} field inside a format spec is not modelled' };
      const fm = /^(\d*)(?:!([rs]))?(?::(.*))?$/s.exec(field);
      if (!fm) return { err: `the format field {${field}} is not modelled (names, attributes and indexes are not supported)` };
      let idx: number;
      if (fm[1] === '') { if (manual) return { err: 'mixing {} and {0} fields (ValueError in MicroPython)' }; idx = auto++; }
      else { if (auto > 0) return { err: 'mixing {} and {0} fields (ValueError in MicroPython)' }; manual = true; idx = Number(fm[1]); }
      if (idx >= args.length) return { err: 'a format field has no matching argument (IndexError in MicroPython)' };
      const r = pyFormatField(args[idx], fm[3] ?? '', fm[2] ?? '');
      if (typeof r !== 'string') return r;
      if (out.length + r.length > MAX_PY_LIST) return CAP;
      out += r;
      i = close;
    } else if (c === '}') {
      if (fmt[i + 1] === '}') { if (out.length + 1 > MAX_PY_LIST) return CAP; out += '}'; i++; continue; }
      return { err: "a single '}' (ValueError in MicroPython)" };
    } else { if (out.length + 1 > MAX_PY_LIST) return CAP; out += c; }
  }
  return out;
}

/** "fmt" % args (args already a flat list: a tuple's items or the single operand). */
function pyPercentFormat(fmt: string, args: any[]): FmtResult {
  let out = '';
  let k = 0;
  for (let i = 0; i < fmt.length; i++) {
    const c = fmt[i];
    if (c !== '%') { if (out.length + 1 > MAX_PY_LIST) return CAP; out += c; continue; }
    const m = /^%([-+ 0#]*)(\d+)?(?:\.(\d+))?([diouxXeEfFgGcrsa%])/.exec(fmt.slice(i));
    if (!m) return { err: 'a % format code is not modelled (or is incomplete: ValueError in MicroPython)' };
    i += m[0].length - 1;
    const [, flags, w, p, t] = m;
    if (t === '%') { if (out.length + 1 > MAX_PY_LIST) return CAP; out += '%'; continue; }
    if (k >= args.length) return { err: 'not enough arguments for the % format (TypeError in MicroPython)' };
    const v = args[k++];
    let spec = '';
    if (flags.includes('-')) spec += '<';
    if (flags.includes('+')) spec += '+'; else if (flags.includes(' ')) spec += ' ';
    if (flags.includes('#')) spec += '#';
    if (flags.includes('0') && !flags.includes('-')) spec += '0';
    spec += (w ?? '') + (p !== undefined ? '.' + p : '');
    let r: FmtResult;
    if (t === 's' || t === 'r' || t === 'a') {
      if (t !== 's') return { err: 'the %r and %a codes are not modelled' };
      const nativeRepr = mpyNativeReprOf(v);
      const text = nativeRepr !== undefined ? nativeRepr : typeof v === 'string' ? v : v instanceof CChar ? String.fromCharCode(v.num()) : v === undefined ? 'None' : isPyList(v) ? pyRepr(v) : typeof v === 'boolean' ? (v ? 'True' : 'False') : typeof v === 'number' ? String(v) : undefined;
      if (text === undefined) return { err: 'this value cannot be formatted with %s here' };
      if (typeof v === 'number' && !Number.isInteger(v) && (Math.abs(v) < 1e-4 || Math.abs(v) >= 1e16)) return { err: 'a float this small or large prints in exponent form, which is not modelled' };
      r = pyFormatField(text, (flags.includes('-') ? '<' : '>') + (w ?? '') + (p !== undefined ? '.' + p : ''), '');
    } else if (t === 'c') {
      const ch = typeof v === 'number' || typeof v === 'boolean' ? String.fromCharCode(Number(v)) : typeof v === 'string' && v.length === 1 ? v : v instanceof CChar ? String.fromCharCode(v.num()) : undefined;
      if (ch === undefined) return { err: 'the %c code needs a number or one character (TypeError in MicroPython)' };
      r = pyFormatField(ch, (flags.includes('-') ? '<' : '>') + (w ?? ''), '');
    } else {
      const vn = typeof v === 'boolean' ? Number(v) : v; // %d of True is 1
      if (typeof vn !== 'number') return { err: `the %${t} code needs a number (TypeError in MicroPython)` };
      const code = t === 'i' || t === 'u' ? 'd' : t === 'g' || t === 'G' ? '' : t;
      if (t === 'g' || t === 'G') return { err: 'the %g code is not modelled' };
      if ((code === 'd') && !Number.isInteger(vn)) { r = pyFormatField(Math.trunc(vn), spec + 'd', ''); }
      else r = pyFormatField(vn, spec + code, '');
    }
    if (typeof r !== 'string') return r;
    if (out.length + r.length > MAX_PY_LIST) return CAP;
    out += r;
  }
  if (k < args.length) return { err: 'not all arguments were used by the % format (TypeError in MicroPython)' };
  return out;
}

/**
 * MicroPython's repr of a finite float (py/formatfloat.c mp_format_float with fmt 'g' and prec MP_FLOAT_REPR_PREC, read at v1.30.0-preview):
 * the shortest round-trip digits, in fixed form while the decimal exponent of the leading digit is -4..15, otherwise in exponent form with an
 * explicit sign and at least two exponent digits. So 1e-05 and 1.5e-07, not 0.00001 and 1.5e-7; 1e+20, not 100000000000000000000; and 1e+100
 * for the three-digit case. JS gives the same shortest digits, so only the placement and the exponent text are rebuilt here.
 * A float also carries a trailing ".0" whenever the text comes out fixed form with no fractional digits (3.0, 1000000000000000.0), which
 * MicroPython adds in mp_print_float after formatting (py/mpprint.c:385, flag PF_FLAG_ALWAYS_DECIMAL set by float_print in py/objfloat.c:113),
 * and never in exponent form (1e+20). Negative zero keeps its sign, as the board prints -0.0.
 */
const mpyFloatText = (n: number): string => {
  const neg = n < 0 || Object.is(n, -0);
  const s = String(Math.abs(n));
  const em = /^(\d)(?:\.(\d+))?e([+-])(\d+)$/.exec(s);
  let digits: string;
  let e: number;
  if (em) {
    digits = em[1] + (em[2] ?? '');
    e = Number(em[4]) * (em[3] === '-' ? -1 : 1);
  } else {
    const [ip, fp = ''] = s.split('.');
    if (ip !== '0') { digits = ip + fp; e = ip.length - 1; }
    else { const i = fp.search(/[1-9]/); digits = fp.slice(i); e = -(i + 1); }
  }
  digits = digits.replace(/0+$/, '') || '0';
  let body: string;
  if (e >= -4 && e <= 15) {
    if (e >= 0) body = digits.length <= e + 1 ? digits + '0'.repeat(e + 1 - digits.length) : digits.slice(0, e + 1) + '.' + digits.slice(e + 1);
    else body = '0.' + '0'.repeat(-e - 1) + digits;
  } else {
    body = (digits.length > 1 ? `${digits[0]}.${digits.slice(1)}` : digits) + 'e' + (e < 0 ? '-' : '+') + String(Math.abs(e)).padStart(2, '0');
  }
  // The ".0" is appended after formatting and only when the text has no '.' and no 'e' (py/mpprint.c:385 at v1.30.0-preview); inf and nan
  // never reach here because mpyNumText spells them first, which is the third test in that C condition.
  if (!body.includes('.') && !body.includes('e')) body += '.0';
  return (neg ? '-' : '') + body;
};

/** MicroPython spells a non-finite float inf, -inf and nan (JS: Infinity, -Infinity, NaN), and a finite float as its repr (mpyFloatText). Every number-to-text path for MicroPython goes through this. */
const mpyNumText = (n: number, isFloat = false): string => (Number.isNaN(n) ? 'nan' : n === Infinity ? 'inf' : n === -Infinity ? '-inf' : isFloat || !Number.isInteger(n) ? mpyFloatText(n) : String(n));
/** python3's repr of a text: single quotes unless the text holds a single quote and no double quote, with a backslash
 * before the quote character, a backslash, a newline, a carriage return, a tab, and every code point python3's
 * str.isprintable() calls unprintable - the C and Z categories (Cc, Cf, Cs, Co, Cn, Zl, Zp, Zs) except the plain space.
 * \xNN below 0x100, \uNNNN below 0x10000, \UNNNNNNNN above; printable text is left as it is, which is what python3 does
 * for printable non-ASCII. Node's unicode tables and python3 3.10's can disagree for a code point assigned after 3.10,
 * so the tests pin only code points where the two agree. */
const pyStrRepr = (s: string): string => {
  const q = s.includes("'") && !s.includes('"') ? '"' : "'";
  const unprintable = /[\p{C}\p{Z}]/u;
  let out = '';
  for (const ch of s) {
    const c = ch.codePointAt(0)!;
    if (ch === '\\') out += '\\\\';
    else if (ch === q) out += '\\' + q;
    else if (ch === '\n') out += '\\n';
    else if (ch === '\r') out += '\\r';
    else if (ch === '\t') out += '\\t';
    else if (c !== 0x20 && unprintable.test(ch)) out += c < 0x100 ? '\\x' + c.toString(16).padStart(2, '0') : c < 0x10000 ? '\\u' + c.toString(16).padStart(4, '0') : '\\U' + c.toString(16).padStart(8, '0');
    else out += ch;
  }
  return q + out + q;
};
// What MicroPython prints for a modelled native object (a module, a class) is held here rather than on the object: an own
// property would let `print(machine.__pyRepr)` read a JavaScript function body onto the console with nothing on the Sim bus,
// where develop said the member was not modelled and returned 0 (reviewer B, block 1 on 52c22917b). A WeakMap leaves no
// member to read, so the member path answers exactly what it answers for any other name the object does not carry.
const MPY_NATIVE_REPR = new WeakMap<object, () => string>();
const mpyNativeReprOf = (v: any): string | undefined => (v && typeof v === 'object' ? MPY_NATIVE_REPR.get(v)?.() : undefined);
const mpyNativeReprSet = <T extends object>(v: T, text: string): T => { MPY_NATIVE_REPR.set(v, () => text); return v; };
/** A repr computed when it is printed, not when the object was made: a pad's printed fields change with every call. */
const mpyNativeReprLiveSet = <T extends object>(v: T, fn: () => string): T => { MPY_NATIVE_REPR.set(v, fn); return v; };
const pyRepr = (v: any, depth = 0, seen: any[] = [], budget = { n: 0 }): string => {
  if (typeof v === 'string') return pyStrRepr(v);
  const nativeRepr = mpyNativeReprOf(v);
  if (nativeRepr !== undefined) return nativeRepr;
  if (v && typeof v === 'object' && typeof (v as any).__pyRepr === 'function') return (v as any).__pyRepr();
  // A WLAN object is the simulator's own shape, not a python object with a __repr__: it shows as such rather than [object Object]
  if (v && typeof v === 'object' && (v as any).__mpyWlan !== undefined) return '<WLAN object>';
  if (isPyList(v)) {
    if (seen.includes(v)) return '[...]';
    if (depth >= 8 || ++budget.n > MAX_PY_REPR_NODES) return '[...]';
    seen.push(v);
    let out = '[';
    for (let i = 0; i < v.length; i++) {
      if (i) out += ', ';
      out += pyRepr(v[i], depth + 1, seen, budget);
      if (out.length > MAX_PY_REPR) { out = out.slice(0, MAX_PY_REPR) + '...'; break; }
    }
    seen.pop();
    return out + ']';
  }
  return v === undefined ? 'None' : v instanceof CChar ? pyStrRepr(String(v)) : typeof v === 'boolean' ? (v ? 'True' : 'False') : typeof v === 'number' ? mpyNumText(v) : String(v);
};

/** Every form python3's grammar allows for a float literal: digits with a point, an exponent, either with a sign or
 *  underscores. A whole-number literal (`2`, `1_000`) is not one, and neither is a name or an expression. */
const REPEAT_FLOAT_LITERAL = /^(?:(?:\d+\.\d*|\.\d+)(?:[eE][+-]?\d+)?|\d+[eE][+-]?\d+)$/;

/** Strip balanced outer parentheses and a leading sign, then underscores, so `(-2_5.0e1)` reads as a literal. */
function unwrapCountText(expr: string): string {
  let t = expr.trim();
  for (;;) {
    if (t.startsWith('(') && t.endsWith(')')) {
      const inner = t.slice(1, -1);
      let depth = 0;
      let balanced = true;
      for (const c of inner) {
        if ('([{'.includes(c)) depth++;
        else if (')]}'.includes(c)) { depth--; if (depth < 0) { balanced = false; break; } }
      }
      if (balanced && depth === 0) { t = inner.trim(); continue; }
    }
    break;
  }
  if (t.startsWith('+') || t.startsWith('-')) t = t.slice(1).trim();
  return t.replace(/_/g, '');
}

/** True when a repeat count is a float literal, in any form python3 accepts. */
export function isFloatLiteralCount(expr: string): boolean {
  return REPEAT_FLOAT_LITERAL.test(unwrapCountText(expr));
}

/** A list repeat as the rewrite leaves it: the body may hold one level of parentheses (`[f()]` is `__list(f())`), and the
 *  count may be any expression text python3 accepts there. This one pattern decides what counts as a repeat, and the refusal
 *  below asks it rather than testing the line's shape separately - two patterns disagreeing is how `[f()] * 1e2` came to
 *  repeat a hundred times while the note that would have warned about it was suppressed by the other pattern's opinion.
 *
 *  The boundary is the body's parentheses, not the list's nesting: `[[1]] * 2.5` is fine, because the rewrite sees
 *  `__list(__list(1))` and the body is one parenthesised group. A body whose parentheses nest two deep once the list is
 *  rewritten (`[((1))] * 2.5`, `[[[1]]] * 2.5`, `[(f())] * 2.5`) does not match, so the rewrite does not fire and the line
 *  falls to repeatList, which refuses with the same sentence - but the float literal is still in the emitted expression, so
 *  the print is formatted as a float and shows 0.0 where the sentence promises 0. That is a recorded limit, not a reason to
 *  widen the pattern: widening it turns a pattern into a parser, and the path is a program error either way (python3 raises
 *  TypeError and prints nothing). The case in mpyListRepeatCount.test.ts pins the 0.0. */
const REPEAT_CALL = /__list\(((?:[^()]|\([^()]*\))*)\)\s*\*\s*([+-]?(?:\((?:[^()]|\([^()]*\))*\)|[0-9A-Za-z_.]+(?:\([^()]*\))?(?:\[[^\[\]]*\])?))(?![0-9A-Za-z_(.])/g;

/** The count text of the first repeat on this line that is a float literal, or null. The rewrite and the exponent-form note
 *  both ask this question, so a line the rewrite does not refuse keeps its note and a line it refuses loses it. */
function floatLiteralRepeatCount(text: string): string | null {
  REPEAT_CALL.lastIndex = 0;
  let m: RegExpExecArray | null;
  while ((m = REPEAT_CALL.exec(text))) {
    const raw = m[2].trim();
    // `[1] * [2]` is two __list calls by now; the right-hand one is not a count
    if (/^__list(re[pc])?\(/.test(raw)) continue;
    if (isFloatLiteralCount(raw)) return raw;
  }
  return null;
}

/** Rewrite list literals [a, b] to __list(a, b) (index brackets stay), outside strings. A slice inside an index is flagged. */
function rewriteLists(line: string): { text: string; slice: boolean } {
  let out = '';
  let q = '';
  let slice = false;
  const stack: string[] = [];
  let prev = '';
  for (let i = 0; i < line.length; i++) {
    const c = line[i];
    if (q) { out += c; if (c === '\\' && i + 1 < line.length) out += line[++i]; else if (c === q) q = ''; continue; }
    if (c === '"' || c === "'") { q = c; out += c; prev = c; continue; }
    if (c === '[') {
      const kw = /\b(return|in|and|or|not|is|if|elif|while|else|yield|assert|lambda)\s*$/.test(out); // a keyword before [ means a list display, not an index
      if (!kw && (/[\w\])]/.test(prev) || prev === '"' || prev === "'")) { stack.push('i'); out += '['; } else { stack.push('l'); out += '__list('; }
    } else if (c === ']') {
      const k = stack.pop();
      out += k === 'l' ? ')' : ']';
    } else if (c === ':' && stack[stack.length - 1] === 'i') { slice = true; out += c; }
    else out += c;
    if (c !== ' ') prev = c;
  }
  return { text: out, slice };
}

/** Rewrite a tuple literal to __tuple(...): a parenthesised group whose own top level holds a comma, an empty group, and the
 *  trailing comma that makes a one-item tuple. A call's argument list, a subscript, a group with no comma, a for loop's
 *  `in (...)` and anything left of an `=` that already holds a comma or a group (unpacking) are left as they are, so those
 *  forms keep the loud note they had. Outside strings. */
/** Guard mutations: every guard in the tuple rewrite can be switched off by name, so the case that holds it can be shown to
 *  fail when it is gone. Nothing sets this in a run; only a test does, and it clears it again. */
export const GUARD_MUTATIONS = ['tuple-for-line', 'tuple-unpacking-target', 'tuple-call-arg', 'tuple-colon',
  'tuple-group-comma', 'tuple-empty-group', 'tuple-bare-comma', 'tuple-lambda-wrap', 'tuple-note',
  'for-header-tuple'] as const;
let disabledGuards: ReadonlySet<string> = new Set();
/** Switch guard mutations on or off by name; a test uses this to show its pin bites. */
export function setGuardMutations(names: readonly string[]): void { disabledGuards = new Set(names); }
const guardOn = (n: string): boolean => !disabledGuards.has(n);

/** Mask the text inside string literals, so a comma or a colon in a string is not read as syntax. */
function tupleMask(t: string): string {
  let o = '';
  for (let k = 0, q = ''; k < t.length; k++) {
    const c = t[k];
    if (q) { o += '\u0001'; if (c === '\\' && k + 1 < t.length) { o += '\u0001'; k++; } else if (c === q) q = ''; }
    else if (c === '"' || c === "'") { q = c; o += '\u0001'; }
    else o += c;
  }
  return o;
}
/** The index of the first top-level `,` (or -1). */
function tupleTopComma(t: string): number {
  const m = tupleMask(t);
  for (let k = 0, d = 0; k < m.length; k++) { const c = m[k]; if ('([{'.includes(c)) d++; else if (')]}'.includes(c)) d--; else if (c === ',' && d === 0) return k; }
  return -1;
}
/** The index of the first top-level `:` (or -1). */
function tupleTopColon(t: string): number {
  const m = tupleMask(t);
  for (let k = 0, d = 0; k < m.length; k++) { const c = m[k]; if ('([{'.includes(c)) d++; else if (')]}'.includes(c)) d--; else if (c === ':' && d === 0) return k; }
  return -1;
}
/** True when this text is a lambda and nothing else: it starts with `lambda` (or holds a top-level colon with no top-level
 *  comma before it) and its body holds no top-level comma. A tuple that merely CONTAINS a lambda is not this: `1, lambda a,
 *  b: a` has a comma before its colon and `lambda: 1, 2` has one after it, and both keep the loud tuple note. */
function tupleIsLambdaOnly(t: string): boolean {
  const tt = t.trim();
  const starts = /^lambda\b/.test(tt);
  const colon = tupleTopColon(tt);
  if (!starts && (colon < 0 || tupleTopComma(tt.slice(0, colon)) >= 0)) return false;
  if (colon < 0) return starts;
  return tupleTopComma(tt.slice(colon + 1)) < 0;
}

/** Rewrite a tuple literal to __tuple(...): a parenthesised group whose own top level holds a comma, an empty group, and the
 *  trailing comma that makes a one-item tuple. A call's argument list, a subscript, a group with no comma, a for loop's
 *  `in (...)` and anything left of an `=` that already holds a comma or a group (unpacking) are left as they are, so those
 *  forms keep the loud note they had. A lambda is never a tuple: neither its parameter comma nor a group holding it. */
export function rewriteTuples(line: string): string {
  const hasGroup = line.includes('(');
  const mask = tupleMask;
  // a word before `(` that is a keyword opens a group, not a call; every other word (a function, __list, __tuple) opens a call
  const KEYWORDS = /^(in|not|and|or|is|return|if|elif|while|assert|else|yield|lambda|for|del)$/;
  const conv = (src: string): string => {
    const m = mask(src);
    let out = '';
    let i = 0;
    while (i < src.length) {
      if (m[i] !== '(') { out += src[i]; i++; continue; }
      let d = 0, j = i;
      for (; j < src.length; j++) { if (m[j] === '(') d++; else if (m[j] === ')' && --d === 0) break; }
      if (j >= src.length) { out += src.slice(i); break; }
      const inner = src.slice(i + 1, j);
      const comma = tupleTopComma(inner) >= 0;
      const before = out.replace(/\s+$/, '');
      const wm = /([A-Za-z_]\w*)$/.exec(before);
      const afterValue = guardOn('tuple-call-arg') && /[\w\])"']$/.test(before) && !KEYWORDS.test(wm ? wm[1] : '');
      // a group holding a lambda, or another top-level colon, is not a tuple this can wrap: `(lambda a, b: a * b)(2, 5)`
      const colon = guardOn('tuple-colon') && tupleTopColon(inner) >= 0;
      // a group starting with `lambda` also holds a top-level colon, so the colon guard covers it: measured by switching each
      // guard off on its own, the lambda-prefix guard changed nothing and is not a guard. The trailing comma needs no strip
      // either: the C parser takes `__tuple(1,)` (switching the strip off changed no case), so there is no strip here.
      const body = conv(inner).trim();
      const isTuple = (guardOn('tuple-group-comma') ? comma : true) || (guardOn('tuple-empty-group') && inner.trim() === '');
      out += !afterValue && !colon && isTuple ? `__tuple(${body})` : '(' + conv(inner) + ')';
      i = j + 1;
    }
    return out;
  };
  const lm = mask(line);
  if (guardOn('tuple-for-line') && /^\s*for\b/.test(line)) return line; // a for loop over a tuple stays loud, as the ledger says
  let d = 0;
  for (let k = 0; k < lm.length; k++) {
    const c = lm[k];
    if ('([{'.includes(c)) d++;
    else if (')]}'.includes(c)) d--;
    else if (c === '=' && d === 0 && lm[k + 1] !== '=' && !'=!<>+-*/%&|^'.includes(lm[k - 1] || '')) {
      // an unpacking target (`a, b = ...`, `(a, b) = ...`) is not a value: leave the line alone so it keeps its note
      if (guardOn('tuple-unpacking-target') && /[(),]/.test(mask(line.slice(0, k)))) return line;
      break;
    }
  }
  const out = hasGroup ? conv(line) : line;
  // a bare top-level comma on the right of a single-name assignment or after return is a tuple too (`t = 1, 2`,
  // `return a, b`). An unpacking target is left alone above, so `a, b = 1, 2` keeps the path it already has. A lambda is
  // not a tuple: `add = lambda a, b: a + b` and `return lambda a, b: a` stay as they are, and a tuple that contains a lambda
  // (`return 1, lambda a, b: a`) is not wrapped either, because its commas cannot be told apart once it is a call's arguments.
  // That line keeps the loud tuple note instead, which is what the note block below decides.
  // the lambda exclusion is its own guard: with it switched off, `return 1, lambda a, b: a` is wrapped and the line goes quiet,
  // which is the direction that must never happen and is exactly what this guard's mutation shows
  // a top-level colon means a lambda (or something else this cannot wrap), and that test alone excludes every lambda, so the
  // guard below carries the whole exclusion: tuple-lambda-wrap holds the bare-comma forms (`return 1, lambda a, b: a`,
  // `x = 1, lambda a, b: a`) loud, and switching it off wraps them and makes them quiet
  const canWrap = (t: string): boolean => guardOn('tuple-bare-comma') && tupleTopComma(t) >= 0
    && (!guardOn('tuple-lambda-wrap') || tupleTopColon(t) < 0);
  const rm = /^(\s*return\s+)(.*)$/.exec(out);
  if (rm && canWrap(rm[2])) return `${rm[1]}__tuple(${rm[2].trim()})`;
  const am = /^(\s*[A-Za-z_]\w*\s*=(?!=)\s*)(.*)$/.exec(out);
  if (am && canWrap(am[2])) return `${am[1]}__tuple(${am[2].trim()})`;
  return out;
}

function unterminatedString(l: string): boolean {
  let q = '';
  for (let i = 0; i < l.length; i++) { const c = l[i]; if (q) { if (c === '\\') i++; else if (c === q) q = ''; } else if (c === '"' || c === "'") q = c; }
  return q !== '';
}

/** `//` and `**` (and the compound forms //=, **=, /=, %=) become operators the parser knows: @ is floor division, $ is power, so C comments and pointer syntax never see them. */
function rewritePyOps(t: string): string {
  if (!/\/\/|\*\*|\/=|%=/.test(t) || t.startsWith('#')) return t;
  const strs: string[] = [];
  let m = '';
  for (let i = 0, q = ''; i < t.length; i++) {
    const c = t[i];
    if (q) { strs[strs.length - 1] += c; if (c === '\\' && i + 1 < t.length) strs[strs.length - 1] += t[++i]; else if (c === q) { q = ''; m += '\u0001' + (strs.length - 1) + '\u0001'; } continue; }
    if (c === '"' || c === "'") { q = c; strs.push(c); continue; }
    m += c;
  }
  if (/["']/.test(m)) return t; // an unterminated string: leave it to the parser
  const cm = /^([^=\s][^=]*?)\s*(\*\*|\/\/|\/|%)=\s*(.+)$/.exec(m);
  if (cm && !/^\s*(if|elif|while|for|def|return|print|assert)\b/.test(cm[1])) {
    const op = cm[2] === '**' ? '$' : cm[2] === '//' ? '@' : cm[2];
    m = `${cm[1].trim()} = ${cm[1].trim()} ${op} (${cm[3]})`;
  }
  m = m.replace(/(?<=[\w)\]\u0001])\s*\*\*\s*(?=[\w(\-+.\u0001])/g, ' $ ').replace(/(?<=[\w)\]\u0001])\s*\/\/\s*(?=[\w(\-+.\u0001])/g, ' @ ');
  return m.replace(/\u0001(\d+)\u0001/g, (_x, k) => strs[Number(k)]);
}


/** Index just past the string literal that starts at i (a ' or " quote), or -1 when it is not closed on this line. Triple quotes are not handled (-1). */
function strLitEnd(t: string, i: number): number {
  const q = t[i];
  if (t.startsWith(q + q + q, i)) return -1;
  for (let k = i + 1; k < t.length; k++) {
    if (t[k] === '\\') { k++; continue; }
    if (t[k] === q) return k + 1;
  }
  return -1;
}

/** Split on top-level commas (outside strings and brackets). Returns undefined when a string or bracket is unbalanced. */
function splitTopLevel(t: string): string[] | undefined {
  const parts: string[] = [];
  let depth = 0;
  let start = 0;
  for (let i = 0; i < t.length; i++) {
    const c = t[i];
    if (c === '"' || c === "'") { const e = strLitEnd(t, i); if (e < 0) return undefined; i = e - 1; continue; }
    if ('([{'.includes(c)) depth++;
    else if (')]}'.includes(c)) { depth--; if (depth < 0) return undefined; }
    else if (c === ',' && depth === 0) { parts.push(t.slice(start, i)); start = i + 1; }
  }
  if (depth !== 0) return undefined;
  parts.push(t.slice(start));
  return parts;
}

/** Index of the bracket that closes the one at i, or -1. */
function matchClose(t: string, i: number): number {
  let depth = 0;
  for (let k = i; k < t.length; k++) {
    const c = t[k];
    if (c === '"' || c === "'") { const e = strLitEnd(t, k); if (e < 0) return -1; k = e - 1; continue; }
    if ('([{'.includes(c)) depth++;
    else if (')]}'.includes(c)) { depth--; if (depth === 0) return k; }
  }
  return -1;
}

/** Strings masked as \u0001N\u0001 so an operator scan never reads text inside one; `restore` puts them back. */
function maskStrings(t: string): { m: string; restore: (x: string) => string } {
  const strs: string[] = [];
  let m = '';
  for (let i = 0; i < t.length; i++) {
    const c = t[i];
    if (c === '"' || c === "'") { const e = strLitEnd(t, i); if (e > 0) { strs.push(t.slice(i, e)); m += '\u0001' + (strs.length - 1) + '\u0001'; i = e - 1; continue; } }
    m += c;
  }
  return { m, restore: (x) => x.replace(/\u0001(\d+)\u0001/g, (_a, k) => strs[Number(k)]) };
}

/**
 * MicroPython `not` and chained comparisons, on a line whose `and`/`or` are already `&&`/`||` and whose `not` is the marker \u0002.
 * `not E` takes everything up to the next `&&`, `||`, `,`, `?`, `:`, `;` or closing bracket (a comparison binds tighter than `not`), so
 * `not 1 == 2` is `!(1 == 2)`. `a < b < c` becomes `(a < b) && (b < c)` unless a middle operand holds a call (it would run twice).
 */
/** Set by rewriteNotAndChains when a chain was left alone because a middle operand calls something that must not run twice (the caller names it loudly). */
let pyChainCallSkipped = false;
function rewriteNotAndChains(line: string): string {
  if (!line.includes('\u0002') && !line.includes('__in') && !/(==|!=|<=|>=|<|>)[\s\S]*?(==|!=|<=|>=|<|>)/.test(line)) return line;
  const { m, restore } = maskStrings(line);
  const groups: string[] = [];
  const cmpOps = (t: string): Array<{ at: number; len: number }> => {
    const r: Array<{ at: number; len: number }> = [];
    for (let i = 0; i < t.length; i++) {
      const c = t[i], n = t[i + 1];
      if (c === '\u0004' || c === '\u0005') { r.push({ at: i, len: 1 }); continue; } // `in` / `not in` (see expandIn)
      if ((c === '=' || c === '!') && n === '=' && t[i + 2] === '=') { r.push({ at: i, len: 3 }); i += 2; }
      else if ((c === '=' || c === '!') && n === '=') { r.push({ at: i, len: 2 }); i++; }
      else if (c === '<' || c === '>') { if (n === c) { i += t[i + 2] === '=' ? 2 : 1; continue; } if (n === '=') { r.push({ at: i, len: 2 }); i++; } else r.push({ at: i, len: 1 }); }
    }
    return r;
  };
  const segment = (t: string): string => {
    const pre = /^\s*(?:(?:if|elif|while|return|assert)\s+|[A-Za-z_][\w.]*(?:\u0003\d+\u0003)*(?:\s*,\s*[A-Za-z_][\w.]*)*\s*(?:[-+*/%&|^@$]|<<|>>)?=(?!=)\s*)?/.exec(t)![0];
    let rest = t.slice(pre.length);
    const nm = /^\u0002\s*/.exec(rest);
    if (nm) return pre + '!(' + segment(rest.slice(nm[0].length)) + ')';
    // `a in b` / `a not in b` arrive as __in(a, b) / !__in(a, b): in a chain they are comparison operators again
    const expandIn = (x: string): string => x.replace(/(!?)__in\u0003(\d+)\u0003/g, (all, neg, g) => {
      const inner = groups[Number(g)].slice(1, -1);
      const parts = groups[Number(g)].startsWith('(') ? splitTopLevel(inner) : undefined;
      return parts && parts.length === 2 ? ` ${parts[0].trim()} ${neg ? '\u0005' : '\u0004'} ${parts[1].trim()} ` : all;
    });
    const rest0 = rest;
    // a chain through `in` (`a in b in c`): the first link is already __in(a, b), expanded above; a further `in` / `not in` is a comparison operator too
    let expanded = rest.includes('__in') ? expandIn(rest) : rest;
    if (expanded.includes('\u0004') || expanded.includes('\u0005')) expanded = expanded.replace(/(?<![\w.])\u0002\s*in(?![\w.])/g, '\u0005').replace(/(?<![\w.])in(?![\w.])/g, '\u0004');
    if (cmpOps(expanded).length >= 2) rest = expanded;
    const ops = cmpOps(rest);
    if (ops.length >= 2) {
      const opnd: string[] = [];
      let from = 0;
      for (const o of ops) { opnd.push(rest.slice(from, o.at).trim()); from = o.at + o.len; }
      opnd.push(rest.slice(from).trim());
      // a call in a middle operand would run twice; a call to a side-effect-free builtin is safe to repeat
      const PURE = /(?<![\w.])(len|abs|min|max|int|float|chr|bool|round|sum|str|hex|bin)$/;
      const isCall = (x: string): boolean => [...x.matchAll(/([\w\u0003]*)\u0003(\d+)\u0003/g)].some((g) => /[\w\u0003]$/.test(g[1] ?? '') ? groups[Number(g[2])].startsWith('(') && !PURE.test(g[1]) : false);
      if (opnd.slice(1, -1).some(isCall)) pyChainCallSkipped = true;
      if (!opnd.slice(1, -1).some(isCall)) {
        const parts = ops.map((o, k) => { const sy = rest[o.at]; return sy === '\u0004' ? `__in(${opnd[k]}, ${opnd[k + 1]})` : sy === '\u0005' ? `!__in(${opnd[k]}, ${opnd[k + 1]})` : `(${opnd[k]} ${rest.slice(o.at, o.at + o.len)} ${opnd[k + 1]})`; });
        return pre + parts.join(' && ');
      }
    }
    return pre + rest0.replace(/\u0002\s*/g, '!');
  };
  const proc = (t: string): string => {
    let top = '';
    for (let i = 0; i < t.length; i++) {
      const c = t[i];
      if ('([{'.includes(c)) {
        const e = matchClose(t, i);
        if (e < 0) return t;
        groups.push(c + proc(t.slice(i + 1, e)) + t[e]);
        top += '\u0003' + (groups.length - 1) + '\u0003';
        i = e;
      } else top += c;
    }
    let res = top.split(/(&&|\|\||,|\?|:|;)/).map((x, k) => (k % 2 ? x : segment(x))).join('');
    for (let k = 0; k < 3 && /\u0003\d+\u0003/.test(res); k++) res = res.replace(/\u0003(\d+)\u0003/g, (_a, g) => groups[Number(g)]);
    return res;
  };
  return restore(proc(m));
}

/** 'a' 'b' and f'{x}' f'{y}' (implicit concatenation, also mixed): one literal. Plain parts get their braces doubled when an f part is present. A prefix other than f (r, b, u) is left alone. */
function mergeAdjacentStrings(line: string): string {
  let out = '';
  for (let i = 0; i < line.length; i++) {
    const c = line[i];
    if (c !== '"' && c !== "'") { out += c; continue; }
    const isF0 = /[fF]$/.test(out) && !/\w$/.test(out.slice(0, -1));
    const prefixed = /[\w]$/.test(out) && !isF0;
    const e0 = strLitEnd(line, i);
    if (e0 < 0 || prefixed) { out += e0 < 0 ? line.slice(i) : line.slice(i, e0); if (e0 < 0) break; i = e0 - 1; continue; }
    const parts: Array<{ body: string; f: boolean }> = [{ body: line.slice(i + 1, e0 - 1), f: isF0 }];
    let e = e0;
    for (;;) {
      let j = e; while (line[j] === ' ' || line[j] === '\t') j++;
      let f = false; let q = j;
      if (/[fF]/.test(line[j] ?? '') && (line[j + 1] === '"' || line[j + 1] === "'")) { f = true; q = j + 1; }
      if (line[q] !== '"' && line[q] !== "'") break;
      const e2 = strLitEnd(line, q);
      if (e2 < 0) break;
      parts.push({ body: line.slice(q + 1, e2 - 1), f });
      e = e2;
    }
    if (parts.length === 1) { out += line.slice(i, e0); i = e0 - 1; continue; }
    const anyF = parts.some((p) => p.f);
    const body = parts.map((p) => (anyF && !p.f ? p.body.replace(/[{}]/g, (m) => m + m) : p.body).replace(/(\\.)|"/g, (m, esc) => (esc ? m : '\\"'))).join('');
    if (isF0) out = out.slice(0, -1);
    out += (anyF ? 'f' : '') + '"' + body + '"';
    i = e - 1;
  }
  return out;
}

/** Text literal contents blanked, so a word or digit inside a string is never read as code. */
function maskText(p: string): string {
  let out = '';
  for (let i = 0; i < p.length; i++) {
    const c = p[i];
    if (c === '"' || c === "'") { const e = strLitEnd(p, i); if (e < 0) { out += p.slice(i); break; } out += c + ' '.repeat(Math.max(0, e - i - 2)) + c; i = e - 1; continue; }
    out += c;
  }
  return out;
}

/** The simulator keeps no int/float types. An expression is visibly a float when it has a float literal (dot or exponent), float(), math., or a / division, outside text and outside int(...), len(...), ord(...) and one-argument round(...), which always give an integer. */
/** The text with its strings masked and the arguments of int(...), len(...), ord(...) and one-argument round(...) blanked (those always give an int). */
function maskIntCalls(p0: string): string {
  let p = maskText(p0);
  for (let guard = 0; guard < 50; guard++) {
    const m = /\b(int|len|ord|round)\s*\(/.exec(p);
    if (!m) break;
    const open = m.index + m[0].length - 1;
    const close = matchClose(p, open);
    if (close < 0) break;
    const inner = p.slice(open + 1, close);
    const keep = m[1] === 'round' && (splitTopLevel(inner)?.length ?? 2) !== 1; // round(x, n) can stay a float
    p = p.slice(0, m.index) + (keep ? 'rnd_' : '_i_') + (keep ? '(' + inner + ')' : '(' + ' '.repeat(inner.length) + ')') + p.slice(close + 1);
  }
  return p;
}

/** The names an import statement binds: `import a, b as c` -> a, c (a dotted import binds its top name); `from m import x, y as z` -> x, z; `from m import *` -> ['*']. */
function pyImportNames(line: string): string[] {
  const s = line.trim();
  if (/^from\s+\S+\s+import\s+\*/.test(s)) return ['*'];
  const out: string[] = [];
  const from = /^from\s+\S+\s+import\s+(.+)$/.exec(s);
  const list = from ? from[1] : (/^import\s+(.+)$/.exec(s)?.[1] ?? '');
  for (const part of list.split(',')) {
    const m = /^\s*([A-Za-z_][\w.]*)(?:\s+as\s+([A-Za-z_]\w*))?\s*$/.exec(part);
    if (m) out.push(m[2] ?? (from ? m[1] : m[1].split('.')[0]));
  }
  return out;
}

function looksFloat(p0: string): boolean {
  const p = maskIntCalls(p0);
  return /(^|[^\w.])(\d+\.\d*|\.\d+|\d+[eE][+-]?\d+)/.test(p) || /\bfloat\s*\(|\bmath\./.test(p) || /(^|[^\/])\/(?!\/)/.test(p);
}

/** The start and stop a Python slice x[lo:hi:step] covers on a sequence of n items (missing bounds are undefined). */
function pySliceRange(n: number, lo: number | undefined, hi: number | undefined, step: number): { a: number; b: number } {
  const clamp = (v: number | undefined, dflt: number): number => {
    if (v === undefined) return dflt;
    if (v < 0) { v += n; if (v < 0) v = step < 0 ? -1 : 0; } else if (v >= n) v = step < 0 ? n - 1 : n;
    return v;
  };
  return { a: clamp(lo, step < 0 ? n - 1 : 0), b: clamp(hi, step < 0 ? -1 : n) };
}

/** `x[a:b] = v` -> __slice_set(v, x, a, b, c, flag) (Python evaluates the value first, then the target and its bounds); `del x[a:b]` -> __slice_del(x, a, b, c). Only a plain name as the target and a plain `=`; anything else stays as it is (the caller notes it). */
function rewriteSliceStmt(line: string, floatNames: Set<string> = new Set()): string {
  const del = /^del\s+([A-Za-z_]\w*)\s*\[/.exec(line);
  const asg = /^([A-Za-z_]\w*)\s*\[/.exec(line);
  const m = del ?? asg;
  if (!m) return line;
  const open = m[0].length - 1;
  const close = matchClose(line, open);
  if (close < 0) return line;
  const inner = line.slice(open + 1, close);
  const cols: number[] = [];
  let depth = 0;
  for (let k = 0; k < inner.length; k++) {
    const ch = inner[k];
    if (ch === '"' || ch === "'") { const e = strLitEnd(inner, k); if (e < 0) return line; k = e - 1; continue; }
    if ('([{'.includes(ch)) depth++; else if (')]}'.includes(ch)) depth--;
    else if (ch === ':' && depth === 0) cols.push(k);
  }
  if (cols.length < 1 || cols.length > 2) return line;
  const bounds: number[] = [-1, ...cols, inner.length];
  const sub: string[] = [];
  for (let b = 0; b + 1 < bounds.length; b++) { const piece = inner.slice(bounds[b] + 1, bounds[b + 1]).trim(); sub.push(piece === '' ? 'None' : piece); }
  while (sub.length < 3) sub.push('None');
  const rest = line.slice(close + 1).trim();
  // same visible-float test as the read form: a float bound is a TypeError in MicroPython, so the write is refused (1 = visibly float, 2 = a name assigned a float somewhere)
  const fl = sub.some((q) => looksFloat(q)) ? 1 : floatNames.size > 0 && sub.some((q) => { const w = maskIntCalls(q).match(/[A-Za-z_]\w*/g); return !!w && w.some((x) => floatNames.has(x)); }) ? 2 : 0;
  if (del) return rest === '' ? `__slice_del(${m[1]}, ${sub.join(', ')}, ${fl})` : line;
  if (!/^=(?!=)/.test(rest)) return line;
  const rhs = rest.slice(1).trim();
  return rhs === '' ? line : `__slice_set(${rhs}, ${m[1]}, ${sub.join(', ')}, ${fl})`;
}

/** x[a:b], x[a:], x[:b], x[a:b:c], x[::-1] read forms -> __slice(x, a, b, c) (a missing part is None). A slice that is assigned to or deleted, or one whose operand cannot be located safely, is left unchanged (the caller then gives a notice). */
function rewriteSlices(line: string, floatNames: Set<string> = new Set()): string {
  if (/^\s*del\b/.test(line)) return line;
  let res = '';
  for (let i = 0; i < line.length; i++) {
    const c = line[i];
    if (c === '"' || c === "'") { const e = strLitEnd(line, i); if (e < 0) { res += line.slice(i); break; } res += line.slice(i, e); i = e - 1; continue; }
    if (c !== '[') { res += c; continue; }
    // python ignores horizontal whitespace before a subscript: b"ab" [0:1] is the same program as b"ab"[0:1], and the
    // simulator printed 98 for the spaced form while answering the unspaced one. The space or tab is dropped from the
    // operand so the scan below sees the word character (or the closing bracket or the quote) it expects. Both characters
    // are load-bearing: dropping the tab from these two scans makes print(x<TAB>[0:2]) print the whole list and
    // print(2 in x<TAB>[0:1]) answer True where python3 answers False, which the tab tests in mpyInSliceCallOperand pin.
    let before = i - 1;
    let gap = 0; // horizontal whitespace between the operand and the bracket; python ignores it, and it is dropped only if this really is a slice
    if (before >= 0 && (line[before] === ' ' || line[before] === '\t')) {
      const end = before;
      while (before >= 0 && (line[before] === ' ' || line[before] === '\t')) before--;
      if (before >= 0 && /[\w)\]'"]/.test(line[before])) gap = end - before;
      else { res += c; continue; }
    } else if (before < 0 || !/[\w)\]'"]/.test(line[before])) { res += c; continue; }
    const close = matchClose(line, i);
    if (close < 0) { res += c; continue; }
    const inner = line.slice(i + 1, close);
    const cols: number[] = [];
    let depth = 0;
    for (let k = 0; k < inner.length; k++) {
      const ch = inner[k];
      if (ch === '"' || ch === "'") { const e = strLitEnd(inner, k); if (e < 0) break; k = e - 1; continue; }
      if ('([{'.includes(ch)) depth++; else if (')]}'.includes(ch)) depth--;
      else if (ch === ':' && depth === 0) cols.push(k);
    }
    if (cols.length < 1 || cols.length > 2) { res += c; continue; }
    let k2 = close + 1; while (line[k2] === ' ') k2++;
    if (/^(?:[-+*\/%&|^@]|<<|>>|\/\/|\*\*)?=(?!=)/.test(line.slice(k2))) { res += c; continue; }
    // operand: identifier/dots, call and subscript groups, going left
    let j = res.length - gap; let bail = false;
    for (;;) {
      while (j > 0 && /[\w.]/.test(res[j - 1])) j--;
      if (j > 0 && (res[j - 1] === '"' || res[j - 1] === "'")) { // a text literal operand: find its opening quote
        const qc = res[j - 1]; let p = j - 2;
        while (p >= 0 && !(res[p] === qc && !/\\$/.test(res.slice(0, p).replace(/(\\\\)+$/, '')))) p--;
        if (p < 0) { bail = true; break; }
        if (p > 0 && /\w/.test(res[p - 1])) {
          // b"ab"[1:2]: the prefix belongs to the literal, so the operand starts at the prefix rather than at the quote
          const pm = /(?:[bBrRuU]{1,2})$/.exec(res.slice(0, p));
          if (!pm || (p - 1 - pm[0].length >= 0 && /\w/.test(res[p - 1 - pm[0].length]))) { bail = true; break; }
          j = p - pm[0].length;
          break;
        }
        j = p;
        break;
      }
      if (j > 0 && (res[j - 1] === ')' || res[j - 1] === ']')) {
        let d = 0; let p = j - 1;
        for (; p >= 0; p--) {
          const ch = res[p];
          if (ch === '"' || ch === "'") { bail = true; break; }
          if (')]}'.includes(ch)) d++; else if ('([{'.includes(ch)) { d--; if (d === 0) break; }
        }
        if (bail || p < 0) { bail = true; break; }
        j = p;
        continue;
      }
      break;
    }
    if (bail || j >= res.length - gap) { res += c; continue; }
    const operand = res.slice(j); // the gap, if any, is between j and res.length and is dropped with the operand
    const bounds: number[] = [-1, ...cols, inner.length];
    const sub: string[] = [];
    for (let b = 0; b + 1 < bounds.length; b++) { const piece = rewriteSlices(inner.slice(bounds[b] + 1, bounds[b + 1]), floatNames).trim(); sub.push(piece === '' ? 'None' : piece); }
    while (sub.length < 3) sub.push('None');
    // the simulator keeps no int/float types: a bound that is visibly a float (literal with . or exponent, float(), math., or a / division) is flagged so it fails loudly like Python's TypeError
    const floaty = sub.some((p) => looksFloat(p));
    const viaVar = !floaty && floatNames.size > 0 && sub.some((p) => { const m = maskIntCalls(p).match(/[A-Za-z_]\w*/g); return !!m && m.some((w) => floatNames.has(w)); });
    res = res.slice(0, j) + '__slice(' + [operand, ...sub, ...(floaty ? ['1'] : viaVar ? ['2'] : [])].join(', ') + ')';
    i = close;
  }
  return res;
}

/** f'..{x:spec}..' -> '..{:spec}..'.format(x); "fmt" % x or "fmt" % (a, b) -> __pct("fmt", a, b); print(.., sep='x', end='y') -> __printkw(sep, end, ..). A form that is not understood is left unchanged (the caller notes it). */
function rewriteFmt(line0: string): string {
  const line = mergeAdjacentStrings(line0);
  // 1. f-strings
  let out = '';
  for (let i = 0; i < line.length; i++) {
    const c = line[i];
    if (c === '"' || c === "'") {
      const isF = /[fF]$/.test(out) && !/[\w]$/.test(out.slice(0, -1));
      const e = strLitEnd(line, i);
      if (e < 0) { out += line.slice(i); break; }
      if (!isF) { out += line.slice(i, e); i = e - 1; continue; }
      const body = line.slice(i + 1, e - 1);
      let lit = '';
      const exprs: string[] = [];
      let ok = true;
      for (let k = 0; k < body.length && ok; k++) {
        const ch = body[k];
        if (ch === '\\') { lit += ch + (body[k + 1] ?? ''); k++; continue; }
        if (ch === '{') {
          if (body[k + 1] === '{') { lit += '{{'; k++; continue; }
          const close = matchClose(body, k);
          if (close < 0) { ok = false; break; }
          const inner = body.slice(k + 1, close);
          let depth = 0; let split = -1; let bang = -1;
          for (let j = 0; j < inner.length; j++) {
            const cj = inner[j];
            if (cj === '"' || cj === "'") { const ee = strLitEnd(inner, j); if (ee < 0) { ok = false; break; } j = ee - 1; continue; }
            if ('([{'.includes(cj)) depth++; else if (')]}'.includes(cj)) depth--;
            else if (depth === 0 && cj === '!' && inner[j + 1] !== '=' && bang < 0 && split < 0) bang = j;
            else if (depth === 0 && cj === ':' && split < 0) { split = j; break; }
          }
          if (!ok) break;
          const exprEnd = bang >= 0 ? bang : split >= 0 ? split : inner.length;
          const expr = inner.slice(0, exprEnd).trim();
          const conv = bang >= 0 ? inner.slice(bang + 1, split >= 0 ? split : inner.length) : '';
          const spec = split >= 0 ? inner.slice(split + 1) : '';
          if (!expr || /=$/.test(expr) || (conv !== '' && !/^[rs]$/.test(conv)) || /[{}]/.test(spec) || /\\/.test(inner)) { ok = false; break; }
          exprs.push(expr);
          lit += '{' + (conv ? '!' + conv : '') + (spec ? ':' + spec : '') + '}';
          k = close;
        } else if (ch === '}') {
          if (body[k + 1] === '}') { lit += '}}'; k++; continue; }
          ok = false; break;
        } else lit += ch === '"' ? '\\"' : ch;
      }
      if (!ok) { out = out + line.slice(i, e); i = e - 1; continue; }
      out = out.slice(0, -1) + '"' + lit + '".format(' + exprs.join(', ') + ')';
      i = e - 1;
      continue;
    }
    out += c;
  }
  // 2. "fmt" % operand
  let res = '';
  for (let i = 0; i < out.length; i++) {
    const c = out[i];
    if (c === '"' || c === "'") {
      const e = strLitEnd(out, i);
      if (e < 0) { res += out.slice(i); break; }
      const lit = out.slice(i, e);
      let j = e;
      while (out[j] === ' ') j++;
      if (out[j] === '%' && out[j + 1] !== '=' && !/\.format\($/.test(res)) {
        // a bytes format string is left alone: the rewrite glued the prefix onto the __pct name (b__pct) and the notice then named an
        // internal variable, so the value path is allowed to say that formatting bytes with % is not modelled
        if (/(?:^|[^\w])(?:[bB][rR]?|[rR][bB])$/.test(res)) { res += lit; i = e - 1; continue; }
        j++;
        while (out[j] === ' ') j++;
        let operandEnd = -1; let items: string[] | undefined;
        if (out[j] === '(') {
          const cl = matchClose(out, j);
          if (cl > 0) { items = splitTopLevel(out.slice(j + 1, cl)); if (items && items.length > 1 && items[items.length - 1].trim() === '') items.pop(); operandEnd = cl + 1; }
        } else {
          const m = /^(?:-?\d+(?:\.\d+)?|[A-Za-z_][\w.]*(?:\[[^\[\]]*\])*(?![\w.(\[]))/.exec(out.slice(j));
          if (m) { items = [m[0]]; operandEnd = j + m[0].length; }
          else if (out[j] === '"' || out[j] === "'") { const e2 = strLitEnd(out, j); if (e2 > 0) { items = [out.slice(j, e2)]; operandEnd = e2; } }
        }
        let after = operandEnd;
        while (after >= 0 && out[after] === ' ') after++;
        if (items && operandEnd > 0 && (after >= out.length || out[after] === ')' || out[after] === ',') && items.every((x) => x.trim() !== '')) {
          res += '__pct(' + [lit, ...items.map((x) => x.trim())].join(', ') + ')';
          i = operandEnd - 1;
          continue;
        }
      }
      res += lit; i = e - 1; continue;
    }
    res += c;
  }
  // 3. print(.., sep=<literal>, end=<literal>)
  if (/^print\(/.test(res) && matchClose(res, 5) === res.length - 1) {
    const parts = splitTopLevel(res.slice(6, -1));
    if (parts) {
      let sep = 'None'; let end = 'None'; let found = false; let bad = false;
      const rest: string[] = [];
      for (const p of parts) {
        const km = /^\s*(sep|end)\s*=(?!=)\s*(.*?)\s*$/s.exec(p);
        if (km) {
          const e = (km[2][0] === '"' || km[2][0] === "'") ? strLitEnd(km[2], 0) : -1;
          if (e !== km[2].length) { bad = true; break; }
          if (km[1] === 'sep') sep = km[2]; else end = km[2];
          found = true;
        } else rest.push(p.trim());
      }
      if (found && !bad && rest.every((x) => x !== '' && !/^\*|^[A-Za-z_]\w*\s*=(?!=)/.test(x))) res = '__printkw(' + [sep, end, ...rest].join(', ') + ')';
    }
  }
  return res;
}

/** A statement spread over several lines inside ( [ { or after a trailing backslash becomes one line (the comment text is dropped; a triple-quoted text is left as it is). */
function joinContinuationLines(lines: string[]): string[] {
  const res: string[] = [];
  let acc: string | undefined;
  let depth = 0;
  for (const raw of lines) {
    if (/'''|"""/.test(raw)) { if (acc !== undefined) { res.push(acc); acc = undefined; depth = 0; } res.push(raw); continue; }
    let q = ''; let code = '';
    for (let i = 0; i < raw.length; i++) {
      const c = raw[i];
      if (q) { code += c; if (c === '\\') { code += raw[i + 1] ?? ''; i++; } else if (c === q) q = ''; continue; }
      if (c === '"' || c === "'") { q = c; code += c; continue; }
      if (c === '#') break;
      if ('([{'.includes(c)) depth++; else if (')]}'.includes(c)) depth = Math.max(0, depth - 1);
      code += c;
    }
    const cont = /\\\s*$/.test(code);
    if (cont) code = code.replace(/\\\s*$/, '');
    if (acc === undefined) acc = code; else acc += ' ' + code.trim();
    if (depth > 0 || cont) continue;
    res.push(acc === code ? raw : acc);
    acc = undefined;
  }
  if (acc !== undefined) res.push(acc);
  return res;
}

/** Split `s` at its top-level commas (brackets and text respected), keeping each piece's original text. */
function pySplitTopLevel(s: string): string[] {
  const m = pyBlankText(s), out: string[] = [];
  let d = 0, from = 0;
  for (let i = 0; i < m.length; i++) { const c = m[i]; if ('([{'.includes(c)) d++; else if (')]}'.includes(c)) d--; else if (c === ',' && d === 0) { out.push(s.slice(from, i)); from = i + 1; } }
  out.push(s.slice(from));
  return out;
}

/**
 * `in` / `not in` whose LEFT operand is any expression (a call, arithmetic, a parenthesised value): python binds `in` looser than + - * and tighter than a comparison, `and`, `or`, `not`,
 * a comma, an assignment or a keyword, so the left operand runs back to the nearest of those at the same bracket depth. The right operand must be what `rightOperand` matches
 * (a name, index, flat list literal or text); otherwise the `in` is left as it was. A `for x in y` (comprehension or generator) is never touched: a left operand holding `for` is skipped. Text is masked.
 */
function pyRewriteInLeft(s: string, rightOperand: RegExp): string {
  const stopWord = /(?:^|[^\w.])(?:and|or|not|if|else|return|lambda|is|while|elif|assert|yield|print)\s*$/;
  let from = 0;
  for (;;) {
    const m = /(?<![\w.])(not\s+)?in(?![\w.])/g;
    m.lastIndex = from;
    const hit = m.exec(s);
    if (!hit) return s;
    const inAt = hit.index, inEnd = inAt + hit[0].length;
    from = inEnd;
    // left operand: back to a stop at depth 0
    let d = 0, start = 0;
    for (let i = inAt - 1; i >= 0; i--) {
      const c = s[i];
      if (')]}'.includes(c)) { d++; continue; }
      if ('([{'.includes(c)) { if (d === 0) { start = i + 1; break; } d--; continue; }
      if (d > 0) continue;
      if (c === ',' || c === ';' || c === ':' || c === '=' || c === '<' || c === '>' || c === '!') { start = i + 1; break; }
      if (/\s/.test(c) || /\w/.test(c)) { const head = s.slice(0, i + 1); if (stopWord.test(head)) { start = i + 1; break; } }
    }
    const left = s.slice(start, inAt).trim();
    if (!left || /^for\b/.test(left) || /(?:^|\s)for\s/.test(left) || left.includes('__in(')) continue;
    const rm = rightOperand.exec(s.slice(inEnd));
    if (!rm) continue;
    const right = rm[0].trim();
    const neg = hit[1] ? '!' : '';
    const rep = `${neg}__in(${left}, ${right})`;
    const out = s.slice(0, start) + rep + s.slice(inEnd + rm[0].length);
    return pyRewriteInLeft(out, rightOperand);
  }
}

/** Strings and comments blanked (same length) so a name scan does not see text inside them. */
function pyBlankText(l: string): string {
  let q = '', o = '';
  for (let i = 0; i < l.length; i++) {
    const c = l[i];
    if (q) { o += c === q ? c : ' '; if (c === '\\') { o += ' '; i++; } else if (c === q) q = ''; continue; }
    if (c === '#') { o += ' '.repeat(l.length - i); break; }
    if (c === '"' || c === "'") q = c;
    o += c;
  }
  return o;
}

/** The top-level plain `=` of a statement (not ==, <=, >=, !=, +=, :=, and not inside brackets or text): the left and right sides, or undefined. */
function splitPlainAssign(line: string): { lhs: string; rhs: string; at: number } | undefined {
  const m = pyBlankText(line);
  let d = 0;
  for (let i = 0; i < m.length; i++) {
    const c = m[i];
    if ('([{'.includes(c)) d++; else if (')]}'.includes(c)) d--;
    else if (c === '=' && d === 0 && m[i + 1] !== '=' && !'=<>!+-*/%&|^:@'.includes(m[i - 1] ?? ' ')) return { lhs: line.slice(0, i), rhs: line.slice(i + 1), at: i };
  }
  return undefined;
}
/** Split at top-level commas (outside brackets and text). */
function splitTopCommas(text: string): string[] {
  const m = pyBlankText(text);
  const out: string[] = [];
  let d = 0, from = 0;
  for (let i = 0; i < m.length; i++) {
    const c = m[i];
    if ('([{'.includes(c)) d++; else if (')]}'.includes(c)) d--;
    else if (c === ',' && d === 0) { out.push(text.slice(from, i)); from = i + 1; }
  }
  out.push(text.slice(from));
  return out;
}
/** `a, b = b, a` and `l[i], l[j] = l[j], l[i]` with as many values as targets: every value is computed first, then each target is set in order (python's rule), through temporaries. Any other tuple form is left for the loud note. */
function expandTupleAssign(lines: string[]): string[] {
  const out: string[] = [];
  const okTarget = (x: string): boolean => /^[A-Za-z_][\w]*(?:\.[A-Za-z_]\w*|\[[^\[\]]*\])*$/.test(x.trim());
  /** The temporaries form of one statement, or undefined when it is not a tuple assignment this can run. */
  const expand = (t: string, ind: string): string[] | undefined => {
    const sp = splitPlainAssign(t);
    if (!sp) return undefined;
    const targets = splitTopCommas(sp.lhs.trim());
    const values = splitTopCommas(sp.rhs.trim());
    if (targets.length < 2 || targets.length !== values.length || !targets.every(okTarget) || values.some((v) => v.trim() === '' || /^\*/.test(v.trim())) || splitPlainAssign(sp.rhs) !== undefined) return undefined;
    return [...values.map((v, k) => `${ind}__tp${k} = ${v.trim()}`), ...targets.map((tg, k) => `${ind}${tg.trim()} = __tp${k}`)];
  };
  for (const line of lines) {
    const t = line.trim();
    if (!t) { out.push(line); continue; }
    const ind = line.slice(0, line.search(/\S/));
    // `a, b = b, a; print(a)`: each statement between top-level semicolons is looked at on its own
    const m = pyBlankText(t);
    const cuts: number[] = [];
    { let d = 0; for (let i = 0; i < m.length; i++) { const c = m[i]; if ('([{'.includes(c)) d++; else if (')]}'.includes(c)) d--; else if (c === ';' && d === 0) cuts.push(i); } }
    const parts: string[] = []; { let from = 0; for (const c of cuts) { parts.push(t.slice(from, c)); from = c + 1; } parts.push(t.slice(from)); }
    const stmts = parts.map((x) => x.trim()).filter(Boolean);
    const expanded = stmts.map((x) => expand(x, ind));
    if (!expanded.some(Boolean)) { out.push(line); continue; }
    stmts.forEach((x, k) => { for (const l of expanded[k] ?? [ind + x]) out.push(l); });
  }
  return out;
}

/** Rewrite calls `name(args)` into `to(args, extra)`; false when `name` is used any other way (so the caller leaves the code alone). */
function pyRewriteCalls(line: string, name: string, to: string, extra: string): string | false {
  const blank = pyBlankText(line);
  const re = new RegExp(`(?<![\\w.])${name}(?![\\w])`, 'g');
  let out = '', last = 0, m: RegExpExecArray | null;
  while ((m = re.exec(blank))) {
    if (blank[m.index + name.length] !== '(') return false;
    let d = 0, k = m.index + name.length;
    for (; k < blank.length; k++) { if (blank[k] === '(') d++; else if (blank[k] === ')' && --d === 0) break; }
    if (k >= blank.length) return false;
    const args0 = line.slice(m.index + name.length + 1, k);
    const args = pyRewriteCalls(args0, name, to, extra); // a call inside the arguments (g(g(1))) is rewritten too
    if (args === false) return false;
    out += line.slice(last, m.index) + to + '(' + (extra ? extra + (args.trim() ? ', ' : '') : '') + args + ')'; // the hidden names come first so a default value still binds to its own parameter
    last = k + 1;
    re.lastIndex = k + 1;
  }
  return out + line.slice(last);
}

/**
 * Rewrite calls `name(args)` into `to(args, extra)` and a bare use of `name` into `to`; `value` is true when the line had a bare use.
 * Unlike pyRewriteCalls it does not give up on a bare use, so an inner def used as a value can be lifted too.
 */
function pyRewriteCallsAndValues(line: string, name: string, to: string, extra: string): { text: string; value: boolean } | false {
  const blank = pyBlankText(line);
  const re = new RegExp(`(?<![\\w.])${name}(?![\\w])`, 'g');
  let out = '', last = 0, value = false, m: RegExpExecArray | null;
  while ((m = re.exec(blank))) {
    if (blank[m.index + name.length] !== '(') { value = true; out += line.slice(last, m.index) + to; last = m.index + name.length; continue; }
    let d = 0, k = m.index + name.length;
    for (; k < blank.length; k++) { if (blank[k] === '(') d++; else if (blank[k] === ')' && --d === 0) break; }
    if (k >= blank.length) return false;
    const args = pyRewriteCallsAndValues(line.slice(m.index + name.length + 1, k), name, to, extra);
    if (args === false) return false;
    if (args.value) value = true;
    out += line.slice(last, m.index) + to + '(' + (extra ? extra + (args.text.trim() ? ', ' : '') : '') + args.text + ')';
    last = k + 1;
    re.lastIndex = k + 1;
  }
  return { text: out + line.slice(last), value };
}

/**
 * MicroPython `def` inside a `def`: lifted to a function of its own. A name of the outer function that the inner one uses or
 * changes (`nonlocal`) is passed as a reference parameter, so a write reaches the outer variable. Only direct calls are lifted;
 * an inner function that is returned, stored or passed on is left as it was (its call stays a loud Sim notice).
 */
/**
 * A module-level class becomes hoisted functions (the engine keeps the class table): `class N(B):` -> `__class("N", "B")`, a class attribute -> `__classattr("N", "x", value)`,
 * each method -> `def N__m_name(self, ...)` with `super().m(...)` -> `__supercall("N", "m", self, ...)`. Any class body the engine does not model (decorators, properties, nested classes,
 * several bases, any other statement, a def inside a program-defined exception class) is left untouched, so the old loud "class definition is not modelled" note still fires for it.
 */
function flattenClasses(lines: string[]): string[] {
  const out: string[] = [];
  const excClasses = new Set<string>();
  const indentOf = (l: string): number => l.search(/\S/);
  const blank = (l: string): boolean => l.trim() === '' || l.trim().startsWith('#');
  for (let i = 0; i < lines.length; ) {
    const head = /^class\s+([A-Za-z_]\w*)\s*(?:\(\s*([A-Za-z_]\w*)?\s*\))?\s*:\s*$/.exec(lines[i]);
    if (!head) { out.push(lines[i]); i++; continue; }
    let end = i + 1;
    while (end < lines.length && (blank(lines[end]) || indentOf(lines[end]) > 0)) end++;
    const body = lines.slice(i + 1, end);
    const name = head[1];
    const base = head[2] && head[2] !== 'object' ? head[2] : '';
    const excBase = !!base && (Object.prototype.hasOwnProperty.call(PY_EXC_PARENT, base) || excClasses.has(base));
    const first = body.find((l) => !blank(l));
    const bi = first === undefined ? 0 : indentOf(first);
    const emitted: string[] = [`__class("${name}", "${base}")`];
    let ok = bi > 0;
    const attrsSoFar = new Set<string>();
    for (let k = 0; ok && k < body.length; ) {
      const l = body[k];
      if (blank(l)) { k++; continue; }
      if (indentOf(l) !== bi) { ok = false; break; }
      const t = l.trim();
      const dm = /^def\s+([A-Za-z_]\w*)\(([^)]*)\)\s*(?:->\s*[\w.\[\], ]+)?:$/.exec(t);
      if (dm) {
        let e2 = k + 1;
        while (e2 < body.length && (blank(body[e2]) || indentOf(body[e2]) > bi)) e2++;
        const params = dm[2].split(',').map((x) => x.trim()).filter(Boolean);
        const selfName = params[0]?.replace(/[=:].*$/, '').trim();
        if (!selfName || !/^[A-Za-z_]\w*$/.test(selfName) || excBase || params.some((x) => x.startsWith('*'))) { ok = false; break; }
        // The stamp here is load-bearing, not redundant: emit() would stamp at the expanded index, which matches the
        // source line only when the class body has no blank or comment line (measured 2026-12-06: line 2 instead of
        // line 3). Two tests in mpySkipNotice.test.ts pin that and go red when this stamp is removed.
        if (/^__\w+__$/.test(dm[1]) && !['__init__', '__str__', '__repr__'].includes(dm[1])) emitted.push(stampNotes(`__note("the special method ${dm[1]} of ${name} is only called by its name, not by an operator or a built-in")`, i + k + 2));
        emitted.push(`def ${name}__m_${dm[1]}(${dm[2]}):`);
        for (const bl of body.slice(k + 1, e2)) {
          if (blank(bl)) { emitted.push(bl.trim() === '' ? bl : bl.slice(bi)); continue; }
          emitted.push(bl.slice(bi).replace(/\bsuper\(\)\.(\w+)\(\s*\)/g, `__supercall("${name}", "$1", ${selfName})`).replace(/\bsuper\(\)\.(\w+)\(/g, `__supercall("${name}", "$1", ${selfName}, `));
        }
        k = e2;
        continue;
      }
      const am = /^([A-Za-z_]\w*)\s*=(?!=)\s*(.+)$/.exec(t);
      if (am) {
        // a value that names an earlier class attribute reads it from the class (a class body sees its own names as it runs)
        let val = am[2];
        if (attrsSoFar.size) {
          const masked = pyBlankText(val);
          if (/\b(?:lambda|for)\b/.test(masked) && [...attrsSoFar].some((a) => new RegExp(`\\b${a}\\b`).test(masked))) { ok = false; break; }
          let res = ''; let last = 0;
          for (const mm of masked.matchAll(/(?<![\w.])([A-Za-z_]\w*)\b(?!\s*=(?!=))/g)) if (attrsSoFar.has(mm[1])) { res += val.slice(last, mm.index) + `${name}.${mm[1]}`; last = mm.index! + mm[1].length; }
          val = res + val.slice(last);
        }
        attrsSoFar.add(am[1]);
        emitted.push(`__classattr("${name}", "${am[1]}", ${val})`); k++; continue;
      }
      if (t === 'pass' || /^(["'])/.test(t)) { k++; continue; }
      ok = false;
    }
    if (!ok) { for (let k = i; k < end; k++) out.push(lines[k]); i = end; continue; }
    if (excBase) excClasses.add(name); else if (base && excClasses.has(base)) excClasses.add(name);
    for (const e of emitted) out.push(e);
    i = end;
  }
  return out;
}

function liftNestedDefs(lines: string[]): string[] {
  const ind = (l: string): number => l.search(/\S/);
  const blankL = (l: string): boolean => l.trim() === '' || l.trim().startsWith('#');
  const defRe = /^\s*def\s+([A-Za-z_]\w*)\s*\(([^)]*)\)\s*(?:->\s*[\w.\[\], ]+)?:\s*$/;
  const endOf = (i: number): number => { const d = ind(lines[i]); let j = i + 1; while (j < lines.length && (blankL(lines[j]) || ind(lines[j]) > d)) j++; while (j > i + 1 && blankL(lines[j - 1])) j--; return j; };
  const paramNames = (ps: string): string[] => ps.split(',').map((x) => x.trim().replace(/[=:].*$/, '').replace(/^\*+/, '').trim()).filter(Boolean);
  const assigned = (ls: string[]): Set<string> => {
    const r = new Set<string>();
    for (const l of ls) {
      const b = pyBlankText(l).trim();
      // `a = b = 0`, `a: int = 0`, `a, b = ..`, `a += 1`
      for (let rest = b, a: RegExpExecArray | null; (a = /^([A-Za-z_]\w*(?:\s*,\s*[A-Za-z_]\w*)*)\s*(?::[^=]+)?\s*(?:[-+*/%|&^]|\/\/|<<|>>|\*\*)?=(?!=)/.exec(rest)); rest = rest.slice(a[0].length).trim()) for (const n of a[1].split(',')) r.add(n.trim());
      const f = /^for\s+([A-Za-z_]\w*(?:\s*,\s*[A-Za-z_]\w*)*)\s+in\b/.exec(b);
      if (f) for (const n of f[1].split(',')) r.add(n.trim());
    }
    return r;
  };
  const out: string[] = [];
  let taken = new Set(lines.map((l) => defRe.exec(l)?.[1]).filter((x): x is string => !!x));
  let i = 0;
  while (i < lines.length) {
    const m = defRe.exec(lines[i]);
    if (!m || blankL(lines[i])) { out.push(lines[i++]); continue; }
    const end = endOf(i);
    const od = ind(lines[i]);
    // direct inner defs of this def
    const inner: Array<{ at: number; end: number; name: string; ps: string }> = [];
    let ok = true;
    let deepParam = false;
    let deepAt = -1; // source line (0-based) of the innermost def (two levels down from this one): the note fires only when THAT def carries a parameter, so this is the construct to name
    for (let k = i + 1; k < end; ) {
      const im = defRe.exec(lines[k]);
      if (im && !blankL(lines[k])) {
        const ie = endOf(k);
        if (lines.slice(k + 1, ie).some((l) => /^\s*def\s/.test(l))) {
          ok = false;
          const rel = lines.slice(k + 1, ie).findIndex((l) => { const dm = defRe.exec(l); return !!dm && dm[2].trim() !== ''; });
          if (rel >= 0) { deepParam = true; if (deepAt < 0) deepAt = k + 1 + rel; }
        } // a def two levels down: not modelled, leave the whole def alone (a wrong value when the innermost def carries a parameter: named below)
        inner.push({ at: k, end: ie, name: im[1], ps: im[2] });
        k = ie;
      } else if (/^\s*def\s/.test(lines[k])) { ok = false; k++; } else k++;
    }
    if (!inner.length || !ok) {
      for (let k = i; k < end; k++) out.push(lines[k]);
      if (deepParam) out.splice(out.length - (end - i) + 1, 0, ' '.repeat(ind(lines[inner[0].at])) + stampNotes('__note("a def two levels down, that is a def inside a def inside a def, with a parameter, is not modelled; its result is wrong");', (deepAt >= 0 ? deepAt : inner[0].at) + 1));
      i = end; continue;
    }
    const inRegion = (k: number): boolean => inner.some((x) => k >= x.at && k < x.end);
    const outerBody = lines.slice(i + 1, end).filter((_, o) => !inRegion(i + 1 + o));
    const outerAssigned = assigned(outerBody);
    const outerNames = new Set<string>([...paramNames(m[2]), ...outerAssigned]);
    let planFail = false; // the plan itself cannot be lifted (not a value use): leave the def alone
    // plan each inner def; give up on all of them when one is used other than by a direct call
    const plans: Array<{ x: (typeof inner)[number]; to: string; caps: string[]; alias: Record<string, string> }> = [];
    for (const x of inner) {
      const body = lines.slice(x.at + 1, x.end);
      let to = `__${m[1]}_${x.name}`; while (taken.has(to)) to += '_';
      taken.add(to);
      const nl = new Set<string>();
      for (const l of body) { const g = /^\s*nonlocal\s+(.+?)\s*$/.exec(pyBlankText(l)); if (g) for (const n of g[1].split(',')) nl.add(n.trim()); }
      const own = new Set<string>([...paramNames(x.ps), ...[...assigned(body)].filter((n) => !nl.has(n))]);
      const used = new Set<string>();
      for (const l of body) for (const w of pyBlankText(l).matchAll(/(?<![\w.])[A-Za-z_]\w*/g)) used.add(w[0]);
      const caps = [...outerNames].filter((n) => !own.has(n) && (used.has(n) || nl.has(n)));
      for (const n of nl) if (!outerNames.has(n)) { ok = false; planFail = true; }
      if (x.ps.includes('*')) { ok = false; planFail = true; } // *args and **kwargs: left as before
      // a default value is evaluated where the def stands, so one that names a variable of the outer def cannot move into the lifted header
      for (const d of x.ps.split(',')) { const dv = /=(.*)$/.exec(d); if (dv && [...pyBlankText(dv[1]).matchAll(/(?<![\w.])[A-Za-z_]\w*/g)].some((w) => outerNames.has(w[0]))) { ok = false; planFail = true; } }
      plans.push({ x, to, caps, alias: {} });
    }
    const rewritten: string[] = [];
    let valueUse = false;
    let valueUseOther = false; // a value use inside map(...): the one no-parameter shape probed to give a wrong value
    let valueUseLoud = false; // a value use the hoist cannot carry (passed to a function, looped over, returned): the old way, noted
    const liftedBodies: string[][] = [];
    // the outer def keeps its lines (calls rewritten); each inner def follows it at the outer def's indentation as a def of its own
    const emitLifted = (rw: string[], lifted: string[][]): void => {
      out.push(lines[i]);
      for (const r of rw) out.push(r);
      plans.forEach((pl, n) => {
        const own = pl.x.ps.trim() ? pl.x.ps.split(',').map((p) => p.trim()).filter(Boolean) : [];
        const params = [...pl.caps.map((c) => `&${pl.alias[c] ?? c}`), ...own].join(', ');
        out.push(`${' '.repeat(od)}def ${pl.to}(${params}):`);
        for (const l of lifted[n]) out.push(l);
      });
    };
    if (ok) {
      // a sibling that calls another sibling passes the references that one needs, so it takes them too (repeat until nothing is added: a calls b calls c)
      const callsOf = (pl: (typeof plans)[number], o: (typeof plans)[number]): boolean => lines.slice(o.x.at + 1, o.x.end).some((l) => new RegExp(`(?<![\\w.])${pl.x.name}\\s*\\(`).test(pyBlankText(l)));
      const ownOf = (o: (typeof plans)[number]): Set<string> => new Set<string>([...paramNames(o.x.ps), ...assigned(lines.slice(o.x.at + 1, o.x.end))]);
      // a def whose own local (or parameter) has the name of a sibling is using that name as a variable there, not calling the sibling
      const callsReal = (pl: (typeof plans)[number], o: (typeof plans)[number]): boolean => o !== pl && !ownOf(o).has(pl.x.name) && callsOf(pl, o);
      // a sibling that calls another sibling passes the references that one needs, so it takes them too (repeat until nothing is added: a calls b calls c).
      // When its own local has the name of a reference the callee needs, it takes the OUTER variable under a hidden name and passes that on.
      for (let grew = true; grew && ok; ) {
        grew = false;
        for (const o of plans) for (const pl of plans) {
          if (!callsReal(pl, o)) continue;
          const ownO = ownOf(o);
          for (const c of pl.caps) if (!o.caps.includes(c)) { o.caps.push(c); if (ownO.has(c)) { let al = `__cap_${o.to}_${c}`; while (lines.some((l) => l.includes(al)) || Object.values(o.alias).includes(al)) al += '_'; o.alias[c] = al; } grew = true; }
        }
      }
      const extraFor = (o: (typeof plans)[number] | undefined, pl: (typeof plans)[number]): string => pl.caps.map((c) => (o ? o.alias[c] ?? c : c)).join(', ');
      const rwFor = (o: (typeof plans)[number] | undefined, l: string): string | false => {
        let cur: string | false = l;
        const shadow = o ? ownOf(o) : new Set<string>();
        for (const pl of plans) { if (cur === false) break; if (shadow.has(pl.x.name)) continue; cur = pyRewriteCalls(cur, pl.x.name, pl.to, extraFor(o, pl)); }
        return cur;
      };
      for (let k = i + 1; k < end && ok; k++) { if (inRegion(k)) continue; const r = rwFor(undefined, lines[k]); if (r === false) { ok = false; valueUse = true; if (/(?<![\w.])map\s*\(/.test(pyBlankText(lines[k]))) valueUseOther = true; } else rewritten.push(r); }
      // inside a lifted body a call to the def itself or to a sibling is rewritten the same way; any other use of a sibling's name (passed as a value) leaves everything unchanged
      for (const pl of plans) if (ok) { const bl: string[] = []; for (const l of lines.slice(pl.x.at + 1, pl.x.end)) { const r = rwFor(pl, l); if (r === false) { ok = false; valueUse = true; if (/(?<![\w.])map\s*\(/.test(pyBlankText(l))) valueUseOther = true; break; } bl.push(r); } liftedBodies.push(bl); }
    }
    // An inner def used as a value is lifted too when every use is one the lift can carry: the def statement stops running its body
    // where it stands (which made the outer def return the inner body's value), and the name becomes the lifted function's name.
    // print(g) then gets the print-a-function note (python3 prints <function ...>); `if g:` is always true in python3, so it becomes
    // `if 1:`; a name only stored (in a container, or in a name that is never called) is never called through the value.
    // A use the lift cannot carry keeps the old way: 'old' silently (an alias that is called: right only by accident, as before),
    // 'loud' with the note below (passed to a function, looped over, returned: a wrong value).
    if (!ok && valueUse && !planFail) {
      const ownOfV = (o: (typeof plans)[number]): Set<string> => new Set<string>([...paramNames(o.x.ps), ...assigned(lines.slice(o.x.at + 1, o.x.end))]);
      // a sibling that has its own local (or parameter) of the name keeps that name as its own variable: its body is not rewritten
      const siblingShadow = (o: (typeof plans)[number], pl: (typeof plans)[number]): boolean => o !== pl && ownOfV(o).has(pl.x.name);
      // a name the outer body assigns is the function only up to that line: python3 binds the def, then the assignment rebinds it,
      // so a use before the assignment is the function and a use after it is the plain variable
      const firstAssign = new Map<string, number>();
      for (let k = i + 1; k < end; k++) { if (inRegion(k)) continue; for (const pl of plans) if (!firstAssign.has(pl.x.name) && assigned([lines[k]]).has(pl.x.name)) firstAssign.set(pl.x.name, k); }
      const calledName = (t: string, ls: string[]): boolean => ls.some((x) => { const xb = pyBlankText(x); return new RegExp(`(?<![\\w.])${t}\\s*\\(`).test(xb) || new RegExp(`(?<![\\w.])${t}\\s*\\[[^\\]]*\\]\\s*\\(`).test(xb); });
      const carries = (l: string, nm: string, scope: string[]): 'hoist' | 'loud' | 'old' => {
        const b = pyBlankText(l).trim();
        if (new RegExp(`^print\\(\\s*${nm}\\s*\\)$`).test(b)) return 'hoist';
        if (new RegExp(`^(?:if|elif)\\s+${nm}\\s*:$`).test(b)) return 'hoist';
        if (/^return\s*[[(][^)\]]*[)\]]$/.test(b)) return 'hoist'; // a container returned (the function in it is not called here)
        const tgt = /^([A-Za-z_]\w*)\s*(?::[^=]+)?\s*=(?!=)/.exec(b)?.[1];
        if (tgt && tgt !== nm) return calledName(tgt, scope) ? 'old' : 'hoist';
        return 'loud';
      };
      const extraForV = (o: (typeof plans)[number] | undefined, pl: (typeof plans)[number]): string => pl.caps.map((c) => (o ? o.alias[c] ?? c : c)).join(', ');
      const rwOne = (o: (typeof plans)[number] | undefined, l: string, scope: string[], at?: number): string | 'old' | 'loud' => {
        let cur = l;
        for (const pl of plans) {
          if (at !== undefined && (firstAssign.get(pl.x.name) ?? Infinity) <= at) continue; // from that line on the name is a plain variable
          if (o && siblingShadow(o, pl)) continue; // this def has its own local of that name
          const r = pyRewriteCallsAndValues(cur, pl.x.name, pl.to, extraForV(o, pl));
          if (r === false) return 'old';
          if (r.value) {
            const kind = carries(l, pl.x.name, scope);
            if (kind !== 'hoist') return kind;
            cur = r.text;
            // a function object is always true in python3, so a condition that is the name becomes 1
            cur = cur.replace(new RegExp(`^(\\s*(?:if|elif)\\s+)${pl.to}(\\s*:\\s*)$`), (_x: string, a: string, b: string) => a + '1' + b);
          } else cur = r.text;
        }
        return cur;
      };
      {
        let rwOut: string[] | null = [];
        const lift: string[][] = [];
        for (let k = i + 1; k < end && rwOut; k++) { if (inRegion(k)) continue; const r = rwOne(undefined, lines[k], outerBody, k); if (r === 'old') rwOut = null; else if (r === 'loud') { valueUseLoud = true; rwOut = null; } else rwOut.push(r); }
        for (const pl of plans) {
          if (!rwOut) break;
          const bl: string[] = [];
          const body = lines.slice(pl.x.at + 1, pl.x.end);
          for (const l of body) { const r = rwOne(pl, l, body); if (r === 'old') { rwOut = null; break; } if (r === 'loud') { valueUseLoud = true; rwOut = null; break; } bl.push(r); }
          lift.push(bl);
        }
        if (rwOut) { emitLifted(rwOut, lift); i = end; continue; }
      }
    }
    if (!ok) {
      for (let k = i; k < end; k++) out.push(lines[k]);
      // an inner def used as a value (passed to map, assigned to another name) is not lifted and runs the old way, which gives a wrong value: say so
      // (an inner def with no parameter at all used only as `k = g; k()` runs right the old way: no note; one with a parameter, even a defaulted one, or a no-parameter one inside map(...) such as `map(lambda q: q(), [g])`, gives a wrong value)
      if (valueUse && (valueUseOther || valueUseLoud || plans.some((pl) => pl.x.ps.split(',').some((d) => d.trim())))) out.splice(out.length - (end - i) + 1, 0, ' '.repeat(ind(lines[inner[0].at])) + stampNotes('__note("a def inside a def that is used as a value (passed to a function or assigned to a name) is not modelled; its result is wrong");', inner[0].at + 1));
      i = end; continue;
    }
    emitLifted(rewritten, liftedBodies);
    i = end;
  }
  return out;
}

function transpileMicroPythonToCLike(src: string): string {
  const lines = expandTupleAssign(liftNestedDefs(flattenClasses(splitOneLineBlocks(joinContinuationLines(src.replace(/\r\n/g, '\n').split('\n'))))));
  const out: string[] = [];
  const pyDefNames = new Set<string>(lines.map((l) => /^\s*def\s+([A-Za-z_]\w*)/.exec(l)?.[1]).filter((x): x is string => !!x));
  for (const l of lines) { const mm = /^\s*def\s+\w+?__m_(\w+)/.exec(l); if (mm) pyDefNames.add(mm[1]); const cm = /^__class\("(\w+)"/.exec(l); if (cm) pyDefNames.add(cm[1]); } // methods and constructors take part in the keyword-argument note
  // names that are only ever a def or a lambda: bound as one, never assigned, a parameter, a loop variable or an `as` target elsewhere, (a `global` or `nonlocal` name is assigned in its def, a lambda parameter is scoped to its lambda, a method is `Cls__m_name`, a class is never a def: none needs its own check)
  const fnOnly = new Set<string>();
  {
    const fnBind = new Map<string, number>(); const otherBind = new Set<string>();
    const idents = (t: string): string[] => t.match(/[A-Za-z_]\w*/g) ?? [];
    for (const l of lines) {
      const b = pyBlankText(l);
      const dm = /^\s*def\s+([A-Za-z_]\w*)\s*\(([^)]*)\)/.exec(b);
      if (dm) { fnBind.set(dm[1], (fnBind.get(dm[1]) ?? 0) + 1); for (const w of idents(dm[2])) otherBind.add(w); }
      for (const seg of b.split(';')) {
        if (/^\s*def\s/.test(seg)) continue;
        // every target of an assignment chain (`z = f = 3`), annotated (`f: int = 3`) or augmented (`f += 1`), split at the top-level `=`
        const cuts: number[] = []; let dd = 0;
        for (let i = 0; i < seg.length; i++) { const c = seg[i]; if ('([{'.includes(c)) dd++; else if (')]}'.includes(c)) dd--; else if (c === '=' && dd === 0 && seg[i + 1] !== '=' && !'=!<>:'.includes(seg[i - 1] ?? ' ')) cuts.push(i); }
        if (cuts.length) {
          const tparts: string[] = []; let from = 0;
          for (const ci of cuts) { tparts.push(seg.slice(from, ci)); from = ci + 1; }
          const rhs = seg.slice(from).trim();
          for (const tp of tparts) {
            const name = tp.replace(/[-+*/%&|^@<>]+$/, '').split(':')[0].trim();
            if (/^[A-Za-z_]\w*$/.test(name) && !/[-+*/%&|^@<>]$/.test(tp.trimEnd()) && /^lambda(?=[\s:])/.test(rhs)) fnBind.set(name, (fnBind.get(name) ?? 0) + 1);
            else for (const w of idents(name)) otherBind.add(w);
          }
        }
        for (const m of seg.matchAll(/([A-Za-z_]\w*)\s*:=/g)) otherBind.add(m[1]); // walrus
      }
      const fm = /^\s*for\s+(.+?)\s+in\s/.exec(b); if (fm) for (const w of idents(fm[1])) otherBind.add(w);
      for (const m of b.matchAll(/\bas\s+([A-Za-z_]\w*)/g)) otherBind.add(m[1]);
      const im = /^\s*(?:import|from)\s/.exec(b); if (im) for (const w of idents(b)) otherBind.add(w);
    }
    for (const [n, c] of fnBind) if (c >= 1 && !otherBind.has(n)) fnOnly.add(n);
  // A top-level call to a name that is only ever a def, on a line above that def, is a NameError in python3: the def has not
  // run yet. Every module-level def is hoisted to a C function, so the call would otherwise run it and print a value python3
  // never produces, with nothing on the bus. Refuse at that line instead, naming only what this check saw: the def's line is
  // after the call's line, and the name is only ever a def. Top-level statements only - a call inside a def body, or inside a
  // lambda body, resolves at call time, so source order there is not evidence. The refusal keeps python3's evaluation order: the whole arguments that
  // come before the refused call, in every bracketed list that encloses it, are evaluated in order as statements, and the
  // raise follows them, so `print(f(), g())` prints what f prints and then raises. A preceding expression that is not a whole
  // argument (the left operand of `print(f() + g())`) is still not evaluated; that remainder is recorded as
  // fw-mpy-forward-call-argument-not-evaluated in docs/ledgers/known-gaps.json.
  {
    // what python3 evaluates on its own for one comma-separated segment of a bracketed list, or null when the segment is not
    // plainly that: a lambda is built without running its body, a segment carrying `;` is more than one statement, and an
    // empty segment evaluates nothing, so each is left out rather than risk an evaluation python3 never does. A starred or
    // keyword argument evaluates its expression; a keyword argument and a dict entry evaluate the part after the separator.
    const segmentExpr = (seg: string): string | null => {
      let t = seg.trim().replace(/^\*{1,2}\s*/, '');
      if (t === '' || t.includes(';') || /\blambda\b/.test(t)) return null;
      let depth = 0, cut = -1;
      for (let i = 0; i < t.length && cut < 0; i++) {
        const c = t[i];
        if ('([{'.includes(c)) depth++;
        else if (')]}'.includes(c)) depth--;
        else if (depth === 0 && (c === ':' || (c === '=' && t[i + 1] !== '=' && !'=!<>:'.includes(t[i - 1] ?? ' ')))) cut = i;
      }
      if (cut >= 0) t = t.slice(cut + 1).trim();
      return t === '' ? null : t;
    };
    // the expressions python3 evaluates, in order, before the call whose name starts at callStart: the whole arguments that
    // precede it in each enclosing bracketed list, outermost list first. Positions come from the blanked text, the text from
    // the line itself (a blanked string literal would be all spaces).
    const precedingExprs = (b: string, orig: string, callStart: number): string[] => {
      const stack: number[] = [];
      for (let i = 0; i < callStart; i++) {
        const c = b[i];
        if ('([{'.includes(c)) stack.push(i);
        else if (')]}'.includes(c)) stack.pop();
      }
      const levels: string[][] = [];
      let inner = callStart;
      for (let s = stack.length - 1; s >= 0; s--) {
        const open = stack[s];
        let depth = 0, close = -1;
        for (let i = open; i < b.length; i++) {
          const c = b[i];
          if ('([{'.includes(c)) depth++;
          else if (')]}'.includes(c)) { depth--; if (depth === 0) { close = i; break; } }
        }
        if (close < 0) break;
        const segs: Array<[number, number]> = [];
        let from = open + 1;
        depth = 0;
        for (let i = open + 1; i < close; i++) {
          const c = b[i];
          if ('([{'.includes(c)) depth++;
          else if (')]}'.includes(c)) depth--;
          else if (c === ',' && depth === 0) { segs.push([from, i]); from = i + 1; }
        }
        segs.push([from, close]);
        const hit = segs.findIndex(([a, e]) => inner >= a && inner < e);
        if (hit < 0) break;
        const level: string[] = [];
        for (let k = 0; k < hit; k++) {
          const ex = segmentExpr(orig.slice(segs[k][0], segs[k][1]));
          if (ex !== null) level.push(ex);
        }
        levels.push(level);
        inner = segs[hit][0];
      }
      return levels.reverse().flat();
    };
    const isBlockHeader = (s: string): boolean => /^\s*(if|elif|else|for|while|with|try|except|finally|def|class)\b/.test(s);
    // A lambda is built where it stands and its body runs when it is called, so a call inside one is not a forward call:
    // `t.init(period=10, callback=lambda x: tick())` above `def tick` is ordinary firmware, and python3 runs it. A lambda body
    // starts after the ':' that closes its parameters and ends at the ',' or ';' at the lambda's own bracket depth, at the
    // closing bracket of the list it sits in, or at the end of the statement. Positions come from the blanked text.
    // A lambda's own parameter list, from the keyword to the ':' that opens its body. A name there binds the parameter, so it is
    // not a read of the module-level name at all: `lambda g: g` reads its own g, not the def below.
    const lambdaParamRanges = (b: string): Array<[number, number]> => {
      const ranges: Array<[number, number]> = [];
      for (let i = 0; i < b.length; i++) {
        if (!b.startsWith('lambda', i) || /[\w.]/.test(b[i - 1] ?? '')) continue;
        let depth = 0;
        for (let k = 0; k < i; k++) { const c = b[k]; if ('([{'.includes(c)) depth++; else if (')]}'.includes(c)) depth--; }
        let d = depth;
        for (let k = i + 6; k < b.length; k++) {
          const c = b[k];
          if ('([{'.includes(c)) d++;
          else if (')]}'.includes(c)) { d--; if (d < depth) break; }
          else if (c === ':' && d === depth) { ranges.push([i + 6, k]); break; }
        }
      }
      return ranges;
    };
    // A comprehension's own target is bound for its body but not for its first iterable: python3 evaluates the ITER of
    // `[EXPR for T in ITER]` in the enclosing scope, so a name there is a module-level read and `[g for g in g]` above `def g`
    // raises NameError, while `[g for g in range(3)]` prints [0, 1, 2]. The exempt part of a region is therefore everything except
    // that first iterable, which runs from the first clause's `in` to the next `for` in the region (or the region's end).
    const comprehensionScopes = (b: string): Array<{ from: number; to: number; names: Set<string>; iterFrom: number; iterTo: number }> => {
      const out: Array<{ from: number; to: number; names: Set<string>; iterFrom: number; iterTo: number }> = [];
      for (let i = 0; i < b.length; i++) {
        if (!'([{'.includes(b[i])) continue;
        let depth = 0;
        let end = -1;
        for (let k = i; k < b.length; k++) {
          const ch = b[k];
          if ('([{'.includes(ch)) depth++;
          else if (')]}'.includes(ch)) { depth--; if (depth === 0) { end = k; break; } }
        }
        if (end < 0) continue;
        const names = new Set<string>();
        let iterFrom = -1;
        for (const m of b.slice(i, end + 1).matchAll(/\bfor\s+([A-Za-z_]\w*)\s+in\b/g)) {
          names.add(m[1]);
          if (iterFrom < 0) iterFrom = i + (m.index ?? 0) + m[0].length;
        }
        if (names.size === 0) continue;
        // The first iterable ends at the next `for` or `if` at this region's own depth: python3 binds the target before it evaluates
        // the filter, so a filter clause is inside the comprehension's scope, while a nested comprehension's `if` belongs to the inner
        // region and must not cut this one short.
        let iterTo = end + 1;
        if (iterFrom >= 0) {
          let depth = 0;
          for (let k = iterFrom; k <= end; k++) {
            const ch = b[k];
            if ('([{'.includes(ch)) depth++;
            else if (')]}'.includes(ch)) { if (depth === 0) break; depth--; }
            else if (depth === 0 && (b.startsWith('for', k) || b.startsWith('if', k)) && !/[\w.]/.test(b[k - 1] ?? '')) { iterTo = k; break; }
          }
        }
        out.push({ from: i, to: end + 1, names, iterFrom, iterTo });
      }
      return out;
    };
    // A name can appear on a line without being read, and python3 raises NameError for a read and for nothing else. The one shape
    // left is a name followed by `=`: a keyword argument's name, or an assignment target. Binding clauses (for g in, as g, import
    // g, global g, class g, def g) and `del g` are not exempted here, and do not need to be: measured with this test disabled, every
    // one of those shapes still runs on the simulator as python3 runs it, and `del g` is refused as python3 refuses it, because a del
    // needs the name bound. The exemption that used to sit here was dead, so it is gone rather than left claiming to matter.
    const mentionOnly = (b: string, at: number, name: string): boolean => /^\s*=(?!=)/.test(b.slice(at + name.length));
    const lambdaBodyRanges = (b: string): Array<[number, number]> => {
      const ranges: Array<[number, number]> = [];
      for (let i = 0; i < b.length; i++) {
        if (!b.startsWith('lambda', i) || /[\w.]/.test(b[i - 1] ?? '')) continue;
        let depth = 0;
        for (let k = 0; k < i; k++) { const c = b[k]; if ('([{'.includes(c)) depth++; else if (')]}'.includes(c)) depth--; }
        let d = depth, colon = -1;
        for (let k = i + 6; k < b.length; k++) {
          const c = b[k];
          if ('([{'.includes(c)) d++;
          else if (')]}'.includes(c)) { d--; if (d < depth) break; }
          else if (c === ':' && d === depth) { colon = k; break; }
        }
        if (colon < 0) continue;
        let end = b.length; d = depth;
        for (let k = colon + 1; k < b.length; k++) {
          const c = b[k];
          if ('([{'.includes(c)) d++;
          else if (')]}'.includes(c)) { d--; if (d < depth) { end = k; break; } }
          else if ((c === ',' || c === ';') && d === depth) { end = k; break; }
        }
        // a lambda the same line calls where it stands - (lambda: g())() - runs its body at that line, so a call inside it is
        // not deferred and must stay refused: the body ends on the closing bracket and the next thing is its own call.
        let invoked = false;
        if (end < b.length && ')]}'.includes(b[end])) {
          let j = end + 1;
          while (j < b.length && b[j] === ' ') j++;
          invoked = b[j] === '(';
        }
        if (!invoked) ranges.push([colon + 1, end]);
      }
      return ranges;
    };
    // What else in the language defers evaluation, and where this check stands on each (measured on fda6b984 with the lambda
    // rule in): a def body is deferred until the call, excluded by insideDef; a lambda body is deferred, excluded above; a
    // list, set or dict comprehension runs at the line that writes it, so a forward call inside one is refused, and python3
    // raises there too; a class body runs at its line and is refused, as python3 raises; a generator expression's body is
    // deferred like a lambda's and is NOT excluded, so `x = (g() for _ in range(1))` above `def g` is refused where python3
    // prints on (fw-mpy-forward-call-in-a-generator-expression). The inverse is recorded too: a lambda a callee runs on the
    // same line, as in `sorted(items, key=lambda v: parse(v))`, does raise in python3 and is now left alone
    // (fw-mpy-forward-call-in-a-lambda-that-runs-on-the-line).
    // one statement can become several lines, so the line set is rebuilt until nothing changes: an evaluated argument can
    // itself be a forward call, and python3 raises at that one first
    for (let pass = 0; pass < 8; pass++) {
      const defLineOf = new Map<string, number>();
      const defRanges: Array<[number, number]> = [];
      for (let i = 0; i < lines.length; i++) {
        const dm = /^(\s*)def\s+([A-Za-z_]\w*)\s*\(/.exec(lines[i]);
        if (!dm) continue;
        const ind = dm[1].length;
        if (!defLineOf.has(dm[2])) defLineOf.set(dm[2], i);
        let e = i + 1;
        while (e < lines.length && (lines[e].trim() === '' || lines[e].search(/\S/) > ind)) e++;
        defRanges.push([i, e]);
      }
      const insideDef = (i: number): boolean => defRanges.some(([a, b]) => i >= a && i < b);
      const next: string[] = [];
      let changed = false;
      for (let i = 0; i < lines.length; i++) {
        const line = lines[i];
        if (!insideDef(i)) {
          const b = pyBlankText(line);
          const lambdaBodies = b.includes('lambda') ? lambdaBodyRanges(b) : [];
          let hit: { name: string; at: number } | null = null;
          for (const m of b.matchAll(/(?<![\w.])([A-Za-z_]\w*)\s*\(/g)) {
            if (!fnOnly.has(m[1])) continue;
            const at = m.index ?? 0;
            // a call inside a lambda body is deferred: the lambda is built here, its body runs when it is called
            if (lambdaBodies.some(([a, e]) => at >= a && at < e)) continue;
            const dl = defLineOf.get(m[1]);
            if (dl === undefined || dl < i) continue;
            hit = { name: m[1], at };
            break;
          }
          if (!hit) {
            // a bare read of the name is a read too - python3 raises NameError for it - unless the read is deferred or the name is
            // not being read at all. Deferred: inside a lambda body, which is what the call path already exempts and this path
            // inherited nothing from. Not a read: a keyword argument's name (foo(g=1)), an assignment target (g = 1), a lambda's
            // own parameter (lambda g: g), which binds the name before the body runs, and a comprehension's own target outside that
            // comprehension's first iterable.
            // One gap, named rather than handled, and it is the harmless kind: a name bound inside a nested function body is not
            // visible at module level, so python3 raises NameError for a module-level read of it too - the walk cannot see the
            // binding, and the refusal it produces agrees with python3. A gap that over-refuses breaks working programs and has
            // to be closed; a gap that cannot see a binding whose absence also produces a refusal only limits the explanation.
            const lambdaParams = lambdaParamRanges(b);
            const compScopes = comprehensionScopes(b);
            for (const m of b.matchAll(/(?<![\w.])([A-Za-z_]\w*)(?!\s*\()/g)) {
              if (!fnOnly.has(m[1])) continue;
              const at = m.index ?? 0;
              if (lambdaBodies.some(([a, e]) => at >= a && at < e)) continue;
              if (lambdaParams.some(([a, e]) => at >= a && at < e)) continue;
              if (compScopes.some((s) => at >= s.from && at < s.to && s.names.has(m[1]) && !(at >= s.iterFrom && at < s.iterTo))) continue;
              if (mentionOnly(b, at, m[1])) continue;
              const dl = defLineOf.get(m[1]);
              if (dl === undefined || dl < i) continue;
              hit = { name: m[1], at };
              break;
            }
          }
          if (hit) {
            const indent = /^\s*/.exec(line)?.[0] ?? '';
            if (!isBlockHeader(line)) for (const ex of precedingExprs(b, line, hit.at)) next.push(indent + ex);
            next.push(`${indent}raise NameError("name '${hit.name}' is not defined")`);
            changed = true;
            continue;
          }
        }
        next.push(line);
      }
      if (!changed) break;
      lines.splice(0, lines.length, ...next);
    }
  }
  }
  const lams: string[] = []; // hoisted lambdas (kept apart so one never lands inside an open def)
  const allDefLocals = new Set<string>(); // every name assigned inside any def
  const modAssigned = new Set<string>(); // names bound at module level
  const defVars: Array<{ params: Set<string>; locals: Set<string> }> = []; // enclosing defs, for closure detection
  const funcs: string[] = []; // def blocks are hoisted out of app_main so a body runs only when the function is called
  const frames: boolean[] = [false]; // parallel to indentStack: true for the block of a def
  let defDepth = 0;
  let lambdaN = 0;
  let forN = 0;
  let classSkip = -1; // indent of a class line whose body is being dropped
  let forSkip = -1; // indent of a for line or a while header whose whole loop was skipped (its body is dropped, not run with a wrong iterable or a wrong condition)
  const tryAt = new Set<number>(); // indents where a try/except chain just closed (an else: there runs when nothing was raised)
  const indentStack = [0];
  // THE SKIP NOTICE RULE lives here and in skipNotice() below: every `__note("...")` the transpiler emits for a
  // statement it cannot model carries the source line it stands for, and the runtime prints ONE serial line per distinct
  // skip. A skipped statement must never read as a hung board: the line names what was skipped and where.
  const emit = (l: string): void => { (defDepth > 0 ? funcs : out).push(stampNotes(l, lineNo + 1)); };

  const floatNames = new Set<string>(); // names assigned a visibly float value (for the slice-bound notice)
  // math constants reached through `from math import pi [as p]` and `import math as m` are rewritten like math.pi is, unless the program binds that name itself
  const MATH_CONSTS: Record<string, string> = { pi: '3.141592653589793', e: '2.718281828459045', tau: '6.283185307179586', inf: '__mconst(1)', nan: '__mconst(0)' };
  const mathNames = new Map<string, string>(); // bare name -> replacement text
  const mathMods = new Set<string>(); // module aliases for math (not math itself)
  // A lambda parameter is a binding, but a default value is a use: blank every default (from its = to the next top-level , or the end of the
  // parameter list, keeping nested brackets with it) and look for the name in what is left, so `lambda a=pi: a` still reads pi as the constant.
  const lambdaParam = (b: string, name: string): boolean => {
    const w = new RegExp(`\\b${name}\\b`);
    for (const lm of b.matchAll(/\blambda\b([^:]*):/g)) {
      let rest = '', depth = 0, inDefault = false;
      for (const ch of lm[1]) {
        if (ch === '(' || ch === '[' || ch === '{') depth++;
        else if (ch === ')' || ch === ']' || ch === '}') depth--;
        if (depth === 0 && ch === '=') inDefault = true;
        if (depth === 0 && ch === ',') inDefault = false;
        rest += inDefault ? ' ' : ch;
      }
      if (w.test(rest)) return true;
    }
    return false;
  };
  const rebound = (name: string): boolean => lines.some((l) => {
    const b = pyBlankText(l);
    if (/^\s*(?:import|from)\s/.test(b)) return false;
    const w = `\\b${name}\\b`;
    return new RegExp(`(?:^|[;,(\\s])${name}\\s*(?::[^=]*)?(?:[-+*/%&|^@]|//|\\*\\*|<<|>>)?=(?!=)`).test(b) || new RegExp(`\\bfor\\s[^:]*${w}[^:]*\\sin\\b`).test(b) || lambdaParam(b, name) || new RegExp(`\\bas\\s+${name}\\b`).test(b) || new RegExp(`^\\s*def\\s+(?:${name}\\b|\\w+\\s*\\([^)]*${w})`).test(b) || new RegExp(`${w}\\s*:=`).test(b);
  });
  let lineNo = -1;
  // The next line that is code: blank lines, comments and further decorators belong to the same definition, so they are
  // looked past. Used to decide whether a decorator note is about a function at all.
  const isSpeedDecorator = (t: string): boolean => /^@micropython\.(?:native|viper|asm_thumb|bytecode)\s*$/.test(t);
  // True when an earlier line of this same decorator chain can speak for it. A speed decorator never speaks, so it is not a
  // speaker: a chain whose first line is @micropython.native still has exactly one speaker, the real decorator below it.
  // Counting the speed line as the chain's first line silenced the whole chain, which is how a decorator got dropped with
  // no note at all.
  const prevIsDecorator = (from: number): boolean => {
    for (let i = from - 1; i >= 0; i--) {
      const t = lines[i].trim();
      if (t === '' || t.startsWith('#')) continue;
      if (!/^@/.test(t)) return false;
      if (!isSpeedDecorator(t)) return true;
    }
    return false;
  };
  const nextCodeLine = (from: number): string => {
    for (let i = from + 1; i < lines.length; i++) {
      const t = lines[i].trim();
      if (t === '' || t.startsWith('#') || /^@/.test(t)) continue;
      return t;
    }
    return '';
  };
  for (let rawLine of lines) {
    lineNo++;
    // Remove # comments
    const hashIdx = rawLine.indexOf('#');
    if (hashIdx >= 0) {
      // simple check outside quotes
      const before = rawLine.slice(0, hashIdx);
      const qCount = (before.match(/["']/g) ?? []).length;
      if (qCount % 2 === 0) rawLine = before;
    }
    { // annotated assignment: `c: int = 5` is `c = 5`, and a bare `c: int` declares nothing. Each `;` statement is read on its own.
      const annOne = (st: string): string => {
        const m = /^(\s*)([A-Za-z_][\w.]*)\s*:(?!=)\s*(.*)$/.exec(st);
        if (!m) return st; // `else: y = 3` and other one-line compounds never arrive here: they are split into their own lines first
        // the annotation runs to the first `=` outside brackets and quotes; it may hold names, dots, `|`, commas, brackets and quoted names
        let d = 0, q = '', at = -1;
        for (let k = 0; k < m[3].length; k++) {
          const c = m[3][k];
          if (q) { if (c === q) q = ''; continue; }
          if (c === '"' || c === "'") q = c; else if (c === '[' || c === '(') d++; else if (c === ']' || c === ')') d--;
          else if (c === '=' && d === 0 && m[3][k + 1] !== '=') { at = k; break; }
        }
        const ann = at < 0 ? m[3] : m[3].slice(0, at);
        // the annotation is one or more `|` parts at top level; each part is a (dotted) name with an optional [...] of names, or a quoted name
        const bits: string[] = []; { let dd = 0, from2 = 0, qq = ''; for (let k = 0; k < ann.length; k++) { const c = ann[k]; if (qq) { if (c === qq) qq = ''; continue; } if (c === '"' || c === "'") qq = c; else if (c === '[') dd++; else if (c === ']') dd--; else if (c === '|' && dd === 0) { bits.push(ann.slice(from2, k)); from2 = k + 1; } } bits.push(ann.slice(from2)); }
        const atom = /^\s*(?:[A-Za-z_][\w.]*(?:\[[\w.\[\], |"']*\])?|"[^"]*"|'[^']*')\s*$/;
        if (!bits.every((b) => atom.test(b))) return st;
        return at < 0 ? '' : `${m[1]}${m[2]} = ${m[3].slice(at + 1).trim()}`;
      };
      if (rawLine.includes(':')) {
        const segs: string[] = []; let d = 0, q = '', from = 0;
        for (let k = 0; k < rawLine.length; k++) {
          const c = rawLine[k];
          if (q) { if (c === q) q = ''; continue; }
          if (c === '"' || c === "'") q = c; else if (c === '[' || c === '(' || c === '{') d++; else if (c === ']' || c === ')' || c === '}') d--;
          else if (c === ';' && d === 0) { segs.push(rawLine.slice(from, k)); from = k + 1; }
        }
        segs.push(rawLine.slice(from));
        const outSegs = segs.map((x, n) => (n === 0 ? annOne(x) : annOne(x.replace(/^\s*/, ''))));
        if (outSegs.some((x, n) => x !== segs[n])) rawLine = outSegs.filter((x) => x.trim() !== '').join('; ');
      }
    }
    const fnm = /^([A-Za-z_]\w*)\s*=(?!=)\s*(.+)$/.exec(rewritePyOps(rawLine.trim()));
    if (fnm && looksFloat(fnm[2])) floatNames.add(fnm[1]);
    const trimmed = rewriteSlices(rewriteSliceStmt(rewriteFmt(rewritePyOps(rawLine.trim())), floatNames), floatNames);
    if (!trimmed) continue;
    if (trimmed.startsWith('import ') || trimmed.startsWith('from ')) {
      // An import binds names, so a read of one is never a NameError. The converter drops the import line, so the names it binds go
      // to the runtime as data: the module name, every `as` alias and every from-imported name. A star import binds names this
      // converter cannot know, so it turns the undefined-name notice off rather than guess.
      const fromMath = /^from\s+math\s+import\s+(.+)$/.exec(trimmed);
      const plainImp = /^import\s+(.+)$/.exec(trimmed);
      if (fromMath) for (const part of fromMath[1].split(',')) { const m = /^\s*([A-Za-z_]\w*)(?:\s+as\s+([A-Za-z_]\w*))?\s*$/.exec(part); if (m && Object.prototype.hasOwnProperty.call(MATH_CONSTS, m[1]) && !rebound(m[2] ?? m[1])) mathNames.set(m[2] ?? m[1], MATH_CONSTS[m[1]]); }
      else if (plainImp) for (const part of plainImp[1].split(',')) { const m = /^\s*math\s+as\s+([A-Za-z_]\w*)\s*$/.exec(part); if (m && !rebound(m[1])) mathMods.add(m[1]); }
      emit(`__imp(${pyImportNames(trimmed).map((n) => JSON.stringify(n)).join(', ')});`);
      continue;
    }
    const indent = rawLine.search(/\S/);
    while (indentStack.length > 1 && indent < indentStack[indentStack.length - 1]) {
      indentStack.pop();
      emit('}');
      if (frames.pop()) { defDepth--; defVars.pop(); }
    }
    // a class body is dropped (not modelled); the class line says so
    if (classSkip >= 0) { if (indent > classSkip) continue; classSkip = -1; }
    // a loop the transpiler cannot model is skipped whole: its body belongs to a loop that did not run
    if (forSkip >= 0) { if (indent > forSkip) continue; forSkip = -1; }
    // A decorator (`@deco`) changes the definition it wraps and is not modelled: named loudly, the line is skipped. The
    // micropython speed decorators do not change values. Which sentence is true depends on what the decorator sits on, and
    // the next code line says which: a def runs undecorated (the guards above have already dropped this line when it sits in
    // a dropped class body, where nothing runs at all); a class that is modelled runs without the decorator applied; a class
    // that is dropped says so itself, so a decorator note there would claim a function that never exists.
    if (/^@/.test(rawLine.trim()) && !isSpeedDecorator(rawLine.trim())) {
      const next = nextCodeLine(lineNo);
      if (prevIsDecorator(lineNo)) continue; // a chain speaks once, from its first line
      if (/^__class\(/.test(next)) emit('__note("a decorator on a class is not modelled; the class is defined without the decorator applied, so it can behave differently from python3");');
      else if (!/^class\s/.test(next)) emit('__note("a decorator is not modelled; the decorated function runs undecorated, so its result can be wrong");');
      continue;
    }
    if (!/^(except|finally|else)\b/.test(trimmed)) tryAt.delete(indent);
    if (/^class\s/.test(trimmed)) { emit('__note("a class definition is not modelled; its methods and attributes do not exist, so using the class gives wrong results");'); classSkip = indent; continue; }
    // try / except / else / finally become __try { } __except (A, B) __as e { } __else { } __finally { }; the engine runs them (see PyException)
    if (/^try\s*:$/.test(trimmed)) { emit('__try {'); indentStack.push(indent + 4); frames.push(false); tryAt.add(indent); continue; }
    if (/^except\b.*:$/.test(trimmed) && tryAt.has(indent)) {
      const em = /^except\s*(?:(\([^()]*\)|[A-Za-z_][\w.]*)\s*(?:as\s+([A-Za-z_]\w*))?)?\s*:$/.exec(trimmed);
      if (!em) { emit('__note("this except form is not modelled; the handler never matches");'); emit('__except (__NoSuchException) {'); indentStack.push(indent + 4); frames.push(false); continue; }
      const types = em[1] ? em[1].replace(/^\(|\)$/g, '').split(',').map((x) => x.trim()).filter(Boolean) : [];
      emit(`__except (${types.join(', ')})${em[2] ? ` __as ${em[2]}` : ''} {`); indentStack.push(indent + 4); frames.push(false); continue;
    }
    if (/^finally\s*:$/.test(trimmed) && tryAt.has(indent)) { emit('__finally {'); indentStack.push(indent + 4); frames.push(false); tryAt.delete(indent); continue; }
    if (trimmed === 'else:' && tryAt.has(indent)) { emit('__else {'); indentStack.push(indent + 4); frames.push(false); continue; }
    // `a in b` and `a not in b` become calls (the operands are a name, index, number, string or flat list literal)
    let inSrc = trimmed;
    if (!/^for\b/.test(trimmed)) {
      const strs: string[] = [];
      let masked = '';
      for (let i = 0, q = ''; i < trimmed.length; i++) {
        const c = trimmed[i];
        if (q) { strs[strs.length - 1] += c; if (c === '\\' && i + 1 < trimmed.length) strs[strs.length - 1] += trimmed[++i]; else if (c === q) { q = ''; masked += '\u0001' + (strs.length - 1) + '\u0001'; } continue; }
        if (c === '"' || c === "'") { q = c; strs.push(c); continue; }
        masked += c;
      }
      // a string prefix (b, r, u and the two-character rb/br forms) belongs to the literal after it, so the placeholder branch
      // comes first: b"abc" is masked to the identifier b followed by a placeholder, and matching the bare b as the operand
      // is what made `b"ab" in b"abc"` read 0 while the same form with a name on the right worked
      const A = '(?:(?:[bBrRuU]{1,2})?\\u0001\\d+\\u0001|[A-Za-z_][\\w.]*(?:\\[[^\\[\\]]*\\])*|-?\\d+(?:\\.\\d+)?)';
      // a text literal that a method is called on is not the operand either: f"abc" becomes "abc".format() before this stage, and
      // taking the literal as the operand left the .format() call applied to the true/false value, which printed 0 with no notice
      const Bx = '(?:(?:[bBrRuU]{1,2})?\\u0001\\d+\\u0001(?![\\w.]|\\s*[.(\\[])|[A-Za-z_][\\w.]*(?:\\[[^\\[\\]]*\\])*(?![\\w.]|\\s*\\(|\\u0001)|\\[[^\\[\\]]*\\])';
      // an operand followed by an arithmetic operator is not the whole right operand: taking it here left the operator outside
      // and multiplied the membership ANSWER (`1 in [0] * 3` became __in(1, [0]) * 3 and printed 0 where python3 answers False,
      // silently). The lookahead hands the chain to pyRewriteInLeft below, which takes it whole.
      // every operator that can follow the operand is listed, not just the four this rewrite can compute: `<<`, `>>`, `&`, `|`,
      // `^` and a float repetition count raise TypeError in python3, and taking the operand alone applied the operator to the
      // membership ANSWER instead (`print(1 in [0] << 1)` printed 0 with nothing on the bus). `**` and `//` arrive here as `$`
      // and `@` (rewritten to them before this stage), so those are the two tokens the lookahead has to name.
      const re = new RegExp('(?<![\\w.\\]\\u0001])(' + A + ')\\s+(not\\s+)?in\\s+(' + Bx + ')(?!\\s*(?:<<|>>|[+\\-*/%&|^$@]))', 'g');
      // `x in range(...)`: range() has no value in this transpiler (a range call in expression position is not modelled at
      // all), so the test is rewritten to __inr(x, args) and the membership is computed from start/stop/step at run time. The
      // same statement-boundary guard as the rewrite below, so an `in` that is not a membership test is left alone.
      const rangeRe = new RegExp('(?<![\\w.\\]\\u0001])(' + A + ')\\s+(not\\s+)?in\\s+range\\s*\\(([^()]*)\\)', 'g');
      const guarded = (text: string, rx: RegExp, make: (a: string, n: string, b: string, m0: string) => string): string => text.replace(rx, (m0, a, n, b, off: number) => { const pre = text.slice(0, off).trimEnd(); return /^(?:and|or|not|if|else|return|lambda|is|while|elif|assert|yield|in)$/.test(a) || !(pre === '' || /[(\[{,=<>!:;]$/.test(pre) || /(?:^|[^\w.])(?:and|or|not|if|else|return|lambda|is|while|elif|assert|yield|print)$/.test(pre)) ? m0 : make(a, n, b, m0); });
      // `x in (1, 2)` / `x in {k: 1}` / `x in {1, 2}`: a tuple literal tests its elements, a dict literal its keys and a
      // set literal its elements. A tuple or dict value cannot be built here, so the literal is split at rewrite time into
      // plain items and the test becomes one equality comparison per item through __inseq. Anything with a parenthesis or
      // brace inside an item is left to the old path, which raises the not-modelled notice: that keeps this to scalars.
      // A brace literal is split at commas outside every bracket pair and parenthesis, and what is compared is the key (a
      // set has no key, so its element is one). A parenthesised key or element is a tuple only when it holds a comma outside
      // those pairs; a tuple key (`x in {(1, 2): 3}`) split into a plain comparison answered True where python3 answers
      // False - a loud skip turning into a silent wrong answer, measured on fe848750 - so it returns the match untouched
      // and the old loud path takes it. A list literal key or element is unhashable in python3 and does the same.
      // A value is never compared, so it is not evaluated either: `x in {'k': f()}` answers on its key and does not call f(),
      // and `x in {1: f(2, 3)}` does not call it, where python3 calls it once. That divergence is deliberate and pinned.
      const seqItems = (inner: string): string[] => { // split at commas outside a bracket pair or a parenthesis
        const items: string[] = []; let depth = 0; let cur = '';
        for (const ch of inner) {
          if (ch === '[' || ch === '(') depth++;
          else if (ch === ']' || ch === ')') depth = Math.max(0, depth - 1);
          if (ch === ',' && depth === 0) { items.push(cur); cur = ''; continue; }
          cur += ch;
        }
        items.push(cur);
        return items.map((s) => s.trim()).filter((s) => s !== '');
      };
      const topColon = (item: string): number => { // the colon that separates a dict key from its value, -1 for a set item
        let depth = 0;
        for (let i = 0; i < item.length; i++) {
          const ch = item[i];
          if (ch === '[' || ch === '(') depth++;
          else if (ch === ']' || ch === ')') depth = Math.max(0, depth - 1);
          else if (ch === ':' && depth === 0) return i;
        }
        return -1;
      };
      const hasTopComma = (t: string): boolean => { // a comma outside every bracket pair and parenthesis
        let depth = 0;
        for (const ch of t) {
          if (ch === '[' || ch === '(') depth++;
          else if (ch === ']' || ch === ')') depth = Math.max(0, depth - 1);
          else if (ch === ',' && depth === 0) return true;
        }
        return false;
      };
      const wholeGroup = (t: string): string | null => { // the inside of `( ... )` when the whole text is one such group
        if (!t.startsWith('(') || !t.endsWith(')')) return null;
        let depth = 0;
        for (let i = 0; i < t.length; i++) {
          const ch = t[i];
          if (ch === '(') depth++;
          else if (ch === ')') { depth--; if (depth === 0 && i < t.length - 1) return null; }
        }
        return depth === 0 ? t.slice(1, -1) : null;
      };
      // what a brace literal contributes: a dict its keys, a set its elements. A parenthesised group is a tuple only when it
      // holds a comma outside every bracket pair and parenthesis, and then it cannot be compared here: a tuple key returns
      // null, so the line takes the old loud path, while a tuple element contributes nothing because a scalar is never equal
      // to a tuple. A group without a comma is not a tuple in python either, so `(1)` is the scalar 1 and `(f())` is the
      // call's value. A leading bracket is a list literal, which python3 refuses as a key or an element.
      const bracePlan = (raw: string[], left: string): string[] | null => {
        // a literal on the left cannot be a tuple, so a tuple element cannot match it; a name can, and dropping the element
        // there answered False where python3 answers True (`k = (1, 2)` / `k in {(1, 2)}`), measured on 71a5cfec
        // exactly four classes: a decimal number, a text literal (masked to \u0001n\u0001), a bytes literal (b + the mask), and
        // True / False. Anything else - a name, a subscript, a call - may hold a tuple, so it stays loud.
        const leftIsLiteral = /^-?\d+(?:\.\d+)?$/.test(left) || /^\u0001\d+\u0001$/.test(left)
          || /^[bB]\u0001\d+\u0001$/.test(left) || /^(?:True|False)$/.test(left);
        const out: string[] = [];
        for (const it of raw) {
          const colon = topColon(it);
          const isDict = colon >= 0;
          let k = (isDict ? it.slice(0, colon) : it).trim();
          for (let g = wholeGroup(k); g !== null; g = wholeGroup(k)) k = g.trim(); // ((1, 2)) is the tuple (1, 2)
          if (k === '') { // the empty tuple: it cannot equal anything, but a dict key or a name on the left stays loud
            if (isDict || !leftIsLiteral) return null;
            continue; // dropping it must not drop the other items with it, which is what an empty item used to do
          }
          if (hasTopComma(k)) { // a tuple
            if (isDict) return null; // a tuple key stays on the loud path
            if (/[[\]]/.test(k) || !leftIsLiteral) return null; // unhashable in python3, or the left operand may be a tuple
            continue; // a scalar is never equal to a tuple, so the element cannot match
          }
          if (/^\[/.test(k)) return null;
          out.push(k);
        }
        return out;
      };
      // a tuple or set literal followed by an operator (`x in (0, 1) * 2`) must not be split into __inseq(...) with the `* 2`
      // left outside: that multiplied the membership answer and printed 2 where python3 answers True, silently. The lookahead
      // sends the whole form to the loud path instead, which is wrong out loud rather than wrong in silence.
      const tupleRe = new RegExp('(?<![\\w.\\]\\u0001])(' + A + ')\\s+(not\\s+)?in\\s+\\(([^()]*)\\)(?!\\s*[+\\-*/%])', 'g');
      const braceRe = new RegExp('(?<![\\w.\\]\\u0001])(' + A + ')\\s+(not\\s+)?in\\s+\\{([^{}]*)\\}(?!\\s*[+\\-*/%])', 'g');
      // a call and a nested list literal have a value here: a call returns whatever it returns (a list, a text), and a list
      // of lists builds a list whose elements are lists. Both used to fall to the raw path, where the left operand was
      // printed as the answer with a notice; both are handed to __in now and computed. range(...) stays with __inr, which
      // owns its own errors, and the lookahead keeps a call that is only part of a longer operand (`f().append`) out.
      const callOrList = '(?:(?!range\\b)[A-Za-z_][\\w.]*(?:\\[[^\\[\\]]*\\])*\\([^()]*\\)|\\[(?:[^\\[\\]]*\\[[^\\[\\]]*\\][^\\[\\]]*)+\\])(?![\\w.])';
      // an arithmetic chain as the right operand (`x in [0] * 3`, `x in "ab" + "c"`, `x in f() + [1]`): python binds `in`
      // looser than + - * / %, and every operand here is a form this rewrite already takes, so the chain is handed to __in
      // whole and the ordinary expression rewrite builds it. Numbers are added as operands because a repetition count is one.
      // Nothing else widens: a call that is only part of a longer operand (`f().append`) and a name followed by a subscript
      // are still excluded by the atoms themselves, and a parenthesised group is not an atom here (a tuple is not modelled).
      // the number operand is an INTEGER: a repetition count is one, and `x in [0] * 3.0` raises TypeError in python3, so a
      // float must not be taken as a chain here (it goes to the loud path).
      const arithAtom = '(?:' + Bx + '|' + callOrList + '|-?\\d+(?![\\d.]))';
      const arithRhs = arithAtom + '(?:\\s*[+\\-*/%]\\s*' + arithAtom + ')+';
      const seqMakeFor = (isBrace: boolean) => (a: string, n: string, b: string, m0: string): string => { // b is the text between the delimiters
        const raw = seqItems(b);
        if (!isBrace && raw.length === 1 && !/,\s*$/.test(b)) return `${a}${n ? ' not' : ''} in (${b})`; // (expr) is not a tuple
        const items = isBrace ? bracePlan(raw, a) : raw;
        if (items === null) return m0; // a tuple key or a list literal: the old loud path takes it
        return `${n ? '!' : ''}__inseq(${a}${items.length ? ', ' + items.join(', ') : ''})`;
      };
      if (!unterminatedString(trimmed)) {
        const withRange = guarded(masked, rangeRe, (a, n, b) => `${n ? '!' : ''}__inr(${a}, ${b})`);
        const withSeq = guarded(guarded(withRange, tupleRe, seqMakeFor(false)), braceRe, seqMakeFor(true));
        // the same operator guard on this stage's right operand: without it the operand alone still matched here and the operator
        // was applied to the membership answer, which is the whole defect this stage exists to avoid.
        const afterM = pyRewriteInLeft(guarded(withSeq, re, (a, n, b) => `${n ? '!' : ''}__in(${a}, ${b})`), new RegExp('^\\s*(?:' + arithRhs + '|' + Bx + '|' + callOrList + ')(?!\\s*(?:<<|>>|[+\\-*/%&|^$@]))'));
        inSrc = afterM.replace(/\u0001(\d+)\u0001/g, (_m, k) => strs[Number(k)]);
        // an `in` the rewrite could not take (a tuple, dict, slice, nested list or computed right operand, or a second `in` of a chain) would evaluate as something else: say so
        const leftover = afterM.replace(/__in\([^()]*\)(\s+(?:not\s+)?in(?![\w.]))?/g, ' '); // a chain of in links is computed by the chain stage
        if (!/(?<![\w.])for\s/.test(afterM) && /(?<![\w.])in(?![\w.])/.test(leftover)) {
          // name the shape when the right operand is a call on a literal: an f-string is expanded to "...".format() before this stage,
          // and the generic wording below would leave the reader looking for a tuple or a chain
          const fmtRhs = /(?<![\w.])in\s+(?:[bBrRuU]{1,2})?\u0001\d+\u0001\s*\.\s*format\s*\(/.test(leftover);
          // A while header with one unmodelled in test cannot be modelled and cannot be emitted as C either: the raw line
          // stops the C parser there and every later statement in the program silently does not run. So the whole loop is
          // skipped, body included, the same way a for over a dict/set literal is, and the notice says the loop did not run
          // rather than only that the value was wrong. A chain (two or more in links) is evaluated correctly today, so it is
          // left alone: the count below is what tells the two apart, and a test pins that it keeps running.
          const inLinks = (afterM.match(/(?<![\w.])in(?![\w.])/g) ?? []).length;
          if (inLinks === 1 && /^while\b/.test(trimmed)) {
            emit('__note("an in test with this operand form (a call, a tuple, a dict, a slice, a nested list, a chain or a computed value) is not modelled; the while loop was skipped, so its body did not run");');
            forSkip = indent;
            continue;
          }
          emit(fmtRhs
            ? '__note("a .format() call as the right operand of in is not modelled (an f-string is expanded to one before this stage); its value is wrong");'
            : '__note("an in test with this operand form (a call, a tuple, a dict, a slice, a nested list, a chain or a computed value) is not modelled; its value is wrong");');
        }
      }
    }
    // x = A if C else B  /  return A if C else B  ->  the conditional operator; any other use of a conditional expression is named
    // a conditional expression (A if C else B) becomes the conditional operator, at any nesting depth: balanced parentheses, string literals left alone
    // (the statement's own top level is converted only for `name = ...` and `return ...`); a form still holding if/else outside strings is named loudly
    if (!/^else\b/.test(trimmed) && /\sif\s.+\selse\s/.test(inSrc)) {
      const maskStr = (t: string): string => { let o = ''; for (let k = 0, q = ''; k < t.length; k++) { const c = t[k]; if (q) { o += '\u0001'; if (c === '\\' && k + 1 < t.length) { o += '\u0001'; k++; } else if (c === q) q = ''; } else if (c === '"' || c === "'") { q = c; o += '\u0001'; } else o += c; } return o; };
      const splitTop = (m: string): number[] => { const cuts: number[] = []; for (let k = 0, d = 0; k < m.length; k++) { const c = m[k]; if ('([{'.includes(c)) d++; else if (')]}'.includes(c)) d--; else if (c === ',' && d === 0) cuts.push(k); } return cuts; };
      const tern = (e: string, top: boolean): string => {
        const m = maskStr(e);
        let e2 = '';
        for (let i = 0; i < e.length; i++) {
          if (m[i] !== '(') { e2 += e[i]; continue; }
          let d = 0, j = i;
          for (; j < e.length; j++) { if (m[j] === '(') d++; else if (m[j] === ')' && --d === 0) break; }
          if (j >= e.length) { e2 += e.slice(i); break; }
          const inner = e.slice(i + 1, j), im = maskStr(inner), cuts = splitTop(im);
          let from = 0; const parts: string[] = [];
          for (const c of [...cuts, inner.length]) { parts.push(tern(inner.slice(from, c), true)); from = c + 1; }
          e2 += '(' + parts.join(',') + ')'; i = j;
        }
        if (!top) return e2;
        const m2 = maskStr(e2);
        let ifAt = -1, elseAt = -1;
        for (let k = 0, d = 0; k < m2.length; k++) {
          const c = m2[k];
          if ('([{'.includes(c)) d++; else if (')]}'.includes(c)) d--;
          else if (d === 0 && /\s/.test(c)) { if (ifAt < 0 && /^\s+if\s/.test(m2.slice(k))) ifAt = k; else if (ifAt >= 0 && elseAt < 0 && /^\s+else\s/.test(m2.slice(k))) elseAt = k; }
        }
        if (ifAt < 0 || elseAt < 0) return e2;
        const X = e2.slice(0, ifAt), C = e2.slice(ifAt, elseAt).replace(/^\s+if\s/, ''), Y = tern(e2.slice(elseAt).replace(/^\s+else\s/, ''), true);
        return `((${C.trim()}) ? (${X.trim()}) : (${Y.trim()}))`;
      };
      // a lambda body (and any header's own top level) is not converted: the line keeps its if/else and is named below
      if (!/lambda/.test(inSrc)) { const sm = /^((?:[A-Za-z_]\w*\s*=(?!=)|return)\s*)(.*)$/.exec(inSrc); inSrc = sm ? sm[1] + tern(sm[2], true) : tern(inSrc, false); }
      if (/\sif\s.+\selse\s/.test(maskStr(inSrc))) emit('__note("a conditional expression (A if C else B) in this form is not modelled; its value is wrong");');
    }
    // a tuple literal is a value now: __tuple(...) builds the PyTuple the runtime models (see rewriteTuples)
    inSrc = rewriteTuples(inSrc);
    // dict/set literals and tuples are not modelled: say so instead of running them as something else
    // A dict/set literal cannot be modelled and cannot be emitted as C either: the raw line would stop the C parser there and
    // the whole rest of the program would silently not run. The note is raised and the statement is skipped, so the rest runs.
    let dictStmt = false;
    if (!/^(for|while|if|elif|else|def|class|import|from|except|try|finally)\b/.test(trimmed)) {
      const parts: string[] = [];
      mapOutsideStrings(trimmed, (c) => { parts.push(c); return c; });
      const code = parts.join(' ');
      // a dict/set literal or a tuple that the in rewrite consumed as the right operand of an in test is not an unmodelled
      // value any more: the test carries it (__inseq), so neither the statement skip nor the value note applies to it.
      const inSrcParts: string[] = [];
      mapOutsideStrings(inSrc, (c) => { inSrcParts.push(c); return c; });
      const inSrcCode = inSrcParts.join(' ');
      const seqConsumed = /__inseq\(/.test(inSrc) && !/[{}]/.test(inSrcCode);
      if (/[{}]/.test(code) && !seqConsumed) {
        // A line that holds more than one statement is skipped whole, whichever side of the literal the other statement is
        // on, so the notice says that instead of naming a direction it cannot see.
        const wholeLine = (() => { let d = 0; for (const ch of code) { if ('([{'.includes(ch)) d++; else if (')]}'.includes(ch)) d--; else if (ch === ';' && d === 0) return true; } return false; })();
        emit(`__note("a dict or set literal ({...}) is not modelled; ${wholeLine ? 'the whole line was skipped' : 'the statement was skipped'}");`);
        dictStmt = true;
      }
      const topComma = (t: string, base: number): boolean => { let d = base; for (const ch of t) { if ('([{'.includes(ch)) d++; else if (')]}'.includes(ch)) d--; else if (ch === ',' && d === 0) return true; } return false; };
      const am = /^([^=()[\]{}]*?)=(?!=)(.*)$/.exec(code);
      const rm = /^return\s+(.*)$/.exec(code);
      const rhs = am ? am[2].trim() : rm ? rm[1].trim() : '';
      // a parenthesised group with a top-level comma that is not a call's argument list or a subscript is a tuple, wherever it sits (`assert (1, 2)`, `x in (1, 2)`, `print((1, 2))`)
      const tupleCode = rewriteTuples(code);
      const tupleGroup = (t: string): string | null => {
        const stack: Array<{ group: boolean; comma: boolean; at: number }> = [];
        for (let k = 0; k < t.length; k++) {
          const ch = t[k];
          if (ch === '(') {
            let q = k - 1; while (q >= 0 && t[q] === ' ') q--;
            let word = ''; { let w = q; while (w >= 0 && /\w/.test(t[w])) w--; word = t.slice(w + 1, q + 1); }
            const afterValue = q >= 0 && (/[\])]/.test(t[q]) || (/\w/.test(t[q]) && !/^(in|not|and|or|is|return|if|elif|while|assert|else|yield|lambda)$/.test(word)));
            stack.push({ group: !afterValue, comma: false, at: k });
          } else if (ch === '[' || ch === '{') stack.push({ group: false, comma: false, at: k });
          else if (ch === ')' || ch === ']' || ch === '}') { const top = stack.pop(); if (top && top.group && top.comma) return t.slice(top.at + 1, k); }
          else if (ch === ',' && stack.length) stack[stack.length - 1].comma = true;
        }
        return null;
      };
      const tupleGroupInner = tupleGroup(tupleCode);
      // a group holding a lambda is not a tuple, but a group holding a lambda AND other items is: `(1, lambda a, b: a)`
      const parenTuple = tupleGroupInner !== null && !tupleIsLambdaOnly(tupleGroupInner);
      const pa = splitPlainAssign(tupleCode);
      const tam = /^([^=()[\]{}]*?)=(?!=)(.*)$/.exec(tupleCode);
      const rmT = /^return\s+(.*)$/.exec(tupleCode);
      // every clause reads the converted text, so a literal that became __tuple(...) raises no note; an unpacking target,
      // a for loop over a tuple and a tuple in a form this slice does not model keep theirs
      // a lambda's parameter comma is not a tuple, in the value note as in the rewrite
      const lam = tupleIsLambdaOnly;
      const tupleNote = (tam && !lam(tam[2].trim()) && (tam[1].includes(',') || topComma(tam[2], 0))) || (pa && (topComma(pa.lhs, 0) || (!lam(pa.rhs.trim()) && topComma(pa.rhs, 0)))) || (rmT && !lam(rmT[1].trim()) && topComma(rmT[1], 0)) || parenTuple;
      if (tupleNote && guardOn('tuple-note') && !(seqConsumed && tupleGroupInner === null)) emit('__note("a tuple (a, b = ... , (1, 2) or return a, b) is not modelled; its values are wrong");');
    }
    // a comprehension or generator is not modelled
    if (!/^for\b/.test(trimmed)) {
      let comp = false;
      mapOutsideStrings(trimmed, (code) => { if (/\bfor\b/.test(code)) comp = true; return code; });
      if (comp) emit('__note("a comprehension or generator expression ([x for x in ...]) is not modelled; its result is wrong");');
    }
    // f-strings, print(sep=/end=), keyword arguments to a program function and `del` are not modelled by the C parser: say so
    {
      const parts: string[] = [];
      mapOutsideStrings(trimmed, (c) => { parts.push(c); return c; });
      const code = parts.join(' ');
      if (/(?<![\w'"])[fF][rR]?(['"])/.test(trimmed) && !unterminatedString(trimmed)) emit('__note("an f-string (f\'...{x}...\') is not modelled; its text is wrong");');
      for (const n of prefixedLiteralNotes(trimmed)) emit(`__note(${JSON.stringify(n)})`);
      if (/^print\(/.test(trimmed) && /\b(sep|end|file|flush)\s*=(?!=)/.test(code)) emit('__note("print() keyword arguments (sep=, end=) are not modelled; they are printed as ordinary values");');
      if (/(?<![\w.])(?:max|min)\s*\((?:[^()]|\([^()]*\))*\b(?:key|default)\s*=(?!=)/.test(code)) emit('__note("max()/min() with key= or default= is not modelled; the keyword is read as an extra value, so the result is wrong");');
      if (!/^(def|class)\b/.test(trimmed)) { const m = /\b([A-Za-z_]\w*)\s*\((?:[^()]|\([^()]*\))*\b[A-Za-z_]\w*\s*=(?!=)/.exec(code); if (m && pyDefNames.has(m[1])) emit('__note("a keyword argument in a call to a function defined in the program is not modelled; arguments are bound by position, so the values can be wrong");'); }
      if (/^del\b/.test(trimmed) && !/^del\s+[A-Za-z_]\w*\s*\[[^\[\]:]+\]\s*$/.test(trimmed)) emit('__note("this del form is not modelled; nothing was deleted");');
      // A repeat count that is a float literal is refused before it prints anything, so the note about how such a value prints
      // would be a second notice for one refusal: one refusal, one note. The question is asked of the same pattern the refusal
      // uses, so a line the rewrite does not refuse keeps its note.
      if (!floatLiteralRepeatCount(rewriteLists(trimmed).text) && /(?<![\w.])(?:\d+\.?\d*|\.\d+)[eE][+-]?\d+/.test(code)) emit('__note("a float literal in exponent form (1e3): the simulator keeps no int/float types, so a whole-number value prints without the .0 MicroPython prints");');
    }
    // `del x[i]` on a list is x.pop(i); 1_000 and 0o17 literals; math.pi and math.e
    if (/^del\s+[A-Za-z_]\w*\s*\[[^\[\]:]+\]\s*$/.test(trimmed)) inSrc = inSrc.replace(/^del\s+([A-Za-z_]\w*)\s*\[([^\[\]:]+)\]\s*$/, '$1.pop($2)');
    inSrc = mapOutsideStrings(inSrc, (code) => code
      .replace(/(?<=\d)_(?=\d)/g, '')
      .replace(/(?<![\w.])0[oO]([0-7]+)\b/g, (_m, d) => String(parseInt(d, 8)))
      .replace(/\bmath\.pi\b/g, '3.141592653589793')
      .replace(/\bmath\.inf\b/g, '__mconst(1)')
      .replace(/\bmath\.nan\b/g, '__mconst(0)')
      .replace(/\bmath\.e\b/g, '2.718281828459045')
      .replace(/\bmath\.tau\b/g, '6.283185307179586'));
    if (mathMods.size || mathNames.size) {
      inSrc = mapOutsideStrings(inSrc, (code) => {
        let c2 = code;
        for (const mod of mathMods) c2 = c2.replace(new RegExp(`(?<![\\w.])${mod}\\.(pi|e|tau|inf|nan)\\b`, 'g'), (_m, k: string) => MATH_CONSTS[k]);
        for (const [n, r] of mathNames) c2 = c2.replace(new RegExp(`(?<![\\w.])${n}(?!\\w)(?!\\s*=(?!=))`, 'g'), r);
        return c2;
      });
    }
    // keyword mapping touches code only, never the text inside a string literal
    let line = mapOutsideStrings(inSrc, (code) => code
      .replace(/\bNone\b/g, '__None')
      .replace(/\bis\s+not\b/g, '!==')
      .replace(/\bis\b/g, '===')
      .replace(/\band\b/g, '&&')
      .replace(/\bor\b/g, '||')
      .replace(/\bnot\s+/g, '\u0002'));
    pyChainCallSkipped = false;
    line = rewriteNotAndChains(line);
    if (pyChainCallSkipped) emit('__note("a chained comparison whose middle operand calls a program function is not modelled (the call would run twice); its value is wrong");');
    {
      const lr = rewriteLists(line);
      if (lr.text !== line) {
        // The count is refused here when it is a float literal in any form python3's grammar allows, because a JS number has no
        // float-ness left to check at runtime (`2.0` is `2`): digits with a point (`2.0`, `2.`, `.5`), an exponent (`1e2`,
        // `2.0e1`), either with a sign or underscores, and any of those wrapped in parentheses. A computed float - a division, a
        // call, a name - is not a literal and reaches the refusal in repeatList instead. This is an approximation and says so:
        // a float that arrives by any other route is only refused when the runtime still has a value to test.
        line = lr.text.replace(REPEAT_CALL, (m, body: string, raw: string) => {
          if (isFloatLiteralCount(raw)) { emit('__note("a list repeats only by a whole number (TypeError in MicroPython); 0 was used");'); return '0'; }
          // `[1] * [2]` is already two __list calls by the time this runs: the right-hand one is not a count, and taking it as
          // one would turn a list-by-list repeat into a list-length repeat instead of leaving it to the runtime's refusal.
          if (/^__list(re[pc])?\(/.test(raw.trim())) return m;
          // A count read from a number attribute (`n.real`) cannot be refused here or at
          // runtime. A number METHOD is a different case now: bit_length is modelled and anything else on a number is
          // refused with a sentence in invokeMethod, so a method call is not this note's business - the note is only for a
          // bare attribute, whose value the type model cannot see.
          // runtime: the simulator keeps no int/float types, so it does not know whether that attribute is a whole number -
          // `n.real` is an int when n is an int and a float when n is a float or complex - and refusing would over-refuse the
          // working program. The honest answer is the value plus the note that the type was never modelled, which is what the
          // shortfall note below says. Before this pattern existed, the note came from the pattern matching `n` alone and
          // leaving `.real` behind, so the note described an attribute access on a list rather than the unmodelled count.
          if (/^[+-]?[A-Za-z_]\w*\.[A-Za-z_]\w*$/.test(raw.trim())) emit('__note("a repeat count read from a number attribute (n.real) is not modelled: the simulator keeps no int/float types, so it cannot tell whether the count is a whole number, and the value printed here may differ from python3; the simulator did not model this fully");');
          return `__listrep(__list(${body}), ${raw})`;
        });
      }
      if (lr.slice) emit('__note("slicing a list or string (x[a:b]) is not modelled; the value printed here is not the slice");');
    }
    // for x in (a, b):  ->  the tuple's items as values, at any depth, so `for i in ((1, 2), 3)` binds (1, 2) and then 3 and
    // `for i in (((1, 2), (3, 4)), 5)` binds ((1, 2), (3, 4)) and then 5, as python does. Before this the header literal was not
    // a name, so the line reached the C-ish parser, which walked the items flat and printed 1 and 2 for `for i in ((1, 2), 3)`
    // and 0 for `for i in (lambda: 1,)`, both silently. A header holding a lambda, a dict, a set or a slice cannot be converted
    // item by item, so the whole loop is skipped loudly instead. A header with no top-level comma is not a tuple and is left to
    // the paths below, which already answer `for i in (x)` the way python3 does.
    {
      const ft = /^for\s+([A-Za-z_]\w*)\s+in\s+(\(.*\))\s*:$/.exec(line);
      if (ft && guardOn('for-header-tuple') && !ft[2].startsWith('__tuple(') && !ft[2].startsWith('__list(')) {
        const inner = ft[2].slice(1, -1);
        // A header item that is itself a group is converted the same way at every depth, so ((1, 2), (3, 4)) is one item
        // holding two tuples rather than four numbers, and an empty group is the empty tuple. A group with no top-level comma
        // is not a tuple and keeps its parentheses.
        const convItem = (raw: string): string => {
          const s = raw.trim();
          if (!/^\(.*\)$/.test(s)) return s;
          const i2 = s.slice(1, -1);
          const parts = pySplitTopLevel(i2).map((x) => x.trim()).filter((x) => x !== '');
          if (parts.length === 0) return '__tuple()';
          const held = parts.map(convItem).join(', ');
          return tupleTopComma(i2) >= 0 ? `__tuple(${held})` : `(${held})`;
        };
        const items = pySplitTopLevel(inner).map((s) => s.trim()).filter((s) => s !== '');
        const masked = pyBlankText(inner);
        const blocked = /\blambda\b/.test(masked) || /[:{}]/.test(masked) || items.some((s) => /^[[{]/.test(s));
        if (blocked) {
          emit('__note("a for loop over a tuple whose items are not plain literals (a lambda, a dict, a set or a slice) is not modelled; the loop was skipped, so its body did not run");');
          forSkip = indent;
          continue;
        }
        // a top-level comma is what makes the group a tuple: (1,) is a one-item tuple and must still iterate once, while (x) is
        // just a parenthesised value and is left to the name path below
        if (tupleTopComma(inner) >= 0) {
          const converted = items.map(convItem);
          const hid = `__fi${forN++}`;
          const sid = `__fs${forN++}`;
          if (defDepth === 0) modAssigned.add(ft[1]);
          emit(`${sid} = __tuple(${converted.join(', ')});`);
          emit(`for (int ${hid} = 0; ${hid} < len(${sid}); ${hid}++) {`);
          indentStack.push(indent + 4);
          frames.push(false);
          emit(`${ft[1]} = ${sid}[${hid}];`);
          continue;
        }
      }
    }
    // for x in name:  ->  iterate by index
    {
      const fi = /^for\s+([A-Za-z_]\w*)\s+in\s+([A-Za-z_]\w*)\s*:$/.exec(line);
      if (fi && !/^range$/.test(fi[2])) {
        const hid = `__fi${forN++}`;
        if (defDepth === 0) modAssigned.add(fi[1]);
        emit(`for (int ${hid} = 0; ${hid} < len(${fi[2]}); ${hid}++) {`);
        indentStack.push(indent + 4);
        frames.push(false);
        emit(`${fi[1]} = ${fi[2]}[${hid}];`);
        continue;
      }
      // for i, v in enumerate(xs[, start]):  with two plain names and xs a plain name, a list literal or a tuple literal.
      // The iterable is read once into a hidden name (python holds the object it was given, so a rebinding of xs in the body
      // does not move the loop) and indexed by a hidden counter; the length is read at each step, as python's list iterator does.
      // Every other enumerate shape keeps the loud note below.
      const fe = /^for\s+([A-Za-z_]\w*)\s*,\s*([A-Za-z_]\w*)\s+in\s+enumerate\((.+)\)\s*:$/.exec(line);
      if (fe) {
        const eargs = pySplitTopLevel(fe[3]).map((a) => a.trim());
        const startArg = eargs.length === 2 ? eargs[1].replace(/^start\s*=\s*/, '') : '0';
        let src = eargs[0];
        if (/^\(.*\)$/.test(src) && !src.startsWith('__list(') && pySplitTopLevel(src.slice(1, -1)).length > 1) src = `__list(${src.slice(1, -1)})`;
        const plain = /^[A-Za-z_]\w*$/.test(src) || src.startsWith('__list(');
        // python raises TypeError for a float start; the runtime keeps no float flag on values, so a start that is visibly float (a decimal,
        // float(), math., a division, or a name assigned such a value) is left to the loud note, and any other start is checked when it runs
        const startWords = maskIntCalls(startArg).match(/[A-Za-z_]\w*/g) ?? [];
        const startFloat = looksFloat(startArg) || startWords.some((w) => floatNames.has(w));
        if (eargs.length >= 1 && eargs.length <= 2 && plain && !startFloat && !/\bfor\b/.test(pyBlankText(fe[3])) && fe[1] !== fe[2]) {
          const hid = `__fi${forN++}`;
          const tid = `__it${forN++}`;
          const sid = `__st${forN++}`;
          emit(`${tid} = ${src};`); // python evaluates the iterable first, then the start
          emit(`${sid} = ${startArg};`);
          emit(`if (${sid} != (int)(${sid})) { ${noteAt("enumerate() was given a start that is not a whole number; python raises a TypeError here, and this run counts from it anyway", lineNo + 1)}; }`);
          if (defDepth === 0) { modAssigned.add(fe[1]); modAssigned.add(fe[2]); }
          emit(`for (int ${hid} = 0; ${hid} < len(${tid}); ${hid}++) {`);
          indentStack.push(indent + 4);
          frames.push(false);
          emit(`${fe[1]} = ${hid} + ${sid};`);
          emit(`${fe[2]} = ${tid}[${hid}];`);
          continue;
        }
      }
      // for a, b in zip(P, Q):  and  for a, b, c in zip(P, Q, R):  with as many distinct plain names as iterables (2 or 3), and each
      // iterable a plain name, a list literal or a tuple literal. Python evaluates the arguments left to right, once, before the loop;
      // each goes into its own hidden name (zip holds the objects it was given, so a rebinding in the body does not move the loop).
      // Every step re-reads the live lengths and the loop stops at the shortest, as zip over list iterators does.
      // Every other zip shape keeps the loud note below.
      const fz = /^for\s+([A-Za-z_]\w*)\s*,\s*([A-Za-z_]\w*)(?:\s*,\s*([A-Za-z_]\w*))?\s+in\s+zip\((.+)\)\s*:$/.exec(line);
      if (fz) {
        const targets = [fz[1], fz[2], fz[3]].filter((t): t is string => !!t);
        const zargs = pySplitTopLevel(fz[4]).map((a) => a.trim());
        const wholeGroup = (t: string): boolean => { // t is one bracket group from its first character to its last
          let d = 0, q = '';
          for (let k = 0; k < t.length; k++) { const c = t[k]; if (q) { if (c === q) q = ''; continue; } if (c === '"' || c === "'") { q = c; continue; } if (c === '(') d++; else if (c === ')') { d--; if (d === 0 && k < t.length - 1) return false; } }
          return d === 0;
        };
        const seqOf = (a: string): string | null => {
          if (/^[A-Za-z_]\w*$/.test(a)) return a;
          if (a.startsWith('__list(') && a.endsWith(')') && wholeGroup(a.slice(6))) return a;
          if (a.startsWith('(') && a.endsWith(')') && wholeGroup(a) && pySplitTopLevel(a.slice(1, -1)).length > 1) return `__list(${a.slice(1, -1)})`;
          return null;
        };
        // range(stop), range(start, stop) or range(start, stop, step) as an argument: the step a nonzero integer literal, start and stop
        // plain integer expressions (names, integers, + - * and len(name)); anything else keeps the loud note. Python evaluates range()
        // once, where it stands in the argument list, so start and stop go into hidden names at that point and a later rebinding of
        // n in the body does not move the loop.
        const intExpr = (e: string): boolean => {
          // len(name) is a whole number, so its call is opened up to the name: the name is checked like any other, and a bare
          // `len` (a TypeError in python) stays a word and goes loud. Every other call (float(2), int(x), f()) is not modelled.
          const open = e.replace(/\blen\(\s*([A-Za-z_]\w*)\s*\)/g, '($1)');
          const words = open.match(/[A-Za-z_]\w*/g) ?? [];
          // a name that nothing assigned before this line is a NameError in python, and here it would read 0 without a word: loud instead
          const known = (w: string): boolean => modAssigned.has(w) || defVars.some((d) => d.params.has(w) || d.locals.has(w));
          if (words.some((w) => floatNames.has(w)) || !words.every(known)) return false;
          return /^[\w\s+*()-]+$/.test(open) && !/[A-Za-z_]\w*\s*\(/.test(open);
        };
        const rangeOf = (a: string): { start: string; stop: string; step: number } | null => {
          if (!a.startsWith('range(') || !a.endsWith(')') || !wholeGroup(a.slice(5))) return null;
          const ra = pySplitTopLevel(a.slice(6, -1)).map((x) => x.trim());
          if (ra.length > 3) return null; // range() with no argument leaves ra empty, and intExpr() rejects the missing stop
          const step = ra.length === 3 ? ra[2] : '1';
          if (!/^[+-]?\d+$/.test(step) || Number(step) === 0) return null;
          const start = ra.length > 1 ? ra[0] : '0';
          const stop = ra.length > 1 ? ra[1] : (ra[0] ?? '');
          return intExpr(start) && intExpr(stop) ? { start, stop, step: Number(step) } : null;
        };
        // Order matters: python evaluates zip's arguments left to right, once, before the loop, so the hidden names below are
        // assigned in argument order. eval_order_range_then_call (this file) and eval_order_literals / eval_order_three
        // (mpyForZip.test.ts) are the cases that catch a converter which keeps the arguments in place; the two in mpyForZip pass
        // on the loud fallback, which still evaluates zip's arguments in order, so the range case here is the one that pins the
        // modelled path.
        const seqs = zargs.map((a) => seqOf(a) ?? rangeOf(a));
        if (zargs.length === targets.length && new Set(targets).size === targets.length && seqs.every((q) => q !== null) && !/\bfor\b/.test(pyBlankText(fz[4]))) {
          const hid = `__fi${forN++}`;
          const conds: string[] = [];
          const items: string[] = [];
          seqs.forEach((q) => { // left to right, before the loop
            if (typeof q === 'string') {
              const tid = `__it${forN++}`;
              emit(`${tid} = ${q};`);
              conds.push(`${hid} < len(${tid})`);
              items.push(`${tid}[${hid}]`);
            } else if (q) {
              const rs = `__rs${forN++}`;
              const re = `__re${forN++}`;
              emit(`${rs} = ${q.start};`);
              emit(`${re} = ${q.stop};`);
              emit(`if (${rs} != (int)(${rs}) || ${re} != (int)(${re})) { ${noteAt("range() was given a value that is not a whole number; python raises a TypeError here, and this run counts anyway", lineNo + 1)}; }`);
              conds.push(`(${rs} + ${hid} * ${q.step}) ${q.step > 0 ? '<' : '>'} ${re}`);
              items.push(`(${rs} + ${hid} * ${q.step})`);
            }
          });
          if (defDepth === 0) targets.forEach((t) => modAssigned.add(t));
          emit(`for (int ${hid} = 0; ${conds.join(' && ')}; ${hid}++) {`);
          indentStack.push(indent + 4);
          frames.push(false);
          targets.forEach((t, k) => emit(`${t} = ${items[k]};`));
          continue;
        }
      }
      // for x in [list literal]: or for x in (tuple literal):  ->  the literal once into a hidden name, then iterate it by index
      // (python evaluates the iterable once, and the body sees each item; the tuple is read as a list of its items)
      const fl = /^for\s+([A-Za-z_]\w*)\s+in\s+(.+?)\s*:$/.exec(line);
      if (fl) {
        const it = fl[2].trim();
        const inner = (t: string): string | null => { // the text inside one bracket group that closes only at the end
          if (!t.startsWith('(') || !t.endsWith(')')) return null;
          let d = 0, q = '';
          for (let k = 0; k < t.length; k++) { const c = t[k]; if (q) { if (c === q) q = ''; continue; } if (c === '"' || c === "'") { q = c; continue; } if (c === '(') d++; else if (c === ')') { d--; if (d === 0 && k !== t.length - 1) return null; } }
          return d === 0 ? t.slice(1, -1) : null;
        };
        const topComma = (t: string): boolean => { let d = 0, q = ''; for (const c of t) { if (q) { if (c === q) q = ''; continue; } if (c === '"' || c === "'") { q = c; continue; } if (c === '(' || c === '[' || c === '{') d++; else if (c === ')' || c === ']' || c === '}') d--; else if (c === ',' && d === 0) return true; } return false; };
        const listIn = it.startsWith('__list(') ? inner(it.slice(6)) : null; // rewriteLists has already turned [a, b] into __list(a, b)
        const tupIn = inner(it);
        // a parenthesized tuple of items, or a parenthesized expression: (x) is x, so its inside is the iterable
        const seq = listIn !== null ? it : tupIn === null ? null : topComma(tupIn) ? `__list(${tupIn})` : tupIn.trim() ? tupIn : null;
        if (seq !== null) {
          // a comprehension or generator is not modelled anywhere else either, and its items would be read as 0
          if (/\bfor\b/.test(pyBlankText(it))) emit('__note("a comprehension or generator expression ([x for x in ...]) is not modelled; its result is wrong");');
          const hid = `__fi${forN++}`;
          const tid = `__it${forN++}`;
          emit(`${tid} = ${seq};`);
          if (defDepth === 0) modAssigned.add(fl[1]);
          emit(`for (int ${hid} = 0; ${hid} < len(${tid}); ${hid}++) {`);
          indentStack.push(indent + 4);
          frames.push(false);
          emit(`${fl[1]} = ${tid}[${hid}];`);
          continue;
        }
      }
      // A for line whose iterable is a dict/set literal cannot be modelled and cannot be emitted as C either: the raw line
      // stops the C parser there and the rest of the program silently does not run, so the whole loop is skipped with its
      // note. Any other iterable keeps the loud fallback below (the body runs once with stale values), which does not halt.
      if (/^for\s.+\sin\s.+:$/.test(line) && !line.includes(' in range(') && /[{}]/.test(pyBlankText(line))) { emit('__note("a for loop over a dict or set literal ({...}) is not modelled; the loop was skipped");'); forSkip = indent; continue; }
      if (/^for\s.+\sin\s.+:$/.test(line) && !line.includes(' in range(')) emit('__note("a for loop over something other than range() or a plain list name is not modelled; the loop body does not run correctly");');
    }
    // lambda a, b: expr  ->  a hoisted function that returns expr; the line keeps only its name
    const lamAt = (t: string): number => { const m = /(?<!\w)lambda(?=[\s:])/.exec(pyBlankText(t)); return m ? m.index : -1; }; // `lambda x:` and `lambda:` (no parameter)
    for (let at = lamAt(line); at >= 0; at = lamAt(line)) { // searched in the text-masked line: a string that holds "lambda x:" is not a lambda
      const colon = pyBlankText(line).indexOf(':', at);
      if (colon < 0) break;
      const params = pySplitTopLevel(line.slice(at + 7, colon)).map((p) => p.trim()).filter(Boolean).map((p) => `auto ${p}`).join(', ');
      let depth = 0;
      let end = colon + 1;
      const mline = pyBlankText(line); // brackets, commas and semicolons inside text are not separators
      for (; end < line.length; end++) {
        const c = mline[end];
        if (c === '(' || c === '[' || c === '{') depth++;
        else if (c === ')' || c === ']' || c === '}') { if (depth === 0) break; depth--; }
        else if ((c === ',' || c === ';') && depth === 0) break; // a top-level ; ends the lambda: it is the next statement, not part of the body
      }
      // f = lambda ...: the function itself is named f, so f(4) is an ordinary call
      const asg = /(?:^|;)\s*([A-Za-z_]\w*)\s*=\s*$/.exec(line.slice(0, at));
      const whole = end >= line.length || mline[end] === ';';
      const name = asg && whole ? asg[1] : `__lambda${lambdaN++}`;
      const body = line.slice(colon + 1, end).trim();
      // a lambda cannot see the locals or parameters of the def around it (no closures): say so when it uses one
      const own = new Set(pySplitTopLevel(line.slice(at + 7, colon)).map((p) => p.trim().replace(/=.*$/, '').trim()));
      const outer = defVars.length ? defVars[defVars.length - 1] : undefined;
      const used = outer ? [...new Set(body.replace(/(["']).*?\1/g, '').match(/(?<![\w.])[A-Za-z_]\w*/g) ?? [])].filter((w) => !own.has(w) && (outer.params.has(w) || outer.locals.has(w))) : [];
      const note = used.length ? noteAt(`a lambda uses ${used.join(', ')} from the function around it; closures are not modelled, so it reads 0`, lineNo + 1) : '';
      const nestedNote = lamAt(body) >= 0 ? noteAt('a lambda inside a lambda is not modelled; the inner one is not run correctly', lineNo + 1) : '';
      lams.push(`void ${name}(${params}) { ${note}${nestedNote} return ${body}; }`);
      line = asg && whole ? [line.slice(0, asg.index).trim(), line.slice(end).replace(/^\s*;\s*/, '').trim()].filter(Boolean).join('; ') : line.slice(0, at) + name + line.slice(end);
      if (!line) break;
    }

    { // print(f) of a function (a def or a lambda) prints 0 here; python3 prints <function ...>
      const pfs = [...pyBlankText(line).matchAll(/(?:^|;)\s*print\(\s*([A-Za-z_]\w*)\s*\)\s*(?=;|$)/g)];
      if (pfs.some((pf) => fnOnly.has(pf[1]))) emit('__note("printing a function object is not modelled; it prints 0, python3 prints <function ...>");');
    }
    if (line.startsWith('def ')) {
      const m = /^def\s+([A-Za-z_]\w*)\(([^)]*)\)\s*(?:->\s*[\w.\[\], ]+)?:$/.exec(line);
      if (m) {
        const params = pySplitTopLevel(m[2])
          .map((p) => p.trim())
          .filter(Boolean)
          .map((p) => `auto ${p}`)
          .join(', ');
        defDepth++;
        defVars.push({ params: new Set(pySplitTopLevel(m[2]).map((p) => p.trim().replace(/[=:].*$/, '').replace(/^&/, '').trim()).filter(Boolean)), locals: new Set() });
        emit(`void ${m[1]}(${params}) {`);
        indentStack.push(indent + 4);
        frames.push(true);
        continue;
      }
    }
    if (/^raise\b/.test(line)) { const rv = line.slice(5).trim(); if (/^from\b|\sfrom\s/.test(rv)) emit('__note("raise ... from ... is not modelled; the cause is dropped");'); emit(`__raise ${rv.replace(/\sfrom\s.*$/, '')};`); continue; }
    if (/(?:^|;)\s*(int|float|char|bool|long|double|short)\(/.test(pyBlankText(line))) { // a bare int('q') (at the start of a line or after a top-level `;`) would parse as a C declaration and be dropped; its call parenthesised is an expression statement that runs (and raises)
      const m = pyBlankText(line); const parts: string[] = []; let from = 0, dd = 0;
      for (let i = 0; i <= m.length; i++) { const c = m[i]; if (c === '(' || c === '[' || c === '{') dd++; else if (c === ')' || c === ']' || c === '}') dd--; else if ((c === ';' && dd === 0) || i === m.length) { parts.push(line.slice(from, i)); from = i + 1; } }
      const wrapped = parts.map((seg) => {
        const lead = /^\s*/.exec(seg)![0]; const t = seg.slice(lead.length); const mm = pyBlankText(t);
        if (!/^(int|float|char|bool|long|double|short)\(/.test(mm)) return seg;
        let d = 0, end = -1;
        for (let i = mm.indexOf('('); i < mm.length; i++) { if (mm[i] === '(') d++; else if (mm[i] === ')' && --d === 0) { end = i + 1; break; } }
        return end > 0 ? `${lead}(${t.slice(0, end)})${t.slice(end)}` : seg;
      });
      if (/^(int|float|char|bool|long|double|short)\(/.test(m)) { emit(`${wrapped.join(';')};`); continue; }
      line = wrapped.join(';');
    }
    if (/^assert\s/.test(line)) {
      let d = 0, q = '', cut = -1;
      const body = line.slice(7);
      for (let i = 0; i < body.length; i++) {
        const c = body[i];
        if (q) { if (c === '\\') i++; else if (c === q) q = ''; continue; }
        if (c === '"' || c === "'") q = c; else if ('([{'.includes(c)) d++; else if (')]}'.includes(c)) d--; else if (c === ',' && d === 0) { cut = i; break; }
      }
      if (/[{}]/.test(body.replace(/("[^"]*"|'[^']*')/g, ''))) { emit('__note("a dict or set literal inside an assert is not modelled; the assert was not judged");'); continue; }
      if (/\blambda\b/.test(body)) { emit('__note("a lambda inside an assert is not modelled; the assert was not judged");'); continue; }
      emit(`__assert(${(cut < 0 ? body : body.slice(0, cut)).trim()}${cut < 0 ? '' : ', ' + body.slice(cut + 1).trim()});`);
      continue;
    }
    if (line.startsWith('while ') && line.endsWith(':')) {
      emit(`while (${line.slice(6, -1)}) {`);
      indentStack.push(indent + 4);
      frames.push(false);
      continue;
    }
    if (line.startsWith('if ') && line.endsWith(':')) {
      emit(`if (${line.slice(3, -1)}) {`);
      indentStack.push(indent + 4);
      frames.push(false);
      continue;
    }
    if (line.startsWith('elif ') && line.endsWith(':')) {
      emit(`else if (${line.slice(5, -1)}) {`);
      indentStack.push(indent + 4);
      frames.push(false);
      continue;
    }
    if (line === 'else:') {
      emit(`else {`);
      indentStack.push(indent + 4);
      frames.push(false);
      continue;
    }
    if (line.startsWith('for ') && line.includes(' in range(') && line.endsWith(':')) {
      const m = /^for\s+([A-Za-z_]\w*)\s+in\s+range\((.+)\)\s*:$/.exec(line);
      if (m) {
        const args: string[] = [];
        { let dep = 0, cur = '', q = '';
          for (const ch of m[2]) {
            if (q) { cur += ch; if (ch === q) q = ''; continue; }
            if (ch === '"' || ch === "'") { q = ch; cur += ch; continue; }
            if (ch === '(' || ch === '[') dep++;
            if (ch === ')' || ch === ']') dep--;
            if (ch === ',' && dep === 0) { args.push(cur.trim()); cur = ''; } else cur += ch;
          }
          args.push(cur.trim()); }
        const start = args.length > 1 ? args[0] : '0';
        const end = args.length > 1 ? args[1] : args[0];
        const step = args.length > 2 ? args[2] : '1';
        const stepNum = Number(step);
        if (args.length > 2 && !Number.isFinite(stepNum)) emit('__note("range() with a step that is not a plain number is not modelled; a step of 1 was used");');
        const neg = Number.isFinite(stepNum) && stepNum < 0;
        const zeroStep = args.length > 2 && stepNum === 0;
        if (zeroStep) emit('__note("range() with a step of 0 is a ValueError in MicroPython; the loop was skipped");');
        const hid = `__fi${forN++}`;
        // the loop variable keeps its last value after the loop, and changing it in the body does not change the iteration (Python semantics)
        if (defDepth === 0) modAssigned.add(m[1]);
        emit(`for (int ${hid} = ${start}; ${hid} ${neg ? '>' : '<'} ${zeroStep ? start : end}; ${hid} += ${Number.isFinite(stepNum) && stepNum !== 0 ? stepNum : 1}) {`);
        indentStack.push(indent + 4);
        frames.push(false);
        emit(`${m[1]} = ${hid};`);
        continue;
      }
    }
    if (!line) continue;
    const gm = /^global\s+(.+)$/.exec(line);
    if (gm) { emit(`__global(${gm[1].split(',').map((n) => `"${n.trim()}"`).join(', ')});`); continue; }
    if (defVars.length) {
      const am = /^([A-Za-z_]\w*)\s*(?:[-+*/%|&^]|\/\/|<<|>>)?=(?!=)/.exec(line);
      if (am) { defVars[defVars.length - 1].locals.add(am[1]); allDefLocals.add(am[1]); }
    } else {
      const mm = /^([A-Za-z_]\w*(?:\s*,\s*[A-Za-z_]\w*)*)\s*(?:[-+*/%|&^]|\/\/|<<|>>)?=(?!=)/.exec(line);
      if (mm) for (const n of mm[1].split(',')) modAssigned.add(n.trim());
      const fm = /^for\s+([A-Za-z_]\w*)\s+in\b/.exec(line);
      if (fm) modAssigned.add(fm[1]);
    }
    if (dictStmt) continue; // skipped above, with its note
    emit(line + ';');
  }
  while (indentStack.length > 1) {
    indentStack.pop();
    emit('}');
    if (frames.pop()) { defDepth--; defVars.pop(); }
  }
  // a def-local name read at module level is a NameError in MicroPython; here it would read 0, so say so
  const leaked = [...allDefLocals].filter((n) => !modAssigned.has(n));
  if (leaked.length) {
    for (let i = 0; i < out.length; i++) {
      if (out[i].startsWith('__')) continue;
      const hit = leaked.find((n) => new RegExp(`(?<![\\w.])${n}(?![\\w(])`).test(out[i].replace(/(["']).*?\1/g, '""')));
      if (hit) { out[i] = `__note("${hit} is a local of a function and is not defined at module level (NameError in MicroPython); it reads 0");` + out[i]; }
    }
  }
  return `${lams.join('\n')}\n${funcs.join('\n')}\nvoid app_main(void) {\n${out.join('\n')}\n}\n`;
}

/** machine.Pin class constants as the simulator uses them (the numbers only need to be distinct; real ports differ, UNVERIFIED). */
// machine.Pin's numbers are the port's own, not one table for the catalog: rp2 and esp32 disagree on five of the seven and
// swap two of them, so a single table was silently wrong on every ESP32 board (reviewer B, block on 2c9f1d599: IN 0 against
// 1, OUT 1 against 3, OPEN_DRAIN 2 against 7, PULL_UP/PULL_DOWN reversed, IRQ_RISING/FALLING 1/2 against 8/4 on rp2).
// Where each number lives, opened 2026-12-09 (the first cut cited the ports' modmachine.c, which holds no Pin constant at all):
// rp2 IN 0 / OUT 1 / OPEN_DRAIN 2 / ALT 3 from the MACHINE_PIN_MODE_* enum in ports/rp2/machine_pin.h; rp2 PULL_UP 1 /
// PULL_DOWN 2 from the GPIO_PULL_UP and GPIO_PULL_DOWN defines in ports/rp2/machine_pin.c; rp2 IRQ_RISING 0x8 / IRQ_FALLING
// 0x4 from pico-sdk hardware/gpio.h:196-197 (GPIO_IRQ_EDGE_FALL 0x4, GPIO_IRQ_EDGE_RISE 0x8). esp32 IN 1 / OUT 3 /
// OPEN_DRAIN 7 are the esp-idf gpio_mode_t values the port publishes at ports/esp32/machine_pin.c:432-434
// (GPIO_MODE_INPUT, GPIO_MODE_INPUT_OUTPUT, GPIO_MODE_INPUT_OUTPUT_OD, which are gpio_types.h:113, :117 and :116 at
// components/esp_hal_gpio/include/hal/gpio_types.h); esp32 PULL_DOWN 1 / PULL_UP 2 from the GPIO_PULL_DOWN and
// GPIO_PULL_UP defines at ports/esp32/machine_pin.c:54-55; esp32 IRQ_RISING 1 / IRQ_FALLING 2 are GPIO_INTR_POSEDGE and
// GPIO_INTR_NEGEDGE at ports/esp32/machine_pin.c:437-438 (esp-idf gpio_int_type_t, gpio_types.h:96-97 at the same path).
const MPY_PIN_CONST_RP2: Record<string, number> = { IN: 0, OUT: 1, OPEN_DRAIN: 2, ALT: 3, PULL_UP: 1, PULL_DOWN: 2, IRQ_RISING: 8, IRQ_FALLING: 4 };
const MPY_PIN_CONST_ESP32: Record<string, number> = { IN: 1, OUT: 3, OPEN_DRAIN: 7, PULL_UP: 2, PULL_DOWN: 1, IRQ_RISING: 1, IRQ_FALLING: 2 };
// Every board that is not on those two ports (samd, stm32, nrf, ch32v, esp8266, the Linux boards) gets the old single table,
// which is the rp2 numbers apart from the two irq entries. None of those ports has been read here, so this is a guess and is
// recorded as a row rather than left to look measured: esp8266's own machine_pin.c has PULL_DOWN commented out and its irq
// entries are POSEDGE/NEGEDGE, so the old table answers PULL_DOWN 2 there where the board raises AttributeError.
const MPY_PIN_CONST_UNREAD: Record<string, number> = { IN: 0, OUT: 1, OPEN_DRAIN: 2, PULL_UP: 1, PULL_DOWN: 2, IRQ_RISING: 1, IRQ_FALLING: 2 };
const SERIAL_BUF = 4096;

export class SourceFirmwareRuntime implements Partial<Monitorable> {
  private userGlobals = new Set<string>();
  private camera?: VirtualCamera;
  private functions = new Map<string, { params: string[]; ptypes?: Array<ValKind | undefined>; defaults?: Array<ExprNode | undefined>; pptr?: boolean[]; pref?: boolean[]; retTy?: ValKind; body: StmtNode[] }>();
  /** Every definition of an overloaded function name (the same name with different parameter lists). */
  private overloads = new Map<string, Array<{ params: string[]; ptypes?: Array<ValKind | undefined>; defaults?: Array<ExprNode | undefined>; pptr?: boolean[]; pref?: boolean[]; variadic?: boolean; retTy?: ValKind; body: StmtNode[] }>>();
  private globalScope = new Map<string, any>();
  private tasks: CooperativeTask[] = [];
  private taskCapSaid = false;
  /** Where the next step starts when the shared budget ran out before every task had run. */
  private taskResume = 0;
  private pinDrives: Record<string, McuPinDriveState> = {};
  /** The pad state model, for the ports it covers; see docs/notes/pad-state-model.md. */
  /**
   * The pad model's store, created on the first Pin() on a board the model covers.
   *
   * Nothing user-visible reflects the latch: print() derives mode and pull from the pad, and value() and toggle() read the
   * per-pin drive summary. So a program can move a pad and no output changes, which is why dropping the pad write from
   * on(), off() or toggle() left every case green (reviewer B on b481fcf0e). getMpyPads() is the read surface that closes
   * that hole for tests.
   */
  private mpyPadStore: PadStore | null = null;
  private simTimeMs = 0;
  private cycleCount = 0;
  private currentLine = 1;
  /** try blocks running inside helper functions (called from expressions), and the exceptions their handlers are handling */
  private syncExc: PyException[] = [];
  private runningTask?: CooperativeTask;
  private setupCalled = false;
  private arduinoMode = false;
  private ledcChannels = new Map<number, { gpio: number; duty: number; resolutionBits: number }>();
  private ledcTimers = new Map<number, { bits: number; freq: number }>();
  private ledcArduino = new Map<number, { freq: number; bits: number; pin: number }>(); // Arduino channel -> setup
  private ledcPinChannel = new Map<number, number>(); // pin -> channel (core 3.x ledcAttach)
  private adcAtten = new Map<string, number>();
  private adcDefaultAtten = 3;
  private adcReadBits = 12; // arduino-pico defaults to 10 (set in the constructor path for rp2040)
  private idfAdcBits = 12;
  private oneshotBits = new Map<string, number>();
  private rngState: number | null = null;
  private serialRx: number[][] = [[], [], []];
  private uartTx: string[] = ['', '', ''];
  /** UART port -> the GPIO its RX was pinned to by begin(baud, cfg, rx, tx). The runtime carries no chip pin table:
      a port has a pin only because the firmware named one. */
  private serialRxPins: Record<number, number> = {};
  private touchValues = new Map<number, number>();
  private tempC = 25;
  private unsupportedSeen = new Set<string>();
  /** names already reported as read while nothing bound them: one notice per name per run, so a loop body cannot flood the monitor */
  private undefinedNames = new Set<string>();
  /** names an import bound, from the __imp calls the converter emits: a read of one is never a NameError */
  private importedNames = new Set<string>();
  /** `from m import *` binds names this converter cannot know, so the undefined-name notice stays off for the whole run */
  private starImport = false;
  /** Edge interrupts: gpio -> handler function name, edge mask (1 rising, 2 falling), last level seen. */
  private isrs = new Map<number, { fn: string; mask: number; last: number }>();
  private intrType = new Map<number, number>();
  private neoPixels: Array<[number, number, number]> = Array.from({ length: 16 }, () => [0, 0, 0]);
  private neoBrightness = 255; // setBrightness, 0..255; the strip starts at 255 (no scaling)
  private avrPorts: Record<'A' | 'B' | 'C' | 'D', { ddr: number; port: number }> = {
    A: { ddr: 0, port: 0 },
    B: { ddr: 0, port: 0 },
    C: { ddr: 0, port: 0 },
    D: { ddr: 0, port: 0 },
  };
  private stmOdr: Record<string, number> = { A: 0, B: 0, C: 0, D: 0, E: 0, H: 0 };

  constructor(
    private board: TcsBoard,
    private boardDef: BoardDefinition,
    private code: string,
    private languageMode: LanguageMode,
    private callbacks: PeripheralBusCallbacks
  ) {
    // every notice on the Sim bus counts as "something was not computed or not modelled" for the halt guard (see pyErr), whichever code path raised it; the notes about an except clause and the stop notice itself do not
    const wrapped = Object.create(callbacks) as PeripheralBusCallbacks;
    wrapped.onProtocolEvent = (ev) => { if (ev.bus === 'Sim' && !/^except\(\)|stopped: uncaught/.test(String(ev.summary))) this.fbCount++; callbacks.onProtocolEvent(ev); };
    this.callbacks = wrapped;
    const camSpec = boardDef.camera ?? callbacks.cameraSpec?.();
    if (camSpec) {
      this.camera = new VirtualCamera(
        camSpec,
        (level, tag, msg) => this.callbacks.onSerialOut(`${level} (${Math.round(this.simTimeMs)}) ${tag}: ${msg}\r\n`),
        (st) => this.callbacks.onCameraState?.(st),
        undefined,
        () => getHostFrameSource(this.board.id),
      );
    }
    this.compileAndBoot();
  }

  private compileAndBoot(): void {
    if (this.languageMode === 'micropython') {
      // Real MicroPython refuses to run a file with a syntax error. Say so, with the line, and do not run a guessed version.
      const issue = pythonSyntaxIssue(this.code);
      if (issue) {
        this.callbacks.onProtocolEvent({
          bus: 'Sim', boardId: this.board.id,
          summary: `Python syntax error on line ${issue.line}: ${issue.text}`,
          detail: 'MicroPython would stop here with a SyntaxError, so the simulator did not run this program. Fix the line and run again.',
        });
        return;
      }
    }
    const raw =
      this.languageMode === 'micropython' ? transpileMicroPythonToCLike(this.code) : this.code;
    const { code } = preprocessCCode(raw);
    const tokens = tokenizeC(code);
    const parser = new CParser(tokens);
    parser.pyPrec = this.languageMode === 'micropython';
    const topLevel = parser.parseProgram();
    this.structLayouts = parser.layouts;
    this.structTypes = parser.types;

    this.intBits = this.boardDef.family === 'avr8' ? 16 : 32;
    if (this.boardDef.kind === 'ch32v003-dev') this.adcReadBits = 10; // openwch variant_CH32V003F4.h: #define ADC_RESOLUTION 10; wiring_analog.h: analogRead default is 10 bits (0..1023); the chip has one 10-bit ADC
    // Arduino SAM core (Due) and SAMD core (Zero) both start at 10 bits: cores/arduino/wiring_analog.c 'static int _readResolution = 10', with a 12-bit ADC
    // behind it, so analogReadResolution(12) is what gives the full range.
    if (this.isSam()) this.adcReadBits = 10;
    if (this.boardDef.kind === 'arduino-uno-r4-wifi') this.adcReadBits = 10; // ArduinoCore-renesas cores/arduino/analog.cpp: static int _analogRequestedReadResolution = 10
    if (this.isPico()) this.adcReadBits = 10; // arduino-pico wiring_analog.cpp: static uint8_t _readBits = 10
    // Seeed's SAMD fork of the Arduino SAMD core does the same for the XIAO SAMD21: Seeed-Studio/ArduinoCore-samd cores/arduino/wiring_analog.c 'static int _readResolution = 10'.
    // That board takes the generic analog pin lookup rather than a SAM-style channel remap: its A0 is Arduino pin 0 (variant XIAO_m0 defines PIN_A0 0), so there is
    // no number below A0, and the pad itself carries its ADC channel (D1 is channel 4, D2 channel 18).
    if (this.boardDef.kind === 'xiao-samd21') this.adcReadBits = 10;
    // analogRead scale each Arduino core starts with (analogReadResolution() changes it): STM32duino pins_arduino.h '#ifndef ADC_RESOLUTION / #define ADC_RESOLUTION 10'
    // (no variant of the catalog's STM32 boards redefines it), Teensy 4 analog.c 'analog_config_bits = 10', Adafruit nRF52 wiring_analog_nRF52.c 'readResolution = 10',
    // arduino-esp32 esp32-hal-adc.c '__analogReturnedWidth = SOC_ADC_RTC_MAX_BITWIDTH' (13 on the ESP32-S2, 12 on the other ESP32 chips in the catalog), Energia lm4f '_readResolution = 12'.
    if (/^(stm32|nucleo)/.test(this.boardDef.kind) || /^teensy/.test(this.boardDef.kind) || /^nrf52/.test(this.boardDef.kind) || /^microbit/.test(this.boardDef.kind)) this.adcReadBits = 10; // micro:bit boards run the sandeepmistry arduino-nRF5 core: wiring_analog_nRF52.c and wiring_analog_nRF51.c both set 'readResolution = 10' (line 54)
    else if (this.boardDef.kind === 'esp32-s2') this.adcReadBits = 13;
    this.initBuiltInConstants();
    // MicroPython is transpiled to C first, so guesses there are the transpiler's, not the user's code: only C/Arduino sources are reported.
    for (const issue of this.languageMode === 'micropython' ? [] : parser.issues.slice(0, 5)) {
      this.callbacks.onProtocolEvent({
        bus: 'Sim', boardId: this.board.id,
        summary: `Could not parse line ${issue.line}: ${issue.text}`,
        detail: 'The simulator skipped or guessed at this part of the code, so the sketch may not behave like the real chip from here on. This is a simulator limit or a typo in the code.',
      });
    }

    // C++ standard containers are not modelled: a declaration like std::vector<int> v is not even a declaration here, so reads give 0 and writes vanish.
    if (this.languageMode !== 'micropython') {
      const usingStd = /\busing\s+namespace\s+std\b/.test(code);
      const names = 'vector|map|unordered_map|set|unordered_set|multimap|deque|list|queue|stack|array|optional|function|pair|tuple';
      // std::name< is enough; a bare name< (using namespace std) must look like a declaration: type-like arguments, a closing >, then a declarator
      const full = `\\bstd\\s*::\\s*(${names})\\b\\s*<`;
      const bare = `(?<![\\w:.>])(${names})\\b\\s*<\\s*[A-Za-z_][\\w:\\s,*<>()]*>\\s*[A-Za-z_&*(\\{]`;
      const hits: string[] = [];
      for (const m of code.matchAll(new RegExp(full, 'g'))) hits.push(m[1]);
      if (usingStd) for (const m of code.matchAll(new RegExp(bare, 'g'))) hits.push(m[1]);
      else {
        // using std::vector; makes just that bare name count
        const picked = [...code.matchAll(/\busing\s+std\s*::\s*(\w+)\s*;/g)].map((m) => m[1]).filter((n) => names.split('|').includes(n));
        if (picked.length) for (const m of code.matchAll(new RegExp(bare, 'g'))) if (picked.includes(m[1])) hits.push(m[1]);
      }
      for (const h of hits) {
        const nm = `std::${h}`;
        if (this.unsupportedSeen.has(nm)) continue;
        this.unsupportedSeen.add(nm);
        this.callbacks.onProtocolEvent({
          bus: 'Sim', boardId: this.board.id,
          summary: `${nm} is not implemented in the simulator`,
          detail: 'C++ standard library containers are not modelled, so values stored in them read back as 0 and writes are dropped. Use a fixed-size array instead, or run this part on real hardware.',
        });
      }
    }

    // Evaluate top-level declarations & collect functions
    for (const stmt of topLevel) {
      if (stmt.kind === 'fn') {
        const def = { params: stmt.params, ptypes: stmt.ptypes, defaults: stmt.defaults, pptr: stmt.pptr, pref: stmt.pref, variadic: stmt.variadic, retTy: stmt.retTy, body: stmt.body };
        if (this.languageMode === 'micropython' && this.functions.has(stmt.name)) {
          // Python: the last def of a name wins. A call made between the two defs would use the first one, which is not modelled.
          this.libcFail(`def ${stmt.name}`, `${stmt.name} is defined more than once; the last definition is used everywhere (a call placed between the two definitions would have used the first one in Python)`, 0);
          this.overloads.delete(stmt.name);
          this.functions.delete(stmt.name);
        }
        const list = this.overloads.get(stmt.name) ?? [];
        list.push(def);
        this.overloads.set(stmt.name, list);
        if (!this.functions.has(stmt.name)) this.functions.set(stmt.name, def); // the first definition answers name-only lookups (return type); calls pick by arguments
      } else if (stmt.kind === 'var') {
        const val = this.declValue(stmt, stmt.init ? this.evalExpr(stmt.init, this.globalScope) : 0);
        this.globalScope.set(stmt.name, val);
        if (stmt.isChar) this.globalScope.set(`\u0000char:${stmt.name}`, true);
        if (stmt.ty) this.globalScope.set(`\u0000ty:${stmt.name}`, stmt.ty);
        if (stmt.wk) this.globalScope.set(`\u0000wk:${stmt.name}`, stmt.wk);
        if (stmt.dbl) this.globalScope.set(`\u0000dbl:${stmt.name}`, true);
        this.userGlobals.add(stmt.name);
      }
    }

    // Emit ESP-IDF boot banner if running ESP-IDF on any ESP board
    if (this.languageMode === 'espidf') {
      const cfg = this.board.sdkConfig;
      const target = cfg?.target ?? this.boardDef.shortName.toLowerCase();
      const mhz = this.configuredCpuMhz();
      const flashMb = cfg?.flashSizeMb ?? Math.max(2, Math.round(this.boardDef.flashKb / 1024));
      this.callbacks.onSerialOut(
        `ESP-ROM:${target}-20210327\r\n` +
          `I (0) cpu_start: Pro cpu up @ ${mhz} MHz (${flashMb}MB Flash)\r\n` +
          `I (12) cpu_start: Calling app_main()\r\n`
      );
    }

    if (this.functions.has('app_main')) {
      const fn = this.functions.get('app_main')!;
      this.tasks.push({
        name: 'app_main',
        stack: [{ stmts: fn.body, ip: 0, scope: new Scope() }],
        sleepUntilMs: 0,
        finished: false,
      });
    } else if (this.functions.has('setup') || this.functions.has('loop')) {
      this.arduinoMode = true;
      if (this.functions.has('setup')) {
        const fn = this.functions.get('setup')!;
        this.tasks.push({
          name: 'arduino_setup',
          role: 'arduino_setup',
          stack: [{ stmts: fn.body, ip: 0, scope: new Scope() }],
          sleepUntilMs: 0,
          finished: false,
        });
      } else {
        this.setupCalled = true;
        if (this.functions.has('loop')) {
          const fn = this.functions.get('loop')!;
          this.tasks.push({
            name: 'arduino_loop',
            role: 'arduino_loop',
            stack: [{ stmts: fn.body, ip: 0, scope: new Scope() }],
            sleepUntilMs: 0,
            finished: false,
          });
        }
      }
    } else if (this.functions.has('main')) {
      const fn = this.functions.get('main')!;
      this.tasks.push({
        name: 'main',
        stack: [{ stmts: fn.body, ip: 0, scope: new Scope() }],
        sleepUntilMs: 0,
        finished: false,
      });
    }
  }

  private initBuiltInConstants(): void {
    const g = this.globalScope;
    const constants: Record<string, any> = {
      HIGH: 1,
      LOW: 0,
      WL_CONNECTED: 3, WL_NO_SSID_AVAIL: 1, WL_CONNECT_FAILED: 4, WL_DISCONNECTED: 6, WL_IDLE_STATUS: 0, WL_SCAN_COMPLETED: 2, WL_CONNECTION_LOST: 5, WL_NO_SHIELD: 255,
      WIFI_STA: 1, WIFI_AP: 2, WIFI_AP_STA: 3, WIFI_OFF: 0,
      ESP_OK: 0,
      // Arduino bit orders (same values on the AVR, ESP32 and STM32 Arduino cores): shiftOut/shiftIn read these
      LSBFIRST: 0,
      MSBFIRST: 1,
      OUTPUT: 1,
      INPUT: 0,
      INPUT_PULLUP: 2,
      // DHT library type constants (Adafruit DHT.h: DHT11 11, DHT12 12, DHT21 21, DHT22 22, AM2301 21)
      DHT11: 11, DHT12: 12, DHT21: 21, DHT22: 22, AM2301: 21,
      PN532_MIFARE_ISO14443A: 0,
      GPIO_MODE_DISABLE: 0,
      GPIO_MODE_INPUT: 0,
      GPIO_MODE_OUTPUT: 1,
      GPIO_MODE_INPUT_OUTPUT: 1,
      GPIO_PULLUP_ONLY: 2,
      GPIO_PULLDOWN_ONLY: 0,
      GPIO_FLOATING: 0,
      GPIO_PIN_SET: 1,
      GPIO_PIN_RESET: 0,
      LEDC_LOW_SPEED_MODE: 0,
      LEDC_HIGH_SPEED_MODE: 0,
      LEDC_TIMER_0: 0, LEDC_TIMER_1: 1, LEDC_TIMER_2: 2, LEDC_TIMER_3: 3,
      LEDC_TIMER_1_BIT: 1, LEDC_TIMER_2_BIT: 2, LEDC_TIMER_3_BIT: 3, LEDC_TIMER_4_BIT: 4, LEDC_TIMER_5_BIT: 5, LEDC_TIMER_6_BIT: 6, LEDC_TIMER_7_BIT: 7, LEDC_TIMER_9_BIT: 9, LEDC_TIMER_11_BIT: 11, LEDC_TIMER_13_BIT: 13, LEDC_TIMER_14_BIT: 14,
      LEDC_CHANNEL_4: 4, LEDC_CHANNEL_5: 5, LEDC_CHANNEL_6: 6, LEDC_CHANNEL_7: 7,
      // ADC attenuation: Arduino names, legacy IDF names and IDF 5 names (11 dB and 12 dB are the same setting on the S3)
      ADC_0db: 0, ADC_2_5db: 1, ADC_6db: 2, ADC_11db: 3,
      ADC_ATTEN_DB_0: 0, ADC_ATTEN_DB_2_5: 1, ADC_ATTEN_DB_6: 2, ADC_ATTEN_DB_11: 3, ADC_ATTEN_DB_12: 3,
      ADC_WIDTH_BIT_9: 0, ADC_WIDTH_BIT_10: 1, ADC_WIDTH_BIT_11: 2, ADC_WIDTH_BIT_12: 3, ADC_WIDTH_MAX: 4,
      ADC_BITWIDTH_DEFAULT: 0, ADC_BITWIDTH_9: 9, ADC_BITWIDTH_10: 10, ADC_BITWIDTH_11: 11, ADC_BITWIDTH_12: 12,
      ESP: { __esp: true },
      // attachInterrupt modes: the AVR core numbers them differently from the ESP32 core
      ...(this.boardDef.family === 'avr8' ? { CHANGE: 1, FALLING: 2, RISING: 3 } : { RISING: 1, FALLING: 2, CHANGE: 3 }),
      GPIO_INTR_DISABLE: 0, GPIO_INTR_POSEDGE: 1, GPIO_INTR_NEGEDGE: 2, GPIO_INTR_ANYEDGE: 3, GPIO_INTR_LOW_LEVEL: 4, GPIO_INTR_HIGH_LEVEL: 5,
      ...(this.boardDef.family === 'avr8' ? {} : { ONLOW: 4, ONHIGH: 5, ONLOW_WE: 12, ONHIGH_WE: 13 }),
      LEDC_TIMER_8_BIT: 8,
      LEDC_TIMER_10_BIT: 10,
      LEDC_TIMER_12_BIT: 12,
      LEDC_CHANNEL_0: 0,
      LEDC_CHANNEL_1: 1,
      LEDC_CHANNEL_2: 2,
      LEDC_CHANNEL_3: 3,
      I2C_NUM_0: 0,
      I2C_NUM_1: 1,
      I2C_MODE_MASTER: 1,
      ADC1_CHANNEL_0: 0,
      ADC1_CHANNEL_1: 1,
      ADC1_CHANNEL_2: 2,
      ADC1_CHANNEL_3: 3,
      ADC_CHANNEL_0: 0,
      ADC_CHANNEL_1: 1,
      ADC_UNIT_1: 1,
      LED_BUILTIN: this.boardDef.internalLed?.gpio ?? this.boardDef.builtInLedGpio ?? NO_LED, // a board with no LED must not alias a real pin
      A0: 14,
      A1: 15,
      A2: 16,
      A3: 17,
      A4: 18,
      A5: 19,
      NULL: 0,
      true: 1,
      false: 0,
      GPIOA: { __stmPort: 'A', ODR: 0 },
      GPIOB: { __stmPort: 'B', ODR: 0 },
      GPIOC: { __stmPort: 'C', ODR: 0 },
      GPIOD: { __stmPort: 'D', ODR: 0 },
      GPIOE: { __stmPort: 'E', ODR: 0 },
      GPIOH: { __stmPort: 'H', ODR: 0 },
      huart1: { __uart: 1 },
      huart2: { __uart: 2 },
      WiFi: { __wifi: 1 },
      BLEDevice: { __bleDevice: 1 },
      HTTPClient: { __httpStatic: 1 },
      Serial: { __serial: 1 },
      Serial1: { __serial: 1, __port: 1 },
      Serial2: { __serial: 1, __port: 2 },
      Wire: { __wire: 1, __port: 0 },
      IrReceiver: this.makeIr(),
      // IRProtocol.h decode_type_t and IRDATA_FLAGS_*, and the begin() feedback macros
      UNKNOWN: 0, PULSE_WIDTH: 1, PULSE_DISTANCE: 2, APPLE: 3, DENON: 4, JVC: 5, LG: 6, NEC: 7, NEC2: 8, ONKYO: 9,
      IRDATA_FLAGS_EMPTY: 0, IRDATA_FLAGS_IS_REPEAT: 0x01, IRDATA_FLAGS_IS_AUTO_REPEAT: 0x02, IRDATA_FLAGS_PARITY_FAILED: 0x04, IRDATA_FLAGS_TOGGLE_BIT: 0x08, IRDATA_FLAGS_EXTRA_INFO: 0x10, IRDATA_FLAGS_IS_PROTOCOL_WITH_DIFFERENT_REPEAT: 0x20, IRDATA_FLAGS_WAS_OVERFLOW: 0x40, IRDATA_FLAGS_IS_MSB_FIRST: 0x80,
      ENABLE_LED_FEEDBACK: 1, DISABLE_LED_FEEDBACK: 0, USE_DEFAULT_FEEDBACK_LED_PIN: 0,
      EEPROM: { __eeprom: 1 },
      SPI: { __spi: 1 },
      SD: { __sd: 1 },
      GPIO: { __rpiGpio: 1, OUT: 1, IN: 0, BCM: 11, BOARD: 10, HIGH: 1, LOW: 0 },
      machine: mpyNativeReprSet({ __machine: 1 }, "<module 'machine'>"),
      time: mpyNativeReprSet({ __time: 1 }, "<module 'time'>"),
    };
    for (const [k, v] of Object.entries(constants)) g.set(k, v);
    // Wire1 only where the chip has a second I2C controller (per-chip ESP-IDF I2C guides, opened 2026-12-02:
    // ESP32, ESP32-S2, ESP32-S3, ESP32-P4 and ESP32-H2 "has 2 I2C controller(s)"; ESP32-C2, C3 and C6 "has 1").
    if (hasSecondI2cController(this.boardDef)) g.set('Wire1', { __wire: 1, __port: 1 });
    if (this.languageMode === 'micropython') { g.set('True', true); g.set('False', false); }
    if (this.languageMode === 'micropython') g.set('__None', undefined); // Python None
    // MicroPython's network module. STA_IF and AP_IF are the interface numbers MicroPython hands a program (0 and 1), so a program
    // that passes network.STA_IF passes what the board passes. WLAN() itself is not modelled: see mpyWifi().
    if (this.languageMode === 'micropython') g.set('network', mpyNativeReprSet({ __mpyNetwork: 1, STA_IF: 0, AP_IF: 1 }, "<module 'network'>"));
    // The reset causes of the MicroPython ports this simulator has read: rp2 (ports/rp2/modmachine.c:60-61, RP2_RESET_PWRON 1,
    // RP2_RESET_WDT 3) and esp32 (ports/esp32/modmachine.c:82-84, MP_PWRON_RESET 1, MP_HARD_RESET, MP_WDT_RESET 3,
    // MP_DEEPSLEEP_RESET, MP_SOFT_RESET), both files read 2026-12-09 and both published as machine.PWRON_RESET and
    // machine.WDT_RESET. Read as 0 they would be a wrong value that says nothing, which is the shape this slice removes.
    // Gated on the port the chip belongs to, not on a kind prefix: xiao-rp2040, feather-rp2040, thing-plus-rp2040 and the
    // Badger 2350 are the same rp2 port as the three Picos, and every ESP32 board is the esp32 port. Not set on the esp8266
    // port, which maps these names to the SDK's REASON_DEFAULT_RST and REASON_WDT_RST (numbers not read here), nor on the samd,
    // stm32, nrf, ch32v or Linux boards, whose ports have not been read.
    if (/^RP(2040|2350)/.test(this.boardDef.cpu) ||
        ((this.boardDef.family === 'esp-xtensa' || this.boardDef.family === 'esp-riscv') && !this.isEsp8266()))
      Object.assign(g.get('machine'), { PWRON_RESET: 1, WDT_RESET: 3 });
    // STM32 / Tiva style pin names (PA0, PB1, PC13): the Arduino pin number of that pin on THIS board. Not on AVR, where PB5 etc. are avr/io.h bit numbers.
    if (this.boardDef.family !== 'avr8') for (const p of this.boardDef.pins) if (PIN_NAME_RE.test(p.id) && p.gpioNumber !== undefined) g.set(p.id, p.gpioNumber);
    // A0..An follow the board: the Mega has A0 = 54, the Uno 14. Boards the catalog does not describe keep the Uno numbers above.
    for (const p of this.boardDef.pins) if (/^A\d+$/.test(p.id) && p.gpioNumber !== undefined && p.type === 'adc') g.set(p.id, p.gpioNumber);
    // Names the board's own core defines (Energia: A0 = 29, RED_LED, PF_4). Applied last so they win over the Uno-style A0..A5 above; an alias to a pin the board lacks is skipped.
    for (const [name, id] of Object.entries(this.boardDef.sketchAliases ?? {})) {
      const p = this.boardDef.pins.find((q) => q.id === id);
      if (/^[A-Za-z_]\w{0,15}$/.test(name) && p?.gpioNumber !== undefined) g.set(name, p.gpioNumber);
    }
    if (this.isPico()) for (let i = 0; i < 4; i++) g.set(`A${i}`, 26 + i); // Pico A0..A3 are GPIO26..29 (UNVERIFIED: pins_arduino.h not opened)
    // The Mega 2560 has A0..A15 (pins 54..69); the catalog lists A0..A5 only, so the constants come from A0.
    if (this.boardDef.family === 'avr8' && this.boardDef.pins.some((p) => p.id === 'A0' && p.gpioNumber === 54)) for (let i = 6; i <= 15; i++) g.set(`A${i}`, 54 + i);
    // Adafruit SAMD core variants/feather_m0/variant.h: PIN_A6 44 and PIN_A7 45 are the D8 and D9 pads, so a sketch can write analogRead(A6)/analogRead(A7).
    if (this.boardDef.kind === 'feather-m0') { g.set('A6', 44); g.set('A7', 45); }
    // Adafruit SAMD core variants/feather_m4/variant.h: PIN_A6 20 is the battery divider pad, so a sketch can write analogRead(A6).
    if (this.boardDef.kind === 'feather-m4') g.set('A6', 20);
    // Adafruit SAMD core variants/metro_m4/variant.h: PIN_A6 20 and PIN_A7 21 (PB02 and PB03, the SDA and SCL pads: variant.cpp 20 and 21 are "same as sda" and "same as scl").
    if (this.boardDef.kind === 'metro-m4') { g.set('A6', 20); g.set('A7', 21); }
    // Leonardo core (variants/leonardo/pins_arduino.h): A0..A5 = 18..23 (the catalog gpio numbers, applied by the generic A0 rule below), A6..A11 = 24..29 are D4, D6, D8, D9, D10, D12.
    if (this.boardDef.kind === 'arduino-leonardo') for (let i = 0; i <= 11; i++) g.set(`A${i}`, 18 + i);
    // Sketch names from each board's own core variant file (ArduinoCore-avr for AVR). A name is the Arduino pin number, not the pad, so the Uno SDA is 18 (A4) and the Leonardo SDA is 2 (D2).
    {
      const std = { SS: 10, MOSI: 11, MISO: 12, SCK: 13, SDA: 18, SCL: 19, A6: 20, A7: 21, LED_BUILTIN: 13 }; // variants/standard and variants/eightanaloginputs (Uno, Nano, Pro Mini)
      const avrNames: Record<string, Record<string, number>> = {
        'arduino-uno': std, 'arduino-nano': std, 'arduino-pro-mini-5v': std, 'arduino-pro-mini-3v3': std,
        'arduino-mega': { SS: 53, MOSI: 51, MISO: 50, SCK: 52, SDA: 20, SCL: 21, LED_BUILTIN: 13 }, // variants/mega
        'arduino-leonardo': { SS: 17, MOSI: 16, MISO: 14, SCK: 15, SDA: 2, SCL: 3, LED_BUILTIN: 13 }, // variants/leonardo
        // ARM and RP2040 boards, from their own variant files (Arduino pin numbers, not pad positions).
        'feather-m0': { SS: 16, MOSI: 23, MISO: 22, SCK: 24, SDA: 20, SCL: 21, LED_BUILTIN: 13 }, // adafruit samd variants/feather_m0/variant.h (SS is A2, reference only)
        'arduino-zero': { SS: 16, MOSI: 23, MISO: 22, SCK: 24, SDA: 20, SCL: 21, LED_BUILTIN: 13 }, // arduino samd variants/arduino_zero/variant.h
        'arduino-due': { SS: 10, MOSI: 75, MISO: 74, SCK: 76, SDA: 20, SCL: 21, LED_BUILTIN: 13 }, // arduino sam variants/arduino_due_x/variant.h (SS = BOARD_SPI_SS0 = 10; the internal PIN_SPI_SS0 is 77)
        'xiao-samd21': { SS: 4, MOSI: 10, MISO: 9, SCK: 8, SDA: 4, SCL: 5, LED_BUILTIN: 13 }, // Seeed samd variants/XIAO_m0/variant.h
        'thing-plus-rp2040': { SS: 31, MOSI: 3, MISO: 4, SCK: 2, SDA: 16, SCL: 17, LED_BUILTIN: 25 }, // arduino-pico variants/sparkfun_thingplusrp2040/pins_arduino.h (SPI0 SS is 31, no pad; Wire is I2C0 on GPIO16 and GPIO17)
        'feather-rp2040': { SS: 17, MOSI: 19, MISO: 20, SCK: 18, SDA: 2, SCL: 3, LED_BUILTIN: 13 }, // arduino-pico variants/adafruit_feather/pins_arduino.h + generic/common.h
        'thing-plus-esp32-c6': { SS: 5, MOSI: 20, MISO: 21, SCK: 19, SDA: 6, SCL: 7, A6: 6, LED_BUILTIN: 54 }, // arduino-esp32 variants/sparkfun_esp32c6_thing_plus/pins_arduino.h (SS 5 is the A5 pad, not the SD chip select IO18; A6 is the SDA pad; LED_BUILTIN = SOC_GPIO_PIN_COUNT 31 + RGB pin 23, the WS2812)
        'arduino-nano-esp32': { SS: 21, MOSI: 38, MISO: 47, SCK: 48, SDA: 11, SCL: 12, LED_BUILTIN: 48 }, // arduino-esp32 variants/arduino_nano_nora/pins_arduino.h, ESP32-style GPIO numbering (the default)
      };
      for (const [n, v] of Object.entries(avrNames[this.boardDef.kind] ?? {})) g.set(n, v);
    }
    // SparkFun Arduino_Boards variants/promicro/pins_arduino.h: the same A0..A11 = 18..29 (A4 and A5, 22 and 23, have no pad on the Pro Micro).
    if (/^sparkfun-pro-micro-/.test(this.boardDef.kind)) for (let i = 0; i <= 11; i++) g.set(`A${i}`, 18 + i);
    // compile-time macros used by RTClib examples
    {
      const now = new Date();
      g.set('__DATE__', now.toUTCString().slice(8, 11) + ' ' + String(now.getUTCDate()).padStart(2, ' ') + ' ' + now.getUTCFullYear());
      g.set('__TIME__', now.toISOString().slice(11, 19));
      for (const [i, n] of ['MPU6050_RANGE_2_G', 'MPU6050_RANGE_4_G', 'MPU6050_RANGE_8_G', 'MPU6050_RANGE_16_G'].entries()) g.set(n, i);
      for (const [i, n] of ['MPU6050_RANGE_250_DEG', 'MPU6050_RANGE_500_DEG', 'MPU6050_RANGE_1000_DEG', 'MPU6050_RANGE_2000_DEG'].entries()) g.set(n, i);
      g.set('I2C_NUM_0', 0); g.set('I2C_NUM_1', 1);
      const i2s: Record<string, number> = {
        I2S_NUM_0: 0, I2S_NUM_1: 1, I2S_NUM_AUTO: -1, I2S_ROLE_MASTER: 0, I2S_ROLE_SLAVE: 1,
        I2S_DATA_BIT_WIDTH_16BIT: 16, I2S_DATA_BIT_WIDTH_24BIT: 24, I2S_DATA_BIT_WIDTH_32BIT: 32,
        I2S_SLOT_MODE_MONO: 1, I2S_SLOT_MODE_STEREO: 2, I2S_STD_SLOT_LEFT: 1, I2S_STD_SLOT_RIGHT: 2, I2S_STD_SLOT_BOTH: 3,
        I2S_GPIO_UNUSED: -1, I2S_PIN_NO_CHANGE: -1,
        I2S_MODE_MASTER: 1, I2S_MODE_SLAVE: 2, I2S_MODE_TX: 4, I2S_MODE_RX: 8,
        I2S_BITS_PER_SAMPLE_16BIT: 16, I2S_BITS_PER_SAMPLE_24BIT: 24, I2S_BITS_PER_SAMPLE_32BIT: 32,
        I2S_CHANNEL_FMT_RIGHT_LEFT: 0, I2S_CHANNEL_FMT_ALL_RIGHT: 1, I2S_CHANNEL_FMT_ALL_LEFT: 2, I2S_CHANNEL_FMT_ONLY_RIGHT: 3, I2S_CHANNEL_FMT_ONLY_LEFT: 4,
        I2S_COMM_FORMAT_STAND_I2S: 1, I2S_COMM_FORMAT_I2S: 1, I2S_COMM_FORMAT_STAND_MSB: 2, I2S_COMM_FORMAT_I2S_MSB: 2,
        I2S_CLK_SRC_DEFAULT: 0, ESP_INTR_FLAG_LEVEL1: 2, portMAX_DELAY: 0x7fffffff,
      };
      for (const [k, v] of Object.entries(i2s)) g.set(k, v);
      for (const pre of ['SSD1306_', 'SH110X_', '']) { g.set(`${pre}WHITE`, 1); g.set(`${pre}BLACK`, 0); g.set(`${pre}INVERSE`, 2); }
      g.set('SSD1306_SWITCHCAPVCC', 2); g.set('SSD1306_EXTERNALVCC', 1); g.set('SCREEN_ADDRESS', 0x3c);
      g.set('M_PI', Math.PI); g.set('PI', Math.PI); g.set('NAN', NaN); g.set('INFINITY', Infinity); g.set('HUGE_VAL', Infinity); g.set('NULL', 0);
      g.set('HEX', 16); g.set('DEC', 10); g.set('OCT', 8); g.set('BIN', 2);
      g.set('FILE_READ', 0); g.set('FILE_WRITE', 1);
    }
    // ---- esp32-camera driver constants + the board's camera_pins.h macros ----
    FRAME_SIZES.forEach(([n], i) => g.set(`FRAMESIZE_${n}`, i));
    PIXEL_FORMATS.forEach((n, i) => g.set(`PIXFORMAT_${n}`, i));
    g.set('CAMERA_GRAB_WHEN_EMPTY', 0);
    g.set('CAMERA_GRAB_LATEST', 1);
    g.set('CAMERA_FB_IN_PSRAM', 0);
    g.set('CAMERA_FB_IN_DRAM', 1);
    g.set('ESP_ERR_NOT_FOUND', ESP_ERR_NOT_FOUND);
    g.set('ESP_ERR_INVALID_STATE', ESP_ERR_INVALID_STATE);
    g.set('ESP_FAIL', -1);
    const cam = this.boardDef.camera;
    if (cam) {
      const m: Record<string, number> = {
        PWDN_GPIO_NUM: cam.pins.pwdn, RESET_GPIO_NUM: cam.pins.reset, XCLK_GPIO_NUM: cam.pins.xclk,
        SIOD_GPIO_NUM: cam.pins.siod, SIOC_GPIO_NUM: cam.pins.sioc,
        Y2_GPIO_NUM: cam.pins.d0, Y3_GPIO_NUM: cam.pins.d1, Y4_GPIO_NUM: cam.pins.d2, Y5_GPIO_NUM: cam.pins.d3,
        Y6_GPIO_NUM: cam.pins.d4, Y7_GPIO_NUM: cam.pins.d5, Y8_GPIO_NUM: cam.pins.d6, Y9_GPIO_NUM: cam.pins.d7,
        VSYNC_GPIO_NUM: cam.pins.vsync, HREF_GPIO_NUM: cam.pins.href, PCLK_GPIO_NUM: cam.pins.pclk,
      };
      if (cam.flashLedGpio !== undefined) m.LED_GPIO_NUM = cam.flashLedGpio;
      for (const [k, v] of Object.entries(m)) g.set(k, v);
    }

    for (let pin = 0; pin <= 48; pin++) {
      g.set(`GPIO_NUM_${pin}`, pin);
      g.set(`D${pin}`, pin);
      g.set(`GPIO_${pin}`, pin);
      if (pin < 16) g.set(`GPIO_PIN_${pin}`, 1 << pin);
    }
    // After the generic D0..D48 numbers: boards whose pin ids are STM32 port pins but whose sketches use Arduino names (Nucleo: D13, A0): the name is that pin's number.
    for (const p of this.boardDef.pins) if (p.arduinoName && p.gpioNumber !== undefined) g.set(p.arduinoName, p.gpioNumber);
    for (const p of ['A', 'B', 'C', 'D'] as const) {
      g.set(`DDR${p}`, 0);
      g.set(`PORT${p}`, 0);
      g.set(`PIN${p}`, 0);
    }
  }

  /** Bytes the user typed into the serial monitor; Serial.available/read see them. */
  /** Arduino SerialN.begin(baud[, config[, rxPin, txPin]]): the pins are the only place a UART port learns which GPIO it
      listens on in this runtime. Called with no pins, the port stays unpinned and no wire reaches it. */
  private noteSerialPins(port: number, args: unknown[]): void {
    const rx = Number(args[2]);
    if (Number.isInteger(rx) && rx >= 0) this.serialRxPins[port] = rx;
  }

  /** The GPIO a UART port receives on: the pin the firmware named, or for the console UART the board's console RX pad. */
  public uartRxPin(port: number): number | undefined {
    if (this.serialRxPins[port] !== undefined) return this.serialRxPins[port];
    if (port !== 0) return undefined;
    return this.boardDef?.pins?.find((p) => p.type === 'uart_rx')?.gpioNumber;
  }

  /** Every UART port whose receive pin is this GPIO. A GPIO can feed more than one peripheral input, so this is a list;
      empty means no UART in this runtime listens on that pin and nothing can be delivered to it. */
  public uartRxPortsFor(gpio: number): number[] {
    const ports: number[] = [];
    for (const port of [0, 1, 2]) if (this.uartRxPin(port) === gpio) ports.push(port);
    return ports;
  }

  public sendSerialRx(text: string): number {
    return this.sendUartRx(0, text);
  }
  /** Bytes into one UART's RX queue (0 monitor, 1 Serial1, 2 Serial2). Bounded: bytes past SERIAL_BUF are dropped like a
      full FIFO, and the count returned is what was queued, so a caller can say how many were lost instead of asserting
      the number it offered. A port that does not exist queues nothing and returns 0. */
  public sendUartRx(port: number, text: string): number {
    const q = this.serialRx[port];
    if (!q) return 0;
    let queued = 0;
    for (let i = 0; i < text.length && q.length < SERIAL_BUF; i++) { q.push(text.charCodeAt(i) & 0xff); queued++; }
    return queued;
  }
  /** Everything Serial1 (port 1) or Serial2 (port 2) transmitted, last SERIAL_BUF characters. */
  public getUartTx(port: number): string { return this.uartTx[port] ?? ''; }
  /** Host-side value for touchRead(pin). generic-model: no real touch sensor model. */
  public setTouchValue(pin: number, value: number): void { this.touchValues.set(pin, value); }
  /** Host-side die temperature for temperatureRead(), degrees C. */
  public setTemperatureC(c: number): void { this.tempC = c; }

  /**
   * The pads the program has touched, keyed by gpio, as copies.
   *
   * This is a test-facing read surface, not a public API: there is no setter and no mutation path, and each PadState is
   * copied so a caller cannot write through it into the model. It exists because nothing user-visible reflects the latch,
   * so without it a case cannot tell a pad write that happened from one that was dropped.
   */
  public getMpyPads(): Array<[number, PadState]> {
    if (!this.mpyPadStore) return [];
    return this.mpyPadStore.entries().map(([gpio, pad]) => [gpio, { ...pad }] as [number, PadState]);
  }

  public getPinDrives(): Record<string, McuPinDriveState> {
    return this.pinDrives;
  }




  // ───────────── OLED (Adafruit_SSD1306 / SH110X): drawing surface → I2C → controller RAM ─────────────

  private oledSend(obj: any, control: number, bytes: number[]) {
    const bus = this.i2cBusFor(this.wireRef(this.wireObj));
    bus?.write(obj.addr, [control, ...bytes]);
  }

  private oledInit(obj: any) {
    const h = obj.gfx.height;
    // Same sequence the Adafruit libraries send in begin()
    this.oledSend(obj, 0x00, [0xae, 0xd5, 0x80, 0xa8, h - 1, 0xd3, 0x00, 0x40, 0x8d, 0x14, ...(obj.sh1106 ? [] : [0x20, 0x00]), 0xa1, 0xc8, 0xda, h === 64 ? 0x12 : 0x02, 0x81, 0xcf, 0xd9, 0xf1, 0xdb, 0x40, 0xa4, 0xa6, 0xaf]);
    this.i2cEvent(`OLED 0x${obj.addr.toString(16)} init`, `${obj.sh1106 ? 'SH1106' : 'SSD1306'} ${obj.gfx.width}x${h}`);
  }

  /** display(): stream the frame buffer to the controller exactly like the libraries do. */
  private oledFlush(obj: any) {
    const pages = obj.gfx.toPages() as number[];
    const w = obj.gfx.width as number;
    const rows = obj.gfx.height / 8;
    const chunk = (data: number[]) => { for (let i = 0; i < data.length; i += 16) this.oledSend(obj, 0x40, data.slice(i, i + 16)); };
    if (obj.sh1106) {
      for (let p = 0; p < rows; p++) { // page addressing, visible window starts at column 2
        this.oledSend(obj, 0x00, [0xb0 | p, 0x02, 0x10]);
        chunk(pages.slice(p * w, (p + 1) * w));
      }
    } else {
      this.oledSend(obj, 0x00, [0x22, 0, rows - 1, 0x21, 0, w - 1]);
      chunk(pages);
    }
  }

  private oledGfx(obj: any, method: string, args: any[]): boolean {
    const g = obj.gfx as Gfx;
    const n = (i: number, d = 0) => Number(args[i] ?? d);
    const color = (i: number) => (args[i] === undefined ? 1 : n(i));
    switch (method) {
      case 'clearDisplay': g.clear(); g.cursorX = 0; g.cursorY = 0; return false; // also lets the legacy text path see it
      case 'fillScreen': g.fillScreen(n(0)); return true;
      case 'drawPixel': g.drawPixel(n(0), n(1), color(2)); return true;
      case 'drawLine': g.drawLine(n(0), n(1), n(2), n(3), color(4)); return true;
      case 'drawFastHLine': g.drawFastHLine(n(0), n(1), n(2), color(3)); return true;
      case 'drawFastVLine': g.drawFastVLine(n(0), n(1), n(2), color(3)); return true;
      case 'drawRect': g.drawRect(n(0), n(1), n(2), n(3), color(4)); return true;
      case 'fillRect': g.fillRect(n(0), n(1), n(2), n(3), color(4)); return true;
      case 'drawCircle': g.drawCircle(n(0), n(1), n(2), color(3)); return true;
      case 'fillCircle': g.fillCircle(n(0), n(1), n(2), color(3)); return true;
      case 'drawBitmap': g.drawBitmap(n(0), n(1), Array.isArray(args[2]) ? args[2] : [], n(3), n(4), color(5)); return true;
      case 'setCursor': g.cursorX = n(0); g.cursorY = n(1); return false;
      case 'setTextSize': g.textSize = Math.max(1, Math.min(64, Number.isNaN(n(0, 1)) ? 1 : Math.trunc(n(0, 1)))); return true;
      case 'setTextColor': g.textColor = n(0, 1); return true;
      case 'setTextWrap': g.wrap = Boolean(args[0]); return true;
      case 'print': g.print(serialFormat(args[0], args[1])); return false;
      case 'println': g.print(serialFormat(args[0], args[1]) + '\n'); return false;
      case 'write': g.print(String.fromCharCode(n(0))); return true;
      case 'invertDisplay': this.oledSend(obj, 0x00, [args[0] ? 0xa7 : 0xa6]); return true;
      case 'dim': this.oledSend(obj, 0x00, [0x81, args[0] ? 0x00 : 0xcf]); return true;
      case 'display': this.oledFlush(obj); return false;
      default: return false;
    }
  }

  // ───────────── I2S ─────────────

  private i2sPorts = new Map<number, { fmt: I2sFormat; pins: I2sPins }>();

  private i2sPort(id: number) {
    let p = this.i2sPorts.get(id);
    if (!p) {
      p = { fmt: { sampleRate: 44100, bits: 32, slots: 'stereo' }, pins: {} };
      this.i2sPorts.set(id, p);
    }
    return p;
  }

  private setRef(ref: any, value: unknown) {
    if (ref && typeof ref === 'object' && ref.__ref) ref.set(value);
  }

  private i2sRead(port: { fmt: I2sFormat; pins: I2sPins }, buf: unknown, bytes: number, outRef: unknown): number {
    const per = port.fmt.bits / 8;
    const count = capCount(Math.floor(bytes / per), 65536);
    const data = this.callbacks.i2sRouter?.().read(port.pins, count, port.fmt) ?? new Array<number>(count).fill(0);
    if (Array.isArray(buf)) data.forEach((v, i) => { buf[i] = v; });
    this.setRef(outRef, count * per);
    this.callbacks.onProtocolEvent({
      bus: 'I2S', boardId: this.board.id,
      summary: `I2S RX ${count} words @ ${port.fmt.sampleRate} Hz`,
      detail: this.callbacks.i2sRouter?.().read ? `${port.fmt.bits}-bit ${port.fmt.slots}` : 'no router',
    });
    return 0;
  }

  private i2sWrite(port: { fmt: I2sFormat; pins: I2sPins }, buf: unknown, bytes: number, outRef: unknown): number {
    const per = port.fmt.bits / 8;
    const count = capCount(Math.floor(bytes / per), 65536);
    const samples = Array.isArray(buf) ? buf.slice(0, count).map((v) => Number(v) | 0) : [];
    this.callbacks.i2sRouter?.().write(port.pins, samples, port.fmt);
    this.setRef(outRef, count * per);
    this.callbacks.onProtocolEvent({
      bus: 'I2S', boardId: this.board.id,
      summary: `I2S TX ${count} words @ ${port.fmt.sampleRate} Hz`,
      detail: `${port.fmt.bits}-bit ${port.fmt.slots}`,
    });
    return 0;
  }

  // ───────────── I2C ─────────────

  private i2cBusFor(wire?: { sda?: number; scl?: number }): I2cBus | null {
    return this.callbacks.i2cBus?.(wire?.sda, wire?.scl) ?? null;
  }

  // ---- I2C pad edges: one pad master per controller (I2C0/I2C1); see esp32sim/i2cPad.ts. ----
  private i2cPads = new Map<number, I2cPadMaster>();
  private i2cPadPins = new Map<number, { sda?: number; scl?: number }>();

  /** The board's default I2C GPIOs (its typed SDA/SCL header pins): what Wire.begin() with no arguments routes I2C0 to. */
  private defaultI2cGpios(): { sda?: number; scl?: number } {
    return {
      sda: this.boardDef.pins.find((p) => p.type === 'i2c_sda')?.gpioNumber,
      scl: this.boardDef.pins.find((p) => p.type === 'i2c_scl')?.gpioNumber,
    };
  }

  /** A Wire reference carrying the controller and the configured clock, for the I2C helpers below. */
  private wireRef(obj: any): ({ sda?: number; scl?: number; __port?: number; _sclHz?: number } & object) | undefined {
    return obj ? { sda: obj.sda, scl: obj.scl, __port: obj.__port ?? 0, _sclHz: obj._sclHz } : undefined;
  }

  /** The pad master for a Wire object's controller, or null when edges cannot be stamped (no sink or no CPU clock). */
  private i2cPadFor(wire?: { __port?: number } | null): I2cPadMaster | null {
    if (!this.callbacks.onI2cPadEdges) return null;
    // The one configured guest CPU clock (idea 1, guestClock.ts): edge cycles mean nothing at another rate.
    const hz = (this.configuredCpuMhz() || 0) * 1e6;
    if (!hz) return null;
    const port = Number(wire?.__port ?? 0);
    let m = this.i2cPads.get(port);
    if (!m) {
      m = new I2cPadMaster(port, {
        hz,
        nowCycle: () => Math.round((this.simTimeMs / 1000) * hz),
        onEdges: (edges) => {
          const pins = this.i2cPadPins.get(port) ?? {};
          this.callbacks.onI2cPadEdges!({ boardId: this.board.id, port, sdaGpio: pins.sda, sclGpio: pins.scl, sclHz: m!.clockHz, edges });
        },
      });
      this.i2cPads.set(port, m);
    }
    return m;
  }

  /** The pins this transaction is routed to (the GPIO matrix), remembered for the edge batch metadata. */
  private rememberI2cPins(wire?: { sda?: number; scl?: number; __port?: number }) {
    const port = Number(wire?.__port ?? 0);
    const d = this.defaultI2cGpios();
    this.i2cPadPins.set(port, { sda: wire?.sda ?? d.sda, scl: wire?.scl ?? d.scl });
  }

  private i2cEvent(summary: string, detail: string) {
    this.callbacks.onProtocolEvent({ bus: 'I2C', boardId: this.board.id, summary, detail });
  }

  private wireObj: any;

  // ---- SD.h state: one active card per board; volumes cached per physical card ----
  private sdActiveCard: SdCard | null = null;
  private sdReady = new Set<SdCard>();
  private sdVolumes = new Map<SdCard, ReturnType<typeof mountFat32>>();

  private sdVolume() {
    const card = this.sdActiveCard;
    if (!card || !this.sdReady.has(card)) return null;
    let v = this.sdVolumes.get(card);
    if (!v) {
      v = mountFat32(new SpiBlockIO(card));
      this.sdVolumes.set(card, v);
    }
    return v;
  }

  private invokeSd(method: string, args: any[]): any {
    if (method === 'begin') {
      const cs = args[0] !== undefined ? Number(args[0]) : (this.callbacks.sdDefaultCs?.() ?? 10);
      const card = this.callbacks.sdCard?.(cs, args[1] !== undefined ? Number(args[1]) : undefined, args[2] !== undefined ? Number(args[2]) : undefined, args[3] !== undefined ? Number(args[3]) : undefined) ?? null;
      if (!card) return 0; // no card on those pins: begin fails like the real library
      this.sdActiveCard = card;
      if (!this.sdReady.has(card)) {
        if (!sdSpiInit(card)) return 0;
        this.sdReady.add(card);
      }
      this.callbacks.onProtocolEvent({ bus: 'SPI', boardId: this.board.id, summary: 'SD card init (SDHC, SPI mode)', detail: `CS=GPIO${cs}, FAT32 ${card.blockCount / 2048} MB` });
      return 1;
    }
    const vol = this.sdVolume();
    if (!vol) return method === 'open' ? { __file: true, valid: false } : 0;
    if (method === 'exists') return vol.exists(String(args[0] ?? '')) ? 1 : 0;
    if (method === 'mkdir') {
      try {
        vol.mkdir(String(args[0] ?? ''));
        return 1;
      } catch {
        return 0;
      }
    }
    if (method === 'remove') {
      try {
        vol.remove(String(args[0] ?? ''));
        return 1;
      } catch {
        return 0;
      }
    }
    if (method === 'open') {
      const path = String(args[0] ?? '');
      const write = Number(args[1] ?? 0) === 1; // FILE_WRITE: open for append (Arduino SD semantics)
      try {
        if (write) {
          const existing = vol.exists(path) ? vol.readFile(path) : new Uint8Array(0);
          return { __file: true, valid: true, vol, path, write: true, buf: Array.from(existing) };
        }
        return { __file: true, valid: true, vol, path, write: false, buf: Array.from(vol.readFile(path)), pos: 0 };
      } catch {
        return { __file: true, valid: false };
      }
    }
    return 0;
  }

  private invokeFile(obj: any, method: string, args: any[]): any {
    if (!obj.valid) return 0;
    if (method === 'print' || method === 'println' || method === 'write') {
      if (!obj.write) return 0;
      const text =
        method === 'write'
          ? typeof args[0] === 'number'
            ? String.fromCharCode(Number(args[0]) & 0xff)
            : String(args[0] ?? '')
          : serialFormat(args[0], args[1]) + (method === 'println' ? '\r\n' : '');
      for (const ch of text) obj.buf.push(ch.charCodeAt(0));
      return text.length;
    }
    if (method === 'flush' || method === 'close') {
      if (obj.write) obj.vol.writeFile(obj.path, Uint8Array.from(obj.buf));
      obj.valid = false;
      return 0;
    }
    if (method === 'size') return obj.buf.length;
    if (method === 'available') return obj.write ? 0 : obj.buf.length - (obj.pos ?? 0);
    if (method === 'read') {
      if (obj.write || (obj.pos ?? 0) >= obj.buf.length) return -1;
      return obj.buf[obj.pos++];
    }
    if (method === 'peek') {
      return obj.write || (obj.pos ?? 0) >= obj.buf.length ? -1 : obj.buf[obj.pos];
    }
    if (method === 'name') return obj.path;
    return 0;
  }

  /** Port 1 without begin(sda, scl) has nothing routed through the GPIO matrix: no edges, and nothing answers. */
  private unroutedPort1(wire?: { sda?: number; scl?: number; __port?: number }): boolean {
    return (wire?.__port ?? 0) === 1 && (wire?.sda === undefined || wire?.scl === undefined);
  }

  private i2cWrite(addr: number, bytes: number[], wire?: { sda?: number; scl?: number; __port?: number; _sclHz?: number }, stop = true): boolean {
    if (this.unroutedPort1(wire)) {
      this.i2cEvent(`I2C1 W 0x${addr.toString(16).padStart(2, '0')} [${bytes.map((b) => b.toString(16).padStart(2, '0')).join(' ')}]`, 'NACK — Wire1 has no pins: begin(sda, scl) first (the GPIO matrix routes nothing until then)');
      return false;
    }
    const bus = this.i2cBusFor(wire);
    const pad = this.i2cPadFor(wire);
    let ack: boolean;
    if (bus && pad) {
      this.rememberI2cPins(wire);
      if (wire?._sclHz) pad.setClock(wire._sclHz);
      ack = pad.write(bus, addr, bytes, { stop });
    } else {
      ack = bus ? bus.write(addr, bytes) : true; // no bus information (headless runs): behave as before
    }
    this.i2cEvent(
      `I2C W 0x${addr.toString(16).padStart(2, '0')} [${bytes.map((b) => b.toString(16).padStart(2, '0')).join(' ')}]`,
      ack ? 'ACK' : 'NACK — no powered device at this address on the wired bus',
    );
    return ack;
  }

  private i2cRead(addr: number, count: number, wire?: { sda?: number; scl?: number; __port?: number; _sclHz?: number }, stop = true): number[] | null {
    count = capCount(count, 4096);
    if (this.unroutedPort1(wire)) {
      this.i2cEvent(`I2C1 R 0x${addr.toString(16).padStart(2, '0')} ×${count}`, 'NACK — Wire1 has no pins: begin(sda, scl) first (the GPIO matrix routes nothing until then)');
      return null;
    }
    const bus = this.i2cBusFor(wire);
    const pad = this.i2cPadFor(wire);
    let data: number[] | null;
    if (bus && pad) {
      this.rememberI2cPins(wire);
      if (wire?._sclHz) pad.setClock(wire._sclHz);
      data = pad.read(bus, addr, count, { stop });
    } else {
      data = bus ? bus.read(addr, count) : new Array<number>(count).fill(0);
    }
    this.i2cEvent(
      `I2C R 0x${addr.toString(16).padStart(2, '0')} ×${count}`,
      data ? data.map((b) => b.toString(16).padStart(2, '0')).join(' ') : 'NACK — no powered device at this address on the wired bus',
    );
    return data;
  }

  // ---- EEPROM (AVR EEPROM.h; arduino-esp32 EEPROM.h emulation). Kept for the run, not across a simulator restart. Erased bytes read 0xFF. ----
  private eepromMem: Uint8Array | null = null;
  private eepromBegun = false;

  private eepromSize(): number {
    if (this.boardDef.family !== 'avr8') return 0; // ESP32 and others: set by begin(size)
    const cpu = String(this.boardDef.cpu ?? '');
    if (/2560/.test(cpu)) return 4096;
    if (/ATtiny2313/i.test(cpu)) return 128;
    if (/ATtiny8[45]|ATmega16A|ATmega8\b/i.test(cpu)) return 512;
    return 1024; // ATmega328P, ATmega32A, 32U4
  }

  private eepromNote(key: string, summary: string, detail: string): void {
    if (this.unsupportedSeen.has(key)) return;
    this.unsupportedSeen.add(key);
    this.callbacks.onProtocolEvent({ bus: 'Sim', boardId: this.board.id, summary, detail });
  }

  /** The EEPROM byte array, or null (with a loud notice) when ESP32 code uses it before begin(size). */
  private eepromArr(): Uint8Array | null {
    if (this.eepromMem) return this.eepromMem;
    if (this.boardDef.family === 'avr8') { this.eepromMem = new Uint8Array(this.eepromSize()).fill(0xff); return this.eepromMem; }
    this.eepromNote('eeprom-nobegin', 'EEPROM used before EEPROM.begin(size)', 'On ESP32 EEPROM.begin(size) must run first. Reads return 0 and writes are ignored until it does.');
    return null;
  }

  private eepromRead(addr: number): number {
    const m = this.eepromArr();
    if (!m) return 0;
    if (!Number.isInteger(addr) || addr < 0 || addr >= m.length) {
      this.eepromNote('eeprom-range', `EEPROM address ${addr} is outside 0..${m.length - 1}`, 'The simulator returns 0 for a read past the end and ignores a write there. Real boards differ (AVR wraps or ignores, ESP32 logs an error).');
      return 0;
    }
    return m[addr];
  }

  private eepromWrite(addr: number, val: number): void {
    const m = this.eepromArr();
    if (!m) return;
    if (!Number.isInteger(addr) || addr < 0 || addr >= m.length) { this.eepromRead(addr); return; }
    m[addr] = val & 0xff;
  }

  /** Bytes of a value as stored by EEPROM.put: ints little-endian at their C width, floats as IEEE single. */
  private eepromBytes(v: unknown, size: number, isFloat: boolean): number[] {
    if (isFloat && (size === 4 || size === 8)) { const dv = new DataView(new ArrayBuffer(size)); if (size === 8) dv.setFloat64(0, Number(v), true); else dv.setFloat32(0, Number(v), true); return Array.from({ length: size }, (_, i) => dv.getUint8(i)); }
    const n = Math.trunc(Number(v instanceof CChar ? v.num() : v)) >>> 0;
    return Array.from({ length: size }, (_, i) => (i < 4 ? (n >>> (8 * i)) & 0xff : 0));
  }

  private eepromValue(bytes: number[], size: number, isFloat: boolean, wk: ValKind | undefined): number {
    if (isFloat && (size === 4 || size === 8)) { const dv = new DataView(new ArrayBuffer(size)); bytes.forEach((b, i) => dv.setUint8(i, b)); return size === 8 ? dv.getFloat64(0, true) : dv.getFloat32(0, true); }
    let n = 0;
    for (let i = Math.min(size, 4) - 1; i >= 0; i--) n = (n << 8) | bytes[i];
    n >>>= 0;
    return Number(coerceKind(wk ?? 'u32', n, this.intBits));
  }

  private invokeEeprom(method: string, args: any[]): any {
    switch (method) {
      case 'begin': {
        if (this.boardDef.family === 'avr8') return 0;
        const size = Math.trunc(Number(args[0] ?? 0));
        if (!(size > 0)) { this.eepromNote('eeprom-begin', `EEPROM.begin(${size}) failed`, 'ESP32 EEPROM.begin needs a size above 0 (arduino-esp32 EEPROM.cpp returns false for 0). begin returned false.'); return 0; }
        if (!this.eepromMem || this.eepromMem.length !== size) { const old = this.eepromMem; this.eepromMem = new Uint8Array(size).fill(0xff); if (old) this.eepromMem.set(old.subarray(0, Math.min(old.length, size))); }
        this.eepromBegun = true;
        return 1;
      }
      case 'read': return this.eepromRead(Number(args[0] ?? 0));
      case 'write': case 'update': this.eepromWrite(Number(args[0] ?? 0), Number(args[1] ?? 0)); return 0;
      case 'length': return this.eepromMem ? this.eepromMem.length : this.boardDef.family === 'avr8' ? this.eepromSize() : 0;
      case 'commit': return this.eepromMem ? 1 : 0;
      case 'end': return 0;
      case 'isValid': return this.eepromMem ? 1 : 0;
      case 'get': case 'put':
        this.eepromNote(`eeprom-${method}`, `EEPROM.${method}() needs a variable or a number`, 'The simulator supports get/put of a single int, float or char variable or literal. This call was ignored.');
        return 0;
      default:
        this.reportUnsupported(`EEPROM.${method}`);
        return 0;
    }
  }

  /** EEPROM.put(addr, value) and EEPROM.get(addr, var) for scalars: the variable node gives the C type. Returns undefined when the call is not a supported scalar get/put. */
  private eepromGetPut(method: string, argNodes: ExprNode[], scope: Map<string, any>): number | undefined {
    if (argNodes.length !== 2) return undefined;
    const addr = Number(this.evalExpr(argNodes[0], scope));
    const node = argNodes[1];
    let size: number | undefined;
    let isFloat = false;
    let wk: ValKind | undefined;
    if (node.kind === 'id') {
      const sz = this.sizeofScalar(node.name, scope);
      const cur = this.lookupVar(node.name, scope);
      const isCh = scope.has(`\u0000char:${node.name}`) || this.globalScope.has(`\u0000char:${node.name}`);
      isFloat = this.varType(node.name, scope) === 'f';
      const isDbl = this.boardDef.family !== 'avr8' && (scope.has(`\u0000dbl:${node.name}`) || this.globalScope.has(`\u0000dbl:${node.name}`)); // double is 8 bytes on ESP32, 4 on AVR
      size = isFloat ? (isDbl ? 8 : 4) : sz;
      if (typeof cur === 'object' && cur !== null && !(cur instanceof CChar)) size = undefined; // struct or array
      const k = `\u0000wk:${node.name}`;
      wk = (scope.has(k) ? scope.get(k) : this.globalScope.get(k)) as ValKind | undefined;
      if (isCh) wk = 'i8';
    } else if (method === 'put' && node.kind === 'num') {
      isFloat = !!node.float;
      size = isFloat ? (this.boardDef.family !== 'avr8' && !node.single ? 8 : 4) : node.long ? 4 : this.intBits / 8; // an unsuffixed 1.5 is a double
    } else if (method === 'put' && node.kind === 'chr') size = 1;
    if (size === undefined) return undefined;
    if (method === 'put') {
      const bytes = this.eepromBytes(this.evalExpr(node, scope), size, isFloat);
      bytes.forEach((b, i) => this.eepromWrite(addr + i, b));
      return 0;
    }
    if (node.kind !== 'id') return undefined;
    const bytes = Array.from({ length: size }, (_, i) => this.eepromRead(addr + i));
    const v = this.eepromValue(bytes, size, isFloat, wk);
    this.assignVar(node.name, scope.has(`\u0000char:${node.name}`) || this.globalScope.has(`\u0000char:${node.name}`) ? mkChar(v) : v, scope);
    return 0;
  }

  /**
   * Arduino SPI.h in master mode, one byte at a time.
   *
   * begin(), end() and the settings calls configure a peripheral the simulator already has, so they change nothing a
   * case can see: a transfer is atomic here, so there is no clock divider or data mode to honour. transfer(v) clocks v
   * out on the board's MOSI and SCK pads and returns the byte the parts on those nets gave back on MISO. The buffer
   * form transfer(buf, len) is not modelled and says so, as does anything else this does not cover.
   */
  private invokeSpi(method: string, args: any[]): any {
    switch (method) {
      case 'begin': case 'end': case 'beginTransaction': case 'endTransaction':
      case 'setBitOrder': case 'setDataMode': case 'setClockDivider':
      case 'usingInterrupt': case 'notUsingInterrupt':
        return undefined;
      case 'transfer': {
        // The one-byte form only. transfer(buf, len) and any non-numeric argument are refused loudly and never touch
        // the bus: Number([1,2,3]) is NaN, and masking that to a byte would clock a 0 into every part on the bus and,
        // on a latch edge, move the outputs. A silent wrong byte is worse than a refusal.
        const v = args[0];
        if (args.length > 1 || typeof v !== 'number' || Number.isNaN(v)) {
          this.reportUnsupported('SPI.transfer');
          return 0;
        }
        return this.callbacks.onSpiByte ? this.callbacks.onSpiByte(v & 0xff) : 0;
      }
      default:
        this.reportUnsupported(`SPI.${method}`);
        return 0;
    }
  }

  /**
   * machine.SPI / machine.SoftSPI methods, in master mode.
   *
   * write(buf) clocks every byte out and returns how many it sent; read(n, write=0xff) clocks n bytes and returns what
   * came back; readinto(buf) fills a buffer; write_readinto(wr, rd) clocks one byte out and one in per position. Every
   * byte is one atomic transfer, so there is no clock divider, polarity or phase to honour - the constructor refuses a
   * non-default one by name rather than pretending. init() and deinit() change nothing a case can see.
   */
  private invokeMpySpi(obj: any, method: string, args: any[]): any {
    const pins = { sck: obj.__spiSck, mosi: obj.__spiMosi, miso: obj.__spiMiso };
    const byteOf = (v: any): number | undefined => {
      if (typeof v === 'number' && Number.isFinite(v)) return v & 0xff;
      if (v instanceof CChar) return v.num() & 0xff;
      return undefined;
    };
    const bytesOf = (v: any): number[] | undefined => {
      if (v instanceof PyBytes) return Array.from({ length: v.length }, (_, i) => v.byte(i));
      if (Array.isArray(v)) return v.map((b) => byteOf(b) ?? 0);
      return undefined;
    };
    const transfer = (mosi: number): number => {
      if (obj.__spiRefused) {
        this.libcFail(`${obj.__spiKind}.transfer`, `this ${obj.__spiKind} was created with ${obj.__spiRefused}, which is not modelled, so it refuses every transfer: nothing was sent and nothing was clocked`, 0);
        return 0;
      }
      if (obj.__spiNoWire) {
        this.libcFail(`${obj.__spiKind}.transfer`, `${obj.__spiKind} was created without both sck and mosi, so there is no pad to clock a bit onto and nothing was sent`, 0);
        return 0;
      }
      return this.callbacks.onSpiByte ? this.callbacks.onSpiByte(mosi & 0xff, pins) : 0;
    };
    switch (method) {
      case 'init': case 'deinit':
        return undefined;
      case 'write': {
        const data = bytesOf(args[0]);
        if (!data) return this.libcFail('SPI.write', 'SPI.write() takes a bytes-like value; nothing was sent', 0);
        data.forEach(transfer);
        return data.length;
      }
      case 'read': {
        const n = Number(args[0] ?? 0);
        if (!Number.isInteger(n) || n < 0) return this.libcFail('SPI.read', 'SPI.read() takes a byte count; nothing was read', new PyBytes(''));
        const fill = args.length > 1 ? (byteOf(args[1]) ?? 0) : 0;
        let out = '';
        for (let i = 0; i < n; i++) out += String.fromCharCode(transfer(fill) & 0xff);
        return new PyBytes(out);
      }
      case 'readinto': {
        const buf = args[0];
        const n = buf instanceof PyBytes ? buf.length : Array.isArray(buf) ? buf.length : 0;
        for (let i = 0; i < n; i++) {
          const b = transfer(0) & 0xff;
          if (Array.isArray(buf)) buf[i] = b;
        }
        return n;
      }
      case 'write_readinto': {
        const wr = bytesOf(args[0]);
        const rd = args[1];
        if (!wr || !(rd instanceof PyBytes || Array.isArray(rd))) return this.libcFail('SPI.write_readinto', 'SPI.write_readinto() takes a buffer to write and a buffer to fill; nothing was transferred', 0);
        const n = Math.min(wr.length, rd instanceof PyBytes ? rd.length : rd.length);
        const got: number[] = [];
        for (let i = 0; i < n; i++) got.push(transfer(wr[i]) & 0xff);
        if (Array.isArray(rd)) got.forEach((b, i) => { rd[i] = b; });
        return n;
      }
      default:
        this.reportUnsupported(`SPI.${method}`);
        return 0;
    }
  }

  private invokeWire(obj: any, method: string, args: any[]): any {
    this.wireObj = obj;
    const pins = this.wireRef(obj);
    switch (method) {
      case 'begin':
        if (typeof args[0] === 'number' && typeof args[1] === 'number') {
          obj.sda = args[0];
          obj.scl = args[1];
        }
        obj._tx = [];
        obj._rx = [];
        return 1;
      case 'beginTransmission':
        obj._txAddr = Number(args[0] ?? 0) & 0x7f;
        obj._tx = [];
        return 0;
      case 'write': {
        const tx: number[] = obj._tx ?? (obj._tx = []);
        // Wire's TX buffer: 32 bytes on AVR (ArduinoCore-avr Wire.h BUFFER_LENGTH), 128 on arduino-esp32 (I2C_BUFFER_LENGTH). A byte that does not fit is dropped;
        // write(byte) then returns 0. A bulk write returns the full count on AVR and the number written on ESP32.
        const cap = this.boardDef.family === 'avr8' ? 32 : 128;
        const put = (b: number): number => (tx.length >= cap ? 0 : (tx.push(b & 0xff), 1));
        let n = 0;
        // write(buffer, length): the second argument is the byte count, not another byte
        const bulk = args.length === 2 && (Array.isArray(args[0]) || typeof args[0] === 'string') && typeof args[1] === 'number';
        const list = bulk ? [args[0]] : args;
        const bulkLen = bulk ? Math.max(0, Math.trunc(args[1])) : Infinity;
        for (const a of list) {
          if (Array.isArray(a) || typeof a === 'string') {
            const bytes = (Array.isArray(a) ? a.map((b) => Number(b)) : [...a].map((ch) => ch.charCodeAt(0))).slice(0, bulkLen);
            let wrote = 0;
            for (const b of bytes) { if (!put(b)) break; wrote++; }
            if (this.boardDef.family === 'avr8') { for (let i = wrote; i < bytes.length; i++) put(bytes[i]); n += bytes.length; } else n += wrote;
          } else n += put(Number(a));
        }
        return n;
      }
      case 'endTransmission': {
        // endTransmission(false) holds the bus (no STOP); the next requestFrom/write on this controller opens with a repeated START.
        // In Arduino mode false arrives as the number 0 (C truth values, see truthOf), so test truthiness, not identity.
        const ack = this.i2cWrite(Number(obj._txAddr ?? 0), obj._tx ?? [], pins, args[0] === undefined ? true : !!args[0]);
        obj._tx = [];
        return ack ? 0 : 2; // 2 = NACK on transmit of address
      }
      case 'requestFrom': {
        // Two guards: the request is clamped to the board's Wire RX buffer (32 on AVR, 128 on ESP32), and a sketch count such as 1e9, Infinity or NaN is first bounded to 256 (NaN becomes 0) so it cannot hang the tab.
        const n = Math.min(this.boardDef.family === 'avr8' ? 32 : 128, capCount(args[1] ?? 0, 256));
        // requestFrom(addr, n, false) holds the bus after the read (no STOP), like the Arduino sendStop argument.
        const data = this.i2cRead(Number(args[0] ?? 0) & 0x7f, n, pins, args[2] === undefined ? true : !!args[2]);
        obj._rx = data ?? [];
        return obj._rx.length;
      }
      case 'available':
        return (obj._rx ?? []).length;
      case 'read':
        return (obj._rx ?? []).length ? obj._rx.shift() : -1;
      case 'peek':
        return (obj._rx ?? []).length ? obj._rx[0] : -1;
      case 'setClock': {
        // The bus clock now drives the synthesized pad edges (UM10204 timing at the configured clock). The sim models
        // Standard/Fast mode only; above 400 kHz the edges use Fast-mode timing (ESP32-S3 master mode caps SCL at 400 kHz too).
        const hz = Number(args[0] ?? 0);
        if (Number.isFinite(hz) && hz > 0) {
          if (hz > I2C_MAX_SCL_HZ && !this.unsupportedSeen.has('wire-fmplus')) {
            this.unsupportedSeen.add('wire-fmplus');
            this.i2cEvent(`Wire.setClock(${hz}) above Fast-mode`, `The pad edges use ${I2C_MAX_SCL_HZ} Hz timing (UM10204 F/S modes only; Fast-mode Plus is not modelled). The byte-level bus is unchanged.`);
          }
          obj._sclHz = Math.min(hz, I2C_MAX_SCL_HZ);
        }
        return 0;
      }
      case 'setPins':
        // arduino-esp32 TwoWire::setPins(sda, scl): reroute the controller through the GPIO matrix.
        if (typeof args[0] === 'number' && typeof args[1] === 'number') { obj.sda = args[0]; obj.scl = args[1]; }
        return 0;
      case 'end':
        this.i2cPadFor(pins)?.release(); // a held bus gets its STOP
        return 0;
      default:
        if (!['setTimeOut', 'setTimeout', 'flush'].includes(method)) this.reportUnsupported(`Wire.${method}`); // timeouts and flush do not change the simulated bus
        return 0;
    }
  }

  private i2cReg(addr: number, reg: number, count: number, pins?: { sda?: number; scl?: number }): number[] | null {
    if (!this.i2cWrite(addr, [reg], pins)) return null;
    return this.i2cRead(addr, count, pins);
  }

  private invokeBosch(obj: any, method: string, args: any[]): any {
    const w = this.wireRef(this.wireObj);
    const s16 = (b: number[], i: number) => ((b[i + 1] << 8) | b[i]) << 16 >> 16;
    const u16 = (b: number[], i: number) => (b[i + 1] << 8) | b[i];
    const loadCal = (): BoschCal | null => {
      const a = this.i2cReg(obj.addr, 0x88, 24, w);
      if (!a) return null;
      const cal: BoschCal = { T1: u16(a, 0), T2: s16(a, 2), T3: s16(a, 4), P1: u16(a, 6), P2: s16(a, 8), P3: s16(a, 10), P4: s16(a, 12), P5: s16(a, 14), P6: s16(a, 16), P7: s16(a, 18), P8: s16(a, 20), P9: s16(a, 22), H1: 0, H2: 0, H3: 0, H4: 0, H5: 0, H6: 0 };
      if (obj.chip === 0x60) {
        const h1 = this.i2cReg(obj.addr, 0xa1, 1, w);
        const h = this.i2cReg(obj.addr, 0xe1, 7, w);
        if (h1 && h) {
          cal.H1 = h1[0]; cal.H2 = s16(h, 0); cal.H3 = h[2];
          cal.H4 = ((h[3] << 24) >> 20) | (h[4] & 0x0f); // signed 12 bit: e4[7:0] << 4 | e5[3:0]
          cal.H5 = ((h[5] << 24) >> 20) | (h[4] >> 4); // e6[7:0] << 4 | e5[7:4]
          cal.H6 = (h[6] << 24) >> 24;
        }
      }
      return cal;
    };
    // One conversion read: [adcT, adcP, adcH] from the data registers, or null if no device answered.
    const readRaw = () => {
      const d = this.i2cReg(obj.addr, 0xf7, obj.chip === 0x60 ? 8 : 6, w);
      if (!d) return null;
      return { adcP: (d[0] << 12) | (d[1] << 4) | (d[2] >> 4), adcT: (d[3] << 12) | (d[4] << 4) | (d[5] >> 4), adcH: obj.chip === 0x60 ? (d[6] << 8) | d[7] : 0x8000 };
    };
    const celsius = (): { tC: number; tFine: number } => {
      if (!obj.cal) return { tC: NaN, tFine: 0 };
      const r = readRaw();
      if (!r || r.adcT === 0x80000) return { tC: NaN, tFine: 0 }; // temperature measurement skipped: the library reports NaN like Adafruit's
      const { t, tFine } = compensateT(obj.cal, r.adcT);
      return { tC: t / 100, tFine };
    };
    switch (method) {
      case 'begin': {
        const a = typeof args[0] === 'number' && args[0] > 0 ? args[0] & 0x7f : 0x77;
        obj.addr = a;
        const id = this.i2cReg(a, 0xd0, 1, w);
        const ok = id && (obj.chip === 0x58 ? id[0] >= 0x56 && id[0] <= 0x58 : id[0] === 0x60);
        if (!ok) return 0;
        this.i2cWrite(a, [0xe0, 0xb6], w); // soft reset, as the Adafruit libraries do
        obj.cal = loadCal();
        if (obj.chip === 0x60) this.i2cWrite(a, [0xf2, 0x05], w); // humidity x16
        this.i2cWrite(a, [0xf4, 0xb7], w); // temperature x16, pressure x16, normal mode (library default)
        return obj.cal ? 1 : 0;
      }
      case 'sensorID': { // Adafruit: read8(CHIPID 0xD0); 0 when nothing answers
        const id = this.i2cReg(obj.addr, 0xd0, 1, w);
        return id ? id[0] : 0;
      }
      case 'seaLevelForAltitude': // Adafruit: atmospheric / pow(1 - altitude / 44330, 5.255), hPa in and out
        return Number(args[1]) / Math.pow(1 - Number(args[0]) / 44330, 5.255);
      case 'setSampling': {
        // BMP280: (mode, temp, press, filter, standby). BME280: (mode, temp, press, hum, filter, standby).
        const bme = obj.chip === 0x60;
        const n = (i: number, d: number) => (typeof args[i] === 'number' && Number.isFinite(args[i]) ? args[i] & 7 : d);
        const mode = n(0, 3), ts = n(1, 5), ps = n(2, 5);
        const hs = bme ? n(3, 5) : 0, filter = n(bme ? 4 : 3, 0), standby = n(bme ? 5 : 4, 0);
        if (bme) this.i2cWrite(obj.addr, [0xf2, hs], w);
        this.i2cWrite(obj.addr, [0xf5, (standby << 5) | (filter << 2)], w);
        this.i2cWrite(obj.addr, [0xf4, (ts << 5) | (ps << 2) | (mode & 3)], w);
        return 0;
      }
      case 'takeForcedMeasurement': { // sets forced mode keeping the oversampling bits; the part converts once and returns to sleep
        const m = this.i2cReg(obj.addr, 0xf4, 1, w);
        if (!m) return 0;
        this.i2cWrite(obj.addr, [0xf4, (m[0] & ~3) | 1], w);
        return 1;
      }
      case 'readTemperature': return celsius().tC;
      case 'readPressure': {
        const { tFine } = celsius();
        const r = readRaw();
        if (!obj.cal || !r || r.adcP === 0x80000) return NaN;
        return compensateP(obj.cal, r.adcP, tFine) / 256; // Pa
      }
      case 'readHumidity': {
        if (obj.chip !== 0x60) return NaN;
        const { tFine } = celsius();
        const r = readRaw();
        if (!obj.cal || !r || r.adcH === 0x8000) return NaN;
        return compensateH(obj.cal, r.adcH, tFine) / 1024;
      }
      case 'readAltitude': {
        const sea = Number(args[0] ?? 1013.25);
        const { tFine } = celsius();
        const r = readRaw();
        if (!obj.cal || !r || r.adcP === 0x80000) return NaN;
        const hPa = compensateP(obj.cal, r.adcP, tFine) / 256 / 100;
        return 44330 * (1 - Math.pow(hPa / sea, 0.1903)); // Adafruit_BMP280::readAltitude
      }
      default: return 0;
    }
  }

  private invokeMpu(obj: any, method: string, args: any[]): any {
    const addr = obj.addr as number;
    const w = this.wireRef(this.wireObj);
    const reg = (r: number, n: number) => this.i2cReg(addr, r, n, w);
    const i16 = (b: number[], i: number) => ((b[i] << 8) | b[i + 1]) << 16 >> 16;
    const lsbG = () => [16384, 8192, 4096, 2048][obj.fsAccel] ?? 16384;
    const lsbDps = () => [131, 65.5, 32.8, 16.4][obj.fsGyro] ?? 131;
    switch (method) {
      case 'initialize':
        this.i2cWrite(addr, [0x6b, 0x01], w); // wake, clock = gyro X PLL
        return 0;
      case 'testConnection': {
        const b = reg(0x75, 1);
        return b && b[0] === 0x68 ? 1 : 0;
      }
      case 'begin': { // Adafruit_MPU6050::begin(addr = 0x68)
        const a = typeof args[0] === 'number' && args[0] > 0 ? args[0] & 0x7f : 0x68;
        obj.addr = a;
        const id = this.i2cReg(a, 0x75, 1, w);
        if (!id || id[0] !== 0x68) return 0;
        this.i2cWrite(a, [0x6b, 0x01], w);
        return 1;
      }
      case 'setSleepEnabled': {
        const cur = reg(0x6b, 1);
        if (cur) this.i2cWrite(addr, [0x6b, args[0] ? cur[0] | 0x40 : cur[0] & ~0x40], w);
        return 0;
      }
      case 'setFullScaleAccelRange':
      case 'setAccelerometerRange':
        obj.fsAccel = Math.max(0, Math.min(3, Number(args[0] ?? 0)));
        this.i2cWrite(addr, [0x1c, obj.fsAccel << 3], w);
        return 0;
      case 'setFullScaleGyroRange':
      case 'setGyroRange':
        obj.fsGyro = Math.max(0, Math.min(3, Number(args[0] ?? 0)));
        this.i2cWrite(addr, [0x1b, obj.fsGyro << 3], w);
        return 0;
      case 'getAccelerationX': case 'getAccelerationY': case 'getAccelerationZ': {
        const b = reg(0x3b, 6);
        return b ? i16(b, 'XYZ'.indexOf(method.slice(-1)) * 2) : 0;
      }
      case 'getMotion6': {
        // MPU6050::getMotion6(&ax, &ay, &az, &gx, &gy, &gz): one burst read of registers 0x3B..0x48 (accel XYZ, temp, gyro XYZ), raw counts
        const b = reg(0x3b, 14);
        const vals = b ? [i16(b, 0), i16(b, 2), i16(b, 4), i16(b, 8), i16(b, 10), i16(b, 12)] : [0, 0, 0, 0, 0, 0];
        vals.forEach((v, i) => { const r = args[i]; if (r && typeof r === 'object' && r.__ref) r.set(v); });
        return 0;
      }
      case 'getRotationX': case 'getRotationY': case 'getRotationZ': {
        const b = reg(0x43, 6);
        return b ? i16(b, 'XYZ'.indexOf(method.slice(-1)) * 2) : 0;
      }
      case 'getTemperature': {
        const b = reg(0x41, 2);
        return b ? i16(b, 0) : 0;
      }
      case 'getEvent': { // Adafruit: getEvent(&accel, &gyro, &temp) fills sensors_event_t structs
        const b = reg(0x3b, 14);
        if (!b) return 0;
        const [a, g, t] = args;
        const G = 9.80665;
        if (a && typeof a === 'object') a.acceleration = { x: (i16(b, 0) / lsbG()) * G, y: (i16(b, 2) / lsbG()) * G, z: (i16(b, 4) / lsbG()) * G };
        if (t && typeof t === 'object') t.temperature = i16(b, 6) / 340 + 36.53;
        if (g && typeof g === 'object') g.gyro = { x: (i16(b, 8) / lsbDps()) * (Math.PI / 180), y: (i16(b, 10) / lsbDps()) * (Math.PI / 180), z: (i16(b, 12) / lsbDps()) * (Math.PI / 180) };
        return 1;
      }
      default:
        this.reportUnsupported(`MPU6050.${method}`);
        return 0;
    }
  }

  // ───────────── Arduino-IRremote v3/v4 (IrReceiver) ─────────────

  private makeIr(): any {
    return { __ir: true, pin: -1, began: false, stopped: false, since: 0, last: null as any,
      decodedIRData: { protocol: 0, address: 0, command: 0, extra: 0, decodedRawData: 0, numberOfBits: 0, flags: 0, rawlen: 0, initialGapTicks: 0 } };
  }

  /** begin / decode / resume of the library over what the receiver recorded; the NEC decoder is src/simulation/necIr.ts. */
  private invokeIr(obj: any, method: string, args: any[]): any {
    const now = this.simTimeMs;
    switch (method) {
      case 'begin':
        if (args.length >= 1) obj.pin = Number(args[0]);
        obj.began = true; obj.stopped = false; obj.since = now;
        return 0;
      case 'decode': {
        if (!obj.began) return 0;
        if (!obj.stopped) {
          const rec = this.callbacks.readIr?.(obj.pin, obj.since) ?? null;
          if (!rec || rec.endMs + NEC_GAP_US / 1000 > now) return 0;
          const d = necDecode(necRecord(rec.frame), obj.last);
          obj.stopped = true;
          const o = obj.decodedIRData;
          o.rawlen = rec.frame.length + 1;
          if (d.ok) {
            if (!d.repeat) obj.last = d;
            o.protocol = d.protocol === 'NEC' ? 7 : 0;
            o.address = d.address; o.command = d.command; o.decodedRawData = d.repeat ? obj.last?.raw ?? 0 : d.raw;
            o.numberOfBits = d.repeat ? 0 : 32;
            o.flags = d.repeat ? 0x01 : 0x00;
          } else { o.protocol = 0; o.address = 0; o.command = 0; o.decodedRawData = 0; o.numberOfBits = 0; o.flags = 0; }
        }
        return 1;
      }
      case 'resume':
        obj.stopped = false; obj.since = now;
        return 0;
      case 'end':
        obj.began = false;
        return 0;
      default:
        this.reportUnsupported(`IrReceiver.${method}`);
        return 0;
    }
  }

  // ───────────── RTClib ─────────────

  private makeDateTime(args: any[]): any {
    let ms: number;
    if (args.length >= 6) ms = Date.UTC(Number(args[0]) < 100 ? 2000 + Number(args[0]) : Number(args[0]), Number(args[1]) - 1, Number(args[2]), Number(args[3]), Number(args[4]), Number(args[5]));
    else if (args.length === 2 && typeof args[0] === 'string') {
      // DateTime(F(__DATE__), F(__TIME__)): "Nov 23 2026", "12:34:56"
      const d = new Date(`${String(args[0]).replace(/\s+/g, ' ')} ${String(args[1])} UTC`);
      ms = Number.isNaN(d.getTime()) ? 0 : d.getTime();
    } else if (args.length === 1) ms = Number(args[0]) * 1000; // unix time
    else ms = Date.UTC(2000, 0, 1);
    return { __dt: true, ms };
  }

  private invokeDateTime(obj: any, method: string): any {
    const d = new Date(obj.ms);
    switch (method) {
      case 'year': return d.getUTCFullYear();
      case 'month': return d.getUTCMonth() + 1;
      case 'day': return d.getUTCDate();
      case 'hour': return d.getUTCHours();
      case 'minute': return d.getUTCMinutes();
      case 'second': return d.getUTCSeconds();
      case 'dayOfTheWeek': return d.getUTCDay();
      case 'unixtime': return Math.floor(obj.ms / 1000);
      case 'twelveHour': return d.getUTCHours() % 12 || 12;
      case 'isPM': return d.getUTCHours() >= 12 ? 1 : 0;
      case 'timestamp': return d.toISOString().slice(0, 19);
      default: this.reportUnsupported(`DateTime.${method}`); return 0;
    }
  }

  private invokeRtc(method: string, args: any[]): any {
    const ADDR = 0x68;
    const w = this.wireRef(this.wireObj);
    const bcd = (n: number) => ((Math.floor(n / 10) & 0xf) << 4) | (n % 10);
    const unbcd = (b: number) => ((b >> 4) & 0xf) * 10 + (b & 0xf);
    switch (method) {
      case 'begin':
        return this.i2cWrite(ADDR, [0x00], w) ? 1 : 0; // RTClib: false when the chip does not ACK
      case 'lostPower': {
        const s = this.i2cReg(ADDR, 0x0f, 1, w);
        return s && s[0] & 0x80 ? 1 : 0;
      }
      case 'now': {
        const r = this.i2cReg(ADDR, 0x00, 7, w);
        if (!r) return { __dt: true, ms: Date.UTC(2000, 0, 1) };
        return { __dt: true, ms: Date.UTC(2000 + unbcd(r[6]), unbcd(r[5] & 0x1f) - 1, unbcd(r[4]), unbcd(r[2] & 0x3f), unbcd(r[1]), unbcd(r[0] & 0x7f)) };
      }
      case 'adjust': {
        const dt = args[0];
        if (!dt || !dt.__dt) return 0;
        const d = new Date(dt.ms);
        this.i2cWrite(ADDR, [0x00, bcd(d.getUTCSeconds()), bcd(d.getUTCMinutes()), bcd(d.getUTCHours()), d.getUTCDay() + 1, bcd(d.getUTCDate()), bcd(d.getUTCMonth() + 1), bcd(d.getUTCFullYear() % 100)], w);
        const st = this.i2cReg(ADDR, 0x0f, 1, w);
        if (st) this.i2cWrite(ADDR, [0x0f, st[0] & 0x7f], w); // clear OSF
        return 0;
      }
      case 'getTemperature': {
        const r = this.i2cReg(ADDR, 0x11, 2, w);
        return r ? ((r[0] << 24) >> 24) + (r[1] >> 6) * 0.25 : 0;
      }
      default:
        this.reportUnsupported(`RTC.${method}`); // disable32K, writeSqwPinMode, ...: the RTC registers they set are not modelled
        return 0;
    }
  }

  private describe(v: unknown): string {
    if (v === undefined) return 'undefined';
    if (typeof v === 'number') return Number.isInteger(v) ? `${v} (0x${(v >>> 0).toString(16)})` : String(v);
    if (typeof v === 'string') return JSON.stringify(v.length > 60 ? v.slice(0, 60) + '…' : v);
    try {
      const t = JSON.stringify(v);
      return t.length > 80 ? t.slice(0, 80) + '…' : t;
    } catch {
      return String(v);
    }
  }

  /** Source-level runtime: there is no machine memory, so we expose what exists — variables, tasks, GPIO. */
  public getMonitor(): BoardMonitor {
    const variables: BoardMonitor['variables'] = [];
    for (const name of this.userGlobals) variables.push({ scope: 'global', name, value: this.describe(this.globalScope.get(name)) });
    for (const t of this.tasks) {
      const frame = t.stack[t.stack.length - 1];
      for (const f of t.stack) for (const [name, value] of f.scope) {
        if (typeof value === 'function') continue;
        variables.push({ scope: `local · ${t.name}`, name, value: this.describe(value) });
      }
      void frame;
    }
    const gpio: RegisterEntry[] = Object.entries(this.pinDrives).map(([k, d]) => ({
      name: k.split(':').pop() ?? k,
      value: d.pwmDuty > 0 && d.pwmDuty < 1 ? Math.round(d.pwmDuty * 255) : d.digitalHigh ? 1 : 0,
      bits: 8,
      note: `${d.mode}${d.mode === 'pwm' ? ` ${Math.round(d.pwmDuty * 100)}%` : ''}`,
    }));
    const ports: RegisterEntry[] = (['A', 'B', 'C', 'D'] as const).flatMap((p) => [
      { name: `DDR${p}`, value: this.avrPorts[p].ddr, bits: 8 as const },
      { name: `PORT${p}`, value: this.avrPorts[p].port, bits: 8 as const },
    ]);
    const cfg = this.board.sdkConfig;
    const regions: MemoryRegion[] = [];
    const flashKb = cfg ? cfg.flashSizeMb * 1024 : this.boardDef.flashKb;
    if (this.boardDef.family.startsWith('esp')) {
      // Default ESP-IDF partition table (layout only — no emulated contents).
      regions.push(
        { id: 'p-nvs', label: 'nvs (partition)', base: 0x9000, size: 0x6000, readable: false },
        { id: 'p-phy', label: 'phy_init (partition)', base: 0xf000, size: 0x1000, readable: false },
        { id: 'p-app', label: 'factory app (partition)', base: 0x10000, size: 0x100000, readable: false },
      );
    }
    return {
      engine: `${this.languageMode.toUpperCase()} source-level runtime`,
      level: 'interpreted',
      summary: [
        ['Mode', 'Interpreted source — no machine memory/registers. Flash a .hex/.bin for cycle-level state.'],
        ['Uptime', `${Math.round(this.simTimeMs)} ms`],
        ['Executed steps', String(this.cycleCount)],
        ['Current line', String(this.currentLine)],
        ['Flash / RAM', `${flashKb} KB / ${this.boardDef.ramKb} KB (device spec)`],
      ],
      groups: [
        { id: 'gpio', title: 'GPIO state', entries: gpio },
        ...(this.boardDef.family === 'avr8' ? [{ id: 'ports', title: 'AVR port registers (as written by the sketch)', entries: ports }] : []),
        ...(this.ledcChannels.size
          ? [{ id: 'ledc', title: 'LEDC PWM channels', entries: [...this.ledcChannels].map(([ch, v]) => ({ name: `CH${ch}`, value: v.duty, bits: 16, note: `GPIO${v.gpio} · ${v.resolutionBits}-bit` })) }]
          : []),
      ],
      regions,
      variables,
      tasks: this.tasks.map((t) => ({
        name: t.name,
        state: t.finished ? 'finished' : t.sleepUntilMs > this.simTimeMs ? `sleeping ${Math.round(t.sleepUntilMs - this.simTimeMs)} ms` : 'ready',
      })),
    };
  }

  public readMemory(): Uint8Array {
    return new Uint8Array(0);
  }

  public getDebugSnapshot(): CpuDebugSnapshot {
    const active = this.tasks.find((t) => !t.finished);
    return {
      boardId: this.board.id,
      engine: `${this.languageMode.toUpperCase()} Cooperative Kernel`,
      pc: this.currentLine,
      sp: 0x3ffb0000 - this.tasks.length * 1024,
      cycles: this.cycleCount,
      halted: this.tasks.every((t) => t.finished),
      activeLine: this.currentLine,
      currentTask: active?.name ?? 'idle',
      registers: {
        TIME_MS: Math.round(this.simTimeMs),
        TASKS_ACTIVE: this.tasks.filter((t) => !t.finished).length,
        GPIO_OUT_CNT: Object.values(this.pinDrives).filter((p) => p.digitalHigh).length,
      },
    };
  }

  /** Pin('LED'), Pin('WL_GPIO0'), Pin(25), Pin('GP2'): the number the simulator uses. 'LED' on a board with no LED says so and gives NO_LED. */
  private pinNumber(arg: unknown): number {
    if (typeof arg === 'string') {
      const name = arg.trim().toUpperCase();
      const led = this.boardDef.internalLed;
      if (led && led.aliases.some((a) => a.toUpperCase() === name)) return led.gpio;
      if (name === 'LED') return this.boardDef.builtInLedGpio ?? NO_LED;
      const m = /^(?:GP|GPIO)?(\d+)$/.exec(name);
      return m ? Number(m[1]) : Number.NaN;
    }
    return Number(arg ?? 2);
  }

  private noLedNote(): void {
    this.eepromNote('no-onboard-led', `${this.boardDef.shortName} has no on-board LED`, `The sketch used LED_BUILTIN or Pin('LED'), but ${this.boardDef.name} has no on-board LED in this simulator, so nothing was driven. Wire an LED to a pin and use that pin.`);
  }

  /** Evaluate MicroPython call arguments: positional values and `name=value` keywords (the transpiler leaves `name=value` as an assignment node). */
  private mpyArgs(argNodes: ExprNode[], scope: Map<string, any>): { pos: any[]; kw: Record<string, any> } {
    const pos: any[] = [];
    const kw: Record<string, any> = {};
    for (const n of argNodes) {
      if (n.kind === 'assign' && n.op === '=' && n.target.kind === 'id') kw[n.target.name] = this.evalExpr(n.value, scope);
      else pos.push(this.evalExpr(n, scope));
    }
    return { pos, kw };
  }

  /** The pad model's port for this board, or null where the pad model does not cover it (every other port keeps the old summary). */
  private mpyPadPort(): PadPort | null {
    if (this.languageMode !== 'micropython') return null;
    const kind = this.boardDef.kind;
    if (/pico|rp2040/.test(kind)) return 'rp2';
    // The pad model is the chip's, not the board's: an RP2040 or RP2350 part has the same pads whatever the board is
    // called, and badger-2350 (a QFN-60 RP2350A) sat outside this model only because its kind matches neither pattern.
    if (/^RP(2040|2350)/.test(this.boardDef.cpu ?? '')) return 'rp2';
    if (/^esp32/.test(kind)) return 'esp32';
    return null;
  }

  /** The pad for this gpio: one per gpio, shared by every Pin object built on it. */
  private mpyPad(gpio: number): PadState | null {
    const port = this.mpyPadPort();
    if (!port) return null;
    if (!this.mpyPadStore) this.mpyPadStore = new PadStore(port);
    return this.mpyPadStore.pad(gpio);
  }

  private mpyPadWrite(gpio: number, next: PadState): void {
    if (!this.mpyPadStore) return;
    this.mpyPadStore.write(gpio, next);
  }

  /**
   * The pad a write should land on, or null when there is none to write.
   *
   * Null means one thing only: this board is outside the pad model (only rp2 and esp32 are modelled), so the per-pin
   * summary is all this engine keeps for it. Nothing is missing there and nothing is reported: that is the model's stated
   * scope, and the rpi5 sample is the case in point.
   *
   * It does NOT mean the board lacks the gpio. The header pin table is not the board's gpio set: rp2040-pico-w drives its
   * on-board LED on GPIO25, which is not a header pad, and a notice keyed on the table called that pin missing. A gpio the
   * chip does not have at all is a ValueError on the real port and a known gap, not something to guess here from a table
   * that lists pads.
   *
   * A `!` on the pad is what made the rpi5 sample crash: value() asserted where on(), off() and toggle() tested, so a
   * board outside the model threw "Cannot read properties of null (reading 'port')" instead of keeping its summary.
   */
  private mpyPadForWrite(gpio: number): PadState | null {
    if (gpio === NO_LED) return null;
    const port = this.mpyPadPort();
    if (!port) return null;
    if (!this.mpyPadStore) this.mpyPadStore = new PadStore(port);
    return this.mpyPadStore.pad(gpio);
  }

  /**
   * The pin a machine.Pin() argument names on this board, in the port's own terms.
   *
   * ports/rp2/machine_pin.c, machine_pin_find: a string is looked up in the board's names and then the cpu names, and
   * anything else is ValueError('unknown named pin "<name>"'); an int is accepted when
   * `0 <= wanted_pin && wanted_pin < MP_ARRAY_SIZE(machine_pin_obj_table)`, which is NUM_BANK0_GPIOS long, and returns
   * `&machine_pin_obj_table[wanted_pin]`. tools/boardgen.py fills that table only where pins.csv has a row, so an index
   * inside the range with no row is a zero-initialised entry: the port hands back an object with id 0 and no name
   * rather than refusing. That is modelled here, with a notice of our own, because refusing where the port does not
   * would be a different simulator from the one this project is for.
   */
  private mpyResolvePin(arg: unknown, set: { chipGpioCount: number; pins: CpuPinDef[] }): { pin: CpuPinDef } | { zeroed: true } {
    if (typeof arg === 'string') {
      const hit = set.pins.find((p) => p.names.includes(arg));
      if (!hit) throw new PyException('ValueError', `unknown named pin "${arg}"`);
      return { pin: hit };
    }
    const n = Number(arg);
    if (!Number.isInteger(n) || n < 0 || n >= set.chipGpioCount) throw new PyException('ValueError', 'invalid pin');
    const hit = set.pins.find((p) => !p.ext && p.gpio === n);
    return hit ? { pin: hit } : { zeroed: true };
  }

  /**
   * The notice our simulator adds where the port is silent: a number inside the chip's range with no row in this board's
   * pins.csv. The port returns a zeroed entry that acts on GPIO0; we do the same and say so, in our own words, because a
   * beginner should not drive GPIO0 by asking for pin 25 without being told.
   */
  private mpyZeroedPinNotice(arg: unknown): void {
    this.callbacks.onProtocolEvent({
      bus: 'Sim',
      boardId: this.board.id,
      summary: `Pin(${String(arg)}) has no row in this board's pin table`,
      detail: `MicroPython's machine_pin_obj_table keeps a zeroed entry where the board's pins.csv has no row, so the object it returns has no name and acts on GPIO0. This notice is the simulator's, not the port's: the port does not refuse this pin and does not warn.`,
    });
  }

  /** What the port prints for a pin it resolved: the cpu name, with the mode word and, on the rp2 bank0 path, pull and alt. */
  private mpyPinPrintNamed(gpio: number, cpuName: string, ext: boolean): string {
    const pad = this.mpyPad(gpio);
    if (!pad) return `Pin(${cpuName})`;
    // machine_pin_print's is_ext branch (ports/rp2/machine_pin.c:240-245) prints OUT or IN and nothing else.
    if (ext) return `Pin(${cpuName}, mode=${pad.dirOut ? 'OUT' : 'IN'})`;
    return padRepr(pad, cpuName, gpio);
  }

  /** What the port prints for a zeroed table entry: no name at all, and the state of the gpio it defaults to. */
  private mpyPinPrintZeroed(): string {
    const pad = this.mpyPad(0);
    return `Pin(, mode=${pad && pad.dirOut ? 'OUT' : 'IN'})`;
  }

  /**
   * The print for a board outside the chip pin table: the esp32 family, where the port prints the bare gpio number.
   *
   * badger-2350 used to reach it: mpyPadPort matched only /pico|rp2040/ and /^esp32/ against the board kind, and
   * 'badger-2350' matched neither, so `print(Pin(25))` and `print(Pin('LED'))` both printed `[object Object]` (measured
   * 2026-12-11). It no longer does: that board has its own chip pin table and is inside the pad model by its chip, so its
   * prints are the port's, and this path serves only a board with no chip pin table at all.
   */
  private mpyPinPrint(gpio: number): string {
    const pad = this.mpyPad(gpio);
    if (!pad) return `Pin(${gpio})`;
    return padRepr(pad, pad.port === 'rp2' ? `GP${gpio}` : String(gpio), gpio);
  }

  /**
   * The ValueError text a bad pin identifier gets, per port. ports/rp2/machine_pin.c:193 names an unknown string and
   * machine_pin.c:200 calls anything else invalid; the esp32 port has one sentence for both.
   */
  private mpyBadPinMessage(arg: unknown): string {
    // ports/esp32/machine_pin.c raises ValueError("invalid pin") for a string and an int alike, in master and in 1.19.1,
    // 1.22.0 and 1.25.0; the phrase "not a valid pin identifier" is not in that file at all. esp8266 says invalid pin too.
    if (!/^RP(2040|2350)/.test(this.boardDef.cpu)) return 'invalid pin';
    return typeof arg === 'string' ? `unknown named pin "${arg}"` : 'invalid pin';
  }

  /** The level of a pin as machine.Pin.value() reports it: an output pin reads back what it drives. */
  private mpyPinLevel(gpio: number): number {
    const d = this.pinDrives[`${this.board.id}:GPIO${gpio}`];
    if (d && d.mode === 'output') return d.digitalHigh ? 1 : 0;
    return this.readGpioDigital(gpio);
  }

  /** machine.Pin(id, mode, pull, value=) and Pin.init(): applies what the simulator models and says so for the rest. */
  private mpyPinConfig(gpio: number, pos: any[], kw: Record<string, any>, what: string): void {
    const pc = this.mpyPinConst();
    const mode = kw.mode ?? pos[0];
    const pull = kw.pull ?? pos[1];
    const value = kw.value;
    for (const k of Object.keys(kw)) if (!['mode', 'pull', 'value'].includes(k)) this.libcFail(`${what} ${k}`, `the ${k} option is not modelled and was ignored`, 0);
    if (pos.length > 2 || (kw.value === undefined && pos.length > 2)) this.libcFail(what, 'extra positional options are not modelled and were ignored', 0);
    if (mode === undefined && value === undefined && pull === undefined) return;
    if (mode === pc.OPEN_DRAIN) this.libcFail(`${what} open-drain`, 'Pin.OPEN_DRAIN is modelled as a push-pull output (the pin does not float when it is high)', 0);
    if (pull === pc.PULL_DOWN) this.libcFail(`${what} pull-down`, 'Pin.PULL_DOWN is not modelled; the pin was configured with no pull', 0);
    // The pad model, where it covers this port: the same call, read as the port's init_helper reads it.
    const pad = this.mpyPad(gpio);
    if (pad) {
      const padMode = mode === pc.OPEN_DRAIN ? 'OPEN_DRAIN' : mode === pc.OUT ? 'OUT' : mode === pc.IN ? 'IN' : null;
      const padPull = pull === pc.PULL_UP ? 'UP' : pull === pc.PULL_DOWN ? 'DOWN' : null;
      this.mpyPadWrite(gpio, padInit(pad, { mode: padMode, pull: padPull, value: value !== undefined ? Boolean(value) : undefined }));
    }
    const prev = this.pinDrives[`${this.board.id}:GPIO${gpio}`];
    if (mode === pc.OUT || mode === pc.OPEN_DRAIN || (mode === undefined && value !== undefined)) {
      const hi = value !== undefined ? Boolean(value) : prev?.mode === 'output' ? prev.digitalHigh : false;
      this.setGpioState(gpio, { mode: 'output', digitalHigh: hi, pwmDuty: hi ? 1 : 0 });
    } else {
      this.setGpioState(gpio, { mode: pull === pc.PULL_UP ? 'input_pullup' : 'input', digitalHigh: false, pwmDuty: 0 });
    }
  }

  /** MicroPython constructors and call-syntax objects. Returns undefined when the call is not one of them. */
  private mpyCall(callee: ExprNode, argNodes: ExprNode[], scope: Map<string, any>): { v: any } | undefined {
    const isMachine = callee.kind === 'member' && callee.obj.kind === 'id' && callee.obj.name === 'machine';
    const ctor = callee.kind === 'id' ? callee.name : isMachine ? callee.prop : '';
    if ((ctor === 'Pin' || ctor === 'PWM') && !this.functions.has(ctor) && (callee.kind === 'id' || isMachine)) {
      const { pos, kw } = this.mpyArgs(argNodes, scope);
      if (ctor === 'Pin') {
        const arg = pos[0] ?? kw.id;
        const set = cpuPinSet(this.boardDef.kind);
        if (set) {
          // The port's own resolution: cpu table by number, names by the board's aliases, and its two ValueErrors.
          const r = this.mpyResolvePin(arg, set);
          if ('zeroed' in r) {
            this.mpyZeroedPinNotice(arg);
            this.mpyPinConfig(0, pos.slice(1), kw, 'Pin()'); // the zeroed entry's id is 0
            const z: any = { __pyPin: 0, __pyZeroed: true };
            if (this.mpyPadPort()) mpyNativeReprLiveSet(z, () => this.mpyPinPrintZeroed());
            return { v: z };
          }
          // An external pin is a pin on another chip: the Pico W's EXT_GPIO0 is the board's own LED, which this simulator
          // numbers above the bank0 range (boardDef.internalLed.gpio). EXT_GPIOn maps to that number plus its index, so
          // the LED still lights and the header pins are untouched.
          // An external pin is a pin on another chip and gets its own pad space above bank0, whether or not this board's
          // external pin happens to be its LED: on the Pico W EXT_GPIO0 is the LED (internalLed.gpio, 100), on the Badger
          // 2350 EXT_GPIO2 is the charger status and the board has no internalLed, so the base is the same 100.
          const extBase = this.boardDef.internalLed ? this.boardDef.internalLed.gpio : EXT_PIN_BASE;
          const hwGpio = r.pin.ext ? extBase + r.pin.gpio : r.pin.gpio;
          this.mpyPinConfig(hwGpio, pos.slice(1), kw, 'Pin()');
          const pinObj: any = { __pyPin: hwGpio, __pyCpuName: r.pin.cpuName, __pyExt: r.pin.ext };
          // Two Pin objects on one gpio share a pad, so the print has to be read when it is printed, not now.
          if (this.mpyPadPort()) mpyNativeReprLiveSet(pinObj, () => this.mpyPinPrintNamed(hwGpio, r.pin.cpuName, r.pin.ext));
          return { v: pinObj };
        }
        const gpio = this.pinNumber(arg);
        // A board outside the table model keeps the numeric path: a non-numeric id is refused with the port's sentence.
        if (Number.isNaN(gpio)) throw new PyException('ValueError', this.mpyBadPinMessage(arg));
        this.mpyPinConfig(gpio, pos.slice(1), kw, 'Pin()');
        const pinObj: any = { __pyPin: gpio };
        // Two Pin objects on one gpio share a pad, so the print has to be read when it is printed, not now.
        if (this.mpyPadPort()) mpyNativeReprLiveSet(pinObj, () => this.mpyPinPrint(gpio));
        return { v: pinObj };
      }
      const gpio = Number(pos[0]?.__pyPin ?? pos[0] ?? 2);
      const pwm: any = { __pyPwm: gpio };
      if (pos[1] !== undefined) pwm.freq = Number(pos[1]);
      if (kw.freq !== undefined) pwm.freq = Number(kw.freq);
      for (const k of Object.keys(kw)) if (!['freq', 'duty', 'duty_u16'].includes(k)) this.libcFail(`PWM() ${k}`, `the ${k} option is not modelled and was ignored`, 0);
      const d = kw.duty_u16 !== undefined ? Number(kw.duty_u16) / 65535 : kw.duty !== undefined ? Number(kw.duty) / 1023 : pos[2] !== undefined ? Number(pos[2]) / 1023 : undefined;
      if (d !== undefined) this.mpyPwmDuty(pwm, d);
      return { v: pwm };
    }
    // machine.SPI and machine.SoftSPI: a real master-mode bus the program configures itself. The pins are the ones the
    // constructor names, not the board's defaults, and every byte goes through the same onSpiByte path Arduino's SPI.h
    // uses, so what a part on the bus receives is what it would receive from eight clock edges on those pads.
    if ((ctor === 'SPI' || ctor === 'SoftSPI') && !this.functions.has(ctor) && (callee.kind === 'id' || isMachine)) {
      const { pos, kw } = this.mpyArgs(argNodes, scope);
      const gpioOf = (v: any): number | undefined => {
        const n = v && typeof v === 'object' ? v.__pyPin : v;
        return typeof n === 'number' && Number.isFinite(n) ? n : undefined;
      };
      // Options that change the wire are refused for real: the bus is created, but it carries nothing. A notice alone was
      // not enough - B measured firstbit=machine.SPI.LSB on 2fbf8816e and the byte still landed in the 595 MSB-first while a
      // notice said the option had been refused, which is a sentence explaining a state the bus was not in. For a learner
      // the bit order is exactly the thing that shows up in their data, so a simulator that reorders it while claiming to
      // refuse it teaches something false. Refused here means: every transfer returns 0, says why, and nothing is clocked.
      const refused: string[] = [];
      const unmodelled = (k: string, why: string) => {
        refused.push(k);
        this.libcFail(`${ctor}() ${k}`, `${why}; so this bus refuses every transfer rather than clocking bytes the program did not ask for`, 0);
      };
      for (const k of Object.keys(kw)) {
        if (!['sck', 'mosi', 'miso', 'baudrate', 'polarity', 'phase', 'firstbit', 'bits', 'id'].includes(k)) this.libcFail(`${ctor}() ${k}`, `the ${k} option is not modelled and was ignored`, 0);
      }
      if (kw.firstbit !== undefined && Number(kw.firstbit) !== 1) unmodelled('firstbit', 'firstbit=machine.SPI.LSB is not modelled: bytes are clocked MSB-first, so an LSB-first transfer would read back in the wrong bit order');
      if (kw.bits !== undefined && Number(kw.bits) !== 8) unmodelled('bits', `bits=${Number(kw.bits)} is not modelled: a transfer is one byte here, so a word of ${Number(kw.bits)} bits would be cut`);
      if ((kw.polarity !== undefined && Number(kw.polarity) !== 0) || (kw.phase !== undefined && Number(kw.phase) !== 0)) unmodelled('polarity/phase', 'clock polarity and phase are not modelled: a transfer is atomic here, so the byte on the wire is the same for every mode');
      // baudrate is accepted, because nearly every MicroPython example sets it, and it is SAID OUT LOUD that it does nothing:
      // a transfer is atomic here, so there is no clock and no rate to run at, and a program that believed it was at 1 MHz
      // would be believing a number this model never produced.
      if (kw.baudrate !== undefined) this.libcFail(`${ctor}() baudrate`, `the baudrate (${Number(kw.baudrate)}) is not modelled: a transfer is atomic here, so there is no SPI clock, the bus runs at no particular speed, and the program's timing assumptions do not hold`, 0);
      const spi: any = { __mpySpi: 1, __spiKind: ctor, __spiBus: typeof pos[0] === 'number' ? pos[0] : undefined,
        __spiSck: gpioOf(kw.sck ?? pos[1]), __spiMosi: gpioOf(kw.mosi ?? pos[2]), __spiMiso: gpioOf(kw.miso ?? pos[3]) };
      if (refused.length) spi.__spiRefused = refused.join(' and ');
      if (spi.__spiMosi === undefined || spi.__spiSck === undefined) {
        // Without a MOSI and an SCK pad there is no wire to clock a bit onto. The object still exists so the program keeps
        // running, and every transfer says why it carried nothing.
        spi.__spiNoWire = true;
      }
      mpyNativeReprSet(spi, `<SPI object at 0x20000000>`);
      return { v: spi };
    }
    if (this.languageMode === 'micropython' && callee.kind === 'member' && callee.prop === 'isclose' && callee.obj.kind === 'id' && callee.obj.name === 'math' && this.importedNames.has('math') && !this.functions.has('math')) {
      const m = this.pureValue(callee.obj, scope);
      if (m === 0 || m === undefined) return { v: this.mpyIsclose(argNodes, scope) };
    }
    if (callee.kind === 'member') {
      const prop = callee.prop;
      if (prop === 'irq' || prop === 'init') {
        const o = this.pureValue(callee.obj, scope);
        if (o && typeof o === 'object' && o.__pyPin !== undefined) {
          if (prop === 'irq') return { v: this.libcFail('Pin.irq', 'pin interrupts (Pin.irq) are not modelled, so the handler will never run; poll Pin.value() instead', 0) };
          const { pos, kw } = this.mpyArgs(argNodes, scope);
          this.mpyPinConfig(o.__pyPin, pos, kw, 'Pin.init()');
          return { v: 0 };
        }
      }
    }
    if (callee.kind === 'id') {
      const o = this.lookupVar(callee.name, scope);
      if (o && typeof o === 'object' && !Array.isArray(o) && o.__pyPin !== undefined) {
        // a Pin instance is callable: p() reads, p(1) writes
        const args = argNodes.map((a) => this.evalExpr(a, scope));
        return { v: this.invokeMethod(o, callee, 'value', args, scope) };
      }
    }
    return undefined;
  }

  /** micro:bit MicroPython pin methods. Bad calls are refused: the pin is left as it was, a Sim notice says why, and nothing non-finite reaches the solver. */
  private microbitPinMethod(obj: any, method: string, args: any[]): any {
    const n: number = obj.__pyPin;
    const name = obj.__mbMissing !== undefined ? `pin${obj.__mbMissing}` : `pin${n}`;
    const refuse = (why: string): 0 => {
      const key = `mb:${name}.${method}:${why}`;
      if (!this.unsupportedSeen.has(key)) {
        this.unsupportedSeen.add(key);
        this.callbacks.onProtocolEvent({ bus: 'Sim', boardId: this.board.id, summary: `${name}.${method}() was refused`, detail: `${why}. The simulator refused the call: the pin was left unchanged and the call returned 0.` });
      }
      return 0;
    };
    if (obj.__mbMissing !== undefined) return refuse(`${name} is not an edge-connector pin of ${this.boardDef.name}`);
    const analogPin = this.boardDef.pins.some((p) => p.gpioNumber === n && p.adcChannel !== undefined);
    const arity = (want: number) => (args.length === want ? true : (refuse(`${method}() takes ${want} argument${want === 1 ? '' : 's'}, ${args.length} given`), false));
    switch (method) {
      case 'read_digital':
        if (!arity(0)) return 0;
        // like Pin(n, Pin.IN): reading puts the pin in input mode, so what a wire carries is what is read
        this.setGpioState(n, { mode: 'input', digitalHigh: false, pwmDuty: 0 });
        return this.readGpioDigital(n);
      case 'read_analog':
        if (!arity(0)) return 0;
        if (!analogPin) return refuse(`${name} has no analog input (analog pins: pin0 to pin4 and pin10)`);
        this.setGpioState(n, { mode: 'input', digitalHigh: false, pwmDuty: 0 });
        return this.scaleAdcBits(this.readAnalogRaw12(n), 10); // micro:bit MicroPython: 0..1023
      case 'write_digital': {
        if (!arity(1)) return 0;
        const v = args[0];
        const bit = v === true ? 1 : v === false ? 0 : typeof v === 'number' && (v === 0 || v === 1) ? v : -1;
        if (bit < 0) return refuse('write_digital() takes 0, 1, True or False');
        this.setGpioState(n, { mode: 'output', digitalHigh: bit === 1, pwmDuty: bit });
        return 0;
      }
      case 'write_analog': {
        if (!arity(1)) return 0;
        const v = args[0];
        if (typeof v !== 'number') return refuse('write_analog() takes a number from 0 to 1023');
        if (!Number.isFinite(v)) return refuse('write_analog() got a value that is not finite');
        if (v < 0 || v > 1023) return refuse('write_analog() takes a value from 0 to 1023');
        this.mpyPwmDuty({ __pyPwm: n }, v / 1023);
        return 0;
      }
      default:
        return refuse(`${method}() is not modelled`);
    }
  }

  private mpyPwmDuty(pwm: any, frac: number): void {
    pwm.duty = Math.max(0, Math.min(1, frac));
    this.setGpioState(pwm.__pyPwm, { mode: 'pwm', digitalHigh: pwm.duty >= 0.5, pwmDuty: pwm.duty });
  }

  private setGpioState(gpio: number | string, state: McuPinDriveState): void {
    if (gpio === INVALID_PIN) return; // the unknown-name notice already told the user
    if (gpio === NO_LED) { this.noLedNote(); return; }
    const gNum = typeof gpio === 'number' ? gpio : parseInt(String(gpio).replace(/\D/g, ''), 10);
    if (!Number.isNaN(gNum)) {
      const prev = this.pinDrives[`${this.board.id}:GPIO${gNum}`];
      const wasHigh = prev?.mode === 'output' && prev.digitalHigh;
      const isHigh = state.mode === 'output' && state.digitalHigh;
      if (wasHigh !== isHigh) this.callbacks.onPinWrite?.(gNum, isHigh);
    }
    // Store under GPIO{n} AND matching pin IDs from board definition
    if (!Number.isNaN(gNum)) {
      this.pinDrives[`${this.board.id}:GPIO${gNum}`] = state;
      for (const p of this.boardDef.pins) {
        if (p.gpioNumber === gNum || p.id === `GPIO${gNum}` || p.id === `D${gNum}` || p.id === `GP${gNum}`) {
          this.pinDrives[`${this.board.id}:${p.id}`] = state;
        }
      }
    } else {
      this.pinDrives[`${this.board.id}:${gpio}`] = state;
    }
  }

  /** Identity of the drives of this board as they are now: equal keys mean the same solve. */
  private driveKey(): string {
    let k = '';
    for (const id in this.pinDrives) { const d = this.pinDrives[id]; k += `${id}=${d.mode}${d.digitalHigh ? 1 : 0}${d.pwmDuty}${d.dacVoltage ?? ''};`; }
    return `${this.board.id}|${k}`;
  }

  /** digitalRead: the internal LED and pins that are not on the header read as before. A pin the sketch drives (output or PWM) is solved with the drive just
   *  written (cached while drives and circuit are unchanged), so a loaded or shorted output reads the pin voltage (AVR PINx / GPIO_IN show the pin, not the
   *  latch). A host without the callback reads the last solved level. Input pins read as before. */
  private arduinoDigitalRead(gpio: number): number {
    if (gpio === NO_LED || (this.boardDef.internalLed && gpio === this.boardDef.internalLed.gpio)) return this.readGpioDigital(gpio);
    const d = this.pinDrives[`${this.board.id}:GPIO${gpio}`];
    const p = this.boardDef.pins.find((x) => x.gpioNumber === gpio);
    // only the board's declared LED pin (builtInLedGpio, e.g. the Pico 2 LED on GPIO25, not on the header and with no internalLed entry) reads back its drive:
    // nothing outside can load it. Any other pin that is not on the header keeps the normal missing-pin behaviour.
    if (d && !p && gpio === this.boardDef.builtInLedGpio && (d.mode === 'output' || d.mode === 'pwm')) return d.digitalHigh ? 1 : 0;
    if (d && p && d.mode === 'output' && this.boardDef.digitalReadOfOutput === 'latch') return d.digitalHigh ? 1 : 0; // this core returns the written level, not the pad
    if (d && p && (d.mode === 'output' || d.mode === 'pwm')) {
      this.callbacks.refreshPinLevels?.(this.driveKey()); // the engine always provides it; a host without it reads the last solved level
      return this.callbacks.readPinVoltage(p.id) >= 1.65 ? 1 : 0;
    }
    return this.readGpioDigital(gpio);
  }

  private readGpioDigital(gpio: number): number {
    if (gpio === INVALID_PIN) return 0;
    if (gpio === NO_LED) { this.noLedNote(); return 0; }
    if (this.boardDef.internalLed && gpio === this.boardDef.internalLed.gpio) return this.pinDrives[`${this.board.id}:GPIO${gpio}`]?.digitalHigh ? 1 : 0;
    for (const p of this.boardDef.pins) {
      if (p.gpioNumber === gpio) {
        const v = this.callbacks.readPinVoltage(p.id);
        return v >= 1.65 ? 1 : 0;
      }
    }
    return this.callbacks.readPinVoltage(gpio) >= 1.65 ? 1 : 0;
  }

  private isS3(): boolean {
    return /s3/i.test(this.boardDef.kind) || /s3/i.test(String(this.boardDef.familyLabel ?? ''));
  }

  /**
   * The one configured guest CPU frequency: the board's sdkConfig setting when present, else the chip default
   * (guestClock.ts), else the catalog clock for a board kind guestClock does not describe. Never throws: a saved
   * value the chip cannot run (a project saved when the modal offered 96 or 400, or a 0) falls back to the chip
   * default with a loud notice, so an old project cannot break engine construction.
   */
  private configuredCpuMhz(): number {
    const kind = this.boardDef.kind;
    const cfg = this.board.sdkConfig?.cpuFreqMhz;
    if (guestCpuChoicesMhz(kind) !== null) {
      try {
        return resolveGuestCpuMhz(kind, cfg)!;
      } catch {
        const def = guestCpuDefaultMhz(kind)!;
        this.clockFallbackNote(cfg, def);
        return def;
      }
    }
    // A kind guestClock does not describe: take the configured value only when it is a plausible frequency,
    // else the catalog clock (docs/notes/s3-guest-clock.md).
    if (typeof cfg === 'number' && Number.isFinite(cfg) && cfg >= 1 && cfg <= 1000) return cfg;
    if (cfg !== undefined && cfg !== null) this.clockFallbackNote(cfg, this.boardDef.clockMhz);
    return this.boardDef.clockMhz;
  }

  /** One loud Sim notice that the configured CPU frequency was not usable and the default is simulated instead. */
  private clockFallbackNote(bad: unknown, used: number): void {
    this.eepromNote('clock-fallback', `Configured CPU frequency ${String(bad)} MHz is not one this chip can run; simulating at ${used} MHz`, 'Set the CPU frequency in the board sdkconfig to a value the chip supports. A wrong frequency would silently change every timer the firmware reads.');
  }

  private adcPin(pinOrChan: number) {
    // a pin number wins over a channel number: on a board whose A-numbers are not its pin numbers (CH32V003: A0 is PA2 = pin 1 = ADC channel 0) the channel match alone found PA1
    return this.boardDef.pins.find((p) => p.gpioNumber === pinOrChan && p.adcChannel !== undefined) ?? this.boardDef.pins.find((p) => p.gpioNumber === pinOrChan || p.adcChannel === pinOrChan);
  }

  /** Volts at the pin, as the ADC front end sees it. */
  private adcVolts(pinOrChan: number): number {
    const pMatch = this.adcPin(pinOrChan);
    return pMatch ? this.callbacks.readPinVoltage(pMatch.id) : this.callbacks.readPinVoltage(pinOrChan);
  }

  /** Attenuation setting (0 0 dB, 1 2.5 dB, 2 6 dB, 3 12 dB) of one pin. */
  private adcAttenOf(pinOrChan: number): number {
    const id = this.adcPin(pinOrChan)?.id ?? String(pinOrChan);
    return this.adcAtten.get(id) ?? this.adcDefaultAtten;
  }

  /**
   * rBottom / (rTop + rBottom) of the board's declared ADC divider, or null when none is declared or the metadata is unusable
   * (imported custom boards are not trusted): resistors must be finite numbers (Number.isFinite rejects strings and null) with rTop >= 0 and rBottom > 0, the full scale finite and > 0.
   * Computed as 1 / (1 + rTop / rBottom) so huge values cannot overflow a sum. Unusable metadata gives a notice once and the plain VDD-linear model.
   */
  private adcDividerRatio(): number | null {
    const d = this.boardDef.adcDivider as { rTopOhm: number; rBottomOhm: number; fullScaleV: number } | undefined;
    if (!d) return null;
    const t = d.rTopOhm, b = d.rBottomOhm, f = d.fullScaleV;
    if (Number.isFinite(t) && Number.isFinite(b) && Number.isFinite(f) && t >= 0 && b > 0 && f > 0) {
      const r = 1 / (1 + t / b);
      if (Number.isFinite(r) && r > 0) return r;
    }
    this.eepromNote('adc-divider-invalid', `${this.boardDef.name}: the ADC divider values are not usable`, 'The board declares an ADC divider whose resistors or full scale are missing, not finite or not positive. The simulator ignores the divider and reads the pin directly against the supply voltage.');
    return null;
  }

  /** Raw count at 12 bit. S3: the full-scale voltage is the attenuation range (ESP-IDF docs). Other boards keep the plain VDD-linear model. */
  /** ESP-IDF adc1_* and adc_oneshot_* calls take an ADC channel, not a GPIO number: find the pin that carries that channel (ADC1 channels 0 to 9). Falls back to the number itself. */
  private idfChannelPin(ch: number): number {
    const hit = this.boardDef.pins.find((p) => p.adcChannel === ch && p.gpioNumber !== undefined);
    if (hit) return hit.gpioNumber as number;
    // an ESP32-family board that does not expose that channel (the 30-pin DevKit V1 has no GPIO37 or GPIO38, ADC1 channels 1 and 2): no pin, never the pin that has the same number
    return this.boardDef.family === 'esp-xtensa' || this.boardDef.family === 'esp-riscv' ? -1 : ch;
  }

  /** Classic ESP32 only: reading an ADC2 pin while the simulated Wi-Fi is on. ESP-IDF GPIO guide (esp32): "ADC2 pins cannot be used when Wi-Fi is used." The value is not changed; the real read can fail. Other chips are UNVERIFIED and get no notice. */
  private noteAdc2WithWifi(gpio: number): void {
    if (!this.radio || !/lx6|d0wd|esp-wroom|esp32-devkit|esp32-cam/.test(`${this.boardDef.kind} ${this.boardDef.cpu}`.toLowerCase())) return; // the classic-chip patterns match no S2, S3, C-series or ESP8266 board
    if (![0, 2, 4, 12, 13, 14, 15, 25, 26, 27].includes(gpio) || this.radio.wifi.state().mode === 'off') return;
    this.eepromNote(`adc2-wifi:${gpio}`, `GPIO${gpio} is an ADC2 pin and Wi-Fi is on`, `ESP-IDF: ADC2 pins cannot be used when Wi-Fi is used, so on a real ESP32 this read can fail or return an invalid value. Use an ADC1 pin instead (GPIO32 to GPIO39). The simulator still returns the voltage it sees. Source: ESP-IDF GPIO guide for the ESP32.`);
  }

  private readAnalogRaw12(pinOrChan: number): number {
    this.noteAdc2WithWifi(pinOrChan);
    const v = this.adcVolts(pinOrChan);
    if (this.boardDef.family === 'avr8') {
      return Math.round(Math.max(0, Math.min(1, v / Math.max(1, this.boardDef.operatingVoltage))) * 1023);
    }
    const ratio = this.adcDividerRatio();
    if (ratio !== null) {
      const div = this.boardDef.adcDivider as { fullScaleV: number };
      // header pin -> rTop -> ADC node, rBottom to GND; the source is taken as ideal (the load is not fed back into the net)
      const node = v * ratio;
      return Math.round(Math.max(0, Math.min(1, node / div.fullScaleV)) * 4095);
    }
    const fullScaleV = this.isS3() ? S3_ADC_RANGE_MV[this.adcAttenOf(pinOrChan)] / 1000 : this.boardDef.operatingVoltage;
    return Math.round(Math.max(0, Math.min(1, v / Math.max(0.001, fullScaleV))) * 4095);
  }

  /** The second-step polynomial of the S3 curve-fitting scheme at a first-step voltage in mV: sum of sign * (v^i * coeff / divisor). */
  private s3AdcCalError(v1: number, atten: number): number {
    if (v1 === 0) return 0; // cali_raw_to_voltage returns a zero error at v_cali_1 == 0
    const terms = S3_ADC_CAL_ERR[Math.max(0, Math.min(3, Math.trunc(atten)))];
    const v = BigInt(v1);
    let pow = 1n;
    let error = 0;
    for (const [coeff, divisor, sign] of terms) {
      error += sign * Number((pow * coeff) / divisor);
      pow *= v;
    }
    return error;
  }

  /**
   * machine.ADC.read_uv() on an ESP32-S3, in microvolts. ports/esp32/machine_adc.c:252-254 hands it to madcblock_read_uv_helper in
   * ports/esp32/adc.c, which reads the raw value, shifts it to the full resolution (ADC_WIDTH_MAX - bitwidth, a no-op on the S3 where both
   * are 12 per ports/esp32/adc.h), calls adc_cali_raw_to_voltage and returns the result times 1000. The scheme is esp-idf v5.3's curve
   * fitting (components/esp_adc/adc_cali_curve_fitting.c): a first linear step v1 = raw * (65536 * 850 / digi) / 65536 in integer
   * arithmetic, then v1 minus the polynomial error from S3_ADC_CAL_ERR.
   *
   * The reference point is CHOSEN, not read from efuse, because the simulator has no efuse. On the S3 the reference voltage is a fixed
   * 850 mV for every attenuation (components/efuse/esp32s3/esp_efuse_rtc_calib.c), and digi is the raw code this model gives at 850 mV.
   * The per-chip value is an efuse delta added to a fixed base there (ADC1 1850 at 0 dB, ADC2 2020), and those bases are not a chip:
   * 1850 at 850 mV implies a ~1881 mV full scale at 0 dB. So the polynomial is applied to a curve that does not have the family's
   * compression, and near the top of a range the two disagree: at 12 dB a 3.1 V input reads 2.915 V, because a real chip's raw is
   * compressed there and ours is linear. Mid-range it is within a few mV. This models a chip with a nominal efuse; it cannot show a real
   * chip's calibration error.
   */
  private mpyAdcReadUv(pin: number): number {
    const atten = Math.max(0, Math.min(3, this.adcAttenOf(pin)));
    const raw = this.readAnalogRaw12(pin);
    const digi = Math.max(1, Math.round((850 / S3_ADC_RANGE_MV[atten]) * 4095));
    const coeffA = Math.floor((65536 * 850) / digi);
    const v1 = Math.floor((raw * coeffA) / 65536);
    return (v1 - this.s3AdcCalError(v1, atten)) * 1000;
  }

  /**
   * Block bit width for machine.ADC on the ESP32 family. The S2 is stuck at 13 bits: ports/esp32/adc.h sets ADC_WIDTH_MIN and
   * ADC_WIDTH_MAX to ADC_BITWIDTH_13 for CONFIG_IDF_TARGET_ESP32S2, and its comment says the S2 "is locked at 13 bits". Every other
   * ESP32 in that header gets ADC_BITWIDTH_12 as its maximum, and MicroPython's own comment says the rest "are stuck at 12 bits".
   */
  private mpyAdcBlockBits(): number { return this.boardDef.kind === 'esp32-s2' ? 13 : 12; }

  private scaleAdcBits(raw12: number, bits: number): number {
    if (this.boardDef.family === 'avr8') return raw12;
    const b = Math.max(1, Math.min(16, Math.trunc(bits) || 12));
    return b === 12 ? raw12 : b < 12 ? raw12 >> (12 - b) : raw12 << (b - 12);
  }

  /**
   * analogRead(pin) pin resolution. AVR core: a number at or above A0's pin number is A0+n, a small number is the channel itself
   * (analogRead(2) reads A2, not digital pin 2). ESP32: the argument is a GPIO number and must be an ADC pin. Anything else
   * gives a loud notice and 0 (real hardware reads an unrelated channel or logs an error).
   */
  private analogReadPinNumber(arg: number): number | null {
    const pins = this.boardDef.pins;
    if (this.boardDef.family === 'avr8') {
      const a0 = pins.find((p) => p.adcChannel === 0 && p.type === 'adc');
      const first = a0?.gpioNumber ?? 14;
      const ch = arg >= first ? arg - first : arg;
      const hit = pins.find((p) => p.adcChannel === ch && p.gpioNumber !== undefined); // A4/A5 are typed i2c on the Uno but are ADC channels 4 and 5
      if (hit) return hit.gpioNumber as number;
    } else if (this.boardDef.kind === 'feather-m0') {
      // Adafruit SAMD core wiring_analog.c analogRead(): "if (pin == 6) { pin = PIN_A6; } else if (pin == 7) { pin = PIN_A7; } else if (pin <= 5) { pin += A0; }".
      // variants/feather_m0: PIN_A0 14 to PIN_A5 19, PIN_A6 44 and PIN_A7 45, and the variant.cpp entries 44/45 are "A6 & A7 (same as D8 and D9)":
      // PA06 (ADC channel 6, the NeoPixel pad, not on a header) and PA07 (ADC channel 7, which is the D9 pad). A number of 8 or more is used as it is,
      // so analogRead(9) reads the D9 pad, while 8 and 10..13 have no ADC channel in the variant table.
      const target = arg === 6 ? 44 : arg === 7 ? 45 : arg <= 5 ? arg + 14 : arg;
      if (target === 44) {
        this.eepromNote('adc-feather-m0-a6', 'analogRead(6) is A6, the D8 pad, and is not modelled on this board', 'A6 is PA06, the pad behind the D8 NeoPixel data line, and D8 is not on a header. The simulator returns 0.');
        return null;
      }
      const pin = target === 45 || target === 9 ? pins.find((p) => p.id === 'D9')
        : target >= 14 && target <= 19 ? pins.find((p) => p.id === `A${target - 14}`)
        : undefined;
      if (pin?.gpioNumber !== undefined) return pin.gpioNumber;
    } else if (this.boardDef.kind === 'feather-m4') {
      // Adafruit SAMD core wiring_analog.c analogRead(): "if (pin == 6) { pin = PIN_A6; } else if (pin == 7) { pin = PIN_A7; } else if (pin <= 5) { pin += A0; }".
      // variants/feather_m4 defines PIN_A0 14 to PIN_A5 19 and PIN_A6 20 but no PIN_A7, and variant.cpp entry 20 is "A6, D20 - VDiv!": PB01, ADC channel 13,
      // the battery voltage divider, which is not on a header. So analogRead(0..5) reads A0..A5, analogRead(6) reads A6 and any number of 7 or more is a pin number.
      const target = arg === 6 ? 20 : arg <= 5 ? arg + 14 : arg;
      if (target === 20) {
        this.eepromNote('adc-feather-m4-a6', 'analogRead(6) is A6, the battery divider pad, and is not modelled on this board', 'A6 is PB01, the voltage divider behind the board\'s battery monitor, and it is not on a header. The simulator returns 0.');
        return null;
      }
      const pin = target >= 14 && target <= 19 ? pins.find((p) => p.id === `A${target - 14}`) : undefined;
      if (pin?.gpioNumber !== undefined) return pin.gpioNumber;
    } else if (this.boardDef.kind === 'metro-m4') {
      // Adafruit SAMD core wiring_analog.c analogRead(): "if (pin == 6) { pin = PIN_A6; } else if (pin == 7) { pin = PIN_A7; } else if (pin <= 5) { pin += A0; }".
      // variants/metro_m4: PIN_A0 14 to PIN_A5 19, PIN_A6 20 and PIN_A7 21, and variant.cpp entries 20 and 21 are PB02 (ADC channel 14) and PB03 (ADC channel 15),
      // "same as sda" and "same as scl", so analogRead(6) and analogRead(7) read the SDA and SCL pads. Entries 22 and 23 (the Wire numbers) are SERCOM pad entries with No_ADC_Channel,
      // so analogRead(22) and analogRead(23) read nothing (wiring_analog.c returns 0 for a pin that is not analog). A number of 8 or more is otherwise used as it is.
      const target = arg === 6 ? 20 : arg === 7 ? 21 : arg <= 5 ? arg + 14 : arg;
      const pin = target === 20 ? pins.find((p) => p.id === 'SDA')
        : target === 21 ? pins.find((p) => p.id === 'SCL')
        : target >= 14 && target <= 19 ? pins.find((p) => p.id === `A${target - 14}`)
        : undefined;
      if (pin?.gpioNumber !== undefined) return pin.gpioNumber;
    } else if (this.isSam()) {
      // Arduino SAM core wiring_analog.c: "if (ulPin < A0) ulPin += A0;" — analogRead(0) is A0 (pin 54 on the Due, 14 on the Zero), analogRead(A0) is A0 too,
      // and a number from A0 upwards is a pin number. The SAM3X8E has ADC channels 0-11 on A0-A11.
      const a0 = pins.find((p) => p.id === 'A0' && p.type === 'adc');
      const first = a0?.gpioNumber ?? 54;
      const ch = arg >= first ? arg - first : arg;
      const hit = pins.find((p) => p.adcChannel === ch && p.gpioNumber !== undefined);
      if (hit) return hit.gpioNumber as number;
    } else if (this.isPico()) {
      // arduino-pico wiring_analog.cpp: only GPIO 26..29 are accepted; 0..3 is "Illegal analogRead pin" and returns 0. GPIO29 (VSYS/3 on a Pico) is not on the catalog pin list.
      const hit = pins.find((p) => p.gpioNumber === arg && p.adcChannel !== undefined);
      if (hit) return arg;
      if (arg === 29) { this.eepromNote('adc-pico-29', 'analogRead(29) (A3, VSYS/3) is not modelled', 'GPIO29 reads VSYS divided by 3 on a Pico. The simulator returns 0.'); return null; }
    } else {
      const hit = pins.find((p) => p.gpioNumber === arg && p.adcChannel !== undefined);
      if (hit) return arg;
    }
    this.eepromNote(`adc-pin-${arg}`, `analogRead(${arg}) is not an analog input on ${this.boardDef.name}`, 'The simulator returns 0. Real hardware reads an unrelated channel (AVR) or logs an error (ESP32). Use an A-pin (AVR) or an ADC-capable GPIO (ESP32).');
    return null;
  }

  private isPico(): boolean { return /^(rp2040|rp2350|xiao-rp2040|badger-2350|feather-rp2040|thing-plus-rp2040)/.test(this.boardDef.kind); } // arduino-pico family boards (the Pico, the XIAO RP2040, the Badger 2350 and the Adafruit Feather RP2040)
  private isSam(): boolean { return /^(arduino-(due|zero)|feather-m0|feather-m4|metro-m4)$/.test(this.boardDef.kind); } // Arduino SAM core (Due), SAMD core (Zero) and the Adafruit SAMD core (Feather M0, Feather M4, Metro M4): 10-bit reads by default
  private isEsp8266(): boolean { return /esp8266|wemos-d1/.test(this.boardDef.kind); }

  private readAnalogRaw(pinOrChan: number): number {
    return this.scaleAdcBits(this.readAnalogRaw12(pinOrChan), this.adcReadBits);
  }

  /**
   * Advance the simulated firmware by `dtMs` milliseconds.
   */
  public step(dtMs: number): void {
    SIGNED_CHAR = this.boardDef.family === 'avr8';
    this.simTimeMs += dtMs;
    if (this.radio) this.radioEngine();
    const maxOpsPerTick = 4500;
    this.pollInterrupts();

    // Sync AVR bare-metal DDRx/PORTx registers if modified directly in code
    // A snapshot: tasks made during this step start in the next one. All tasks share one op budget; if it runs out, the next step resumes at the first task that did not run.
    const snapshot = this.tasks.slice();
    const start = this.taskResume < snapshot.length ? this.taskResume : 0;
    let budget = STEP_OP_BUDGET;
    this.taskResume = 0;
    for (let k = 0; k < snapshot.length; k++) {
      const task = snapshot[(start + k) % snapshot.length];
      if (task.finished) continue;
      if (this.simTimeMs < task.sleepUntilMs) continue;
      if (budget <= 0) { this.taskResume = (start + k) % snapshot.length; break; }

      let ops = 0;
      try {
        while (!task.finished && ops < maxOpsPerTick && budget > 0) {
          ops++;
          budget--;
          this.cycleCount += 12;
          const done = this.stepTaskOnce(task);
          if (done) {
            if (this.arduinoMode && task.role === 'arduino_setup') {
              this.setupCalled = true;
              task.finished = true;
              if (this.functions.has('loop')) {
                const fn = this.functions.get('loop')!;
                const loopTask: CooperativeTask = {
                  name: 'arduino_loop',
                  role: 'arduino_loop',
                  stack: [{ stmts: fn.body, ip: 0, scope: new Scope() }],
                  sleepUntilMs: this.simTimeMs,
                  finished: false,
                };
                this.tasks.push(loopTask);
                snapshot.push(loopTask); // loop() follows setup() in the same step, as before (one internal task, not a user-made one)
              }
              break;
            } else if (this.arduinoMode && task.role === 'arduino_loop') {
              // Restart Arduino loop() on next frame
              const fn = this.functions.get('loop')!;
              task.stack = [{ stmts: fn.body, ip: 0, scope: new Scope() }];
              task.sleepUntilMs = this.simTimeMs + 1;
              break;
            } else {
              task.finished = true;
            }
          }
        }
      } catch (sig) {
        if (sig instanceof YieldSleepSignal) {
          task.sleepUntilMs = this.simTimeMs + Math.max(1, sig.durationMs);
        } else if (sig instanceof ReturnSignal) {
          task.finished = true;
        } else if (sig instanceof PyException) {
          task.finished = true;
          this.callbacks.onSerialOut(this.tracebackText(sig));
          this.callbacks.onProtocolEvent({ bus: 'Sim', boardId: this.board.id, summary: `${task.name} stopped: uncaught ${sig.name}${sig.msg ? `: ${sig.msg}` : ''}`, detail: 'No except block took this exception, so the program stops here, as MicroPython does.' });
        } else if (!(sig instanceof BreakSignal) && !(sig instanceof ContinueSignal)) {
          // Any other failure stops this task: say so instead of going quiet.
          task.finished = true;
          const msg = sig instanceof Error ? sig.message : String(sig);
          this.callbacks.onProtocolEvent({
            bus: 'Sim', boardId: this.board.id,
            summary: `${task.name} stopped: the simulator hit an internal error (${msg})`,
            detail: 'The program did not finish. This is a simulator limit, not necessarily a bug in your code.',
          });
        }
      }
    }

    // Finished records of tasks made by xTaskCreate are dropped so a task that keeps making short tasks cannot grow the list.
    if (this.tasks.some((t) => t.spawned && t.finished)) this.tasks = this.tasks.filter((t) => !(t.spawned && t.finished));

    // Also update AVR / STM32 bare-metal port registers if mutated in globalScope
    this.syncBareMetalRegisters();
  }

  /** Edge interrupts are polled once per solver frame: an edge pair inside one frame is lost, like the pin latency gap. */
  /** Values read from esp-idf v5.2/v5.4 components/hal/include/hal/gpio_types.h (GPIO_INTR_LOW_LEVEL = 4, HIGH_LEVEL = 5) and arduino-esp32 cores/esp32/esp32-hal-gpio.h (ONLOW 0x04, ONHIGH 0x05, ONLOW_WE 0x0C, ONHIGH_WE 0x0D).
   * ISR mask: 1 rising, 2 falling, 3 both, 4 while low, 5 while high (ESP32 core ONLOW/ONHIGH and IDF LOW_LEVEL/HIGH_LEVEL, incl. wake-up variants). */
  private isrMask(mode: number): number {
    if (mode === 1 || mode === 2 || mode === 3) return mode;
    if (mode === 4 || mode === 12) return 4;
    if (mode === 5 || mode === 13) return 5;
    return 0;
  }

  /** Level interrupts run the handler once per solver frame while the level holds. Real silicon re-enters continuously: generic-model. */
  private pollInterrupts(): void {
    for (const [gpio, isr] of this.isrs) {
      const level = this.readGpioDigital(gpio);
      if (isr.mask === 4 || isr.mask === 5) {
        isr.last = level;
        if (level === (isr.mask === 5 ? 1 : 0)) this.callUserFunctionSync(isr.fn, []);
        continue;
      }
      if (level === isr.last) continue;
      const rising = level === 1;
      isr.last = level;
      if ((rising && isr.mask & 1) || (!rising && isr.mask & 2)) this.callUserFunctionSync(isr.fn, []);
    }
  }

  private callUserFunctionSync(name: string, args: any[]): any {
    const userFn = this.functions.get(name);
    if (!userFn) return 0;
    const local = new Scope();
    if (this.languageMode === 'micropython') local.pyGlobals = new Set();
    this.bindParams(userFn, local, args);
    try {
      for (const st of userFn.body) this.execSyncStmt(st, local);
    } catch (sig) {
      if (sig instanceof ReturnSignal) return cloneStruct(this.ck(userFn.retTy, sig.value));
      if (!(sig instanceof YieldSleepSignal)) throw sig;
    }
    return 0;
  }

  private syncBareMetalRegisters(): void {
    if (this.boardDef.family === 'avr8') {
      for (const portLetter of ['A', 'B', 'C', 'D'] as const) {
        const ddr = Number(this.globalScope.get(`DDR${portLetter}`) ?? 0);
        const port = Number(this.globalScope.get(`PORT${portLetter}`) ?? 0);
        if (
          ddr !== this.avrPorts[portLetter].ddr ||
          port !== this.avrPorts[portLetter].port
        ) {
          this.avrPorts[portLetter] = { ddr, port };
          for (const pin of this.boardDef.pins) {
            if (pin.avrPort === portLetter && pin.avrBit !== undefined) {
              const mask = 1 << pin.avrBit;
              const isOut = (ddr & mask) !== 0;
              const isHigh = (port & mask) !== 0;
              this.pinDrives[`${this.board.id}:${pin.id}`] = {
                mode: isOut ? 'output' : isHigh ? 'input_pullup' : 'input',
                digitalHigh: isOut && isHigh,
                pwmDuty: isOut && isHigh ? 1 : 0,
              };
            }
          }
        }
      }
    }
  }

  /** The statements a switch runs: from the matching case (or default) to the end, falling through. */
  private switchStmts(stmt: { expr: ExprNode; cases: Array<{ test?: ExprNode; body: StmtNode[] }> }, scope: Map<string, any>): StmtNode[] {
    const v = this.evalExpr(stmt.expr, scope);
    let start = stmt.cases.findIndex((c) => {
      if (!c.test) return false;
      const t = this.evalExpr(c.test, scope);
      return charEq(v, t);
    });
    if (start < 0) start = stmt.cases.findIndex((c) => !c.test);
    return start < 0 ? [] : stmt.cases.slice(start).flatMap((c) => c.body);
  }

  /** break / continue thrown from a nested block frame: unwind to the nearest loop (or switch for break), running the finally block of every try in between. Returns true when handled. */
  private unwindJump(task: CooperativeTask, sig: unknown): boolean {
    const isBreak = sig instanceof BreakSignal;
    if (!isBreak && !(sig instanceof ContinueSignal)) return false;
    for (let i = task.stack.length - 1; i >= 0; i--) {
      const fr = task.stack[i];
      if (fr.loopKind || (isBreak && fr.isSwitch)) {
        for (let j = task.stack.length - 1; j > i; j--) {
          const tf = task.stack[j];
          if (tf.tryNode?.fin && tf.tryPhase !== 'finally') { this.enterFinally(task, j, sig as BreakSignal | ContinueSignal); return true; }
        }
        if (isBreak) task.stack.length = i;
        else { task.stack.length = i + 1; fr.loopPhase = fr.post ? 'post' : 'cond'; }
        return true;
      }
    }
    return false;
  }

  private enterFinally(task: CooperativeTask, idx: number, pending?: PyException | BreakSignal | ContinueSignal): void {
    const fr = task.stack[idx];
    task.stack.length = idx + 1;
    fr.stmts = fr.tryNode!.fin!; fr.ip = 0; fr.tryPhase = 'finally'; fr.tryPending = pending; fr.scope = new Scope(fr.tryOuter as Scope);
  }

  /** A Python exception thrown while a statement ran: the nearest try frame that has a matching handler (or a finally block) takes it. False when none does. */
  private unwindExc(task: CooperativeTask, sig: unknown): boolean {
    if (!(sig instanceof PyException)) return false;
    for (let i = task.stack.length - 1; i >= 0; i--) {
      const fr = task.stack[i];
      const n = fr.tryNode;
      if (!n) continue;
      if (fr.tryPhase === 'body') {
        const h = n.handlers.find((x) => this.handlerMatches(x.types, sig.name));
        if (h) {
          task.stack.length = i + 1;
          const sc = new Scope(fr.tryOuter as Scope);
          if (h.name) sc.declare(h.name, sig);
          fr.stmts = h.body; fr.ip = 0; fr.tryPhase = 'handler'; fr.tryExc = sig; fr.scope = sc;
          this.noteUnraisedHandlers(n, h);
          return true;
        }
      }
      if (fr.tryPhase !== 'finally' && n.fin) { this.enterFinally(task, i, sig); return true; }
    }
    return false;
  }

  /** A try frame ran off the end of its body, handler or else block: go on to else / finally, or leave (and resume what the finally block was holding). */
  private tryFrameDone(task: CooperativeTask, fr: TaskFrame): void {
    const n = fr.tryNode!;
    if (fr.tryPhase === 'body') this.noteUnraisedHandlers(n);
    if (fr.tryPhase === 'body' && n.orelse) { fr.stmts = n.orelse; fr.ip = 0; fr.tryPhase = 'else'; fr.scope = new Scope(fr.tryOuter as Scope); return; }
    if (fr.tryPhase !== 'finally' && n.fin) { this.enterFinally(task, task.stack.length - 1); return; }
    task.stack.pop();
    const p = fr.tryPhase === 'finally' ? fr.tryPending : undefined;
    if (p instanceof PyException) { if (!this.unwindExc(task, p)) throw p; } else if (p) this.unwindJump(task, p);
  }

  /** The error MicroPython raises here: an exception an except clause can take, or that stops the program with a traceback. */
  private pyErr(name: string, msg: string, fallback: any = 0, diverted?: string): any {
    // Three different events keep an error from being judged real, and each names only itself. A statement the simulator
    // skipped (__note) leaves what this statement sees unknown. A value this statement used could not be computed, and may
    // be what failed. A class attribute could not be computed earlier in the run (__classattr), and it is read through the
    // class, its subclasses, its instances and self, so it may be what failed here too - that is not a skip, and saying so
    // claimed an event that did not happen. A site that has checked that python3's error would not be this one passes the
    // sentence to say instead, so the notice names only what that site checked.
    const skipped = this.fbGlobal;
    const uncomputed = this.taintMark() !== this.stmtMark;
    const classAttr = this.fbClassAttr;
    if (skipped || uncomputed || classAttr) {
      const why: string[] = [];
      if (skipped) why.push('an earlier statement was skipped because the simulator does not model it, so what this statement sees is not known');
      if (uncomputed) why.push('the simulator could not compute a value this statement uses, and that value may be what failed here');
      if (classAttr) why.push('a value the simulator could not compute earlier in this run may be what failed here');
      return this.libcFail(name, diverted ?? `${msg} was not raised: ${why.join(', and ')}, so this is not treated as a real error and the program goes on`, fallback);
    }
    throw new PyException(name, msg);
  }
  /** How many things the simulator named as not computed or not modelled (any notice on the Sim bus except an except-clause note) so far in this run. A fallback value can travel through variables, so once any exists no later error is judged real. */
  private fbCount = 0;
  /** Taint: names that may hold a value the simulator could not compute (a fallback), by name over every scope (over-tainting only makes a real error loud, never a correct program halt). */
  private taintNames = new Set<string>();
  private taintReads = 0;
  /** Names set under a condition that used a fallback: a later clean assignment does not clear them (the branch taken is unknown). */
  private ctlNames = new Set<string>();
  /** taintMark() as it was when the current statement began: a real error is judged only if nothing could-not-compute was met since. */
  private stmtMark = 0;
  /** Set by a skipped statement (a __note): which names it would have set is unknown, so nothing is judged real afterwards. */
  private fbGlobal = false;
  /** Set by a class attribute whose value could not be computed (__classattr): the attribute is read through the class,
      its subclasses, its instances and self, so any later error may be about that value. A program-wide guard, but a
      different event from a skipped statement, and it says so. */
  private fbClassAttr = false;
  private taintMark(): number { return this.fbCount + this.taintReads; }
  private assignedCache = new WeakMap<object, string[]>();
  private assignedNames(node: unknown): string[] {
    if (!node || typeof node !== 'object') return [];
    const hit = this.assignedCache.get(node as object); if (hit) return hit;
    const out: string[] = [];
    const walk = (n: any): void => {
      if (!n || typeof n !== 'object') return;
      if (Array.isArray(n)) { for (const x of n) walk(x); return; }
      if (n.kind === 'assign') { const b = this.taintBase(n.target); if (b) out.push(b); }
      if (n.kind === 'var' && typeof n.name === 'string') out.push(n.name);
      for (const k of Object.keys(n)) { const v = n[k]; if (v && typeof v === 'object') walk(v); }
    };
    walk(node);
    this.assignedCache.set(node as object, out);
    return out;
  }
  private taintVar(stmt: Extract<StmtNode, { kind: 'var' }>, m0: number): void {
    if (this.languageMode !== 'micropython') return;
    if (this.taintMark() !== m0) this.taintNames.add(stmt.name); else if (this.taintNames.size && !this.ctlNames.has(stmt.name)) this.taintNames.delete(stmt.name);
  }
  private taintBase(t: ExprNode): string | undefined { let n: any = t; while (n && (n.kind === 'member' || n.kind === 'index')) n = n.obj; return n?.kind === 'id' ? n.name : undefined; }
  /** A condition that used a could-not-compute value decides which branch ran, so everything the branches set is tainted too. */
  private condTaint(m0: number, ...bodies: unknown[]): void {
    if (this.languageMode !== 'micropython' || this.taintMark() === m0) return;
    for (const b of bodies) for (const n of this.assignedNames(b)) { this.taintNames.add(n); this.ctlNames.add(n); }
  }
  private taintAssign(expr: Extract<ExprNode, { kind: 'assign' }>, scope: Map<string, any>): any {
    const m0 = this.taintMark();
    const base = this.taintBase(expr.target);
    const wasTainted = base !== undefined && this.taintNames.has(base);
    const r = this.evalExprCore(expr, scope);
    if (base) {
      // a plain `n = v` reads n once to learn its old value (assign core): that read says nothing about v
      const own = expr.target.kind === 'id' && expr.op === '=' && wasTainted ? 1 : 0;
      if (this.taintMark() !== m0 + own) this.taintNames.add(base);
      else if (expr.target.kind === 'id' && expr.op === '=' && !this.ctlNames.has(base)) this.taintNames.delete(base);
    }
    return r;
  }
  private evalExpr(expr: ExprNode, scope: Map<string, any>): any {
    if (this.languageMode === 'micropython') {
      if (expr.kind === 'assign') return this.taintAssign(expr, scope);
      if (expr.kind === 'call') {
        const sm = this.stmtMark; const m0 = this.taintMark();
        const r = this.evalExprCore(expr, scope);
        this.stmtMark = sm;
        // l.append(v) and the like: the receiver may now hold a value that could not be computed
        if (expr.callee.kind === 'member' && this.taintMark() !== m0) { const b = this.taintBase(expr.callee.obj); if (b) this.taintNames.add(b); }
        return r;
      }
    }
    return this.evalExprCore(expr, scope);
  }

  // ---- program-defined classes (see flattenClasses): a class is a plain object holding its class attributes; an instance is a plain object holding its attributes ----
  /** Program-defined exception classes: name to base class name (a built-in exception or another program-defined one). */
  private userExc = new Map<string, string>();

  private pyClassObj(name: unknown): any | undefined {
    if (typeof name !== 'string') return undefined;
    const o = this.globalScope.get(name);
    return o && typeof o === 'object' && (o as any).__pyClassName === name ? o : undefined;
  }
  /** The class and its bases, nearest first. */
  private pyMro(name: string): string[] {
    const out: string[] = [];
    for (let n: string | undefined = name; n && out.length < 64 && !out.includes(n); n = this.pyClassObj(n)?.__pyBase) out.push(n);
    return out;
  }
  private pyFindMethod(cls: string, m: string): { fn: any; owner: string } | undefined {
    for (const n of this.pyMro(cls)) { const fn = this.functions.get(`${n}__m_${m}`); if (fn) return { fn, owner: n }; }
    return undefined;
  }
  private pyKindOf(obj: any): string { return obj.__pyCls !== undefined ? obj.__pyCls : obj.__pyClassName; }

  /** Read an attribute of an instance or class: its own value, then the class attributes along the bases. A missing one is named (loudly when `loud`) and reads 0. */
  private pyAttrGet(obj: any, prop: string, loud: boolean): any {
    if (Object.prototype.hasOwnProperty.call(obj, prop)) return obj[prop];
    for (const n of this.pyMro(this.pyKindOf(obj))) { const co = this.pyClassObj(n); if (co && Object.prototype.hasOwnProperty.call(co, prop)) return co[prop]; }
    if (this.pyFindMethod(this.pyKindOf(obj), prop)) return loud ? this.libcFail('method value', `the method ${JSON.stringify(prop)} used as a value (not called) is not modelled; 0 was returned`, 0) : 0;
    return loud ? this.libcFail('AttributeError', `${JSON.stringify(this.pyKindOf(obj))} has no attribute ${JSON.stringify(prop)} (AttributeError in MicroPython, which the simulator does not raise); 0 was returned`, 0) : 0;
  }

  /** Run a program function with its arguments (defaults filled, arity checked); `self` is already the first argument. */
  private callPyDef(fn: any, args: any[]): any {
    const n = fn.params.length;
    const required = fn.params.filter((_p: string, i: number) => !fn.defaults?.[i]).length;
    if (args.length < required || args.length > n) return this.pyErr('TypeError', args.length > n ? `function takes ${n} positional arguments but ${args.length} were given` : `function missing ${required - args.length} required positional arguments`);
    const full = args.slice();
    for (let i = full.length; i < n; i++) full[i] = fn.defaults?.[i] ? this.evalExpr(fn.defaults[i], this.globalScope) : 0;
    const local = new Scope();
    local.pyGlobals = new Set();
    this.bindParams(fn, local, full);
    try {
      for (const st of fn.body) this.execSyncStmt(st, local);
    } catch (sig) {
      if (sig instanceof ReturnSignal) return cloneStruct(this.ck(fn.retTy, sig.value));
      if (sig instanceof YieldSleepSignal) this.libcFail('time.sleep', 'a method that sleeps cannot pause the program: the rest of that method was skipped and its value is None (call time.sleep from the main program instead)', 0);
      if (sig instanceof Error || sig instanceof PyException) throw sig;
    }
    return undefined;
  }

  private pyStrOf(obj: any): string {
    const m = this.pyFindMethod(obj.__pyCls, '__str__') ?? this.pyFindMethod(obj.__pyCls, '__repr__');
    if (m) { const r = this.callPyDef(m.fn, [obj]); return typeof r === 'string' ? r : r === undefined ? 'None' : String(r); }
    this.libcFail('print of an object', `an object of ${obj.__pyCls} without __str__ prints as <${obj.__pyCls} object at 0x...> in MicroPython; the simulator shows <${obj.__pyCls} object>`, 0);
    return `<${obj.__pyCls} object>`;
  }

  /** repr() of an instance, which a list shows for each item: its __repr__, else python's default (an address, shown without it and said once). */
  private pyReprOf(obj: any): string {
    const m = this.pyFindMethod(obj.__pyCls, '__repr__');
    if (m) { const r = this.callPyDef(m.fn, [obj]); return typeof r === 'string' ? r : r === undefined ? 'None' : String(r); }
    this.libcFail('print of an object', `an object of ${obj.__pyCls} without __repr__ is shown in a list as <${obj.__pyCls} object at 0x...> in MicroPython (its __str__ is not used there); the simulator shows <${obj.__pyCls} object>`, 0);
    return `<${obj.__pyCls} object>`;
  }

  private pyInstantiate(name: string, args: any[]): any {
    if (this.userExc.has(name)) {
      let root = name; while (this.userExc.has(root)) root = this.userExc.get(root)!;
      const e = this.invokeBuiltin(root, args);
      if (e instanceof PyException) { e.name = name; return e; }
    }
    const obj: any = {};
    Object.defineProperty(obj, '__pyCls', { value: name, enumerable: false });
    Object.defineProperty(obj, 'toString', { value: () => this.pyStrOf(obj), enumerable: false, writable: true, configurable: true });
    Object.defineProperty(obj, '__pyRepr', { value: () => this.pyReprOf(obj), enumerable: false });
    const init = this.pyFindMethod(name, '__init__');
    if (init) this.callPyDef(init.fn, [obj, ...args]);
    else if (args.length) return this.pyErr('TypeError', 'object() takes no arguments');
    return obj;
  }

  /** The class-related calls: __class / __classattr / __supercall (written by the translator), isinstance, and calling a class. NO_CLASS_CALL when the name is none of them. */
  private pyClassCall(fn: string, args: any[], argNodes: ExprNode[], scope: Map<string, any>): any {
    if (fn === '__class') {
      const [name, base] = [String(args[0]), String(args[1])];
      const co: any = {};
      Object.defineProperty(co, '__pyClassName', { value: name, enumerable: false });
      if (base) {
        if (this.pyClassObj(base) || Object.prototype.hasOwnProperty.call(PY_EXC_PARENT, base)) Object.defineProperty(co, '__pyBase', { value: this.pyClassObj(base) ? base : undefined, enumerable: false });
        else this.libcFail('class', `the base class ${base.replace(/[^\w.]/g, '')} of ${name} is not modelled, so its methods and attributes are missing`, 0);
        if (Object.prototype.hasOwnProperty.call(PY_EXC_PARENT, base) || this.userExc.has(base)) this.userExc.set(name, base);
      }
      this.globalScope.set(name, co);
      return 0;
    }
    if (fn === '__classattr') { const co = this.pyClassObj(String(args[0])); if (co) co[String(args[1])] = args[2]; if (this.taintMark() !== this.stmtMark) this.fbClassAttr = true; /* the attribute is read through the class, subclasses, instances and self, so a value that could not be computed keeps the program-wide guard */ return 0; }
    if (fn === '__supercall') {
      const co = this.pyClassObj(String(args[0]));
      const base = co?.__pyBase as string | undefined;
      const m = String(args[1]);
      const found = base ? this.pyFindMethod(base, m) : undefined;
      if (found) return this.callPyDef(found.fn, args.slice(2));
      if (m === '__init__') return undefined; // object.__init__ does nothing
      return this.libcFail('super', `super().${m}() found no such method in the base classes; 0 was returned`, 0);
    }
    if (fn === 'isinstance' && args.length === 2) {
      const second = argNodes[1];
      const builtinExc = second?.kind === 'id' && Object.prototype.hasOwnProperty.call(PY_EXC_PARENT, second.name) && !this.scopeHasVar(second.name, scope) ? second.name : undefined; // isinstance(e, ValueError)
      const cls = builtinExc ?? (args[1] && typeof args[1] === 'object' ? (args[1] as any).__pyClassName : undefined);
      if (typeof cls === 'string') {
        const o = args[0];
        if (o instanceof PyException) { for (let n: string | undefined = o.name; n; n = PY_EXC_PARENT[n] ?? this.userExc.get(n)) if (n === cls) return true; return false; }
        return !!o && typeof o === 'object' && (o as any).__pyCls !== undefined && this.pyMro((o as any).__pyCls).includes(cls);
      }
    }
    if (!scope.has(fn) && this.pyClassObj(fn)) return this.pyInstantiate(fn, args);
    return NO_CLASS_CALL;
  }

  /** obj.method(args): an instance passes itself first; a class object calls the function as written (Base.method(self, ...)). */
  private pyMethodCall(obj: any, method: string, args: any[]): any {
    const kind = this.pyKindOf(obj);
    const found = this.pyFindMethod(kind, method);
    if (!found) return this.libcFail('AttributeError', `${JSON.stringify(kind)} has no method ${JSON.stringify(method)} (AttributeError in MicroPython, which the simulator does not raise); 0 was returned`, 0);
    return this.callPyDef(found.fn, obj.__pyCls !== undefined ? [obj, ...args] : args);
  }

  /** Does an except clause (its class names; none means a bare except) take this exception? A class that is not built in never matches, and the simulator says so once. */
  private handlerMatches(types: string[], name: string): boolean {
    if (!types.length) return true;
    for (const t of types) if (!Object.prototype.hasOwnProperty.call(PY_EXC_PARENT, t) && !this.userExc.has(t)) this.libcFail('except', `the exception class ${t.replace(/[^\w.]/g, '')} is not modelled (only the built-in exceptions are), so a handler for it never matches`, 0);
    return types.some((t) => { for (let n: string | undefined = name; n; n = PY_EXC_PARENT[n] ?? this.userExc.get(n)) if (n === t) return true; return false; });
  }

  /** Exception classes the simulator never raises on its own: a handler for one of them is only reached by an explicit raise, so the program can behave differently from MicroPython. Said once, and only for a handler that did not catch: a handler that just ran must not be told it does not run. */
  private noteUnraisedHandlers(n: Extract<StmtNode, { kind: 'try' }>, caught?: { types: string[] }): void {
    for (const h of n.handlers) { if (h === caught) continue; for (const t of h.types) if (PY_NEVER_RAISED.has(t)) this.libcFail('except', t === 'OverflowError' ? 'the simulator raises OverflowError only for int(), round(), floor(), ceil() and trunc() of inf, so this handler does not run for any other overflow MicroPython would give it' : `the simulator never raises ${t} by itself (only IndexError, ZeroDivisionError and a bad int() text, plus every explicit raise), so this handler does not run for the errors MicroPython would give it`, 0); }
  }

  /** What MicroPython prints to the serial console for an exception nothing caught. The File/line frames are not reproduced (the simulator keeps no source line map): UNVERIFIED against a port. */
  private tracebackText(e: PyException): string { return `Traceback (most recent call last):\r\n${e.name}: ${e.msg}\r\n`; }

  private currentExc(): PyException | undefined {
    if (this.syncExc.length) return this.syncExc[this.syncExc.length - 1];
    const st = this.runningTask?.stack ?? [];
    for (let i = st.length - 1; i >= 0; i--) if (st[i].tryPhase === 'handler' && st[i].tryExc) return st[i].tryExc;
    return undefined;
  }

  private raiseStmt(stmt: Extract<StmtNode, { kind: 'raise' }>, scope: Map<string, any>): void {
    const v = stmt.value;
    if (!v) throw this.currentExc() ?? new PyException('RuntimeError', 'no active exception to reraise');
    if (v.kind === 'id' && Object.prototype.hasOwnProperty.call(PY_EXC_PARENT, v.name) && !this.scopeHasVar(v.name, scope)) throw new PyException(v.name, '');
    if (v.kind === 'id' && this.userExc.has(v.name)) throw new PyException(v.name, '');
    const e = this.evalExpr(v, scope);
    if (e instanceof PyException) throw e;
    // Where the error is diverted (a skipped statement, or a value that could not be computed), python3's error here is the class's own exception (a class statement the simulator did not model) or NameError (an undefined name), never this TypeError, so that branch says only what this site checked: the value is not an exception the simulator has.
    this.pyErr('TypeError', 'exceptions must derive from BaseException', 0, 'the value passed to raise is not an exception the simulator has, so nothing is raised here and the program goes on; a value the simulator could not compute earlier in this run may be what failed here');
  }

  private syncTry(n: Extract<StmtNode, { kind: 'try' }>, scope: Map<string, any>): void {
    let caught: { types: string[] } | undefined;
    try {
      let raised: PyException | undefined;
      try {
        const sc = new Scope(scope as Scope);
        for (const st of n.body) this.execSyncStmt(st, sc);
      } catch (sig) {
        if (!(sig instanceof PyException)) throw sig;
        raised = sig;
      }
      if (raised) {
        const exc = raised;
        const h = n.handlers.find((x) => this.handlerMatches(x.types, exc.name));
        if (!h) throw exc;
        caught = h;
        const sc = new Scope(scope as Scope);
        if (h.name) sc.declare(h.name, exc);
        this.syncExc.push(exc);
        try { for (const st of h.body) this.execSyncStmt(st, sc); } finally { this.syncExc.pop(); }
      } else if (n.orelse) {
        const sc = new Scope(scope as Scope);
        for (const st of n.orelse) this.execSyncStmt(st, sc);
      }
    } finally {
      this.noteUnraisedHandlers(n, caught);
      if (n.fin) { const sc = new Scope(scope as Scope); for (const st of n.fin) this.execSyncStmt(st, sc); }
    }
  }

  private stepTaskOnce(task: CooperativeTask): boolean {
    this.runningTask = task;
    try { return this.stepTaskOnceInner(task); } finally { this.runningTask = undefined; }
  }

  private stepTaskOnceInner(task: CooperativeTask): boolean {
    if (task.stack.length === 0) return true;
    const frame = task.stack[task.stack.length - 1];

    if (frame.loopKind) {
      if (frame.loopPhase === 'cond') {
        const mc = this.stmtMark = this.taintMark();
        const ok = frame.cond ? this.truthy(this.evalExpr(frame.cond, frame.scope)) : true;
        this.condTaint(mc, frame.stmts, frame.post);
        if (!ok) {
          task.stack.pop();
          return task.stack.length === 0;
        }
        frame.loopPhase = 'body';
        frame.ip = 0;
        return false;
      }
      if (frame.loopPhase === 'body') {
        if (frame.ip >= frame.stmts.length) {
          frame.loopPhase = frame.post ? 'post' : 'cond';
          return false;
        }
        const stmt = frame.stmts[frame.ip++];
        try {
          this.execStmt(stmt, frame.scope, task);
        } catch (sig) {
          if (this.unwindExc(task, sig) || this.unwindJump(task, sig)) return task.stack.length === 0;
          throw sig;
        }
        return false;
      }
      if (frame.loopPhase === 'post') {
        if (frame.post) this.evalExpr(frame.post, frame.scope);
        frame.loopPhase = 'cond';
        return false;
      }
    }

    if (frame.ip >= frame.stmts.length) {
      if (frame.tryNode) { this.tryFrameDone(task, frame); return task.stack.length === 0; }
      task.stack.pop();
      return task.stack.length === 0;
    }
    const stmt = frame.stmts[frame.ip++];
    try {
      this.execStmt(stmt, frame.scope, task);
    } catch (sig) {
      if (this.unwindExc(task, sig) || this.unwindJump(task, sig)) return task.stack.length === 0;
      throw sig;
    }
    return false;
  }

  private execStmt(stmt: StmtNode, scope: Map<string, any>, task: CooperativeTask): void {
    this.currentLine = stmt.line;
    this.stmtMark = this.taintMark();
    switch (stmt.kind) {
      case 'block': {
        task.stack.push({ stmts: stmt.body, ip: 0, scope: new Scope(scope as Scope) });
        return;
      }
      case 'var': {
        const m0 = this.taintMark();
        this.execVarDecl(stmt, scope);
        this.taintVar(stmt, m0);
        return;
      }
      case 'expr': {
        this.evalExpr(stmt.expr, scope);
        return;
      }
      case 'if': {
        const mc = this.taintMark();
        const cv = this.truthy(this.evalExpr(stmt.cond, scope));
        this.condTaint(mc, stmt.thenBranch, stmt.elseBranch);
        if (cv) {
          const branch = stmt.thenBranch;
          if (branch.kind === 'block') {
            task.stack.push({ stmts: branch.body, ip: 0, scope: new Scope(scope as Scope) });
          } else {
            this.execStmt(branch, scope, task);
          }
        } else if (stmt.elseBranch) {
          const branch = stmt.elseBranch;
          if (branch.kind === 'block') {
            task.stack.push({ stmts: branch.body, ip: 0, scope: new Scope(scope as Scope) });
          } else {
            this.execStmt(branch, scope, task);
          }
        }
        return;
      }
      case 'while': {
        const stmts = stmt.body.kind === 'block' ? stmt.body.body : [stmt.body];
        task.stack.push({
          stmts,
          ip: 0,
          scope: new Scope(scope as Scope),
          loopKind: 'while',
          cond: stmt.cond,
          loopPhase: 'cond',
        });
        return;
      }
      case 'doWhile': {
        const stmts = stmt.body.kind === 'block' ? stmt.body.body : [stmt.body];
        task.stack.push({
          stmts,
          ip: 0,
          scope: new Scope(scope as Scope),
          loopKind: 'doWhile',
          cond: stmt.cond,
          loopPhase: 'body',
        });
        return;
      }
      case 'for': {
        const forScope = new Scope(scope as Scope);
        if (stmt.init) {
          if (stmt.init.kind === 'var') {
            this.declareTyped(forScope, stmt.init, stmt.init.init ? this.evalExpr(stmt.init.init, forScope) : 0);
          } else if (stmt.init.kind === 'expr') {
            this.evalExpr(stmt.init.expr, forScope);
          }
        }
        const stmts = stmt.body.kind === 'block' ? stmt.body.body : [stmt.body];
        task.stack.push({
          stmts,
          ip: 0,
          scope: forScope,
          loopKind: 'for',
          cond: stmt.cond,
          post: stmt.post,
          loopPhase: 'cond',
        });
        return;
      }
      case 'switch': {
        const stmts = this.switchStmts(stmt, scope);
        if (stmts.length) task.stack.push({ stmts, ip: 0, scope: new Scope(scope as Scope), isSwitch: true });
        return;
      }
      case 'try': {
        task.stack.push({ stmts: stmt.body, ip: 0, scope: new Scope(scope as Scope), tryNode: stmt, tryPhase: 'body', tryOuter: scope });
        return;
      }
      case 'raise':
        this.raiseStmt(stmt, scope);
        return;
      case 'return': {
        const v = stmt.value ? this.evalExpr(stmt.value, scope) : undefined;
        throw new ReturnSignal(v);
      }
      case 'break':
        throw new BreakSignal();
      case 'continue':
        throw new ContinueSignal();
      default:
        return;
    }
  }

  private isMicrobit(): boolean { return /^microbit/.test(this.boardDef.kind); }

  /** An attribute read that found nothing is an unmodelled read (a notice) when it is on a value (a variable, a call result) or on a module the simulator is known not to model (sys, os). A dotted path off a modelled module object (machine.Pin.OUT) or any other module name (network.STA_IF) is a constant the translator or engine already gives its value to, so it stays silent. */
  private pyUnmodelledAttr(obj: ExprNode, scope: Map<string, any>): boolean {
    let root: ExprNode = obj;
    while (root.kind === 'member') root = root.obj;
    if (root.kind !== 'id') return true;
    if (!this.scopeHasVar(root.name, scope)) return PY_UNMODELLED_MODULES.has(root.name);
    const v = this.lookupVar(root.name, scope);
    return !(v && typeof v === 'object' && Object.keys(v).some((k) => k.startsWith('__'))); // a modelled module object (machine, time, ...) carries a __ marker
  }
  private scopeHasVar(name: string, scope: Map<string, any>): boolean { return scope.has(name) || this.globalScope.has(name); }
  /** A name nothing bound: not a variable in scope, not a defined function, not a builtin or exception class, and not bound by an
   * import. A call of one is a NameError at the name in MicroPython, so it gets the undefined-name notice rather than the
   * unmodelled-call one. */
  private pyUnboundName(name: string, scope: Map<string, any>): boolean {
    if (this.scopeHasVar(name, scope) || this.functions.has(name)) return false;
    if (PY_BUILTIN_NAMES.has(name) || PY_EXC_PARENT[name] !== undefined) return false;
    if (this.starImport || this.importedNames.has(name)) return false;
    // `void` is the one name to skip, and only because the emitted program is wrapped in `void app_main(void) { ... }`, so the
    // wrapper header reaches this branch as a call whose callee is `void`. Every other type keyword stays loud: char(65) and
    // long(2) are NameError in MicroPython, and treating the whole C keyword set as exempt hid that family of calls. A bare
    // call of `void` is therefore still silent, which the ledger row fw-mpy-bare-call-of-void-and-static-silent records.
    if (name === 'void') return false;
    return /^[A-Za-z_]\w*$/.test(name) && !PY_NOT_A_NAME.has(name);
  }

  private lookupVar(name: string, scope: Map<string, any>, report = false): any {
    if (this.taintNames.size !== 0 && this.taintNames.has(name)) this.taintReads++;
    if (scope.has(name)) return scope.get(name);
    if (this.globalScope.has(name)) return this.globalScope.get(name);
    // A pin-shaped name this board does not have (PB11 on a Black Pill, PA1 typed on a board without it) used to read as 0 and silently alias pin 0.
    // It is now an invalid pin (-1: no pin has that number) so digitalWrite/analogRead on it touch nothing, and the sketch gets a notice.
    // micro:bit MicroPython (from microbit import *): pin0, pin1 ... are the edge-connector pin objects (pin0.read_analog() and so on).
    if (this.isMicrobit()) {
      const mb = /^pin(\d+)$/.exec(name);
      if (mb && this.boardDef.pins.some((p) => p.gpioNumber === Number(mb[1]))) return { __pyPin: Number(mb[1]), __mbPin: true };
      if (mb) return { __pyPin: INVALID_PIN, __mbPin: true, __mbMissing: Number(mb[1]) }; // pin99: every method on it says so (see invokeMethod)
    }
    if (PIN_NAME_RE.test(name) && this.boardDef.family !== 'avr8') {
      this.eepromNote(`pin-name-${name}`, `${name} is not a pin on ${this.boardDef.name}`, `The sketch used ${name}, which this board does not have. The simulator treats it as an invalid pin (-2), so nothing is driven or read. Use one of the pin names printed on the board.`);
      return INVALID_PIN;
    }
    if (report) this.undefinedNameRead(name);
    return 0;
  }

  /** A read of a name that nothing bound: MicroPython raises NameError at that read, the simulator reads 0. Said once per name
   * per run, because a loop body would otherwise print the same line on every iteration and bury the rest of the monitor. */
  private undefinedNameRead(name: string): void {
    if (this.languageMode !== 'micropython' || this.undefinedNames.has(name)) return;
    // Only a name a person could have written: the emitted code keeps keywords (pass, nonlocal, auto) and stray punctuation as
    // identifiers, and python never reads those as names, so they are not an undefined-name read.
    if (!/^[A-Za-z_]\w*$/.test(name) || PY_NOT_A_NAME.has(name)) return;
    // python binds these itself: the builtin functions and types, the exception classes and the modules this runtime names
    if (PY_BUILTIN_NAMES.has(name) || PY_EXC_PARENT[name] !== undefined) return;
    // A module or an imported name is bound by its import statement, not by a list here: an import is a rule, a module list is an
    // enumeration that the next import breaks (a read of a module that was never imported is a NameError in python too).
    if (this.starImport || this.importedNames.has(name)) return;
    this.undefinedNames.add(name);
    this.callbacks.onProtocolEvent({ bus: 'Sim', boardId: this.board.id,
      summary: `${name}: the simulator has no assignment for this name`,
      detail: `The program read ${name}, which the simulator's name table has no assignment for; it reads it as 0 and carries on. Said once per name per run.` });
  }

  /** Initial value of a declaration: coerced to the declared kind (a char stored in an int is its number). */
  private declValue(stmt: StmtNode, val: any): any {
    if (stmt.kind !== 'var') return val;
    return this.ck(stmt.isChar ? 'c' : stmt.wk ?? stmt.ty, val);
  }

  /** Declare a variable with its type markers; used by every declaration path. */
  private declareTyped(scope: Map<string, any>, stmt: StmtNode, val: any): void {
    if (stmt.kind !== 'var') return;
    this.boundNames.add(stmt.name);
    (scope as Scope).declare(stmt.name, cloneStruct(this.declValue(stmt, val)));
    if (stmt.isChar) (scope as Scope).declare(`\u0000char:${stmt.name}`, true);
    if (stmt.ty) (scope as Scope).declare(`\u0000ty:${stmt.name}`, stmt.ty);
    if (stmt.wk) (scope as Scope).declare(`\u0000wk:${stmt.name}`, stmt.wk);
    if (stmt.ptr) (scope as Scope).declare(`\u0000ptr:${stmt.name}`, true);
    if (stmt.dbl) (scope as Scope).declare(`\u0000dbl:${stmt.name}`, true);
  }

  /** Declare a local (or global) variable. A `static` local is initialised once and keeps its storage between calls: it lives in a holder scope that this scope links to. */
  private execVarDecl(stmt: Extract<StmtNode, { kind: 'var' }>, scope: Map<string, any>): void {
    if (stmt.isStatic) {
      let holder = this.staticHolders.get(stmt);
      if (!holder) {
        holder = new Scope();
        this.declareTyped(holder, stmt, stmt.init ? this.evalExpr(stmt.init, scope) : 0);
        this.staticHolders.set(stmt, holder);
      }
      for (const k of holder.keys()) (scope as Scope).link(k, holder);
      return;
    }
    this.declareTyped(scope, stmt, stmt.init ? this.evalExpr(stmt.init, scope) : 0);
  }

  /** Width in bits when a promoted kind is unsigned (plain unsigned int or unsigned long), else undefined. */
  private unsignedBits(k: 'int' | 'uint' | 'long' | 'ulong' | undefined): number | undefined {
    return k === 'ulong' ? 32 : k === 'uint' ? this.intBits : undefined;
  }

  /** Operands of a comparison converted per the usual arithmetic conversions, or null when no conversion applies. */
  private unsignedOperands(e: ExprNode & { kind: 'bin' }, l: unknown, r: unknown, scope: Map<string, any>): [number, number] | null {
    if (typeof l !== 'number' || typeof r !== 'number' || !Number.isInteger(l) || !Number.isInteger(r)) return null;
    const ka = this.promotedKind(e.left, scope);
    const kb = this.promotedKind(e.right, scope);
    if (!ka || !kb) return null;
    let bits: number | undefined;
    if (ka === 'ulong' || kb === 'ulong') bits = 32;
    else if ((ka === 'uint' || kb === 'uint') && ka !== 'long' && kb !== 'long') bits = this.intBits; // a wider signed long (AVR) holds every unsigned int
    if (!bits) return null;
    const w = (v: number) => Number(BigInt.asUintN(bits!, BigInt(v)));
    return [w(l), w(r)];
  }

  private intBits = 32;
  private staticHolders = new WeakMap<object, Scope>();

  /** Wrap an arithmetic result to the board's int when both operands are known to be int-sized (overflow like C). */
  private wrapExpr(e: ExprNode, v: number, scope: Map<string, any>): number {
    if (!Number.isInteger(v) || (v >= 0 && v < 2 ** (this.intBits - 1))) return v;
    const k = this.promotedKind(e, scope);
    if (k === 'ulong') return wrapWidth('u32', v, this.intBits);
    if (k === 'long') return wrapWidth('i32', v, this.intBits); // signed 32-bit overflow wraps (AVR long, or an int literal beyond 16 bits)
    return k === 'int' || k === 'uint' ? wrapWidth(k, v, this.intBits) : v;
  }

  /** sizeof of type words ("unsigned long", "long long", "char") per board. */
  private sizeofWords(text: string): number | undefined {
    const w = text.split(/\s+/).filter((x) => x && x !== 'const' && x !== 'volatile' && x !== 'static' && x !== 'struct');
    if (!w.includes('*')) {
      const ut = w.find((x) => this.structTypes.get(x));
      if (ut) return this.structLayout(this.structTypes.get(ut)!)?.size;
    }
    if (w.includes('*')) return this.boardDef.family === 'avr8' ? 2 : 4;
    const longs = w.filter((x) => x === 'long').length;
    if (w.includes('float')) return 4;
    if (w.includes('double')) return longs > 0 ? 8 : this.boardDef.family === 'avr8' ? 4 : 8;
    if (w.includes('char') || w.includes('byte') || w.includes('bool') || w.includes('boolean') || w.includes('int8_t') || w.includes('uint8_t')) return 1;
    if (longs >= 2 || w.includes('int64_t') || w.includes('uint64_t')) return 8;
    if (longs === 1 || w.includes('int32_t') || w.includes('uint32_t')) return 4;
    if (w.includes('short') || w.includes('int16_t') || w.includes('uint16_t')) return 2;
    if (w.includes('size_t')) return this.boardDef.family === 'avr8' ? 2 : 4;
    if (w.includes('int') || w.includes('unsigned') || w.includes('signed')) return this.intBits / 8;
    return undefined;
  }

  private structLayouts: StructField[][] = [];
  private structTypes = new Map<string, StructField[] | null>();

  /**
   * Size and alignment of a struct per board. AVR is packed (alignment 1, int is 2 bytes); the other families use natural
   * alignment (each member aligned to its own size, at most 8).
   * Sources opened: GCC gcc/config/avr/avr.h (BIGGEST_ALIGNMENT 8 bits, "no data type wants to be aligned rounder than
   * this", so every AVR member has alignment 1); RISC-V psABI "C/C++ type sizes and alignments" table for RV32 (ESP32-C3:
   * char 1, short 2, int/long/pointer 4, long long and double 8, aligned to their size; structs aligned to the most
   * strictly aligned member, size a multiple of alignment); GCC gcc/config/xtensa/xtensa.h (BIGGEST_ALIGNMENT 128 bits, no
   * field-alignment override, so members keep their natural alignment; that a double or long long is 8-aligned is the GCC
   * default and is not shown in that header, so the Xtensa 8-byte case is inferred, UNVERIFIED). generic-model: not checked
   * by a real compile. Pico (ARM) uses the same natural rule and is not sourced here (UNVERIFIED). Undefined when a member's size is
   * not known (bit-fields, nested unions, enum members, non-literal array sizes).
   */
  private structLayout(fields: StructField[]): { size: number; align: number } | undefined {
    const avr = this.boardDef.family === 'avr8';
    let off = 0;
    let maxAlign = 1;
    for (const f of fields) {
      if (f.unsafe) return undefined;
      let sz: number | undefined;
      let al: number;
      const sub = f.nested ?? (!f.ptr && f.utype ? this.structTypes.get(f.utype) : undefined);
      if (f.ptr) { sz = avr ? 2 : 4; al = sz; }
      else if (sub) { const l = this.structLayout(sub); if (!l) return undefined; sz = l.size; al = l.align; }
      else { sz = this.sizeofWords((f.words ?? []).join(' ')); al = sz ?? 1; }
      if (sz === undefined) return undefined;
      let count = 1;
      for (const d of f.dims ?? []) { if (d.kind !== 'num' || !(d.value >= 0)) return undefined; count *= d.value; }
      if (avr) al = 1; else al = Math.min(al, 8);
      off = Math.ceil(off / al) * al + sz * count;
      maxAlign = Math.max(maxAlign, al);
    }
    // an empty struct is 1 byte in C++ (sketches are C++)
    return { size: Math.max(1, Math.ceil(off / maxAlign) * maxAlign), align: maxAlign };
  }

  /** sizeof of a single-word type or of a scalar variable, per board (int is 2 bytes on AVR). Undefined when not known. */
  private sizeofScalar(name: string, scope: Map<string, any>): number | undefined {
    const byType: Record<string, number> = {
      char: 1, byte: 1, bool: 1, boolean: 1, int8_t: 1, uint8_t: 1, short: 2, int16_t: 2, uint16_t: 2,
      int: this.intBits / 8, unsigned: this.intBits / 8, long: 4, int32_t: 4, uint32_t: 4, size_t: this.boardDef.family === 'avr8' ? 2 : 4,
      float: 4, double: this.boardDef.family === 'avr8' ? 4 : 8, int64_t: 8, uint64_t: 8,
    };
    if (C_TYPE_KEYWORDS.has(name) || /^u?int\d+_t$/.test(name)) return byType[name];
    if (scope.has(`\u0000ptr:${name}`) || this.globalScope.has(`\u0000ptr:${name}`)) return this.boardDef.family === 'avr8' ? 2 : 4; // a pointer, whatever it points at
    const k = `\u0000wk:${name}`;
    const wk = (scope.has(k) ? scope.get(k) : this.globalScope.get(k)) as ValKind | undefined;
    if (wk) return wk === 'b' || wk === 'u8' || wk === 'i8' ? 1 : wk === 'i16' || wk === 'u16' ? 2 : wk === 'int' || wk === 'uint' ? this.intBits / 8 : 4;
    if (scope.has(`\u0000char:${name}`) || this.globalScope.has(`\u0000char:${name}`)) return 1;
    return undefined;
  }

  /** Is a divide by zero an integer one? Float if either side is known float; int if either side is a known int (an unknown side then is int too); with both unknown, a whole-number dividend counts as int. */
  private zeroDivIsInt(e: { left: ExprNode; right: ExprNode }, l: unknown, scope: Map<string, any>): boolean {
    if (this.isFloatExpr(e.left, scope) || this.isFloatExpr(e.right, scope)) return false;
    if (this.isIntExpr(e.left, scope) || this.isIntExpr(e.right, scope)) return true;
    return Number.isInteger(Number(l));
  }

  /** Integer divide or modulo by zero: undefined in C. Say so loudly (once) instead of printing a quiet 0. */
  private intDivByZero(): number {
    const key = 'intdiv0';
    if (!this.unsupportedSeen.has(key)) {
      this.unsupportedSeen.add(key);
      this.callbacks.onProtocolEvent({
        bus: 'Sim', boardId: this.board.id,
        summary: `Integer division by zero${this.currentLine ? ` (line ${this.currentLine})` : ''}`,
        detail: 'In C this is undefined: on an ESP32 (Xtensa) it raises an exception and the board resets, on AVR the result is garbage. The simulator used 0. Check the divisor before dividing. UNVERIFIED per chip.',
      });
    }
    return 0;
  }

  private ck(kind: ValKind | undefined, v: unknown): unknown { return coerceKind(kind, v, this.intBits); }

  /**
   * Choose the definition of a user function for a call: by argument count (default arguments fill the tail), then by how well each
   * argument's kind fits the parameter (int, float, char, text/pointer). Returns the arguments with defaults filled in.
   */
  private pickOverload(name: string, argNodes: ExprNode[], args: any[], scope: Map<string, any>): { fn: { params: string[]; ptypes?: Array<ValKind | undefined>; defaults?: Array<ExprNode | undefined>; pptr?: boolean[]; pref?: boolean[]; variadic?: boolean; retTy?: ValKind; body: StmtNode[] }; args: any[] } | undefined {
    const cands = this.overloads.get(name);
    if (!cands || !cands.length) return undefined;
    const fits = cands.filter((c) => (args.length <= c.params.length || c.variadic) && c.params.every((_, i) => i < args.length || c.defaults?.[i]));
    const cats = args.map((a, i) => (a instanceof CChar ? 'char' : typeof a === 'string' || (a && typeof a === 'object') ? 'obj' : this.isFloatExpr(argNodes[i], scope) ? 'float' : 'int'));
    const best = fits.length > 1 ? this.scoreOverloads(fits, cats, argNodes.map((a) => this.argTag(a, scope))) : fits[0];
    if (!best) return undefined;
    const full = args.slice();
    for (let i = args.length; i < best.params.length; i++) full.push(this.evalExpr(best.defaults![i]!, this.globalScope));
    return { fn: best, args: full };
  }

  /** Declared return type of the user function a call resolves to (overloads are told apart by their argument kinds, without running the arguments). */
  private userRetTy(name: string, argNodes: ExprNode[], scope: Map<string, any>): ValKind | undefined {
    const cands = (this.overloads.get(name) ?? []).filter((c) => (argNodes.length <= c.params.length || c.variadic) && c.params.every((_, i) => i < argNodes.length || c.defaults?.[i]));
    if (cands.length <= 1) return cands[0]?.retTy ?? this.functions.get(name)?.retTy;
    if (cands.every((c) => c.retTy === cands[0].retTy)) return cands[0].retTy;
    const cats = argNodes.map((a) => {
      if (a.kind === 'str') return 'obj';
      if (a.kind === 'chr') return 'char';
      if (this.isFloatExpr(a, scope)) return 'float';
      if (a.kind === 'id') { const v = this.lookupVar(a.name, scope); return v instanceof CChar ? 'char' : typeof v === 'string' || (v && typeof v === 'object') ? 'obj' : 'int'; }
      return 'int';
    });
    return this.scoreOverloads(cands, cats, argNodes.map((a) => this.argTag(a, scope)))?.retTy;
  }

  /** Width and signedness of an integer kind on this board, undefined for non-integers. */
  private kindWidth(k: ValKind | undefined): { bits: number; signed: boolean } | undefined {
    switch (k) {
      case 'b': case 'u8': return { bits: 8, signed: false };
      case 'i8': return { bits: 8, signed: true };
      case 'u16': return { bits: 16, signed: false };
      case 'i16': return { bits: 16, signed: true };
      case 'int': case 'i': return { bits: this.intBits, signed: true };
      case 'uint': return { bits: this.intBits, signed: false };
      case 'i32': return { bits: 32, signed: true };
      case 'u32': return { bits: 32, signed: false };
      default: return undefined;
    }
  }

  /** Type tag of an argument expression: the declared kind of a variable, 'char' for a character, or the promoted kind of a literal or expression (long stays distinct from int). */
  private argTag(n: ExprNode, scope: Map<string, any>): string | undefined {
    if (n.kind === 'chr') return 'char';
    if (n.kind === 'id') {
      const key = `\u0000wk:${n.name}`;
      const wk = (scope.has(key) ? scope.get(key) : this.globalScope.get(key)) as ValKind | undefined;
      if (wk) return this.normTag(wk);
      if (this.lookupVar(n.name, scope) instanceof CChar) return 'char';
    }
    const pk = this.promotedKind(n, scope);
    return pk === 'int' ? 'int' : pk === 'uint' ? 'uint' : pk === 'long' ? 'i32' : pk === 'ulong' ? 'u32' : undefined;
  }

  /** Canonical tag of a kind: 'i' is int, 'b' is uint8_t, and on AVR int16_t is int. */
  private normTag(k: string | undefined): string | undefined {
    if (k === 'i') k = 'int';
    if (k === 'b') k = 'u8';
    if (this.intBits === 16) { if (k === 'i16') k = 'int'; if (k === 'u16') k = 'uint'; }
    return k;
  }

  /**
   * C++ overload ranking per integer argument: exact type (3), integral promotion to int (2), any other conversion (1, with a small
   * nearest-width bonus so the pick is deterministic). A call whose best pick is not at least as good as every other candidate on every
   * argument is ambiguous in C++: it still picks one but reports a notice.
   */
  private scoreOverloads<T extends { params: string[]; ptypes?: Array<ValKind | undefined> }>(cands: T[], cats: string[], tags?: Array<string | undefined>): T | undefined {
    const ranks = new Map<T, number[]>();
    let best: T | undefined;
    let bestScore = -Infinity;
    for (const c of cands) {
      let score = 0;
      const rv: number[] = [];
      cats.forEach((ac, i) => {
        const k = c.ptypes?.[i];
        const pc = k === undefined ? 'obj' : k === 'c' ? 'char' : k === 'f' ? 'float' : 'int';
        let r: number;
        if (ac === 'obj' || pc === 'obj') r = ac === pc ? 3 : -100;
        else if (ac === 'float' || pc === 'float' || (ac === 'char' && pc === 'char')) r = ac === pc ? 3 : 1;
        else {
          // integer or character argument against an integer or character parameter
          const t = tags?.[i] ?? (ac === 'char' ? 'char' : undefined);
          const p = pc === 'char' ? 'char' : this.normTag(k);
          const aw = this.kindWidth(t as ValKind), pw = this.kindWidth(p as ValKind);

          if (t !== undefined && t === p) r = 3;
          else if (p === 'int' && (t === 'char' || t === 'u8' || t === 'i8' || t === 'i16' || t === 'u16')) r = 2;
          else {
            r = 1;
            if (aw && pw) r += 0.001 * (aw.bits === pw.bits ? 3 : pw.bits > aw.bits ? 2 - 0.1 * Math.log2(pw.bits / aw.bits) : 1 - 0.1 * Math.log2(aw.bits / pw.bits));
          }
        }
        rv.push(r);
        score += r;
      });
      score -= (c.params.length - cats.length) * 0.01; // prefer the call that needs fewer defaults
      ranks.set(c, rv);
      if (score > bestScore) { best = c; bestScore = score; }
    }
    if (best && cands.length > 1) {
      const b = ranks.get(best)!;
      for (const c of cands) {
        if (c === best) continue;
        const o = ranks.get(c)!;
        if (o.some((x) => x < 0) || o.length === 0) continue;
        const sameTypes = c.ptypes?.slice(0, cats.length).join() === best.ptypes?.slice(0, cats.length).join();
        const worse = o.some((x, i) => Math.floor(x) > Math.floor(b[i]));
        const equalConv = o.every((x, i) => Math.floor(x) === Math.floor(b[i])) && b.some((x) => Math.floor(x) === 1);
        if (!sameTypes && (worse || equalConv)) { this.reportUnsupported('ambiguous overload'); break; }
      }
    }
    return best;
  }

  /** l << r or l >> r with C semantics for the left operand's kind: unsigned shifts are logical and wrap, signed << wraps by the expression kind. */
  private shiftOp(op: '<<' | '>>', l: unknown, r: unknown, leftNode: ExprNode, whole: ExprNode, scope: Map<string, any>): number {
    const ub = this.unsignedBits(this.promotedKind(leftNode, scope));
    if (op === '<<') {
      if (ub && Number(r) >= 0 && Number(r) < 64) return Number(BigInt.asUintN(ub, BigInt(Math.trunc(Number(l))) << BigInt(Math.trunc(Number(r)))));
      return this.wrapExpr(whole, Number(l) << Number(r), scope);
    }
    if (ub && Number(r) >= 0 && Number(r) < 64) return Number(BigInt.asUintN(ub, BigInt(Math.trunc(Number(l)))) >> BigInt(Math.trunc(Number(r)))); // logical shift
    return Number(l) >> Number(r);
  }

  /** True for an expression that is a C string pointer: a string literal, a pointer variable, c_str(), or pointer arithmetic on one of those. */
  private isStrPtrNode(n: ExprNode, scope: Map<string, any>): boolean {
    if (n.kind === 'str') return !n.value.startsWith('\u0000');
    if (n.kind === 'id') return scope.has(`\u0000ptr:${n.name}`) || this.globalScope.has(`\u0000ptr:${n.name}`);
    if (n.kind === 'call' && n.callee.kind === 'member') return n.callee.prop === 'c_str';
    if (n.kind === 'bin' && (n.op === '+' || n.op === '-')) return this.isStrPtrNode(n.left, scope);
    return false;
  }

  /** True when an id node currently holds a pointer or array (used to find the pointer side of p + n). */
  private pointerLike(n: ExprNode, scope: Map<string, any>): boolean {
    if (n.kind === 'bin' && (n.op === '+' || n.op === '-')) return this.pointerLike(n.left, scope) || this.pointerLike(n.right, scope);
    if (n.kind !== 'id') return false;
    const v = this.lookupVar(n.name, scope);
    return v instanceof CPtr || Array.isArray(v);
  }

  private bindParams(fn: { params: string[]; ptypes?: Array<ValKind | undefined>; pptr?: boolean[]; pref?: boolean[]; variadic?: boolean }, local: Scope, args: any[]): void {
    if (this.taintMark() !== this.stmtMark && this.languageMode === 'micropython') for (const p of fn.params) this.taintNames.add(p);
    if (fn.variadic) local.declare('\u0000va', args.slice(fn.params.length).map((a) => (a instanceof CPtr ? a : a)));
    fn.params.forEach((p, idx) => {
      if (fn.pptr?.[idx]) local.declare(`\u0000ptr:${p}`, true);
      const k = fn.ptypes?.[idx];
      const bound = this.languageMode === 'micropython' && (args[idx] === undefined || (args[idx] instanceof CChar && k !== 'c')) ? args[idx] : this.ck(k, args[idx] ?? 0); /* None and one-character text keep their value */ // one-character text stays text (a Python def has no char type)
      this.boundNames.add(p);
      local.declare(p, fn.pref?.[idx] && bound !== null && typeof bound === 'object' && !(bound instanceof CChar) ? bound : cloneStruct(bound)); // a reference to a struct/array shares the caller's object
      if (k === 'c') local.declare(`\u0000char:${p}`, true);
      if (k !== undefined) local.declare(`\u0000ty:${p}`, k === 'f' ? 'f' : 'i');
      if (k !== undefined && k !== 'c' && k !== 'f' && k !== 'i') local.declare(`\u0000wk:${p}`, k);
    });
  }

  /**
   * The caller's lvalue for a reference argument, with its subscripts fixed at call time (a[i] stays a[old i] even if the body changes i).
   * undefined when the argument is not an lvalue; null (and a notice) when a subscript has side effects, so the write-back is skipped rather than guessed.
   */
  private resolveRefTarget(n: ExprNode, scope: Map<string, any>, hold: Scope): ExprNode | undefined | null {
    if (n.kind === 'id') return n;
    if (n.kind !== 'index' && n.kind !== 'member') return undefined;
    let obj = this.resolveRefTarget(n.obj, scope, hold);
    if (obj === undefined) return undefined;
    if (obj === null) return null;
    if (n.kind === 'index') {
      // a pointer base is a value, not a slot: p[0] stays the element p pointed at when the call began, even if the body does p++ or p = q
      const bv = this.evalExpr(n.obj, scope);
      if (bv instanceof CPtr || Array.isArray(bv)) { const nm = `\u0000refb${(hold as any).size}`; hold.declare(nm, bv); obj = { kind: 'id', name: nm }; }
    }
    if (n.kind === 'member') return { kind: 'member', obj, prop: n.prop };
    if (n.idx.kind === 'num' || n.idx.kind === 'chr') return { kind: 'index', obj, idx: n.idx };
    if (/"kind":"(postfix|assign|call)"|"op":"(\+\+|--)"/.test(JSON.stringify(n.idx))) {
      this.libcFail('reference parameters', 'a reference argument whose subscript has side effects (a[i++]) is not modelled; the write-back to it was dropped', 0);
      return null;
    }
    const v = this.evalExpr(n.idx, scope);
    return { kind: 'index', obj, idx: { kind: 'num', value: v instanceof CChar ? v.num() : Number(v) } };
  }

  private varType(name: string, scope: Map<string, any>): 'i' | 'f' | undefined {
    const k = `\u0000ty:${name}`;
    return scope.has(k) ? scope.get(k) : this.globalScope.get(k);
  }

  private promoteWk(wk: ValKind | undefined): 'int' | 'uint' | 'long' | 'ulong' | undefined {
    const bits = this.intBits;
    if (!wk) return undefined;
    if (wk === 'b' || wk === 'u8' || wk === 'i8' || wk === 'i16' || wk === 'int') return 'int';
    if (wk === 'u16') return bits > 16 ? 'int' : 'uint';
    if (wk === 'uint') return 'uint';
    if (wk === 'i32') return bits === 32 ? 'int' : 'long';
    if (wk === 'u32') return bits === 32 ? 'uint' : 'ulong';
    return undefined;
  }

  /**
   * C integer promotion of an expression: 'int' / 'uint' (plain int width of this board, wraps), 'long' (wider, not wrapped here),
   * undefined when a declared type is not known. Used so int arithmetic overflows like the board's int (16-bit on AVR).
   */
  private promotedKind(e: ExprNode, scope: Map<string, any>): 'int' | 'uint' | 'long' | 'ulong' | undefined {
    const bits = this.intBits;
    switch (e.kind) {
      case 'num': {
        if (e.float || !Number.isInteger(e.value)) return undefined;
        if (e.uns) return bits === 32 ? 'uint' : e.long || e.value > 0xffff ? 'ulong' : 'uint'; // 5U, 100000UL: unsigned (on 32-bit boards unsigned long is unsigned int)
        if (e.long) return 'long';
        if ((e as any).hex && e.value > 2 ** (bits - 1) - 1) return e.value <= 2 ** bits - 1 ? 'uint' : e.value <= 0x7fffffff ? 'long' : 'ulong'; // C: an unsuffixed hex literal that does not fit int becomes unsigned int first (0xFFFF on AVR)
        return Math.abs(e.value) <= 2 ** (bits - 1) - 1 ? 'int' : 'long';
      }
      case 'chr': return 'int';
      case 'id': {
        const k = `\u0000wk:${e.name}`;
        return this.promoteWk((scope.has(k) ? scope.get(k) : this.globalScope.get(k)) as ValKind | undefined);
      }
      case 'index': {
        // an element of a declared integer array promotes by the array's element type
        let base: ExprNode = e.obj;
        while (base.kind === 'index') base = base.obj;
        if (base.kind !== 'id') return undefined;
        const arr = this.lookupVar(base.name, scope) as any;
        return Array.isArray(arr) ? this.promoteWk((arr as any).__wk as ValKind | undefined) : undefined;
      }
      case 'unary': return e.op === '-' || e.op === '+' || e.op === '~' ? this.promotedKind(e.arg, scope) : undefined;
      case 'bin': {
        if (!['+', '-', '*', '/', '%', '&', '|', '^', '<<', '>>'].includes(e.op)) return undefined;
        const a = this.promotedKind(e.left, scope);
        if (e.op === '<<' || e.op === '>>') return a;
        const b = this.promotedKind(e.right, scope);
        if (!a || !b) return undefined;
        if (a === 'ulong' || b === 'ulong') return 'ulong';
        if (a === 'long' || b === 'long') return 'long';
        return a === 'uint' || b === 'uint' ? 'uint' : 'int';
      }
      case 'call': {
        if (e.callee.kind !== 'id') return undefined;
        if (e.callee.name === '__cast') {
          const t = e.args[0];
          return t.kind === 'str' ? this.promoteWk(castKind(t.value)) : undefined;
        }
        if (e.callee.name === 'millis' || e.callee.name === 'micros') return bits === 16 ? 'ulong' : 'uint'; // unsigned long
        return this.promoteWk(this.userRetTy(e.callee.name, e.args, scope)); // a user function's result by its declared return type
      }
      default: return undefined;
    }
  }

  /** True when the expression is a float by construction (C promotes to float when any operand is a float). */
  /** Names a MicroPython program has given a float value to (last assignment wins). The simulator keeps no int/float type, so this is what
   *  lets `x = 1e20` then `print(x)` spell the value the way MicroPython prints a float; it is not a full type model (a function's return
   *  value and a list element still lose it). */
  private mpyFloatNames = new Set<string>();

  /** Is the value of this argument a float, so a whole-number value still prints the way MicroPython prints a float? */
  private isFloatArg(e: ExprNode | undefined, scope: Map<string, any> | undefined): boolean {
    if (!e || !scope) return false;
    if (e.kind === 'id' && this.languageMode === 'micropython' && this.mpyFloatNames.has(e.name)) return true;
    return this.isFloatExpr(e, scope);
  }

  private isFloatExpr(e: ExprNode, scope: Map<string, any>): boolean {
    switch (e.kind) {
      case 'num': return !!e.float;
      case 'id': return this.varType(e.name, scope) === 'f';
      case 'index': {
        let base: ExprNode = e.obj;
        while (base.kind === 'index') base = base.obj;
        if (base.kind !== 'id') return false;
        const av = this.lookupVar(base.name, scope) as any;
        const arr = av instanceof CPtr ? av.arr : av;
        return Array.isArray(arr) && !!(arr as any).__float;
      }
      case 'member': {
        // a float member of a struct (the struct carries the declared kind of each field)
        const o = this.pureValue(e.obj, scope);
        return !!o && typeof o === 'object' && (o as any).__kd?.[e.prop] === 'f';
      }
      case 'unary': {
        if (e.op === '*') {
          // the pointee of a pointer into a float array
          let pn: ExprNode = e.arg;
          while (pn.kind === 'bin' && (pn.op === '+' || pn.op === '-')) pn = this.pointerLike(pn.left, scope) ? pn.left : pn.right; // *(p + n): the pointer side
          const pv = pn.kind === 'id' ? this.lookupVar(pn.name, scope) : undefined;
          const parr = pv instanceof CPtr ? pv.arr : Array.isArray(pv) ? pv : undefined;
          return !!parr && !!(parr as any).__float;
        }
        return ['-', '+'].includes(e.op) && this.isFloatExpr(e.arg, scope);
      }
      case 'bin': return ['+', '-', '*', '/'].includes(e.op) && (this.isFloatExpr(e.left, scope) || this.isFloatExpr(e.right, scope));
      case 'ternary': return this.isFloatExpr(e.t, scope) && this.isFloatExpr(e.f, scope);
      case 'call': {
        if (e.callee.kind === 'id' && e.callee.name === 'va_arg' && e.args[1]?.kind === 'str') return /\b(float|double)\b/.test(e.args[1].value) && !e.args[1].value.includes('*');
        if (e.callee.kind === 'member' && (e.callee.prop === 'toFloat' || e.callee.prop === 'toDouble')) return true; // String::toFloat()
        // Library methods declared float in DHT.h / Adafruit_BMP280.h / Adafruit_BME280.h: a whole value still prints with decimals (12.00, not 12).
        if (e.callee.kind === 'member' && FLOAT_LIBRARY_METHODS.has(e.callee.prop)) return true;
        if (e.callee.kind === 'member' && ['readTemperature', 'readHumidity', 'computeHeatIndex', 'convertCtoF', 'convertFtoC'].includes(e.callee.prop)) { const o = this.pureValue(e.callee.obj, scope); if (o && typeof o === 'object' && (o as any).__dht) return true; }
        if (e.callee.kind !== 'id') return false;
        const n = e.callee.name;
        if (n === '__cast') { const t = e.args[0]; return t.kind === 'str' && !t.value.includes('*') && /\b(float|double)\b/.test(t.value); }
        // MicroPython's pow is a builtin, not the C double pow(): int ** non-negative int is an int, a float operand gives a float,
        // a negative exponent gives a float, and pow(b, e, m) is an int (py/modbuiltins.c)
        if (n === 'pow' && this.languageMode === 'micropython') {
          if (e.args.length >= 3) return false;
          if (e.args.some((a) => this.isFloatExpr(a, scope))) return true;
          const ex = e.args[1];
          return !!ex && ex.kind === 'num' && ex.value < 0;
        }
        if (['sqrt', 'sqrtf', 'sin', 'cos', 'tan', 'pow', 'fabs', 'atan2', 'log', 'log10', 'exp', 'floor', 'ceil', 'trunc', 'fmod', 'cbrt', 'atan', 'asin', 'acos', 'sinh', 'cosh', 'tanh', 'fmax', 'fmin', 'hypot', 'exp2', 'log2', 'radians', 'degrees'].includes(n)) return true;
        // Arduino's max/min/abs/constrain macros keep the type of their arguments; round() is a macro that returns a long, so it is not here
        if (this.languageMode !== 'micropython' && (n === 'round' || n === 'roundf') && (/^esp-/.test(this.boardDef.family) || /^(rp2040|rp2350|xiao-rp2040|badger-2350|feather-rp2040|thing-plus-rp2040)/.test(this.boardDef.kind))) return true; // arduino-pico cores/rp2040/Arduino.h line 56-58: `using std::round` unless __riscv (the Pico 2 builds as ARM by default; its optional RISC-V build is not modelled) // arduino-esp32 Arduino.h: `using std::round`, so round(x) is a double there (AVR keeps the long-returning macro)
        if (['max', 'min', 'abs', 'constrain'].includes(n)) return e.args.some((a) => this.isFloatExpr(a, scope));
        return this.userRetTy(n, e.args, scope) === 'f';
      }
      default: return false;
    }
  }

  /** Value of an id/member/index chain without side effects (calls are not evaluated); undefined otherwise. */
  private pureValue(e: ExprNode, scope: Map<string, any>): any {
    if (e.kind === 'id') return this.lookupVar(e.name, scope);
    if (e.kind === 'member') { const o = this.pureValue(e.obj, scope); return o && typeof o === 'object' && !isPyList(o) && !hostDenied(o, e.prop) ? (o as any)[e.prop] : undefined; }
    if (e.kind === 'index') {
      const o = this.pureValue(e.obj, scope);
      const i = e.idx.kind === 'num' ? e.idx.value : e.idx.kind === 'id' ? Number(this.lookupVar(e.idx.name, scope)) : NaN;
      return Array.isArray(o) && Number.isFinite(i) ? o[i] : undefined;
    }
    return undefined;
  }

  /** True only when the expression is integral by construction (int literals, int-typed variables, casts to int types). Then C divides as integers. */
  private isIntExpr(e: ExprNode, scope: Map<string, any>): boolean {
    switch (e.kind) {
      case 'num': return !e.float && Number.isInteger(e.value);
      case 'chr': return true;
      case 'id': return this.varType(e.name, scope) === 'i';
      case 'index': {
        let base: ExprNode = e.obj;
        while (base.kind === 'index') base = base.obj;
        if (base.kind !== 'id') return false;
        const arr = this.lookupVar(base.name, scope) as any;
        return Array.isArray(arr) && (arr as any).__esz !== undefined && !(arr as any).__float;
      }
      case 'member': {
        // a struct member declared with an int type (the struct value carries its member types)
        let base: ExprNode = e.obj;
        while (base.kind === 'index' || base.kind === 'member') base = base.kind === 'index' ? base.obj : base.obj;
        if (base.kind !== 'id') return false;
        const owner = this.pureValue(e.obj, scope);
        return !!owner && typeof owner === 'object' && (owner as any).__ty?.[e.prop] === 'i';
      }
      case 'unary': return ['-', '+', '~'].includes(e.op) && this.isIntExpr(e.arg, scope);
      case 'bin': return ['+', '-', '*', '/', '%', '&', '|', '^', '<<', '>>'].includes(e.op) && this.isIntExpr(e.left, scope) && this.isIntExpr(e.right, scope);
      case 'call': {
        if (e.callee.kind !== 'id') return false;
        if (e.callee.name === '__cast') { const t = e.args[0]; return t.kind === 'str' && !t.value.includes('*') && !/float|double/.test(t.value) && /\b(int|long|short|char|byte|bool|unsigned|signed|u?int\d+_t|size_t)\b/.test(t.value); }
        if (e.callee.name === 'map') return e.args.length === 5;
        return ['millis', 'micros', 'strlen', 'digitalRead', 'analogRead', 'sizeof'].includes(e.callee.name);
      }
      default: return false;
    }
  }

  /** Every name bound so far in this run. An aug assignment and a postfix increment read their target in a scope that does not
   * carry the program's earlier bindings, so the scope lookup alone would report a name the program did bind. This set is what
   * keeps that notice honest: it can only suppress a notice, never invent one. */
  private boundNames = new Set<string>();
  /** The read an aug assignment or a postfix increment does on its own target. MicroPython raises NameError there when nothing
   * bound the name, and this used to read 0 silently and go on. */
  private updateTargetRead(name: string, scope: Map<string, any>): any {
    if (!scope.has(name) && !this.globalScope.has(name) && !this.boundNames.has(name)) this.undefinedNameRead(name);
    return this.lookupVar(name, scope);
  }
  private assignVar(name: string, val: any, scope: Map<string, any>): any {
    this.boundNames.add(name);
    if (typeof val === 'number' || val instanceof CChar) {
      const wkKey = `\u0000wk:${name}`;
      const kind: ValKind | undefined = scope.has(`\u0000char:${name}`) || this.globalScope.has(`\u0000char:${name}`) ? 'c' : (scope.has(wkKey) ? scope.get(wkKey) : this.globalScope.get(wkKey)) ?? this.varType(name, scope);
      val = this.ck(kind, val);
    }
    const pyRoot = this.languageMode === 'micropython' && scope instanceof Scope ? scope.root() : undefined;
    if (scope.has(name)) scope.set(name, val);
    else if (pyRoot?.pyGlobals && !pyRoot.pyGlobals.has(name)) pyRoot.declare(name, val); // Python: assigning a new name inside a def makes a local
    else this.globalScope.set(name, val);
    return val;
  }

  private evalExprCore(expr: ExprNode, scope: Map<string, any>): any {
    switch (expr.kind) {
      case 'num':
        return expr.value;
      case 'str':
        return expr.bytes ? new PyBytes(expr.value) : expr.value;
      case 'chr':
        return mkChar(expr.value);
      case 'id':
        return this.lookupVar(expr.name, scope, true);
      case 'arr':
        return expr.elements.map((e) => this.evalExpr(e, scope));
      case 'unary': {
        if (expr.op === '&' && expr.arg.kind === 'index') {
          // &a[i]: a pointer into the array
          const base = this.evalExpr(expr.arg.obj, scope);
          const ix = Math.trunc(Number(this.evalExpr(expr.arg.idx, scope)));
          if (base instanceof CPtr) return new CPtr(base.arr, base.off + ix);
          if (Array.isArray(base)) return ix === 0 ? base : new CPtr(base, ix);
        }
        const v = this.evalExpr(expr.arg, scope);
        // a range has no unary operator in python3: without this guard the numeric fall-through at the end of this case returns
        // NaN for -r and +r and -1 for ~r, silently. python3 raises TypeError, and each operator names itself in the sentence.
        if (this.languageMode === 'micropython' && v instanceof PyRange && (expr.op === '-' || expr.op === '+' || expr.op === '~')) {
          return this.pyErr('TypeError', `bad operand type for unary ${expr.op}: 'range'`);
        }
        if (this.languageMode === 'micropython' && v instanceof PyTuple && (expr.op === '-' || expr.op === '+' || expr.op === '~')) {
          return this.pyErr('TypeError', `bad operand type for unary ${expr.op}: 'tuple'`);
        }
        if (expr.op === '*' && v instanceof CPtr) return v.off >= 0 && v.off < v.arr.length ? v.arr[v.off] : this.libcFail('read through a pointer', 'the pointer is outside its array (undefined behaviour in C; real hardware reads whatever is in memory there); 0 was used', 0);
        if (expr.op === '&' && expr.arg.kind === 'id' && (v === null || typeof v !== 'object' || v instanceof CChar)) {
          // address-of a plain variable = out-parameter reference (read with .get(), write with .set())
          const name = expr.arg.name;
          return { __ref: true, get: () => this.lookupVar(name, scope), set: (x: unknown) => { this.assignVar(name, x, scope); } };
        }
        if (expr.op === '*' && v && typeof v === 'object' && v.__ref) return v.get();
        if (expr.op === '*' && Array.isArray(v)) return v[0] ?? 0; // *p where p points at an array: its first element (a sub-array for a 2D array)
        if (expr.op === '*' && typeof v === 'string') return mkChar(v.length ? v.charCodeAt(0) : 0);
        // Arduino File-style handles carry a `valid` flag so `if (!f)` works like the real operator bool
        if (expr.op === '!') return this.pyb(!(this.truthy(v) && !(typeof v === 'object' && (v as any).valid === false)));
        if (expr.op === '-' || expr.op === '~') {
          const ub = typeof v === 'number' ? this.unsignedBits(this.promotedKind(expr, scope)) : undefined;
          if (ub) return Number(BigInt.asUintN(ub, expr.op === '-' ? -BigInt(Math.trunc(v as number)) : ~BigInt(Math.trunc(v as number)))); // unsigned: wraps
        }
        if (v instanceof PyBytes && (expr.op === '-' || expr.op === '+' || expr.op === '~')) return this.pyBytesOp(expr.op);
        if (expr.op === '-') return -Number(v);
        if (expr.op === '+') return +Number(v);
        if (expr.op === '~') return ~Number(v);
        if ((expr.op === '++' || expr.op === '--') && expr.arg.kind === 'id' && (v instanceof CPtr || Array.isArray(v) || typeof v === 'string')) {
          return this.assignVar(expr.arg.name, ptrArith(expr.op === '++' ? '+' : '-', typeof v === 'string' ? new CPtr(strToCharArray(v), 0) : v, 1), scope); // ++p moves the pointer
        }
        if ((expr.op === '++' || expr.op === '--') && expr.arg.kind === 'id') {
          const next = Number(v) + (expr.op === '++' ? 1 : -1);
          return this.assignVar(expr.arg.name, next, scope);
        }
        if ((expr.op === '++' || expr.op === '--') && (expr.arg.kind === 'member' || expr.arg.kind === 'index' || (expr.arg.kind === 'unary' && expr.arg.op === '*'))) {
          return this.evalExpr({ kind: 'assign', op: expr.op === '++' ? '+=' : '-=', target: expr.arg, value: { kind: 'num', value: 1 } } as ExprNode, scope);
        }
        return v;
      }
      case 'postfix': {
        if (expr.arg.kind === 'id') {
          const oldv = this.updateTargetRead(expr.arg.name, scope);
          if (oldv instanceof CPtr || Array.isArray(oldv) || typeof oldv === 'string') {
            this.assignVar(expr.arg.name, ptrArith(expr.op === '++' ? '+' : '-', typeof oldv === 'string' ? new CPtr(strToCharArray(oldv), 0) : oldv, 1), scope); // p++ moves the pointer, yields the old one
            return oldv;
          }
          const old = Number(this.updateTargetRead(expr.arg.name, scope));
          const next = old + (expr.op === '++' ? 1 : -1);
          this.assignVar(expr.arg.name, next, scope);
          return old;
        }
        if (expr.arg.kind === 'member' || expr.arg.kind === 'index' || (expr.arg.kind === 'unary' && expr.arg.op === '*')) {
          const old = this.evalExpr(expr.arg, scope);
          this.evalExpr({ kind: 'assign', op: expr.op === '++' ? '+=' : '-=', target: expr.arg, value: { kind: 'num', value: 1 } } as ExprNode, scope);
          return old;
        }
        return 0;
      }
      case 'bin': {
        if (this.languageMode === 'micropython' && (expr.op === '&&' || expr.op === '||')) { // Python: `a and b` / `a or b` give an operand, not 1 or 0
          const lv = this.evalExpr(expr.left, scope);
          return this.truthy(lv) === (expr.op === '&&') ? this.evalExpr(expr.right, scope) : lv;
        }
        if (expr.op === '&&') return this.truthy(this.evalExpr(expr.left, scope)) && this.truthy(this.evalExpr(expr.right, scope)) ? 1 : 0;
        if (expr.op === '||') return this.truthy(this.evalExpr(expr.left, scope)) || this.truthy(this.evalExpr(expr.right, scope)) ? 1 : 0;
        let l = this.evalExpr(expr.left, scope);
        let r = this.evalExpr(expr.right, scope);
        if (expr.op === '===' || expr.op === '!==') { // Python `is` / `is not`: a bool is never the int 1 or 0, and a list is only itself
          const same = typeof l === 'boolean' || typeof r === 'boolean' ? typeof l === typeof r && l === r : Array.isArray(l) || Array.isArray(r) ? l === r : charEq(l, r);
          return this.pyb((expr.op === '===') === same);
        }
        // a range is not a number: python3 supports ==, != and in on it and raises TypeError for every other operator. Without
        // this guard the numeric fall-through below gives a quiet NaN for + - * / // % ** and a wrong True for < > <= >=.
        if (this.languageMode === 'micropython' && (l instanceof PyRange || r instanceof PyRange) && expr.op !== '==' && expr.op !== '!=') {
          // python3 has two sentences for this: ordering says "'<' not supported between instances of ...", arithmetic says
          // "unsupported operand type(s) for +: ...". Both were measured, so each operator gets its own. The transpiler writes
          // // as @ and ** as $, and python3 spells those two out in the sentence: "for //: ..." and "for ** or pow(): ...",
          // so the internal token never reaches the reader.
          const opName = expr.op === '@' ? '//' : expr.op === '$' ? '** or pow()' : expr.op;
          return ['<', '<=', '>', '>='].includes(expr.op)
            ? this.pyErr('TypeError', `'${expr.op}' not supported between instances of '${pyValueTypeName(l)}' and '${pyValueTypeName(r)}'`)
            : this.pyErr('TypeError', `unsupported operand type(s) for ${opName}: '${pyValueTypeName(l)}' and '${pyValueTypeName(r)}'`);
        }
        if (['<', '<=', '>', '>=', '==', '!='].includes(expr.op)) {
          // usual arithmetic conversions: a signed operand compared with an unsigned one is converted to unsigned
          const u = this.unsignedOperands(expr, l, r, scope);
          if (u) { l = u[0]; r = u[1]; }
        }
        // a tuple is a sequence, and python3 gives it +, * and ordering only; every other operator is a TypeError. Without this
        // guard the numeric fall-through below gives a quiet NaN for - and ** and a wrong False for `t < 3`. The rules live in
        // pyTupleOp so the augmented forms (+=, *=) answer the same way.
        if (this.languageMode === 'micropython' && (l instanceof PyTuple || r instanceof PyTuple) && expr.op !== '==' && expr.op !== '!=') {
          return this.pyTupleOp(expr.op, l, r);
        }
        // a bool is the int 1 or 0 for every operator (True ** 3, "x" * True) except bool & | ^ bool, which stays a bool
        if (this.languageMode === 'micropython' && (typeof l === 'boolean' || typeof r === 'boolean') && !(typeof l === 'boolean' && typeof r === 'boolean' && (expr.op === '&' || expr.op === '|' || expr.op === '^'))) {
          if (typeof l === 'boolean') l = Number(l);
          if (typeof r === 'boolean') r = Number(r);
        }
        if (this.languageMode === 'micropython' && expr.op === '+' && (l instanceof CChar || typeof l === 'string') && (r instanceof CChar || typeof r === 'string')) return String(l).length + String(r).length > MAX_PY_LIST ? this.libcFail('str concat', `the text would be longer than ${MAX_PY_LIST} characters, which the simulator does not hold; an empty string was returned`, '') : String(l) + String(r); // a one-character str is a char here, but + joins text in Python
        if (this.languageMode === 'micropython' && expr.op === '*' && (((l instanceof CChar || typeof l === 'string') && typeof r === 'number') || (typeof l === 'number' && (r instanceof CChar || typeof r === 'string')))) {
          const txt = String(typeof l === 'number' ? r : l); const n = Math.max(0, Math.trunc(Number(typeof l === 'number' ? l : r)));
          if (!Number.isFinite(n) || n * txt.length > MAX_PY_LIST) return this.libcFail('str repeat', `the text would be longer than ${MAX_PY_LIST} characters, which the simulator does not hold; an empty string was returned`, '');
          return txt.repeat(n);
        }
        if (this.languageMode === 'micropython' && (isPyList(l) || isPyList(r)) && !['&&', '||'].includes(expr.op)) return this.listOp(expr.op, l, r);
        if (this.languageMode === 'micropython' && ['+', '-', '*', '/', '%', '@', '$', '<<', '>>'].includes(expr.op)) {
          const pr = this.pyArith(expr.op, l, r);
          // a float operand (written as a float) makes // and % give a float: a whole-number result would print without the .0 MicroPython shows
          if (pr && (expr.op === '@' || expr.op === '%') && typeof pr.v === 'number' && Number.isInteger(pr.v) && (this.isFloatExpr(expr.left, scope) || this.isFloatExpr(expr.right, scope))) this.libcFail('float-print', `a float result of ${expr.op === '@' ? '//' : '%'} that is a whole number is shown without the ".0" MicroPython prints`, 0);
          if (pr) return pr.v;
        }
        if (expr.op === '+' || expr.op === '-') {
          // a C string used as a pointer (literal, const char* variable, c_str()): pointer arithmetic, not String concatenation
          if (typeof l === 'string' && typeof r === 'number' && this.isStrPtrNode(expr.left, scope)) l = new CPtr(strToCharArray(l), 0);
          else if (expr.op === '+' && typeof r === 'string' && typeof l === 'number' && this.isStrPtrNode(expr.right, scope)) r = new CPtr(strToCharArray(r), 0);
          else if (expr.op === '-' && l instanceof CPtr && typeof r === 'string' && (l.arr as any).__src === r) return l.off;
          const pa = ptrArith(expr.op, l, r);
          if (pa !== undefined) return pa;
        }
        if (['<', '<=', '>', '>=', '==', '!='].includes(expr.op) && ((l instanceof CPtr && typeof r === 'string' && (l.arr as any).__src === r) || (r instanceof CPtr && typeof l === 'string' && (r.arr as any).__src === l))) {
          l = l instanceof CPtr ? l.off : 0; r = r instanceof CPtr ? r.off : 0; // p == s where p walks the string s
        }
        if (['<', '<=', '>', '>=', '==', '!='].includes(expr.op) && (l instanceof CPtr || r instanceof CPtr) && (l instanceof CPtr || Array.isArray(l)) && (r instanceof CPtr || Array.isArray(r))) {
          // compare pointers by element offset (same array)
          l = l instanceof CPtr ? l.off : 0; r = r instanceof CPtr ? r.off : 0;
        }
        switch (expr.op) {
          case '+':
            return typeof l === 'string' || typeof r === 'string'
              ? strPiece(typeof l === 'number' && this.isFloatExpr(expr.left, scope) ? new CFloat(l) : l) + strPiece(typeof r === 'number' && this.isFloatExpr(expr.right, scope) ? new CFloat(r) : r) : this.wrapExpr(expr, Number(l) + Number(r), scope);
          case '==': case '!=': {
            // a char compares by code with a number, a char or a one-char string
            const eq = this.languageMode === 'micropython' && ((typeof l === 'string' && typeof r === 'number') || (typeof l === 'number' && typeof r === 'string')) ? false : charEq(l, r); // Python: text is never equal to a number
            return this.pyb((expr.op === '==') === eq);
          }
          case '-': return this.wrapExpr(expr, Number(l) - Number(r), scope);
          case '*': return this.wrapExpr(expr, Number(l) * Number(r), scope);
          case '/': {
            if (Number(r) === 0) {
              if (this.zeroDivIsInt(expr, l, scope)) return this.intDivByZero();
              return Number(l) / Number(r); // float: inf or nan
            }
            const q = Number(l) / Number(r);
            return this.isIntExpr(expr.left, scope) && this.isIntExpr(expr.right, scope) ? Math.trunc(q) : q;
          }
          case '%': return Number(r) === 0 ? this.intDivByZero() : Number(l) % Number(r);
          case '&': case '|': case '^': {
            if (l instanceof PyBytes || r instanceof PyBytes) return this.pyBytesOp(expr.op);
            if (typeof l === 'boolean' && typeof r === 'boolean') return expr.op === '&' ? l && r : expr.op === '|' ? l || r : l !== r; // bool op bool is a bool in Python
            return expr.op === '&' ? Number(l) & Number(r) : expr.op === '|' ? Number(l) | Number(r) : Number(l) ^ Number(r);
          }
          case '<<': return this.shiftOp('<<', l, r, expr.left, expr, scope);
          case '>>': return this.shiftOp('>>', l, r, expr.left, expr, scope);
          case '<': return this.pyOrder('<', l, r);
          case '<=': return this.pyOrder('<=', l, r);
          case '>': return this.pyOrder('>', l, r);
          case '>=': return this.pyOrder('>=', l, r);
          default: return 0;
        }
      }
      case 'assign': {
        const rVal = expr.op === '=' ? cloneStruct(this.evalExpr(expr.value, scope)) : this.evalExpr(expr.value, scope);
        const applyOp = (cur: unknown, val: unknown, fr: boolean): any => { if (this.languageMode === 'micropython' && expr.op !== '=') {
          if (typeof cur === 'boolean' && typeof val === 'boolean' && (expr.op === '&=' || expr.op === '|=' || expr.op === '^=')) return expr.op === '&=' ? cur && val : expr.op === '|=' ? cur || val : cur !== val; // bool op= bool stays a bool
          if (typeof cur === 'boolean') cur = Number(cur);
          if (typeof val === 'boolean') val = Number(val);
          const pa = this.pyAug(expr.op, cur, val); if (pa) return pa.v; } return applyOp0(cur, val, fr); };
        const applyOp0 = (cur: unknown, val: unknown, fr: boolean): any => (expr.op === '<<=' || expr.op === '>>=' ? this.shiftOp(expr.op === '<<=' ? '<<' : '>>', cur, val, expr.target, { kind: 'bin', op: expr.op.slice(0, 2), left: expr.target, right: expr.value } as ExprNode, scope) : applyAssignOp(expr.op, cur, val, fr));
        const floatRhs = expr.op === '+=' && typeof rVal === 'number' && this.isFloatExpr(expr.value, scope); // only a String target turns this into text ("1.00")
        if (expr.target.kind === 'id') {
          const pr = this.languageMode === 'micropython' && expr.op !== '=' && scope instanceof Scope ? scope.root() : undefined;
          if (pr?.pyGlobals && !scope.has(expr.target.name) && !pr.pyGlobals.has(expr.target.name) && this.globalScope.has(expr.target.name)) {
            this.libcFail('UnboundLocalError', `${expr.target.name} is changed with ${expr.op} inside a def that has no "global ${expr.target.name}"; MicroPython raises UnboundLocalError here, and the simulator started a local from the module value`, 0);
          }
          // a plain `n = v` reads n only to learn its old value, which python does not do, so only an update form reports
          const cur = expr.op === '=' ? this.lookupVar(expr.target.name, scope) : this.updateTargetRead(expr.target.name, scope);
          if ((expr.op === '/=' || expr.op === '%=') && Number(rVal) === 0) {
            const isF = expr.op === '/=' && (this.isFloatExpr(expr.target, scope) || this.isFloatExpr(expr.value, scope));
            return this.assignVar(expr.target.name, isF ? Number(cur) / 0 : (this.intDivByZero(), cur), scope);
          }
          if ((expr.op === '+=' || expr.op === '-=') && typeof cur === 'string' && typeof rVal === 'number' && this.isStrPtrNode(expr.target, scope)) {
            return this.assignVar(expr.target.name, ptrArith(expr.op[0], new CPtr(strToCharArray(cur), 0), rVal), scope);
          }
          if ((expr.op === '+=' || expr.op === '-=') && (cur instanceof CPtr || (Array.isArray(cur) && !(this.languageMode === 'micropython' && isPyList(cur)))) && typeof rVal === 'number') {
            return this.assignVar(expr.target.name, ptrArith(expr.op[0], cur, rVal), scope); // p += n moves the pointer
          }
          const next = applyOp(cur, rVal, floatRhs);
          if (this.languageMode === 'micropython') { if (typeof next === 'number' && this.isFloatArg(expr.value, scope)) this.mpyFloatNames.add(expr.target.name); else this.mpyFloatNames.delete(expr.target.name); }
          return this.assignVar(expr.target.name, next, scope);
        }
        if (expr.target.kind === 'unary' && expr.target.op === '*') {
          // write through a pointer: *p = v, *p += v, (*p)++ (the pointer is a &x reference or an array)
          const pv = this.evalExpr(expr.target.arg, scope);
          if (pv && typeof pv === 'object' && (pv as any).__ref) {
            const nv = applyOp((pv as any).get(), rVal, floatRhs);
            (pv as any).set(nv);
            return (pv as any).get();
          }
          const parr: any[] | undefined = pv instanceof CPtr ? pv.arr : Array.isArray(pv) ? pv : undefined;
          const poff = pv instanceof CPtr ? pv.off : 0;
          if (parr && poff >= 0 && poff < parr.length && !Array.isArray(parr[poff])) {
            const nv = applyOp(parr[poff] ?? 0, rVal, floatRhs);
            parr[poff] = (parr as any).__chr ? this.ck('c', nv) : (parr as any).__esz !== undefined ? this.ck((parr as any).__float ? 'f' : ((parr as any).__wk ?? 'i'), nv) : nv;
            return parr[poff];
          }
          if (parr) return this.libcFail('write through a pointer', 'the pointer is outside its array (or points at a row of a 2D array); the write was dropped', rVal);
          return this.libcFail('write through a pointer', 'the pointer target is not a variable reference or an array start ; the write was dropped', rVal);
        }
        if (expr.target.kind === 'member') {
          const obj = this.evalExpr(expr.target.obj, scope);
          if (isPyList(obj)) return this.libcFail('list attribute', `writing the attribute ${JSON.stringify(expr.target.prop)} of a list is not modelled (MicroPython lists have no writable attributes); nothing was changed`, rVal);
          if (obj && typeof obj === 'object' && hostDenied(obj, expr.target.prop)) return this.libcFail('object attribute', `writing the attribute ${JSON.stringify(expr.target.prop)} is not allowed (it is not a field the simulator models); nothing was changed`, rVal);
          if (obj && typeof obj === 'object') {
            let nv = applyOp((obj as any).__pyCls !== undefined || (obj as any).__pyClassName !== undefined ? this.pyAttrGet(obj, expr.target.prop, expr.op !== '=') : obj[expr.target.prop] ?? 0, rVal, floatRhs);
            const mk = (obj as any).__kd?.[expr.target.prop] as ValKind | undefined;
            if (mk && (typeof nv === 'number' || nv instanceof CChar)) nv = this.ck(mk, nv);
            obj[expr.target.prop] = nv;
            return obj[expr.target.prop];
          }
        }
        if (expr.target.kind === 'index') {
          let arr = this.evalExpr(expr.target.obj, scope);
          // the operand is kept beside the coercion here too: a list write with a text index used to be read as its character
          // code (an in-range, plausible write) and a float index was dropped with no notice at all
          const rawIdx = this.evalExpr(expr.target.idx, scope);
          let idx = Number(rawIdx);
          // bytes is immutable in python, so a write into it is a TypeError; it used to be a silent no-op
          if (arr instanceof PyBytes) return this.libcFail('bytes index write', 'a bytes value cannot be changed (bytes is immutable, so MicroPython raises TypeError); the write was dropped', rVal);
          if (arr instanceof PyTuple) return this.pyErr('TypeError', "'tuple' object does not support item assignment");
          if (arr instanceof CPtr) { idx += arr.off; arr = arr.arr; }
          if (arr && typeof arr === 'object' && (arr as any).__eeprom) {
            const nv = applyOp(this.eepromRead(idx), rVal, floatRhs);
            this.eepromWrite(idx, Number(nv));
            return this.eepromRead(idx);
          }
          // a text is immutable in python, so a character write into it is a TypeError; in C mode the same write is a String
          // buffer write (WString::operator[]), which is what the branch below models. Without this the write landed in the
          // text and print(s) showed a changed string where python3 and MicroPython raise.
          if (this.languageMode === 'micropython' && (typeof arr === 'string' || arr instanceof CChar)) return this.pyErr('TypeError', "'str' object does not support item assignment");
          if (typeof arr === 'string') {
            // String::operator[] returns a char& into the buffer (arduino WString.cpp: out of range returns a dummy char, so the write is lost)
            const bn = expr.target.obj;
            if (bn.kind !== 'id' || this.isStrPtrNode(bn, scope)) return this.libcFail('String index write', 'a character write into a string literal, a char pointer or a String held in an array or struct is not modelled; the write was dropped', rVal);
            if (!Number.isInteger(idx) || idx < 0 || idx >= arr.length) return this.libcFail('String index write', 'the index is outside the String, so the write is lost (Arduino hands back a dummy char there); the write was dropped', rVal);
            const nv = applyOp(mkChar(arr.charCodeAt(idx)), rVal, floatRhs);
            const code = (nv instanceof CChar ? nv.num() : Number(nv)) & 0xff;
            this.assignVar(bn.name, arr.slice(0, idx) + String.fromCharCode(code) + arr.slice(idx + 1), scope);
            return mkChar(code);
          }
          // the same operand-kind rule as a read: python3 raises TypeError for a list index that is not an int, and a bool is one
          if (isPyList(arr) && this.languageMode === 'micropython') {
            const listIdxLike = typeof rawIdx === 'boolean' || (typeof rawIdx === 'number' && Number.isInteger(rawIdx));
            if (!listIdxLike) return this.pyErr('TypeError', `list indices must be integers or slices, not ${pyValueTypeName(rawIdx)}`);
          }
          if (isPyList(arr) && Number.isInteger(idx) && idx < 0 && idx >= -arr.length) idx += arr.length;
          if (isPyList(arr) && Number.isInteger(idx) && (idx < 0 || idx >= arr.length)) return this.pyErr('IndexError', 'list assignment index out of range');
          if (Array.isArray(arr) && Number.isInteger(idx) && (idx < 0 || idx >= arr.length)) {
            return this.libcFail('array index write', 'an index outside the array is undefined behaviour in C (real hardware overwrites whatever is next to the array); the write was dropped', rVal);
          }
          if (Array.isArray(arr)) {
            const nv = applyOp(arr[idx] ?? 0, rVal, floatRhs);
            arr[idx] = (arr as any).__chr ? this.ck('c', nv) : (arr as any).__esz !== undefined ? this.ck((arr as any).__float ? 'f' : ((arr as any).__wk ?? 'i'), nv) : nv;
            return arr[idx];
          }
        }
        return rVal;
      }
      case 'ternary':
        return this.truthy(this.evalExpr(expr.cond, scope))
          ? this.evalExpr(expr.t, scope)
          : this.evalExpr(expr.f, scope);
      case 'member': {
        if (this.languageMode === 'micropython' && expr.obj.kind === 'id' && expr.obj.name === 'Pin' && !this.lookupVar('Pin', scope) && Object.prototype.hasOwnProperty.call(this.mpyPinConst(), expr.prop)) return this.mpyPinConst()[expr.prop];
        const obj = this.evalExpr(expr.obj, scope);
        if (obj && typeof obj === 'object' && ((obj as any).__pyCls !== undefined || (obj as any).__pyClassName !== undefined)) return this.pyAttrGet(obj, expr.prop, true);
        if (obj instanceof PyException) return this.libcFail('exception attribute', `reading e.${expr.prop} of an exception is not modelled (use str(e)); 0 was returned`, 0);
        // int.real, float.real, int.imag and float.imag are defined by python3 (the value itself, and 0), so they are values this
        // model can give rather than a notice. A whole-number float still prints without the ".0" python3 prints, which is the
        // int/float representation gap this runtime documents elsewhere.
        if ((typeof obj === 'number' || typeof obj === 'boolean') && (expr.prop === 'real' || expr.prop === 'imag')) return expr.prop === 'real' ? Number(obj) : 0;
        if (isPyList(obj)) return this.libcFail('list attribute', `reading the attribute ${JSON.stringify(expr.prop)} of a list is not modelled (use len(l) or a list method); 0 was returned`, 0);
        // A WLAN object's attributes are not modelled either. Before this, `print(w.status)` printed 0 with nothing on the Sim
        // bus, where the base tree at least said it was reading the attribute of a number, so a program that read an attribute
        // instead of calling it got a wrong value in silence (reviewer B, block 1 on 0b5dc5138).
        // A property the program itself set on the object is read back, not shadowed by this notice: real MicroPython raises
        // AttributeError there, so no tree was faithful, and 7 back beats 0 with a notice about Wi-Fi (reviewer B, note on 3cf0cd75b).
        if (obj && typeof obj === 'object' && (obj as any).__mpyWlan !== undefined && (obj as any)[expr.prop] === undefined)
          return this.mpyWifi(`network.WLAN(${(obj as any).__mpyWlan === 1 ? 'AP_IF' : 'STA_IF'}).${String(expr.prop)}`, 'read');
        // machine.Pin is the class, and its mode/pull constants are the values Pin() is configured with: `machine.Pin(25,
        // machine.Pin.OUT)` read OUT as 0 (IN) before this, so the pin was set up as an input in silence. The namespace hands
        // back the port's own Pin table, the same one the bare `Pin.OUT` name reads, so both spellings agree.
        if (obj && typeof obj === 'object' && (obj as any).__machine !== undefined && expr.prop === 'Pin') return mpyNativeReprSet({ __mpyPinNs: 1 }, "<class 'Pin'>");
        // machine.SPI and machine.SoftSPI are classes here now, and their firstbit constants are the values a program passes
        // as firstbit=. Only their being distinct matters to this model: anything but MSB is refused by name, so a program
        // written for LSB-first is told rather than clocked in the wrong bit order. (The numbers are MicroPython's enum;
        // this simulator reads firstbit by name, not by value.)
        if (obj && typeof obj === 'object' && (obj as any).__machine !== undefined && (expr.prop === 'SPI' || expr.prop === 'SoftSPI'))
          return mpyNativeReprSet({ __mpySpiNs: 1, __kind: expr.prop }, `<class '${expr.prop}'>`);
        if (obj && typeof obj === 'object' && (obj as any).__mpySpiNs !== undefined) {
          const fb: Record<string, number> = { MSB: 1, LSB: 0 };
          if (Object.prototype.hasOwnProperty.call(fb, String(expr.prop))) return fb[String(expr.prop)];
          return this.libcFail(`machine.${String((obj as any).__kind)}.${String(expr.prop)} read`, `reading machine.${String((obj as any).__kind)}.${String(expr.prop)} is not modelled; the ${String((obj as any).__kind)} constants this simulator models are MSB and LSB, so the read returned 0`, 0, `machine.${String((obj as any).__kind)}.${String(expr.prop)}: reading it returned 0; the simulator does not model that constant`);
        }
        if (obj && typeof obj === 'object' && (obj as any).__mpyPinNs !== undefined) {
          const pc = this.mpyPinConst();
          return Object.prototype.hasOwnProperty.call(pc, expr.prop)
            ? pc[expr.prop]
            : this.libcFail(`machine.Pin.${String(expr.prop)} read`, `reading machine.Pin.${String(expr.prop)} is not modelled; the Pin constants this simulator models are ${Object.keys(pc).join(', ')}, so the read returned 0`, 0, `machine.Pin.${String(expr.prop)}: reading it returned 0; the simulator does not model that Pin constant`);
        }
        // A member a modelled module namespace does not carry is a read this simulator cannot answer, and it used to fold to 0
        // in silence: `print(machine.freq)` printed 0 on a Pico W whose machine.freq() prints 125000000, and `print(network.WLAN)`,
        // `print(time.sleep)` and `print(esp.flash_size)` printed 0 with nothing on the Sim bus. A read is not a call, so the
        // notice names the read and the 0 it really returned and never a call the program did not make, and the callee of a
        // call never reaches this case, so it fires only when the read happens (PI-P3).
        const ns = this.mpyModuleNs(obj);
        if (ns !== undefined && (obj as any)[expr.prop] === undefined)
          return this.libcFail(`${ns}.${String(expr.prop)} read`, `reading the ${ns} member ${String(expr.prop)} is not modelled in this simulator, so the read returned 0`, 0, `${ns}.${String(expr.prop)}: reading it returned 0; the simulator does not model that member as a value`);
        if (obj && typeof obj === 'object' && hostDenied(obj, expr.prop)) return this.libcFail('object attribute', `reading the attribute ${JSON.stringify(expr.prop)} is not allowed (it is not a field the simulator models); 0 was returned`, 0);
        // The gate below is the one that decides whether this read is a notice at all (it is what keeps the modelled module
        // constants such as machine.Pin.OUT silent). Inside it, a number says which attribute of a number it could not give,
        // rather than claiming a value the simulator models perfectly well is a value it does not.
        if (this.languageMode === 'micropython' && !(obj && typeof obj === 'object' && obj[expr.prop] !== undefined) && this.pyUnmodelledAttr(expr.obj, scope)) {
          // the notice names the read as the program spelled it (os.uname, esp.flash_size), not just the last attribute
          // the whole path the program spelled (os.path.join), not the root and the last member
          const pathParts: string[] = [String(expr.prop)];
          let readRoot: any = expr.obj;
          while (readRoot && readRoot.kind === 'member') { pathParts.unshift(String(readRoot.prop)); readRoot = readRoot.obj; }
          const readName = readRoot && readRoot.kind === 'id' ? `${String(readRoot.name)}.${pathParts.join('.')}` : pathParts.join('.');
          if ((typeof obj === 'number' || typeof obj === 'boolean') && typeof expr.prop === 'string') return this.libcFail('number attribute', `reading the attribute ${JSON.stringify(expr.prop)} of a number is not modelled; 0 was returned`, 0, `${readName}: reading it returned 0; the simulator does not model that attribute`);
          return this.libcFail('attribute', `reading the attribute ${JSON.stringify(expr.prop.replace(/[^\w]/g, ''))} of a value or module the simulator does not model; 0 was returned`, 0, `${readName}: reading it returned 0; the simulator does not model that module or value`);
        }
        if (obj && typeof obj === 'object') return obj[expr.prop] ?? 0;
        return 0;
      }
      case 'index': {
        const obj = this.evalExpr(expr.obj, scope);
        // every other index path wants a number, but the range TypeError names the operand's own type, so the operand is kept
        // beside the coercion: range(5)[None] says NoneType and range(5)['a'] says str, where the coerced number said float.
        const rawIdx = this.evalExpr(expr.idx, scope);
        const idx = Number(rawIdx);
        if (obj instanceof PyBytes && this.languageMode === 'micropython') {
          // python indexes bytes to the byte value, not to a one-character string
          if (!Number.isInteger(idx)) return this.libcFail('bytes index', 'a bytes index must be a whole number (TypeError in MicroPython); 0 was used', 0);
          const k = idx < 0 ? obj.length + idx : idx;
          return k >= 0 && k < obj.length ? obj.byte(k) : this.pyErr('IndexError', 'index out of range');
        }
        if (typeof obj === 'string' && this.languageMode === 'micropython') {
          if (!Number.isInteger(idx)) return this.libcFail('str index', 'a text index must be a whole number (TypeError in MicroPython); 0 was used', 0);
          const k = idx < 0 ? obj.length + idx : idx;
          if (!(k >= 0 && k < obj.length)) return this.pyErr('IndexError', 'string index out of range');
          // a one-character value here keeps 8 bits, so a code unit above 0xff would be cut to its low byte and print a plausible
          // wrong character ('=' for the first half of an emoji): the read is loud instead, and python3 gives the character.
          const cu = obj.charCodeAt(k);
          if (cu > 0xff) return this.libcFail('str index', `reading a character above 0xff (index ${k} of a text that holds one) is not modelled: a character here keeps 8 bits; 0 was returned`, 0);
          return mkChar(cu);
        }
        if (typeof obj === 'string') {
          if (!(idx >= 0 && idx < obj.length)) return 0;
          const cu = obj.charCodeAt(idx);
          if (cu > 0xff) return this.libcFail('str index', `reading a character above 0xff (index ${idx} of a text that holds one) is not modelled: a character here keeps 8 bits; 0 was returned`, 0);
          return mkChar(cu);
        }
        if (obj && typeof obj === 'object' && (obj as any).__eeprom) return this.eepromRead(idx);
        // the same operand-kind rule for a list: python3 raises TypeError for an index that is not an int, and the branches
        // below returned 0 for a float index and read a text index as its character code (97 is in range, so it returned a
        // plausible wrong value rather than raising)
        if (isPyList(obj) && this.languageMode === 'micropython') {
          const listIdxLike = typeof rawIdx === 'boolean' || (typeof rawIdx === 'number' && Number.isInteger(rawIdx));
          if (!listIdxLike) return this.pyErr('TypeError', `list indices must be integers or slices, not ${pyValueTypeName(rawIdx)}`);
        }
        if (isPyList(obj) && Number.isInteger(idx) && idx < 0 && idx >= -obj.length) return obj[obj.length + idx];
        if (isPyList(obj) && Number.isInteger(idx) && (idx < 0 || idx >= obj.length)) return this.pyErr('IndexError', 'list index out of range');
        if (obj instanceof PyTuple) {
          // python indexes a tuple like a sequence, raises IndexError outside it, and a non-int index is a TypeError naming the operand
          const tupleIdxLike = typeof rawIdx === 'boolean' || (typeof rawIdx === 'number' && Number.isInteger(rawIdx));
          if (!tupleIdxLike) return this.pyErr('TypeError', `tuple indices must be integers or slices, not ${pyValueTypeName(rawIdx)}`);
          const k = idx < 0 ? idx + obj.length : idx;
          if (k < 0 || k >= obj.length) return this.pyErr('IndexError', 'tuple index out of range');
          return obj.at(k);
        }
        if (obj instanceof PyRange) {
          // python indexes a range like a sequence of its values, negative indexes from the end, and raises IndexError outside;
          // a non-integer index is a TypeError, and the fall-through below would return a quiet 0 for it
          // only an int is an index, and a bool is one: a text index is a TypeError in python3, and it must not be read as its
          // character code, which would land on a plausible in-range value instead of raising
          const intLike = typeof rawIdx === 'boolean' || (typeof rawIdx === 'number' && Number.isInteger(rawIdx));
          if (!intLike) return this.pyErr('TypeError', `range indices must be integers or slices, not ${pyValueTypeName(rawIdx)}`);
          const k = idx < 0 ? idx + obj.length : idx;
          if (k < 0 || k >= obj.length) return this.pyErr('IndexError', 'range object index out of range');
          return obj.at(k);
        }
        if (Array.isArray(obj) && (idx < 0 || idx >= obj.length) && Number.isInteger(idx)) {
          return this.libcFail('array index read', 'an index outside the array is undefined behaviour in C (real hardware reads whatever is next to the array); 0 was used', 0);
        }
        if (obj instanceof CPtr) return obj.off + idx >= 0 && obj.off + idx < obj.arr.length ? obj.arr[obj.off + idx] : this.libcFail('read through a pointer', 'the index is outside the array the pointer points into (undefined behaviour in C); 0 was used', 0);
        if (isPyList(obj) && Number.isInteger(idx)) return obj[idx]; // a None element stays None (not 0)
        return obj?.[idx] ?? 0;
      }
      case 'call':
        return this.evalCall(expr.callee, expr.args, scope);
    }
  }

  private evalCall(callee: ExprNode, argNodes: ExprNode[], scope: Map<string, any>): any {
    if (callee.kind === 'id' && callee.name === '__assert' && this.languageMode === 'micropython' && argNodes.length >= 1) {
      // assert: a failure is real only when every value in the condition was computed; one the simulator could not compute (named loudly) is not judged
      const ok = this.truthy(this.evalExpr(argNodes[0], scope));
      if (ok) return 0;
      if (this.fbGlobal || this.fbClassAttr || this.taintMark() !== this.stmtMark) return this.libcFail('assert', 'the simulator could not compute a value this assert uses, and that value may be what failed here, so the assert was not judged and the program goes on', 0);
      const m = argNodes[1] ? this.evalExpr(argNodes[1], scope) : undefined;
      throw new PyException('AssertionError', argNodes[1] ? (typeof m === 'string' ? m : m instanceof CChar ? String.fromCharCode(m.num()) : m === undefined ? 'None' : String(m)) : '');
    }
    if (callee.kind === 'id' && callee.name === 'String' && argNodes.length >= 1 && argNodes.length <= 2 && !this.functions.has('String')) {
      const sargs = argNodes.map((a) => this.evalExpr(a, scope));
      if (typeof sargs[0] === 'number' && this.isFloatExpr(argNodes[0], scope)) sargs[0] = new CFloat(sargs[0]); // String(3.0) is "3.00", not "3"
      return this.stringCtor(sargs);
    }
    if (callee.kind === 'id' && callee.name === 'sizeof' && argNodes.length === 1 && argNodes[0].kind === 'str' && argNodes[0].value.startsWith('\u0000type:')) {
      const sz = this.sizeofWords(argNodes[0].value.slice(6));
      if (sz !== undefined) return sz;
      if (argNodes[0].value.slice(6).split(/\s+/).some((x) => this.structTypes.get(x))) return this.libcFail('sizeof', 'the size of this struct is not modelled (bit-field, nested union, enum member or non-literal array size); 0 was returned', 0);
    }
    if (callee.kind === 'id' && callee.name === 'sizeof' && argNodes.length === 1 && argNodes[0].kind === 'index') {
      // sizeof(a[0]): the element (or a sub-array of a 2D array), not the value of the element
      let base: ExprNode = argNodes[0];
      let depth = 0;
      while (base.kind === 'index') { base = base.obj; depth++; }
      if (base.kind === 'id') {
        const arr = this.lookupVar(base.name, scope) as any;
        if (Array.isArray(arr) && (arr as any).__esz !== undefined) {
          let v: any = arr;
          for (let d = 0; d < depth && Array.isArray(v); d++) v = v[0];
          return Array.isArray(v) ? v.length * (arr as any).__esz : (arr as any).__esz;
        }
      }
    }
    if (callee.kind === 'id' && callee.name === '__global' && this.languageMode === 'micropython') {
      const r = scope instanceof Scope ? scope.root() : undefined;
      for (const a of argNodes) if (a.kind === 'str' && r?.pyGlobals) r.pyGlobals.add(a.value);
      return 0;
    }
    if (callee.kind === 'id' && callee.name === '__imp' && this.languageMode === 'micropython') {
      for (const a of argNodes) if (a.kind === 'str') { if (a.value === '*') this.starImport = true; else this.importedNames.add(a.value); }
      return 0;
    }
    if (callee.kind === 'id' && callee.name === '__note' && this.languageMode === 'micropython' && argNodes[0]?.kind === 'str') {
      this.fbGlobal = true;
      const at = argNodes[1]?.kind === 'num' ? (argNodes[1] as { value: number }).value : 0;
      return this.skipNotice(argNodes[0].value, at);
    }
    if (callee.kind === 'id' && callee.name === 'sizeof' && argNodes.length === 1 && argNodes[0].kind === 'id') {
      const sz = this.sizeofScalar(argNodes[0].name, scope);
      if (sz !== undefined) return sz;
    }
    if (callee.kind === 'member' && callee.obj.kind === 'id' && callee.obj.name === 'EEPROM' && (callee.prop === 'get' || callee.prop === 'put')) {
      const r = this.eepromGetPut(callee.prop, argNodes, scope);
      if (r !== undefined) return r;
    }
    if (this.languageMode === 'micropython') {
      const mp = this.mpyCall(callee, argNodes, scope);
      if (mp !== undefined) return mp.v;
    }
    const args = argNodes.map((a) => this.evalExpr(a, scope));
    const calleeName = callee.kind === 'id' ? callee.name : callee.kind === 'member' ? callee.prop : '';
    if (args.some((v) => v instanceof CPtr) && !(callee.kind === 'id' && this.overloads.has(callee.name))) {
      // a library call sees the array from the pointer's offset on: offset 0 is the array itself, otherwise a copy (reads are right,
      // writes would be lost, so a call that writes through its pointer argument is refused loudly)
      const writers = new Set(['vsnprintf', 'vsprintf', 'memset', 'memcpy', 'memmove', 'strcpy', 'strncpy', 'strcat', 'strncat', 'sprintf', 'snprintf', 'sprintf_P', 'snprintf_P', 'itoa', 'ltoa', 'utoa', 'ultoa', 'dtostrf', 'readBytes', 'readBytesUntil', 'read', 'getBytes', 'toCharArray', 'readStringUntil']);
      for (let i = 0; i < args.length; i++) {
        const v = args[i];
        if (!(v instanceof CPtr)) continue;
        if (v.off === 0) { args[i] = v.arr; continue; }
        if (v.off < 0 || v.off > v.arr.length) return this.libcFail(calleeName || 'call', 'a pointer argument points outside its array (before its start or past its end); real hardware reads whatever memory is there, so 0 was returned instead of a guess', 0);
        if (writers.has(calleeName) && (i === 0 || callee.kind === 'member')) return this.libcFail(calleeName, 'a pointer into the middle of an array (such as a + 1) is not supported as a destination here; nothing was written', 0);
        const cp: any = v.arr.slice(Math.max(0, v.off));
        for (const k of ['__esz', '__float', '__chr', '__wk']) if ((v.arr as any)[k] !== undefined) Object.defineProperty(cp, k, { value: (v.arr as any)[k], enumerable: false, configurable: true });
        args[i] = cp;
      }
    }
    if (callee.kind === 'member' && (callee.prop === 'print' || callee.prop === 'println') && argNodes.length >= 1 && typeof args[0] === 'number' && this.isFloatExpr(argNodes[0], scope)) {
      args[0] = new CFloat(args[0]);
    }

    if (callee.kind === 'id') {
      const fnName = callee.name;
      if (this.languageMode === 'micropython') { const cr = this.pyClassCall(fnName, args, argNodes, scope); if (cr !== NO_CLASS_CALL) return cr; }
      // Interrupt handlers are passed by function name
      if (fnName === 'attachInterrupt' && argNodes[1]?.kind === 'id') {
        let gpio = Number(args[0] ?? 0);
        const avrTable = this.avrIntTable();
        this.avrIntUnmodelled('attachInterrupt');
        if (avrTable) {
          // AVR attachInterrupt takes the interrupt number (digitalPinToInterrupt(pin)), not the pin
          const pin = avrTable[Math.trunc(gpio)];
          if (pin === undefined) return this.libcFail('attachInterrupt', `interrupt number ${Math.trunc(gpio)} does not exist on this board (AVR attachInterrupt takes an interrupt number, use digitalPinToInterrupt(pin) on an interrupt-capable pin); nothing was attached`, 0);
          gpio = pin;
        }
        const mode = Number(args[2] ?? 3);
        const mask = this.boardDef.family === 'avr8' ? (mode === 3 ? 1 : mode === 2 ? 2 : mode === 1 ? 3 : 0) : this.isrMask(mode);
        this.isrs.set(gpio, { fn: argNodes[1].name, mask, last: this.readGpioDigital(gpio) });
        return 0;
      }
      if (fnName === 'xTaskCreate' || fnName === 'xTaskCreatePinnedToCore') {
        // FreeRTOS: start the function that was PASSED (xTaskCreate(fn, ...) or &fn), with pvParameters bound to its first parameter.
        const n0 = argNodes[0];
        const fnArg = n0?.kind === 'id' ? n0.name : n0?.kind === 'unary' && n0.op === '&' && n0.arg.kind === 'id' ? n0.arg.name : undefined;
        if (fnArg !== undefined && !this.scopeHasVar(fnArg, scope)) { // a variable holding a function pointer is not resolved here: the builtin below says so
          const fn = this.functions.get(fnArg);
          if (!fn) {
            // Not libcFail: that wording says the code is fine on hardware, and an undefined task function would not even link.
            this.callbacks.onProtocolEvent({ bus: 'Sim', boardId: this.board.id, summary: `${fnName}(): the task function ${fnArg} is not defined in this project`, detail: 'No task was started. A C build would fail to link this call.' });
            return 0;
          }
          if (this.tasks.filter((t) => !t.finished).length >= MAX_LIVE_TASKS) {
            // Like FreeRTOS out of heap: the call fails (pdFAIL = 0) and the program can see it.
            if (!this.taskCapSaid) {
              this.taskCapSaid = true;
              this.callbacks.onProtocolEvent({ bus: 'Sim', boardId: this.board.id, summary: `${fnName}(): too many tasks, creation refused`, detail: `The simulator keeps at most ${MAX_LIVE_TASKS} live tasks (a generic-model limit; a real chip is limited by heap). The call returned 0 (pdFAIL).` });
            }
            return 0;
          }
          const local = new Scope();
          this.bindParams(fn, local, [args[3] ?? 0]);
          this.tasks.push({ name: String(args[1] ?? fnArg), stack: [{ stmts: fn.body, ip: 0, scope: local }], sleepUntilMs: this.simTimeMs, finished: false, spawned: true });
          return 1;
        }
      }
      if (fnName === 'gpio_isr_handler_add' && argNodes[1]?.kind === 'id') {
        const gpio = Number(args[0] ?? 0);
        this.isrs.set(gpio, { fn: argNodes[1].name, mask: this.isrMask(this.intrType.get(gpio) ?? 0), last: this.readGpioDigital(gpio) });
        return 0;
      }
      // bitSet / bitClear / bitWrite change their first argument (an Arduino macro on an lvalue)
      if ((fnName === 'bitSet' || fnName === 'bitClear' || fnName === 'bitWrite') && argNodes[0]?.kind === 'id') {
        const bit = Number(args[1] ?? 0);
        const set = fnName === 'bitSet' || (fnName === 'bitWrite' && Boolean(args[2]));
        const cur = Number(args[0] ?? 0);
        this.assignVar(argNodes[0].name, set ? cur | (1 << bit) : cur & ~(1 << bit), scope);
        return 0;
      }
      if (fnName === '__padarr') {
        const arr = args[0];
        const want = Math.trunc(Number(args[1]));
        if (Array.isArray(arr) && Number.isFinite(want) && want > arr.length && want <= 1 << 16) { while (arr.length < want) arr.push(0); }
        return arr;
      }
      if (fnName === '__cast') {
        const tn = String(args[0]);
        const src = args[1] instanceof CPtr ? args[1].arr : args[1];
        if (tn.includes('*') && Array.isArray(src) && (src as any).__esz !== undefined) {
          // a pointer cast that changes how the bytes are read (uint8_t buffer read as uint32_t, int as float) is not modelled
          const tw = tn.split(' ').filter((w) => w && !['const', 'volatile', '*', '&'].includes(w));
          const isF = tw.some((w) => w === 'float' || w === 'double');
          const longs = tw.filter((w) => w === 'long').length;
          const tsz = tw.some((w) => ['char', 'int8_t', 'uint8_t', 'byte', 'bool', 'boolean'].includes(w)) ? 1
            : tw.some((w) => ['short', 'int16_t', 'uint16_t'].includes(w)) ? 2
            : tw.includes('double') ? (this.boardDef.family === 'avr8' ? 4 : 8)
            : tw.some((w) => ['int64_t', 'uint64_t'].includes(w)) || longs >= 2 ? 8
            : tw.some((w) => ['float', 'int32_t', 'uint32_t', 'size_t'].includes(w)) || longs === 1 ? (tw.includes('size_t') && this.boardDef.family === 'avr8' ? 2 : 4)
            : tw.some((w) => w === 'int' || w === 'unsigned' || w === 'signed') ? this.intBits / 8 : undefined;
          if (tsz !== undefined && (tsz !== (src as any).__esz || isF !== !!(src as any).__float)) {
            this.libcFail('pointer cast', 'casting a pointer to a different element type or width (for example a uint8_t buffer read as uint32_t) is not modelled, so the value read through it is wrong; use memcpy into a variable of the target type, or shifts', 0);
          }
        }
        return castValue(tn, args[1] instanceof CPtr && args[1].off === 0 ? args[1].arr : args[1], this.intBits);
      }
      if (fnName === '__strbuf') {
        const n = Math.max(0, Math.min(1 << 20, Math.trunc(Number(args[1] ?? 0)) || 0));
        const t = String(args[0] ?? '');
        return Array.from({ length: n }, (_, i) => (i < t.length && i < n - 1 ? mkChar(t.charCodeAt(i)) : 0));
      }
      if (fnName === '__tag') {
        if (Array.isArray(args[0])) {
          const tagDeep = (arr: any[]): void => {
            Object.defineProperty(arr, '__esz', { value: Number(args[5]) === 1 ? (this.boardDef.family === 'avr8' ? 2 : 4) : args[4] === 'int' || args[4] === 'uint' ? this.intBits / 8 : this.boardDef.family === 'avr8' && Number(args[1]) === 8 && Number(args[2]) === 1 ? 4 : Number(args[1]) || 4, enumerable: false, configurable: true });
            if (Number(args[5]) === 1) Object.defineProperty(arr, '__ptrtbl', { value: true, enumerable: false, configurable: true });
            Object.defineProperty(arr, '__float', { value: Number(args[2]) === 1, enumerable: false, configurable: true });
            Object.defineProperty(arr, '__chr', { value: Number(args[3]) === 1, enumerable: false, configurable: true });
            if (args[4]) Object.defineProperty(arr, '__wk', { value: String(args[4]), enumerable: false, configurable: true });
            for (let i = 0; i < arr.length; i++) {
              if (Array.isArray(arr[i])) { if (Number(args[5]) !== 1) tagDeep(arr[i]); } // a pointer table's elements are other arrays, not sub-rows
              else if (Number(args[3]) !== 1 && arr[i] instanceof CChar) arr[i] = arr[i].num();
              // initialiser values take the element type: uint8_t a[2] = {300} stores 44, int a[1] = {3.7} stores 3
              // plain char array (no width kind): numbers become chars so the value is signed on AVR
              if (typeof arr[i] === 'number' && !args[4] && Number(args[3]) === 1) arr[i] = mkChar(arr[i] as number);
              if (typeof arr[i] === 'number' && args[4] && Number(args[2]) !== 1 && Number(args[3]) !== 1) arr[i] = this.ck(String(args[4]) as ValKind, arr[i]);
            }
          };
          tagDeep(args[0]);
        }
        return args[0];
      }
      if (fnName === '__structarr') {
        // P a[N]: N independent zeroed structs
        const n = Math.max(0, Math.min(1 << 16, Math.trunc(Number(args[0])) || 0));
        return Array.from({ length: n }, () => cloneStruct(args[1]));
      }
      if (fnName === '__newarr') {
        // int m[R][C]: nested arrays, total elements capped so a bad size cannot hang the UI.
        const dimsN = args.map((x) => Math.max(0, Math.trunc(Number(x)) || 0));
        let budget = 1 << 20;
        const mk = (level: number): any => {
          const n = Math.min(dimsN[level] ?? 0, budget);
          if (level === dimsN.length - 1) { budget -= n; return new Array(n).fill(0); }
          return Array.from({ length: n }, () => mk(level + 1));
        };
        return mk(0);
      }
      if (fnName === '__struct') {
        const obj: Record<string, any> = {};
        for (let i = 0; i + 1 < args.length; i += 2) {
          if (args[i] === '\u0000lay') {
            Object.defineProperty(obj, '__lay', { value: Number(args[i + 1]), enumerable: false });
          } else if (args[i] === '\u0000kd') {
            const kd: Record<string, string> = {};
            for (const part of String(args[i + 1]).split(',')) { const [k, t] = part.split(':'); if (k) kd[k] = t; }
            Object.defineProperty(obj, '__kd', { value: kd, enumerable: false });
          } else if (args[i] === '\u0000ty') {
            // declared member types ("a:i,b:f"): lets a/b divide as ints
            const ty: Record<string, string> = {};
            for (const part of String(args[i + 1]).split(',')) { const [k, t] = part.split(':'); if (k) ty[k] = t; }
            Object.defineProperty(obj, '__ty', { value: ty, enumerable: false });
          } else obj[String(args[i])] = args[i + 1];
        }
        Object.defineProperty(obj, '__isStruct', { value: true, enumerable: false });
        // initialiser values take the declared member type (truncate / wrap); chars and floats keep their value
        const kdm = (obj as any).__kd as Record<string, ValKind> | undefined;
        if (kdm) for (const k of Object.keys(kdm)) if (kdm[k] !== 'c' && kdm[k] !== 'f' && (typeof obj[k] === 'number' || obj[k] instanceof CChar)) obj[k] = this.ck(kdm[k], obj[k]);
        return obj;
      }
      if (fnName === 'map' && argNodes.length === 5) {
        // Arduino's map() takes and returns long: float arguments are truncated first, then the arithmetic is integer with truncating division.
        const [x, inMin, inMax, outMin, outMax] = args.map((a) => (a instanceof CChar ? a.num() : Math.trunc(Number(a))));
        return inMax === inMin ? outMin : Math.trunc(((x - inMin) * (outMax - outMin)) / (inMax - inMin)) + outMin;
      }
      if (fnName === 'va_start' || fnName === 'va_end' || fnName === 'va_copy' || fnName === 'va_arg') {
        const apNode = argNodes[0];
        if (fnName === 'va_start') {
          const items = this.lookupVar('\u0000va', scope);
          if (apNode?.kind !== 'id' || !Array.isArray(items)) return this.libcFail('va_start', 'used outside a function declared with "..."; 0 was returned', 0);
          this.assignVar(apNode.name, new VaState(items.slice()), scope);
          return 0;
        }
        if (fnName === 'va_end') return 0;
        if (fnName === 'va_copy') {
          const src = args[1];
          if (apNode?.kind !== 'id' || !(src instanceof VaState)) return this.libcFail('va_copy', 'the source is not a va_list started with va_start', 0);
          this.assignVar(apNode.name, new VaState(src.items.slice(), src.i), scope);
          return 0;
        }
        const ap = args[0];
        if (!(ap instanceof VaState)) return this.libcFail('va_arg', 'the va_list was not started with va_start', 0);
        if (ap.i >= ap.items.length) return this.libcFail('va_arg', 'more arguments were read than the caller passed (undefined behaviour in C); 0 was returned', 0);
        const raw = ap.items[ap.i++];
        const ty = String(args[1]).slice(6);
        if (ty.includes('*')) return raw;
        return castValue(ty, raw, this.intBits);
      }
      const res = this.invokeBuiltin(fnName, this.languageMode === 'micropython' && !BOOL_KEEPING.has(fnName) ? args.map((a) => (typeof a === 'boolean' ? Number(a) : a)) : args, argNodes, scope); // a bool is 1 or 0 for every builtin except these, which store or show it
      if (res !== undefined) return res;

      // User-defined synchronous call (for helper functions without yields)
      const picked = this.pickOverload(fnName, argNodes, args, scope);
      const userFn = picked?.fn;
      if (userFn) {
        const local = new Scope();
        if (this.languageMode === 'micropython') local.pyGlobals = new Set();
        this.bindParams(userFn, local, picked!.args);
        // reference parameters alias the caller's storage slot: subscripts are fixed now, so a[i] stays a[old i] and two references to one element are one slot
        userFn.pref?.forEach((isRef, i) => {
          const node = argNodes[i] ?? userFn.defaults?.[i]; // a defaulted reference binds its default (int &x = g) in the global scope
          if (!isRef || !node) return;
          const sc = i < argNodes.length ? scope : this.globalScope;
          const hold = new Scope(sc as Scope);
          const t = this.resolveRefTarget(node, sc, hold);
          if (!t) return; // not a variable (undefined) or a side-effecting subscript (null, noticed): the parameter stays a copy
          const tmp = new Scope(hold);
          local.bindRef(userFn.params[i], () => this.evalExpr(t, hold), (nv) => {
            tmp.declare('\u0000refv', nv);
            this.evalExpr({ kind: 'assign', op: '=', target: t, value: { kind: 'id', name: '\u0000refv' } } as ExprNode, tmp);
          });
        });
        try {
          for (const st of userFn.body) {
            this.execSyncStmt(st, local);
          }
        } catch (sig) {
          if (sig instanceof ReturnSignal) return cloneStruct(this.ck(userFn.retTy, sig.value));
          if (sig instanceof YieldSleepSignal) this.libcFail('time.sleep', 'a function that sleeps cannot pause the program when it is called from inside an expression: the rest of that function was skipped and its value is None (call it as its own statement instead)', 0);
          if (sig instanceof Error || sig instanceof PyException) throw sig; // a real failure (stack overflow, bad access) must reach the task and be reported
        }
        return this.languageMode === 'micropython' ? undefined : 0; // a Python function that falls off its end returns None
      }
      // MicroPython: a call of a name nothing bound fails at the name, not at the call. The notice says which of the two it is,
      // because "the call is not modelled" points at a missing simulator feature while "nothing assigned this name" points at the
      // program. A builtin, an imported name or a defined function keeps the unmodelled-call notice: those names are bound.
      if (this.languageMode === 'micropython' && this.pyUnboundName(fnName, scope)) {
        this.undefinedNameRead(fnName);
        return 0;
      }
      this.reportUnsupported(fnName);
      return 0;
    }

    if (callee.kind === 'member') {
      // Adafruit_NeoPixel::ColorHSV(...) and ::gamma32(...) are static in the library: they need no strip, so no pixel state is touched
      const staticNeo = callee.obj.kind === 'id' && callee.obj.name === 'Adafruit_NeoPixel' && (callee.prop === 'ColorHSV' || callee.prop === 'gamma32');
      const obj = staticNeo ? { __neopixel: true, count: 0 } : this.evalExpr(callee.obj, scope);
      const method = callee.prop;
      return this.invokeMethod(obj, callee.obj, method, args, scope, argNodes);
    }
    return this.libcFail('call', 'calling the value of an expression (for example a lambda written in parentheses) is not modelled; 0 was returned', 0);
  }

  private execSyncStmt(stmt: StmtNode, scope: Map<string, any>): void {
    this.stmtMark = this.taintMark();
    switch (stmt.kind) {
      case 'block': {
        const child = new Scope(scope as Scope);
        for (const s of stmt.body) this.execSyncStmt(s, child);
        return;
      }
      case 'var': {
        const m0 = this.taintMark();
        this.execVarDecl(stmt, scope);
        this.taintVar(stmt, m0);
        return;
      }
      case 'expr':
        this.evalExpr(stmt.expr, scope);
        return;
      case 'if':
        { const mc = this.taintMark(); const cv = this.truthy(this.evalExpr(stmt.cond, scope)); this.condTaint(mc, stmt.thenBranch, stmt.elseBranch);
          if (cv) this.execSyncStmt(stmt.thenBranch, scope); else if (stmt.elseBranch) this.execSyncStmt(stmt.elseBranch, scope); }
        return;
      case 'switch': {
        const sw = new Scope(scope as Scope);
        try {
          for (const st of this.switchStmts(stmt, sw)) this.execSyncStmt(st, sw);
        } catch (sig) {
          if (!(sig instanceof BreakSignal)) throw sig;
        }
        return;
      }
      case 'try':
        this.syncTry(stmt, scope);
        return;
      case 'raise':
        this.raiseStmt(stmt, scope);
        return;
      case 'return':
        throw new ReturnSignal(stmt.value ? this.evalExpr(stmt.value, scope) : undefined);
      case 'break':
        throw new BreakSignal();
      case 'continue':
        throw new ContinueSignal();
      case 'while':
      case 'doWhile':
      case 'for': {
        // Helper functions called from expressions run to completion: loops iterate here (bounded so a bad loop cannot hang the UI).
        const loopScope = new Scope(scope as Scope);
        if (stmt.kind === 'for' && stmt.init) this.execSyncStmt(stmt.init, loopScope);
        const cond = () => { if (!stmt.cond) return true; const mc = this.stmtMark = this.taintMark(); const cv = this.truthy(this.evalExpr(stmt.cond, loopScope)); this.condTaint(mc, stmt.body, stmt.kind === 'for' ? stmt.post : undefined); return cv; };
        let guard = 0;
        let first = stmt.kind === 'doWhile';
        while ((first || cond()) && guard++ < 2_000_000) {
          first = false;
          try {
            this.execSyncStmt(stmt.body, loopScope);
          } catch (sig) {
            if (sig instanceof BreakSignal) break;
            if (!(sig instanceof ContinueSignal)) throw sig;
          }
          if (stmt.kind === 'for' && stmt.post) this.evalExpr(stmt.post, loopScope);
        }
        return;
      }
      default:
        return;
    }
  }

  /** Python list methods. Anything else is named, not silently ignored. */
  /** A MicroPython list is false when it is empty (a JS array is always truthy). */
  /** A truth value: a real bool in MicroPython (prints True/False, still counts as 1 and 0), the number 1 or 0 in C. */
  private pyb(b: boolean): boolean | number {
    return this.languageMode === 'micropython' ? b : b ? 1 : 0;
  }
  private truthy(v: unknown): boolean {
    if (this.languageMode === 'micropython' && v instanceof PyBytes) return v.length > 0;
    if (this.languageMode === 'micropython' && isPyList(v)) return v.length > 0;
    if (this.languageMode === 'micropython' && v instanceof PyRange) return v.length > 0;
    if (this.languageMode === 'micropython' && v instanceof PyTuple) return v.length > 0;
    return Boolean(v);
  }
  private listOp(op: string, l: any, r: any): any {
    const lL = isPyList(l), rL = isPyList(r);
    if (op === '+') {
      if (lL && rL) { if (l.length + r.length > MAX_PY_LIST) return this.listFull('+', mkList([])); return mkList([...l, ...r]); }
      return this.libcFail('list +', 'a list can only be added to a list (TypeError in MicroPython); 0 was used', 0);
    }
    if (op === '*') {
      if (lL === rL) return this.libcFail('list repeat', 'multiplying a list by a list is a TypeError in MicroPython; an empty list was returned', mkList([]));
      return this.repeatList((lL ? l : r) as any[], Number(lL ? r : l));
    }
    if (op === '==' || op === '!=') {
      const same0 = lL && rL ? this.listEq(l, r, 0, [], { n: 0 }) : false;
      if (same0 === null) return this.libcFail('list ' + op, 'the lists are nested too deeply, shared too widely or refer to themselves, so they were not compared (MicroPython raises RecursionError); 0 was returned', 0);
      const same = same0;
      return this.pyb((op === '==') === same);
    }
    return this.libcFail('list ' + op, `the operator ${op} on a list is not modelled; 0 was used`, 0);
  }
  /** A bitwise or unary operator on a bytes value: python raises TypeError, and without this the operand went through Number() and
   * gave a quiet 0, NaN or -1. */
  private pyBytesOp(op: string): any {
    return this.libcFail('TypeError', `the operator ${op} cannot be used on a bytes value (TypeError in MicroPython); 0 was used`, 0);
  }
  /** Ordering where python differs from a JavaScript comparison: two bytes values compare by byte, and bytes against text is a
   * TypeError in MicroPython rather than a quiet False. Every other shape keeps the ordinary comparison. */
  private pyOrder(op: string, l: any, r: any): any {
    const plain = (a: any, b: any): boolean => (op === '<' ? a < b : op === '<=' ? a <= b : op === '>' ? a > b : a >= b);
    const bl = l instanceof PyBytes, br = r instanceof PyBytes;
    if (bl && br) return this.pyb(plain((l as PyBytes).data, (r as PyBytes).data));
    if (bl || br) return this.pyb(this.libcFail('TypeError', `a bytes value and text cannot be compared with ${op} (TypeError in MicroPython); False was used`, false));
    return this.pyb(plain(l, r));
  }
  /** src * n: an empty source gives an empty list at once; the count is checked on its own before any loop runs. */
  /** Python arithmetic where it differs from C: true division, floor division, modulo with the divisor's sign, **, and the TypeErrors for None and for text mixed with numbers. Undefined for the ordinary path. */
  private pyArith(op: string, l: any, r: any): { v: any } | undefined {
    const res = this.pyArith0(op, l, r);
    return res;
  }
  private pyArith0(op: string, l: any, r: any): { v: any } | undefined {
    const textL = typeof l === 'string' || l instanceof CChar;
    const textR = typeof r === 'string' || r instanceof CChar;
    const opName = op === '@' ? '//' : op === '$' ? '**' : op;
    // a bytes value only concatenates with bytes and repeats by a whole count; every other mix is a TypeError in MicroPython, and
    // without this branch the bytes would fall through to Number(...) and give a quiet NaN
    const bytesL = l instanceof PyBytes, bytesR = r instanceof PyBytes;
    if ((bytesL || bytesR) && this.languageMode === 'micropython') {
      if (bytesL && bytesR && op === '+') {
        // the cap the repeat already has: without it four doublings of a 9999-byte value build 159984 bytes in one step
        const a = (l as PyBytes).data, b = (r as PyBytes).data;
        if (a.length + b.length > MAX_PY_LIST) return { v: this.libcFail('bytes concat', `the bytes would be longer than ${MAX_PY_LIST} bytes, which the simulator does not hold; an empty bytes was returned`, new PyBytes('')) };
        return { v: new PyBytes(a + b) };
      }
      if (((bytesL && typeof r === 'number') || (bytesR && typeof l === 'number')) && op === '*') {
        const src = (bytesL ? l : r) as PyBytes;
        const count = (bytesL ? r : l) as number;
        if (!Number.isInteger(count)) return { v: this.libcFail('TypeError', 'a bytes value repeats only by a whole number (TypeError in MicroPython); 0 was used', 0) };
        const total = Math.max(0, count) * src.data.length;
        if (total > MAX_PY_LIST) return { v: this.libcFail('bytes repeat', `the bytes would be longer than ${MAX_PY_LIST} bytes, which the simulator does not hold; an empty bytes was returned`, new PyBytes('')) };
        return { v: new PyBytes(src.data.repeat(Math.max(0, count))) };
      }
      if (bytesL && op === '%') return { v: this.libcFail('bytes %', 'formatting a bytes value with % is not modelled; 0 was used', 0) };
      if (bytesL && bytesR) return { v: this.libcFail('TypeError', `the operator ${opName} is not defined for two bytes values (TypeError in MicroPython); 0 was used`, 0) };
      return { v: this.libcFail('TypeError', `a bytes value cannot be combined with text or a number using ${opName} (TypeError in MicroPython); 0 was used`, 0) };
    }
    if (l === undefined || r === undefined) return { v: this.libcFail('TypeError', `the operator ${opName} cannot be used with None (TypeError in MicroPython); 0 was used`, 0) };
    if ((textL || textR) && !(textL && textR && op === '+')) return { v: this.libcFail('TypeError', `the operator ${opName} cannot be used with this mix of text and numbers (TypeError in MicroPython); 0 was used`, 0) };
    if (typeof l !== 'number' || typeof r !== 'number') return undefined;
    const zero = (): { v: any } => ({ v: this.pyErr('ZeroDivisionError', 'divide by zero') });
    const exact = (v: number): { v: any } => (Number.isInteger(l) && Number.isInteger(r) && Number.isFinite(v) && !Number.isSafeInteger(v) ? { v: this.libcFail(opName, 'the integer result is beyond 2**53, which the simulator cannot hold exactly (MicroPython keeps big integers); 0 was returned', 0) } : { v });
    const floatShown = (v: number): { v: any } => (Number.isInteger(v) ? { v: (this.notify('float-print', `a float result of ${opName} that is a whole number is shown without the ".0" MicroPython prints (the simulator keeps no int/float types); the value itself is right`), v) } : { v });
    const mixed = (v: number): { v: any } => (Number.isInteger(l) && Number.isInteger(r) ? exact(v) : floatShown(v));
    switch (op) {
      case '+': return mixed(l + r);
      case '-': return mixed(l - r);
      case '*': return mixed(l * r);
      case '/': return r === 0 ? zero() : floatShown(l / r);
      case '@': return r === 0 ? zero() : Number.isInteger(l) && Number.isInteger(r) ? { v: Math.floor(l / r) } : floatShown(Math.floor(l / r));
      case '%': {
        if (r === 0) return zero();
        let rem = l % r; // JS keeps the dividend's sign; Python keeps the divisor's, so add r only when a non-zero remainder has the other sign
        if (rem !== 0 && Number.isFinite(rem) && (rem < 0) !== (r < 0)) rem += r;
        if (rem === 0) rem = 0; // no negative zero
        return Number.isInteger(l) && Number.isInteger(r) ? { v: rem } : floatShown(rem);
      }
      case '<<': case '>>': {
        if (!Number.isInteger(l) || !Number.isInteger(r)) return { v: this.libcFail('TypeError', `the operator ${op} needs whole numbers (TypeError in MicroPython); 0 was returned`, 0) };
        if (r < 0) return { v: this.libcFail('ValueError', `a negative shift count with ${op} (ValueError in MicroPython, the program would stop); 0 was returned`, 0) };
        if (op === '>>') return { v: r > 1100 ? (l < 0 ? -1 : 0) : Math.floor(l / 2 ** r) };
        const v = l * 2 ** Math.min(r, 1100);
        return !Number.isSafeInteger(v) && l !== 0 ? { v: this.libcFail('<<', 'the integer result is beyond 2**53, which the simulator cannot hold exactly (MicroPython keeps big integers); 0 was returned', 0) } : { v: l === 0 ? 0 : v };
      }
      case '$': {
        if (r < 0 && l === 0) return zero();
        const v = Math.pow(l, r);
        if (Number.isNaN(v)) return { v: this.libcFail('**', 'the result is not a real number (MicroPython gives a complex number or raises); 0 was returned', 0) };
        if (Number.isInteger(l) && Number.isInteger(r) && r >= 0 && !Number.isSafeInteger(v)) return { v: this.libcFail('**', 'the integer result is beyond 2**53, which the simulator cannot hold exactly (MicroPython keeps big integers); 0 was returned', 0) };
        return Number.isInteger(v) && (r < 0 || !Number.isInteger(l) || !Number.isInteger(r)) ? floatShown(v) : { v };
      }
      default: return undefined;
    }
  }
  /** Augmented assignment (+=, *=, ...) when the target holds a MicroPython list or text: the same limits and loud notices on every target form. Returns the value to store, or undefined for the ordinary path. */
  /** Every operator a tuple answers, in one place: + joins two tuples, * repeats one by a whole number, ordering compares item
   * by item, and everything else is the TypeError python3 raises, with python3's own sentence for that operator. The binary
   * operator and the augmented assignment both come here, so a new shape cannot be right in one and quiet in the other. */
  private pyTupleOp(op: string, l: any, r: any): any {
    const isWhole = (x: any) => typeof x === 'boolean' || (typeof x === 'number' && Number.isInteger(x));
    if (op === '+' && l instanceof PyTuple && r instanceof PyTuple) {
      const joined = l.items.concat(r.items);
      if (joined.length > MAX_PY_LIST) return this.libcFail('tuple concat', `the tuple would be longer than ${MAX_PY_LIST} items, which the simulator does not hold; an empty tuple was returned`, new PyTuple([]));
      return new PyTuple(joined);
    }
    if (op === '*' && ((l instanceof PyTuple && isWhole(r)) || (r instanceof PyTuple && isWhole(l)))) {
      const tup = (l instanceof PyTuple ? l : r) as PyTuple;
      const n = Math.max(0, Math.trunc(Number(l instanceof PyTuple ? r : l)));
      if (!Number.isFinite(n) || tup.items.length * n > MAX_PY_LIST) return this.libcFail('tuple repeat', `the tuple would be longer than ${MAX_PY_LIST} items, which the simulator does not hold; an empty tuple was returned`, new PyTuple([]));
      const out: any[] = [];
      for (let i = 0; i < n; i++) out.push(...tup.items);
      return new PyTuple(out);
    }
    if (['<', '<=', '>', '>='].includes(op) && l instanceof PyTuple && r instanceof PyTuple) {
      const c = pyTupleCmp(l, r);
      if (c === null) return this.pyErr('TypeError', `'${op}' not supported between instances of 'tuple' and 'tuple'`);
      return this.pyb(op === '<' ? c < 0 : op === '<=' ? c <= 0 : op === '>' ? c > 0 : c >= 0);
    }
    if (op === '+' && l instanceof PyTuple) return this.pyErr('TypeError', `can only concatenate tuple (not "${pyValueTypeName(r)}") to tuple`);
    // whichever side holds the tuple, python3 names the other operand: 1.5 * t and 'x' * t are the multiply-sequence sentence too
    if (op === '*' && (l instanceof PyTuple || r instanceof PyTuple)) return this.pyErr('TypeError', `can't multiply sequence by non-int of type '${pyValueTypeName(l instanceof PyTuple || l instanceof CChar || typeof l === 'string' || l instanceof PyBytes ? r : l)}'`);
    const opName = op === '@' ? '//' : op === '$' ? '** or pow()' : op;
    return ['<', '<=', '>', '>='].includes(op)
      ? this.pyErr('TypeError', `'${op}' not supported between instances of '${pyValueTypeName(l)}' and '${pyValueTypeName(r)}'`)
      : this.pyErr('TypeError', `unsupported operand type(s) for ${opName}: '${pyValueTypeName(l)}' and '${pyValueTypeName(r)}'`);
  }
  private pyAug(op: string, cur: unknown, val: unknown): { v: any } | undefined {
    const textCur = cur instanceof CChar || typeof cur === 'string';
    const textVal = val instanceof CChar || typeof val === 'string';
    if (!isPyList(cur) && (cur === undefined || val === undefined || (typeof cur === 'number' && (textVal || val instanceof PyBytes)))) return { v: this.libcFail('TypeError', `the operator ${op} cannot be used with None or with a number and ${val instanceof PyBytes ? 'bytes' : 'text'} together (TypeError in MicroPython); the value was left unchanged`, cur) };
    if (isPyList(cur)) {
      if (op === '+=' && isPyList(val)) {
        if (cur.length + val.length > MAX_PY_LIST) return { v: this.listFull('+=', cur) };
        for (const e of val.slice()) cur.push(e);
        return { v: cur };
      }
      if (op === '*=' && typeof val === 'number') {
        if (Number.isFinite(val) && !Number.isInteger(val)) return { v: this.libcFail('TypeError', 'a list repeats only by a whole number (TypeError in MicroPython); the list was left unchanged', cur) };
        const rr = this.repeatListChecked(cur, val); if (rr) { cur.length = 0; for (const e of rr) cur.push(e); } return { v: cur };
      }
      return { v: this.libcFail('list ' + op, `the operator ${op} on a list is not modelled; the list was left unchanged`, cur) };
    }
    if (cur instanceof PyTuple || val instanceof PyTuple) {
      const tOp = op === '+=' ? '+' : op === '*=' ? '*' : op;
      return { v: this.pyTupleOp(tOp, cur, val) };
    }
    if (textCur) {
      if (op === '+=' && textVal) {
        return { v: String(cur).length + String(val).length > MAX_PY_LIST ? this.libcFail('str concat', `the text would be longer than ${MAX_PY_LIST} characters, which the simulator does not hold; the string was left unchanged`, cur) : String(cur) + String(val) };
      }
      if (op === '*=' && typeof val === 'number') {
        const n = Math.max(0, Math.trunc(val));
        if (!Number.isFinite(n) || n * String(cur).length > MAX_PY_LIST) return { v: this.libcFail('str repeat', `the text would be longer than ${MAX_PY_LIST} characters, which the simulator does not hold; the string was left unchanged`, cur) };
        return { v: String(cur).repeat(n) };
      }
      return { v: this.libcFail('text ' + op, `the operator ${op} with this operand on text is not modelled (TypeError in MicroPython); the text was left unchanged`, cur) };
    }
    // a bytes value updates the same way it combines: += with bytes, *= by a whole count, everything else a TypeError. Without this
    // branch the value falls to Number(cur) + Number(val) and a quiet NaN is stored.
    if (cur instanceof PyBytes) {
      if (op === '+=' && val instanceof PyBytes) {
        return { v: cur.data.length + val.data.length > MAX_PY_LIST ? this.libcFail('bytes concat', `the bytes would be longer than ${MAX_PY_LIST} bytes, which the simulator does not hold; the value was left unchanged`, cur) : new PyBytes(cur.data + val.data) };
      }
      if (op === '*=' && typeof val === 'number') {
        if (!Number.isInteger(val)) return { v: this.libcFail('TypeError', 'a bytes value repeats only by a whole number (TypeError in MicroPython); the value was left unchanged', cur) };
        const n = Math.max(0, val);
        if (n * cur.data.length > MAX_PY_LIST) return { v: this.libcFail('bytes repeat', `the bytes would be longer than ${MAX_PY_LIST} bytes, which the simulator does not hold; the value was left unchanged`, cur) };
        return { v: new PyBytes(cur.data.repeat(n)) };
      }
      if (op === '%=') return { v: this.libcFail('bytes %', 'formatting a bytes value with % is not modelled; the value was left unchanged', cur) };
      return { v: this.libcFail('TypeError', `the operator ${op} cannot be used on a bytes value with this operand (TypeError in MicroPython); the value was left unchanged`, cur) };
    }
    return undefined;
  }
  /** The value position (`[1] * 2.0`, `__listrep`): a list repeats only by a whole number, so a float count is refused with the
   * 0 the sentence names, as the bytes repeat refuses one, instead of being truncated into a list python3 never produces. */
  private repeatList(src: any[], n0: number): any {
    // after the inf/nan case below, which has its own sentence and its own empty list: a count that is not a length at all is not
    // the same refusal as a float count, and swapping the two orders would change what that notice promises
    if (Number.isFinite(n0) && !Number.isInteger(n0)) return this.libcFail('TypeError', 'a list repeats only by a whole number (TypeError in MicroPython); 0 was used', 0);
    return this.repeatListChecked(src, n0) ?? mkList([]);
  }
  /** src * n, or null (after a loud notice) when the count is refused; the caller decides what a refusal leaves behind. */
  private repeatListChecked(src: any[], n0: number): any[] | null {
    const refuse = (): null => { this.listFull('repeat', undefined); return null; };
    // a count that is inf or nan is not a length: no list of that length was computed, so this cannot use listFull's sentence
    if (!Number.isFinite(n0)) { this.libcFail('list repeat', 'a count that is inf or nan cannot be a repeat count, so MicroPython raises rather than producing a list; an empty list was returned', undefined); return null; }
    const n = Math.max(0, Math.trunc(n0));
    if (!src.length || n === 0) return mkList([]);
    if (n > MAX_PY_LIST || n * src.length > MAX_PY_LIST) return refuse();
    const res: any[] = [];
    for (let k = 0; k < n; k++) for (const e of src) res.push(e);
    return mkList(res);
  }
  /** Deep list equality with a depth, node and cycle budget; null means the budget ran out. */
  private listEq(a: any, b: any, depth: number, seen: Array<[any, any]>, budget: { n: number }): boolean | null {
    if (!isPyList(a) || !isPyList(b)) return charEq(a, b);
    if (seen.some(([x, y]) => x === a && y === b)) return null;
    if (depth >= 8 || ++budget.n > MAX_PY_REPR_NODES) return null;
    if (a.length !== b.length) return false;
    seen.push([a, b]);
    let res: boolean | null = true;
    for (let i = 0; i < a.length; i++) {
      const e = this.listEq(a[i], b[i], depth + 1, seen, budget);
      if (e === null) { res = null; break; }
      if (!e) { res = false; break; }
    }
    seen.pop();
    return res;
  }
  /** Only call this where a length was actually computed: the sentence names a length, so it is false on any other refusal. */
  private listFull(what: string, fallback: any): any {
    return this.libcFail('list ' + what, `the list would be longer than ${MAX_PY_LIST} items, which the simulator does not hold (a real board runs out of memory first); nothing was changed`, fallback);
  }
  /** A tuple has two methods in python3, index and count, and anything else is an AttributeError. Without this arm the call
   * fell through the object branches to a quiet 0, so t.index(2) printed 0 where python3 prints 1. */
  private invokeTuple(t: PyTuple, method: string, args: any[], argNodes?: ExprNode[], scope?: Map<string, any>): any {
    const eq = (a: any, b: any) => seqElemEq(a, b, 0);
    // count takes exactly one argument, and index takes a value plus an optional start and stop; python3 names the count in its own
    // sentence and refuses a bound that is not a whole number with the slice sentence. Both were silent and wrong before: t.index(1, 1)
    // printed 0 where python3 prints 2, and t.count(1, 2) printed 2 where python3 raises TypeError.
    if (method === 'count') {
      if (args.length !== 1) return this.pyErr('TypeError', `tuple.count() takes exactly one argument (${args.length} given)`);
      return t.items.filter((e) => eq(e, args[0])).length;
    }
    if (method === 'index') {
      if (args.length < 1) return this.pyErr('TypeError', `index expected at least 1 argument, got ${args.length}`);
      if (args.length > 3) return this.pyErr('TypeError', `index expected at most 3 arguments, got ${args.length}`);
      const floatBound = !!argNodes && !!scope && args.slice(1).some((_v: any, k: number) => !!argNodes[k + 1] && this.isFloatExpr(argNodes[k + 1], scope));
      const bound = (v: any): number | undefined => (v === undefined ? undefined : typeof v === 'boolean' ? Number(v) : typeof v === 'number' && Number.isInteger(v) ? v : undefined);
      const bs = args.slice(1).map(bound);
      if (floatBound || bs.some((v: number | undefined, k: number) => args[k + 1] !== undefined && v === undefined)) return this.pyErr('TypeError', 'slice indices must be integers or have an __index__ method');
      const n = t.items.length;
      const clamp = (v: number | undefined, dflt: number) => (v === undefined ? dflt : v < 0 ? Math.max(0, n + v) : Math.min(n, v));
      const lo = clamp(bs[0], 0);
      const hi = clamp(bs[1], n);
      for (let k = lo; k < hi; k++) if (eq(t.items[k], args[0])) return k;
      return this.pyErr('ValueError', 'tuple.index(x): x not in tuple');
    }
    return this.pyErr('AttributeError', `'tuple' object has no attribute '${method}'`);
  }
  private invokeList(l: any[], method: string, args: any[]): any {
    const nb = (v: any) => (v instanceof CChar ? v.num() : typeof v === 'boolean' ? Number(v) : v);
    // two bytes values are equal by content, so a list of bytes answers in, index, count and remove the way python does; a
    // range is equal by value too, so a list holding one answers index, count and remove instead of comparing identity
    const eq = (a: any, b: any) => (a instanceof PyBytes || b instanceof PyBytes ? a instanceof PyBytes && b instanceof PyBytes && a.data === b.data : a instanceof PyRange || b instanceof PyRange ? charEq(a, b) : nb(a) === nb(b));
    switch (method) {
      case 'append': if (l.length >= MAX_PY_LIST) return this.listFull('append', undefined); l.push(args[0]); return undefined;
      case 'extend': if (Array.isArray(args[0])) { const add = args[0].slice(); if (l.length + add.length > MAX_PY_LIST) return this.listFull('extend', undefined); for (const e of add) l.push(e); return undefined; }
        return this.libcFail('list.extend', 'extend() with a value that is not a list is not modelled; the list was not changed', undefined);
      case 'insert': { if (l.length >= MAX_PY_LIST) return this.listFull('insert', undefined); const i = Math.trunc(Number(args[0])); l.splice(i < 0 ? Math.max(0, l.length + i) : Math.min(i, l.length), 0, args[1]); return undefined; }
      case 'pop': {
        if (!l.length) return this.libcFail('list.pop', 'pop from an empty list (IndexError in MicroPython); None was returned', undefined);
        const i = args.length ? Math.trunc(Number(args[0])) : -1;
        const k = i < 0 ? l.length + i : i;
        if (!(k >= 0 && k < l.length)) return this.libcFail('list.pop', 'the index is outside the list (IndexError in MicroPython); None was returned', undefined);
        return l.splice(k, 1)[0];
      }
      case 'remove': { const k = l.findIndex((e) => eq(e, args[0])); if (k < 0) return this.libcFail('list.remove', 'the value is not in the list (ValueError in MicroPython); nothing was removed', undefined); l.splice(k, 1); return undefined; }
      case 'index': { const k = l.findIndex((e) => eq(e, args[0])); if (k < 0) return this.libcFail('list.index', 'the value is not in the list (ValueError in MicroPython); -1 was returned', -1); return k; }
      case 'count': return l.filter((e) => eq(e, args[0])).length;
      case 'clear': l.length = 0; return undefined;
      case 'reverse': l.reverse(); return undefined;
      case 'sort': if (args.length === 0 && l.every((e) => typeof e === 'number')) { l.sort((a, b) => a - b); return undefined; }
        // the arguments are not the reason in the first case: sort() took none, and it is the items the site did not sort
        return this.libcFail('list.sort', args.length === 0 ? 'sorting a list whose items are not all numbers is not modelled; the list was not changed' : 'sort() with arguments is not modelled; the list was not changed', undefined);
      default: break;
    }
    return this.libcFail(`list.${method}`, `list.${method}() is not modelled; the list was not changed`, undefined);
  }

  private invokeBuiltin(name: string, args: any[], argNodes?: ExprNode[], scope?: Map<string, any>): any {
    if (name === '__mconst' && this.languageMode === 'micropython') return args[0] === 1 ? Infinity : NaN; // math.inf and math.nan
    if (name === 'str' && this.languageMode === 'micropython' && !this.functions.has('str') && args.length <= 1) {
      const v = args[0];
      return args.length === 0 ? '' : typeof v === 'string' ? v : v instanceof CChar ? String.fromCharCode(v.num()) : v instanceof PyException ? v.msg : v === undefined ? 'None' : typeof v === 'boolean' ? (v ? 'True' : 'False') : isPyList(v) ? pyRepr(v) : v instanceof PyTuple ? v.toString() : v instanceof PyRange ? v.toString() : typeof v === 'number' ? mpyNumText(v) : v && typeof v === 'object' && mpyNativeReprOf(v) !== undefined ? mpyNativeReprOf(v) as string : v && typeof v === 'object' && (v as any).__pyCls !== undefined ? this.pyStrOf(v) : this.libcFail('str', 'str() of this value is not modelled; an empty text was returned', '');
    }
    if (Object.prototype.hasOwnProperty.call(PY_EXC_PARENT, name) && this.languageMode === 'micropython' && !this.functions.has(name)) {
      const t = (a: any): string => (typeof a === 'string' ? a : a instanceof CChar ? String.fromCharCode(a.num()) : a === undefined ? 'None' : isPyList(a) ? pyRepr(a) : String(a));
      return new PyException(name, args.length === 0 ? '' : args.length === 1 ? t(args[0]) : `(${args.map((a) => (typeof a === 'string' || a instanceof CChar ? `'${t(a)}'` : t(a))).join(', ')})`);
    }
    // PROGMEM: flash and RAM are one address space here, so the _P string functions are the plain ones and pgm_read_* is an element read
    const pgmAlias: Record<string, string> = { strlen_P: 'strlen', strcpy_P: 'strcpy', strncpy_P: 'strncpy', strcat_P: 'strcat', strncat_P: 'strncat', strcmp_P: 'strcmp', strncmp_P: 'strncmp', strcasecmp_P: 'strcasecmp', strncasecmp_P: 'strncasecmp', memcpy_P: 'memcpy', memcmp_P: 'memcmp', strstr_P: 'strstr', strchr_P: 'strchr', strrchr_P: 'strrchr', memchr_P: 'memchr' };
    if (pgmAlias[name]) name = pgmAlias[name];
    if (name === 'vsnprintf' || name === 'vsprintf') {
      const ap = args[args.length - 1];
      if (!(ap instanceof VaState)) return this.libcFail(name, 'the last argument is not a va_list started with va_start', 0);
      args = [...args.slice(0, -1), ...ap.items.slice(ap.i)];
      name = name.slice(1);
    }
    if (/^pgm_read_(byte|word|dword|float|ptr)(_near|_far)?$/.test(name)) {
      const kind = /^pgm_read_(\w+?)(?:_near|_far)?$/.exec(name)![1];
      const p = args[0];
      const arr: any[] | undefined = p instanceof CPtr ? p.arr : Array.isArray(p) ? p : undefined;
      const off = p instanceof CPtr ? p.off : 0;
      if (!arr || !(off >= 0 && off < arr.length)) return this.libcFail(name, 'the address is not an element of a PROGMEM array in the simulator (or is past its end); 0 was returned', 0);
      const num = (v: unknown): number | undefined => (v instanceof CChar ? v.num() : typeof v === 'number' ? v : undefined);
      const esz: number | undefined = (arr as any).__esz;
      const first = num(arr[off]);
      if (kind === 'ptr' || first === undefined) return arr[off]; // a table of pointers or strings: the element is the pointer
      if (kind === 'float') return new CFloat(first);
      if (kind === 'byte') return first & 0xff;
      const want = kind === 'word' ? 2 : 4;
      if (esz === undefined || esz >= want) return kind === 'word' ? first & 0xffff : first >>> 0;
      let v = 0;
      for (let i = 0, got = 0; got < want; i++, got += esz) {
        const e = num(arr[off + i]);
        if (e === undefined) return this.libcFail(name, 'the array ends before the requested width; 0 was returned', 0);
        v += (e & (esz === 1 ? 0xff : 0xffff)) * 2 ** (8 * got);
      }
      return kind === 'word' ? v & 0xffff : v >>> 0;
    }
    if (this.languageMode === 'micropython') {
      if (name === 'bool' && args.length === 1) return this.pyb(this.truthy(args[0]));
      if (name === '__list') { if (args.length > MAX_PY_LIST) return this.listFull('literal', mkList([])); return mkList(args.slice()); }
      if (name === '__tuple') { if (args.length > MAX_PY_LIST) return this.listFull('tuple literal', new PyTuple([])); return new PyTuple(args.slice()); }
      if (name === '__listrep') {
        return this.repeatList(args[0] as any[], Number(args[1]));
      }
      if (name === 'abs' && args[0] instanceof PyBytes) return this.pyBytesOp('abs');
      // abs(range(3)) is a TypeError in python3, and without this the operand went through Math.abs and printed NaN
      if (name === 'abs' && args[0] instanceof PyRange) return this.pyErr('TypeError', "bad operand type for abs(): 'range'");
      if (name === 'abs' && args[0] instanceof PyTuple) return this.pyErr('TypeError', "bad operand type for abs(): 'tuple'");
      // min and max of a bytes value are its smallest and largest byte, as python gives (min(b"ab") is 97); anything else with a bytes
      // operand is a TypeError, and without these two lines the operand went through Number() and printed NaN
      if ((name === 'max' || name === 'min') && args.length === 1 && args[0] instanceof PyBytes) {
        const d = (args[0] as PyBytes).data;
        if (!d.length) return this.libcFail(name, `${name}() of empty bytes is a ValueError in MicroPython; 0 was returned`, 0);
        let best = d.charCodeAt(0);
        for (const ch of d) { const c = ch.charCodeAt(0); if (name === 'max' ? c > best : c < best) best = c; }
        return best;
      }
      // min(range(3)) is 0 and max(range(10, 0, -2)) is 10, the ends python3 gives; an empty range is a ValueError, as python3 says
      if ((name === 'max' || name === 'min') && args.length === 1 && args[0] instanceof PyRange) {
        const g = args[0] as PyRange;
        if (!g.length) return this.pyErr('ValueError', `${name}() arg is an empty sequence`);
        return name === 'max' ? (g.step > 0 ? g.at(g.length - 1) : g.start) : (g.step > 0 ? g.start : g.at(g.length - 1));
      }
      // min(range(3), 9) and min(9, range(3)) are TypeErrors in python3, and without this the operands went through Number()
      // and printed NaN. python3 keeps the best so far and compares each next item against it, so the pair in the sentence is
      // the item and then the best: min(range(3), 9) says 'int' and 'range', min(9, range(3)) says 'range' and 'int'. min
      // compares with < and max with >, and each names its own operator.
      if ((name === 'max' || name === 'min') && args.length >= 2 && args.some((a) => a instanceof PyRange || a instanceof PyTuple)) {
        const cmp = name === 'max' ? '>' : '<';
        let best = args[0];
        for (let i = 1; i < args.length; i++) {
          const item = args[i];
          if (item instanceof PyRange || best instanceof PyRange || item instanceof PyTuple || best instanceof PyTuple) return this.pyErr('TypeError', `'${cmp}' not supported between instances of '${pyValueTypeName(item)}' and '${pyValueTypeName(best)}'`);
          if (cmp === '>' ? Number(item) > Number(best) : Number(item) < Number(best)) best = item;
        }
        return best;
      }
      if ((name === 'max' || name === 'min') && args.length === 1 && args[0] instanceof PyTuple) {
        const tItems = (args[0] as PyTuple).items;
        if (!tItems.length) return this.pyErr('ValueError', `${name}() arg is an empty sequence`);
        // the loud-or-quiet decision is made on the items as they are: a character is not a number here, so a tuple of characters
        // is loud instead of being reduced over character codes (min(tuple('ba')) printed 97 where python3 prints a)
        const tNum = (e: any) => typeof e === 'number' || typeof e === 'boolean';
        if (!tItems.every(tNum)) return this.libcFail(name, `${name}() of a tuple whose items are not all numbers is not modelled; 0 was returned`, 0);
        return tItems.reduce((a: any, b: any) => (name === 'max' ? Number(b) > Number(a) : Number(b) < Number(a)) ? b : a); // the operand itself, so a bool stays a bool
      }
      // min(b"ab", b"cd") is b'ab' in python, a value this model does not produce, so it says so rather than claiming a TypeError
      if ((name === 'max' || name === 'min') && args.some((a) => a instanceof PyBytes)) return this.libcFail(name, `${name}() over a bytes value and another operand is not modelled; 0 was returned`, 0);
      if ((name === 'max' || name === 'min') && ((args.length === 1 && isPyList(args[0])) || args.length >= 2)) {
        const items: any[] = args.length === 1 ? args[0] : args;
        if (items.length && items.some((e: any) => typeof e === 'boolean') && items.every((e: any) => typeof e === 'boolean' || typeof e === 'number')) { // Python keeps the operand itself (max(True, False) is True) and the first of equal ones
          return items.reduce((a: any, b: any) => (name === 'max' ? Number(b) > Number(a) : Number(b) < Number(a)) ? b : a);
        }
      }
      if ((name === 'max' || name === 'min') && args.length === 1 && isPyList(args[0])) {
        const l = args[0];
        if (!l.length) return this.libcFail(name, `${name}() of an empty list is a ValueError in MicroPython; 0 was returned`, 0);
        // the same rule as the tuple arm: a character item is not a number, so min(['b', 'a']) is loud instead of 97
        const lNum = (e: any) => typeof e === 'number' || typeof e === 'boolean';
        if (!l.every(lNum)) return this.libcFail(name, `${name}() of a list that is not all numbers is not modelled; 0 was returned`, 0);
        const nums = l.map((e: any) => Number(e));
        return name === 'max' ? nums.reduce((a: number, b: number) => (b > a ? b : a)) : nums.reduce((a: number, b: number) => (b < a ? b : a));
      }
      if (name === '__slice') {
        const [obj, lo, hi, stp, floaty] = args;
        if (floaty === 2) this.libcFail('slice', 'a slice bound uses a variable that was assigned a float elsewhere; if it is still a float MicroPython raises a TypeError (the program would stop), the simulator slices it as a whole number (not checked)', 0);
        if (floaty === 1) return this.libcFail('slice', 'a slice bound or step that is a float is a TypeError in MicroPython (the program would stop); an empty result was returned', isPyList(obj) ? mkList([]) : obj instanceof PyBytes ? new PyBytes('') : '');
        const isInt = (v: any): boolean => v === undefined || (typeof v === 'number' && Number.isInteger(v)); // a character or text bound is a TypeError in Python, never a char code
        const iv = (v: any): number | undefined => (v === undefined ? undefined : v);
        const isBytes = obj instanceof PyBytes;
        const src = isPyList(obj) ? obj : typeof obj === 'string' ? obj : obj instanceof CChar ? String.fromCharCode(obj.num()) : isBytes ? obj.data : undefined;
        if (src === undefined) return this.libcFail('slice', 'only a list or a text can be sliced here; an empty text was returned', '');
        if (![lo, hi, stp].every(isInt)) return this.libcFail('slice', 'slice bounds must be whole numbers (TypeError in MicroPython); an empty result was returned', typeof src === 'string' ? '' : mkList([]));
        const step = iv(stp) ?? 1;
        if (step === 0) return this.libcFail('slice', 'slice step cannot be zero (ValueError in MicroPython, the program would stop); an empty result was returned', typeof src === 'string' ? '' : mkList([]));
        // a text that holds a character above 0xffff is two UTF-16 units, so slicing it by unit can cut the pair: 'a\U0001F600b'[1:3]
        // gave the emoji alone where python3 gives the emoji and b, and [:2] gave a plus a lone high surrogate, both silently.
        // The guard is blanket, so s[:], s[0:1] and s[1:] on such a text are loud too even where the answer would have been
        // right (s[:] and s[0:1] were right before); narrowing it to the bounds that can split would be its own change. A slice
        // of a text up to 0xff is exact and stays quiet.
        if (typeof src === 'string' && !isBytes && /[\uD800-\uDFFF]/.test(src)) return this.libcFail('slice', 'a slice of a text that holds a character above 0xffff is not modelled: a slice counts UTF-16 units, so it can split the character; an empty text was returned', '');
        const { a, b } = pySliceRange(src.length, iv(lo), iv(hi), step);
        const picked: any[] = [];
        if (step > 0) { for (let k = a; k < b; k += step) picked.push(typeof src === 'string' ? src[k] : src[k]); }
        else { for (let k = a; k > b; k += step) picked.push(typeof src === 'string' ? src[k] : src[k]); }
        // a bytes slice is bytes, not text: python gives b'b' for b"ab"[1:2]
        return typeof src === 'string' ? (isBytes ? new PyBytes(picked.join('')) : picked.join('')) : mkList(picked);
      }
      if (name === '__slice_set' || name === '__slice_del') {
        const what = name === '__slice_set' ? 'slice assignment' : 'del of a slice';
        const isSet = name === '__slice_set';
        const [obj, lo, hi, stp] = isSet ? args.slice(1) : args;
        const fl = args[args.length - 1];
        if (fl === 1) return this.libcFail(what, 'a slice bound or step that is a float is a TypeError in MicroPython (the program would stop); nothing was changed', 0);
        if (fl === 2) return this.libcFail(what, 'a slice bound uses a variable that was assigned a float elsewhere, which is a TypeError in MicroPython if it is still a float; nothing was changed', 0);
        if (!isPyList(obj)) return this.libcFail(what, `${what} needs a list: a text cannot change in place (TypeError in MicroPython); nothing was changed`, 0);
        const isInt = (v: any): boolean => v === undefined || (typeof v === 'number' && Number.isInteger(v));
        if (![lo, hi, stp].every(isInt)) return this.libcFail(what, 'slice bounds must be whole numbers (TypeError in MicroPython); nothing was changed', 0);
        const step = stp === undefined ? 1 : stp;
        if (step === 0) return this.libcFail(what, 'slice step cannot be zero (ValueError in MicroPython); nothing was changed', 0);
        const { a, b } = pySliceRange(obj.length, lo, hi, step);
        let rhs: any[] = [];
        if (name === '__slice_set') {
          const v = args[0];
          if (isPyList(v)) rhs = v.slice();
          else if (typeof v === 'string') rhs = v.split('');
          else return this.libcFail(what, 'only a list or a text can be assigned to a slice here (TypeError in MicroPython); nothing was changed', 0);
        }
        if (step === 1) {
          const end = Math.max(a, b);
          if (obj.length - (end - a) + rhs.length > MAX_PY_LIST) return this.libcFail(what, `the list would pass ${MAX_PY_LIST} items, the simulator limit; nothing was changed`, 0);
          obj.splice(a, end - a, ...rhs);
          return 0;
        }
        const at: number[] = [];
        if (step > 0) { for (let k = a; k < b; k += step) at.push(k); } else { for (let k = a; k > b; k += step) at.push(k); }
        if (name === '__slice_del') { for (const k of at.slice().sort((x, y) => y - x)) obj.splice(k, 1); return 0; }
        if (at.length !== rhs.length) return this.libcFail(what, `an extended slice of ${at.length} items cannot take ${rhs.length} values (ValueError in MicroPython, the program would stop); nothing was changed`, 0);
        at.forEach((k, i) => { obj[k] = rhs[i]; });
        return 0;
      }
      if (name === '__pct' || name === '__printkw') {
        const t0 = (v: any): string | undefined => (typeof v === 'string' ? v : v instanceof CChar ? String.fromCharCode(v.num()) : undefined);
        if (name === '__pct') {
          const fmt = t0(args[0]);
          if (fmt === undefined) return this.libcFail('%', 'the left side of % must be text here; an empty text was returned', '');
          const r = pyPercentFormat(fmt, args.slice(1));
          return typeof r === 'string' ? r : this.libcFail('% format', `${r.err}; an empty text was returned`, '');
        }
        const sep = args[0] === undefined ? ' ' : t0(args[0]);
        const end = args[1] === undefined ? '\n' : t0(args[1]);
        if (sep === undefined || end === undefined) return this.libcFail('print', 'sep and end must be text here; nothing was printed', 0);
        const shown = args.slice(2).map((a) => {
          // printing the WLAN object itself is not a modelled value: name the radio rather than print [object Object] silently
          if (a && typeof a === 'object' && (a as any).__mpyWlan !== undefined) {
            this.mpyWifi(`network.WLAN(${(a as any).__mpyWlan === 1 ? 'AP_IF' : 'STA_IF'})`, 'show', 'printing the WLAN object');
            return '<WLAN object>';
          }
          return a === undefined || isPyList(a) || a instanceof PyTuple || typeof a === 'boolean' ? pyRepr(a) : typeof a === 'number' ? mpyNumText(a) : a && typeof a === 'object' && mpyNativeReprOf(a) !== undefined ? mpyNativeReprOf(a) as string : String(a);
        });
        this.callbacks.onSerialOut(shown.join(sep) + end.replace(/\n/g, '\r\n'));
        return 0;
      }
      if (name === '__in') {
        const [x, c] = args;
        if (c instanceof PyBytes) {
          if (x instanceof PyBytes) return this.pyb(c.data.includes(x.data));
          if (typeof x === 'number' && Number.isInteger(x)) return this.pyb(c.data.includes(String.fromCharCode(x & 0xff)));
          return this.pyErr('TypeError', 'a bytes value takes a number or bytes on the left of in (TypeError in MicroPython)');
        }
        if (typeof c === 'string' || c instanceof CChar) {
          if (x instanceof PyBytes) return this.pyErr('TypeError', 'a bytes value cannot be searched in text (TypeError in MicroPython)');
          if (typeof x === 'number' || typeof x === 'boolean') return this.pyErr('TypeError', "'in <string>' requires string as left operand, not " + (typeof x === 'boolean' ? 'bool' : Number.isInteger(x) ? 'int' : 'float'));
          return this.pyb(String(c).includes(String(x)));
        }
        if (c instanceof PyRange) return this.pyb(c.has(x));
        if (c instanceof PyTuple) return this.pyb(c.items.some((e) => seqElemEq(e, x, 0)));
        if (Array.isArray(c)) { const eq = (u: any, v: any): boolean => { if (Array.isArray(u) && Array.isArray(v)) return u.length === v.length && u.every((e, i) => eq(e, v[i])); if (Array.isArray(u) || Array.isArray(v)) return false; if (u instanceof PyBytes || v instanceof PyBytes) return u instanceof PyBytes && v instanceof PyBytes && u.data === v.data; if (u instanceof PyRange || v instanceof PyRange) return charEq(u, v); const k = (w: any) => (w instanceof CChar ? w.num() : typeof w === 'boolean' ? Number(w) : w); return k(u) === k(v); }; return this.pyb(c.some((e) => eq(e, x))); }
        return this.libcFail('in', 'the right side is not a list or a string; 0 was returned', 0);
      }
      if (name === '__inr') {
        // `x in range(...)` carries the range's own arguments: range() has no value in this transpiler, so membership is
        // computed from start/stop/step here instead of building a range object. Python's rules as far as this models
        // them: a step of zero is a ValueError, a non-integer left operand is simply not in an integer range (1.0 is in
        // it, 1.5 is not), and a non-integral float argument is a TypeError (range(1.5) raises). An integral float is
        // NOT rejected here: range(1.0) is the number 1 in this runtime, so it is taken as range(1) and python3's
        // TypeError does not happen - print(1 in range(1.0)) prints False with no notice. That gap is
        // fw-mpy-range-float-return-runs, not a property of this comment.
        const intArg = (v: any): number | null => (typeof v === 'boolean' ? Number(v) : typeof v === 'number' && Number.isInteger(v) ? v : null);
        for (let k = 1; k < args.length; k++) {
          if (intArg(args[k]) === null) {
            if (typeof args[k] === 'number' || typeof args[k] === 'boolean') return this.pyErr('TypeError', `'${typeof args[k] === 'boolean' ? 'bool' : 'float'}' object cannot be interpreted as an integer`);
            return this.libcFail('range', 'a range() argument is not a number here; 0 was returned', 0);
          }
        }
        let start = 0, stop = 0, step = 1;
        if (args.length === 2) { stop = intArg(args[1]) as number; }
        else if (args.length === 3) { start = intArg(args[1]) as number; stop = intArg(args[2]) as number; }
        else if (args.length === 4) { start = intArg(args[1]) as number; stop = intArg(args[2]) as number; step = intArg(args[3]) as number; }
        else return this.libcFail('range', 'range() with this many arguments is not modelled; 0 was returned', 0);
        if (step === 0) return this.pyErr('ValueError', 'range() arg 3 must not be zero');
        const x = typeof args[0] === 'boolean' ? Number(args[0]) : args[0];
        if (typeof x !== 'number' || Number.isNaN(x)) return this.libcFail('in range', 'the left side of in range() is not a number here; 0 was returned', 0);
        const inside = step > 0 ? x >= start && x < stop : x <= start && x > stop;
        return this.pyb(inside && (x - start) % step === 0);
      }
      if (name === '__inseq') {
        // `x in (1, 2)` / `x in {k: 1}` / `x in {1, 2}` with the items already split at rewrite time (a dict contributes its
        // keys). One python-equality comparison per item, on scalars: numbers and bools compare by value (so 1 matches True,
        // as python3 does), text by its text, bytes by their bytes, and a value of a different kind is not equal.
        const norm = (v: any): [string, any] | null => {
          if (typeof v === 'boolean') return ['n', Number(v)];
          if (typeof v === 'number') return ['n', v];
          if (v instanceof PyBytes) return ['b', v.data];
          if (v instanceof CChar || typeof v === 'string') return ['s', String(v)];
          return null;
        };
        const same = (u: any, w: any): boolean => {
          const nu = norm(u); const nw = norm(w);
          if (nu === null || nw === null) return false;
          return nu[0] === nw[0] && nu[1] === nw[1];
        };
        return this.pyb(args.slice(1).some((i) => same(args[0], i)));
      }
      if (name === 'int' || name === 'float' || name === 'round') {
        const v = args[0];
        const txt = v instanceof CChar ? v.toString() : v;
        const wholeFloat = (x: number): number => (Number.isInteger(x) ? (this.notify('float-print', `a float that is a whole number is shown without the ".0" MicroPython prints (the simulator keeps no int/float types); the value itself is right`), x) : x);
        const half = (x: number): number => { const f0 = Math.floor(x); const d = x - f0; return d < 0.5 ? f0 : d > 0.5 ? f0 + 1 : f0 % 2 === 0 ? f0 : f0 + 1; }; // round half to even, as Python
        if (name === 'int') {
          if (args.length === 0) return 0;
          if (args.length > 1) return this.libcFail('int', 'int() with a base is not modelled; 0 was returned', 0);
          if (typeof v === 'number') return Number.isFinite(v) ? Math.trunc(v) : Number.isNaN(v) ? this.pyErr('ValueError', "can't convert NaN to int") : this.pyErr('OverflowError', "can't convert inf to int"); // mp_obj_new_int_from_float in py/objint.c
          if (typeof txt === 'string') return /^\s*[+-]?\d+\s*$/.test(txt) && Number.isSafeInteger(Number(txt)) ? Number(txt) : !/^\s*[+-]?\d+\s*$/.test(txt) ? this.pyErr('ValueError', 'invalid syntax for integer with base 10') : this.libcFail('int', 'int() of text that is not a whole number (ValueError in MicroPython) or beyond 2**53; 0 was returned', 0);
          return this.libcFail('int', 'int() of this value is not modelled (None or an object raises TypeError in MicroPython); 0 was returned', 0);
        }
        if (name === 'float') {
          if (args.length === 0) return wholeFloat(0);
          if (typeof v === 'number') return wholeFloat(v);
          if (typeof txt === 'string' && /^\s*[+-]?(inf|infinity|nan)\s*$/i.test(txt)) return /nan/i.test(txt) ? NaN : /^\s*-/.test(txt) ? -Infinity : Infinity; // float('inf'), float('-Infinity'), float('nan'), any case
          if (typeof txt === 'string') return /^\s*[+-]?(\d+\.?\d*|\.\d+)([eE][+-]?\d+)?\s*$/.test(txt) ? wholeFloat(Number(txt)) : this.libcFail('float', 'float() of text that is not a plain number (ValueError in MicroPython); 0 was returned', 0);
          return this.libcFail('float', 'float() of this value is not modelled (None or an object raises TypeError in MicroPython); 0 was returned', 0);
        }
        if (typeof v !== 'number' || args.length > 2 || (args.length === 2 && typeof args[1] !== 'number')) return this.libcFail('round', 'round() of this value is not modelled (TypeError in MicroPython); 0 was returned', 0);
        // round(x) is mp_obj_new_int_from_float(nearbyint(x)), so inf and nan raise as int() does; round(x, n) is nearbyint(x * 10**n) / 10**n, a float that stays inf or nan (py/modbuiltins.c, master)
        if (!Number.isFinite(v) && args.length === 1) return Number.isNaN(v) ? this.pyErr('ValueError', "can't convert NaN to int") : this.pyErr('OverflowError', "can't convert inf to int");
        if (!Number.isFinite(v)) return Number.isFinite(args[1]) && Math.abs(args[1]) <= 300 ? v : this.libcFail('round', 'round() of inf or nan with this ndigits is not modelled; 0 was returned', 0);
        if (args.length === 1) return half(v);
        if (!Number.isFinite(args[1])) return this.libcFail('round', 'round() with an ndigits that is inf or nan raises TypeError in MicroPython; 0 was returned', 0);
        const nd = Math.max(-400, Math.min(400, Math.trunc(args[1]))); // a scale of 10**400 is beyond a double: the result is 0 anyway
        if (Number.isInteger(v)) return nd >= 0 ? (this.notify('float-print', 'round(x, n) of a whole number: if x is a float MicroPython prints it with ".0" (the simulator keeps no int/float types); the value itself is right'), v) : nd < -308 ? 0 : half(v / 10 ** -nd) * 10 ** -nd;
        if (nd < 0) return wholeFloat(nd < -308 ? 0 : half(v / 10 ** -nd) * 10 ** -nd);
        if (nd > 100) return v;
        return wholeFloat(Number(v.toFixed(nd)));
      }
      if (name === 'pow' && this.languageMode === 'micropython') { // in C mode pow() stays the double the C library gives
        // py/modbuiltins.c mp_builtin_pow: two arguments are a ** b exactly, with the same int/float rules and the same beyond-2**53
        // notice as the operator; three arguments require integers and take a modulus. Measured on the tag's double build:
        // pow(2,3) 8, pow(2,-1) 0.5, pow(2.0,3) 8.0, pow(2,3,5) 3, pow(3,200,7) 2, pow(2,3,-5) -2 (the divisor's sign),
        // pow(2,-1,5) 0, pow(2,3,0) ValueError("divide by zero"), pow(2.0,3,5) TypeError("pow() with 3 arguments requires integers").
        const [pb, pe, pm] = args;
        if (args.length === 2) {
          const r = this.pyArith('$', pb, pe);
          if (r) return r.v;
          return this.libcFail('pow', 'pow() of these two values is not modelled; 0 was returned', 0);
        }
        if (args.length === 3) {
          const floatArg = (i: number): boolean => !!argNodes && !!scope && i < argNodes.length && this.isFloatExpr(argNodes[i], scope);
          if (typeof pb !== 'number' || typeof pe !== 'number' || typeof pm !== 'number' || !Number.isInteger(pb) || !Number.isInteger(pe) || !Number.isInteger(pm) || floatArg(0) || floatArg(1) || floatArg(2)) return this.pyErr('TypeError', 'pow() with 3 arguments requires integers');
          if (pm === 0) return this.pyErr('ValueError', 'divide by zero');
          if (pe < 0) return 0; // a negative exponent with a modulus gives 0 on the board (pow(2,-1,5) and pow(-2,-1,5) both print 0)
          const mod = BigInt(Math.abs(pm));
          let base = ((BigInt(pb) % mod) + mod) % mod;
          let exp = BigInt(pe);
          let acc = 1n;
          while (exp > 0n) {
            if (exp & 1n) acc = (acc * base) % mod;
            base = (base * base) % mod;
            exp >>= 1n;
          }
          return Number(pm < 0 && acc !== 0n ? acc - mod : acc); // python's result takes the divisor's sign: 8 % -5 is -2
        }
        return this.libcFail('pow', 'pow() with this many arguments is not modelled; 0 was returned', 0);
      }
      if (name === 'len') {
        const v = args[0];
        // v.length is UTF-16 units, which is python's count for every text this runtime can hold: a one-character value keeps
        // 8 bits, so a text never holds a code point above 0xff. Counting code points here while the character read counts
        // units desynced the two and made s[len(s)-1] print 0 for a text with an astral character, so it counts units again.
        // A source literal CAN hold an astral character, and there the unit count is not python's count, so that shape is loud
        // rather than quietly 4 where python3 says 3.
        if (typeof v === 'string' && /[\uD800-\uDFFF]/.test(v)) return this.libcFail('len', 'len() of a text that holds a character above 0xffff counts UTF-16 units here, not code points; 0 was returned', 0);
        if (typeof v === 'string' || Array.isArray(v)) return v.length;
        if (v instanceof PyBytes) return v.length;
        if (v instanceof PyRange) return v.length;
        if (v instanceof PyTuple) return v.length;
        if (v instanceof CChar) return 1; // a one-character str is a char here
        return this.libcFail('len', 'only lists and strings are supported; 0 was returned', 0);
      }
      // ---- the cheap builtins: python3's value for the shapes below, a notice for every other shape ----
      // What python can iterate, as a list of items: a list or a tuple as itself, text as one-character strings (a CChar, as a
      // one-character literal is here), bytes as the integer codes python gives (b"ab" iterates 97, 98). A range or a generator is
      // not a value in this runtime yet, so it has no items and the caller says so.
      const pyItems = (v: any): any[] | undefined => (isPyList(v) ? v : Array.isArray(v) ? v : v instanceof PyTuple ? v.items : v instanceof PyBytes ? Array.from(v.data).map((ch: string) => ch.charCodeAt(0)) : v instanceof PyRange ? (v.length > 100000 ? undefined : Array.from({ length: v.length }, (_x, k) => v.at(k))) : typeof v === 'string' ? [...v].map((ch) => new CChar(ch.codePointAt(0)!)) : undefined);
      if (name === 'range') {
        // python3's range(): one to three whole-number arguments, stop only when there is one, and a step of 0 is a ValueError.
        if (args.length < 1) return this.pyErr('TypeError', `range expected at least 1 argument, got ${args.length}`);
        if (args.length > 3) return this.pyErr('TypeError', `range expected at most 3 arguments, got ${args.length}`);
        if (!args.every((v: any) => typeof v === 'number' && Number.isInteger(v))) return this.pyErr('TypeError', `'${pyValueTypeName(args.find((v: any) => !(typeof v === 'number' && Number.isInteger(v))))}' object cannot be interpreted as an integer`);
        const [r1, r2, r3] = args as number[];
        const start = args.length === 1 ? 0 : r1;
        const stop = args.length === 1 ? r1 : r2;
        const step = args.length === 3 ? r3 : 1;
        if (step === 0) return this.pyErr('ValueError', 'range() arg 3 must not be zero');
        return new PyRange(start, stop, step);
      }
      if (name === 'sum') {
        const items = pyItems(args[0]);
        if (!items) return this.libcFail('sum', 'sum() of this value is not modelled (a range longer than 100000 items is not walked, and a generator is not a value yet); 0 was returned', 0);
        let acc: any = args.length > 1 ? args[1] : 0;
        if (typeof acc !== 'number') return this.libcFail('sum', 'sum() whose start value is not a number is not modelled; 0 was returned', 0);
        let fractional = !Number.isInteger(acc);
        for (const it of items) {
          if (typeof it !== 'number' && typeof it !== 'boolean') return this.libcFail('sum', 'sum() over items that are not all numbers is not modelled; 0 was returned', 0);
          if (typeof it === 'number' && !Number.isInteger(it)) fractional = true;
          acc = (acc as number) + Number(it);
        }
        // a fractional addend makes python's result a float, and a whole-number float is shown here without the ".0" python prints:
        // that is the float-value row, so it is named rather than passed off as an int
        if (fractional && Number.isInteger(acc)) this.notify('float-print', 'sum() of a list with a fractional addend is a float, and a float that is a whole number is shown without the ".0" MicroPython prints (the simulator keeps no int/float types); the value itself is right');
        return acc;
      }
      if (name === 'any' || name === 'all') {
        const items = pyItems(args[0]);
        if (!items) return this.libcFail(name, `${name}() of this value is not modelled; 0 was returned`, 0);
        const flags = items.map((x) => this.truthy(x));
        return this.pyb(name === 'any' ? flags.some((x) => x) : flags.every((x) => x));
      }
      if (name === 'chr') {
        const c = args[0];
        if (typeof c !== 'number' || !Number.isInteger(c)) return this.pyErr('TypeError', `'${typeof c === 'string' ? 'str' : 'float'}' object cannot be interpreted as an integer`);
        if (c < 0 || c > 0x10ffff) return this.pyErr('ValueError', 'chr() arg not in range(0x110000)');
        // above the basic plane a code point is two UTF-16 units, which a one-character value here (a CChar, 8 bits) cannot hold,
        // so the call stays loud. Returning the text itself made len count code points while the character read counted units, and
        // s[len(s)-1] then printed 0 for 'a\U0001F600b' where python3 prints b. repr's \U escape form is implemented and stays,
        // but no chr() call reaches it until the character read can hold a full code point.
        if (c > 0xffff) return this.libcFail('chr', 'chr() above 0xffff (a character outside the basic plane) is not modelled; an empty text was returned', '');
        return new CChar(c); // one character, which is what a one-character literal is here; CChar.toString is the character itself
      }
      if (name === 'ord') {
        const c = args[0];
        if (c instanceof CChar) return c.code; // the code point, not num(): ord("é") is 233, never -23
        if (typeof c === 'string') {
          const n = [...c].length;
          if (n !== 1) return this.pyErr('TypeError', `ord() expected a character, but string of length ${n} found`);
          return c.codePointAt(0)!;
        }
        return this.pyErr('TypeError', 'ord() expected a character');
      }
      if (name === 'hex' || name === 'bin' || name === 'oct') {
        const v = args[0];
        if (typeof v !== 'number' || !Number.isInteger(v)) return this.pyErr('TypeError', `'${typeof v === 'number' ? 'float' : typeof v === 'string' ? 'str' : 'NoneType'}' object cannot be interpreted as an integer`);
        if (!Number.isSafeInteger(v)) return this.libcFail(name, `${name}() of an integer beyond 2**53 is not modelled; an empty text was returned`, '');
        const radix = name === 'hex' ? 16 : name === 'bin' ? 2 : 8;
        const pre = name === 'hex' ? '0x' : name === 'bin' ? '0b' : '0o';
        return (v < 0 ? '-' : '') + pre + Math.abs(v).toString(radix);
      }
      // divmod() and tuple() both need a tuple value, which this runtime does not have yet (its own open row): a tuple literal is
      // unmodelled and a plain array is not a tuple, so neither can return python's value here and both say so.
      if (name === 'divmod') {
        if (args[0] instanceof PyTuple || args[1] instanceof PyTuple) return this.pyErr('TypeError', `unsupported operand type(s) for divmod(): '${pyValueTypeName(args[0])}' and '${pyValueTypeName(args[1])}'`);
        const [da, db] = args;
        if (typeof da !== 'number' || typeof db !== 'number') return this.libcFail('divmod', 'divmod() of a value that is not a number is not modelled; 0 was returned', 0);
        // a float operand makes the quotient a float, and python3 then prints divmod(7.5, 2) as (3.0, 1.5); this runtime shows a
        // whole-number float without the ".0" everywhere, so it says so here the way the // operator does
        const dFloat = !!argNodes && !!scope && (this.isFloatExpr(argNodes[0], scope) || this.isFloatExpr(argNodes[1], scope));
        if (db === 0) return this.pyErr('ZeroDivisionError', dFloat ? 'float divmod()' : 'integer division or modulo by zero');
        // python's divmod floors: divmod(-7, 2) is (-4, 1), not (-3, -1)
        const dq = Math.floor(da / db);
        if (dFloat && Number.isInteger(dq)) this.libcFail('float-print', 'a float result of divmod() that is a whole number is shown without the ".0" MicroPython prints', 0);
        return new PyTuple([dq, da - dq * db]);
      }
      if (name === 'tuple') {
        if (args.length === 0) return new PyTuple([]);
        const tItems2 = pyItems(args[0]);
        if (tItems2) return new PyTuple(tItems2.slice());
        return this.libcFail('tuple', 'tuple() of this value is not modelled; an empty tuple was returned', new PyTuple([]));
      }
      if (name === 'list') {
        const empty = mkList([]);
        if (args.length === 0) return empty;
        const items = pyItems(args[0]);
        if (!items) return this.libcFail(name, 'list() of this value is not modelled (a range longer than 100000 items is not walked, and a generator is not a value yet); an empty list was returned', empty);
        if (items.length > MAX_PY_LIST) return this.listFull(name, empty);
        return mkList(items.slice());
      }
      if (name === 'sorted' && args.length === 0) return this.pyErr('TypeError', 'sorted expected 1 argument, got 0');
      if (name === 'sorted' && args.length > 1) return this.libcFail('sorted', 'sorted() with more than one argument is not read here; 0 was returned', 0);
      if (name === 'sorted' && args.length === 1) { // sorted(x, key=..., reverse=...) stays a notice: the keyword form is not read here
        const items = pyItems(args[0]);
        if (!items) return this.libcFail('sorted', 'sorted() of this value is not modelled; an empty list was returned', mkList([]));
        const allNums = items.every((x) => typeof x === 'number' || typeof x === 'boolean');
        const allText = items.every((x) => typeof x === 'string' || x instanceof CChar);
        if (!allNums && !allText) return this.libcFail('sorted', 'sorted() of a list that is not all numbers or all texts is not modelled; an empty list was returned', mkList([]));
        const key = (x: any): any => (x instanceof CChar ? String(x) : x);
        return mkList(items.slice().sort((a: any, b: any) => (key(a) < key(b) ? -1 : key(a) > key(b) ? 1 : 0)));
      }
      if (name === 'repr') {
        const v = args[0];
        if (typeof v === 'boolean') return v ? 'True' : 'False';
        if (typeof v === 'number') {
          const node = argNodes?.[0];
          // a bool reaches a builtin as the number 1 and this runtime keeps no bool flag, so 0 and 1 are not known to be ints here
          if ((v === 0 || v === 1) && !(node?.kind === 'num' && !this.isFloatArg(node, scope))) return this.libcFail('repr', 'repr() of 0 or 1: a bool arrives at a builtin as the number 1 and this runtime keeps no bool flag, so an int and a bool cannot be told apart at this point (the float and bool value rows); an empty text was returned', '');
          return this.isFloatArg(node, scope) ? this.libcFail('repr', 'repr() of a float is not modelled: its text is the open float-value row, so it is not claimed here; an empty text was returned', '') : mpyNumText(v);
        }
        if (typeof v === 'string' || v instanceof CChar) return pyStrRepr(v instanceof CChar ? String(v) : v);
        if (isPyList(v) || v === undefined || v instanceof PyBytes) return pyRepr(v);
        if (v instanceof PyRange) return v.toString(); // python3's repr of a range is the same text str gives
        if (v instanceof PyTuple) return v.toString(); // a tuple's repr is the same text str gives, nested items included
        // a modelled native object (a module, a class) reprs as the board prints it: repr(machine) is <module 'machine'>
        const nativeRepr = mpyNativeReprOf(v);
        if (nativeRepr !== undefined) return nativeRepr;
        return this.libcFail('repr', 'repr() of this value is not modelled; an empty text was returned', '');
      }
    }
    const ext = this.invokeCoreExtras(name, args);
    if (ext !== undefined) return ext;
    switch (name) {
      // ---- ESP-IDF API (available on all ESP MCUs) ----
      case 'gpio_reset_pin':
      case 'gpio_pad_select_gpio':
        return 0;
      case 'gpio_set_direction': {
        const gpio = Number(args[0]);
        const mode = Number(args[1]);
        this.setGpioState(gpio, {
          mode: mode === 1 ? 'output' : 'input',
          digitalHigh: false,
          pwmDuty: 0,
        });
        return 0;
      }
      case 'gpio_set_pull_mode': {
        const gpio = Number(args[0]);
        if (Number(args[1]) === 2) {
          this.setGpioState(gpio, { mode: 'input_pullup', digitalHigh: false, pwmDuty: 0 });
        }
        return 0;
      }
      case 'gpio_config': {
        const cfg = args[0];
        if (cfg && typeof cfg === 'object') {
          const mask = Number(cfg.pin_bit_mask ?? 0);
          const mode = Number(cfg.mode ?? 1);
          for (let g = 0; g < 32; g++) {
            if (mask & (1 << g)) {
              this.setGpioState(g, {
                mode: mode === 1 ? 'output' : 'input',
                digitalHigh: false,
                pwmDuty: 0,
              });
            }
          }
        }
        return 0;
      }
      case 'gpio_set_level': {
        const gpio = Number(args[0]);
        const lvl = Boolean(args[1]);
        this.setGpioState(gpio, { mode: 'output', digitalHigh: lvl, pwmDuty: lvl ? 1 : 0 });
        return 0;
      }
      case 'gpio_get_level':
        return this.readGpioDigital(Number(args[0]));
      case 'pdMS_TO_TICKS':
        return Number(args[0]);
      case 'vTaskDelay':
        throw new YieldSleepSignal(Math.max(1, cleanMs(Number(args[0] ?? 10))));
      case 'xTaskGetTickCount':
        return Math.round(this.simTimeMs);
      case 'esp_timer_get_time':
        return Math.round(this.simTimeMs * 1000);
      case 'esp_random':
        return Math.floor(Math.random() * 0xffffffff);
      case 'ets_delay_us':
        throw new YieldSleepSignal(Math.max(1, cleanMs(Number(args[0] ?? 10) / 1000)));
      case 'xTaskCreate':
      case 'xTaskCreatePinnedToCore':
        // The task function is passed by name and handled where the argument nodes are known (see the call path). Reaching here means the
        // first argument was not a plain function name (a function-pointer variable, a cast, a call): no task is guessed from names.
        return this.libcFail(name, 'the task function is not a plain function name here (a function-pointer variable or an expression), so no task was started; real hardware would run it', 0);
      case 'ESP_LOGI':
      case 'ESP_LOGW':
      case 'ESP_LOGE':
      case 'ESP_LOGD': {
        const level = name.slice(-1);
        const tag = String(args[0] ?? 'ESP');
        const fmt = String(args[1] ?? '');
        const msg = formatPrintf(fmt, args.slice(2));
        this.callbacks.onSerialOut(`${level} (${Math.round(this.simTimeMs)}) ${tag}: ${msg}\r\n`);
        return 0;
      }
      case 'printf': {
        const msg = formatPrintf(String(args[0] ?? ''), args.slice(1));
        this.callbacks.onSerialOut(msg);
        return msg.length;
      }
      // ---- I2S: legacy driver (i2s_driver_install/i2s_read/i2s_write) and ESP-IDF 5 std channels ----
      case 'i2s_driver_install': {
        const port = this.i2sPort(Number(args[0] ?? 0));
        const cfg = (args[1] && typeof args[1] === 'object' ? args[1] : {}) as Record<string, any>;
        port.fmt = {
          sampleRate: Number(cfg.sample_rate ?? 44100) || 44100,
          bits: [16, 24, 32].includes(Number(cfg.bits_per_sample)) ? Number(cfg.bits_per_sample) : 16,
          // I2S_CHANNEL_FMT_RIGHT_LEFT=0 ALL_RIGHT=1 ALL_LEFT=2 ONLY_RIGHT=3 ONLY_LEFT=4
          slots: [2, 4].includes(Number(cfg.channel_format)) ? 'left' : [1, 3].includes(Number(cfg.channel_format)) ? 'right' : 'stereo',
        };
        return 0;
      }
      case 'i2s_set_pin': {
        const port = this.i2sPort(Number(args[0] ?? 0));
        const p = (args[1] && typeof args[1] === 'object' ? args[1] : {}) as Record<string, any>;
        port.pins = { bclk: Number(p.bck_io_num ?? -1), ws: Number(p.ws_io_num ?? -1), dout: Number(p.data_out_num ?? -1), din: Number(p.data_in_num ?? -1) };
        return 0;
      }
      case 'i2s_start': case 'i2s_stop': case 'i2s_zero_dma_buffer': case 'i2s_driver_uninstall': case 'i2s_set_clk':
      case 'i2s_channel_enable': case 'i2s_channel_disable': case 'i2s_del_channel':
        return 0;
      case 'i2s_read':
        return this.i2sRead(this.i2sPort(Number(args[0] ?? 0)), args[1], Number(args[2] ?? 0), args[3]);
      case 'i2s_write':
        return this.i2sWrite(this.i2sPort(Number(args[0] ?? 0)), args[1], Number(args[2] ?? 0), args[3]);
      case 'i2s_new_channel': {
        const cfg = (args[0] && typeof args[0] === 'object' ? args[0] : {}) as Record<string, any>;
        const port = Number(cfg.id ?? 0);
        const mk = (dir: 'tx' | 'rx') => ({ __i2sChan: true, port, dir });
        if (args[1] && args[1].__ref) args[1].set(mk('tx'));
        if (args[2] && args[2].__ref) args[2].set(mk('rx'));
        return 0;
      }
      case 'i2s_channel_init_std_mode': {
        const h = args[0];
        const cfg = (args[1] && typeof args[1] === 'object' ? args[1] : {}) as Record<string, any>;
        if (!h || !h.__i2sChan) return 0x102; // ESP_ERR_INVALID_ARG
        const port = this.i2sPort(h.port);
        const bits = Number(cfg.slot_cfg?.data_bit_width ?? 32);
        const mono = Number(cfg.slot_cfg?.slot_mode ?? 2) === 1;
        const mask = Number(cfg.slot_cfg?.slot_mask ?? (mono ? 1 : 3));
        port.fmt = { sampleRate: Number(cfg.clk_cfg?.sample_rate_hz ?? 44100) || 44100, bits: [16, 24, 32].includes(bits) ? bits : 32, slots: mono ? (mask === 2 ? 'right' : 'left') : 'stereo' };
        const g = (cfg.gpio_cfg ?? {}) as Record<string, any>;
        port.pins = { bclk: Number(g.bclk ?? -1), ws: Number(g.ws ?? -1), dout: Number(g.dout ?? -1), din: Number(g.din ?? -1) };
        return 0;
      }
      case 'i2s_channel_read': {
        const h = args[0];
        return h && h.__i2sChan ? this.i2sRead(this.i2sPort(h.port), args[1], Number(args[2] ?? 0), args[3]) : 0x102;
      }
      case 'i2s_channel_write': {
        const h = args[0];
        return h && h.__i2sChan ? this.i2sWrite(this.i2sPort(h.port), args[1], Number(args[2] ?? 0), args[3]) : 0x102;
      }
      case 'I2S_CHANNEL_DEFAULT_CONFIG':
        return { id: Number(args[0] ?? 0), role: Number(args[1] ?? 0) };
      case 'I2S_STD_CLK_DEFAULT_CONFIG':
        return { sample_rate_hz: Number(args[0] ?? 44100) };
      case 'I2S_STD_PHILIPS_SLOT_DEFAULT_CONFIG':
      case 'I2S_STD_MSB_SLOT_DEFAULT_CONFIG':
        return { data_bit_width: Number(args[0] ?? 32), slot_mode: Number(args[1] ?? 2), slot_mask: Number(args[1] ?? 2) === 1 ? 1 : 3 };
      case 'F':
        return args[0];
      case 'String': return this.stringCtor(args);
      case 'SPISettings': return 0; // a settings value for SPI.beginTransaction; the simulator has no SPI timing to change
      case 'sin': case 'sinf': return Math.sin(Number(args[0] ?? 0));
      case 'cos': case 'cosf': return Math.cos(Number(args[0] ?? 0));
      case 'sqrt': case 'sqrtf': return Math.sqrt(Number(args[0] ?? 0));
      case 'isnan': return Number.isNaN(Number(args[0])) ? 1 : 0;
      case 'isinf': { const v = Number(args[0]); return v === Infinity || v === -Infinity ? 1 : 0; }
      case 'isfinite': return Number.isFinite(Number(args[0])) ? 1 : 0;
      case 'fabs': case 'fabsf': return Math.abs(Number(args[0] ?? 0));
      case 'isnan': return Number.isNaN(Number(args[0] ?? 0)) ? 1 : 0;
      case 'isinf': { const x = Number(args[0] ?? 0); return x === Infinity || x === -Infinity ? 1 : 0; }
      case 'isfinite': return Number.isFinite(Number(args[0] ?? 0)) ? 1 : 0;
      case 'floor': return Math.floor(Number(args[0] ?? 0));
      case 'ceil': return Math.ceil(Number(args[0] ?? 0));
      case 'pow': return Math.pow(Number(args[0] ?? 0), Number(args[1] ?? 0));
      case 'sizeof': {
        // an array's size is rows * row size, down to the element size
        const structBytes = (o: any): number | undefined => (o && typeof o === 'object' && !Array.isArray(o) && o.__isStruct && o.__lay !== undefined ? this.structLayout(this.structLayouts[o.__lay])?.size : undefined);
        const structFail = (): number => this.libcFail('sizeof', 'the size of this struct is not modelled (bit-field, nested union, enum member or non-literal array size); 0 was returned', 0);
        const arrBytes = (a: any[]): number | undefined => {
          if (a.length === 0) return 0;
          if (a[0] && typeof a[0] === 'object' && !Array.isArray(a[0]) && a[0].__isStruct) { const e = structBytes(a[0]); return e === undefined ? undefined : e * a.length; }
          if (Array.isArray(a[0]) && !(a as any).__ptrtbl) { const e = arrBytes(a[0]); return e === undefined ? undefined : e * a.length; }
          return a.length * ((a as any).__esz ?? 4);
        };
        if (Array.isArray(args[0])) return arrBytes(args[0]) ?? structFail();
        if (args[0] && typeof args[0] === 'object' && (args[0] as any).__isStruct) return structBytes(args[0]) ?? structFail();
        return 4;
      }
      case 'esp_camera_init':
        return this.camera ? this.camera.init(args[0] && typeof args[0] === 'object' ? args[0] : {}) : ESP_ERR_NOT_FOUND;
      case 'esp_camera_deinit':
        return this.camera ? this.camera.deinit() : ESP_ERR_INVALID_STATE;
      case 'esp_camera_fb_get':
        return this.camera ? this.camera.fbGet(this.simTimeMs) : 0;
      case 'esp_camera_fb_return':
        this.camera?.fbReturn();
        return 0;
      case 'esp_camera_sensor_get':
        return this.camera ? this.camera.sensorGet() : 0;
      case 'esp_err_to_name': {
        const n = Number(args[0] ?? 0);
        return n === 0 ? 'ESP_OK' : n === ESP_ERR_NO_MEM ? 'ESP_ERR_NO_MEM' : n === ESP_ERR_NOT_FOUND ? 'ESP_ERR_NOT_FOUND' : n === ESP_ERR_INVALID_STATE ? 'ESP_ERR_INVALID_STATE' : n === -1 ? 'ESP_FAIL' : `0x${(n >>> 0).toString(16)}`;
      }
      case 'i2c_param_config':
      case 'i2c_driver_install':
        this.callbacks.onProtocolEvent({
          bus: 'I2C',
          boardId: this.board.id,
          summary: `I2C Master Init (${args[0] ?? 0})`,
          detail: '400 kHz Standard/Fast I2C configured',
        });
        return 0;
      case 'i2c_master_write_to_device': {
        const data = Array.isArray(args[2]) ? args[2].slice(0, Number(args[3] ?? args[2].length)).map((b: unknown) => Number(b) & 0xff) : [];
        return this.i2cWrite(Number(args[1] ?? 0) & 0x7f, data) ? 0 : -1; // ESP_FAIL on NACK
      }
      case 'i2c_master_read_from_device': {
        const n = Number(args[3] ?? 0);
        const data = this.i2cRead(Number(args[1] ?? 0) & 0x7f, n);
        if (!data) return -1;
        if (Array.isArray(args[2])) data.forEach((b, i) => { if (i < args[2].length) args[2][i] = b; });
        return 0;
      }
      case 'i2c_master_write_read_device': {
        const addr = Number(args[1] ?? 0) & 0x7f;
        const wr = Array.isArray(args[2]) ? args[2].slice(0, Number(args[3] ?? args[2].length)).map((b: unknown) => Number(b) & 0xff) : [];
        if (!this.i2cWrite(addr, wr)) return -1;
        const data = this.i2cRead(addr, Number(args[5] ?? 0));
        if (!data) return -1;
        if (Array.isArray(args[4])) data.forEach((b, i) => { if (i < args[4].length) args[4][i] = b; });
        return 0;
      }
      case 'nvs_flash_init':
      case 'esp_netif_init':
      case 'esp_event_loop_create_default':
        return 0;
      case 'esp_wifi_init':
      case 'esp_wifi_set_mode':
      case 'esp_wifi_set_config':
        this.radioEngine().wifi.begin('sta');
        return 0;
      case 'esp_wifi_start':
        this.radioEngine().wifi.begin('sta');
        return 0;
      case 'esp_wifi_connect':
        // No config struct is parsed: connects to the default simulated AP (keeps old demos working).
        this.radioEngine().wifi.connect(DEFAULT_RADIO_SCENARIO.wifi!.aps[0].ssid, '');
        return 0;
      case 'esp_wifi_disconnect':
        this.radioEngine().wifi.disconnect();
        return 0;
      case 'esp_wifi_stop':
        this.radioEngine().wifi.stop();
        return 0;

      // ---- Arduino & Shared C++ API ----
      case 'pinMode': {
        const pin = Number(args[0]);
        const mode = Number(args[1]);
        const wasDriven = ['output', 'pwm'].includes(this.pinDrives[`${this.board.id}:GPIO${pin}`]?.mode ?? '');
        this.setGpioState(pin, {
          mode: mode === 1 ? 'output' : mode === 2 ? 'input_pullup' : 'input',
          digitalHigh: false,
          pwmDuty: 0,
        });
        if (mode === 2 || (mode === 0 && wasDriven)) this.callbacks.refreshPinLevels?.(this.driveKey()); // leaving a drive: the stale solved level must not be read
        return 0;
      }
      case 'digitalWrite': {
        const pin = Number(args[0]);
        const val = Boolean(args[1]);
        this.setGpioState(pin, { mode: 'output', digitalHigh: val, pwmDuty: val ? 1 : 0 });
        return 0;
      }
      case 'digitalRead':
        return this.arduinoDigitalRead(Number(args[0]));
      case 'analogRead': {
        if (this.isEsp8266()) {
          // esp8266 core_esp8266_wiring_analog.cpp: pin 17 (A0) or 0 reads the ADC (10 bit); any other pin is digitalRead(pin) * 1023.
          const a = Number(args[0]);
          if (a === 17 || a === 0) return this.scaleAdcBits(this.readAnalogRaw12(17), 10);
          return this.readGpioDigital(a) ? 1023 : 0;
        }
        const ap = this.analogReadPinNumber(Number(args[0]));
        return ap === null ? 0 : this.readAnalogRaw(ap);
      }
      case 'analogWrite': {
        const pin = Number(args[0]);
        const pwmPins = this.avrPwmPins();
        if (pwmPins) {
          // ArduinoCore-avr wiring_analog.c: 0 is digitalWrite(LOW), 255 is HIGH; a pin with no timer gets a plain digitalWrite(val < 128 ? LOW : HIGH);
          // a timer pin loads OCRn with the low 8 bits of val
          const v = Math.trunc(Number(args[1]));
          if (v === 0 || v === 255 || !pwmPins.has(pin)) { this.setGpioState(pin, { mode: 'output', digitalHigh: v >= 128, pwmDuty: 0 }); return 0; }
          const d8 = (v & 0xff) / 255;
          this.setGpioState(pin, { mode: 'pwm', digitalHigh: d8 >= 0.5, pwmDuty: d8 });
          return 0;
        }
        if (this.boardDef.family === 'avr8') this.libcFail('analogWrite', `the PWM pin table of ${this.boardDef.kind} is not modelled: every pin is treated as a PWM pin, but on the real chip a pin without a timer output is only a digital level (val < 128 LOW, else HIGH)`, 0);
        const duty = Math.max(0, Math.min(1, Number(args[1]) / 255));
        this.setGpioState(pin, { mode: 'pwm', digitalHigh: duty >= 0.5, pwmDuty: duty });
        return 0;
      }
      case 'tone': {
        const pin = Number(args[0]);
        const freq = Number(args[1] ?? 1000);
        this.setGpioState(pin, { mode: 'pwm', digitalHigh: true, pwmDuty: 0.5 });
        this.callbacks.onBuzzerFreq?.(freq);
        return 0;
      }
      case 'noTone': {
        this.setGpioState(Number(args[0]), { mode: 'output', digitalHigh: false, pwmDuty: 0 });
        this.callbacks.onBuzzerFreq?.(0);
        return 0;
      }
      case 'pulseIn': {
        // No echo source wired: nothing to time, so pulseIn times out (0). With one, the echo width is 58 us per cm.
        const cm = this.callbacks.readDistanceCm?.();
        if (cm === undefined || cm === null || !Number.isFinite(cm)) return 0;
        const width = Math.round(cm * 58);
        const timeoutUs = args.length >= 3 ? Number(args[2]) : 1_000_000;
        return width > timeoutUs ? 0 : width;
      }
      case 'shiftOut': {
        const val = Number(args[3] ?? 0) & 0xff;
        // Arduino: LSBFIRST = 0, MSBFIRST = 1. Each bit is a clock pulse on the clock pin.
        this.callbacks.onShiftOut?.(val, { dataGpio: Number(args[0]), clockGpio: Number(args[1]), msbFirst: Number(args[2]) === 1 });
        return 0;
      }
      case 'delay':
      case '_delay_ms':
      case 'HAL_Delay':
        throw new YieldSleepSignal(Math.max(1, cleanMs(Number(args[0] ?? 10))));
      case 'sleep': // micro:bit MicroPython (from microbit import *): sleep(ms)
        if (this.isMicrobit() && this.languageMode === 'micropython') throw new YieldSleepSignal(Math.max(1, cleanMs(Number(args[0] ?? 0))));
        return undefined;
      case 'running_time':
        if (this.isMicrobit() && this.languageMode === 'micropython') return Math.round(this.simTimeMs);
        return undefined;
      case 'delayMicroseconds':
      case '_delay_us':
        throw new YieldSleepSignal(Math.max(1, cleanMs(Number(args[0] ?? 10) / 1000)));
      case 'millis':
        return Math.round(this.simTimeMs);
      case 'micros':
        return Math.round(this.simTimeMs * 1000);
      case 'map': {
        if (this.languageMode === 'micropython') { this.reportUnsupported('map'); return 0; } // Python's map(f, it) is not modelled (Arduino's 5-argument map is the C path above)
        const [x, inMin, inMax, outMin, outMax] = args.map(Number);
        if (inMax === inMin) return outMin;
        return ((x - inMin) * (outMax - outMin)) / (inMax - inMin) + outMin;
      }
      case 'constrain': {
        const [x, lo, hi] = args.map(Number);
        return Math.max(lo, Math.min(hi, x));
      }
      case '_BV':
      case 'bit':
        return 1 << Number(args[0]);

      // ---- STM32 HAL API ----
      case 'HAL_Init':
      case 'SystemClock_Config':
      case 'MX_GPIO_Init':
        return 0;
      case 'HAL_GPIO_WritePin': {
        const portObj = args[0];
        const pinMask = Number(args[1]);
        const state = Boolean(args[2]);
        const port = portObj?.__stmPort ?? 'C';
        for (let b = 0; b < 16; b++) {
          if (pinMask & (1 << b)) {
            if (state) this.stmOdr[port] |= 1 << b;
            else this.stmOdr[port] &= ~(1 << b);
            // the simulator pin number of port pin Pxn comes from the board's pin table (port base + bit is a Blue Pill rule: PD3 is not gpio 3)
            const def = this.boardDef.pins.find((p) => p.stmPort === port && p.stmPin === b);
            if (def?.gpioNumber !== undefined) this.setGpioState(def.gpioNumber, { mode: 'output', digitalHigh: state, pwmDuty: state ? 1 : 0 });
            this.pinDrives[`${this.board.id}:P${port}${b}`] = {
              mode: 'output',
              digitalHigh: state,
              pwmDuty: state ? 1 : 0,
            };
          }
        }
        return 0;
      }
      case 'HAL_GPIO_TogglePin': {
        const portObj = args[0];
        const pinMask = Number(args[1]);
        const port = portObj?.__stmPort ?? 'C';
        for (let b = 0; b < 16; b++) {
          if (pinMask & (1 << b)) {
            this.stmOdr[port] ^= 1 << b;
            const high = (this.stmOdr[port] & (1 << b)) !== 0;
            this.pinDrives[`${this.board.id}:P${port}${b}`] = {
              mode: 'output',
              digitalHigh: high,
              pwmDuty: high ? 1 : 0,
            };
            const def = this.boardDef.pins.find((p) => p.stmPort === port && p.stmPin === b);
            if (def?.gpioNumber !== undefined) this.setGpioState(def.gpioNumber, { mode: 'output', digitalHigh: high, pwmDuty: high ? 1 : 0 });
          }
        }
        return 0;
      }
      case 'HAL_UART_Transmit': {
        const text = String(args[1] ?? '');
        this.callbacks.onSerialOut(text);
        // The line counts in the unit the wire carries. text.length is characters, and calling that "bytes" is wrong by
        // the UTF-8 ratio the moment the program prints Arabic or an accent (reviewer B, 13 Dec). The byte count is the
        // UTF-8 encoding of what was handed to the console, and the character count is kept beside it so a reader can see
        // both numbers rather than one mislabelled one.
        const bytes = new TextEncoder().encode(text).length;
        this.callbacks.onProtocolEvent({
          bus: 'UART',
          boardId: this.board.id,
          summary: `HAL_UART_Transmit (${text.trim()})`,
          detail: `${bytes} bytes (${text.length} character${text.length === 1 ? '' : 's'}) handed to the console UART`,
        });
        return 0;
      }

      // ---- MicroPython builtins ----
      case 'print': {
        this.callbacks.onSerialOut(args.map((a, i) => {
          // the WLAN object is not a modelled value: name the radio rather than print [object Object] with nothing on the bus
          if (a && typeof a === 'object' && (a as any).__mpyWlan !== undefined) {
            this.mpyWifi(`network.WLAN(${(a as any).__mpyWlan === 1 ? 'AP_IF' : 'STA_IF'})`, 'show', 'printing the WLAN object');
            return '<WLAN object>';
          }
          return this.languageMode === 'micropython' && (a === undefined || isPyList(a) || typeof a === 'boolean') ? pyRepr(a) : typeof a === 'number' && this.languageMode === 'micropython' ? mpyNumText(a, this.isFloatArg(argNodes?.[i], scope)) : a && typeof a === 'object' && mpyNativeReprOf(a) !== undefined ? mpyNativeReprOf(a) as string : String(a);
        }).join(' ') + '\r\n');
        return 0;
      }
      case 'Pin': {
        const gpio = this.pinNumber(args[0]);
        const mode = Number(args[1] ?? 1);
        this.setGpioState(gpio, { mode: mode === 1 ? 'output' : 'input', digitalHigh: false, pwmDuty: 0 });
        return { __pyPin: gpio };
      }
      case 'PWM':
        return { __pyPwm: Number(args[0]?.__pyPin ?? args[0] ?? 2) };
      case 'ADC': {
        const adcPin = Number(args[0]?.__pyPin ?? args[0] ?? 0);
        // ESP32 port machine_adc.c: ADC(pin) raises ValueError("invalid pin") when the pin has no ADC channel. The simulator cannot stop the program here, so it says so once and the ADC then reads nothing (-1 is no pin).
        // The chip is read from the board kind and cpu text; an unknown chip (the ESP32-P4, no table sourced) gets no notice. GPIOs that have an ADC channel per the Espressif datasheets (pin tables): ESP32 0, 2, 4, 12-15, 25-27, 32-39; S2 and S3 1-20; C3 0-5; C6 0-6; H2 1-5. The catalog adcChannel field is not used because it is incomplete on some boards.
        if (!this.isEsp8266() && args[0]?.__pyPin !== undefined) {
          const id = `${this.boardDef.kind} ${this.boardDef.cpu}`.toLowerCase();
          const adcOk = (lo: number, hi: number) => adcPin >= lo && adcPin <= hi;
          let valid: boolean | undefined;
          if (/s3/.test(id) || /esp32-s2|single xtensa/.test(id)) valid = adcOk(1, 20);
          else if (/c3|rv32imc @|rv32imc$/.test(id) && !/c6|h2/.test(id)) valid = adcOk(0, 5);
          else if (/c6|hp \+ lp/.test(id)) valid = adcOk(0, 6);
          else if (/h2|96mhz/.test(id)) valid = adcOk(1, 5);
          else if (/lx6|d0wd|esp-wroom|esp32-devkit|esp32-cam/.test(id)) valid = adcOk(32, 39) || [0, 2, 4, 12, 13, 14, 15, 25, 26, 27].includes(adcPin);
          if (valid === false) {
            return this.libcFail('ADC', `ADC(Pin(${adcPin})): GPIO${adcPin} has no ADC channel on ${this.boardDef.name}, so real MicroPython raises ValueError: invalid pin and the program would stop; the ADC reads 0 here`, { __pyAdc: -1 });
          }
        }
        return { __pyAdc: adcPin };
      }
      case 'NeoPixel':
        return { __neopixel: true, count: Number(args[1] ?? 8) };

      // ---- Arduino library constructors ----
      case 'Servo':
        return { __servo: true, pin: -1 };
      case 'Preferences':
        return { __prefs: true, ns: null as string | null, ro: false };
      case 'LiquidCrystal_I2C':
      case 'LiquidCrystal':
        return { __lcd: true };
      case 'Adafruit_SSD1306':
      case 'Adafruit_SH1106G':
      case 'Adafruit_SH110X': {
        const w = Number(args[0] ?? 128) || 128, h = Number(args[1] ?? 64) || 64;
        return { __oled: true, sh1106: name !== 'Adafruit_SSD1306', gfx: new Gfx(w, h), addr: 0x3c };
      }
      case 'Adafruit_NeoPixel': {
        const count = Math.max(1, Math.min(4096, Math.trunc(Number(args[0] ?? 8)) || 8));
        this.neoPixels = Array.from({ length: count }, () => [0, 0, 0] as [number, number, number]);
        this.neoBrightness = 255;
        return { __neopixel: true, count };
      }
      case 'DHT': {
        // DHT dht(pin, type): the type is the library constant DHT11 (11), DHT21 (21) or DHT22 (22).
        const t = args[1];
        const type = typeof t === 'string' ? Number(t.replace(/\D/g, '')) : Number(t ?? 0);
        return { __dht: true, pin: Number(args[0] ?? 0), type, began: false };
      }
      case 'Adafruit_PN532':
        return { __pn532: true };
      case 'MFRC522':
        return { __mfrc522: true, ss: Number(args[0] ?? 0), rst: args[1] === undefined || Number(args[1]) === 255 ? undefined : Number(args[1]), uid: { size: 0, uidByte: new Array(10).fill(0), sak: 0 }, presented: false };
      case 'MPU6050':
        return { __mpu6050: true, addr: Number(args[0] ?? 0x68), fsAccel: 0, fsGyro: 0 };
      case 'Adafruit_MPU6050':
        return { __mpu6050: true, adafruit: true, addr: 0x68, fsAccel: 0, fsGyro: 0 };
      case 'RTC_DS3231':
      case 'RTC_DS1307':
        return { __rtc: true };
      case 'DateTime':
        return this.makeDateTime(args);
      case 'Adafruit_BME280':
        return { __bosch: true, chip: 0x60, addr: 0x77, cal: null };
      case 'Adafruit_BMP280':
        return { __bosch: true, chip: 0x58, addr: 0x77, cal: null };
      case 'HTTPClient':
        return { __http: true, host: '', path: '/', body: '', size: -1, headers: {}, tls: false };
      case 'WiFiClient':
        return { __wclient: true, up: false, host: '', port: 0, tx: '', rx: '', warned: false };
      case 'BLEScanResults':
        return { __bleResults: true, list: [] };
      case 'BLEAdvertisedDevice':
        return { __bleAdv: true, adv: null };
      default:
        return undefined;
    }
  }

  private radio: RadioEngine | null = null;
  /** The simulated radio if firmware has touched it yet, else null. Does not create it. */
  getRadio(): RadioEngine | null { return this.radio; }
  /** Lazily created simulated radio. Virtual time follows the firmware clock (simTimeMs). */
  radioEngine(): RadioEngine {
    if (!this.radio) {
      this.radio = new RadioEngine(this.callbacks.radioScenario?.() ?? DEFAULT_RADIO_SCENARIO);
      this.radio.subscribe((e) => {
        this.callbacks.onRadioEvent?.(e);
        const say = (summary: string, detail: string) =>
          this.callbacks.onProtocolEvent({ bus: 'WiFi', boardId: this.board.id, summary, detail: `[SIMULATED] ${detail}` });
        if (e.kind === 'wifi-sta-connected') say('Wi-Fi connected', `${e.ssid} ch${e.channel}`);
        else if (e.kind === 'wifi-got-ip') say('Wi-Fi got IP', `${e.ip} gw ${e.gateway}`);
        else if (e.kind === 'wifi-sta-disconnected') say('Wi-Fi disconnected', `${e.ssid ?? '-'} reason ${e.reason}`);
        else if (e.kind === 'notice') { say('Not simulated', e.message); this.callbacks.onSerialOut(`[SIM NOTICE] ${e.message}\r\n`); }
        else if (e.kind === 'wifi-scan-done') say('Wi-Fi scan done', `${e.networks.length} networks`);
      });
    }
    const r = this.radio;
    const dt = this.simTimeMs - r.now();
    if (dt > 0) r.advance(dt);
    return r;
  }

  /** Arduino `WiFi` object backed by the simulated radio (generic-model, not a real measurement). */
  private invokeWifi(method: string, args: any[]): any {
    const r = this.radioEngine();
    const w = r.wifi;
    const st = w.state();
    switch (method) {
      case 'mode': w.begin(Number(args[0]) === 2 ? 'ap' : Number(args[0]) === 3 ? 'apsta' : 'sta'); return 1;
      case 'begin': w.connect(String(args[0] ?? ''), String(args[1] ?? '')); return WL.DISCONNECTED;
      case 'status': return st.wlStatus;
      case 'isConnected': return st.conn === 'connected' ? 1 : 0;
      case 'localIP': return st.ip ?? '0.0.0.0';
      case 'gatewayIP': return st.gateway ?? '0.0.0.0';
      case 'subnetMask': return st.netmask ?? '0.0.0.0';
      case 'dnsIP': return st.dns ?? '0.0.0.0';
      case 'SSID':
        return args.length ? (st.scan[Number(args[0])]?.ssid ?? '') : (st.conn === 'connected' ? st.ssid ?? '' : '');
      case 'RSSI':
        return args.length ? (st.scan[Number(args[0])]?.rssi ?? 0) : (st.conn === 'connected' ? st.rssi ?? 0 : 0);
      case 'channel': return args.length ? (st.scan[Number(args[0])]?.channel ?? 0) : (st.channel ?? 0);
      case 'scanNetworks': {
        if (st.mode === 'off') w.begin('sta');
        w.scan();
        // Blocking scan like the real API: virtual time advances 1.5 s.
        this.simTimeMs += 1500;
        r.advance(1500);
        return w.state().scan.length;
      }
      case 'disconnect': w.disconnect(); return 1;
      default: this.reportUnsupported(`WiFi.${method}`); return 0;
    }
  }

  /** A libc call whose arguments the byte model cannot honour: say so once per function and reason, then return the given fallback. */
  /** THE SKIP NOTICE: a statement the transpiler could not model was skipped, and the serial log says so in ONE line
      (`[SIM-SKIP] line N: <what was skipped>`). Deduped by line and text, so a skip inside a loop prints once and cannot
      flood the log or bury the real serial output. It goes out on onSerialNotice, which is NOT board output: anything
      that reads the log as program output (getSerialLogs(), tests) never sees it. The Sim panel keeps its own notice for
      the same skip, from libcFail below, so the reason is in both places. */
  private skipNotices = new Set<string>();
  private skipNotice(text: string, line: number): number {
    const where = line > 0 ? `line ${line}: ` : '';
    const msg = `${where}${text}`;
    if (!this.skipNotices.has(msg)) {
      this.skipNotices.add(msg);
      this.callbacks.onSerialNotice?.(`${SIM_SKIP_PREFIX} ${msg}\r\n`);
    }
    // 'Python limit' is an internal channel label, not a function the program called: passing it as the name made every note's
    // summary read "Python limit(): the simulator did not model this fully". The summary now says only what this site knows.
    return this.libcFail('Python limit', text, 0, line > 0 ? `line ${line}: the simulator did not model this` : 'the simulator did not model this');
  }

  /** A note whose value is right and whose representation differs: it is not a failure, so it carries no failure wording. */
  private notify(name: string, detail: string): void {
    const key = `${name}:${detail}`;
    if (this.unsupportedSeen.has(key)) return;
    this.unsupportedSeen.add(key);
    this.callbacks.onProtocolEvent({ bus: 'Sim', boardId: this.board.id, summary: `${name}: the value is right, the way it is shown differs`, detail });
  }

  /**
   * A MicroPython network call on a board whose Wi-Fi this simulator does not model. The generic notice never said Wi-Fi:
   * measured 2026-12-09 on rp2040-pico-w, `network.WLAN(network.STA_IF).isconnected()` printed 0 with "The call returned 0 and
   * did nothing", so neither the program nor its author could tell a missing radio from any other missing function. The summary
   * names Wi-Fi; the detail names the radio, per board: the Pico W's CYW43439, or a board that has no radio at all (where real
   * MicroPython has no network module, so `import network` is an ImportError).
   */
  private mpyWifi(name: string, kind: 'call' | 'read' | 'show' = 'call', how = 'printing'): any {
    const board = this.boardDef.name;
    const radio = this.boardDef.kind === 'rp2040-pico-w'
      ? "the Pico W's Wi-Fi radio (the CYW43439 wireless chip)"
      : `${board}'s Wi-Fi radio`;
    // The notice says what happened, not what a call would have returned: printing or formatting the object produces no value, so
    // the old "network.WLAN(STA_IF)(): ... so it returned 0" named a call the program never made and a value it never got
    // (reviewer B, block 2 on 3cf0cd75b). A read says it was a read, and keeps the 0 that it really returned.
    if (kind === 'show') {
      const summary = `${name}: ${how} shows <WLAN object>; Wi-Fi in MicroPython is not wired to the simulated radio`
      const key = `wifi-show:${summary}`;
      if (!this.unsupportedSeen.has(key)) {
        this.unsupportedSeen.add(key);
        this.callbacks.onProtocolEvent({
          bus: 'Sim',
          boardId: this.board.id,
          summary,
          detail: this.boardDef.hasWifi
            ? `${name} needs ${radio}. The simulator does have a radio model - Arduino sketches drive it against simulated access points - but the MicroPython network module does not reach it yet, so the object is shown as <WLAN object> rather than as a JavaScript object.`
            : `${name} needs a Wi-Fi radio and ${board} has none (on real hardware import network fails with ImportError on this board), so the object is shown as <WLAN object> rather than as a JavaScript object.`,
        });
      }
      return undefined;
    }
    if (this.boardDef.hasWifi) {
      if (kind === 'read') return this.libcFail(name,
        `${name} needs ${radio}. The simulator does have a radio model - Arduino sketches drive it against simulated access points - but the MicroPython network module does not reach it yet, so reading it returned 0 where the board reports the Wi-Fi state`,
        0, `${name}: reading it returned 0; Wi-Fi in MicroPython is not wired to the simulated radio on this build`);
      return this.libcFail(name,
        `${name}() needs ${radio}. The simulator does have a radio model - Arduino sketches drive it against simulated access points - but the MicroPython network module does not reach it yet, so it returned 0 where the board reports the Wi-Fi state`,
        0, `${name}(): Wi-Fi in MicroPython is not wired to the simulated radio on this build, so it returned 0`);
    }
    if (kind === 'read') return this.libcFail(name,
      `${name} needs a Wi-Fi radio and ${board} has none: on real hardware import network fails with ImportError on this board, so reading it returned 0 here`,
      0, `${name}: this board has no Wi-Fi radio, so reading it returned 0`);
    return this.libcFail(name,
      `${name}() needs a Wi-Fi radio and ${board} has none: on real hardware import network fails with ImportError on this board, so it returned 0 here`,
      0, `${name}(): this board has no Wi-Fi radio, so it returned 0`);
  }

  /** machine.Pin's numbers for the port this board runs, the way the reset causes are gated on the port. */
  private mpyPinConst(): Record<string, number> {
    if (/^RP(2040|2350)/.test(this.boardDef.cpu)) return MPY_PIN_CONST_RP2;
    if ((this.boardDef.family === 'esp-xtensa' || this.boardDef.family === 'esp-riscv') && !this.isEsp8266()) return MPY_PIN_CONST_ESP32;
    return MPY_PIN_CONST_UNREAD;
  }

  /** The module name of a modelled module namespace object (the objects `import` binds), or undefined for any other value. */
  private mpyModuleNs(obj: any): string | undefined {
    if (!obj || typeof obj !== 'object') return undefined;
    if (obj.__machine !== undefined) return 'machine';
    if (obj.__mpyNetwork !== undefined) return 'network';
    if (obj.__time !== undefined) return 'time';
    return undefined;
  }

  /**
   * The rest of MicroPython's machine module: the honest value where this simulator has one, a named notice everywhere else.
   * Measured 2026-12-09 on rp2040-pico-w and rp2040-pico, before this branch: machine.freq(), machine.unique_id() and
   * machine.reset_cause() each printed 0 with nothing on the Sim bus at all, so a program could read a 0 Hz CPU as a fact.
   * The member list is the one extmod/modmachine.c and ports/rp2/modmachine.c publish (read 2026-12-09), not a list from memory.
   */
  private mpyMachineMember(method: string, args: any[]): any {
    if (method === 'freq') {
      const hz = this.mpyBootClockHz();
      if (hz === undefined) {
        return this.libcFail('machine.freq', `this board's MicroPython boot clock is not verified in this simulator, so machine.freq() returned 0 rather than a number nobody measured`,
          0, 'machine.freq(): this board\'s MicroPython clock is not verified, so it returned 0');
      }
      if (args.length === 0) return hz;
      const want = Number(args[0]);
      // machine.freq(125000000) on a board already at 125 MHz changes nothing, and that is what the board does too.
      if (want === hz && args.length === 1) return undefined;
      return this.libcFail('machine.freq', `setting the CPU frequency is not modelled: the board stays at ${hz} Hz and the timing the simulator uses does not change, so machine.freq(${want}) did nothing`,
        undefined, `machine.freq(${want}): changing the CPU frequency is not modelled, the board stays at ${hz} Hz`);
    }
    // machine.idle() waits for an interrupt and returns None. There is nothing to wait for here and nothing observable changes,
    // so this one is a real no-op rather than a gap: pinned in mpyMachineModule.test.ts.
    if (method === 'idle') return undefined;
    const does = MACHINE_CALLS[method];
    if (does) {
      return this.libcFail(`machine.${method}`, `machine.${method}() ${does} is not modelled in this simulator, so it did nothing and returned 0`,
        0, `machine.${method}(): not modelled, so it did nothing`);
    }
    if (MACHINE_CLASSES.has(method)) {
      return this.libcFail(`machine.${method}`, `machine.${method} is a class this simulator does not model, so nothing was created and it returned 0`,
        0, `machine.${method}: not modelled, nothing was created`);
    }
    return this.libcFail(`machine.${method}`, `machine.${method} is not a member of the MicroPython machine module this simulator models, so it did nothing and returned 0`,
      0, `machine.${method}(): not modelled, so it did nothing`);
  }

  /**
   * The clock MicroPython boots this board at, in Hz, where this simulator has verified it. The rp2 port boots at 125 MHz, not at
   * the Pico's 133 MHz datasheet headline: docs.micropython.org/en/latest/rp2/quickref.html, machine.freq(), "The default at boot
   * time is 125 MHz", and ports/rp2/clocks_extra.c, "CLK SYS = PLL SYS (usually) 125MHz / 1 = 125MHz"; ports/rp2/modmachine.c
   * answers machine.freq() from that boot clock. undefined for every other board, whose answer is then a notice, not a guess.
   */
  private mpyBootClockHz(): number | undefined {
    return this.boardDef.kind === 'rp2040-pico' || this.boardDef.kind === 'rp2040-pico-w' ? 125000000 : undefined;
  }

  private libcFail(name: string, reason: string, fallback: any, summary?: string): any {
    if (name !== 'except') this.fbCount++;
    const key = `${name}:${reason}`;
    if (!this.unsupportedSeen.has(key)) {
      this.unsupportedSeen.add(key);
      this.callbacks.onProtocolEvent({
        bus: 'Sim',
        boardId: this.board.id,
        summary: summary ?? `${name}(): the simulator did not model this fully`,
        detail: `${reason}. The simulator did not model this fully, so the result may differ from python3.`,
      });
    }
    return fallback;
  }

  /** A call the interpreter does not implement: tell the user once, instead of silently doing nothing. */
  /**
   * External interrupt table of the Arduino AVR cores (ArduinoCore-avr variants/standard and variants/mega pins_arduino.h, opened):
   * standard (Uno, Nano, Pro Mini) 2 -> 0, 3 -> 1; Mega 2 -> 0, 3 -> 1, 18..21 -> 23 - pin. undefined for AVR boards whose variant is not modelled.
   */
  private avrIntTable(): Array<number | undefined> | undefined {
    if (this.boardDef.family !== 'avr8') return undefined;
    const k = this.boardDef.kind;
    if (k === 'arduino-uno' || k === 'arduino-nano' || k === 'arduino-pro-mini-5v' || k === 'arduino-pro-mini-3v3') return [2, 3];
    if (k === 'arduino-mega') return [2, 3, 21, 20, 19, 18];
    return undefined;
  }

  /** AVR boards without a modelled interrupt-number table (bare ATmega, ATtiny): say so, the value passes through unchanged. */
  private avrIntUnmodelled(name: string): void {
    if (this.boardDef.family === 'avr8' && !this.avrIntTable()) {
      this.libcFail(name, `the interrupt-number table of ${this.boardDef.kind} is not modelled (AVR takes an interrupt number, not a pin, and the number depends on the board variant); the value is used as a pin number`, 0);
    }
  }

  /**
   * Servo library semantics. AVR: arduino-libraries/Servo src/avr/Servo.cpp (544..2400 us, 4 us min/max resolution, write() below 544 is degrees,
   * read() = map(readMicroseconds() + 1, ...), a fresh servo reads 1500 + 2 us). ESP32: madhephaestus/ESP32Servo (500 us write threshold, attach clamps
   * min/max to 500..2500, read() = map(us, min, max, 0, 180), 0 and ignored writes while detached). ESP32Servo's timer-tick rounding is not modelled.
   */
  private invokeServo(obj: any, method: string, args: any[]): any {
    const avr = this.boardDef.family === 'avr8';
    const map = (x: number, a: number, b: number, c: number, d: number) => Math.trunc(((x - a) * (d - c)) / (b - a)) + c; // Arduino map(): C long division
    if (obj.smin === undefined) { obj.smin = 544; obj.smax = 2400; obj.active = false; obj.rd = avr ? 1502 : undefined; }
    const i8 = (v: number) => (v << 24) >> 24;
    const drive = (us: number) => {
      if (!obj.active || obj.pin < 0) return;
      const angle = Math.max(0, Math.min(180, ((us - obj.smin) / (obj.smax - obj.smin)) * 180));
      this.setGpioState(obj.pin, { mode: 'pwm', digitalHigh: true, pwmDuty: angle / 180 });
      this.callbacks.onServoAngle?.(obj.pin, angle);
    };
    const writeUs = (v: number) => {
      if (!avr && !obj.active) return; // ESP32Servo ignores writes while detached
      v = Math.max(obj.smin, Math.min(obj.smax, Math.trunc(v)));
      obj.rd = v;
      drive(v);
    };
    switch (method) {
      case 'attach': {
        obj.pin = Number(args[0] ?? 9);
        let mn = args.length >= 3 ? Math.trunc(Number(args[1])) : 544;
        let mx = args.length >= 3 ? Math.trunc(Number(args[2])) : 2400;
        if (avr) {
          obj.smin = 544 - i8(Math.trunc((544 - mn) / 4)) * 4;
          obj.smax = 2400 - i8(Math.trunc((2400 - mx) / 4)) * 4;
        } else {
          if (mn < 500) mn = 500;
          if (mx > 2500) mx = 2500;
          obj.smin = mn;
          obj.smax = mx;
        }
        obj.active = true;
        return 0;
      }
      case 'detach':
        obj.active = false;
        if (obj.pin >= 0) this.setGpioState(obj.pin, { mode: 'output', digitalHigh: false, pwmDuty: 0 });
        return 0;
      case 'attached': return obj.active ? 1 : 0;
      case 'write': {
        let v = Math.trunc(Number(args[0] ?? 90));
        if (v < (avr ? 544 : 500)) v = map(Math.max(0, Math.min(180, v)), 0, 180, obj.smin, obj.smax);
        writeUs(v);
        return 0;
      }
      case 'writeMicroseconds': writeUs(Number(args[0] ?? 1500)); return 0;
      case 'readMicroseconds': return avr ? obj.rd : obj.active && obj.rd !== undefined ? obj.rd : 0;
      case 'read': {
        if (!avr && !obj.active) return 0;
        if (!avr && obj.rd === undefined) return this.libcFail('Servo.read', 'read() before the first write() depends on the ESP32Servo timer width and is not modelled; 0 was used', 0);
        return map(avr ? obj.rd + 1 : obj.rd, obj.smin, obj.smax, 0, 180);
      }
      default:
        this.reportUnsupported(`Servo.${method}`);
        return 0;
    }
  }

  /**
   * Pins with a hardware timer on the Arduino AVR cores (digital_pin_to_timer_PGM in variants/standard and variants/mega pins_arduino.h, opened):
   * standard 3, 5, 6, 9, 10, 11; Mega 2..13 and 44..46. undefined for other boards (kept as before).
   */
  private avrPwmPins(): Set<number> | undefined {
    if (this.boardDef.family !== 'avr8') return undefined;
    const k = this.boardDef.kind;
    if (k === 'arduino-uno' || k === 'arduino-nano' || k === 'arduino-pro-mini-5v' || k === 'arduino-pro-mini-3v3') return new Set([3, 5, 6, 9, 10, 11]);
    if (k === 'arduino-mega') return new Set([2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 44, 45, 46]);
    if (k === 'arduino-leonardo') return new Set([3, 5, 6, 9, 10, 11, 13]); // variants/leonardo/pins_arduino.h digitalPinHasPWM
    if (/^sparkfun-pro-micro-/.test(k)) return new Set([3, 5, 6, 9, 10, 11, 13]); // variants/promicro/pins_arduino.h digital_pin_to_timer_PGM: TIMER0B 3, TIMER3A 5, TIMER4D 6, TIMER1A 9, TIMER1B 10, TIMER0A 11, TIMER4A 13
    return undefined;
  }

  /** True when a name used as an object is a declared-but-unmodelled library object (no value, or a bare 0 from an unparsed declaration). */
  private isUnmodelledObject(name: string, scope: Map<string, any>): boolean {
    if (scope.has(`\u0000ty:${name}`) || this.globalScope.has(`\u0000ty:${name}`) || scope.has(`\u0000wk:${name}`) || this.globalScope.has(`\u0000wk:${name}`)) return false; // a plain number variable
    return true;
  }

  private nvs = new Map<string, Map<string, { t: string; v: any }>>();

  /**
   * Preferences (Arduino-ESP32) over NVS: namespaced typed key/value pairs. Keys and namespaces are at most 15 characters
   * (ESP-IDF NVS docs, opened). A get of a different stored type returns the default, as nvs_get_* fails on a type
   * mismatch. Contents live for the simulation run only (real NVS flash keeps them across resets).
   */
  private invokePrefs(obj: { ns: string | null; ro: boolean }, method: string, args: any[]): any {
    const wrapInt = (t: string, x: number): number => {
      const n = Math.trunc(Number(x));
      switch (t) {
        case 'i8': return (n << 24) >> 24;
        case 'u8': return n & 0xff;
        case 'i16': return (n << 16) >> 16;
        case 'u16': return n & 0xffff;
        case 'i32': return n | 0;
        case 'u32': return n >>> 0;
        default: return n;
      }
    };
    const SIZES: Record<string, number> = { i8: 1, u8: 1, i16: 2, u16: 2, i32: 4, u32: 4, i64: 8, u64: 8, f: 4, d: 8 };
    const PUT: Record<string, string> = { putChar: 'i8', putUChar: 'u8', putShort: 'i16', putUShort: 'u16', putInt: 'i32', putUInt: 'u32', putLong: 'i32', putULong: 'u32', putLong64: 'i64', putULong64: 'u64', putFloat: 'f', putDouble: 'd', putBool: 'u8' };
    const GET: Record<string, string> = { getChar: 'i8', getUChar: 'u8', getShort: 'i16', getUShort: 'u16', getInt: 'i32', getUInt: 'u32', getLong: 'i32', getULong: 'u32', getLong64: 'i64', getULong64: 'u64', getFloat: 'f', getDouble: 'd', getBool: 'u8' };
    const store = (): Map<string, { t: string; v: any }> | null => (obj.ns === null ? null : this.nvs.get(obj.ns) ?? null);
    const keyOk = (k: unknown, what: string): k is string => {
      if (typeof k !== 'string' || k.length === 0 || k.length > 15) { this.libcFail(`Preferences.${what}`, 'NVS keys must be 1 to 15 characters (ESP-IDF NVS documentation); the call failed and returned its failure value', 0); return false; }
      return true;
    };
    switch (method) {
      case 'begin': {
        const ns = args[0];
        if (typeof ns !== 'string' || ns.length === 0 || ns.length > 15) { this.libcFail('Preferences.begin', 'a namespace must be 1 to 15 characters (ESP-IDF NVS documentation); begin returned false', 0); return 0; }
        if (obj.ns !== null) return 0; // begin() while already started fails and keeps the first namespace
        obj.ns = ns;
        obj.ro = !!args[1];
        if (!this.nvs.has(ns)) { if (obj.ro) { obj.ns = null; return 0; } this.nvs.set(ns, new Map()); }
        return 1;
      }
      case 'end': obj.ns = null; return 0;
      case 'clear': { const m = store(); if (!m || obj.ro) return 0; m.clear(); return 1; }
      case 'remove': { const m = store(); if (!m || obj.ro || !keyOk(args[0], 'remove')) return 0; return m.delete(args[0]) ? 1 : 0; }
      case 'isKey': { const m = store(); if (!m || !keyOk(args[0], 'isKey')) return 0; return m.has(args[0]) ? 1 : 0; }
      case 'putString': {
        const m = store();
        if (!m || obj.ro || !keyOk(args[0], 'putString')) return 0;
        const v = typeof args[1] === 'string' ? args[1] : Array.isArray(args[1]) ? (cStr(args[1]) ?? '') : String(args[1] ?? '');
        m.set(args[0], { t: 's', v });
        return v.length;
      }
      case 'getString': {
        const m = store();
        if (!m || !keyOk(args[0], 'getString')) return typeof args[1] === 'string' ? args[1] : '';
        const e = m.get(args[0]);
        if (Array.isArray(args[1])) {
          // getString(key, char* buf, maxLen): copies the text and its NUL, returns strlen+1, 0 when the buffer is too small
          const maxLen = Math.trunc(Number(args[2]));
          if (!e || e.t !== 's' || !(maxLen > e.v.length) || args[1].length <= e.v.length) return 0;
          const dst = args[1] as any[];
          for (let i = 0; i < e.v.length; i++) dst[i] = mkChar(e.v.charCodeAt(i) & 0xff);
          dst[e.v.length] = mkChar(0);
          return e.v.length + 1; // nvs_get_str length includes the zero terminator
        }
        return e && e.t === 's' ? e.v : typeof args[1] === 'string' ? args[1] : '';
      }
      case 'getStringLength': {
        const m = store();
        if (!m || !keyOk(args[0], 'getStringLength')) return 0;
        const e = m.get(args[0]);
        return e && e.t === 's' ? e.v.length + 1 : 0; // includes the zero terminator
      }
      case 'putBytes': {
        const m = store();
        const len = Math.trunc(Number(args[2]));
        if (!m || obj.ro || !keyOk(args[0], 'putBytes')) return 0;
        const esz = Array.isArray(args[1]) ? ((args[1] as any).__esz ?? 1) : 1;
        if (!Array.isArray(args[1]) || !(len >= 0) || len > args[1].length) return this.libcFail('Preferences.putBytes', 'the buffer is not an array of at least the given length; nothing was stored', 0);
        if (esz !== 1) return this.libcFail('Preferences.putBytes', 'only byte buffers are supported (uint8_t or char arrays); nothing was stored', 0);
        if (len === 0) return 0; // a zero-length put stores nothing
        m.set(args[0], { t: 'blob', v: (args[1] as any[]).slice(0, len).map((x) => (x instanceof CChar ? x.num() & 0xff : Number(x) & 0xff)) });
        return len;
      }
      case 'getBytesLength': {
        const m = store();
        if (!m || !keyOk(args[0], 'getBytesLength')) return 0;
        const e = m.get(args[0]);
        return e && e.t === 'blob' ? e.v.length : 0;
      }
      case 'getBytes': {
        const m = store();
        if (!m || !keyOk(args[0], 'getBytes')) return 0;
        const e = m.get(args[0]);
        const dst = args[1];
        const len = Math.trunc(Number(args[2]));
        if (!e || e.t !== 'blob') return 0;
        if (!Array.isArray(dst) || ((dst as any).__esz ?? 1) !== 1) return this.libcFail('Preferences.getBytes', 'the destination must be a byte buffer', 0);
        if (len < e.v.length || len > dst.length) return 0; // getBytes fails when the buffer is too small
        e.v.forEach((b: number, i: number) => { dst[i] = (dst as any).__chr ? mkChar(b) : b; });
        return e.v.length;
      }
      default: break;
    }
    if (Object.prototype.hasOwnProperty.call(PUT, method) && PUT[method]) {
      const t = PUT[method];
      const m = store();
      if (!m || obj.ro || !keyOk(args[0], method)) return 0;
      let v: any = args[1] instanceof CChar ? args[1].num() : args[1];
      if (t === 'i64' || t === 'u64') return this.libcFail(`Preferences.${method}`, '64-bit values are not modelled (JavaScript numbers are exact only to 53 bits); nothing was stored', 0);
      if (t === 'f' || t === 'd') {
        // putFloat/putDouble store a blob of the raw little-endian bytes (4 or 8)
        const dv = new DataView(new ArrayBuffer(SIZES[t]));
        if (t === 'f') dv.setFloat32(0, Number(v), true); else dv.setFloat64(0, Number(v), true);
        m.set(args[0], { t: 'blob', v: Array.from(new Uint8Array(dv.buffer)) });
        return SIZES[t];
      }
      if (method === 'putBool') v = v ? 1 : 0;
      else v = wrapInt(t, v);
      m.set(args[0], { t, v });
      return SIZES[t];
    }
    if (Object.prototype.hasOwnProperty.call(GET, method) && GET[method]) {
      const t = GET[method];
      if (t === 'i64' || t === 'u64') return this.libcFail(`Preferences.${method}`, '64-bit values are not modelled; 0 was returned', 0);
      const m = store();
      const def = args[1] instanceof CChar ? args[1].num() : args[1];
      const dflt = def === undefined ? 0 : method === 'getBool' ? (def ? 1 : 0) : t === 'f' || t === 'd' ? Number(def) : wrapInt(t, def);
      if (!m || !keyOk(args[0], method)) return dflt;
      const e = m.get(args[0]);
      if (t === 'f' || t === 'd') {
        if (!e || e.t !== 'blob' || e.v.length !== SIZES[t]) return dflt;
        const dv = new DataView(new Uint8Array(e.v).buffer);
        return t === 'f' ? dv.getFloat32(0, true) : dv.getFloat64(0, true);
      }
      if (method === 'getBool') return e && e.t === 'u8' ? (e.v === 1 ? 1 : 0) : dflt; // getUChar(key, default) == 1
      return e && e.t === t ? e.v : dflt;
    }
    this.reportUnsupported(`Preferences.${method}`);
    return 0;
  }

  /** math.<name>(...) in MicroPython, wired from py/modmath.c (master, read 2026-12-05; the v1.30.0-preview tag itself was not read). A one- or two-number function raises ValueError("math domain error") when the result is NaN from non-NaN input or infinite from finite input, as math_generic_1 and math_generic_2 do. Only names that take plain numbers are wired; anything else reports ok:false so the existing notice stays. floor, ceil and trunc of inf or NaN raise the int-conversion errors of py/objint.c; degrees and radians have no check on the board (they multiply and return, so degrees(1e308) is inf). */
  private mpyMathCall(name: string, args: any[]): { ok: boolean; v?: any } {
    if (!args.every((a) => typeof a === 'number' || typeof a === 'boolean')) return { ok: false };
    const x = args.length > 0 ? Number(args[0]) : NaN;
    const y = args.length > 1 ? Number(args[1]) : NaN;
    const bad = (): { ok: boolean; v?: any } => ({ ok: true, v: this.pyErr('ValueError', 'math domain error') });
    const g1 = (f: (a: number) => number): { ok: boolean; v?: any } => { const r = f(x); return (Number.isNaN(r) && !Number.isNaN(x)) || (Math.abs(r) === Infinity && Math.abs(x) !== Infinity) ? bad() : { ok: true, v: r }; };
    const g2 = (f: (a: number, b: number) => number): { ok: boolean; v?: any } => { const r = f(x, y); return (Number.isNaN(r) && !Number.isNaN(x) && !Number.isNaN(y)) || (Math.abs(r) === Infinity && Math.abs(x) !== Infinity && Math.abs(y) !== Infinity) ? bad() : { ok: true, v: r }; };
    const one: Record<string, (a: number) => number> = {
      sqrt: Math.sqrt, exp: Math.exp, sin: Math.sin, cos: Math.cos, tan: Math.tan, asin: Math.asin, acos: Math.acos, atan: Math.atan, fabs: Math.abs,
    };
    if (args.length === 1 && (name === 'degrees' || name === 'radians')) return { ok: true, v: name === 'degrees' ? x * (180 / Math.PI) : x * (Math.PI / 180) };
    if (args.length === 1 && one[name]) return g1(one[name]);
    if (args.length === 1 && ['floor', 'ceil', 'trunc'].includes(name)) return Number.isFinite(x) ? { ok: true, v: Math[name as 'floor' | 'ceil' | 'trunc'](x) } : { ok: true, v: Number.isNaN(x) ? this.pyErr('ValueError', "can't convert NaN to int") : this.pyErr('OverflowError', "can't convert inf to int") }; // mp_obj_new_int_from_float in py/objint.c
    if (args.length === 1 && name === 'isnan') return { ok: true, v: Number.isNaN(x) };
    if (args.length === 1 && name === 'isinf') return { ok: true, v: x === Infinity || x === -Infinity };
    if (args.length === 1 && name === 'isfinite') return { ok: true, v: Number.isFinite(x) };
    if (args.length === 2 && name === 'atan2') return g2(Math.atan2);
    if (args.length === 2 && name === 'fmod') return g2((a, b) => (b === Infinity || b === -Infinity ? (Math.abs(a) === Infinity ? NaN : a) : a % b));
    if (args.length === 2 && name === 'copysign') return g2((a, b) => (b < 0 || Object.is(b, -0) ? -1 : 1) * Math.abs(a));
    if (args.length === 2 && name === 'pow') return g2((a, b) => (a === 1 || b === 0 ? 1 : a === -1 && Math.abs(b) === Infinity ? 1 : Math.pow(a, b)));
    if ((args.length === 1 || args.length === 2) && name === 'log') {
      if (x <= 0) return bad();
      const l = Math.log(x);
      if (args.length === 1) return { ok: true, v: l };
      if (y <= 0) return bad();
      if (y === 1) return { ok: true, v: this.pyErr('ZeroDivisionError', 'divide by zero') };
      return { ok: true, v: l / Math.log(y) };
    }
    return { ok: false };
  }

  /** math.isclose(a, b, rel_tol=1e-9, abs_tol=0) as py/modmath.c has it: the tolerances are keyword-only, a negative one is ValueError("math domain error"), a == b is True, an infinite difference is False, otherwise True when the difference is within abs_tol or within rel_tol of either number. */
  private mpyIsclose(argNodes: ExprNode[], scope: Map<string, any>): any {
    const { pos, kw } = this.mpyArgs(argNodes, scope);
    const isNum = (v: any): boolean => typeof v === 'number' || typeof v === 'boolean';
    if (pos.length !== 2 || !pos.every(isNum) || Object.keys(kw).some((k) => k !== 'rel_tol' && k !== 'abs_tol') || !Object.values(kw).every(isNum)) {
      return this.libcFail('math.isclose', 'this call form (other than two numbers and the rel_tol= and abs_tol= keywords) is not modelled; 0 was returned', 0);
    }
    const a = Number(pos[0]);
    const b = Number(pos[1]);
    const rel = kw.rel_tol === undefined ? 1e-9 : Number(kw.rel_tol);
    const abs = kw.abs_tol === undefined ? 0 : Number(kw.abs_tol);
    if (rel < 0 || abs < 0) return this.pyErr('ValueError', 'math domain error');
    if (a === b) return true;
    const d = Math.abs(a - b);
    if (d === Infinity) return false;
    return d <= abs || d <= Math.abs(rel * a) || d <= Math.abs(rel * b);
  }

  private reportUnsupported(name: string): void {
    this.fbCount++;
    if (C_TYPE_KEYWORDS.has(name) || this.unsupportedSeen.has(name)) return;
    this.unsupportedSeen.add(name);
    this.callbacks.onProtocolEvent({
      bus: 'Sim',
      boardId: this.board.id,
      summary: `${name}() is not implemented in the simulator`,
      detail: 'The call returned 0 and did nothing. The simulator did not model this fully, so the result may differ from python3.',
    });
  }

  private nextRandom(): number {
    if (this.rngState === null) return Math.random();
    // mulberry32: small, deterministic, good enough for randomSeed() repeatability
    this.rngState = (this.rngState + 0x6d2b79f5) >>> 0;
    let t = this.rngState;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  }

  private ledcDrive(gpio: number, duty: number, bits: number, freq?: number): void {
    const norm = Math.max(0, Math.min(1, duty / 2 ** bits));
    this.setGpioState(gpio, { mode: 'pwm', digitalHigh: norm >= 0.5, pwmDuty: norm });
    this.callbacks.onProtocolEvent({
      bus: 'PWM',
      boardId: this.board.id,
      summary: `LEDC GPIO${gpio} -> ${Math.round(norm * 100)}%`,
      detail: `duty=${duty}/${2 ** bits}${freq ? `, ${freq} Hz` : ''}`,
    });
  }

  /** Arduino ledc*: the first argument is a pin (core 3.x, after ledcAttach) or a channel (core 2.x). */
  private ledcResolve(x: number): { ch: number; setup: { freq: number; bits: number; pin: number } } | undefined {
    const ch = this.ledcPinChannel.has(x) ? this.ledcPinChannel.get(x)! : x;
    const setup = this.ledcArduino.get(ch);
    return setup ? { ch, setup } : undefined;
  }

  /** Arduino core and ESP-IDF calls with real behaviour. Returns undefined when the name is not handled here. */
  private invokeCoreExtras(name: string, args: any[]): any {
    const n = (i: number) => Number(args[i] ?? 0);
    switch (name) {
      // ---- math ----
      case 'abs': return Math.abs(n(0));
      case 'min': return args.length > 2 ? Math.min(...args.map((_, i) => n(i))) : Math.min(n(0), n(1)); // Python min(a, b, c, ...) takes every argument; the Arduino macro takes two
      case 'max': return args.length > 2 ? Math.max(...args.map((_, i) => n(i))) : Math.max(n(0), n(1));
      case 'sq': return n(0) * n(0);
      case 'round': case 'roundf': return n(0) < 0 ? -Math.round(-n(0)) : Math.round(n(0));
      case 'trunc': case 'truncf': return Math.trunc(n(0));
      case 'tan': case 'tanf': return Math.tan(n(0));
      case 'atan': return Math.atan(n(0));
      case 'atan2': return Math.atan2(n(0), n(1));
      case 'asin': return Math.asin(n(0));
      case 'acos': return Math.acos(n(0));
      case 'log': case 'logf': return Math.log(n(0));
      case 'log10': return Math.log10(n(0));
      case 'exp': case 'expf': return Math.exp(n(0));
      case 'fmod': return n(0) % n(1);
      case 'cbrt': return Math.cbrt(n(0));
      case 'radians': return (n(0) * Math.PI) / 180;
      case 'degrees': return (n(0) * 180) / Math.PI;
      case 'touchRead': return this.touchValues.get(n(0)) ?? 20000;
      case 'temperatureRead': return this.tempC;
      // ---- libc basics (byte view of the interpreter's value model: strings, number arrays tagged with their element size) ----
      case 'strlen': { const t = cStr(args[0]); return t === null ? this.libcFail(name, 'argument is not a string or char array', 0) : t.length; }
      case 'strnlen': { const t = cStr(args[0]); return t === null ? this.libcFail(name, 'argument is not a string or char array', 0) : Math.min(t.length, n(1)); }
      case 'strcmp': case 'strncmp': case 'strcasecmp': case 'strncasecmp': {
        let a = cStr(args[0]), b = cStr(args[1]);
        if (a === null || b === null) return this.libcFail(name, 'argument is not a string or char array; returned 1 (not equal)', 1);
        if (name.includes('case')) { a = a.toLowerCase(); b = b.toLowerCase(); }
        if (name.startsWith('strn')) { a = a.slice(0, n(2)); b = b.slice(0, n(2)); }
        for (let i = 0; i <= Math.max(a.length, b.length); i++) {
          const x = i < a.length ? a.charCodeAt(i) : 0, y = i < b.length ? b.charCodeAt(i) : 0;
          if (x !== y) return x - y;
        }
        return 0;
      }
      case 'memcmp': {
        const len = n(2);
        const a = byteList(args[0]), b = byteList(args[1]);
        if (!a || !b || a.length < len || b.length < len) return this.libcFail(name, 'needs integer arrays or strings with at least n bytes (floats, structs and pointers are not supported); returned 1 (not equal)', 1);
        for (let i = 0; i < len; i++) if (a[i] !== b[i]) return a[i] - b[i];
        return 0;
      }
      case 'memcpy': case 'memmove': {
        const len = n(2);
        const src = byteList(args[1]);
        if (!src || src.length < len) return this.libcFail(name, 'source must be an integer array or string with at least n bytes', 0);
        return writeBytes(args[0], src.slice(0, len), 0) ? args[0] : this.libcFail(name, 'destination must be an integer array that fits n bytes (n a multiple of the element size)', 0);
      }
      case 'memset': {
        const len = n(2);
        // Validate against the destination before allocating: memset(buf, 0, 1e9) must fail fast, not build a 1e9-element array.
        const dstBytes = Array.isArray(args[0]) ? args[0].length * ((args[0] as any).__esz ?? 4) : 0;
        if (!(len >= 0 && len <= dstBytes)) return this.libcFail(name, 'destination must be an integer array that fits n bytes (n a multiple of the element size)', 0);
        return writeBytes(args[0], new Array(len).fill(n(1) & 0xff), 0) ? args[0] : this.libcFail(name, 'destination must be an integer array that fits n bytes (n a multiple of the element size)', 0);
      }
      case 'itoa': case 'ltoa': case 'utoa': case 'ultoa': {
        // avr-libc and newlib itoa: a sign only in base 10 for itoa/ltoa, else the value as unsigned; arduino-esp32's own ltoa (stdlib_noniso.c, opened)
        // signs in any base 2..16 and ultoa is unsigned. Digits are lowercase. A bad base gives an empty string.
        const dst = args[1];
        const base = Math.trunc(n(2));
        const isLong = name === 'ltoa' || name === 'ultoa';
        const bits = isLong ? 32 : this.intBits;
        const esp = this.boardDef.family !== 'avr8';
        const maxBase = isLong && esp ? 16 : 36;
        if (!Array.isArray(dst) || ((dst as any).__esz ?? 1) !== 1) return this.libcFail(name, 'destination must be a char array', 0);
        let text = '';
        if (base >= 2 && base <= maxBase) {
          const raw = Math.trunc(n(0));
          const mod = 2 ** bits;
          const signed = name === 'itoa' || name === 'ltoa';
          const sv = signed ? ((raw % mod) + mod + mod / 2) % mod - mod / 2 : 0; // wrap to the signed type
          const uv = ((raw % mod) + mod) % mod; // wrap to the unsigned type
          if (signed && sv < 0 && (base === 10 || (isLong && esp))) text = '-' + Math.abs(sv).toString(base);
          else text = uv.toString(base);
        }
        if (text.length + 1 > dst.length) return this.libcFail(name, `would write ${text.length + 1} bytes into a ${dst.length}-byte buffer; nothing was written`, 0);
        for (let i = 0; i < text.length; i++) dst[i] = (dst as any).__chr ? mkChar(text.charCodeAt(i)) : text.charCodeAt(i);
        dst[text.length] = 0;
        return base >= 2 && base <= maxBase || (isLong && esp) ? dst : 0; // arduino-esp32 ltoa/ultoa write "" and return the buffer for a bad base; the others return NULL (UNVERIFIED for avr-libc)
      }
      case 'dtostrf': {
        // dtostrf(val, width, prec, buf): fixed notation, right-justified to width (a negative width left-justifies)
        const dst = args[3];
        if (!Array.isArray(dst) || ((dst as any).__esz ?? 1) !== 1) return this.libcFail(name, 'destination must be a char array', 0);
        const w = Math.trunc(n(1));
        let text: string;
        if (this.boardDef.family !== 'avr8') {
          // arduino-esp32 stdlib_noniso.c (opened): the same steps in doubles. nan/inf are bare, a negative width pads nothing,
          // the value gets +0.5 unit of the last digit and the digits are cut one at a time. prec is an unsigned int there.
          const rawPrec = Math.trunc(n(2));
          if (!(rawPrec >= 0 && rawPrec <= 40)) return this.libcFail(name, 'the precision must be between 0 and 40 (the library takes an unsigned int, so a negative one would loop for billions of digits and overflow the buffer)', 0);
          let num = n(0);
          if (Number.isNaN(num)) text = 'nan';
          else if (!Number.isFinite(num)) text = 'inf';
          else {
            const neg = num < 0;
            let fillme = w - (rawPrec > 0 ? rawPrec + 1 : 0) - (neg ? 1 : 0);
            if (neg) num = -num;
            let rounding = 2.0;
            for (let i = 0; i < rawPrec; i++) rounding *= 10.0;
            num += 1.0 / rounding;
            let tenpow = 1.0;
            let digitcount = 1;
            while (num >= 10.0 * tenpow) { tenpow *= 10.0; digitcount++; }
            num /= tenpow;
            fillme -= digitcount;
            text = ' '.repeat(Math.max(0, fillme)) + (neg ? '-' : '');
            let left = digitcount + rawPrec;
            while (left-- > 0) {
              let digit = Math.trunc(num);
              if (digit > 9) digit = 9;
              text += String(digit);
              if (left === rawPrec && rawPrec > 0) text += '.';
              num -= digit;
              num *= 10.0;
            }
          }
        } else {
          const rawPrec = Math.trunc(n(2));
          if (!(rawPrec >= 0 && rawPrec <= 40)) return this.libcFail(name, 'the precision must be between 0 and 40 (the library takes an unsigned char; a larger one would overflow the buffer)', 0);
          const v = n(0);
          if (Number.isNaN(v)) text = 'nan';
          else if (!Number.isFinite(v)) text = v > 0 ? 'inf' : '-inf';
          else text = avrDtostrf(v, rawPrec);
          if (Math.abs(w) > text.length) text = w < 0 ? text.padEnd(-w) : text.padStart(w);
        }
        if (text.length + 1 > dst.length) return this.libcFail(name, `would write ${text.length + 1} bytes into a ${dst.length}-byte buffer; nothing was written`, 0);
        for (let i = 0; i < text.length; i++) dst[i] = (dst as any).__chr ? mkChar(text.charCodeAt(i)) : text.charCodeAt(i);
        dst[text.length] = 0;
        return dst;
      }
      case 'sprintf': case 'snprintf': case 'sprintf_P': case 'snprintf_P': {
        const sized = name.startsWith('snprintf');
        const dst = args[0];
        const fmt = cStr(args[sized ? 2 : 1]);
        if (!Array.isArray(dst) || ((dst as any).__esz ?? 1) !== 1 || fmt === null) return this.libcFail(name, 'destination must be a char array and the format a string', 0);
        const cap = sized ? Math.trunc(n(1)) : Infinity;
        const fargs = args.slice(sized ? 3 : 2).map((a: unknown) => (a instanceof CChar ? a.num() : Array.isArray(a) ? (cStr(a) ?? '') : a));
        const text = formatPrintf(fmt, fargs, this.intBits, this.boardDef.family === 'avr8');
        const room = sized ? Math.max(0, Math.min(cap - 1, dst.length - 1)) : dst.length - 1;
        if (!sized && text.length > room) return this.libcFail(name, `would write ${text.length + 1} bytes into a ${dst.length}-byte buffer; nothing was written`, 0);
        if (sized && cap > dst.length) return this.libcFail(name, `size argument ${cap} is larger than the ${dst.length}-byte buffer; nothing was written`, 0);
        if (cap === 0) return text.length;
        const out = text.slice(0, room);
        for (let i = 0; i < out.length; i++) dst[i] = (dst as any).__chr ? mkChar(out.charCodeAt(i)) : out.charCodeAt(i);
        dst[out.length] = 0;
        return text.length;
      }
      case 'strcpy': case 'strncpy': case 'strcat': case 'strncat': {
        const dst = args[0], src = cStr(args[1]);
        if (!Array.isArray(dst) || src === null || ((dst as any).__esz ?? 1) !== 1) return this.libcFail(name, 'destination must be a char array (a string literal buffer cannot be changed in place) and source a string or char array', 0);
        const append = name === 'strcat' || name === 'strncat';
        const start = append ? (cStr(dst) ?? '').length : 0;
        const limit = name === 'strcpy' || name === 'strcat' ? Infinity : n(2);
        const text = src.slice(0, limit);
        const total = start + text.length + (name === 'strncpy' ? Math.max(0, limit - text.length) : 1);
        const need = name === 'strncpy' ? Math.max(limit, 0) : total;
        if (need > dst.length) return this.libcFail(name, `would write ${need} bytes into a ${dst.length}-byte buffer; nothing was written`, 0);
        for (let i = 0; i < text.length; i++) dst[start + i] = (dst as any).__chr ? mkChar(text.charCodeAt(i)) : text.charCodeAt(i);
        if (name === 'strncpy') for (let i = text.length; i < limit; i++) dst[i] = 0;
        else dst[start + text.length] = 0;
        return dst;
      }
      case 'atoi': case 'atol': { const t = cStr(args[0]); if (t === null) return this.libcFail(name, 'argument is not a string or char array', 0); const m = /^\s*[-+]?\d+/.exec(t); return m ? Math.trunc(Number(m[0])) : 0; }
      case 'atof': { const t = cStr(args[0]); if (t === null) return this.libcFail(name, 'argument is not a string or char array', 0); const m = /^\s*[-+]?(\d+\.?\d*|\.\d+)([eE][-+]?\d+)?/.exec(t); return m ? Number(m[0]) : 0; }
      case 'toupper': { const c = charCode(args[0]); return c >= 97 && c <= 122 ? c - 32 : c; }
      case 'tolower': { const c = charCode(args[0]); return c >= 65 && c <= 90 ? c + 32 : c; }
      case 'isdigit': { const c = charCode(args[0]); return c >= 48 && c <= 57 ? 1 : 0; }
      case 'isalpha': { const c = charCode(args[0]); return (c >= 65 && c <= 90) || (c >= 97 && c <= 122) ? 1 : 0; }
      case 'isalnum': { const c = charCode(args[0]); return (c >= 48 && c <= 57) || (c >= 65 && c <= 90) || (c >= 97 && c <= 122) ? 1 : 0; }
      case 'isupper': { const c = charCode(args[0]); return c >= 65 && c <= 90 ? 1 : 0; }
      case 'islower': { const c = charCode(args[0]); return c >= 97 && c <= 122 ? 1 : 0; }
      case 'isspace': { const c = charCode(args[0]); return c === 32 || (c >= 9 && c <= 13) ? 1 : 0; }
      case 'isxdigit': { const c = charCode(args[0]); return (c >= 48 && c <= 57) || (c >= 65 && c <= 70) || (c >= 97 && c <= 102) ? 1 : 0; }
      case 'isprint': { const c = charCode(args[0]); return c >= 32 && c <= 126 ? 1 : 0; }
      case 'ispunct': { const c = charCode(args[0]); return c > 32 && c <= 126 && !/[A-Za-z0-9]/.test(String.fromCharCode(c)) ? 1 : 0; }
      // pointer-returning string search: no pointers in this interpreter, so say so instead of returning NULL
      case 'strchr': case 'strrchr': case 'strstr': case 'strtok': case 'strdup': case 'memchr':
        return this.libcFail(name, 'returns a pointer, which this interpreter cannot represent; returned 0 (NULL)', 0);
      case 'strtol': case 'strtoul': case 'strtod': case 'sscanf': case 'strncasestr':
        return this.libcFail(name, 'not implemented; returned 0', 0);
      // ---- bits ----
      case 'bitRead': return (n(0) >>> n(1)) & 1;
      case 'lowByte': return n(0) & 0xff;
      case 'highByte': return (n(0) >>> 8) & 0xff;
      // ---- random ----
      case 'randomSeed': this.rngState = n(0) >>> 0; return 0;
      case 'random': {
        const lo = args.length >= 2 ? n(0) : 0;
        const hi = args.length >= 2 ? n(1) : n(0);
        if (hi <= lo) return lo;
        return lo + Math.floor(this.nextRandom() * (hi - lo));
      }
      // ---- interrupts ----
      case 'digitalPinToInterrupt': {
        const t = this.avrIntTable();
        this.avrIntUnmodelled('digitalPinToInterrupt');
        return t ? t.indexOf(Math.trunc(n(0))) : n(0); // NOT_AN_INTERRUPT is -1
      }
      case 'detachInterrupt': case 'gpio_isr_handler_remove': {
        const t = name === 'detachInterrupt' ? this.avrIntTable() : undefined;
        if (name === 'detachInterrupt') this.avrIntUnmodelled('detachInterrupt');
        const pin = t ? t[Math.trunc(n(0))] : n(0);
        if (pin !== undefined) this.isrs.delete(pin);
        return 0;
      }
      case 'noInterrupts': case 'interrupts': case 'cli': case 'sei': case 'gpio_install_isr_service': case 'gpio_uninstall_isr_service':
      case 'gpio_intr_enable': case 'gpio_intr_disable': return 0;
      case 'gpio_set_intr_type': this.intrType.set(n(0), n(1)); { const r = this.isrs.get(n(0)); if (r) r.mask = this.isrMask(n(1)); } return 0;
      // ---- chip info ----
      case 'getCpuFrequencyMhz': return this.configuredCpuMhz();
      // ---- ADC (Arduino) ----
      case 'analogReadResolution': case 'analogSetWidth':
        if (this.boardDef.family === 'avr8') { this.eepromNote('adc-res-avr', `${name}() does not exist on classic AVR boards`, 'The Uno, Nano and Mega cores have a fixed 10 bit analogRead; this call does not compile on real hardware. The simulator ignores it.'); return 0; }
        this.adcReadBits = Math.max(1, Math.min(16, n(0))); return 0;
      case 'analogSetAttenuation': this.adcDefaultAtten = Math.max(0, Math.min(3, n(0))); this.adcAtten.clear(); return 0;
      case 'analogSetPinAttenuation': this.adcAtten.set(this.adcPin(n(0))?.id ?? String(n(0)), Math.max(0, Math.min(3, n(1)))); return 0;
      case 'analogReadMilliVolts': {
        const v = this.adcVolts(n(0)) * 1000;
        const cap = this.isS3() ? S3_ADC_RANGE_MV[this.adcAttenOf(n(0))] : this.boardDef.operatingVoltage * 1000;
        return Math.round(Math.max(0, Math.min(cap, v)));
      }
      // ---- ADC (ESP-IDF) ----
      case 'adc1_config_width': this.idfAdcBits = 9 + Math.max(0, Math.min(3, n(0))); return 0;
      case 'adc1_config_channel_atten': { const gp = this.idfChannelPin(n(0)); this.adcAtten.set(this.adcPin(gp)?.id ?? String(gp), Math.max(0, Math.min(3, n(1)))); return 0; }
      case 'adc1_get_raw': return this.scaleAdcBits(this.readAnalogRaw12(this.idfChannelPin(n(0))), this.idfAdcBits);
      // Known limit: the requested unit (ADC_UNIT_1 or ADC_UNIT_2) is discarded; every channel is looked up across the whole board, so a channel number is read as ADC1 first.
      case 'adc_oneshot_new_unit': if (args[1] && args[1].__ref) args[1].set({ __adcUnit: true }); return 0;
      case 'adc_oneshot_config_channel': {
        const cfg = (args[2] && typeof args[2] === 'object' ? args[2] : {}) as Record<string, any>;
        const gp = this.idfChannelPin(n(1));
        const id = this.adcPin(gp)?.id ?? String(gp);
        this.adcAtten.set(id, Math.max(0, Math.min(3, Number(cfg.atten ?? 3))));
        const bw = Number(cfg.bitwidth ?? 0);
        this.oneshotBits.set(id, bw >= 9 && bw <= 12 ? bw : 12);
        return 0;
      }
      case 'adc_oneshot_read': {
        const gp = this.idfChannelPin(n(1));
        const id = this.adcPin(gp)?.id ?? String(gp);
        const raw = this.scaleAdcBits(this.readAnalogRaw12(gp), this.oneshotBits.get(id) ?? 12);
        if (args[2] && args[2].__ref) args[2].set(raw);
        return 0;
      }
      // ---- LEDC (Arduino) ----
      case 'ledcSetup': {
        const ch = n(0);
        this.ledcArduino.set(ch, { freq: n(1), bits: Math.max(1, Math.min(14, n(2))), pin: -1 });
        return n(1);
      }
      case 'ledcAttachPin': {
        const setup = this.ledcArduino.get(n(1));
        if (setup) setup.pin = n(0);
        return 0;
      }
      case 'ledcAttach': {
        const pin = n(0);
        const ch = this.ledcPinChannel.get(pin) ?? this.ledcArduino.size;
        this.ledcArduino.set(ch, { freq: n(1), bits: Math.max(1, Math.min(14, n(2))), pin });
        this.ledcPinChannel.set(pin, ch);
        return 1;
      }
      case 'ledcAttachChannel': {
        this.ledcArduino.set(n(3), { freq: n(1), bits: Math.max(1, Math.min(14, n(2))), pin: n(0) });
        this.ledcPinChannel.set(n(0), n(3));
        return 1;
      }
      case 'ledcWrite': {
        const r = this.ledcResolve(n(0));
        if (!r || r.setup.pin < 0) return 0;
        // arduino-esp32 master esp32-hal-ledc.c ledcWrite: duty is a uint32 and is clamped to [0, 2^resolution] with a warning
        const maxDuty = 2 ** r.setup.bits;
        let duty = Math.trunc(n(1)) >>> 0;
        if (duty > maxDuty) {
          if (!this.unsupportedSeen.has(`ledcclamp:${r.ch}`)) {
            this.unsupportedSeen.add(`ledcclamp:${r.ch}`);
            this.callbacks.onProtocolEvent({ bus: 'Sim', boardId: this.board.id, summary: `ledcWrite duty ${duty} was adjusted to ${maxDuty}`, detail: `The duty cannot exceed 2^resolution (${r.setup.bits} bits). A negative value counts as a very large unsigned number, so it clamps to the maximum.` });
          }
          duty = maxDuty;
        }
        this.ledcChannels.set(r.ch, { gpio: r.setup.pin, duty, resolutionBits: r.setup.bits });
        this.ledcDrive(r.setup.pin, duty, r.setup.bits, r.setup.freq);
        return 0;
      }
      case 'ledcWriteTone': {
        const r = this.ledcResolve(n(0));
        if (!r || r.setup.pin < 0) return 0;
        r.setup.freq = n(1);
        this.ledcChannels.set(r.ch, { gpio: r.setup.pin, duty: 2 ** (r.setup.bits - 1), resolutionBits: r.setup.bits });
        if (n(1) <= 0) {
          this.setGpioState(r.setup.pin, { mode: 'output', digitalHigh: false, pwmDuty: 0 });
          this.callbacks.onBuzzerFreq?.(0);
          return 0;
        }
        this.ledcDrive(r.setup.pin, 2 ** (r.setup.bits - 1), r.setup.bits, n(1));
        this.callbacks.onBuzzerFreq?.(n(1));
        return n(1);
      }
      case 'ledcRead': { const r = this.ledcResolve(n(0)); return r ? this.ledcChannels.get(r.ch)?.duty ?? 0 : 0; }
      case 'ledcReadFreq': { const r = this.ledcResolve(n(0)); return r ? r.setup.freq : 0; }
      case 'ledcDetach': case 'ledcDetachPin': {
        const pin = this.ledcPinChannel.has(n(0)) ? n(0) : this.ledcArduino.get(n(0))?.pin ?? -1;
        if (pin >= 0) this.setGpioState(pin, { mode: 'input', digitalHigh: false, pwmDuty: 0 });
        return 0;
      }
      // ---- LEDC (ESP-IDF): the duty range is 2^duty_resolution of the channel's timer ----
      case 'ledc_timer_config': {
        const t = args[0];
        if (t && typeof t === 'object') this.ledcTimers.set(Number(t.timer_num ?? 0), { bits: Number(t.duty_resolution ?? 8) || 8, freq: Number(t.freq_hz ?? 0) });
        return 0;
      }
      case 'ledc_channel_config': {
        const ch = args[0];
        if (ch && typeof ch === 'object') {
          const timer = this.ledcTimers.get(Number(ch.timer_sel ?? 0));
          this.ledcChannels.set(Number(ch.channel ?? 0), { gpio: Number(ch.gpio_num ?? 2), duty: Number(ch.duty ?? 0), resolutionBits: timer?.bits ?? 8 });
        }
        return 0;
      }
      case 'ledc_set_duty': {
        const entry = this.ledcChannels.get(n(1));
        if (entry) entry.duty = n(2);
        return 0;
      }
      case 'ledc_update_duty': {
        const entry = this.ledcChannels.get(n(1));
        if (entry) this.ledcDrive(entry.gpio, entry.duty, entry.resolutionBits);
        return 0;
      }
      default:
        return undefined;
    }
  }

  /**
   * String(x[, base or decimals]) per ArduinoCore-avr and arduino-esp32 WString.cpp: ints use itoa/ltoa (lowercase digits; AVR gives a sign only in base 10,
   * ESP32 a sign in any base), floats use dtostrf(value, decimals + 2, decimals) with 2 decimals by default, a char is itself, a string is copied.
   */
  private stringCtor(args: any[]): string {
    if (args.length === 0) return '';
    const v = args[0];
    const opt = args[1];
    if (typeof v === 'string') return v;
    if (Array.isArray(v) && (v as any).__esz === 1) return cStr(v) ?? '';
    if (v instanceof CChar && opt === undefined) return String.fromCharCode(v.code);
    const isF = v instanceof CFloat || (typeof v === 'number' && !Number.isInteger(v));
    const num = v instanceof CFloat ? v.v : v instanceof CChar ? v.num() : Number(v);
    if (isF) {
      const d = Math.max(0, Math.min(typeof opt === 'number' ? Math.trunc(opt) : 2, 20));
      const body = Number.isFinite(num) ? num.toFixed(d) : Number.isNaN(num) ? 'nan' : num > 0 ? 'inf' : '-inf';
      return body.padStart(d + 2, ' ');
    }
    if (typeof v !== 'number' && !(v instanceof CChar)) {
      this.eepromNote('string-ctor', 'String(x) of this value type is not supported', 'The simulator returned an empty String. String() supports numbers, chars, strings and char arrays.');
      return '';
    }
    const base = typeof opt === 'number' && opt >= 2 && opt <= 16 ? Math.trunc(opt) : 10;
    const n = Math.trunc(num);
    if (base === 10) return String(n);
    if (n < 0 && this.boardDef.family !== 'avr8') return '-' + Math.abs(n).toString(base); // arduino-esp32 ltoa: sign in any base (itoa of a negative int in a non-decimal base is UNVERIFIED)
    const bits = this.boardDef.family === 'avr8' ? this.intBits : 32;
    return (n < 0 ? (bits === 16 ? n & 0xffff : n >>> 0) : n).toString(base); // avr-libc itoa: sign only in base 10; lowercase digits
  }

  /** Python str methods with Python results (they return a new value; text is immutable). Anything else is loud. */
  private invokePyStr(str: string, method: string, args: any[]): any {
    const txt = (v: any): string | undefined => (typeof v === 'string' ? v : v instanceof CChar ? String.fromCharCode(v.num()) : undefined);
    const a0 = txt(args[0]);
    const bad = (why: string): any => this.libcFail(`str.${method}`, `${why}; 0 was returned`, 0);
    const ws = /^[ \t\n\r\f\v]+|[ \t\n\r\f\v]+$/g;
    switch (method) {
      case 'upper': { if (args.length) return bad('upper() takes no arguments (TypeError in MicroPython)'); const u = str.toUpperCase(); return u.length > MAX_PY_LIST ? this.libcFail('str.upper', `the result would be longer than ${MAX_PY_LIST} characters; the text was left unchanged`, str) : u; }
      case 'lower': { if (args.length) return bad('lower() takes no arguments (TypeError in MicroPython)'); const u = str.toLowerCase(); return u.length > MAX_PY_LIST ? this.libcFail('str.lower', `the result would be longer than ${MAX_PY_LIST} characters; the text was left unchanged`, str) : u; }
      case 'strip': case 'lstrip': case 'rstrip': {
        if (args.length) { if (a0 === undefined) return bad('the argument must be text (TypeError in MicroPython)'); const set = new Set(a0); let i = 0; let j = str.length; if (method !== 'rstrip') while (i < j && set.has(str[i])) i++; if (method !== 'lstrip') while (j > i && set.has(str[j - 1])) j--; return str.slice(i, j); }
        return method === 'strip' ? str.replace(ws, '') : method === 'lstrip' ? str.replace(/^[ \t\n\r\f\v]+/, '') : str.replace(/[ \t\n\r\f\v]+$/, '');
      }
      case 'replace': {
        const b0 = txt(args[1]);
        if (a0 === undefined || b0 === undefined) return bad('replace() needs two text arguments (TypeError in MicroPython)');
        if (args[2] !== undefined && typeof args[2] !== 'number') return bad('the count must be a number (TypeError in MicroPython)');
        if (a0 === '') return bad('replace() of an empty text is not modelled');
        const cap = args[2] === undefined || args[2] < 0 ? Infinity : Math.trunc(args[2]);
        let occ = 0; // count matches first, so the result length is known before anything is built
        for (let p = str.indexOf(a0); p >= 0 && occ < cap; p = str.indexOf(a0, p + a0.length)) occ++;
        if (str.length + occ * (b0.length - a0.length) > MAX_PY_LIST) return this.libcFail('str.replace', `the result would be longer than ${MAX_PY_LIST} characters, which the simulator does not hold; the text was left unchanged`, str);
        let left = cap; let out = ''; let i = 0;
        while (i < str.length) { if (left > 0 && str.startsWith(a0, i)) { out += b0; i += a0.length; left--; } else out += str[i++]; }
        return out;
      }
      case 'find': case 'rfind': case 'index': case 'rindex': case 'count': case 'startswith': case 'endswith': {
        if (a0 === undefined) return bad('the argument must be text (TypeError in MicroPython)');
        if (args.length > 3 || args.slice(1).some((v) => v !== undefined && !Number.isInteger(v))) return bad('start and end must be whole numbers (TypeError in MicroPython)');
        const clampIdx = (v: number | undefined, dflt: number): number => (v === undefined ? dflt : Math.max(0, Math.min(str.length, v < 0 ? str.length + v : v)));
        const st = clampIdx(args[1], 0);
        const en = clampIdx(args[2], str.length);
        const sub = st <= en ? str.slice(st, en) : '';
        if (method === 'startswith') return this.pyb(args[1] !== undefined && args[1] > str.length ? false : sub.startsWith(a0));
        if (method === 'endswith') return this.pyb(args[1] !== undefined && args[1] > str.length ? false : sub.endsWith(a0));
        if (method === 'count') { if (a0 === '') return bad('count() needs non-empty text'); let c = 0; for (let p = sub.indexOf(a0); p >= 0; p = sub.indexOf(a0, p + a0.length)) c++; return c; }
        const rawSt = args[1] === undefined ? 0 : args[1] < 0 ? Math.max(0, str.length + args[1]) : args[1];
        const k0 = rawSt > str.length || st > en ? -1 : method === 'find' || method === 'index' ? sub.indexOf(a0) : sub.lastIndexOf(a0);
        const k = k0 < 0 ? -1 : k0 + st;
        if (k < 0 && (method === 'index' || method === 'rindex')) return this.libcFail(`str.${method}`, 'substring not found (ValueError in MicroPython, the program would stop); -1 was returned', -1);
        return k;
      }
      case 'format': {
        const r = pyStrFormat(str, args);
        // An f-string is expanded to this call, so a WLAN object in a field arrives here. The radio is named only when the field
        // actually rendered the repr: firing it from the arguments alone said "shows <WLAN object>" for the shapes the engine
        // cannot format, where the field is empty (reviewer B, block on a4c8b4d13). Those shapes keep the str.format notice,
        // which is true and loud.
        if (typeof r === 'string' && r.includes('<WLAN object>')) {
          const wlan = args.find((a) => a && typeof a === 'object' && (a as any).__mpyWlan !== undefined);
          if (wlan) this.mpyWifi(`network.WLAN(${(wlan as any).__mpyWlan === 1 ? 'AP_IF' : 'STA_IF'})`, 'show', 'an f-string field on the WLAN object');
        }
        return typeof r === 'string' ? r : this.libcFail('str.format', `${r.err}; an empty text was returned`, '');
      }
      case 'isdigit': return this.pyb(/^[0-9]+$/.test(str));
      case 'isalpha': return this.pyb(/^[A-Za-z]+$/.test(str));
      case 'isspace': return this.pyb(/^[ \t\n\r\f\v]+$/.test(str));
      case 'isupper': return this.pyb(/[A-Z]/.test(str) && !/[a-z]/.test(str));
      case 'islower': return this.pyb(/[a-z]/.test(str) && !/[A-Z]/.test(str));
      case 'split': case 'rsplit': {
        if (args.length > 1) return bad(`${method}() with a limit is not modelled`);
        if (args.length === 1 && a0 === undefined) return bad('the separator must be text (TypeError in MicroPython)');
        if (a0 === '') return this.libcFail(`str.${method}`, 'empty separator (ValueError in MicroPython, the program would stop); an empty list was returned', mkList([]));
        let pieces = 0; // count the pieces before allocating them
        if (a0 === undefined) { let inTok = false; for (const ch of str) { const w = ' \t\n\r\f\v'.includes(ch); if (!w && !inTok) pieces++; inTok = !w; } }
        else { pieces = 1; for (let p = str.indexOf(a0); p >= 0; p = str.indexOf(a0, p + a0.length)) pieces++; }
        if (pieces > MAX_PY_LIST) return this.libcFail(`str.${method}`, `the result would have more than ${MAX_PY_LIST} items, which the simulator does not hold; an empty list was returned`, mkList([]));
        return mkList(a0 === undefined ? str.split(/[ \t\n\r\f\v]+/).filter((x) => x !== '') : str.split(a0));
      }
      case 'join': {
        const it = args[0];
        const n = isPyList(it) ? it.length : typeof it === 'string' ? it.length : -1;
        if (n < 0) return bad('join() needs a list of text (TypeError in MicroPython)');
        let total = Math.max(0, n - 1) * str.length; // sized from the lengths alone, before any array or text is built
        for (let k = 0; k < n; k++) { const e = isPyList(it) ? it[k] : (it as string)[k]; const t = txt(e); if (t === undefined) return bad('join() needs a list of text (TypeError in MicroPython)'); total += t.length; if (total > MAX_PY_LIST) break; }
        if (total > MAX_PY_LIST) return this.libcFail('str.join', `the result would be longer than ${MAX_PY_LIST} characters, which the simulator does not hold; an empty text was returned`, '');
        let out = '';
        for (let k = 0; k < n; k++) out += (k ? str : '') + txt(isPyList(it) ? it[k] : (it as string)[k]);
        return out;
      }
      default: return this.libcFail(`str.${method}`, `the text method ${method}() is not modelled (or does not exist in MicroPython); 0 was returned`, 0);
    }
  }

  private invokeString(str: string, method: string, args: any[], objNode: ExprNode, scope: Map<string, any>): any {
    if (this.languageMode === 'micropython') return this.invokePyStr(str, method, args);
    const setSelf = (v: string) => {
      if (objNode.kind === 'id') this.assignVar(objNode.name, v, scope);
      return 0;
    };
    switch (method) {
      case 'length': return str.length;
      case 'c_str': return str;
      case 'isEmpty': return str.length === 0 ? 1 : 0;
      case 'charAt': return str.charAt(Number(args[0] ?? 0));
      case 'substring': return str.substring(Number(args[0] ?? 0), args[1] === undefined ? undefined : Number(args[1]));
      case 'indexOf': return str.indexOf(String(args[0] ?? ''), Number(args[1] ?? 0));
      case 'lastIndexOf': return str.lastIndexOf(String(args[0] ?? ''));
      case 'toInt': return parseInt(str, 10) || 0;
      case 'toFloat': case 'toDouble': return parseFloat(str) || 0;
      case 'equals': return str === String(args[0] ?? '') ? 1 : 0;
      case 'equalsIgnoreCase': return str.toLowerCase() === String(args[0] ?? '').toLowerCase() ? 1 : 0;
      case 'startsWith': return str.startsWith(String(args[0] ?? '')) ? 1 : 0;
      case 'endsWith': return str.endsWith(String(args[0] ?? '')) ? 1 : 0;
      case 'toUpperCase': return setSelf(str.toUpperCase());
      case 'toLowerCase': return setSelf(str.toLowerCase());
      case 'trim': return setSelf(str.trim());
      case 'concat': return setSelf(str + strPiece(args[0] ?? ''));
      case 'replace': return setSelf(str.split(String(args[0] ?? '')).join(String(args[1] ?? '')));
      case 'remove': return setSelf(str.slice(0, Number(args[0] ?? 0)) + (args[1] === undefined ? '' : str.slice(Number(args[0] ?? 0) + Number(args[1]))));
      case 'compareTo': { const o = String(args[0] ?? ''); return str < o ? -1 : str > o ? 1 : 0; }
      case 'setCharAt': { const i = Number(args[0] ?? 0); if (i >= 0 && i < str.length) setSelf(str.slice(0, i) + (args[1] instanceof CChar ? String.fromCharCode(args[1].code) : String(args[1] ?? '')).charAt(0) + str.slice(i + 1)); return 0; }
      case 'reserve': return 1;
      default:
        this.reportUnsupported(`String.${method}`);
        return 0;
    }
  }

  private invokeEsp(method: string): any {
    const k = this.boardDef.kind;
    switch (method) {
      case 'getChipModel': return this.isS3() ? 'ESP32-S3' : /c3/i.test(k) ? 'ESP32-C3' : /c6/i.test(k) ? 'ESP32-C6' : 'ESP32';
      case 'getCpuFreqMHz': return this.configuredCpuMhz();
      case 'getFlashChipSize': return this.boardDef.flashKb * 1024;
      case 'getChipCores': return this.isS3() || !/c[236]/i.test(k) ? 2 : 1;
      default: this.reportUnsupported(`ESP.${method}`); return 0;
    }
  }

  /** Arduino BLE (ESP32 BLEDevice) scan API on the simulated radio (generic-model). */
  private invokeBle(obj: any, method: string, args: any[]): any {
    const ble = this.radioEngine().ble;
    if (obj.__bleDevice) {
      if (method === 'init') { ble.init('central'); return 0; }
      if (method === 'getScan') return { __bleScan: true };
      if (method === 'deinit') { ble.stopScan(); return 0; }
      this.reportUnsupported(`BLE.${method}`); return 0;
    }
    if (obj.__bleScan) {
      if (method === 'start') {
        const secs = Math.min(30, Math.max(0, Number(args[0] ?? 5)) || 0); // clamp: a huge value cannot stall the sim
        ble.startScan();
        this.simTimeMs += secs * 1000; // blocking, like the real API; virtual time only
        this.radioEngine();
        ble.stopScan();
        return { __bleResults: true, list: ble.state().discovered };
      }
      if (method === 'getResults') return { __bleResults: true, list: ble.state().discovered };
      if (method === 'stop') { ble.stopScan(); return 0; }
      // Scan tuning and callbacks: the simulated radio's results do not depend on them (generic-model), so they are quiet no-ops.
      if (['setActiveScan', 'setInterval', 'setWindow', 'setAdvertisedDeviceCallbacks', 'clearResults'].includes(method)) return 0;
      this.reportUnsupported(`BLE.${method}`); return 0;
    }
    if (obj.__bleResults) {
      if (method === 'getCount') return obj.list.length;
      if (method === 'getDevice') return { __bleAdv: true, adv: obj.list[Number(args[0] ?? 0)] ?? null };
      this.reportUnsupported(`BLE.${method}`); return 0;
    }
    if (obj.__bleAddr) { if (method === 'toString') return obj.address; this.reportUnsupported(`BLE.${method}`); return 0; }
    if (obj.__bleUuid) { if (method === 'toString') return obj.uuid; this.reportUnsupported(`BLE.${method}`); return 0; }
    const a = obj.adv;
    switch (method) {
      case 'getName': return a?.name ?? '';
      case 'getRSSI': return a?.rssi ?? 0;
      case 'getAddress': return { __bleAddr: true, address: a?.address ?? '' };
      case 'toString': {
        // Same field order as arduino-esp32 BLEAdvertisedDevice::toString (appearance, manufacturer data and txPower are not modelled).
        if (!a) return '';
        let r = `Name: ${a.name}, Address: ${a.address}`;
        for (const u of a.serviceUuids ?? []) r += `, serviceUUID: ${u}`;
        return r + `, rssi: ${a.rssi}`;
      }
      case 'haveName': return a?.name ? 1 : 0;
      case 'haveServiceUUID': return a?.serviceUuids?.length ? 1 : 0;
      case 'getServiceUUID': return { __bleUuid: true, uuid: a?.serviceUuids?.[0] ?? '' };
      default: this.reportUnsupported(`BLE.${method}`); return 0;
    }
  }

  /** Arduino HTTPClient on the fake internet. Plain HTTP only; https is refused with a loud notice. */
  private invokeHttp(obj: any, method: string, args: any[]): any {
    switch (method) {
      case 'begin': {
        const url = String(args[0] ?? '');
        const m = /^(https?):\/\/([^/:?]+)(?::\d+)?([/?].*)?$/.exec(url);
        obj.tls = m?.[1] === 'https';
        obj.host = m ? m[2] : ''; obj.path = m?.[3] ?? '/'; if (obj.path[0] === '?') obj.path = '/' + obj.path;
        obj.body = ''; obj.size = -1; obj.headers = {};
        return m ? 1 : 0;
      }
      case 'addHeader': obj.headers[String(args[0] ?? '')] = String(args[1] ?? ''); return 0;
      case 'GET': case 'POST': case 'PUT': case 'PATCH': case 'DELETE': case 'sendRequest': {
        const verb = method === 'sendRequest' ? String(args[0] ?? 'GET') : method;
        const payload = method === 'sendRequest' ? args[1] : args[0];
        const w = this.radioEngine().wifi;
        if (obj.tls) {
          w.notice('TLS is not simulated: https:// requests are refused (no fake secure 200). Use http:// against a virtual host.');
          return -1;
        }
        const res = obj.host ? w.httpRequest(verb, obj.host, obj.path, { body: typeof payload === 'string' ? payload : '', headers: obj.headers }) : null;
        if (!res) return -1; // HTTPC_ERROR_CONNECTION_REFUSED
        this.simTimeMs += res.latencyMs; this.radioEngine();
        obj.body = res.body; obj.size = res.body.length;
        return res.status;
      }
      case 'getString': return obj.body;
      case 'getSize': return obj.size;
      case 'getStreamPtr': case 'getStream': return { __wclient: true, up: true, host: obj.host, port: 80, tx: '', rx: obj.body, warned: false };
      case 'errorToString': return httpErrorToString(Number(args[0]));
      case 'setTimeout': case 'setReuse': case 'setUserAgent': case 'setConnectTimeout': return 0;
      case 'end': obj.body = ''; return 0;
      default: this.reportUnsupported(`HTTPClient.${method}`); return 0;
    }
  }

  /** Arduino WiFiClient: a small byte stream. HTTP requests are answered by virtual hosts; other protocols get a loud notice. */
  private invokeWClient(obj: any, method: string, args: any[]): any {
    const w = this.radioEngine().wifi;
    const take = (n: number) => { const t = obj.rx.slice(0, n); obj.rx = obj.rx.slice(n); return t; };
    const send = (text: string) => {
      if (!obj.up || obj.overflow) return;
      if (obj.tx.length + text.length > 65536) {
        obj.tx = ''; obj.overflow = true;
        w.notice('WiFiClient send buffer exceeded 64 KB without a complete HTTP request: data dropped. Reconnect to send again.');
        return;
      }
      obj.tx += text;
      if (/^(GET|POST|PUT|PATCH|DELETE|HEAD) /.test(obj.tx)) {
        const end = obj.tx.indexOf('\r\n\r\n');
        if (end < 0) return;
        const head = obj.tx.slice(0, end).split('\r\n');
        const [verb, target] = head[0].split(' ');
        const headers: Record<string, string> = {};
        for (const l of head.slice(1)) { const i = l.indexOf(':'); if (i > 0) headers[l.slice(0, i).trim()] = l.slice(i + 1).trim(); }
        const body = obj.tx.slice(end + 4);
        obj.tx = '';
        const host = Object.entries(headers).find(([k]) => k.toLowerCase() === 'host')?.[1] ?? obj.host;
        const res = w.httpRequest(verb, host.split(':')[0], target ?? '/', { body, headers });
        if (!res) { obj.rx += 'HTTP/1.1 502 Bad Gateway\r\nContent-Length: 0\r\n\r\n'; return; }
        this.simTimeMs += res.latencyMs; this.radioEngine();
        const text = res.status === 200 ? 'OK' : res.status === 404 ? 'Not Found' : '';
        obj.rx += `HTTP/1.1 ${res.status} ${text}\r\nContent-Length: ${res.body.length}\r\n\r\n${res.body}`;
      } else if (!obj.warned) {
        obj.warned = true;
        w.notice('Raw TCP is not simulated (only HTTP requests to virtual hosts). No reply will arrive for this data, for example MQTT.');
      }
    };
    switch (method) {
      case 'connect': {
        if (Number(args[1]) === 443) { w.notice('TLS is not simulated: connections to port 443 are refused.'); return 0; }
        const ip = w.resolve(String(args[0] ?? ''));
        obj.up = ip !== null; obj.host = String(args[0] ?? ''); obj.port = Number(args[1] ?? 80); obj.tx = ''; obj.rx = ''; obj.warned = false; obj.overflow = false;
        return obj.up ? 1 : 0;
      }
      case 'connected': return obj.up ? 1 : 0;
      case 'stop': obj.up = false; return 0;
      case 'print': case 'println': case 'write': {
        const v = args[0];
        const text = (typeof v === 'number' && method === 'write' ? String.fromCharCode(v) : String(v ?? '')) + (method === 'println' ? '\r\n' : '');
        send(text); return text.length;
      }
      case 'available': return obj.rx.length;
      case 'read': { if (!obj.rx.length) return -1; return take(1).charCodeAt(0); }
      case 'peek': return obj.rx.length ? obj.rx.charCodeAt(0) : -1;
      case 'readString': return take(obj.rx.length);
      case 'readStringUntil': {
        const t = args[0]; const ch = typeof t === 'number' ? String.fromCharCode(t) : String(t ?? '\n');
        const i = obj.rx.indexOf(ch);
        return i < 0 ? take(obj.rx.length) : (() => { const r = take(i + 1); return r.slice(0, -1); })();
      }
      case 'flush': case 'setTimeout': case 'setNoDelay': return 0;
      default: this.reportUnsupported(`WiFiClient.${method}`); return 0;
    }
  }

  private invokeMethod(
    obj: any,
    _objNode: ExprNode,
    method: string,
    args: any[],
    _scope: Map<string, any>,
    _argNodes?: ExprNode[]
  ): any {
    if (typeof obj === 'string') return this.invokeString(obj, method, args, _objNode, _scope);
    if (this.languageMode === 'micropython' && obj instanceof CChar && ['upper','lower','strip','lstrip','rstrip','replace','find','rfind','index','rindex','count','startswith','endswith','isdigit','isalpha','isspace','isupper','islower','split','rsplit','join','format'].includes(method)) return this.invokePyStr(String.fromCharCode(obj.num()), method, args);
    // a bytes method (decode, hex, upper, ...) is not modelled, and it used to answer with a quiet 0 because the text-method notice
    // only fires for a text receiver
    if (this.languageMode === 'micropython' && obj instanceof PyBytes) return this.libcFail(`bytes.${method}`, `the bytes method ${method}() is not modelled; 0 was returned`, 0);
    if (this.languageMode === 'micropython' && (obj === 0 || obj === undefined) && _objNode.kind === 'id' && _objNode.name === 'math' && this.importedNames.has('math') && !this.functions.has('math')) {
      const r = this.mpyMathCall(method, args);
      if (r.ok) return r.v;
    }
    // A receiver of 0 or undefined whose name is a module or object the simulator does not model is that object, not the
    // number 0: os.uname() and m.sqrt() must keep their own notices, so they are excluded here and fall through below.
    const unmodelledReceiver = _objNode.kind === 'id' && (obj === undefined || obj === null || obj === 0) && this.isUnmodelledObject(_objNode.name, _scope);
    if (this.languageMode === 'micropython' && (typeof obj === 'number' || typeof obj === 'boolean') && method !== 'toString' && !unmodelledReceiver) {
      // A number receiver used to fall through to the branch below and answer 0 with no notice, so (5).bit_length() printed 0
      // where python3 prints 3. bit_length is a fold, so it is modelled; anything else on a number is refused rather than
      // answered with a quiet 0. A float has no bit_length in python3: it is an AttributeError, which is the program's error.
      if (method === 'bit_length') {
        const n = Number(obj);
        if (!Number.isInteger(n)) return this.pyErr('AttributeError', `'float' object has no attribute 'bit_length'`);
        return n === 0 ? 0 : Math.abs(n).toString(2).length;
      }
      return this.libcFail(`number.${method}`, `the number method ${method}() is not modelled; 0 was returned`, 0);
    }
    if (!obj || typeof obj !== 'object') {
      // a method call on an object the simulator does not know (a library class it does not model): loud, never a quiet 0
      if (_objNode.kind === 'id' && (obj === undefined || obj === null || obj === 0) && this.isUnmodelledObject(_objNode.name, _scope)) this.reportUnsupported(`${_objNode.name}.${method}`);
      return 0;
    }
    if ((obj as any).__pyCls !== undefined || (obj as any).__pyClassName !== undefined) return this.pyMethodCall(obj, method, args);
    if (isPyList(obj)) return this.invokeList(obj, method, args);
    if (obj instanceof PyTuple) return this.invokeTuple(obj, method, args, _argNodes, _scope);
    if (method !== 'toString' && hostDenied(obj, method)) return this.libcFail('object method', `calling ${JSON.stringify(method)} is not allowed (it is not a method the simulator models); nothing was called`, 0);
    if (obj.__esp) return this.invokeEsp(method);

    // MicroPython time.sleep / machine.Pin
    if (obj.__time) {
      if (method === 'sleep') throw new YieldSleepSignal(Math.max(1, cleanMs(Number(args[0] ?? 0.5) * 1000)));
      if (method === 'sleep_ms') throw new YieldSleepSignal(Math.max(1, cleanMs(Number(args[0] ?? 10))));
      if (method === 'ticks_ms') return Math.round(this.simTimeMs);
    }
    // MicroPython network module, and the WLAN object it hands back: the radio is not modelled, so every call names it
    // (ledger row fw-mpy-wifi-not-modelled).
    if (obj.__mpyNetwork) {
      if (method === 'WLAN') return { __mpyWlan: Number(args[0] ?? 0) };
      return this.mpyWifi(`network.${method}`);
    }
    if (obj.__mpyWlan !== undefined) return this.mpyWifi(`network.WLAN.${method}`);
    if (obj.__machine) {
      if (method === 'Pin') return this.invokeBuiltin('Pin', args);
      if (method === 'PWM') return this.invokeBuiltin('PWM', args);
      if (method === 'ADC') return this.invokeBuiltin('ADC', args);
      return this.mpyMachineMember(method, args);
    }
    if (obj.__pyPin !== undefined) {
      switch (method) {
        case 'value':
          if (args.length === 0) return this.mpyPinLevel(obj.__pyPin);
          { const pad = this.mpyPadForWrite(obj.__pyPin); if (pad) this.mpyPadWrite(obj.__pyPin, padWriteValue(pad, Boolean(args[0]))); }
          this.setGpioState(obj.__pyPin, { mode: 'output', digitalHigh: Boolean(args[0]), pwmDuty: args[0] ? 1 : 0 });
          return 0;
        case 'read_analog': case 'read_digital': case 'write_digital': case 'write_analog': case 'is_touched': case 'set_pull': case 'get_pull': case 'get_mode': case 'set_analog_period': case 'set_analog_period_microseconds': case 'read_pulse_high': case 'read_pulse_low':
          if (!obj.__mbPin) return this.libcFail(`Pin.${method}`, `Pin.${method}() is a micro:bit method; machine.Pin has no ${method}(), so it returned 0 and did nothing`, 0);
          return this.microbitPinMethod(obj, method, args);
        case 'on': case 'high':
          { const pad = this.mpyPadForWrite(obj.__pyPin); if (pad) this.mpyPadWrite(obj.__pyPin, padWriteHigh(pad)); }
          this.setGpioState(obj.__pyPin, { mode: 'output', digitalHigh: true, pwmDuty: 1 });
          return 0;
        case 'off': case 'low':
          { const pad = this.mpyPadForWrite(obj.__pyPin); if (pad) this.mpyPadWrite(obj.__pyPin, padWriteLow(pad)); }
          this.setGpioState(obj.__pyPin, { mode: 'output', digitalHigh: false, pwmDuty: 0 });
          return 0;
        case 'toggle': {
          const d = this.pinDrives[`${this.board.id}:GPIO${obj.__pyPin}`];
          if (obj.__pyPin !== NO_LED && !(d && d.mode === 'output')) return this.libcFail('Pin.toggle', 'toggle() on a pin that is not set up as an output (Pin.OUT); nothing changed', 0);
          const hi = obj.__pyPin === NO_LED ? true : !this.mpyPinLevel(obj.__pyPin);
          { const pad = this.mpyPadForWrite(obj.__pyPin); if (pad) this.mpyPadWrite(obj.__pyPin, padToggle(pad)); }
          this.setGpioState(obj.__pyPin, { mode: 'output', digitalHigh: hi, pwmDuty: hi ? 1 : 0 });
          return 0;
        }
        default:
          return this.libcFail(`Pin.${method}`, `Pin.${method}() is not modelled; it returned 0 and did nothing`, 0);
      }
    }
    if (obj.__pyPwm !== undefined) {
      switch (method) {
        case 'duty_u16': case 'duty': {
          const denom = method === 'duty_u16' ? 65535 : 1023;
          if (args.length > 0) { this.mpyPwmDuty(obj, Number(args[0]) / denom); return 0; }
          if (obj.duty === undefined) return this.libcFail(`PWM.${method}`, 'the duty was read before it was set; the power-on duty is not modelled, 0 was returned', 0);
          return Math.round(obj.duty * denom);
        }
        case 'freq':
          if (args.length > 0) { obj.freq = Number(args[0]); return 0; }
          if (obj.freq === undefined) return this.libcFail('PWM.freq', 'the frequency was read before it was set; the default is not modelled, 0 was returned', 0);
          return obj.freq;
        case 'deinit':
          this.setGpioState(obj.__pyPwm, { mode: 'input', digitalHigh: false, pwmDuty: 0 });
          return 0;
        default:
          return this.libcFail(`PWM.${method}`, `PWM.${method}() is not modelled; it returned 0 and did nothing`, 0);
      }
    }
    if (obj.__pyAdc !== undefined) {
      if (method === 'read_u16') {
        // ports/esp32/machine_adc.c:244-248: `raw << (16 - bits) | raw >> (2 * bits - 16)`, with the block's own bit width: (raw << 4) | (raw >> 8)
        // at 12 bits and (raw << 3) | (raw >> 10) at 13, which is what the S2 runs at
        const bits = this.mpyAdcBlockBits();
        const raw = this.scaleAdcBits(this.readAnalogRaw12(obj.__pyAdc), bits);
        return (raw << (16 - bits)) | (raw >> (2 * bits - 16));
      }
      if (method === 'read_uv') return this.isS3() ? this.mpyAdcReadUv(obj.__pyAdc) : this.libcFail('ADC.read_uv', "read_uv() on this board runs a calibration scheme (line fitting, or a curve-fitting table for another chip) that this model does not carry; 0 was returned", 0);
      // ESP8266 port: read() is 0-1024 for 0 to 1.0 V (docs.micropython.org esp8266 quickref and tutorial/adc.html); the chip's ADC is 10-bit, so the simulator gives 0..1023 like analogRead
      if (method === 'read' && this.isEsp8266()) return this.scaleAdcBits(this.readAnalogRaw12(obj.__pyAdc), 10);
      // read() "returns the raw ADC value ranged according to the resolution of the block" (docs.micropython.org esp32 quickref), so the S2's 13 bits are scaled here too
      if (method === 'read' && !this.isPico()) return this.scaleAdcBits(this.readAnalogRaw12(obj.__pyAdc), this.mpyAdcBlockBits());
      return this.libcFail(`ADC.${method}`, `ADC.${method}() is not modelled on this board; it returned 0`, 0);
    }

    if (obj.__wifi) return this.invokeWifi(method, args);
    if (obj.__bleDevice || obj.__bleScan || obj.__bleResults || obj.__bleAdv || obj.__bleAddr || obj.__bleUuid) return this.invokeBle(obj, method, args);
    if (obj.__httpStatic) return method === 'errorToString' ? httpErrorToString(Number(args[0])) : 0;
    if (obj.__http) return this.invokeHttp(obj, method, args);
    if (obj.__wclient) return this.invokeWClient(obj, method, args);

    // Serial (port 0 is the monitor; Serial1 and Serial2 are separate streams with their own RX queue and TX log)
    if (obj.__serial) {
      const port: number = obj.__port ?? 0;
      const rx = this.serialRx[port];
      const out = (text: string) => {
        if (port === 0) this.callbacks.onSerialOut(text);
        else this.uartTx[port] = (this.uartTx[port] + text).slice(-SERIAL_BUF);
      };
      const ch = (c: number) => String.fromCharCode(c);
      if (method === 'begin') { this.noteSerialPins(port, args); return 0; }
      if (method === 'print') out(serialFormat(args[0], args[1]));
      else if (method === 'println') out(serialFormat(args[0], args[1]) + '\r\n');
      else if (method === 'printf') out(formatPrintf(String(args[0] ?? ''), args.slice(1)));
      else if (method === 'write') out(typeof args[0] === 'string' ? args[0] : ch(Number(args[0] ?? 0) & 0xff));
      else if (method === 'available') return rx.length;
      else if (method === 'read') return rx.length ? rx.shift()! : -1;
      else if (method === 'peek') return rx.length ? rx[0] : -1;
      else if (method === 'readString' || method === 'readStringUntil') {
        const stop = method === 'readStringUntil' ? Number(typeof args[0] === 'string' ? args[0].charCodeAt(0) : args[0] ?? 10) : -1;
        let text = '';
        while (rx.length) {
          const c = rx.shift()!;
          if (c === stop) break;
          text += ch(c);
        }
        return text;
      } else if (method === 'parseInt' || method === 'parseFloat') {
        // Arduino Stream::parseInt/parseFloat: skip until a digit or '-', then read digits (one '.' for float); the terminator stays queued.
        const isDigit = (c: number) => c >= 48 && c <= 57;
        while (rx.length && !isDigit(rx[0]) && rx[0] !== 45) rx.shift();
        let t = '';
        let dot = false;
        while (rx.length) {
          const c = rx[0];
          if (isDigit(c) || (c === 45 && t === '') || (method === 'parseFloat' && c === 46 && !dot)) {
            if (c === 46) dot = true;
            t += ch(c);
            rx.shift();
          } else break;
        }
        return method === 'parseInt' ? Math.trunc(Number(t) || 0) : Number(t) || 0;
      }
      // begin/end/flush and buffer settings have no effect in the simulator; anything else did nothing, so say so
      if (!['print', 'println', 'printf', 'write', 'begin', 'end', 'flush', 'setTimeout', 'setRxBufferSize', 'setTxBufferSize', 'setDebugOutput', 'setPins'].includes(method)) this.reportUnsupported(`${port === 0 ? 'Serial' : 'Serial' + port}.${method}`);
      return 0;
    }

    // Wire (I2C): real transactions against the devices wired to this board's SDA/SCL
    if (obj.__wire) return this.invokeWire(obj, method, args);
    if (obj.__ir) return this.invokeIr(obj, method, args);
    if (obj.__eeprom) return this.invokeEeprom(method, args);
    // SPI.h: a real master-mode bus. A transfer clocks one byte out on the board's SPI pads and returns the byte the
    // parts wired to those nets give back on MISO, so a read is a part's own value and never a constant.
    if (obj.__spi) return this.invokeSpi(method, args);
    if (obj.__mpySpi) return this.invokeMpySpi(obj, method, args);

    // SD.h: real SPI transactions into the wired card, FAT on the host side
    if (obj.__sd) return this.invokeSd(method, args);
    if (obj.__file) return this.invokeFile(obj, method, args);

    // Bosch BMP280 / BME280 (Adafruit_BMP280, Adafruit_BME280): real register reads, datasheet compensation
    if (obj.__bosch) return this.invokeBosch(obj, method, args);

    // MPU-6050 (jrowberg/ElectronicCats `MPU6050` and `Adafruit_MPU6050`) — every call is an I2C transaction
    if (obj.__mpu6050) return this.invokeMpu(obj, method, args);

    // RTClib: RTC_DS3231 / DateTime
    if (obj.__rtc) return this.invokeRtc(method, args);
    if (obj.__dt) return this.invokeDateTime(obj, method);

    // esp32-camera sensor_t: s->set_framesize(s, FRAMESIZE_VGA) etc.
    if (obj.__sensor) {
      return this.camera ? this.camera.sensorSet(obj, method, Number(args[1] ?? 0)) : -1;
    }

    // Servo
    if (obj.__prefs) return this.invokePrefs(obj, method, args);
    if (obj.__servo && (this.boardDef.family === 'avr8' || /^esp-/.test(this.boardDef.family))) return this.invokeServo(obj, method, args);
    if (obj.__servo) {
      if (method === 'attach') obj.pin = Number(args[0] ?? 9);
      if (method === 'write') {
        const angle = Math.max(0, Math.min(180, Number(args[0] ?? 90)));
        this.setGpioState(obj.pin, { mode: 'pwm', digitalHigh: true, pwmDuty: angle / 180 });
        this.callbacks.onServoAngle?.(obj.pin, angle);
      }
      if (method !== 'attach' && method !== 'write') this.reportUnsupported(`Servo.${method}`);
      return 0;
    }

    // LCD
    if (obj.__lcd) {
      if (method === 'init' || method === 'begin') this.callbacks.onLcdCommand?.({ type: 'init' });
      else if (method === 'clear') this.callbacks.onLcdCommand?.({ type: 'clear' });
      else if (method === 'setCursor') this.callbacks.onLcdCommand?.({ type: 'cursor', x: Number(args[0]), y: Number(args[1]) });
      else if (method === 'print') this.callbacks.onLcdCommand?.({ type: 'print', text: String(args[0] ?? '') });
      else if (method !== 'backlight') this.reportUnsupported(`LiquidCrystal.${method}`); // backlight() is cosmetic here; noBacklight() still says so
      return 0;
    }

    // OLED SSD1306 / SH1106: begin() fails (returns false) when no powered display ACKs on the wired bus
    if (obj.__oled) {
      if (method === 'begin') {
        const first = Number(args[0] ?? 0);
        const addr = (first > 0x10 ? first : Number(args[1] ?? 0x3c)) & 0x7f || 0x3c;
        const bus = this.i2cBusFor(this.wireRef(this.wireObj));
        const ok = bus ? bus.probe(addr) : true;
        obj.dead = !ok;
        obj.addr = addr;
        if (!ok) this.i2cEvent(`I2C probe 0x${addr.toString(16)}`, 'NACK — display not wired or not powered');
        else this.oledInit(obj);
        return ok ? 1 : 0;
      }
      if (obj.dead) return 0;
      if (obj.gfx && this.oledGfx(obj, method, args)) return 0;
      if (obj.gfx && ['width', 'height', 'getCursorX', 'getCursorY'].includes(method)) {
        return method === 'width' ? obj.gfx.width : method === 'height' ? obj.gfx.height : method === 'getCursorX' ? obj.gfx.cursorX : obj.gfx.cursorY;
      }
      if (method === 'clearDisplay') this.callbacks.onOledCommand?.({ type: 'clear' });
      else if (method === 'setCursor') this.callbacks.onOledCommand?.({ type: 'cursor' as any, x: Number(args[0]), y: Number(args[1]) });
      else if (method === 'print' || method === 'println') {
        this.callbacks.onOledCommand?.({ type: 'text', text: String(args[0] ?? '') + (method === 'println' ? '\n' : '') });
      } else if (method === 'display') this.callbacks.onOledCommand?.({ type: 'display' });
      else this.reportUnsupported(`OLED.${method}`);
      return 0;
    }

    // NeoPixel: the documented Adafruit_NeoPixel API. setBrightness, ColorHSV, gamma32 and rainbow are written from the documented behaviour only
    // (not from the library's LGPL code), accuracy label generic-model: not compared against the library.
    if (obj.__neopixel) {
      const px = this.neoPixels;
      const setPx = (n: number, r: number, g: number, b: number) => {
        const i = n & 0xffff; // uint16_t n
        if (i >= px.length) return;
        const k = this.neoBrightness; // brightness scales each channel when the pixel is set
        const sc = (v: number) => (k === 255 ? v & 255 : Math.round(((v & 255) * k) / 255));
        px[i] = [sc(r), sc(g), sc(b)];
      };
      // ColorHSV: hue is a uint16 round the colour wheel (0 red, 21845 green, 43690 blue), sat and val 0..255; returns 0x00RRGGBB
      const hsv = (h: number, sat: number, val: number): number => {
        const hue = ((h % 65536) + 65536) % 65536, S = (sat & 255) / 255, V = val & 255;
        const sector = (hue * 6) / 65536, i = Math.floor(sector), f = sector - i;
        const p = V * (1 - S), q = V * (1 - S * f), t = V * (1 - S * (1 - f));
        const [r, g, b] = [[V, t, p], [q, V, p], [p, V, t], [p, q, V], [t, p, V], [V, p, q]][i % 6];
        return ((Math.round(r) << 16) | (Math.round(g) << 8) | Math.round(b)) >>> 0;
      };
      // gamma32: the documented API says it takes packed RGB or WRGB and uses gamma 2.6 (like gamma8), so all four bytes are corrected, white included
      const gamma8 = (v: number) => Math.round(255 * Math.pow((v & 255) / 255, 2.6));
      const gamma32 = (c: number) => ((gamma8(c >>> 24) << 24) | (gamma8(c >>> 16) << 16) | (gamma8(c >>> 8) << 8) | gamma8(c)) >>> 0;
      const packedSet = (n: number, c: number) => setPx(n, (c >>> 16) & 255, (c >>> 8) & 255, c & 255);
      switch (method) {
        case 'setPixelColor':
          // setPixelColor(n, 0x00RRGGBB) or setPixelColor(n, r, g, b[, w]); the white byte is dropped on an RGB strip
          if (args.length >= 4) setPx(Number(args[0] ?? 0), Number(args[1]), Number(args[2]), Number(args[3]));
          else packedSet(Number(args[0] ?? 0), Number(args[1] ?? 0));
          break;
        case 'Color':
          // Color(r, g, b[, w]): white in the most significant byte, then red, green, blue
          return ((((Number(args[3] ?? 0) & 255) << 24) | ((Number(args[0] ?? 0) & 255) << 16) | ((Number(args[1] ?? 0) & 255) << 8) | (Number(args[2] ?? 0) & 255)) >>> 0);
        case 'ColorHSV':
          return hsv(Number(args[0] ?? 0), Number(args[1] ?? 255), Number(args[2] ?? 255));
        case 'gamma32':
          return gamma32(Number(args[0] ?? 0) >>> 0);
        case 'getBrightness':
          return this.neoBrightness;
        case 'setBrightness': {
          // Lossy, as documented: pixels already set are rescaled in place from the old brightness to the new one.
          const old = this.neoBrightness, nb = Number(args[0] ?? 0) & 255;
          for (let i = 0; i < px.length; i++) px[i] = px[i].map((v) => (old === 0 ? 0 : Math.min(255, Math.round((v * nb) / old)))) as [number, number, number];
          this.neoBrightness = nb;
          break;
        }
        case 'rainbow': {
          // rainbow(first_hue = 0, reps = 1, saturation = 255, brightness = 255, gammify = true): the wheel spread over the strip
          const first = Number(args[0] ?? 0), reps = Number(args[1] ?? 1) << 24 >> 24 /* documented int8_t */, sat = Number(args[2] ?? 255), val = Number(args[3] ?? 255);
          const gam = args.length > 4 ? Number(args[4]) !== 0 : true;
          for (let i = 0; i < px.length; i++) {
            const c = hsv(first + Math.floor((i * reps * 65536) / px.length), sat, val);
            packedSet(i, gam ? gamma32(c) : c);
          }
          break;
        }
        case 'numPixels':
          return px.length;
        case 'getPixelColor': {
          const i = Number(args[0] ?? 0) & 0xffff;
          if (i >= px.length) return 0;
          // The strip keeps the scaled colour (that is what it shows). The documented read-back is "not exactly what was written" when the
          // brightness is below 255, so the scaling is undone here and the colour reads back about as written (brightness 0 stores black).
          const k = this.neoBrightness, un = (v: number) => (k === 255 || k === 0 ? v : Math.min(255, Math.round((v * 255) / k)));
          return (((un(px[i][0]) << 16) | (un(px[i][1]) << 8) | un(px[i][2])) >>> 0);
        }
        case 'fill': {
          // fill(c, first, count): count 0 fills to the end of the strip, first past the end does nothing, uint16_t arguments
          const first = Number(args[1] ?? 0) & 0xffff, count = Number(args[2] ?? 0) & 0xffff;
          if (first >= px.length) break;
          const end = count === 0 ? px.length : Math.min(px.length, first + count);
          for (let i = first; i < end; i++) packedSet(i, Number(args[0] ?? 0) >>> 0);
          break;
        }
        case 'show':
          this.callbacks.onNeoPixelUpdate?.([...px]);
          break;
        case 'clear':
          this.neoPixels = px.map(() => [0, 0, 0] as [number, number, number]);
          break;
        case 'begin':
          break;
        default:
          this.reportUnsupported(`Adafruit_NeoPixel.${method}`);
      }
      return 0;
    }

    // DHT / PN532
    if (obj.__dht) {
      if (method === 'begin') { obj.began = true; return 0; }
      if (method === 'readTemperature' || method === 'readHumidity') {
        // Like the real library: without begin(), or with no sensor of that type answering on the pin, the read is NaN.
        const dht = obj.began ? (this.callbacks.readDht ? this.callbacks.readDht(obj.pin, obj.type) : { tempC: 24.5, humidity: 52 }) : null;
        if (!dht) return NaN;
        // readTemperature(S): S true gives Fahrenheit (Adafruit DHT.cpp: f = convertCtoF(f))
        return method === 'readTemperature' ? (args[0] ? Math.fround(Math.fround(dht.tempC * 1.8) + 32) : dht.tempC) : dht.humidity;
      }
      // Adafruit DHT.cpp (master): convertCtoF = c * 1.8 + 32, convertFtoC = (f - 32) * 0.55555, computeHeatIndex = Steadman then Rothfusz above 79 F
      if (method === 'convertCtoF') return Math.fround(Math.fround(Number(args[0] ?? 0) * 1.8) + 32);
      if (method === 'convertFtoC') return Math.fround((Number(args[0] ?? 0) - 32) * 0.55555);
      if (method === 'computeHeatIndex') {
        let t: number, h: number, isF: boolean;
        if (args.length <= 1) {
          isF = args.length === 0 ? true : !!args[0];
          const d = obj.began ? (this.callbacks.readDht ? this.callbacks.readDht(obj.pin, obj.type) : { tempC: 24.5, humidity: 52 }) : null;
          if (!d) return NaN;
          t = isF ? d.tempC * 1.8 + 32 : d.tempC; h = d.humidity;
        } else { t = Number(args[0]); h = Number(args[1]); isF = args.length > 2 ? !!args[2] : true; }
        if (!isF) t = t * 1.8 + 32;
        let hi = 0.5 * (t + 61.0 + ((t - 68.0) * 1.2) + (h * 0.094));
        if (hi > 79) {
          hi = -42.379 + 2.04901523 * t + 10.14333127 * h + -0.22475541 * t * h + -0.00683783 * t * t + -0.05481717 * h * h + 0.00122874 * t * t * h + 0.00085282 * t * h * h + -0.00000199 * t * t * h * h;
          if (h < 13 && t >= 80.0 && t <= 112.0) hi -= ((13.0 - h) * 0.25) * Math.sqrt((17.0 - Math.abs(t - 95.0)) * 0.05882);
          else if (h > 85.0 && t >= 80.0 && t <= 87.0) hi += ((h - 85.0) * 0.1) * ((87.0 - t) * 0.2);
        }
        return Math.fround(isF ? hi : (hi - 32) * 0.55555);
      }
      if (method !== 'begin') this.reportUnsupported(`DHT.${method}`);
    }
    if (obj.__mfrc522) {
      // MFRC522 (miguelbalboa): PICC_IsNewCardPresent() sees a card in the field, PICC_ReadCardSerial() fills uid. Other calls are not modelled.
      if (method === 'PCD_Init') return 0;
      if (method === 'PICC_IsNewCardPresent') {
        const uid = this.callbacks.readMfrc522?.(obj.ss, obj.rst);
        if (!uid) { obj.presented = false; obj.seen = null; return 0; }
        if (obj.seen === uid) return 0; // the same card is not "new" until it leaves the field (a halted card needs a wake-up)
        obj.seen = uid; obj.presented = true;
        return 1;
      }
      if (method === 'PICC_ReadCardSerial') {
        const uid = this.callbacks.readMfrc522?.(obj.ss, obj.rst);
        if (!uid || !obj.presented) return 0;
        const bytes = uid.split(':').map((h) => parseInt(h, 16)).filter((n) => !Number.isNaN(n));
        obj.uid.size = bytes.length;
        bytes.forEach((v, i) => { obj.uid.uidByte[i] = v; });
        this.callbacks.onProtocolEvent({ bus: 'NFC', boardId: this.board.id, summary: `MFRC522 Tag Read UID: ${uid}`, detail: 'ISO14443A' });
        return 1;
      }
      if (method === 'PCD_Authenticate') { this.reportUnsupported('MFRC522.PCD_Authenticate'); return 1; } // not modelled: report an error status (STATUS_ERROR = 1, UNVERIFIED), never STATUS_OK
      if (method === 'PICC_HaltA' || method === 'PCD_StopCrypto1') return 0;
      this.reportUnsupported(`MFRC522.${method}`);
      return 0;
    }
    if (obj.__pn532) {
      if (method === 'getFirmwareVersion') return 0x32010607;
      if (method === 'readPassiveTargetID') {
        const uid = this.callbacks.readNfcUid?.();
        if (uid) {
          this.callbacks.onProtocolEvent({
            bus: 'NFC',
            boardId: this.board.id,
            summary: `PN532 Tag Read UID: ${uid}`,
            detail: 'ISO14443A 106kbps',
          });
          const bytes = uid.split(':').map((h) => parseInt(h, 16)).filter((n) => !Number.isNaN(n));
          if (Array.isArray(args[1])) bytes.forEach((v, i) => { args[1][i] = v; });
          if (args[2] && args[2].__ref) args[2].set(bytes.length);
          return 1;
        }
        return 0;
      }
    }
    return 0;
  }
}

/** Arduino Print semantics: integers take a base (HEX/BIN/OCT/DEC), fractional numbers take a decimal count (default 2). */
/** C string view of a value: a JS string, or a char array up to its first NUL. Null for anything else. */
/** Value for a char variable: numbers and one-char strings become chars. */
function toCharValue(v: unknown): unknown {
  if (typeof v === 'number') return mkChar(v);
  if (typeof v === 'string' && v.length === 1) return mkChar(v.charCodeAt(0));
  return v;
}

/** C equality where a char is involved: char vs char compares bytes; char vs number compares the char's numeric value (signed on AVR: 200 is -56); a one-char string compares by code. */
/** python3's name for a value, for a TypeError sentence: the message must say 'str' where the value is text, not 'float'. */
function pyValueTypeName(v: any): string {
  if (v instanceof PyTuple) return 'tuple';
  if (v instanceof PyRange) return 'range';
  if (v instanceof PyBytes) return 'bytes';
  if (v instanceof CChar || typeof v === 'string') return 'str';
  if (typeof v === 'boolean') return 'bool';
  if (typeof v === 'number') return Number.isInteger(v) ? 'int' : 'float';
  if (Array.isArray(v) || isPyList(v)) return 'list';
  if (v === undefined || v === null) return 'NoneType';
  return 'object';
}

function charEq(l: unknown, r: unknown): boolean {
  if (l instanceof PyTuple || r instanceof PyTuple) return l instanceof PyTuple && r instanceof PyTuple && l.equals(r);
  if (l instanceof PyRange || r instanceof PyRange) return l instanceof PyRange && r instanceof PyRange && l.equals(r);
  if (l instanceof PyBytes || r instanceof PyBytes) return l instanceof PyBytes && r instanceof PyBytes && l.data === r.data;
  if (!(l instanceof CChar) && !(r instanceof CChar)) return l == r;
  if (l instanceof CChar && r instanceof CChar) return l.code === r.code;
  const c = (l instanceof CChar ? l : r) as CChar;
  const o = l instanceof CChar ? r : l;
  if (typeof o === 'string') return c.code === charCode(o);
  return c.num() === Number(o);
}

/** Character code of a value: a char, a one-char string or a number. */
function charCode(v: unknown): number {
  if (v instanceof CChar) return v.code;
  if (typeof v === 'string') return v.length ? v.charCodeAt(0) : 0;
  return Number(v ?? 0) | 0;
}

/** Declared-kind equivalent of a C cast type name (for integer promotion of the cast result), undefined when not a plain integer type. */
function castKind(type: string): ValKind | undefined {
  if (type.includes('*')) return undefined;
  const words = type.split(' ').filter((w) => w && !['const', 'volatile', 'static', 'register'].includes(w));
  const has = (...n: string[]) => n.some((w) => words.includes(w));
  const longs = words.filter((w) => w === 'long').length;
  if (has('float', 'double', 'bool', 'boolean', 'int64_t', 'uint64_t') || longs >= 2) return undefined;
  const uns = has('unsigned', 'uint8_t', 'uint16_t', 'uint32_t', 'size_t', 'byte');
  if (has('char', 'int8_t', 'uint8_t', 'byte')) return uns ? 'u8' : 'i8';
  if (has('short', 'int16_t', 'uint16_t')) return uns ? 'u16' : 'i16';
  if (has('uint32_t') || (has('unsigned') && longs === 1)) return 'u32';
  if (has('int32_t') || longs === 1) return 'i32';
  if (has('size_t')) return 'uint';
  if (has('unsigned')) return 'uint';
  if (has('int', 'signed')) return 'int';
  return undefined;
}

/** C cast by full type name. (char) gives a char, integer casts give codes and wrap to their width, pointer casts pass the value through (this interpreter has no raw pointers). */
function castValue(type: string, v: unknown, intBits = 32): unknown {
  if (type.includes('*')) return v;
  const words = type.split(' ').filter((w) => w && !['const', 'volatile', 'static', 'register'].includes(w));
  const has = (...n: string[]) => n.some((w) => words.includes(w));
  const num = (): number => (v instanceof CChar ? v.num() : typeof v === 'string' ? (v.length === 1 ? v.charCodeAt(0) : Number(v)) : Number(v));
  if (has('float', 'double')) return num();
  if (has('bool', 'boolean')) return num() ? 1 : 0;
  if (words.includes('char') && !has('unsigned')) return has('signed') ? ((num() << 24) >> 24) : mkChar(Math.trunc(num()));
  if (typeof v === 'string' && v.length !== 1 && Number.isNaN(Number(v))) return v;
  const n = Math.trunc(num());
  if (has('uint8_t', 'byte') || (has('unsigned') && has('char'))) return n & 0xff;
  if (has('int8_t')) return (n << 24) >> 24;
  if (has('uint16_t') || (has('unsigned') && has('short'))) return n & 0xffff;
  if (has('int16_t', 'short')) return (n << 16) >> 16;
  if (has('size_t') && intBits === 16) return n & 0xffff; // AVR size_t is an unsigned int
  if (has('uint32_t', 'size_t') || (has('unsigned') && words.includes('long'))) return n >>> 0;
  if (has('unsigned')) return intBits === 16 ? n & 0xffff : n >>> 0; // unsigned int is the board's int width
  if (has('uint64_t')) return n < 0 ? n + 2 ** 64 : n;
  if (intBits === 16 && has('int', 'signed') && !has('long', 'int32_t', 'int64_t')) return (n << 16) >> 16; // AVR int is 16 bits
  return has('int', 'long', 'int32_t', 'int64_t', 'signed') ? (has('int64_t') || words.filter((w) => w === 'long').length >= 2 ? n : n | 0) : v;
}

function cStr(v: unknown): string | null {
  if (typeof v === 'string') { const z = v.indexOf('\0'); return z < 0 ? v : v.slice(0, z); }
  if (Array.isArray(v)) {
    if ((v as any).__float) return null;
    let t = '';
    for (const e of v) { const c = e instanceof CChar ? e.code : typeof e === 'string' ? (e.length === 1 ? e.charCodeAt(0) : NaN) : e; if (typeof c !== 'number' || !Number.isFinite(c)) return null; if ((c & 0xff) === 0) break; t += String.fromCharCode(c & 0xff); }
    return t;
  }
  return null;
}

/** Little-endian byte view of a string (with its NUL) or an integer array of known element size. Null for floats, structs and mixed arrays. */
function byteList(v: unknown): number[] | null {
  if (typeof v === 'string') return [...Array.from(v, (c) => c.charCodeAt(0) & 0xff), 0];
  if (!Array.isArray(v) || (v as any).__float) return null;
  const sz = (v as any).__esz ?? 4;
  if (sz !== 1 && sz !== 2 && sz !== 4) return null;
  const out: number[] = [];
  for (const el of v) {
    const e = el instanceof CChar ? el.code : typeof el === 'string' && el.length === 1 ? el.charCodeAt(0) : el;
    if (typeof e !== 'number' || !Number.isInteger(e)) return null;
    for (let b = 0; b < sz; b++) out.push((e >>> (8 * b)) & 0xff);
  }
  return out;
}

/** Write bytes into an integer array of known element size; false when the destination cannot take them as asked. */
function writeBytes(dst: unknown, bytes: number[], offset: number): boolean {
  if (!Array.isArray(dst) || (dst as any).__float) return false;
  const sz = (dst as any).__esz ?? 4;
  if (sz !== 1 && sz !== 2 && sz !== 4) return false;
  if (offset % sz !== 0 || bytes.length % sz !== 0 || offset + bytes.length > dst.length * sz) return false;
  for (let i = 0; i < bytes.length; i += sz) {
    let val = 0;
    for (let b = 0; b < sz; b++) val |= bytes[i + b] << (8 * b);
    dst[(offset + i) / sz] = (dst as any).__chr && sz === 1 ? mkChar(val) : sz === 4 ? val | 0 : val;
  }
  return true;
}

/** Arduino Print::printFloat: nan, inf (either sign), ovf beyond +-4294967040.0 (ArduinoCore-avr and arduino-esp32 Print.cpp, per QA). */
function serialFloat(v: number, d: number): string {
  if (Number.isNaN(v)) return 'nan';
  if (!Number.isFinite(v)) return 'inf';
  if (Math.abs(v) > 4294967040.0) return 'ovf';
  return v.toFixed(d);
}

/** C printf("%.Nf"): exact value of the double, ties to even (JS toFixed rounds an exact tie up: 2.25 -> 2.3, C gives 2.2). */
function cFixed(x: number, d: number): string {
  const neg = x < 0 || Object.is(x, -0);
  const dv = new DataView(new ArrayBuffer(8));
  dv.setFloat64(0, Math.abs(x));
  const bits = dv.getBigUint64(0);
  const ef = Number((bits >> 52n) & 0x7ffn);
  const f = bits & ((1n << 52n) - 1n);
  const mant = ef === 0 ? f : f | (1n << 52n);
  const exp2 = ef === 0 ? -1074 : ef - 1075;
  const num = mant * 10n ** BigInt(d);
  let q: bigint;
  if (exp2 >= 0) q = num << BigInt(exp2);
  else {
    const sh = BigInt(-exp2);
    q = num >> sh;
    const rem = num & ((1n << sh) - 1n);
    const half = 1n << (sh - 1n);
    if (rem > half || (rem === half && (q & 1n) === 1n)) q += 1n;
  }
  const digits = q.toString().padStart(d + 1, '0');
  const body = d > 0 ? `${digits.slice(0, digits.length - d)}.${digits.slice(digits.length - d)}` : digits;
  return (neg ? '-' : '') + body;
}

function serialFormat(v: unknown, fmt?: unknown): string {
  if (v instanceof CFloat) {
    const d = typeof fmt === 'number' && fmt >= 0 && fmt <= 9 ? fmt : 2;
    return serialFloat(v.v, d);
  }
  if (Array.isArray(v) && (v as any).__esz === 1) return cStr(v) ?? String(v);
  if (v instanceof CChar && typeof fmt === 'number') return serialFormat(v.num(), fmt);
  if (typeof v !== 'number') return String(v ?? '');
  const f = typeof fmt === 'number' ? fmt : undefined;
  if (Number.isInteger(v)) {
    if (f === 16 || f === 8 || f === 2) return (Math.trunc(v) >>> 0).toString(f).toUpperCase();
    if (f !== undefined && f >= 0 && f <= 9 && f !== 2 && f !== 8) return v.toFixed(f);
    return String(v);
  }
  if (!Number.isFinite(v) || Math.abs(v) > 4294967040.0) return serialFloat(v, 2);
  return v.toFixed(f !== undefined && f >= 0 && f <= 9 ? f : 2);
}

/** Text a value contributes to a String concatenation: floats take 2 decimals (String::concat(double) goes through dtostrf with 2 places), everything else its usual text. */
/** Builtins that keep a bool as a bool (they print it, store it or compare it); every other builtin gets 1 or 0. */
const BOOL_KEEPING = new Set(['print', '__list', '__tuple', '__listrep', '__in', '__inseq', '__pct', '__printkw', '__note', 'bool', 'max', 'min', 'str']);

function strPiece(v: unknown): string {
  const isF = v instanceof CFloat || (typeof v === 'number' && !Number.isInteger(v));
  if (!isF) return String(v);
  const n = v instanceof CFloat ? v.v : Number(v);
  return Number.isFinite(n) ? n.toFixed(2) : Number.isNaN(n) ? 'nan' : n > 0 ? 'inf' : '-inf';
}

function applyAssignOp(op: string, cur: any, val: any, floatRhs = false): any {
  switch (op) {
    case '=': return val;
    case '+=': return typeof cur === 'string' ? cur + strPiece(floatRhs && typeof val === 'number' ? new CFloat(val) : val) : Number(cur) + Number(val);
    case '-=': return Number(cur) - Number(val);
    case '*=': return Number(cur) * Number(val);
    case '/=': return Number(val) === 0 ? cur : Number(cur) / Number(val);
    case '%=': return Number(val) === 0 ? cur : Number(cur) % Number(val);
    case '|=': return Number(cur) | Number(val);
    case '&=': return Number(cur) & Number(val);
    case '^=': return Number(cur) ^ Number(val);
    default: return val;
  }
}

function formatPrintf(fmt: string, args: any[], intBits = 32, noFloat = false): string {
  let idx = 0;
  const out = fmt.replace(/%([-+ 0#]*)(\d+|\*)?(?:\.(\d+|\*))?(hh|h|ll|l|z|j|t)?([diuoxXfFcsSeEgG%])/g, (spec, flags: string, width?: string, prec?: string, lenMod?: string, conv?: string) => {
    if (conv === '%') return '%';
    // integer argument width: plain int is the board's int (16 bits on AVR), l is 32, h 16, hh 8
    const ibits = lenMod === 'hh' ? 8 : lenMod === 'h' ? 16 : lenMod === 'l' ? 32 : lenMod === 'll' || lenMod === 'j' ? 64 : intBits;
    const wrapI = (n: number, signed: boolean): number => {
      if (ibits >= 64) return n;
      const m = 2 ** ibits;
      const u = ((n % m) + m) % m;
      return signed && u >= m / 2 ? u - m : u;
    };
    // '*' takes the width (then the precision) from the argument list; a negative width means left-justify
    if (width === '*') { const wv = Math.trunc(Number(args[idx++] ?? 0)); if (wv < 0) { flags += '-'; width = String(-wv); } else width = String(wv); }
    if (prec === '*') { const pv = Math.trunc(Number(args[idx++] ?? 0)); prec = pv < 0 ? undefined : String(pv); }
    const val = args[idx++];
    if (val === undefined) return spec;
    const left = flags.includes('-');
    const plus = flags.includes('+');
    const space = flags.includes(' ');
    const zero = flags.includes('0') && !left;
    const w = width ? Math.min(Number(width), 256) : 0;
    const pr = prec === undefined ? 0 : Math.min(Number(prec), 99);
    let body: string;
    let numeric = true;
    let neg = false;
    const sign = (n: number) => (n < 0 ? '-' : plus ? '+' : space ? ' ' : '');
    const fv = Number(val);
    if (noFloat && 'fFeEgG'.includes(conv!)) {
      // avr-libc's default vfprintf has no floating point: it prints '?' (width and '-' still apply) and skips the double
      body = '?';
      numeric = false;
    } else if ('fFeEgG'.includes(conv!) && typeof val !== 'string' && !Number.isFinite(fv)) {
      // C printf prints nan / inf (upper case for F, E, G), never "NaN" or "Infinity"
      body = (Number.isNaN(fv) ? '' : sign(fv)) + (Number.isNaN(fv) ? 'nan' : 'inf');
      if (conv === 'F' || conv === 'E' || conv === 'G') body = body.toUpperCase();
      numeric = false;
    } else switch (conv) {
      case 'd': case 'i': case 'u': {
        const n = wrapI(Math.trunc(Number(val)), conv !== 'u');
        neg = n < 0;
        body = String(Math.abs(n));
        if (prec !== undefined && pr === 0 && n === 0) body = ''; // C: a zero value with precision 0 prints no digits
        if (prec !== undefined) body = body.padStart(pr, '0');
        body = sign(n) + body;
        break;
      }
      case 'o': {
        const n = wrapI(Math.trunc(Number(val)), false);
        body = n.toString(8);
        if (prec !== undefined && pr === 0 && n === 0) body = '';
        if (prec !== undefined) body = body.padStart(pr, '0');
        if (flags.includes('#') && !body.startsWith('0')) body = '0' + body; // '#' forces a leading 0, even for an empty .0 body
        break;
      }
      case 'x': case 'X': {
        const n = wrapI(Math.trunc(Number(val)), false);
        body = n.toString(16);
        if (conv === 'X') body = body.toUpperCase();
        if (prec !== undefined && pr === 0 && n === 0) body = '';
        if (prec !== undefined) body = body.padStart(pr, '0');
        if (flags.includes('#') && n !== 0) body = (conv === 'X' ? '0X' : '0x') + body;
        break;
      }
      case 'f': case 'F': {
        const n = Number(val);
        body = (n < 0 ? '' : sign(n)) + cFixed(n, prec === undefined ? 6 : pr);
        break;
      }
      case 'e': case 'E': {
        const n = Number(val);
        body = sign(n) + Math.abs(n).toExponential(prec === undefined ? 6 : pr).replace(/e([+-])(\d)$/, 'e$10$2');
        if (conv === 'E') body = body.toUpperCase();
        break;
      }
      case 'g': case 'G': {
        const n = Number(val);
        body = sign(n) + String(Number(Math.abs(n).toPrecision(prec === undefined ? 6 : Math.max(1, Number(prec)))));
        break;
      }
      case 'c':
        numeric = false;
        body = typeof val === 'number' ? String.fromCharCode(val) : String(val).charAt(0);
        break;
      default:
        numeric = false;
        body = String(val);
        if (prec !== undefined) body = body.slice(0, Number(prec));
    }
    if (body.length >= w) return body;
    if (left) return body.padEnd(w, ' ');
    if (zero && numeric && !(prec !== undefined && 'diuoxX'.includes(conv!))) {
      const signLen = /^0[xX]/.test(body) ? 2 : /^[-+ ]/.test(body) ? 1 : 0; // zeros go after the sign or the 0x prefix
      return body.slice(0, signLen) + body.slice(signLen).padStart(w - signLen, '0');
    }
    return body.padStart(w, ' ');
  });
  return out.replace(/\\n/g, '\n').replace(/\\r/g, '\r');
}
