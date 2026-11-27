// @vitest-environment node
// Classic ESP32 ADC map (ESP-IDF GPIO and RTC GPIO programming guide for the ESP32, opened 2026-11-27,
// https://docs.espressif.com/projects/esp-idf/en/stable/esp32/api-reference/peripherals/gpio.html (ledger)):
// ADC1: GPIO36 CH0, 37 CH1, 38 CH2, 39 CH3, 32 CH4, 33 CH5, 34 CH6, 35 CH7.
// ADC2: GPIO4 CH0, 0 CH1, 2 CH2, 15 CH3, 13 CH4, 12 CH5, 14 CH6, 27 CH7, 25 CH8, 26 CH9.
// Catalog convention (as on the ESP32-S2, S3 and C3): ADC1 channels keep their number, ADC2 channel n is stored as 10 plus n. The sketch addresses the pin by its
// GPIO number (analogRead(4)); the channel only marks the pin as analog. Before this the ADC2 pins had no channel, so analogRead(4) returned 0 with a notice.
import { readFileSync } from 'fs';
import { describe, expect, it } from 'vitest';
import { getBoardDefinition } from '../catalog/mcuCatalog';
import { SimulationEngine } from '../simulation/simulationEngine';

const ADC: Record<number, number> = { 36: 0, 37: 1, 38: 2, 39: 3, 32: 4, 33: 5, 34: 6, 35: 7, 4: 10, 0: 11, 2: 12, 15: 13, 13: 14, 12: 15, 14: 16, 27: 17, 25: 18, 26: 19 };
describe.each(['esp32-devkit-v1', 'wemos-lolin32', 'wemos-lolin32-v1', 'esp32-cam'])('%s', (kind) => {
  const b = getBoardDefinition(kind);
  it('every exposed ADC pin has its ESP-IDF channel and no other pin has one', () => {
    for (const p of b.pins) {
      if (p.gpioNumber !== undefined && p.gpioNumber in ADC) expect(p.adcChannel, `GPIO${p.gpioNumber}`).toBe(ADC[p.gpioNumber]);
      else expect(p.adcChannel, p.id).toBeUndefined();
    }
  });
  it('channels are unique on the board and pin ids are the GPIO ids', () => {
    const ch = b.pins.filter((p) => p.adcChannel !== undefined).map((p) => p.adcChannel);
    expect(new Set(ch).size).toBe(ch.length);
    for (const p of b.pins.filter((q) => q.gpioNumber !== undefined && q.gpioNumber in ADC)) expect(p.id).toMatch(/^GPIO\d+$|^V[PN]$/);
  });
});
const wire = (id: string, a: [string, string], c: [string, string]) => ({ id, from: { nodeId: a[0], pinId: a[1] }, to: { nodeId: c[0], pinId: c[1] } });
function arduinoRead(kind: string, n: number) {
  const e = new SimulationEngine({ format: 'tarboush-project', version: 1, exportedAt: '', name: 'Adc', activeBoardId: 'b',
    boards: [{ id: 'b', boardKind: kind, x: 0, y: 0, activeFileGroupId: 'g', languageMode: 'arduino', serialBaudRate: 115200, libraries: [] }],
    fileGroups: { g: [{ name: 'sketch.ino', content: `void setup() { Serial.begin(115200); }\nvoid loop() { Serial.println(analogRead(${n})); delay(100); }\n` }] },
    components: [{ id: 'pot', kind: 'potentiometer', x: 300, y: 0, props: { position: 1 } }],
    wires: [wire('a', ['b', '3V3'], ['pot', 'VCC']), wire('c', ['b', 'GND'], ['pot', 'GND']), wire('d', ['b', `GPIO${n}`], ['pot', 'SIG'])] } as any);
  for (let i = 0; i < 6; i++) e.step(50);
  return ((Object.values(e.getSerialLogs() as Record<string, string>)[0] ?? '').split(/\r?\n/)).filter(Boolean);
}
describe('analogRead on ADC2 pins of the DevKit V1', () => {
  it.each([4, 12, 13, 14, 15, 25, 26, 27])('analogRead(%i) reads a pot at full scale, not 0 with a notice', (n) => {
    const out = arduinoRead('esp32-devkit-v1', n);
    expect(out.length).toBeGreaterThan(0);
    expect(Number(out[out.length - 1])).toBeGreaterThan(3000);
  });
});
describe('cards and ledger', () => {
  it('the four classic ESP32 cards give the ADC2 channel map, the 10-plus-channel convention and the Wi-Fi limit as UNVERIFIED in the simulator', () => {
    for (const c of ['esp32-devkit-v1', 'wemos-lolin32', 'wemos-lolin32-v1', 'esp32-cam']) {
      const t = readFileSync(`docs/validation/boards/${c}.md`, 'utf8');
      expect(t, c).toMatch(/ADC2 channel n is stored as 10 plus n/);
      expect(t, c).toMatch(/ADC2 cannot be read while Wi-Fi is on/);
      expect(t, c).toContain('https://docs.espressif.com/projects/esp-idf/en/stable/esp32/api-reference/peripherals/gpio.html');
    }
    expect(readFileSync('docs/ledgers/sources.json', 'utf8')).toContain('https://docs.espressif.com/projects/esp-idf/en/stable/esp32/api-reference/peripherals/gpio.html');
  });
});
