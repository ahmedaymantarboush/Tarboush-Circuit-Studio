/**
 * Bosch BMP280 / BME280 I2C sensor (datasheets BST-BMP280-DS001-26 section 3.11.3 and 4, BST-BME280-DS001-23 section 4.2.3 and 5).
 * Real register map, and the datasheet's 32/64-bit integer compensation formulas. The raw ADC words in the data registers are found by
 * inverting those formulas for the part's temperatureC / pressureHpa / humidity props, so a sketch (or library) that applies the datasheet
 * formulas to the registers reads the set values back.
 *
 * Not from the datasheets: the per-device trim values below. The datasheets define the trim registers but give no values (each chip is
 * trimmed individually), so these are representative constants, not a particular chip's.
 */
import type { I2cDevice } from './i2c';

export interface BoschCal {
  T1: number; T2: number; T3: number;
  P1: number; P2: number; P3: number; P4: number; P5: number; P6: number; P7: number; P8: number; P9: number;
  H1: number; H2: number; H3: number; H4: number; H5: number; H6: number;
}

export const BOSCH_TRIM: BoschCal = {
  T1: 27504, T2: 26435, T3: -1000,
  P1: 36477, P2: -10685, P3: 3024, P4: 2855, P5: 140, P6: -7, P7: 15500, P8: -14600, P9: 6000,
  H1: 75, H2: 362, H3: 0, H4: 312, H5: 50, H6: 30,
};

const B = (n: number) => BigInt(n);

/** Datasheet bmp280_compensate_T_int32: returns [temperature in 0.01 degC, t_fine]. */
export function compensateT(c: BoschCal, adcT: number): { t: number; tFine: number } {
  const T1 = B(c.T1), T2 = B(c.T2), T3 = B(c.T3), a = B(adcT);
  const var1 = (((a >> 3n) - (T1 << 1n)) * T2) >> 11n;
  const d = (a >> 4n) - T1;
  const var2 = (((d * d) >> 12n) * T3) >> 14n;
  const tFine = var1 + var2;
  return { t: Number((tFine * 5n + 128n) >> 8n), tFine: Number(tFine) };
}

/** Datasheet bmp280_compensate_P_int64: pressure in Pa, Q24.8. */
export function compensateP(c: BoschCal, adcP: number, tFine: number): number {
  let var1 = B(tFine) - 128000n;
  let var2 = var1 * var1 * B(c.P6);
  var2 += (var1 * B(c.P5)) << 17n;
  var2 += B(c.P4) << 35n;
  var1 = ((var1 * var1 * B(c.P3)) >> 8n) + ((var1 * B(c.P2)) << 12n);
  var1 = (((1n << 47n) + var1) * B(c.P1)) >> 33n;
  if (var1 === 0n) return 0;
  let p = 1048576n - B(adcP);
  p = (((p << 31n) - var2) * 3125n) / var1; // C integer division truncates toward zero, as BigInt does
  var1 = (B(c.P9) * (p >> 13n) * (p >> 13n)) >> 25n;
  var2 = (B(c.P8) * p) >> 19n;
  p = ((p + var1 + var2) >> 8n) + (B(c.P7) << 4n);
  return Number(BigInt.asUintN(32, p));
}

/** Datasheet bme280_compensate_H_int32: humidity in %RH, Q22.10. */
export function compensateH(c: BoschCal, adcH: number, tFine: number): number {
  let v = B(tFine) - 76800n;
  v = ((((B(adcH) << 14n) - (B(c.H4) << 20n) - B(c.H5) * v) + 16384n) >> 15n) *
    (((((((v * B(c.H6)) >> 10n) * (((v * B(c.H3)) >> 11n) + 32768n)) >> 10n) + 2097152n) * B(c.H2) + 8192n) >> 14n);
  v -= (((((v >> 15n) * (v >> 15n)) >> 7n) * B(c.H1)) >> 4n);
  v = v < 0n ? 0n : v;
  v = v > 419430400n ? 419430400n : v;
  return Number(BigInt.asUintN(32, v >> 12n));
}

/** Smallest adc in [lo, hi] whose f(adc) >= target, for non-decreasing f; then the closer of that and its predecessor. */
function bisect(f: (adc: number) => number, lo: number, hi: number, target: number, decreasing = false): number {
  const g = decreasing ? (x: number) => -f(x) : f;
  const goal = decreasing ? -target : target;
  let a = lo, b = hi;
  while (a < b) {
    const m = (a + b) >> 1;
    if (g(m) >= goal) b = m; else a = m + 1;
  }
  if (a > lo && Math.abs(g(a - 1) - goal) < Math.abs(g(a) - goal)) return a - 1;
  return a;
}

/** Raw ADC words for an environment, from inverting the datasheet compensation. Humidity is 16 bit, temperature and pressure 20 bit. */
export function rawFromEnvironment(c: BoschCal, tempC: number, pressureHpa: number, humidityRh: number): { adcT: number; adcP: number; adcH: number } {
  const adcT = bisect((a) => compensateT(c, a).t, 0, 0xfffff, Math.round(tempC * 100));
  const { tFine } = compensateT(c, adcT);
  const adcP = bisect((a) => compensateP(c, a, tFine), 0, 0xfffff, Math.round(pressureHpa * 100 * 256), true);
  const adcH = bisect((a) => compensateH(c, a, tFine), 0, 0xffff, Math.round(humidityRh * 1024));
  return { adcT, adcP, adcH };
}

export interface BoschSource { temperatureC: number; pressureHpa: number; humidity: number }

