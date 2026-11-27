// @vitest-environment node
// ESP32-C3 GPIO5 is ADC2_CH0 on every C3 board (ESP-IDF GPIO and RTC GPIO programming guide for the ESP32-C3, opened 2026-11-27,
// https://docs.espressif.com/projects/esp-idf/en/stable/esp32c3/api-reference/peripherals/gpio.html (ledger)). Catalog convention (as on the ESP32-S2 and S3):
// ADC1 channels keep their number, ADC2 channel n is stored as 10 plus n, so GPIO5 is 10 on all three C3 boards and it no longer collides with ADC1 channel 0 (GPIO0).
// Before this: the XIAO ESP32C3 had GPIO5 as channel 0, the DevKitM-1 and the SuperMini had no channel, so analogRead(5) returned 0 with a notice on those two.
import { readFileSync } from 'fs';
import { describe, expect, it } from 'vitest';
import { getBoardDefinition } from '../catalog/mcuCatalog';
import { SimulationEngine } from '../simulation/simulationEngine';

describe.each(['esp32-c3', 'esp32-c3-supermini', 'xiao-esp32c3'])('%s GPIO5', (kind) => {
  it('has ADC channel 10 (ADC2_CH0), the same id as before', () => {
    const p = getBoardDefinition(kind).pins.find((q) => q.gpioNumber === 5)!;
    expect(p.id).toBe('GPIO5');
    expect(p.adcChannel).toBe(10);
  });
  it('no other pin shares channel 10', () => {
    expect(getBoardDefinition(kind).pins.filter((q) => q.adcChannel === 10)).toHaveLength(1);
  });
});
const wire = (id: string, a: [string, string], b: [string, string]) => ({ id, from: { nodeId: a[0], pinId: a[1] }, to: { nodeId: b[0], pinId: b[1] } });
function arduinoRead(kind: string, n: number) {
  const e = new SimulationEngine({ format: 'tarboush-project', version: 1, exportedAt: '', name: 'Adc', activeBoardId: 'b',
    boards: [{ id: 'b', boardKind: kind, x: 0, y: 0, activeFileGroupId: 'g', languageMode: 'arduino', serialBaudRate: 115200, libraries: [] }],
    fileGroups: { g: [{ name: 'sketch.ino', content: `void setup() { Serial.begin(115200); }\nvoid loop() { Serial.println(analogRead(${n})); delay(100); }\n` }] },
    components: [{ id: 'pot', kind: 'potentiometer', x: 300, y: 0, props: { position: 1 } }],
    wires: [wire('a', ['b', '3V3'], ['pot', 'VCC']), wire('c', ['b', 'GND'], ['pot', 'GND']), wire('d', ['b', 'GPIO5'], ['pot', 'SIG'])] } as any);
  for (let i = 0; i < 6; i++) e.step(50);
  return ((Object.values(e.getSerialLogs() as Record<string, string>)[0] ?? '').split(/\r?\n/)).filter(Boolean);
}
describe('analogRead(5)', () => {
  it.each(['esp32-c3', 'esp32-c3-supermini'])('%s reads a pot on GPIO5 at full scale instead of 0 with a notice', (kind) => {
    const out = arduinoRead(kind, 5);
    expect(out.length).toBeGreaterThan(0);
    expect(Number(out[out.length - 1])).toBeGreaterThan(3000);
  });
});
describe('cards and ledger', () => {
  it('the C3 cards say GPIO5 is ADC2 channel 0 stored as 10', () => {
    for (const c of ['esp32-c3', 'esp32-c3-supermini', 'xiao-esp32c3']) {
      const t = readFileSync(`docs/validation/boards/${c}.md`, 'utf8');
      expect(t, c).toMatch(/GPIO5 is ADC2 channel 0, stored as 10/);
    }
    expect(readFileSync('docs/ledgers/sources.json', 'utf8')).toContain('https://docs.espressif.com/projects/esp-idf/en/stable/esp32c3/api-reference/peripherals/gpio.html');
  });
});
