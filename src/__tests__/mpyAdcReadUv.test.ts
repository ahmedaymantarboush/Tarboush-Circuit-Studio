// machine.ADC.read_uv() on an ESP32-S3: ports/esp32/machine_adc.c:252-254 hands it to madcblock_read_uv_helper in ports/esp32/adc.c, which
// shifts the raw value to the full resolution (a no-op on the S3, ports/esp32/adc.h) and calls adc_cali_raw_to_voltage, then returns
// microvolts. The scheme is esp-idf v5.3's curve fitting (components/esp_adc/adc_cali_curve_fitting.c): v1 = raw * (65536 * 850 / digi) /
// 65536 in integer arithmetic, minus the polynomial error from the S3 table (components/esp_adc/esp32s3/curve_fitting_coefficients.c).
// The reference point is chosen from this model's own transfer curve, not read from efuse, so this models a chip with a nominal efuse and
// cannot show a real chip's calibration error. Near the top of the 12 dB range the calibrated result sits below the applied voltage because
// a real chip's raw is compressed there and this model's is linear; that is asserted below rather than hidden.
// The expected numbers are computed from that scheme by hand, not measured on a board: nothing here was run on hardware.
import { describe, expect, it } from 'vitest';
import { SimulationEngine } from '../simulation/simulationEngine';

const wire = (id: string, a: [string, string], b: [string, string]) => ({ id, from: { nodeId: a[0], pinId: a[1] }, to: { nodeId: b[0], pinId: b[1] } });
function run(body: string, position: number) {
  const e = new SimulationEngine({ format: 'tarboush-project', version: 1, exportedAt: '', name: 'Adc', activeBoardId: 'b',
    boards: [{ id: 'b', boardKind: 'esp32-s3', x: 0, y: 0, activeFileGroupId: 'g', languageMode: 'micropython', serialBaudRate: 115200, libraries: [] }],
    fileGroups: { g: [{ name: 'main.py', content: `from machine import ADC, Pin\n${body}\n` }] },
    components: [{ id: 'pot', kind: 'potentiometer', x: 300, y: 0, props: { position } }],
    wires: [wire('a', ['b', '3V3'], ['pot', 'VCC']), wire('c', ['b', 'GND'], ['pot', 'GND']), wire('d', ['b', 'GPIO4'], ['pot', 'SIG'])] } as any);
  for (let i = 0; i < 4; i++) e.step(20);
  const out = ((Object.values(e.getSerialLogs() as Record<string, string>)[0] ?? '').split(/\r?\n/)).filter(Boolean);
  const notices = (e.getProtocolEvents() as any[]).filter((x) => x.bus === 'Sim').map((x) => String(x.summary));
  return { out, notices };
}

describe('ESP32-S3 machine.ADC read_uv()', () => {
  it('0.825 V reads 823000 uV: the first step gives 825 mV and the family curve takes 2 mV back', () => {
    // raw 1090 (12 dB, 3.1 V range) -> v1 = 1090 * 49604 / 65536 = 825 mV -> error 2 mV
    const r = run('print(ADC(Pin(4)).read_uv())', 0.25);
    expect(r.out).toEqual(['823000']);
    expect(r.notices).toEqual([]);
  });

  it('1.65 V reads 1620000 uV, within 2 percent of the input', () => {
    expect(run('print(ADC(Pin(4)).read_uv())', 0.5).out).toEqual(['1620000']);
  });

  it('330 mV reads 339000 uV, within 3 percent', () => {
    expect(run('print(ADC(Pin(4)).read_uv())', 0.1).out).toEqual(['339000']);
  });

  it('an input above the 12 dB range reads the top of the calibrated range, as a saturating ADC does', () => {
    // 3.3 V is above the 3.1 V range: the raw value saturates at 4095, and the curve puts that at 2.912 V, not at the applied 3.3 V
    expect(run('print(ADC(Pin(4)).read_uv())', 1).out).toEqual(['2912000']);
  });

  it('the first-step voltage of zero carries a zero error, as cali_raw_to_voltage returns', () => {
    // the potentiometer's zero position is not exactly 0 V in this model: it reads 44 counts, so 35 mV of first-step voltage and no
    // polynomial term beyond the constant, which is 0 for this table; the guard is what keeps the constant from showing up as an offset
    expect(run('print(ADC(Pin(4)).read_uv())', 0).out).toEqual(['35000']);
  });

  it('read() and read_u16() are unchanged by the calibration', () => {
    expect(run('print(ADC(Pin(4)).read())', 0.25).out).toEqual(['1090']);
    expect(run('print(ADC(Pin(4)).read_u16())', 0.25).out).toEqual(['17444']);
  });

  it('the result is in microvolts, so it is a whole number of millivolts', () => {
    const uv = Number(run('print(ADC(Pin(4)).read_uv())', 0.5).out[0]);
    expect(uv % 1000).toBe(0);
  });
});
