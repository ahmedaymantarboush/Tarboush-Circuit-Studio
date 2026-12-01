// I2C master waveforms on pads: byte-level transactions -> cycle-stamped SDA/SCL edges, and back.
// Sibling of uartPad.ts: the bus layer (devices/i2c.ts) sees whole transactions, so a pad observer
// (a logic analyzer, a second MCU as slave) had no waveform. These functions synthesize the edges a
// real master would put on the pads from the transaction and its result, and decode them back.
// Label: generic-model. Edges are SYNTHESIZED from the byte stream at the configured bus clock,
// never captured from silicon; open-drain drivers (who pulls the line low) are not distinguishable
// on the wire and are not modelled.
//
// Protocol and timing sources (opened and read, numbers cited not text copied):
// - NXP UM10204 rev. 6 "I2C-bus specification and user manual", section 3.1 (START/STOP, byte
//   format, ACK/NACK, clock stretching) and Table 10 (F/S-mode timing minimums: tHD;STA, tLOW,
//   tHIGH, tSU;STA, tSU;DAT, tSU;STO, tBUF). Data is MSB first (3.1.3), a master-receiver ACKs
//   every byte but the last and NACKs the last (3.1.5/3.1.6), a repeated START is a START without
//   a preceding STOP (3.1.4).
// - ESP32-S3 Technical Reference Manual, I2C controller chapter, via the ESP-IDF I2C guide:
//   two controllers (ports) I2C0/I2C1 on ESP32, S2, S3, P4 and H2 (one on C2/C3/C6), SDA/SCL routed
//   to any GPIO through the GPIO matrix, Standard-mode up to 100 kHz and Fast-mode up to 400 kHz,
//   master-mode SCL not above 400 kHz.

/** One pad transition. `line` names the wire; `level` is the logic level after the edge. */
export interface I2cPadEdge { cycle: number; line: 'sda' | 'scl'; level: 0 | 1 }

/** UM10204 rev. 6 Table 10 minimums, microseconds, per mode. */
const UM10204_MIN_US = {
  standard: { tHdSta: 4.0, tLow: 4.7, tHigh: 4.0, tSuSta: 4.7, tSuDat: 0.25, tSuSto: 4.0, tBuf: 4.7 },
  fast: { tHdSta: 0.6, tLow: 1.3, tHigh: 0.6, tSuSta: 0.6, tSuDat: 0.1, tSuSto: 0.6, tBuf: 1.3 },
} as const;

/** Fast-mode ceiling (UM10204 Table 10); ESP32-S3 master mode also warns SCL must not exceed it. */
export const I2C_MAX_SCL_HZ = 400_000;
/** Arduino Wire default bus clock when setClock was never called. */
export const I2C_DEFAULT_SCL_HZ = 100_000;

export interface I2cCycleTiming {
  mode: 'standard' | 'fast';
  /** SCL period in cycles: round(hz / sclHz). */
  period: number;
  tLow: number;
  tHigh: number;
  tHdSta: number;
  tSuSta: number;
  tSuSto: number;
  tBuf: number;
  /** SDA changes this many cycles after SCL falls (data setup): the UM10204 tSU;DAT minimum, at least 1 cycle. */
  sdaSetup: number;
}

