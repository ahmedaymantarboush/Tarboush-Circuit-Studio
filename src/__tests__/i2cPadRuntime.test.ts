// Brief 3 (I2C pad edges) through the real engine: the interpreter's Wire calls on an ESP32-S3 produce
// cycle-stamped SDA/SCL edges per controller port, and the byte-level devices agree with the edge stream.
// Sources: UM10204 (bus protocol and timing), ESP32-S3 TRM (two I2C controllers, GPIO matrix).
import { describe, expect, it } from 'vitest';
import { SimulationEngine } from '../simulation/simulationEngine';
import { decodeI2cEdges, i2cCycleTiming, type I2cPadEdge } from '../simulation/esp32sim/i2cPad';
import type { TcsProject, TcsWire } from '../types/circuit';

const w = (id: string, a: [string, string], b: [string, string]): TcsWire => ({ id, from: { nodeId: a[0], pinId: a[1] }, to: { nodeId: b[0], pinId: b[1] } });

// Two BH1750s on two independent buses: x on Wire (GPIO8 SDA / GPIO9 SCL), y on Wire1 (GPIO1 SDA / GPIO2 SCL).
const rig = (code: string, opts: { cpuFreqMhz?: number } = {}): TcsProject => ({
  format: 'tarboush-project', version: 1, exportedAt: '', name: 't', activeBoardId: 'esp',
  // sdkConfig pins the one configured guest CPU clock (guestClock.ts) so edge-cycle expectations survive a default change.
  boards: [{ id: 'esp', boardKind: 'esp32-s3', x: 0, y: 0, activeFileGroupId: 'g', languageMode: 'arduino', serialBaudRate: 9600, libraries: [], sdkConfig: { cpuFreqMhz: opts.cpuFreqMhz ?? 240 } }],
  fileGroups: { g: [{ name: 'main.ino', content: code }] },
  components: [
    { id: 'x', kind: 'bh1750', x: 300, y: 0, props: { lux: 100 } },
    { id: 'y', kind: 'bh1750', x: 300, y: 200, props: { lux: 1000, i2cAddress: 0x5c } },
    { id: 'v', kind: 'power-5v', x: 0, y: 300, props: { voltage: 3.3 } },
    { id: 'gnd', kind: 'power-gnd', x: 0, y: 340 },
  ],
  wires: [
    w('1', ['esp', 'GPIO8'], ['x', 'SDA']), w('2', ['esp', 'GPIO9'], ['x', 'SCL']),
    w('3', ['esp', 'GPIO1'], ['y', 'SDA']), w('4', ['esp', 'GPIO2'], ['y', 'SCL']),
    w('5', ['v', 'OUT'], ['x', 'VCC']), w('6', ['gnd', 'GND'], ['x', 'GND']),
    w('7', ['v', 'OUT'], ['y', 'VCC']), w('8', ['gnd', 'GND'], ['y', 'GND']),
  ],
}) as unknown as TcsProject;

const runE = (p: TcsProject, ms = 600) => { const e = new SimulationEngine(p); for (let i = 0; i < ms / 20; i++) e.step(20); return e; };
const logOf = (e: SimulationEngine) => e.getSerialLogs().esp ?? '';
const edgesOf = (e: SimulationEngine, port: number): I2cPadEdge[] =>
  e.takeI2cPadEdges('esp').batches.filter((b) => b.port === port).flatMap((b) => b.edges);

const SK = `#include <Wire.h>
void setup() {
  Serial.begin(9600);
  Wire.begin();
  Wire1.begin(1, 2);
  Wire.beginTransmission(0x23); Wire.write(0x10); Serial.print("e0="); Serial.println(Wire.endTransmission());
  Wire1.beginTransmission(0x5C); Wire1.write(0x10); Serial.print("e1="); Serial.println(Wire1.endTransmission());
}
void loop() {
  Wire.requestFrom(0x23, 2); int h = Wire.read(); int l = Wire.read();
  Serial.print("n0="); Serial.println(h * 256 + l);
  Wire1.requestFrom(0x5C, 2); int h1 = Wire1.read(); int l1 = Wire1.read();
  Serial.print("n1="); Serial.println(h1 * 256 + l1);
  delay(200);
}`;

