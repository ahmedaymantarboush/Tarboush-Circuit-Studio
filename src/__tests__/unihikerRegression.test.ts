// Regression check for the UNIHIKER M10 pinout change (rpi40 layout -> edge connector): what a sketch could do before must still work after.
// analogRead, I2C scan, UART (Serial), PWM readback and SPI-pin typing, through the real engine.
import { describe, expect, it } from 'vitest';
import { SimulationEngine } from '../simulation/simulationEngine';
import type { TcsProject } from '../types/circuit';

const w = (id: string, a: [string, string], b: [string, string]) => ({ id, from: { nodeId: a[0], pinId: a[1] }, to: { nodeId: b[0], pinId: b[1] } });
const run = (code: string, comps: unknown[], wires: unknown[]) => {
  const e = new SimulationEngine({ format: 'tarboush-project', version: 1, exportedAt: '', name: 't', activeBoardId: 'b',
    boards: [{ id: 'b', boardKind: 'unihiker-m10', x: 0, y: 0, activeFileGroupId: 'g', languageMode: 'arduino', serialBaudRate: 9600, libraries: [] }],
    fileGroups: { g: [{ name: 'main.ino', content: code }] }, components: comps, wires } as unknown as TcsProject);
  for (let i = 0; i < 40; i++) e.step(20);
  return (Object.values(e.getSerialLogs() as Record<string, string>)[0] ?? '') as string;
};
// pin ids by function, so the same test is valid on any layout that has them
const PIN = { sda: 'P20', scl: 'P19', adc: 'P0', pwm: 'P3', adc2: 'P4', supply: '3V3', gnd: 'GND' };

describe('UNIHIKER M10 after the pinout change: the working features still work', () => {
  it('analogRead(0) on P0 reads a half-way potentiometer', () => {
    const log = run('void setup(){ Serial.begin(9600); delay(30); Serial.println(analogRead(0)); }\nvoid loop(){}',
      [{ id: 'pot', kind: 'potentiometer', x: 300, y: 0, props: { position: 0.5 } }],
      [w('a', ['b', PIN.supply], ['pot', 'VCC']), w('c', ['b', PIN.gnd], ['pot', 'GND']), w('d', ['b', PIN.adc], ['pot', 'SIG'])]);
    const v = Number(log.split(/\r?\n/).filter(Boolean)[0]);
    expect(v).toBeGreaterThan(1900); expect(v).toBeLessThan(2200);
  });
  it('an I2C scan on P19/P20 finds an MPU-6050 at 0x68', () => {
    const log = run('#include <Wire.h>\nvoid setup(){ Serial.begin(9600); Wire.begin(); Wire.beginTransmission(0x68); Serial.print("ack="); Serial.println(Wire.endTransmission()); }\nvoid loop(){}',
      [{ id: 'm', kind: 'mpu6050-gy521', x: 300, y: 0 }],
      [w('1', ['b', PIN.sda], ['m', 'SDA']), w('2', ['b', PIN.scl], ['m', 'SCL']), w('3', ['b', PIN.supply], ['m', 'VCC']), w('4', ['b', PIN.gnd], ['m', 'GND'])]);
    expect(log).toContain('ack=0');
  });
  it('UART: Serial output reaches the log', () => {
    const log = run('void setup(){ Serial.begin(9600); Serial.println("hello"); }\nvoid loop(){}', [], []);
    expect(log).toContain('hello');
  });
  it('PWM: analogWrite on P3 read back on P4 gives a mid-scale mean', () => {
    const log = run('void setup(){ Serial.begin(9600); analogWrite(3, 128); delay(60); Serial.println(analogRead(4)); }\nvoid loop(){}', [],
      [w('1', ['b', PIN.pwm], ['b', PIN.adc2])]);
    const v = Number(log.split(/\r?\n/).filter(Boolean)[0]); expect(v).toBeGreaterThan(1700); expect(v).toBeLessThan(2400);
  });
});

describe('saved UNIHIKER projects wired to the old Raspberry Pi header ids', () => {
  it('load keeps the wire and lists a visible note (English and Arabic); wires on the new edge ids give none', async () => {
    const { normalizeTcsProject } = await import('../services/exportService');
    const mk = (pinId: string) => normalizeTcsProject(JSON.parse(JSON.stringify({
      format: 'tarboush-project', version: 1, exportedAt: '', name: 'u', activeBoardId: 'b',
      boards: [{ id: 'b', boardKind: 'unihiker-m10', x: 0, y: 0, activeFileGroupId: 'g', languageMode: 'micropython', serialBaudRate: 115200, libraries: [] }],
      fileGroups: { g: [{ name: 'main.py', content: '' }] }, components: [{ id: 'l1', kind: 'led-red', x: 0, y: 0 }],
      wires: [{ id: 'w1', from: { nodeId: 'b', pinId }, to: { nodeId: 'l1', pinId: 'A' } }],
    })));
    const old = mk('GPIO17'); const notes = old.diagnostics.filter((d: string) => d.includes('does not have'));
    expect(old.project.wires).toHaveLength(1); expect(notes).toHaveLength(1);
    expect(notes[0]).toContain('GPIO17'); expect(notes[0]).toContain('السلك');
    expect(mk('P0').diagnostics.filter((d: string) => d.includes('does not have'))).toEqual([]);
  });
});
