import { describe, expect, it } from 'vitest';
import {
  decodeI2cEdges,
  i2cCycleTiming,
  i2cTransactionEdges,
  I2cPadMaster,
  I2C_DEFAULT_SCL_HZ,
  I2C_MAX_SCL_HZ,
  type I2cPadEdge,
} from '../simulation/esp32sim/i2cPad';

// Brief 3 test matrix (spec-only: NXP UM10204 rev. 6 timing and protocol; ESP32-S3 TRM I2C chapter
// for the two ports and the GPIO matrix). generic-model: edges synthesized from transactions at the
// configured bus clock, never captured from silicon.
//
// [x] write 1 byte            [x] write 4 bytes           [x] read 3 bytes (ACK, ACK, NACK)
// [x] write-then-read, repeated START                    [x] NACK on an absent address
// [x] port 1 on different pins (independent buses)       [x] edge times match the clock
// plus: 100/400 kHz mode timing, held-bus release, tBUF spacing, byte-level/edge agreement.

const HZ = 240_000_000; // ESP32-S3 at 240 MHz (catalog clockMhz)
const CYC = (us: number) => Math.round(us * 1e-6 * HZ);

const sda = (edges: I2cPadEdge[]) => edges.filter((e) => e.line === 'sda');
const scl = (edges: I2cPadEdge[]) => edges.filter((e) => e.line === 'scl');

describe('i2cCycleTiming: UM10204 Table 10 minimums in cycles', () => {
  it('standard-mode 100 kHz: 2400-cycle period split 1200/1200, all minimums met', () => {
    const t = i2cCycleTiming(100_000, HZ);
    expect(t).toEqual({
      mode: 'standard', period: 2400, tLow: 1200, tHigh: 1200,
      tHdSta: CYC(4.0), tSuSta: CYC(4.7), tSuSto: CYC(4.0), tBuf: CYC(4.7), sdaSetup: CYC(0.25),
    });
  });
  it('fast-mode 400 kHz: 600-cycle period, tLOW grows to the 1.3 us minimum (312 cycles), tHIGH keeps the rest', () => {
    const t = i2cCycleTiming(400_000, HZ);
    expect(t.mode).toBe('fast');
    expect(t.period).toBe(600);
    expect(t.tLow).toBe(312); // max(ceil(600/2), round(1.3us)) = 312
    expect(t.tHigh).toBe(288); // the frequency stays exact: tLOW + tHIGH = period
    expect(t.tHigh).toBeGreaterThanOrEqual(CYC(0.6));
    expect(t.sdaSetup).toBe(CYC(0.1));
  });
  it('rejects what the spec rules out: above Fast-mode, missing clocks, an hz too low to place edges', () => {
    expect(() => i2cCycleTiming(I2C_MAX_SCL_HZ + 1, HZ)).toThrow(/Fast-mode/);
    expect(() => i2cCycleTiming(0, HZ)).toThrow(/sclHz/);
    expect(() => i2cCycleTiming(100_000, 0)).toThrow(/hz/);
    expect(() => i2cCycleTiming(100_000, 500_000)).toThrow(/too low/); // 5 cycles per period
  });
});

