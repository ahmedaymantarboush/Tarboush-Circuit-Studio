// Test-gap (QA2 note on the Metro ESP32-S3 review): the A6 and A7 names are GPIO40 and GPIO41 in the core (variants/adafruit_metro_esp32s3/pins_arduino.h), which are not ADC pins
// on the S3, so analogRead of them returns 0 with a "not an analog input" notice. The card says so; this pins it.
import { describe, expect, it } from 'vitest';
import { SimulationEngine } from '../simulation/simulationEngine';

const wire = (id: string, a: [string, string], c: [string, string]) => ({ id, from: { nodeId: a[0], pinId: a[1] }, to: { nodeId: c[0], pinId: c[1] } });
function run(code: string, pad: string) {
  const comps = [{ id: 'pot', kind: 'potentiometer', x: 300, y: 0, props: { position: 0.5 } }];
  const wires = [wire('a', ['b', '3V3'], ['pot', 'VCC']), wire('c', ['b', 'GND'], ['pot', 'GND']), wire('d', ['b', pad], ['pot', 'SIG'])];
  const e = new SimulationEngine({ format: 'tarboush-project', version: 1, exportedAt: '', name: 't', activeBoardId: 'b',
    boards: [{ id: 'b', boardKind: 'metro-esp32-s3', x: 0, y: 0, activeFileGroupId: 'g', languageMode: 'arduino', serialBaudRate: 9600, libraries: [] }],
    fileGroups: { g: [{ name: 'main.ino', content: code }] }, components: comps, wires } as any);
  for (let i = 0; i < 25; i++) e.step(20);
  const notices = (e.getProtocolEvents() as any[]).filter((x) => x.bus === 'Sim').map((x) => String(x.summary));
  return { out: (Object.values(e.getSerialLogs() as Record<string, string>)[0] ?? '').split(/\r?\n/).filter(Boolean), notices };
}

describe('Metro ESP32-S3 A6 and A7', () => {
  for (const [name, gpio, pad] of [['A6', 40, 'D1'], ['A7', 41, 'D0']] as const) {
    it(`analogRead(${name}) and analogRead(${gpio}) read 0 with a not-an-analog-input notice, even with a pot on the ${pad} pad`, () => {
      const r = run(`void setup(){ Serial.begin(9600); delay(30); Serial.println(${name}); Serial.println(analogRead(${name})); Serial.println(analogRead(${gpio})); }\nvoid loop(){}`, pad);
      expect(r.out.slice(0, 3).map(Number)).toEqual([gpio, 0, 0]);
      expect(r.notices.some((n) => new RegExp(`analogRead\\(${gpio}\\) is not an analog input`).test(n))).toBe(true);
    });
  }
  it('an ADC-capable pad on the same board still reads the pot (A5, GPIO1)', () => {
    const r = run('void setup(){ Serial.begin(9600); delay(30); Serial.println(analogRead(A5)); }\nvoid loop(){}', 'A5');
    expect(Number(r.out[0])).toBeGreaterThan(1800); expect(Number(r.out[0])).toBeLessThan(2300);
    expect(r.notices.some((n) => /not an analog input/.test(n))).toBe(false);
  });
});
