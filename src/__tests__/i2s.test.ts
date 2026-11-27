import { describe, expect, it } from 'vitest';
import { SimulationEngine } from '../simulation/simulationEngine';
import { Inmp441, Max98357a } from '../simulation/devices/i2s';
import type { TcsComponent, TcsProject, TcsWire } from '../types/circuit';

const w = (id: string, a: [string, string], b: [string, string]): TcsWire => ({ id, from: { nodeId: a[0], pinId: a[1] }, to: { nodeId: b[0], pinId: b[1] } });

function project(code: string, comps: TcsComponent[], wires: TcsWire[]): TcsProject {
  return {
    format: 'tarboush-project', version: 1, exportedAt: '', name: 't', activeBoardId: 'esp',
    boards: [{ id: 'esp', boardKind: 'esp32-devkit-v1', x: 0, y: 0, activeFileGroupId: 'g', languageMode: 'arduino', serialBaudRate: 115200, libraries: [] }],
    fileGroups: { g: [{ name: 'main.ino', content: code }] },
    components: [{ id: 'v3', kind: 'power-3v3', x: 0, y: 300 }, { id: 'v5', kind: 'power-5v', x: 0, y: 340 }, { id: 'gnd', kind: 'power-gnd', x: 0, y: 380 }, ...comps],
    wires,
  };
}
const run = (p: TcsProject, ms = 200) => {
  const e = new SimulationEngine(p);
  for (let i = 0; i < ms / 20; i++) e.step(20);
  return { out: e.getSerialLogs().esp ?? '', tele: e.getTelemetry() };
};

const MIC_SKETCH = `#include <driver/i2s.h>
void setup() {
  Serial.begin(115200);
  i2s_config_t cfg = { .mode = (i2s_mode_t)(I2S_MODE_MASTER | I2S_MODE_RX), .sample_rate = 16000, .bits_per_sample = I2S_BITS_PER_SAMPLE_32BIT,
    .channel_format = I2S_CHANNEL_FMT_ONLY_LEFT, .communication_format = I2S_COMM_FORMAT_STAND_I2S };
  i2s_pin_config_t pins = { .bck_io_num = 26, .ws_io_num = 25, .data_out_num = I2S_PIN_NO_CHANGE, .data_in_num = 33 };
  i2s_driver_install(I2S_NUM_0, &cfg, 0, NULL);
  i2s_set_pin(I2S_NUM_0, &pins);
  int32_t buf[256];
  size_t got = 0;
  for (int k = 0; k < 16; k++) i2s_read(I2S_NUM_0, buf, 1024, &got, portMAX_DELAY); // startup: the part outputs zero for its first 4096 frames
  i2s_read(I2S_NUM_0, buf, 1024, &got, portMAX_DELAY);
  int peak = 0;
  for (int i = 0; i < 256; i++) { int v = buf[i] >> 8; if (v < 0) v = -v; if (v > peak) peak = v; }
  Serial.print("bytes="); Serial.println(got);
  Serial.print("peak="); Serial.println(peak);
}
void loop() {}`;

const micWires = (o: { sck?: boolean; lr?: 'gnd' | 'vdd'; power?: boolean } = {}): TcsWire[] => [
  ...(o.sck === false ? [] : [w('a', ['esp', 'GPIO26'], ['mic', 'SCK'])]),
  w('b', ['esp', 'GPIO25'], ['mic', 'WS']), w('c', ['esp', 'GPIO33'], ['mic', 'SD']),
  w('d', [o.lr === 'vdd' ? 'v3' : 'gnd', o.lr === 'vdd' ? 'OUT' : 'GND'], ['mic', 'L/R']),
  ...(o.power === false ? [] : [w('e', ['v3', 'OUT'], ['mic', 'VDD'])]),
  w('f', ['gnd', 'GND'], ['mic', 'GND']),
];
const mic = (props?: Record<string, unknown>): TcsComponent => ({ id: 'mic', kind: 'inmp441', x: 300, y: 0, props });

