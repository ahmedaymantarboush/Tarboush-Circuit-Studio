// @vitest-environment node
// ESP32-S3 ADC channel map: GPIO1 to GPIO10 are ADC1_CH0 to CH9, GPIO11 to GPIO20 are ADC2_CH0 to CH9
// (ESP-IDF GPIO and RTC GPIO programming guide for the ESP32-S3, opened 2026-11-27, https://docs.espressif.com/projects/esp-idf/en/stable/esp32s3/api-reference/peripherals/gpio.html (ledger)).
// Catalog convention (same as the ESP32-S2 entry): adc is the channel for ADC1 and 10 plus the channel for ADC2, so GPIO11 is 10 and GPIO20 is 19. The sketch
// addresses the pin by its GPIO number (analogRead(8)), the channel number only marks it as an analog input.
// Before this, GPIO8 to GPIO18 and GPIO19/20 had no channel, so analogRead(8) on a DevKitC-1 returned 0 with an "is not an analog input" notice.
import { readFileSync } from 'fs';
import { describe, expect, it } from 'vitest';
import { getBoardDefinition } from '../catalog/mcuCatalog';

const expected = (g: number) => g - 1; // 1..10 -> 0..9, 11..20 -> 10..19
describe.each(['esp32-s3', 'esp32-s3-n16r8', 'esp32-s3-cam-n16r8'])('%s ADC map', (kind) => {
  const b = getBoardDefinition(kind);
  it('every exposed GPIO1 to GPIO20 has its channel, and nothing else has one', () => {
    for (const p of b.pins) {
      if (p.gpioNumber !== undefined && p.gpioNumber >= 1 && p.gpioNumber <= 20) expect(p.adcChannel, `GPIO${p.gpioNumber}`).toBe(expected(p.gpioNumber));
      else expect(p.adcChannel, p.id).toBeUndefined();
    }
  });
  it('a pin with a channel and no bus role is typed adc, bus pins keep their type', () => {
    const t = (g: number) => b.pins.find((p) => p.gpioNumber === g)?.type;
    for (const g of [1, 2, 3, 4, 5, 6, 7, 14, 15, 16, 17, 18].filter((n) => b.pins.some((p) => p.gpioNumber === n))) expect(t(g), `GPIO${g}`).not.toBe('gpio');
    expect([t(8), t(9), t(10), t(11), t(12), t(13)]).toEqual(['i2c_sda', 'i2c_scl', 'spi_cs', 'spi_mosi', 'spi_sck', 'spi_miso']);
  });
  it('pin ids are unchanged: GPIO8 to GPIO20 keep id GPIO<n>', () => {
    for (const g of [8, 9, 10, 11, 12, 13, 14, 15, 16, 17, 18, 19, 20]) expect(b.pins.some((p) => p.id === `GPIO${g}`), `GPIO${g}`).toBe(true);
  });
});
describe('card', () => {
  it('names the ESP-IDF table and the 10-plus-channel convention', () => {
    const c = readFileSync('docs/validation/boards/esp32-s3.md', 'utf8');
    expect(c).toContain('https://docs.espressif.com/projects/esp-idf/en/stable/esp32s3/api-reference/peripherals/gpio.html');
    expect(c).toMatch(/10 plus the channel/);
    expect(readFileSync('docs/ledgers/sources.json', 'utf8')).toContain('https://docs.espressif.com/projects/esp-idf/en/stable/esp32s3/api-reference/peripherals/gpio.html');
  });
});

