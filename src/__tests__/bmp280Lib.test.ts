// Adafruit_BMP280 / Adafruit_BME280 library surface beyond begin/read*, plus the register-level cases the mutation run left alive.
// Expected values come from the Bosch datasheets (register maps, compensation formulas) and the Adafruit library headers.
import { describe, expect, it } from 'vitest';
import { DEMO_PROJECTS } from '../services/demoProjects';
import { normalizeTcsProject } from '../services/exportService';
import { SimulationEngine } from '../simulation/simulationEngine';
import { BOSCH_TRIM, BoschEnv, compensateH, compensateP } from '../simulation/devices/bosch';

const env = (t = 24, p = 1013.25, h = 50) => () => ({ temperatureC: t, pressureHpa: p, humidity: h });
const regs = (d: BoschEnv, r: number, n: number) => { d.write([r]); return d.read(n); };

describe('Bosch register survivors', () => {
  it('H4/H5 packing (datasheet table 16): H5 = e6<<4 | e5[7:4], H4 = e4<<4 | e5[3:0]; trim H5=50 has a non-zero low nibble', () => {
    const b = regs(new BoschEnv(0x76, 0x60, env()), 0xe4, 3); // e4, e5, e6
    expect((b[2] << 4) | (b[1] >> 4)).toBe(BOSCH_TRIM.H5);
    expect((b[0] << 4) | (b[1] & 0x0f)).toBe(BOSCH_TRIM.H4);
    expect(BOSCH_TRIM.H5 & 0x0f).not.toBe(0);
  });
  it('config register bit 1 is reserved: reads back 0 whatever is written', () => {
    const d = new BoschEnv(0x76, 0x58, env());
    d.write([0xf5, 0xff]);
    expect(regs(d, 0xf5, 1)).toEqual([0xfd]);
  });
  it('humidity clamps at 100 %RH (419430400 >> 12 = 102400 in Q22.10) at full-scale ADC', () => {
    expect(compensateH(BOSCH_TRIM, 0xffff, 128422)).toBe(102400);
    expect(compensateH(BOSCH_TRIM, 0, 128422)).toBe(0);
  });
  it('pressure is returned as uint32 like the datasheet C code: a negative intermediate wraps to 2^32 - |p|', () => {
    const p = compensateP(BOSCH_TRIM, 0xfffff, 128422);
    expect(p).toBe(4293269792);
    expect(p).toBeGreaterThan(2 ** 31);
  });
});

describe('Bosch clamp notice', () => {
  it('tells the user when a property is outside what the part can represent, once per message', () => {
    const msgs: string[] = [];
    const d = new BoschEnv(0x76, 0x58, env(200, 1013.25), () => true, (s, detail) => msgs.push(`${s} | ${detail}`));
    d.write([0xf4, 0x27 | 0x20]);
    regs(d, 0xf7, 6); regs(d, 0xf7, 6);
    expect(msgs).toHaveLength(1);
    expect(msgs[0]).toMatch(/clamped/);
    expect(msgs[0]).toMatch(/temperature 200 C -> 187\.\d+ C/);
  });
  it('stays quiet for in-range values and for humidity on a BMP280', () => {
    const msgs: string[] = [];
    const d = new BoschEnv(0x76, 0x58, env(24, 1013.25, 500), () => true, (s) => msgs.push(s));
    d.write([0xf4, 0x27 | 0x20]);
    regs(d, 0xf7, 6);
    expect(msgs).toEqual([]);
  });
  it('reports pressure and humidity clamps on a BME280', () => {
    const msgs: string[] = [];
    const d = new BoschEnv(0x76, 0x60, env(24, 5000, 300), () => true, (s, detail) => msgs.push(detail));
    d.write([0xf2, 1]); d.write([0xf4, 0x27 | 0x20]);
    expect(msgs.join()).toMatch(/pressure 5000 hPa/);
    expect(msgs.join()).toMatch(/humidity 300 %/);
  });
});