describe('i2cTransactionEdges + decodeI2cEdges: the wire and its two views', () => {
  const roundTrip = (segments: Parameters<typeof i2cTransactionEdges>[0], opts: Parameters<typeof i2cTransactionEdges>[1] = { hz: HZ }) =>
    decodeI2cEdges(i2cTransactionEdges(segments, opts).edges);

  it('write 1 byte: START, address+W ACK, one data byte ACK, STOP; decodes back to the same transaction', () => {
    const r = roundTrip([{ address: 0x68, read: false, bytes: [0x6b], addressAck: true }]);
    expect(r.partialBits).toBe(0);
    expect(r.transfers).toEqual([
      { startCycle: 0, repeatedStart: false, address: 0x68, read: false, addressAck: true, bytes: [0x6b], dataAcks: [true], stopCycle: expect.any(Number) },
    ]);
  });

  it('write 4 bytes, MSB first: the data bits on SDA are the written bytes, all ACKed', () => {
    const bytes = [0x00, 0xa5, 0x5a, 0xff];
    const { edges } = i2cTransactionEdges([{ address: 0x3c, read: false, bytes, addressAck: true }], { hz: HZ });
    const r = decodeI2cEdges(edges);
    expect(r.transfers[0].bytes).toEqual(bytes);
    expect(r.transfers[0].dataAcks).toEqual([true, true, true, true]);
    // MSB first, on the wire: 0xa5 = 1010_0101. Sample SDA at the SCL rising edges of the first data byte.
    const sclRising = scl(edges).filter((e) => e.level === 1);
    const levelAt = (c: number) => { let l = 1; for (const e of edges) { if (e.cycle > c) break; if (e.line === 'sda') l = e.level; } return l; };
    // byte 0 is 0x00 (8 lows, no SDA change), byte 1 is 0xa5: its 8 sample points are sclRising[9+1+8 .. +8]
    const samples = sclRising.slice(18, 26).map((e) => levelAt(e.cycle));
    expect(samples).toEqual([1, 0, 1, 0, 0, 1, 0, 1]);
  });

  it('read 3 bytes: the slave data is on the wire and the master ACKs the first two, NACKs the last', () => {
    const r = roundTrip([{ address: 0x23, read: true, bytes: [0x83, 0x90, 0x00], addressAck: true }]);
    expect(r.transfers).toEqual([
      { startCycle: 0, repeatedStart: false, address: 0x23, read: true, addressAck: true, bytes: [0x83, 0x90, 0x00], dataAcks: [true, true, false], stopCycle: expect.any(Number) },
    ]);
  });

  it('write-then-read across a repeated START: no STOP between, both segments decode in order', () => {
    const { edges } = i2cTransactionEdges(
      [
        { address: 0x68, read: false, bytes: [0x3b], addressAck: true },
        { address: 0x68, read: true, bytes: [0x12, 0x34], addressAck: true },
      ],
      { hz: HZ },
    );
    const r = decodeI2cEdges(edges);
    expect(r.transfers).toHaveLength(2);
    expect(r.transfers[0]).toMatchObject({ repeatedStart: false, read: false, bytes: [0x3b], stopCycle: null });
    expect(r.transfers[1]).toMatchObject({ repeatedStart: true, read: true, bytes: [0x12, 0x34], dataAcks: [true, false], stopCycle: expect.any(Number) });
    // The repeated START is an SDA fall while SCL is high, after the write's last clock.
    const first = r.transfers[0], second = r.transfers[1];
    expect(second.startCycle).toBeGreaterThan(first.startCycle);
    const srEdge = edges.find((e) => e.cycle === second.startCycle);
    expect(srEdge).toMatchObject({ line: 'sda', level: 0 });
  });

  it('NACK on an absent address: address byte, NACK, STOP; no data clocks and the plan stops there', () => {
    const { edges } = i2cTransactionEdges(
      [
        { address: 0x42, read: false, bytes: [0xde, 0xad], addressAck: false },
        { address: 0x42, read: true, bytes: [0x00], addressAck: true }, // unreachable: dropped
      ],
      { hz: HZ },
    );
    const r = decodeI2cEdges(edges);
    expect(r.transfers).toHaveLength(1);
    expect(r.transfers[0]).toMatchObject({ address: 0x42, read: false, addressAck: false, bytes: [], stopCycle: expect.any(Number) });
  });

  it('edge times match the clock: START hold, bit period and data setup at 100 kHz on a 240 MHz CPU', () => {
    const { edges } = i2cTransactionEdges([{ address: 0x68, read: false, bytes: [0xff], addressAck: true }], { hz: HZ, sclHz: 100_000 });
    // START: SDA falls at 0, SCL falls after tHD;STA (4.0 us = 960 cycles, UM10204 Table 10).
    expect(edges[0]).toEqual({ cycle: 0, line: 'sda', level: 0 });
    expect(edges[1]).toEqual({ cycle: 960, line: 'scl', level: 0 });
    // First SCL rising edge: 960 + tLOW (1200). SCL period 2400 cycles = exactly 10 us = 100 kHz.
    const rising = scl(edges).filter((e) => e.level === 1);
    const falling = scl(edges).filter((e) => e.level === 0);
    expect(rising[0].cycle).toBe(960 + 1200);
    for (let i = 1; i < falling.length; i++) expect(falling[i].cycle - falling[i - 1].cycle).toBe(2400);
    // Data setup: the byte is 0xff, so SDA rises once, tSU;DAT (250 ns = 60 cycles) into the first low window.
    expect(sda(edges)[1]).toEqual({ cycle: 960 + 60, line: 'sda', level: 1 });
    // STOP: after the ACK bit, SCL high, then SDA rises tSU;STO (4.0 us) later.
    const last2 = edges.slice(-2);
    expect(last2[1]).toMatchObject({ line: 'sda', level: 1 });
    expect(last2[1].cycle - last2[0].cycle).toBe(960);
  });

  it('400 kHz: SCL period is 600 cycles (2.5 us) with the 1.3 us tLOW split', () => {
    const { edges } = i2cTransactionEdges([{ address: 0x68, read: false, bytes: [0x00], addressAck: true }], { hz: HZ, sclHz: 400_000 });
    const falling = scl(edges).filter((e) => e.level === 0);
    for (let i = 1; i < falling.length; i++) expect(falling[i].cycle - falling[i - 1].cycle).toBe(600);
  });

  it('clock stretching: a held SCL adds the stretch cycles to that bit only', () => {
    const seg = [{ address: 0x68, read: false, bytes: [0x00], addressAck: true }];
    const plain = i2cTransactionEdges(seg, { hz: HZ });
    const stretched = i2cTransactionEdges(seg, { hz: HZ, stretchLowCycles: (bit) => (bit === 8 ? 500 : 0) });
    const lastSclFall = (es: I2cPadEdge[]) => scl(es).filter((e) => e.level === 0).pop()!.cycle;
    expect(lastSclFall(stretched.edges) - lastSclFall(plain.edges)).toBe(500);
    expect(decodeI2cEdges(stretched.edges).transfers[0].bytes).toEqual([0x00]); // still decodes
  });

  it('guards: needs a segment list, and bit values above the masks are masked', () => {
    expect(() => i2cTransactionEdges([], { hz: HZ })).toThrow(/segment/);
    const r = roundTrip([{ address: 0x1ff, read: false, bytes: [0x1ff], addressAck: true }]);
    expect(r.transfers[0]).toMatchObject({ address: 0x7f, bytes: [0xff] });
  });
});