// Behaviour: the sketch reads the pin by GPIO number. Same engine path as esp32S3MpyAdc.test.ts.
import { SimulationEngine } from '../simulation/simulationEngine';
const wire = (id: string, a: [string, string], b: [string, string]) => ({ id, from: { nodeId: a[0], pinId: a[1] }, to: { nodeId: b[0], pinId: b[1] } });
function readOn(pin: string, n: number) {
  const e = new SimulationEngine({ format: 'tarboush-project', version: 1, exportedAt: '', name: 'Adc', activeBoardId: 'b',
    boards: [{ id: 'b', boardKind: 'esp32-s3', x: 0, y: 0, activeFileGroupId: 'g', languageMode: 'micropython', serialBaudRate: 115200, libraries: [] }],
    fileGroups: { g: [{ name: 'main.py', content: `from machine import ADC, Pin\nprint(ADC(Pin(${n})).read())\n` }] },
    components: [{ id: 'pot', kind: 'potentiometer', x: 300, y: 0, props: { position: 1 } }],
    wires: [wire('a', ['b', '3V3'], ['pot', 'VCC']), wire('c', ['b', 'GND'], ['pot', 'GND']), wire('d', ['b', pin], ['pot', 'SIG'])] } as any);
  for (let i = 0; i < 4; i++) e.step(20);
  return ((Object.values(e.getSerialLogs() as Record<string, string>)[0] ?? '').split(/\r?\n/)).filter(Boolean);
}
describe('ESP32-S3 reads the newly mapped pins by GPIO number', () => {
  it.each([[ 'GPIO8', 8 ], [ 'GPIO12', 12 ], [ 'GPIO3', 3 ]] as const)('%s reads full scale at 3.3 V', (pin, n) => {
    expect(readOn(pin, n)).toEqual(['4095']);
  });
});

function arduinoRead(pin: string, n: number) {
  const e = new SimulationEngine({ format: 'tarboush-project', version: 1, exportedAt: '', name: 'Adc', activeBoardId: 'b',
    boards: [{ id: 'b', boardKind: 'esp32-s3', x: 0, y: 0, activeFileGroupId: 'g', languageMode: 'arduino', serialBaudRate: 115200, libraries: [] }],
    fileGroups: { g: [{ name: 'sketch.ino', content: `void setup() { Serial.begin(115200); }\nvoid loop() { Serial.println(analogRead(${n})); delay(100); }\n` }] },
    components: [{ id: 'pot', kind: 'potentiometer', x: 300, y: 0, props: { position: 1 } }],
    wires: [wire('a', ['b', '3V3'], ['pot', 'VCC']), wire('c', ['b', 'GND'], ['pot', 'GND']), wire('d', ['b', pin], ['pot', 'SIG'])] } as any);
  for (let i = 0; i < 6; i++) e.step(50);
  return ((Object.values(e.getSerialLogs() as Record<string, string>)[0] ?? '').split(/\r?\n/)).filter(Boolean);
}
describe('Arduino analogRead on the newly mapped pins', () => {
  it.each([['GPIO8', 8], ['GPIO12', 12], ['GPIO17', 17]] as const)('analogRead(%s) reads full scale, not 0 with a notice', (pin, n) => {
    const out = arduinoRead(pin, n);
    expect(out.length).toBeGreaterThan(0);
    expect(Number(out[out.length - 1])).toBe(4095);
  });
});

describe('ESP-IDF adc1_get_raw takes a channel, not a GPIO number', () => {
  it('ADC1_CHANNEL_2 reads GPIO3 even though GPIO2 is a pin number (S3 ADC1 channel 2 is GPIO3)', () => {
    const e = new SimulationEngine({ format: 'tarboush-project', version: 1, exportedAt: '', name: 'Adc', activeBoardId: 'b',
      boards: [{ id: 'b', boardKind: 'esp32-s3', x: 0, y: 0, activeFileGroupId: 'g', languageMode: 'arduino', serialBaudRate: 115200, libraries: [] }],
      fileGroups: { g: [{ name: 'sketch.ino', content: 'void setup() { Serial.begin(115200); adc1_config_width(ADC_WIDTH_BIT_12); adc1_config_channel_atten(ADC1_CHANNEL_2, ADC_ATTEN_DB_12); }\nvoid loop() { Serial.println(adc1_get_raw(ADC1_CHANNEL_2)); delay(100); }\n' }] },
      components: [{ id: 'pot', kind: 'potentiometer', x: 300, y: 0, props: { position: 1 } }],
      wires: [{ id: 'a', from: { nodeId: 'b', pinId: '3V3' }, to: { nodeId: 'pot', pinId: 'VCC' } }, { id: 'c', from: { nodeId: 'b', pinId: 'GND' }, to: { nodeId: 'pot', pinId: 'GND' } }, { id: 'd', from: { nodeId: 'b', pinId: 'GPIO3' }, to: { nodeId: 'pot', pinId: 'SIG' } }] } as any);
    for (let i = 0; i < 6; i++) e.step(50);
    const out = (Object.values(e.getSerialLogs() as Record<string, string>)[0] ?? '').split(/\r?\n/).filter(Boolean);
    expect(Number(out[out.length - 1])).toBeGreaterThan(3000);
  });
});
