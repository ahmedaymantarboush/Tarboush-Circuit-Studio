// analogRead pin resolution and AVR analogReadResolution. AVR core: analogRead(2) and analogRead(A2) both read channel 2, never digital pin 2.
import { describe, expect, it } from 'vitest';
import { SimulationEngine } from '../simulation/simulationEngine';

const wire = (id: string, a: [string, string], b: [string, string]) => ({ id, from: { nodeId: a[0], pinId: a[1] }, to: { nodeId: b[0], pinId: b[1] } });
function run(board: string, body: string, sigPin?: string, vcc = '5V') {
  const comps = sigPin ? [{ id: 'pot', kind: 'potentiometer', x: 300, y: 0, props: { position: 0.5 } }] : [];
  const wires = sigPin ? [wire('a', ['b', vcc], ['pot', 'VCC']), wire('c', ['b', 'GND'], ['pot', 'GND']), wire('d', ['b', sigPin], ['pot', 'SIG'])] : [];
  const e = new SimulationEngine({ format: 'tarboush-project', version: 1, exportedAt: '', name: 'Adc check', activeBoardId: 'b',
    boards: [{ id: 'b', boardKind: board, x: 0, y: 0, activeFileGroupId: 'g', languageMode: 'arduino', serialBaudRate: 115200, libraries: [] }],
    fileGroups: { g: [{ name: 'main.ino', content: `void setup(){ Serial.begin(9600); delay(30); ${body} }\nvoid loop(){ delay(1000); }` }] }, components: comps, wires } as any);
  for (let i = 0; i < 5; i++) e.step(20);
  const out = ((Object.values(e.getSerialLogs() as Record<string, string>)[0] ?? '').split(/\r?\n/)).filter(Boolean).map(Number);
  const notices = (e.getProtocolEvents() as any[]).filter((x) => x.bus === 'Sim').map((x) => String(x.summary));
  return { out, notices };
}

describe('analogRead on AVR', () => {
  it('Uno: analogRead(2), analogRead(A2) and analogRead(16) all read channel A2', () => {
    const r = run('arduino-uno', 'Serial.println(analogRead(2)); Serial.println(analogRead(A2)); Serial.println(analogRead(16));', 'A2');
    expect(r.out.length).toBe(3);
    for (const v of r.out) { expect(v).toBeGreaterThan(505); expect(v).toBeLessThan(518); }
    expect(r.notices).toEqual([]);
  });
  it('Mega: analogRead(2) and analogRead(A2) read channel A2', () => {
    const r = run('arduino-mega', 'Serial.println(analogRead(2)); Serial.println(analogRead(A2));', 'A2');
    for (const v of r.out) { expect(v).toBeGreaterThan(505); expect(v).toBeLessThan(518); }
    expect(r.out.length).toBe(2);
  });
  it('a pin that is not an analog input gives a loud notice and 0', () => {
    const r = run('arduino-uno', 'Serial.println(analogRead(99));');
    expect(r.out).toEqual([0]);
    expect(r.notices.some((n) => /analogRead\(99\) is not an analog input/.test(n))).toBe(true);
  });
  it('analogReadResolution does not exist on classic AVR: loud notice', () => {
    const r = run('arduino-uno', 'analogReadResolution(12); Serial.println(analogRead(A0));');
    expect(r.notices.some((n) => /analogReadResolution\(\) does not exist on classic AVR/.test(n))).toBe(true);
  });
});

describe('A-pin constants follow the board', () => {
  it('Mega A0 is 54 and A15 is 69, Uno A0 is 14', () => {
    expect(run('arduino-mega', 'Serial.println(A0); Serial.println(A15);').out).toEqual([54, 69]);
    expect(run('arduino-uno', 'Serial.println(A0); Serial.println(A5);').out).toEqual([14, 19]);
  });
});

describe('analogRead on ESP32', () => {
  it('reads an ADC GPIO, and a non-ADC GPIO gives a notice and 0', () => {
    const r = run('esp32-s3', 'Serial.println(analogRead(4)); Serial.println(analogRead(48));', 'GPIO4', '3V3');
    expect(r.out[0]).toBeGreaterThan(1000);
    expect(r.out[1]).toBe(0);
    expect(r.notices.some((n) => /analogRead\(48\) is not an analog input/.test(n))).toBe(true);
  });
  it('analogReadResolution still works on ESP32', () => {
    const r = run('esp32-s3', 'analogReadResolution(10); Serial.println(analogRead(4));', 'GPIO4', '3V3');
    expect(r.out[0]).toBeLessThan(1024); expect(r.out[0]).toBeGreaterThan(400);
    expect(r.notices).toEqual([]);
  });
});