describe('INMP441 microphone on an ESP32 I2S port', () => {
  it('delivers a 24-bit tone at the datasheet sensitivity (−26 dBFS @ 94 dB SPL)', () => {
    const { out } = run(project(MIC_SKETCH, [mic({ soundLevelDbSpl: 94, toneHz: 440 })], micWires()));
    expect(out).toContain('bytes=1024');
    const peak = Number(/peak=(\d+)/.exec(out)![1]);
    const expected = 10 ** (-26 / 20) * (2 ** 23 - 1); // 0.0501 FS
    expect(peak).toBeGreaterThan(expected * 0.9);
    expect(peak).toBeLessThan(expected * 1.1);
  });

  it('louder sound → bigger samples; 120 dB SPL is full scale (AOP)', () => {
    const peak = (spl: number) => Number(/peak=(\d+)/.exec(run(project(MIC_SKETCH, [mic({ soundLevelDbSpl: spl })], micWires())).out)![1]);
    expect(peak(104)).toBeGreaterThan(peak(84) * 5);
    expect(peak(120)).toBeGreaterThan((2 ** 23) * 0.9);
  });

  it('L/R strapped to VDD puts data in the right slot: a left-slot reader gets silence', () => {
    const quiet = Number(/peak=(\d+)/.exec(run(project(MIC_SKETCH, [mic({ soundLevelDbSpl: 94 })], micWires({ lr: 'vdd' }))).out)![1]);
    expect(quiet).toBe(0);
  });

  it('no clock wire or no power → no data (reads zeros)', () => {
    for (const o of [{ sck: false }, { power: false }]) {
      const peak = Number(/peak=(\d+)/.exec(run(project(MIC_SKETCH, [mic()], micWires(o))).out)![1]);
      expect(peak, JSON.stringify(o)).toBe(0);
    }
  });

  it('works with the ESP-IDF 5 std channel API too', () => {
    const code = `#include <driver/i2s_std.h>
i2s_chan_handle_t rx;
void setup() {
  Serial.begin(115200);
  i2s_chan_config_t chan_cfg = I2S_CHANNEL_DEFAULT_CONFIG(I2S_NUM_0, I2S_ROLE_MASTER);
  i2s_new_channel(&chan_cfg, NULL, &rx);
  i2s_std_config_t std_cfg = {
    .clk_cfg = I2S_STD_CLK_DEFAULT_CONFIG(16000),
    .slot_cfg = I2S_STD_PHILIPS_SLOT_DEFAULT_CONFIG(I2S_DATA_BIT_WIDTH_32BIT, I2S_SLOT_MODE_MONO),
    .gpio_cfg = { .mclk = I2S_GPIO_UNUSED, .bclk = 26, .ws = 25, .dout = I2S_GPIO_UNUSED, .din = 33 },
  };
  i2s_channel_init_std_mode(rx, &std_cfg);
  i2s_channel_enable(rx);
  int32_t buf[128];
  size_t got = 0;
  for (int k = 0; k < 32; k++) i2s_channel_read(rx, buf, 512, &got, 1000); // startup: zero output for the first 4096 frames
  i2s_channel_read(rx, buf, 512, &got, 1000);
  int peak = 0;
  for (int i = 0; i < 128; i++) { int v = buf[i] >> 8; if (v < 0) v = -v; if (v > peak) peak = v; }
  Serial.print("got="); Serial.println(got); Serial.print("peak="); Serial.println(peak);
}
void loop() {}`;
    const { out } = run(project(code, [mic({ soundLevelDbSpl: 94 })], micWires()));
    expect(out).toContain('got=512');
    expect(Number(/peak=(\d+)/.exec(out)![1])).toBeGreaterThan(300000);
  });

  it('model: slot words and mic level state', () => {
    const m = new Inmp441(() => ({ toneHz: 1000, soundLevelDbSpl: 94 }), 'left');
    m.read(2 * 4096, { sampleRate: 16000, bits: 24, slots: 'stereo' }); // startup frames
    const stereo = m.read(8, { sampleRate: 16000, bits: 24, slots: 'stereo' });
    expect(stereo.filter((_, i) => i % 2 === 1).every((v) => v === 0)).toBe(true); // right slot tri-stated
    expect(m.lastLevelDbfs).toBeCloseTo(-26, 0);
  });
});