/** SCL timing in engine cycles for a bus clock at a CPU clock. Throws on inputs the spec rules out. */
export function i2cCycleTiming(sclHz: number, hz: number): I2cCycleTiming {
  if (!hz || hz <= 0 || !Number.isFinite(hz)) throw new Error('i2cCycleTiming needs a positive hz');
  if (!sclHz || sclHz <= 0 || !Number.isFinite(sclHz)) throw new Error('i2cCycleTiming needs a positive sclHz');
  if (sclHz > I2C_MAX_SCL_HZ) throw new Error(`i2cCycleTiming: ${sclHz} Hz is above Fast-mode (${I2C_MAX_SCL_HZ} Hz); UM10204 F/S modes only`);
  const m = UM10204_MIN_US[sclHz <= 100_000 ? 'standard' : 'fast'];
  const cyc = (us: number) => Math.max(1, Math.round(us * 1e-6 * hz));
  const period = Math.round(hz / sclHz);
  // Below 8 cycles per SCL period the setup offsets cannot be placed inside a half period.
  if (period < 8) throw new Error(`i2cCycleTiming: hz ${hz} is too low to place I2C edges at ${sclHz} Hz SCL`);
  const lowMin = cyc(m.tLow), highMin = cyc(m.tHigh);
  if (period < lowMin + highMin) throw new Error(`i2cCycleTiming: ${sclHz} Hz at hz ${hz} cannot meet the UM10204 tLOW+tHIGH minimums`);
  const tLow = Math.max(Math.ceil(period / 2), lowMin);
  const tHigh = period - tLow; // the frequency stays exact; the low half grows to meet tLOW
  return {
    mode: sclHz <= 100_000 ? 'standard' : 'fast',
    period, tLow, tHigh,
    tHdSta: cyc(m.tHdSta), tSuSta: cyc(m.tSuSta), tSuSto: cyc(m.tSuSto), tBuf: cyc(m.tBuf),
    sdaSetup: Math.min(cyc(m.tSuDat), tLow - 1),
  };
}

/** One addressed segment of a transaction (START/Sr, address byte, data, per-byte ACKs). */
export interface I2cSegment {
  /** 7-bit slave address; masked with 0x7f. 10-bit addressing (UM10204 3.1.8) is not modelled. */
  address: number;
  /** true: master-receiver (bytes are what the slave sent); false: master-transmitter. */
  read: boolean;
  /** Data bytes: sent by the master on a write, by the slave on a read. */
  bytes: number[];
  /** The slave pulled SDA low for the address byte. false: the master aborts to STOP after the NACK. */
  addressAck: boolean;
  /**
   * Write only: the slave's per-byte ACKs. Defaults to ACK for every byte: the byte-level device
   * API (I2cDevice.write takes the whole array) has no per-byte view, so a mid-write NACK cannot be
   * told from an accepted byte. Reads ignore this: a master-receiver always ACKs all but the last byte.
   */
  dataAcks?: boolean[];
}

export interface I2cEdgeOptions {
  hz: number;
  sclHz?: number;
  startCycle?: number;
  /** The bus is already held by this master (no STOP since the last segment): open with a repeated START. */
  fromHeldBus?: boolean;
  /** End with a STOP (default true). false leaves the bus held; the next call must pass fromHeldBus. */
  stop?: boolean;
  /** Line levels at startCycle; defaults to an idle bus (both high), or SDA high / SCL low with fromHeldBus. */
  initialLevels?: { sda: 0 | 1; scl: 0 | 1 };
  /**
   * Clock stretching (UM10204 3.1.7): extra SCL-low cycles before the rising edge of clock pulse
   * `bit` (0-based across the whole transaction, address byte first). Default none: the byte-level
   * device models cannot hold SCL, so no stretch is ever inserted by the bus layer.
   */
  stretchLowCycles?: (bit: number) => number;
}

interface Wave {
  edges: I2cPadEdge[];
  t: number;
  sda: 0 | 1;
  scl: 0 | 1;
  bit: number;
}

function emit(w: Wave, line: 'sda' | 'scl', level: 0 | 1, at: number) {
  if (w[line] === level) return; // only changes are edges
  w.edges.push({ cycle: at, line, level });
  w[line] = level;
}

/** One SCL clock pulse with the SDA level for it, placed inside the current low window at w.t. */
function clockBit(w: Wave, tm: I2cCycleTiming, opts: I2cEdgeOptions, level: 0 | 1) {
  const stretch = Math.max(0, Math.trunc(opts.stretchLowCycles?.(w.bit) ?? 0));
  emit(w, 'sda', level, w.t + tm.sdaSetup);
  emit(w, 'scl', 1, w.t + tm.tLow + stretch);
  emit(w, 'scl', 0, w.t + tm.tLow + stretch + tm.tHigh);
  w.t += tm.tLow + stretch + tm.tHigh;
  w.bit++;
}

