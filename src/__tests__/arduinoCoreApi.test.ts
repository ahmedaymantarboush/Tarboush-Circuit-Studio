// Arduino core and ESP-IDF API coverage for the S3 boards. Every expected value is the documented Arduino/C behaviour.
import { describe, expect, it } from 'vitest';
import { SimulationEngine } from '../simulation/simulationEngine';
import type { TcsProject, TcsWire } from '../types/circuit';

const w = (id: string, a: [string, string], b: [string, string]): TcsWire => ({ id, from: { nodeId: a[0], pinId: a[1] }, to: { nodeId: b[0], pinId: b[1] } });

function s3(code: string, components: TcsProject['components'] = [], wires: TcsWire[] = [], boardKind = 'esp32-s3'): TcsProject {
  return {
    format: 'tarboush-project', version: 1, exportedAt: '', name: 'API check', activeBoardId: 'esp',
    boards: [{ id: 'esp', boardKind, x: 0, y: 0, activeFileGroupId: 'g', languageMode: 'arduino', serialBaudRate: 115200, libraries: [] }],
    fileGroups: { g: [{ name: 'main.ino', content: code }] }, components, wires,
  };
}
const engine = (p: TcsProject, ms = 100) => { const e = new SimulationEngine(p); for (let i = 0; i < ms / 20; i++) e.step(20); return e; };
const lines = (code: string, p?: Partial<{ comps: TcsProject['components']; wires: TcsWire[] }>) =>
  (engine(s3(`void setup(){ Serial.begin(115200); ${code} } void loop(){}`, p?.comps, p?.wires)).getSerialLogs().esp ?? '').split(/\r?\n/).filter(Boolean);
const drives = (e: SimulationEngine) => (e as unknown as { runners: Map<string, { getPinDrives(): Record<string, { mode: string; pwmDuty: number }> }> }).runners.get('esp')!.getPinDrives();

describe('Arduino core math and bit helpers', () => {
  it('abs, min, max, sq keep the type rules of the Arduino macros; round is std::round (a double) in arduino-esp32', () => {
    expect(lines('Serial.println(abs(-5)); Serial.printf("%.1f\\n", abs(-2.5)); Serial.println(min(3, 4)); Serial.println(max(3, 4)); Serial.println(sq(7)); Serial.println(round(2.5));'))
      .toEqual(['5', '2.5', '3', '4', '49', '3.00']);
  });
  it('C math: tan atan2 log exp log10 fmod trunc cbrt', () => {
    expect(lines('Serial.printf("%.2f %.2f %.2f %.2f %.2f %.3f %.2f\\n", log10(1000), exp(0), log(1), fmod(7.5, 2), trunc(-2.7), atan2(1, 1) * 4, tan(0));'))
      .toEqual(['3.00 1.00 0.00 1.50 -2.00 3.142 0.00']);
  });
  it('radians and degrees', () => {
    expect(lines('Serial.printf("%.1f %.3f\\n", degrees(3.14159265), radians(180));')).toEqual(['180.0 3.142']);
  });
  it('bit helpers', () => {
    expect(lines('int x = 0; bitSet(x, 3); Serial.println(x); bitClear(x, 3); Serial.println(x); bitWrite(x, 1, 1); Serial.println(x); Serial.println(bitRead(5, 0)); Serial.println(bitRead(5, 1));'))
      .toEqual(['8', '0', '2', '1', '0']);
    expect(lines('Serial.println(lowByte(0x1234)); Serial.println(highByte(0x1234));')).toEqual(['52', '18']);
  });
  it('random(max) and random(min,max) stay in range and randomSeed repeats the sequence', () => {
    const out = lines('randomSeed(42); int a = random(10); int b = random(5, 8); randomSeed(42); int c = random(10); int d = random(5, 8); Serial.println(a >= 0 && a < 10); Serial.println(b >= 5 && b < 8); Serial.println(a == c); Serial.println(b == d);');
    expect(out).toEqual(['1', '1', '1', '1']);
  });
});

describe('Arduino String methods', () => {
  it('length, substring, indexOf, charAt, toInt, toFloat, case, equals, startsWith, trim', () => {
    const out = lines(`String s = "Hello, World"; Serial.println(s.length()); Serial.println(s.substring(0, 5)); Serial.println(s.indexOf("World")); Serial.println(s.charAt(1));
      String n = "42"; Serial.println(n.toInt() + 1); String f = "2.5"; Serial.printf("%.2f\\n", f.toFloat() * 2); String u = "abc"; u.toUpperCase(); Serial.println(u);
      Serial.println(s.equals("Hello, World")); Serial.println(s.startsWith("Hell")); String t = "  x "; t.trim(); Serial.println(t.length());`);
    expect(out).toEqual(['12', 'Hello', '7', 'e', '43', '5.00', 'ABC', '1', '1', '1']);
  });
});

describe('ESP object and clock helpers', () => {
  it('chip model, CPU frequency', () => {
    expect(lines('Serial.println(ESP.getChipModel()); Serial.println(ESP.getCpuFreqMHz()); Serial.println(getCpuFrequencyMhz());')).toEqual(['ESP32-S3', '240', '240']);
  });
});

const POT = (position: number) => [{ id: 'pot', kind: 'potentiometer', x: 300, y: 0, props: { position } }];
const POT_WIRES = [w('a', ['esp', '3V3'], ['pot', 'VCC']), w('b', ['esp', 'GND'], ['pot', 'GND']), w('c', ['esp', 'GPIO4'], ['pot', 'SIG'])];
const adc = (setup: string, read = 'analogRead(4)', position = 0.5) =>
  Number(lines(`${setup} delay(30); Serial.println(${read});`, { comps: POT(position), wires: POT_WIRES })[0]);

