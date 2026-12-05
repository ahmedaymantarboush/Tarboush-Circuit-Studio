// AT24C128/256 (Atmel, https://ww1.microchip.com/downloads/en/DeviceDoc/doc5121.pdf): Device Addressing (A1, A0 compare against the hardwired pins; the sheet pulls floating
// A1, A0 and WP low only when coupling to the VCC plane is under 3 pF, so reading unwired as low is this engine's choice), Data Security and WP (WP at VCC inhibits all writes to the memory, WP at GND allows them), VIH = 0.7 VCC.
import { describe, expect, it } from 'vitest';
import { SimulationEngine } from '../simulation/simulationEngine';
import { At24c256 } from '../simulation/devices/i2c';
import type { TcsProject, TcsWire } from '../types/circuit';

const w = (id: string, a: [string, string], b: [string, string]): TcsWire => ({ id, from: { nodeId: a[0], pinId: a[1] }, to: { nodeId: b[0], pinId: b[1] } });
const rig = (code: string, extra: TcsWire[], props: object = {}): TcsProject => ({
  format: 'tarboush-project', version: 1, exportedAt: '', name: 't', activeBoardId: 'uno',
  boards: [{ id: 'uno', boardKind: 'arduino-uno', x: 0, y: 0, activeFileGroupId: 'g', languageMode: 'arduino', serialBaudRate: 9600, libraries: [] }],
  fileGroups: { g: [{ name: 'main.ino', content: code }] },
  components: [{ id: 'x', kind: 'at24c256', x: 300, y: 0, props }, { id: 'v', kind: 'power-5v', x: 0, y: 300 }, { id: 'gnd', kind: 'power-gnd', x: 0, y: 340 }],
  wires: [w('1', ['uno', 'A4'], ['x', 'SDA']), w('2', ['uno', 'A5'], ['x', 'SCL']), w('3', ['v', 'OUT'], ['x', 'VCC']), w('4', ['gnd', 'GND'], ['x', 'GND']), ...extra],
}) as unknown as TcsProject;
const last = (p: TcsProject) => { const e = new SimulationEngine(p); for (let i = 0; i < 40; i++) e.step(20); return (e.getSerialLogs().uno ?? '').trim().split('\n').pop() ?? ''; };
const PROBE = (a: string) => `#include <Wire.h>
void setup() { Serial.begin(9600); Wire.begin(); Wire.beginTransmission(${a}); Serial.print("e="); Serial.println(Wire.endTransmission()); } void loop() {}`;
// write 0x5A at 0x0010, wait out the write cycle by polling, read it back
const WR = `#include <Wire.h>
void setup() { Serial.begin(9600); Wire.begin();
  Wire.beginTransmission(0x50); Wire.write(0); Wire.write(16); Wire.write(0x5A); Wire.endTransmission();
  while (true) { Wire.beginTransmission(0x50); if (Wire.endTransmission() == 0) break; delay(1); }
  Wire.beginTransmission(0x50); Wire.write(0); Wire.write(16); Wire.endTransmission(); Wire.requestFrom(0x50, 1);
  Serial.print("v="); Serial.println(Wire.read()); } void loop() {}`;
const hi = (id: string, pin: string) => w(id, ['v', 'OUT'], ['x', pin]);
const lo = (id: string, pin: string) => w(id, ['gnd', 'GND'], ['x', pin]);

describe('AT24C256 A0, A1 and WP pins', () => {
  it('unwired A1 and A0 (read as low by this engine) answer 0x50 only, as do both tied to GND', () => {
    expect(last(rig(PROBE('0x50'), []))).toBe('e=0');
    expect(last(rig(PROBE('0x51'), []))).not.toBe('e=0');
    expect(last(rig(PROBE('0x50'), [lo('5', 'A0'), lo('6', 'A1')]))).toBe('e=0');
  });
  it('A0 high gives 0x51, A1 high 0x52, both 0x53, and the 0x50 address is then silent', () => {
    expect(last(rig(PROBE('0x51'), [hi('5', 'A0')]))).toBe('e=0');
    expect(last(rig(PROBE('0x50'), [hi('5', 'A0')]))).not.toBe('e=0');
    expect(last(rig(PROBE('0x52'), [hi('5', 'A1')]))).toBe('e=0');
    expect(last(rig(PROBE('0x53'), [hi('5', 'A0'), hi('6', 'A1')]))).toBe('e=0');
  });
  it('props.i2cAddress overrides the pins', () => {
    expect(last(rig(PROBE('0x50'), [hi('5', 'A0')], { i2cAddress: 0x50 }))).toBe('e=0');
  });
  it('WP unwired or at GND allows the write; WP at VCC blocks it (the cell still reads 0xFF, erased)', () => {
    expect(last(rig(WR, []))).toBe('v=90');
    expect(last(rig(WR, [lo('5', 'WP')]))).toBe('v=90');
    expect(last(rig(WR, [hi('5', 'WP')]))).toBe('v=255');
  });
  it('device level: wp() blocks stores and starts no write cycle; the address is a fixed or live value', () => {
    let wp = true; const d = new At24c256(0x50, () => true, () => 5, () => wp);
    d.write([0, 1, 7]); expect(d.powered()).toBe(true); d.write([0, 1]); expect(d.read(1)).toEqual([0xff]);
    wp = false; d.write([0, 1, 7]); d.tick(10); d.write([0, 1]); expect(d.read(1)).toEqual([7]);
    let a = 0x50; const l = new At24c256(() => a, () => true); expect(l.address).toBe(0x50); a = 0x53; expect(l.address).toBe(0x53);
  });
});