function clockByte(w: Wave, tm: I2cCycleTiming, opts: I2cEdgeOptions, byte: number, ack: boolean) {
  for (let i = 7; i >= 0; i--) clockBit(w, tm, opts, ((byte >> i) & 1) as 0 | 1); // MSB first, UM10204 3.1.3
  clockBit(w, tm, opts, ack ? 0 : 1); // ACK pulls SDA low, a NACK leaves it high
}

function startCondition(w: Wave, tm: I2cCycleTiming, repeated: boolean) {
  if (repeated) {
    // Release SDA, raise SCL, wait tSU;STA, then a normal START (UM10204 3.1.4).
    emit(w, 'sda', 1, w.t + tm.sdaSetup);
    emit(w, 'scl', 1, w.t + tm.tLow);
    w.t += tm.tLow + tm.tSuSta;
  }
  emit(w, 'sda', 0, w.t); // SDA falls while SCL is high: the START condition
  emit(w, 'scl', 0, w.t + tm.tHdSta);
  w.t += tm.tHdSta;
}

function stopCondition(w: Wave, tm: I2cCycleTiming) {
  emit(w, 'sda', 0, w.t + tm.sdaSetup); // SDA low while SCL is low, so its rise later is the STOP
  emit(w, 'scl', 1, w.t + tm.tLow);
  emit(w, 'sda', 1, w.t + tm.tLow + tm.tSuSto); // SDA rises while SCL is high: the STOP condition
  w.t += tm.tLow + tm.tSuSto;
}

/**
 * The cycle-stamped SDA/SCL edges one transaction puts on the pads. `endCycle` is the earliest
 * cycle a following START may fall on: after a STOP it includes the UM10204 bus-free time tBUF;
 * for a held bus (stop: false) it is the cycle after the last edge.
 * A segment whose address NACKs aborts the transaction to STOP right after the address byte
 * (a master cannot reach the next segment without an answering slave); later segments are dropped.
 */
export function i2cTransactionEdges(segments: I2cSegment[], opts: I2cEdgeOptions): { edges: I2cPadEdge[]; endCycle: number; levels: { sda: 0 | 1; scl: 0 | 1 } } {
  if (!segments.length) throw new Error('i2cTransactionEdges needs at least one segment');
  const sclHz = opts.sclHz ?? I2C_DEFAULT_SCL_HZ;
  const tm = i2cCycleTiming(sclHz, opts.hz);
  const w: Wave = { edges: [], t: opts.startCycle ?? 0, bit: 0, ...(opts.initialLevels ?? { sda: 1, scl: opts.fromHeldBus ? 0 : 1 }) };
  let stop = opts.stop !== false;
  for (let s = 0; s < segments.length; s++) {
    const seg = segments[s];
    startCondition(w, tm, s > 0 || !!opts.fromHeldBus);
    clockByte(w, tm, opts, ((seg.address & 0x7f) << 1) | (seg.read ? 1 : 0), seg.addressAck);
    if (!seg.addressAck) { stop = true; break; } // NACKed address: abort to STOP, rest of the plan is unreachable
    if (seg.read) {
      for (let i = 0; i < seg.bytes.length; i++) clockByte(w, tm, opts, seg.bytes[i] & 0xff, i < seg.bytes.length - 1); // master ACKs all but the last
    } else {
      const acks = seg.dataAcks ?? seg.bytes.map(() => true);
      for (let i = 0; i < seg.bytes.length; i++) clockByte(w, tm, opts, seg.bytes[i] & 0xff, acks[i] !== false);
    }
  }
  if (stop) stopCondition(w, tm);
  return { edges: w.edges, endCycle: stop ? w.t + tm.tBuf : w.t, levels: { sda: w.sda, scl: w.scl } };
}

