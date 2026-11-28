// @vitest-environment node
// ESP-IDF GPIO and RTC GPIO guide for the ESP32 (https://docs.espressif.com/projects/esp-idf/en/stable/esp32/api-reference/peripherals/gpio.html, Apache-2.0 via the repo LICENSE, ledger):
// "ADC2 pins cannot be used when Wi-Fi is used." The ADC oneshot driver page (ledger) repeats it: ADC2 is also used by Wi-Fi.
// The simulator keeps the read value and adds a one-time notice when a classic ESP32 reads an ADC2 pin while the simulated Wi-Fi is on.
// Other chips are UNVERIFIED here and get no notice.
import { readFileSync } from 'fs';
import { describe, expect, it } from 'vitest';
import { SimulationEngine } from '../simulation/simulationEngine';

const wire = (id: string, a: [string, string], c: [string, string]) => ({ id, from: { nodeId: a[0], pinId: a[1] }, to: { nodeId: c[0], pinId: c[1] } });
function run(kind: string, pin: number, setup: string, loop?: string) {
  const e = new SimulationEngine({ format: 'tarboush-project', version: 1, exportedAt: '', name: 'Adc', activeBoardId: 'b',
    boards: [{ id: 'b', boardKind: kind, x: 0, y: 0, activeFileGroupId: 'g', languageMode: 'arduino', serialBaudRate: 115200, libraries: [] }],
    fileGroups: { g: [{ name: 'sketch.ino', content: `#include <WiFi.h>\nvoid setup() { Serial.begin(115200); ${setup} }\nvoid loop() { ${loop ?? `Serial.println(analogRead(${pin}));`} delay(100); }\n` }] },
    components: [{ id: 'pot', kind: 'potentiometer', x: 300, y: 0, props: { position: 1 } }],
    wires: [wire('a', ['b', '3V3'], ['pot', 'VCC']), wire('c', ['b', 'GND'], ['pot', 'GND']), wire('d', ['b', `GPIO${pin}`], ['pot', 'SIG'])] } as any);
  for (let i = 0; i < 8; i++) e.step(50);
  const out = (Object.values(e.getSerialLogs() as Record<string, string>)[0] ?? '').split(/\r?\n/).filter(Boolean);
  const notes = (e.getProtocolEvents() as any[]).filter((x) => x.bus === 'Sim').map((x) => `${x.summary} ${x.detail ?? ''}`);
  return { out, notes: notes.filter((n) => /ADC2/.test(n) && /Wi-Fi/.test(n)) };
}
const WIFI = 'WiFi.begin("Home", "pw12345678");';
// GPIO0 is not a header pin of the 30-pin DevKit V1 in the catalog, so it cannot be wired or read there.
const ADC2 = [2, 4, 12, 13, 14, 15, 25, 26, 27];
const ADC1 = [32, 33, 34, 35, 36, 39];

describe('classic ESP32: reading an ADC2 pin while Wi-Fi is on', () => {
  it('GPIO25 with Wi-Fi started: one notice naming ADC2, Wi-Fi and an ADC1 pin; the value is unchanged', () => {
    const r = run('esp32-devkit-v1', 25, WIFI);
    expect(r.notes.length).toBe(1);
    expect(r.notes[0]).toMatch(/GPIO25/);
    expect(r.notes[0]).toMatch(/ADC2 pins cannot be used when Wi-Fi is used/);
    expect(r.notes[0]).toMatch(/ADC1/);
    expect(Number(r.out[r.out.length - 1])).toBeGreaterThan(3000);
  });
  it.each(ADC2)('ADC2 pin GPIO%i with Wi-Fi: a notice', (n) => {
    expect(run('esp32-devkit-v1', n, WIFI).notes.length).toBe(1);
  });
  it.each(ADC1)('ADC1 pin GPIO%i with Wi-Fi: no notice', (n) => {
    expect(run('esp32-devkit-v1', n, WIFI).notes).toEqual([]);
  });
  it.each([25, 12])('ADC2 pin GPIO%i without Wi-Fi: no notice', (n) => {
    expect(run('esp32-devkit-v1', n, '').notes).toEqual([]);
  });
  it('Wi-Fi started and then stopped (esp_wifi_start, esp_wifi_stop): no notice', () => {
    expect(run('esp32-devkit-v1', 25, 'esp_wifi_start(); esp_wifi_stop();').notes).toEqual([]);
  });
  it('Wi-Fi started (esp_wifi_start) and not stopped: a notice', () => {
    expect(run('esp32-devkit-v1', 25, 'esp_wifi_start();').notes.length).toBe(1);
  });
  it('the notice is shown once per pin, not on every read', () => {
    expect(run('esp32-devkit-v1', 25, WIFI).notes.length).toBe(1);
  });
  it('other boards of the family: S3 and C3 get no notice (UNVERIFIED chips)', () => {
    expect(run('esp32-s3', 12, WIFI).notes).toEqual([]);
    expect(run('esp32-c3', 5, WIFI).notes).toEqual([]);
  });
  it('ledger records the ESP-IDF ADC oneshot page', () => {
    expect(readFileSync('docs/ledgers/sources.json', 'utf8')).toContain('https://docs.espressif.com/projects/esp-idf/en/stable/esp32/api-reference/peripherals/adc/adc_oneshot.html');
  });
});