const AMP_SKETCH = (amp: number, extra = '') => `#include <driver/i2s.h>
void setup() {
  i2s_config_t cfg = { .mode = (i2s_mode_t)(I2S_MODE_MASTER | I2S_MODE_TX), .sample_rate = 16000, .bits_per_sample = I2S_BITS_PER_SAMPLE_16BIT,
    .channel_format = I2S_CHANNEL_FMT_RIGHT_LEFT, .communication_format = I2S_COMM_FORMAT_STAND_I2S };
  i2s_pin_config_t pins = { .bck_io_num = 26, .ws_io_num = 25, .data_out_num = 22, .data_in_num = I2S_PIN_NO_CHANGE };
  i2s_driver_install(I2S_NUM_0, &cfg, 0, NULL);
  i2s_set_pin(I2S_NUM_0, &pins);
  ${extra}
  int16_t buf[512];
  for (int i = 0; i < 256; i++) {
    int s = ${amp} * sin(2.0 * 3.14159265 * 440.0 * i / 16000.0);
    buf[2 * i] = s; buf[2 * i + 1] = s;
  }
  size_t wrote = 0;
  i2s_write(I2S_NUM_0, buf, 1024, &wrote, portMAX_DELAY);
  Serial.print("wrote="); Serial.println(wrote);
}
void loop() {}`;
const ampComp: TcsComponent = { id: 'amp', kind: 'max98357a', x: 300, y: 0 };
const ampWires = (o: { sd?: 'gnd' | 'vin' | 'res'; gain?: 'gnd' | 'vin' | 'res-gnd'; power?: boolean } = {}): TcsWire[] => [
  w('a', ['esp', 'GPIO26'], ['amp', 'BCLK']), w('b', ['esp', 'GPIO25'], ['amp', 'LRC']), w('c', ['esp', 'GPIO22'], ['amp', 'DIN']),
  ...(o.power === false ? [] : [w('d', ['v5', 'OUT'], ['amp', 'VIN'])]), w('e', ['gnd', 'GND'], ['amp', 'GND']),
  ...(o.sd === 'gnd' ? [w('f', ['gnd', 'GND'], ['amp', 'SD'])] : o.sd === 'vin' ? [w('f', ['v5', 'OUT'], ['amp', 'SD'])] : o.sd === 'res' ? [w('f', ['amp', 'SD'], ['rsd', 'A']), w('g', ['rsd', 'B'], ['v5', 'OUT'])] : []),
  ...(o.gain === 'gnd' ? [w('h', ['gnd', 'GND'], ['amp', 'GAIN'])] : o.gain === 'vin' ? [w('h', ['v5', 'OUT'], ['amp', 'GAIN'])] : o.gain === 'res-gnd' ? [w('h', ['amp', 'GAIN'], ['rg', 'A']), w('i', ['rg', 'B'], ['gnd', 'GND'])] : []),
];
const rsd: TcsComponent = { id: 'rsd', kind: 'resistor', x: 0, y: 0, props: { resistance: 100000 } };
const rg: TcsComponent = { id: 'rg', kind: 'resistor', x: 0, y: 0, props: { resistance: 100000 } };

describe('MAX98357A amplifier', () => {
  const state = (code: string, wires: TcsWire[]) => run(project(code, [ampComp, rsd, rg], wires)).tele.componentStates.amp as Record<string, any>;

  it('measures level and frequency of what the firmware plays; default gain 9 dB, SD floating = (L+R)/2', () => {
    const s = state(AMP_SKETCH(16000), ampWires());
    expect(s.active).toBe(true);
    expect(s.gainDb).toBe(9);
    expect(s.freqHz).toBeGreaterThan(420);
    expect(s.freqHz).toBeLessThan(460);
    expect(s.rmsDbfs).toBeCloseTo(20 * Math.log10(16000 / 32768 / Math.SQRT2), 0);
    expect(s.clipping).toBe(false);
  });

  it('flags full-scale clipping', () => {
    expect(state(AMP_SKETCH(32767), ampWires()).clipping).toBe(true);
  });

  it('GAIN pin straps pick 12 / 6 / 15 dB', () => {
    expect(state(AMP_SKETCH(8000), ampWires({ gain: 'gnd' })).gainDb).toBe(12);
    expect(state(AMP_SKETCH(8000), ampWires({ gain: 'vin' })).gainDb).toBe(6);
    expect(state(AMP_SKETCH(8000), ampWires({ gain: 'res-gnd' })).gainDb).toBe(15);
  });

  it('SD_MODE to ground shuts the amp down; unpowered or missing DIN is silent', () => {
    const sd = state(AMP_SKETCH(8000), ampWires({ sd: 'gnd' }));
    expect(sd.shutdown).toBe(true);
    expect(sd.active).toBe(false);
    const dead = state(AMP_SKETCH(8000), ampWires({ power: false }));
    expect(dead.active).toBe(false);
    const noDin = run(project(AMP_SKETCH(8000), [ampComp], ampWires().filter((x) => x.id !== 'c'))).tele.componentStates.amp;
    expect(noDin?.active ?? false).toBe(false);
  });

  it('model: channel selection follows SD_MODE', () => {
    const fmt = { sampleRate: 16000, bits: 16 as const, slots: 'stereo' as const };
    const samples = Array.from({ length: 2 * 400 }, (_, i) => (i % 2 === 0 ? 16384 : 0)); // left loud, right silent; 400 frames > the 7 ms (112 frames at 16 kHz) turn-on time
    const level = (mode: 'left' | 'right' | 'mix') => {
      const a = new Max98357a({ mode: () => mode, gainDb: () => 9, vdd: () => 5 });
      a.consume(samples, fmt);
      return a.state.rmsDbfs as number;
    };
    expect(level('left')).toBeGreaterThan(-7);
    expect(level('right')).toBe(-120);
    expect(level('mix')).toBeCloseTo(level('left') - 6, 0);
  });
});
