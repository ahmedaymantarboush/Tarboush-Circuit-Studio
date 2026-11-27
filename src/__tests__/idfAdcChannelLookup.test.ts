// ESP-IDF adc_oneshot_* and adc1_* take an ADC channel, not a GPIO number. The simulator looks the pin up by channel (idfChannelPin).
// S3: ADC1 channel 2 is GPIO3, so channel 2 must read the pot on GPIO3 and never GPIO2. Classic DevKit V1: no pin carries ADC1 channel 1 or 2 (GPIO37, GPIO38 are not on the 30-pin header),
// so channel 1 must not read GPIO1 (the TX pin).
import { describe, expect, it } from 'vitest';
import { SimulationEngine } from '../simulation/simulationEngine';
import { getBoardDefinition } from '../catalog/mcuCatalog';

const wire = (id: string, a: [string, string], c: [string, string]) => ({ id, from: { nodeId: a[0], pinId: a[1] }, to: { nodeId: c[0], pinId: c[1] } });
function run(kind: string, loop: string, setup: string, wirePin: string) {
  const e = new SimulationEngine({ format: 'tarboush-project', version: 1, exportedAt: '', name: 'Adc', activeBoardId: 'b',
    boards: [{ id: 'b', boardKind: kind, x: 0, y: 0, activeFileGroupId: 'g', languageMode: 'arduino', serialBaudRate: 115200, libraries: [] }],
    fileGroups: { g: [{ name: 'sketch.ino', content: `void setup() { Serial.begin(115200); ${setup} }\nvoid loop() { ${loop} delay(100); }\n` }] },
    components: [{ id: 'pot', kind: 'potentiometer', x: 300, y: 0, props: { position: 1 } }],
    wires: [wire('a', ['b', '3V3'], ['pot', 'VCC']), wire('c', ['b', 'GND'], ['pot', 'GND']), wire('d', ['b', wirePin], ['pot', 'SIG'])] } as any);
  for (let i = 0; i < 6; i++) e.step(50);
  const out = (Object.values(e.getSerialLogs() as Record<string, string>)[0] ?? '').split(/\r?\n/).filter(Boolean);
  return Number(out[out.length - 1]);
}
const ONESHOT = 'adc_oneshot_unit_handle_t h; adc_oneshot_unit_init_cfg_t c = {}; adc_oneshot_new_unit(&c, &h); adc_oneshot_chan_cfg_t cc = {}; cc.atten = ADC_ATTEN_DB_12; cc.bitwidth = ADC_BITWIDTH_12; adc_oneshot_config_channel(h, 2, &cc);';
describe('ESP-IDF ADC channel lookup', () => {
  it('S3: adc_oneshot_read channel 2 reads the pot on GPIO3, not GPIO2', () => {
    expect(run('esp32-s3', 'int v = 0; adc_oneshot_read(h, 2, &v); Serial.println(v);', ONESHOT, 'GPIO3')).toBeGreaterThan(3000);
  });
  it('S3: adc1_get_raw channel 2 reads GPIO3 (same lookup)', () => {
    expect(run('esp32-s3', 'Serial.println(adc1_get_raw(ADC1_CHANNEL_2));', 'adc1_config_width(ADC_WIDTH_BIT_12); adc1_config_channel_atten(ADC1_CHANNEL_2, ADC_ATTEN_DB_12);', 'GPIO3')).toBeGreaterThan(3000);
  });
  it('classic DevKit V1: ADC1 channel 1 has no pin on the header, so it never reads GPIO1 (TX)', () => {
    expect(getBoardDefinition('esp32-devkit-v1').pins.some((p) => p.adcChannel === 1)).toBe(false);
    expect(run('esp32-devkit-v1', 'Serial.println(adc1_get_raw(ADC1_CHANNEL_1));', 'adc1_config_width(ADC_WIDTH_BIT_12);', 'GPIO1')).toBe(0);
  });
  it('XIAO ESP32C3: ADC1 channel 0 is GPIO0, which the XIAO does not expose, so it reads nothing (it used to read GPIO5, an ADC2 pin)', () => {
    const pins = getBoardDefinition('xiao-esp32c3').pins;
    expect(pins.some((p) => p.adcChannel === 0)).toBe(false);
    expect(pins.find((p) => p.gpioNumber === 5)?.adcChannel).toBe(10);
    expect(run('xiao-esp32c3', 'Serial.println(adc1_get_raw(ADC1_CHANNEL_0));', 'adc1_config_width(ADC_WIDTH_BIT_12);', 'GPIO5')).toBe(0);
  });
  it('RISC-V C3 (DevKitM-1): a channel no pin carries reads no pin, never the pin that has the same number (esp-riscv path of idfChannelPin)', () => {
    const pins = getBoardDefinition('esp32-c3').pins;
    expect(pins.some((p) => p.adcChannel === 5)).toBe(false); // the C3 has ADC1 channels 0 to 4 and ADC2 channel 10 (GPIO5)
    expect(pins.find((p) => p.gpioNumber === 5)?.adcChannel).toBe(10);
    // adc1_get_raw(5) must not fall back to GPIO5, which carries a pot at full scale here
    expect(run('esp32-c3', 'Serial.println(adc1_get_raw(5));', 'adc1_config_width(ADC_WIDTH_BIT_12);', 'GPIO5')).toBe(0);
    // and the real channel 10 does read GPIO5 (so the pot is wired and the 0 above is the lookup, not a dead wire)
    expect(run('esp32-c3', 'Serial.println(adc1_get_raw(10));', 'adc1_config_width(ADC_WIDTH_BIT_12);', 'GPIO5')).toBeGreaterThan(3000);
  });
});