describe('library calls through a sketch', () => {
  const base = () => normalizeTcsProject(JSON.parse(JSON.stringify(DEMO_PROJECTS.find((d) => d.id === 'esp32-weather-station')!.project))).project;
  const run = (code: string, mutate?: (p: ReturnType<typeof base>) => void) => {
    const p = base();
    mutate?.(p);
    const board = p.boards[0];
    p.fileGroups[board.activeFileGroupId!] = [{ name: 'sketch.ino', content: code }] as never;
    const e = new SimulationEngine(p);
    for (let i = 0; i < 60; i++) e.step(50);
    return { out: e.getSerialLogs()[board.id] ?? '', events: e.getProtocolEvents() };
  };
  const sk = (cls: string, body: string, addr = '0x76') => `#include <Wire.h>
#include <${cls}.h>
${cls} s;
void setup() { Serial.begin(115200); Wire.begin(21, 22); bool ok = s.begin(${addr}); Serial.print("begin="); Serial.println(ok ? 1 : 0);
  if (ok) { ${body} } }
void loop() {}
`;
  const num = (out: string, k: string) => Number(new RegExp(`${k}=(-?[\\d.]+)`).exec(out)![1]);
  const asBme = (p: ReturnType<typeof base>) => { const c = p.components.find((x) => x.id === 'bmp1')!; c.kind = 'bme280' as never; c.props = { temperatureC: 22, pressureHpa: 1005, humidity: 63 }; };

  it('sensorID() returns the chip id: 0x58 BMP280, 0x60 BME280', () => {
    expect(num(run(sk('Adafruit_BMP280', 'Serial.print("ID="); Serial.println(s.sensorID());')).out, 'ID')).toBe(0x58);
    expect(num(run(sk('Adafruit_BME280', 'Serial.print("ID="); Serial.println(s.sensorID());'), asBme).out, 'ID')).toBe(0x60);
  });
  it('seaLevelForAltitude(h, p) = p / (1 - h/44330)^5.255, and round-trips with readAltitude', () => {
    const { out } = run(sk('Adafruit_BMP280', 'float sl = s.seaLevelForAltitude(100.0, 1000.0); Serial.print("SL="); Serial.println(sl); Serial.print("A="); Serial.println(s.readAltitude(sl));'), (p) => { p.components.find((c) => c.id === 'bmp1')!.props = { temperatureC: 20, pressureHpa: 1000 }; });
    expect(num(out, 'SL')).toBeCloseTo(1000 / Math.pow(1 - 100 / 44330, 5.255), 1);
    expect(num(out, 'A')).toBeCloseTo(100, 0); // the sensor sits at 1000 hPa, so at that sea level pressure it is 100 m up
  });
  it('setSampling writes ctrl_meas and config as the datasheet lays them out (BMP280: mode, temp, press, filter, standby)', () => {
    const { out } = run(sk('Adafruit_BMP280', 's.setSampling(Adafruit_BMP280::MODE_NORMAL, Adafruit_BMP280::SAMPLING_X2, Adafruit_BMP280::SAMPLING_X16, Adafruit_BMP280::FILTER_X4, Adafruit_BMP280::STANDBY_MS_500); Wire.beginTransmission(0x76); Wire.write(0xF4); Wire.endTransmission(); Wire.requestFrom(0x76, 2); Serial.print("M="); Serial.println(Wire.read()); Serial.print("C="); Serial.println(Wire.read());'));
    expect(num(out, 'M')).toBe((2 << 5) | (5 << 2) | 3);
    expect(num(out, 'C')).toBe((4 << 5) | (2 << 2));
  });
  it('setSampling on a BME280 also sets humidity oversampling (ctrl_hum) and the readings stay right', () => {
    const { out } = run(sk('Adafruit_BME280', 's.setSampling(Adafruit_BME280::MODE_NORMAL, Adafruit_BME280::SAMPLING_X1, Adafruit_BME280::SAMPLING_X1, Adafruit_BME280::SAMPLING_X4, Adafruit_BME280::FILTER_OFF, Adafruit_BME280::STANDBY_MS_1000); Wire.beginTransmission(0x76); Wire.write(0xF2); Wire.endTransmission(); Wire.requestFrom(0x76, 1); Serial.print("HC="); Serial.println(Wire.read()); Serial.print("T="); Serial.println(s.readTemperature()); Serial.print("H="); Serial.println(s.readHumidity());'), asBme);
    expect(num(out, 'HC')).toBe(3);
    expect(num(out, 'T')).toBeCloseTo(22, 1);
    expect(num(out, 'H')).toBeCloseTo(63, 0);
  });
  it('BME280 six-argument setSampling: filter and standby land in config (0xF5) at the right argument positions', () => {
    const { out } = run(sk('Adafruit_BME280', 's.setSampling(Adafruit_BME280::MODE_NORMAL, Adafruit_BME280::SAMPLING_X1, Adafruit_BME280::SAMPLING_X1, Adafruit_BME280::SAMPLING_X1, Adafruit_BME280::FILTER_X4, Adafruit_BME280::STANDBY_MS_500); Wire.beginTransmission(0x76); Wire.write(0xF4); Wire.endTransmission(); Wire.requestFrom(0x76, 2); Serial.print("M="); Serial.println(Wire.read()); Serial.print("C="); Serial.println(Wire.read());'), asBme);
    expect(num(out, 'C')).toBe((4 << 5) | (2 << 2)); // standby 500 ms = 4, filter x4 = 2
    expect(num(out, 'M')).toBe((1 << 5) | (1 << 2) | 3);
  });
  it('takeForcedMeasurement is what starts the conversion: after a reset (data registers 0x80000, sleep mode) T reads NaN until it is called', () => {
    const { out } = run(sk('Adafruit_BMP280', 'Wire.beginTransmission(0x76); Wire.write(0xE0); Wire.write(0xB6); Wire.endTransmission(); Wire.beginTransmission(0x76); Wire.write(0xF4); Wire.write(0x24); Wire.endTransmission(); Serial.print("T0="); Serial.println(s.readTemperature()); Serial.print("R="); Serial.println(s.takeForcedMeasurement()); Serial.print("T1="); Serial.println(s.readTemperature());'), (p) => { p.components.find((c) => c.id === 'bmp1')!.props = { temperatureC: 27, pressureHpa: 1000 }; });
    expect(out).toMatch(/T0=nan/i);
    expect(num(out, 'R')).toBe(1);
    expect(num(out, 'T1')).toBeCloseTo(27, 1);
  });
  it('readPressure is NaN when pressure oversampling is skipped (SAMPLING_NONE), temperature still reads', () => {
    const { out } = run(sk('Adafruit_BMP280', 's.setSampling(Adafruit_BMP280::MODE_NORMAL, Adafruit_BMP280::SAMPLING_X2, Adafruit_BMP280::SAMPLING_NONE, Adafruit_BMP280::FILTER_OFF); Serial.print("P="); Serial.println(s.readPressure()); Serial.print("T="); Serial.println(s.readTemperature());'), (p) => { p.components.find((c) => c.id === 'bmp1')!.props = { temperatureC: 21, pressureHpa: 1000 }; });
    expect(out).toMatch(/P=nan/i);
    expect(num(out, 'T')).toBeCloseTo(21, 1);
  });
  it('forced mode: sleep, takeForcedMeasurement() converts once and the reading is right; the part returns to sleep', () => {
    const { out } = run(sk('Adafruit_BMP280', 's.setSampling(Adafruit_BMP280::MODE_FORCED, Adafruit_BMP280::SAMPLING_X1, Adafruit_BMP280::SAMPLING_X1, Adafruit_BMP280::FILTER_OFF); Serial.print("R="); Serial.println(s.takeForcedMeasurement()); Serial.print("T="); Serial.println(s.readTemperature()); Serial.print("P="); Serial.println(s.readPressure()); Wire.beginTransmission(0x76); Wire.write(0xF4); Wire.endTransmission(); Wire.requestFrom(0x76, 1); Serial.print("M="); Serial.println(Wire.read());'), (p) => { p.components.find((c) => c.id === 'bmp1')!.props = { temperatureC: 18.5, pressureHpa: 990 }; });
    expect(num(out, 'R')).toBe(1);
    expect(num(out, 'T')).toBeCloseTo(18.5, 1);
    expect(num(out, 'P')).toBeCloseTo(99000, -1);
    expect(num(out, 'M') & 3).toBe(0);
  });
  it('a property outside the part range shows a loud notice in the protocol log (200 C reads the clamped value)', () => {
    const { out, events } = run(sk('Adafruit_BMP280', 'Serial.print("T="); Serial.println(s.readTemperature());'), (p) => { p.components.find((c) => c.id === 'bmp1')!.props = { temperatureC: 200 }; });
    expect(num(out, 'T')).toBeLessThan(190);
    const ev = events.find((e) => /clamped/.test(e.summary));
    expect(ev?.bus).toBe('Sim'); // the same bus the interpreter uses for its other not-simulated / adjusted notices
    expect(ev?.detail).toMatch(/temperature 200 C/);
  });
  it('two sensors on one bus (0x76 and 0x77) answer independently', () => {
    const { out } = run(`#include <Wire.h>
#include <Adafruit_BMP280.h>
Adafruit_BMP280 a; Adafruit_BMP280 b;
void setup() { Serial.begin(115200); Wire.begin(21, 22); Serial.print("a="); Serial.println(a.begin(0x76)); Serial.print("b="); Serial.println(b.begin(0x77));
  Serial.print("TA="); Serial.println(a.readTemperature()); Serial.print("TB="); Serial.println(b.readTemperature()); }
void loop() {}
`, (p) => {
      p.components.find((c) => c.id === 'bmp1')!.props = { temperatureC: 20, pressureHpa: 1000 };
      p.components.push({ id: 'bmp2', kind: 'bmp280', x: 360, y: 200, label: 'BMP280 #2', props: { temperatureC: 35, pressureHpa: 950, i2cAddress: 0x77 } } as never);
      for (const [n, from, pin, color, type] of [['a', '3V3', 'VCC', '#ef4444', 'power'], ['b', 'GND2', 'GND', '#334155', 'ground'], ['c', 'GPIO21', 'SDA', '#eab308', 'i2c'], ['d', 'GPIO22', 'SCL', '#f59e0b', 'i2c']] as const) {
        p.wires.push({ id: `wb${n}`, from: { nodeId: 'esp-wx', pinId: from }, to: { nodeId: 'bmp2', pinId: pin }, color, signalType: type } as never);
      }
    });
    expect(num(out, 'a')).toBe(1);
    expect(num(out, 'b')).toBe(1);
    expect(num(out, 'TA')).toBeCloseTo(20, 1);
    expect(num(out, 'TB')).toBeCloseTo(35, 1);
  });
});
