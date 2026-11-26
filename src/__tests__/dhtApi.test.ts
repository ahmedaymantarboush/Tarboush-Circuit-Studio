// Adafruit DHT.cpp (master) semantics: readTemperature(true) is Fahrenheit, convertCtoF = c*1.8+32,
// convertFtoC = (f-32)*0.55555, computeHeatIndex = Steadman, Rothfusz above 79 F. isnan() must see the library's NaN.
import { describe, expect, it } from 'vitest';
import { DEMO_PROJECTS } from '../services/demoProjects';
import { normalizeTcsProject } from '../services/exportService';
import { SimulationEngine } from '../simulation/simulationEngine';

const sample = () => normalizeTcsProject(JSON.parse(JSON.stringify(DEMO_PROJECTS.find((d) => d.id === 'avr-uno-lcd-servo')!.project))).project;
function run(body: string, wired = true) {
  const p = sample();
  p.components.push({ id: 'dht1', kind: 'dht22', x: 0, y: 0, props: { temperatureC: 31.5, humidity: 64 } } as never);
  const board = p.boards[0];
  if (wired) p.wires.push({ id: 'dh1', from: { nodeId: board.id, pinId: 'D2' }, to: { nodeId: 'dht1', pinId: 'SDA' } }, { id: 'dh2', from: { nodeId: board.id, pinId: '5V' }, to: { nodeId: 'dht1', pinId: 'VCC' } }, { id: 'dh3', from: { nodeId: board.id, pinId: 'GND' }, to: { nodeId: 'dht1', pinId: 'GND' } } as never);
  p.fileGroups[board.activeFileGroupId!] = [{ name: 'sketch.ino', content: `#include <DHT.h>\nDHT dht(2, DHT22);\nvoid setup(){ Serial.begin(115200); dht.begin(); }\nvoid loop(){ ${body} delay(2000); }` }] as never;
  const e = new SimulationEngine(p);
  for (let i = 0; i < 40; i++) e.step(50);
  const sim = (e.getProtocolEvents() as any[]).filter((x) => x.bus === 'Sim').map((x) => String(x.summary));
  return { first: (e.getSerialLogs()[board.id] ?? '').trim().split(/\r?\n/)[0], sim };
}

describe('DHT API', () => {
  it('readTemperature(true) is Fahrenheit and prints two decimals', () => {
    expect(run('Serial.println(dht.readTemperature(true));').first).toBe('88.70');
    expect(run('Serial.println(dht.readTemperature());').first).toBe('31.50');
  });
  it('convertCtoF / convertFtoC', () => {
    expect(run('Serial.println(dht.convertCtoF(100));').first).toBe('212.00');
    expect(run('Serial.println(dht.convertFtoC(212));').first).toBe('100.00');
    expect(run('Serial.println(dht.convertFtoC(32));').first).toBe('0.00');
  });
  it('computeHeatIndex: Rothfusz regression above 79 F, Steadman below', () => {
    // 90 F / 70 %: NOAA table gives 105 F (Rothfusz regression, whole degrees)
    expect(Number(run('Serial.println(dht.computeHeatIndex(90.0, 70.0, true));').first)).toBeCloseTo(105.9, 0);
    // 68 F / 50 %: Steadman 0.5 * (68 + 61 + 0 + 4.7) = 66.85
    expect(run('Serial.println(dht.computeHeatIndex(68.0, 50.0));').first).toBe('66.85');
    // Celsius in, Celsius out
    const c = Number(run('Serial.println(dht.computeHeatIndex(32.0, 70.0, false));').first);
    expect(c).toBeGreaterThan(38); expect(c).toBeLessThan(42);
  });
  it('computeHeatIndex() with no arguments uses the sensor reading (31.5 C, 64 % = 88.7 F)', () => {
    const f = Number(run('Serial.println(dht.computeHeatIndex(true));').first);
    expect(f).toBeGreaterThan(95); expect(f).toBeLessThan(110);
  });
  it('isnan sees the NaN of an unwired sensor and not a real reading', () => {
    expect(run('Serial.println(isnan(dht.readTemperature()) ? "nan" : "ok");', false).first).toBe('nan');
    expect(run('Serial.println(isnan(dht.readTemperature()) ? "nan" : "ok");').first).toBe('ok');
    expect(run('Serial.println(isnan(dht.readHumidity()) ? "nan" : "ok");', false).sim).toEqual([]);
  });
  it('an unmodelled DHT method is loud', () => {
    expect(run('dht.foo();').sim.some((x) => /DHT\.foo\(\) is not implemented/.test(x))).toBe(true);
  });
  // Expected values computed independently in Python from the published Rothfusz/Steadman equations (Adafruit DHT.cpp constants).
  it('NOAA adjustments: RH < 13 at 100 F, RH > 85 at 85 F', () => {
    expect(Number(run('Serial.println(dht.computeHeatIndex(100.0, 10.0, true));').first)).toBeCloseTo(94.12, 1);
    expect(Number(run('Serial.println(dht.computeHeatIndex(85.0, 90.0, true));').first)).toBeCloseTo(101.78, 1);
  });
  it('threshold: Steadman 79.11 at 80 F / 30 % is above 79, so Rothfusz (79.19) applies', () => {
    expect(Number(run('Serial.println(dht.computeHeatIndex(80.0, 30.0, true));').first)).toBeCloseTo(79.19, 2);
  });
  it('convertFtoC uses 0.55555 (537.77 for 1000 F, not 537.78 from /1.8)', () => {
    expect(run('Serial.println(dht.convertFtoC(1000));').first).toBe('537.77');
  });
  it('computeHeatIndex() with no arguments defaults to Fahrenheit', () => {
    const f = Number(run('Serial.println(dht.computeHeatIndex());').first);
    expect(f).toBeGreaterThan(95);
  });
});