/** One transfer as a pad observer decodes it from the edges alone. */
export interface I2cTransfer {
  /** Cycle of the START (or repeated START) edge. */
  startCycle: number;
  /** This transfer followed the previous one without a STOP between. */
  repeatedStart: boolean;
  address: number;
  read: boolean;
  addressAck: boolean;
  /** Data bytes (sent by the master on a write, by the slave on a read). */
  bytes: number[];
  /** The 9th-bit ACK after each data byte (the slave's on a write, the master's on a read). */
  dataAcks: boolean[];
  /** Cycle of the STOP edge, or null when the bus was left held. */
  stopCycle: number | null;
}

/**
 * The inverse of i2cTransactionEdges: what any pad observer (logic analyzer, a second MCU acting as
 * slave) sees, decoded from the edge stream alone. Protocol-state decode (START = SDA falls while
 * SCL is high, STOP = SDA rises while SCL is high, bits sampled on SCL rising), so it needs no clock
 * rate. Bits that never completed a byte before a STOP/Sr are counted in partialBits and dropped.
 */
export function decodeI2cEdges(edges: I2cPadEdge[]): { transfers: I2cTransfer[]; partialBits: number } {
  const sorted = [...edges].sort((a, b) => a.cycle - b.cycle || (a.line === b.line ? 0 : a.line === 'sda' ? -1 : 1));
  const transfers: I2cTransfer[] = [];
  let sda: 0 | 1 = 1, scl: 0 | 1 = 1;
  let inFrame = false, repeated = false, partialBits = 0;
  let bits: number[] = [], bytes: number[] = [], acks: boolean[] = [];
  let startCycle = 0;
  let sclHighOpen = false; // the last SCL rise had no fall yet: a STOP right after it is the STOP's own setup, not data

  const close = (stopCycle: number | null) => {
    if (stopCycle !== null && sclHighOpen && bits.length) bits.pop(); // the STOP sequence's SCL rise sampled the SDA-low setup
    sclHighOpen = false;
    if (bits.length) { partialBits += bits.length; bits = []; }
    if (!bytes.length) return; // a START with no clocked byte carries nothing
    const [first, ...data] = bytes;
    transfers.push({
      startCycle, repeatedStart: repeated,
      address: (first >> 1) & 0x7f, read: (first & 1) === 1, addressAck: acks[0],
      bytes: data, dataAcks: acks.slice(1), stopCycle,
    });
    bytes = []; acks = [];
  };

  for (const e of sorted) {
    if (e.line === 'sda') {
      if (scl === 1 && e.level === 0) { // START or repeated START
        if (inFrame) { close(null); repeated = true; } else repeated = false;
        inFrame = true; startCycle = e.cycle; bits = [];
      } else if (scl === 1 && e.level === 1 && inFrame) { // STOP
        close(e.cycle); inFrame = false;
      }
      sda = e.level;
    } else {
      if (e.level === 1 && inFrame) { // SCL rising: sample SDA
        bits.push(sda);
        sclHighOpen = true;
        if (bits.length === 9) {
          const b = bits.slice(0, 8).reduce((v, bit) => (v << 1) | bit, 0);
          bytes.push(b); acks.push(bits[8] === 0);
          bits = [];
        }
      } else if (e.level === 0) sclHighOpen = false;
      scl = e.level;
    }
  }
  if (inFrame) close(null); // held bus: no STOP seen
  return { transfers, partialBits };
}

/** The byte-level bus the pad master drives (the transaction API of devices/i2c.ts I2cBus). */
export interface I2cByteBus {
  write(address: number, bytes: number[]): boolean;
  read(address: number, count: number): number[] | null;
}

/**
 * One I2C controller (a port) on the pad path: runs byte-level transactions on the bus and emits
 * exactly the edges they put on the wire, so the two views can never disagree. Holds per-port
 * state: the configured bus clock (Wire.setClock), bus-free spacing (tBUF) and a held bus
 * (endTransmission(false) / requestFrom(..., false) chains become repeated STARTs).
 */