describe('I2cPadMaster: byte-level bus and edge stream agree, per port', () => {
  /** A toy byte-level bus: one device at `address` that ACKs and echoes a register file. */
  const toyBus = (address: number, regs: number[]) => ({
    writes: [] as number[][],
    write(a: number, bytes: number[]) { if (a !== address) return false; this.writes.push(bytes); return true; },
    read(a: number, count: number) { return a !== address ? null : regs.slice(0, count); },
  });
  const mkMaster = (port: number, sink: I2cPadEdge[][], now = () => 0) =>
    new I2cPadMaster(port, { hz: HZ, nowCycle: now, onEdges: (e) => sink.push(e) });

  it('a write drives the bus and the edges decode to the same transaction', () => {
    const sink: I2cPadEdge[][] = [];
    const bus = toyBus(0x68, []);
    const m = mkMaster(0, sink);
    expect(m.write(bus, 0x68, [0x6b, 0x00])).toBe(true);
    expect(bus.writes).toEqual([[0x6b, 0x00]]);
    const t = decodeI2cEdges(sink.flat()).transfers;
    expect(t).toHaveLength(1);
    expect(t[0]).toMatchObject({ address: 0x68, read: false, bytes: [0x6b, 0x00], dataAcks: [true, true] });
  });

  it('a read returns the bus bytes and puts exactly them on the wire', () => {
    const sink: I2cPadEdge[][] = [];
    const m = mkMaster(0, sink);
    expect(m.read(toyBus(0x23, [0x83, 0x90]), 0x23, 2)).toEqual([0x83, 0x90]);
    expect(decodeI2cEdges(sink.flat()).transfers[0]).toMatchObject({ read: true, bytes: [0x83, 0x90], dataAcks: [true, false] });
  });

  it('a NACKed write emits address+NACK+STOP and returns false', () => {
    const sink: I2cPadEdge[][] = [];
    const m = mkMaster(0, sink);
    expect(m.write(toyBus(0x68, []), 0x42, [0x01])).toBe(false);
    expect(decodeI2cEdges(sink.flat()).transfers[0]).toMatchObject({ address: 0x42, addressAck: false, bytes: [] });
  });

  it('endTransmission(false) then requestFrom: one held bus, one repeated START, one STOP', () => {
    const sink: I2cPadEdge[][] = [];
    const bus = toyBus(0x68, [0xaa, 0xbb]);
    const m = mkMaster(0, sink);
    m.write(bus, 0x68, [0x3b], { stop: false });
    expect(m.busHeld).toBe(true);
    expect(m.read(bus, 0x68, 2)).toEqual([0xaa, 0xbb]);
    expect(m.busHeld).toBe(false);
    const t = decodeI2cEdges(sink.flat()).transfers;
    expect(t).toHaveLength(2);
    expect(t[0]).toMatchObject({ repeatedStart: false, read: false, bytes: [0x3b], stopCycle: null });
    expect(t[1]).toMatchObject({ repeatedStart: true, read: true, bytes: [0xaa, 0xbb], stopCycle: expect.any(Number) });
  });

  it('writeRead is the same repeated-START shape in one call', () => {
    const sink: I2cPadEdge[][] = [];
    const m = mkMaster(0, sink);
    expect(m.writeRead(toyBus(0x68, [1, 2, 3]), 0x68, [0x3b], 3)).toEqual([1, 2, 3]);
    const t = decodeI2cEdges(sink.flat()).transfers;
    expect(t.map((x) => x.repeatedStart)).toEqual([false, true]);
  });

  it('release() stops a held bus; an idle release emits nothing', () => {
    const sink: I2cPadEdge[][] = [];
    const bus = toyBus(0x68, []);
    const m = mkMaster(0, sink);
    m.release();
    expect(sink).toHaveLength(0);
    m.write(bus, 0x68, [0x01], { stop: false });
    m.release();
    expect(m.busHeld).toBe(false);
    const t = decodeI2cEdges(sink.flat()).transfers;
    expect(t[0].stopCycle).toEqual(expect.any(Number));
  });

  it('back-to-back transactions respect the bus-free time tBUF', () => {
    const sink: I2cPadEdge[][] = [];
    const bus = toyBus(0x68, []);
    const m = mkMaster(0, sink); // nowCycle() = 0 for both calls
    m.write(bus, 0x68, [0x01]);
    m.write(bus, 0x68, [0x02]);
    const t = decodeI2cEdges(sink.flat()).transfers;
    expect(t).toHaveLength(2);
    expect(t[1].startCycle - t[0].stopCycle!).toBe(CYC(4.7)); // standard-mode tBUF, UM10204 Table 10
  });

  it('two ports are independent: own clock, own held state, own edge stream', () => {
    const sink0: I2cPadEdge[][] = [], sink1: I2cPadEdge[][] = [];
    const busA = toyBus(0x68, []), busB = toyBus(0x23, [0x05]);
    const p0 = mkMaster(0, sink0), p1 = mkMaster(1, sink1);
    p1.setClock(400_000);
    p0.write(busA, 0x68, [0x01]);
    p1.read(busB, 0x23, 1);
    expect(p0.clockHz).toBe(I2C_DEFAULT_SCL_HZ);
    expect(p1.clockHz).toBe(400_000);
    const t0 = decodeI2cEdges(sink0.flat()).transfers, t1 = decodeI2cEdges(sink1.flat()).transfers;
    expect(t0[0]).toMatchObject({ address: 0x68, read: false, bytes: [0x01] });
    expect(t1[0]).toMatchObject({ address: 0x23, read: true, bytes: [0x05] });
    // Port 1 ran at 400 kHz: its SCL period is 600 cycles, port 0's is 2400.
    const period = (es: I2cPadEdge[]) => { const f = es.filter((e) => e.line === 'scl' && e.level === 0); return f[1].cycle - f[0].cycle; };
    expect(period(sink0.flat())).toBe(2400);
    expect(period(sink1.flat())).toBe(600);
  });

  it('setClock validates loudly: above Fast-mode throws, and the master needs a positive hz', () => {
    const m = mkMaster(0, []);
    expect(() => m.setClock(1_000_000)).toThrow(/Fast-mode/);
    expect(() => new I2cPadMaster(0, { hz: 0, nowCycle: () => 0, onEdges: () => {} })).toThrow(/hz/);
  });
});