describe('I2C pad edges through the engine (ESP32-S3)', () => {
  it('Wire and Wire1 drive their own buses and the devices answer with lux x 1.2 counts', () => {
    const log = logOf(runE(rig(SK)));
    expect(log).toContain('e0=0');
    expect(log).toContain('e1=0');
    expect(log).toContain('n0=120');  // 100 lx
    expect(log).toContain('n1=1200'); // 1000 lx
  });

  it('edges are stamped per port with the routed pins, and decode to the bytes the device saw', () => {
    const e = runE(rig(SK), 400);
    const taken = e.takeI2cPadEdges('esp');
    expect(taken.droppedEdges).toBe(0);
    const ports = new Set(taken.batches.map((b) => b.port));
    expect(ports).toEqual(new Set([0, 1]));
    for (const b of taken.batches) {
      if (b.port === 0) { expect(b.sdaGpio).toBe(8); expect(b.sclGpio).toBe(9); }
      if (b.port === 1) { expect(b.sdaGpio).toBe(1); expect(b.sclGpio).toBe(2); }
      expect(b.sclHz).toBe(100_000);
    }
    // Port 0: the setup write to 0x23 and the loop reads, decoded from the edge stream alone.
    const p0 = decodeI2cEdges(taken.batches.filter((b) => b.port === 0).flatMap((b) => b.edges)).transfers;
    const wr = p0.find((t) => !t.read && t.address === 0x23);
    expect(wr?.bytes).toEqual([0x10]); // H mode command, MSB-first, agreed with the byte-level device
    expect(wr?.addressAck).toBe(true);
    expect(wr?.stopCycle).not.toBeNull();
    const rd = p0.find((t) => t.read && t.address === 0x23);
    expect(rd?.bytes.length).toBe(2);
    expect(rd?.dataAcks).toEqual([true, false]); // master ACKs all but the last read byte, then NACKs
    // Port 1 saw only its own bus: nothing addressed 0x23 there.
    const p1 = decodeI2cEdges(taken.batches.filter((b) => b.port === 1).flatMap((b) => b.edges)).transfers;
    expect(p1.every((t) => t.address === 0x5c)).toBe(true);
  });

  it('edge times match the bus clock: inside each transfer every SCL rise is one period (hz / 100 kHz) after the last', () => {
    const e = runE(rig(SK), 200);
    const edges = edgesOf(e, 0);
    const period = i2cCycleTiming(100_000, 240_000_000).period; // 2400 cycles at the rig's configured 240 MHz
    // Only gaps inside a transfer's clocking are the bus clock; gaps across a STOP/START pair are tBUF/tHD;STA spacing.
    const transfers = decodeI2cEdges(edges).transfers;
    let checked = 0;
    for (const t of transfers) {
      const end = t.stopCycle ?? Infinity;
      const rises = edges.filter((x) => x.line === 'scl' && x.level === 1 && x.cycle > t.startCycle && x.cycle <= end).map((x) => x.cycle).sort((a, b) => a - b);
      for (let i = 1; i < rises.length; i++) { expect(rises[i] - rises[i - 1]).toBe(period); checked++; }
    }
    expect(checked).toBeGreaterThan(8);
  });

  it('a write with no device answers NACK: endTransmission is 2 and the edge stream aborts to STOP after the address byte', () => {
    const sk = `#include <Wire.h>
void setup() { Serial.begin(9600); Wire.begin(); Wire.beginTransmission(0x51); Wire.write(0); Serial.print("e="); Serial.println(Wire.endTransmission()); }
void loop() { delay(500); }`;
    const e = runE(rig(sk), 200);
    expect(logOf(e)).toContain('e=2');
    const t = decodeI2cEdges(edgesOf(e, 0)).transfers.find((x) => x.address === 0x51);
    expect(t?.addressAck).toBe(false);
    expect(t?.bytes).toEqual([]); // no data clocked after the NACK
    expect(t?.stopCycle).not.toBeNull();
  });

  it('endTransmission(false) then requestFrom is a repeated START with no STOP between', () => {
    const sk = `#include <Wire.h>
void setup() {
  Serial.begin(9600); Wire.begin();
  Wire.beginTransmission(0x23); Wire.write(0x10); Wire.endTransmission(false);
  Wire.requestFrom(0x23, 2); while (Wire.available()) Wire.read();
  Serial.println("done");
}
void loop() { delay(500); }`;
    const e = runE(rig(sk), 300);
    expect(logOf(e)).toContain('done');
    const ts = decodeI2cEdges(edgesOf(e, 0)).transfers;
    expect(ts.length).toBeGreaterThanOrEqual(2);
    expect(ts[0].repeatedStart).toBe(false);
    expect(ts[0].stopCycle).toBeNull(); // bus held
    expect(ts[1].repeatedStart).toBe(true);
    expect(ts[1].read).toBe(true);
  });

  it('Wire1 without begin(sda, scl) routes nothing through the GPIO matrix: NACK and no port-1 edges', () => {
    const sk = `#include <Wire.h>
void setup() { Serial.begin(9600); Wire1.begin(); Wire1.beginTransmission(0x5C); Wire1.write(0x10); Serial.print("e="); Serial.println(Wire1.endTransmission()); }
void loop() { delay(500); }`;
    const e = runE(rig(sk), 200);
    expect(logOf(e)).toContain('e=2');
    expect(e.takeI2cPadEdges('esp').batches.filter((b) => b.port === 1)).toEqual([]);
  });

  it('setClock(400000) re-times the edges to Fast mode; above 400 kHz clamps with a loud notice', () => {
    const sk = `#include <Wire.h>
void setup() {
  Serial.begin(9600); Wire.begin(); Wire.setClock(400000);
  Wire.beginTransmission(0x23); Wire.write(0x10); Serial.println(Wire.endTransmission());
  Wire1.begin(1, 2); Wire1.setClock(1000000);
  Wire1.beginTransmission(0x5C); Wire1.write(0x10); Serial.println(Wire1.endTransmission());
}
void loop() { delay(500); }`;
    const e = runE(rig(sk), 200);
    const taken = e.takeI2cPadEdges('esp');
    expect(Math.max(...taken.batches.filter((b) => b.port === 0).map((b) => b.sclHz))).toBe(400_000);
    expect(Math.max(...taken.batches.filter((b) => b.port === 1).map((b) => b.sclHz))).toBe(400_000); // clamped, not 1 MHz
    const p0 = decodeI2cEdges(taken.batches.filter((b) => b.port === 0).flatMap((b) => b.edges)).transfers;
    expect(p0.find((t) => t.address === 0x23)?.bytes).toEqual([0x10]); // still decodes at the faster clock
  });

  it('the edge clock is the configured guest CPU frequency, not the catalog maximum: a default 160 MHz board stamps 1600-cycle SCL periods', () => {
    const sk = `#include <Wire.h>
void setup() { Serial.begin(9600); Wire.begin(); Wire.beginTransmission(0x23); Wire.write(0x10); Serial.println(Wire.endTransmission()); }
void loop() { delay(500); }`;
    const e = runE(rig(sk, { cpuFreqMhz: 160 }), 200);
    const edges = edgesOf(e, 0);
    const period = i2cCycleTiming(100_000, 160_000_000).period; // 1600 cycles
    const t = decodeI2cEdges(edges).transfers[0];
    const rises = edges.filter((x) => x.line === 'scl' && x.level === 1 && x.cycle > t.startCycle && x.cycle <= (t.stopCycle ?? Infinity)).map((x) => x.cycle).sort((a, b) => a - b);
    for (let i = 1; i < rises.length; i++) expect(rises[i] - rises[i - 1]).toBe(period);
    expect(rises.length).toBeGreaterThan(8);
  });
});
