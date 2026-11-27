// analogRead pin resolution and AVR analogReadResolution. AVR core: analogRead(2) and analogRead(A2) both read channel 2, never digital pin 2.
import { describe, expect, it } from 'vitest';
import { SimulationEngine } from '../simulation/simulationEngine';

const wire = (id: string, a: [string, string], b: [string, string]) => ({ id, from: { nodeId: a[0], pinId: a[1] }, to: { nodeId: b[0], pinId: b[1] } });
function run(board: string, body: string, sigPin?: string, vcc = '5V', position = 0.5) {
  const comps = sigPin ? [{ id: 'pot', kind: 'potentiometer', x: 300, y: 0, props: { position } }] : [];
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

describe('analogRead regressions (QA): A4/A5, Mega A6..A15, Pico, ESP8266', () => {
  it('Uno and Nano: a pot on A4 and A5 reads about 512', () => {
    for (const b of ['arduino-uno', 'arduino-nano']) {
      for (const pin of ['A4', 'A5']) {
        const r = run(b, `Serial.println(analogRead(${pin})); Serial.println(analogRead(${pin.slice(1)}));`, pin);
        expect(r.notices).toEqual([]);
        for (const v of r.out) { expect(v).toBeGreaterThan(505); expect(v).toBeLessThan(518); }
        expect(r.out.length).toBe(2);
      }
    }
  });
  it('Nano A6 and A7 (ADC-only pins) read, no notice', () => {
    const r = run('arduino-nano', 'Serial.println(analogRead(A6)); Serial.println(analogRead(7));', 'A7');
    expect(r.notices).toEqual([]);
    expect(r.out[1]).toBeGreaterThan(505);
  });
  it('Mega A6, A9 and A15 read with a pot attached', () => {
    for (const pin of ['A6', 'A9', 'A15']) {
      const r = run('arduino-mega', `Serial.println(analogRead(${pin})); Serial.println(analogRead(${pin.slice(1)}));`, pin);
      expect(r.notices).toEqual([]);
      for (const v of r.out) { expect(v).toBeGreaterThan(505); expect(v).toBeLessThan(518); }
    }
  });
  it('Pico: A0 is 26, default 10 bit, GPIO26 reads; analogRead(0) is an illegal pin (arduino-pico source)', () => {
    const r = run('rp2040-pico', 'Serial.println(A0); Serial.println(analogRead(26)); Serial.println(analogRead(A0)); Serial.println(analogRead(0));', 'GP26', '3V3');
    expect(r.out[0]).toBe(26);
    expect(r.out[1]).toBeGreaterThan(505); expect(r.out[1]).toBeLessThan(518);
    expect(r.out[2]).toBe(r.out[1]);
    expect(r.out[3]).toBe(0);
    expect(r.notices.filter((n) => /analogRead\(0\)/.test(n)).length).toBe(1);
  });
  it('Pico analogRead(29) is a loud not-modelled notice', () => {
    const r = run('rp2040-pico', 'Serial.println(analogRead(29));');
    expect(r.out).toEqual([0]);
    expect(r.notices.some((n) => /analogRead\(29\).*not modelled/.test(n))).toBe(true);
  });
  it('ESP8266: analogRead(A0) and analogRead(0) read the 10 bit ADC; other pins are digitalRead * 1023 with no notice', () => {
    const r = run('esp8266-nodemcu', 'Serial.println(analogRead(A0)); Serial.println(analogRead(0)); Serial.println(analogRead(5));', 'A0', '3V3');
    expect(r.notices).toEqual([]);
    expect(r.out[0]).toBe(527); // NodeMCU divider 220k/100k and 1.0 V range: 1.65 V * 100/320 / 1.0 V
    expect(r.out[1]).toBe(r.out[0]);
    expect(r.out[2]).toBe(0);
  });
  it('ESP8266: analogRead(5) on a pin held high is 1023 (digitalRead * 1023), low is 0', () => {
    expect(run('esp8266-nodemcu', 'Serial.println(analogRead(5));', 'GPIO5', '3V3', 1).out).toEqual([1023]);
    expect(run('esp8266-nodemcu', 'Serial.println(analogRead(5));', 'GPIO5', '3V3', 0).out).toEqual([0]);
  });
});

describe('arduino-pico family boards share the Pico ADC rules', () => {
  const boards: Array<[string, string]> = [['rp2040-pico-w', 'GP26'], ['rp2350-pico2', 'GP26'], ['xiao-rp2040', 'GPIO26'], ['badger-2350', 'GP26']];
  for (const [kind, pin] of boards) {
    it(`${kind}: A0 is 26, GPIO26 reads 10 bit, analogRead(0) is an illegal pin`, () => {
      const r = run(kind, 'Serial.println(A0); Serial.println(analogRead(26)); Serial.println(analogRead(0));', pin, '3V3');
      expect(r.out[0]).toBe(26);
      expect(r.out[1]).toBeGreaterThan(505); expect(r.out[1]).toBeLessThan(518);
      expect(r.out[2]).toBe(0);
      expect(r.notices.some((n) => /analogRead\(0\) is not an analog input/.test(n))).toBe(true);
    });
  }
});