describe('S3 ADC: attenuation ranges (ESP-IDF docs: 0 dB 0-950 mV, 2.5 dB 0-1250, 6 dB 0-1750, 12 dB 0-3100)', () => {
  // pot at 50 percent of 3.3 V, with the 10k pot loading nothing: wiper = 1.65 V
  it('default is 12 dB: 1.65 V reads about 1.65/3.1 of full scale', () => {
    const raw = adc('');
    expect(raw).toBeGreaterThan(2150); expect(raw).toBeLessThan(2210);
  });
  it('analogSetAttenuation(ADC_6db) uses the 1750 mV range', () => {
    const raw = adc('analogSetAttenuation(ADC_6db);');
    expect(raw).toBeGreaterThan(3830); expect(raw).toBeLessThan(3890);
  });
  it('0 dB saturates at 4095 above 950 mV', () => {
    expect(adc('analogSetAttenuation(ADC_0db);')).toBe(4095);
  });
  it('analogSetPinAttenuation applies to one pin', () => {
    const raw = adc('analogSetPinAttenuation(4, ADC_2_5db);');
    expect(raw).toBe(4095); // 1.65 V is above the 1250 mV range
  });
  it('analogReadResolution(10) scales the count to 1023', () => {
    const raw = adc('analogReadResolution(10);');
    expect(raw).toBeGreaterThan(535); expect(raw).toBeLessThan(550);
  });
  it('analogReadMilliVolts returns millivolts at the pin (about 1650 for 1.65 V)', () => {
    const mv = adc('', 'analogReadMilliVolts(4)');
    expect(mv).toBeGreaterThan(1600); expect(mv).toBeLessThan(1700);
  });
  it('ESP-IDF adc1_config_channel_atten and adc1_get_raw follow the same ranges', () => {
    const raw = adc('adc1_config_width(ADC_WIDTH_BIT_12); adc1_config_channel_atten(ADC1_CHANNEL_3, ADC_ATTEN_DB_6);', 'adc1_get_raw(ADC1_CHANNEL_3)');
    expect(raw).toBeGreaterThan(3830); expect(raw).toBeLessThan(3890);
  });
});

describe('Arduino LEDC PWM', () => {
  const duty = (code: string) => { const e = engine(s3(`void setup(){ Serial.begin(115200); ${code} } void loop(){}`)); return drives(e)['esp:GPIO2']; };
  it('ledcSetup + ledcAttachPin + ledcWrite (core 2.x) drives the pin at duty / 2^bits', () => {
    const d = duty('ledcSetup(0, 5000, 8); ledcAttachPin(2, 0); ledcWrite(0, 64);');
    expect(d.mode).toBe('pwm'); expect(d.pwmDuty).toBeCloseTo(0.25, 3);
  });
  it('ledcAttach + ledcWrite by pin (core 3.x), 10-bit', () => {
    const d = duty('ledcAttach(2, 5000, 10); ledcWrite(2, 768);');
    expect(d.pwmDuty).toBeCloseTo(0.75, 3);
  });
  it('ledcWriteTone sets 50 percent duty', () => {
    const d = duty('ledcSetup(1, 2000, 8); ledcAttachPin(2, 1); ledcWriteTone(1, 440);');
    expect(d.pwmDuty).toBeCloseTo(0.5, 3);
  });
  it('ESP-IDF ledc uses the timer resolution, not a fixed 8 bits', () => {
    const d = duty(`ledc_timer_config_t t = {}; t.speed_mode = LEDC_LOW_SPEED_MODE; t.duty_resolution = LEDC_TIMER_10_BIT; t.timer_num = LEDC_TIMER_0; t.freq_hz = 5000; ledc_timer_config(&t);
      ledc_channel_config_t c = {}; c.gpio_num = 2; c.speed_mode = LEDC_LOW_SPEED_MODE; c.channel = LEDC_CHANNEL_0; c.timer_sel = LEDC_TIMER_0; c.duty = 0; ledc_channel_config(&c);
      ledc_set_duty(LEDC_LOW_SPEED_MODE, LEDC_CHANNEL_0, 256); ledc_update_duty(LEDC_LOW_SPEED_MODE, LEDC_CHANNEL_0);`);
    expect(d.pwmDuty).toBeCloseTo(0.25, 3);
  });
});

describe('unsupported calls are reported instead of silently doing nothing', () => {
  it('an unknown function raises one Sim protocol event, no matter how often it is called', () => {
    const e = engine(s3('void setup(){ Serial.begin(115200); } void loop(){ frobnicate(3); frobnicate(4); delay(10); }'), 200);
    const evs = e.getProtocolEvents().filter((x) => x.bus === 'Sim');
    expect(evs).toHaveLength(1);
    expect(evs[0].summary).toContain('frobnicate');
  });
  it('user-defined functions, casts and type constructors are not reported', () => {
    const e = engine(s3('int twice(int x){ return x*2; } void setup(){ Serial.begin(115200); Serial.println(twice(2)); Serial.println((int)3.7); Serial.println(uint8_t(300)); } void loop(){}'));
    expect(e.getProtocolEvents().filter((x) => x.bus === 'Sim')).toHaveLength(0);
  });
});