export class I2cPadMaster {
  private sclHz = I2C_DEFAULT_SCL_HZ;
  private nextFreeCycle = 0;
  private heldCursor: number | null = null;
  /** Line levels where the bus was left held (SCL low after the last clock; SDA is the last ACK/NACK level). */
  private heldLevels: { sda: 0 | 1; scl: 0 | 1 } = { sda: 1, scl: 0 };

  constructor(
    readonly port: number,
    private opts: {
      hz: number;
      nowCycle: () => number;
      onEdges: (edges: I2cPadEdge[]) => void;
      stretchLowCycles?: (bit: number) => number;
    },
  ) {
    if (!opts.hz || opts.hz <= 0) throw new Error('I2cPadMaster needs a positive hz');
  }

  get clockHz() { return this.sclHz; }

  /** Wire.setClock: validates against the F/S-mode limits, so a bad clock fails loudly at the call. */
  setClock(sclHz: number) {
    i2cCycleTiming(sclHz, this.opts.hz);
    this.sclHz = sclHz;
  }

  /** A held bus keeps no tBUF claim on the future. */
  get busHeld() { return this.heldCursor !== null; }

  /** Write, with the edges. @returns the address ACK (Arduino endTransmission()==0). */
  write(bus: I2cByteBus, address: number, bytes: number[], o: { stop?: boolean } = {}): boolean {
    const ack = bus.write(address, bytes);
    this.emit([{ address, read: false, bytes, addressAck: ack }], o.stop !== false);
    return ack;
  }

  /** Read, with the edges (the slave's bytes on the wire are the bytes the bus returned). */
  read(bus: I2cByteBus, address: number, count: number, o: { stop?: boolean } = {}): number[] | null {
    const data = bus.read(address, count);
    this.emit([{ address, read: true, bytes: data ?? [], addressAck: data !== null }], o.stop !== false);
    return data;
  }

  /** Write then read across one repeated START (the register-read shape), with the edges. */
  writeRead(bus: I2cByteBus, address: number, bytes: number[], count: number, o: { stop?: boolean } = {}): number[] | null {
    if (!bus.write(address, bytes)) {
      this.emit([{ address, read: false, bytes, addressAck: false }], true);
      return null;
    }
    const data = bus.read(address, count);
    this.emit([
      { address, read: false, bytes, addressAck: true },
      { address, read: true, bytes: data ?? [], addressAck: data !== null },
    ], o.stop !== false);
    return data;
  }

  /** STOP for a bus left held (Wire.end()). No-op on an idle bus. */
  release() {
    if (this.heldCursor === null) return;
    const start = Math.max(this.opts.nowCycle(), this.heldCursor);
    // A bare STOP from a held bus: SDA rises while SCL rises, no further clocks.
    const tm = i2cCycleTiming(this.sclHz, this.opts.hz);
    const w: Wave = { edges: [], t: start, ...this.heldLevels, bit: 0 };
    stopCondition(w, tm);
    this.nextFreeCycle = w.t + tm.tBuf;
    this.heldCursor = null;
    if (w.edges.length) this.opts.onEdges(w.edges);
  }

  private emit(segments: I2cSegment[], stop: boolean) {
    const held = this.heldCursor !== null;
    const startCycle = Math.max(this.opts.nowCycle(), held ? this.heldCursor! : this.nextFreeCycle);
    const { edges, endCycle, levels } = i2cTransactionEdges(segments, {
      hz: this.opts.hz, sclHz: this.sclHz, startCycle, fromHeldBus: held, stop,
      initialLevels: held ? this.heldLevels : undefined,
      stretchLowCycles: this.opts.stretchLowCycles,
    });
    if (stop) { this.nextFreeCycle = endCycle; this.heldCursor = null; }
    else { this.heldCursor = endCycle; this.heldLevels = { sda: levels.sda, scl: 0 }; }
    this.opts.onEdges(edges);
  }
}