export class BoschEnv implements I2cDevice {
  readonly label: string;
  private regs = new Uint8Array(256);
  private ptr = 0;
  private osrsH = 0;

  /** chipId 0x58 = BMP280 (no humidity), 0x60 = BME280. */
  private lastNotice = '';

  /** `notice` is told, once per distinct message, when a set property is outside what the part can represent and the register holds the clamped value. */
  constructor(public address: number, readonly chipId: 0x58 | 0x60, private source: () => BoschSource, private supply: () => boolean = () => true, private notice: (summary: string, detail: string) => void = () => {}) {
    this.label = chipId === 0x60 ? 'BME280' : 'BMP280';
    this.reset();
  }

  powered() { return this.supply(); }

  private reset() {
    this.regs.fill(0);
    this.regs[0xd0] = this.chipId;
    const c = BOSCH_TRIM;
    const w16 = (r: number, v: number) => { this.regs[r] = v & 0xff; this.regs[r + 1] = (v >> 8) & 0xff; };
    w16(0x88, c.T1); w16(0x8a, c.T2); w16(0x8c, c.T3);
    w16(0x8e, c.P1); w16(0x90, c.P2); w16(0x92, c.P3); w16(0x94, c.P4); w16(0x96, c.P5); w16(0x98, c.P6); w16(0x9a, c.P7); w16(0x9c, c.P8); w16(0x9e, c.P9);
    if (this.chipId === 0x60) {
      this.regs[0xa1] = c.H1;
      w16(0xe1, c.H2);
      this.regs[0xe3] = c.H3;
      this.regs[0xe4] = (c.H4 >> 4) & 0xff;
      this.regs[0xe5] = (c.H4 & 0x0f) | ((c.H5 & 0x0f) << 4);
      this.regs[0xe6] = (c.H5 >> 4) & 0xff;
      this.regs[0xe7] = c.H6 & 0xff;
    }
    // Reset values: skipped measurements read 0x80000 (T, P) and 0x8000 (H).
    this.regs[0xf7] = 0x80; this.regs[0xfa] = 0x80; this.regs[0xfd] = 0x80;
    this.osrsH = 0;
  }

  /** Compare what the registers will hold (datasheet compensation of the raw words) with the requested property; tell the user when it was clamped. */
  private checkRange(s: BoschSource, adcT: number, adcP: number, adcH: number) {
    const { t, tFine } = compensateT(BOSCH_TRIM, adcT);
    const clamped: string[] = [];
    if (Math.abs(t / 100 - s.temperatureC) > 0.05) clamped.push(`temperature ${s.temperatureC} C -> ${(t / 100).toFixed(2)} C`);
    const hPa = compensateP(BOSCH_TRIM, adcP, tFine) / 256 / 100;
    if (Math.abs(hPa - s.pressureHpa) > 0.1) clamped.push(`pressure ${s.pressureHpa} hPa -> ${hPa.toFixed(2)} hPa`);
    if (this.chipId === 0x60) {
      const rh = compensateH(BOSCH_TRIM, adcH, tFine) / 1024;
      if (Math.abs(rh - s.humidity) > 0.5) clamped.push(`humidity ${s.humidity} % -> ${rh.toFixed(2)} %`);
    }
    const msg = clamped.join('; ');
    if (msg && msg !== this.lastNotice) this.notice(`${this.label} property out of range, clamped`, `${msg}. The ADC word saturates; the sketch reads the clamped value.`);
    this.lastNotice = msg;
  }

  private measure() {
    const s = this.source();
    const { adcT, adcP, adcH } = rawFromEnvironment(BOSCH_TRIM, s.temperatureC, s.pressureHpa, s.humidity);
    this.checkRange(s, adcT, adcP, adcH);
    const meas = this.regs[0xf4];
    const osrsT = (meas >> 5) & 7, osrsP = (meas >> 2) & 7;
    const put20 = (r: number, v: number, on: boolean) => {
      const x = on ? v : 0x80000;
      this.regs[r] = (x >> 12) & 0xff; this.regs[r + 1] = (x >> 4) & 0xff; this.regs[r + 2] = (x & 0x0f) << 4;
    };
    put20(0xf7, adcP, osrsP !== 0);
    put20(0xfa, adcT, osrsT !== 0);
    const h = this.chipId === 0x60 && this.osrsH !== 0 ? adcH : 0x8000;
    this.regs[0xfd] = (h >> 8) & 0xff; this.regs[0xfe] = h & 0xff;
  }

  write(bytes: number[]) {
    if (!bytes.length) return;
    this.ptr = bytes[0];
    for (const b of bytes.slice(1)) {
      const r = this.ptr;
      if (r === 0xe0) { if (b === 0xb6) this.reset(); }
      else if (r === 0xf2 && this.chipId === 0x60) this.regs[r] = b & 0x07; // takes effect after the next ctrl_meas write
      else if (r === 0xf4) {
        this.regs[r] = b;
        if (this.chipId === 0x60) this.osrsH = this.regs[0xf2] & 7;
        const mode = b & 3;
        if (mode !== 0) {
          this.measure();
          if (mode !== 3) this.regs[r] = b & ~3; // forced: one conversion, then back to sleep
        }
      } else if (r === 0xf5) this.regs[r] = b & 0xfd; // bit 1 reserved
      this.ptr = (this.ptr + 1) & 0xff;
    }
  }

  read(count: number): number[] {
    if ((this.regs[0xf4] & 3) === 3) this.measure(); // normal mode keeps converting
    const out: number[] = [];
    for (let i = 0; i < count; i++) { out.push(this.regs[this.ptr]); this.ptr = (this.ptr + 1) & 0xff; }
    return out;
  }
}
