/** I2C slave models. Register maps and reset values follow the manufacturer datasheets. */
export interface I2cDevice {
  readonly address: number; // may be a getter (the MCP23017 reads its A0 to A2 pins)
  readonly label: string;
  /** Supply present? An unpowered device never ACKs. */
  powered(): boolean;
  write(bytes: number[]): void;
  read(count: number): number[];
  tick?(dtMs: number): void;
  /** I2C general call (address 0): the second byte of the call. Only devices that answer general calls define it. */
  generalCall?(byte: number): void;
  /** Further 7 bit addresses the device answers now (the PCA9685 LED All Call and sub call addresses). Every powered device that lists an address takes a write to it. */
  extraAddresses?(): number[];
}

export interface SensorSource {
  accelG: [number, number, number];
  gyroDps: [number, number, number];
  temperatureC: number;
}

const mulberry32 = (seed: number) => () => {
  seed = (seed + 0x6d2b79f5) | 0;
  let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
};
const clamp16 = (v: number) => Math.max(-32768, Math.min(32767, Math.round(v)));
const hi = (v: number) => (v >> 8) & 0xff;
const lo = (v: number) => v & 0xff;

// ───────────────────────────── MPU-6050 (InvenSense RM-MPU-6000A) ─────────────────────────────
/** DLPF_CFG bandwidth in Hz (Register Map rev 4.2, section 4.3 table): index = DLPF_CFG; 7 is reserved and treated like 0. */
const MPU_ACCEL_BW_HZ = [260, 184, 94, 44, 21, 10, 5, 260];
const MPU_GYRO_BW_HZ = [256, 188, 98, 42, 20, 10, 5, 256];
/** Rate noise spectral density 0.005 dps/rtHz and accel power spectral density 400 ug/rtHz (Product Specification rev 3.4, sections 6.1 and 6.2, at 10 Hz, FS_SEL/AFS_SEL 0). */
const MPU_GYRO_ND_DPS = 0.005;
const MPU_ACCEL_ND_G = 400e-6;
/** RMS noise for a DLPF_CFG: density x sqrt(bandwidth). An approximation: the noise-equivalent bandwidth is taken equal to the listed bandwidth. */
export const mpu6050NoiseSigma = (dlpfCfg: number) => ({
  gyroDps: MPU_GYRO_ND_DPS * Math.sqrt(MPU_GYRO_BW_HZ[dlpfCfg & 7]),
  accelG: MPU_ACCEL_ND_G * Math.sqrt(MPU_ACCEL_BW_HZ[dlpfCfg & 7]),
});
export class Mpu6050 implements I2cDevice {
  readonly label = 'MPU-6050';
  private regs = new Uint8Array(128);
  private ptr = 0;
  /** Milliseconds since the last sample tick, for the data-ready interrupt. */
  private sampleAccMs = 0;
  private rng: () => number;

  private gauss() {
    const u = Math.max(this.rng(), 1e-12);
    return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * this.rng());
  }

  constructor(
    public address: number,
    private source: () => SensorSource,
    private supply: () => boolean = () => true,
    /** Opt-in sensor noise (default off): seeded, so a run is repeatable. */
    private noise: () => boolean = () => false,
  ) {
    this.rng = mulberry32(0x6050 + address);
    this.reset();
  }

  powered() { return this.supply(); }

  private reset() {
    this.regs.fill(0);
    this.regs[0x6b] = 0x40; // PWR_MGMT_1: SLEEP=1 after reset
    this.regs[0x75] = 0x68; // WHO_AM_I
    this.sampleAccMs = 0;
  }

  write(bytes: number[]) {
    if (!bytes.length) return;
    this.ptr = bytes[0] & 0x7f;
    for (const b of bytes.slice(1)) {
      if (this.ptr === 0x6b && b & 0x80) {
        this.reset(); // DEVICE_RESET
      } else if (this.ptr < 0x3a || (this.ptr > 0x48 && this.ptr !== 0x75)) { // INT_STATUS (0x3A), the sensor registers (0x3B-0x48) and WHO_AM_I (0x75) are read-only
        this.regs[this.ptr] = b;
      }
      this.ptr = (this.ptr + 1) & 0x7f;
    }
  }

  private refresh() {
    const sleeping = (this.regs[0x6b] & 0x40) !== 0;
    const afsLsbPerG = [16384, 8192, 4096, 2048][(this.regs[0x1c] >> 3) & 3];
    const gyroLsbPerDps = [131, 65.5, 32.8, 16.4][(this.regs[0x1b] >> 3) & 3];
    const src = this.source();
    let accelG = src.accelG, gyroDps = src.gyroDps; // never written back: the callback may return a retained object
    if (!sleeping && this.noise()) {
      const sg = mpu6050NoiseSigma(this.regs[0x1a] & 7);
      accelG = accelG.map((g) => g + this.gauss() * sg.accelG) as [number, number, number];
      gyroDps = gyroDps.map((d) => d + this.gauss() * sg.gyroDps) as [number, number, number];
    }
    const s = { accelG, gyroDps, temperatureC: src.temperatureC };
    const vals = sleeping
      ? [0, 0, 0, 0, 0, 0, 0]
      : [
          ...s.accelG.map((g) => clamp16(g * afsLsbPerG)),
          clamp16((s.temperatureC - 36.53) * 340),
          ...s.gyroDps.map((d) => clamp16(d * gyroLsbPerDps)),
        ];
    // ACCEL_XOUT_H(0x3B)… ACCEL_ZOUT, TEMP_OUT, GYRO_XOUT… GYRO_ZOUT (big-endian)
    vals.forEach((v, i) => {
      this.regs[0x3b + i * 2] = hi(v);
      this.regs[0x3c + i * 2] = lo(v);
    });
  }

  read(count: number): number[] {
    this.refresh();
    const out: number[] = [];
    let readsStatus = false;
    for (let i = 0; i < count; i++) {
      if (this.ptr === 0x3a) readsStatus = true;
      out.push(this.regs[this.ptr]);
      this.ptr = (this.ptr + 1) & 0x7f;
    }
    // Register Map 4.14 / 4.16: the status bit clears when INT_STATUS is read, or on any read when INT_RD_CLEAR (INT_PIN_CFG bit 4) is 1.
    if (readsStatus || (this.regs[0x37] & 0x10) !== 0) this.regs[0x3a] = 0;
    return out;
  }

  /** Data-ready interrupt (Register Map 4.2, 4.15, 4.16): once per sample period = (1 + SMPLRT_DIV) / gyro output rate (8 kHz with the DLPF off, DLPF_CFG 0 or 7, else 1 kHz). */
  tick(dtMs: number) {
    const enabled = (this.regs[0x38] & 0x01) !== 0 && (this.regs[0x6b] & 0x40) === 0 && this.supply();
    if (!enabled) { this.sampleAccMs = 0; return; }
    if (!Number.isFinite(dtMs) || dtMs <= 0) return;
    const dlpf = this.regs[0x1a] & 7;
    const rateHz = dlpf === 0 || dlpf === 7 ? 8000 : 1000;
    const periodMs = ((1 + this.regs[0x19]) * 1000) / rateHz;
    this.sampleAccMs += Math.min(dtMs, 1e9);
    if (this.sampleAccMs >= periodMs) {
      this.regs[0x3a] |= 0x01;
      this.sampleAccMs %= periodMs;
    }
  }

  /** INT_STATUS as the pin logic sees it (no read side effect). */
  intStatusBits() { return this.regs[0x3a]; }

  /**
   * Level the INT pin drives. Not driven ('released') while the chip is unpowered, or until an interrupt source is enabled in INT_ENABLE (a judgment call so a floating INT of a saved
   * project stays floating until a sketch configures it; the real pin drives its idle level from power-up). INT_LEVEL (bit 7) picks active low, INT_OPEN (bit 6) open drain (pulls low only,
   * released otherwise), LATCH_INT_EN (bit 5) holds the level until cleared. Unlatched, the sheet's 50 us pulse is far shorter than a solver frame, so the pin stays at its idle level.
   */
  intPin(): 'high' | 'low' | 'released' {
    if (!this.supply() || (this.regs[0x38] & 0x01) === 0) return 'released';
    const cfg = this.regs[0x37];
    const activeLow = (cfg & 0x80) !== 0;
    const asserted = (cfg & 0x20) !== 0 && (this.regs[0x3a] & 0x01) !== 0;
    const level: 'high' | 'low' = asserted === activeLow ? 'low' : 'high';
    return (cfg & 0x40) !== 0 && level === 'high' ? 'released' : level;
  }
}

// ───────────────────────────── DS3231 (Maxim/ADI) ─────────────────────────────
const toBcd = (n: number) => ((Math.floor(n / 10) & 0xf) << 4) | (n % 10);
const fromBcd = (b: number) => ((b >> 4) & 0xf) * 10 + (b & 0xf);

export class Ds3231 implements I2cDevice {
  readonly address = 0x68;
  readonly label = 'DS3231';
  private regs = new Uint8Array(0x13);
  private ptr = 0;
  private time: Date;
  private subMs = 0;
  /** The day-of-week register (1-7): user-defined numbering, it only counts up at midnight (datasheet page 11). Starts as Sunday = 1. */
  private dow: number;

  constructor(startTime: Date, private temperatureC: () => number, private supply: () => boolean = () => true) {
    this.time = new Date(startTime);
    this.dow = this.time.getUTCDay() + 1;
    this.regs[0x0e] = 0x1c; // control: INTCN=1, RS2=RS1=1
    this.regs[0x0f] = 0x88; // status: OSF=1 until the time is set, EN32kHz=1
    this.sync();
  }

  powered() { return this.supply(); }

  /** Longest single step the clock follows (about 100 years of seconds): a bigger or non-finite dtMs must not hang the simulator or push the Date out of range. */
  private static readonly MAX_STEP_S = 3.2e9;
  /** Days of one alarm scan: every alarm repeats within a year (date alarms at most 31 days apart in the months that have the date, day-of-week alarms 7), so more days can only cost time. */
  static readonly ALARM_SCAN_DAYS = 366;

  tick(dtMs: number) {
    if (!Number.isFinite(dtMs) || dtMs <= 0) return; // NaN, Infinity and negative steps are ignored
    this.subMs += dtMs;
    const whole = Math.min(Math.floor(this.subMs / 1000), Ds3231.MAX_STEP_S);
    this.subMs = this.subMs % 1000;
    if (whole > 0) {
      const from = Math.floor(this.time.getTime() / 1000);
      const dowFrom = this.dow;
      this.time = new Date((from + whole) * 1000);
      this.dow = (((dowFrom - 1 + Math.floor((from + whole) / 86400) - Math.floor(from / 86400)) % 7) + 7) % 7 + 1;
      this.sync();
      // Alarms are tested on every once-per-second update, so a match anywhere inside the step sets the flag. This is worked out arithmetically (no walk per second).
      if (this.alarmMatchesIn(0x07, true, from, from + whole, dowFrom)) this.regs[0x0f] |= 0x01; // A1F
      if (this.alarmMatchesIn(0x0b, false, from, from + whole, dowFrom)) this.regs[0x0f] |= 0x02; // A2F
    }
  }

  /**
   * DS3231 datasheet, alarm registers: A1 07h-0Ah (seconds, minutes, hours, day/date), A2 0Bh-0Dh (minutes, hours, day/date; matches at seconds 00). A set bit 7 (AxMy) ignores that field.
   * Is there a second in (fromS, toS] (Unix seconds) at which the alarm matches? Days are scanned for at most 366 of them: every alarm repeats within a year, so a longer step
   * cannot contain a match that the first 366 days do not.
   */
  private alarmMatchesIn(base: number, hasSeconds: boolean, fromS: number, toS: number, dowFrom: number): boolean {
    const r = this.regs;
    const range = (n: number, ok: (v: number) => boolean) => Array.from({ length: n }, (_, v) => v).filter(ok);
    let i = base;
    const secs = hasSeconds ? (() => { const g = r[i++]; return range(60, (v) => (g & 0x80) !== 0 || fromBcd(g & 0x7f) === v); })() : [0];
    const mg = r[i++];
    const mins = range(60, (v) => (mg & 0x80) !== 0 || fromBcd(mg & 0x7f) === v);
    // hours: bit 6 = 12 hour mode (bit 5 = PM, bits 4:0 the hour 1-12), else 24 hour mode (bits 5:0)
    const hg = r[i++];
    const hours = range(24, (v) => (hg & 0x80) !== 0 || (hg & 0x40 ? (fromBcd(hg & 0x1f) % 12) + (hg & 0x20 ? 12 : 0) : fromBcd(hg & 0x3f)) === v);
    const dd = r[i];
    if (!secs.length || !mins.length || !hours.length) return false;
    const firstDay = Math.floor((fromS + 1) / 86400);
    const lastDay = Math.min(Math.floor(toS / 86400), firstDay + Ds3231.ALARM_SCAN_DAYS - 1);
    for (let day = firstDay; day <= lastDay; day++) {
      const d = new Date(day * 86400000);
      // day/date: bit 6 = DY/DT, 1 = day of week (1-7, the clock's own day register), 0 = date of month
      if (!(dd & 0x80) && (dd & 0x40 ? (dd & 0x0f) !== ((dowFrom - 1 + day - Math.floor(fromS / 86400)) % 7 + 7) % 7 + 1 : fromBcd(dd & 0x3f) !== d.getUTCDate())) continue;
      for (const h of hours) for (const m of mins) for (const sec of secs) {
        const t = day * 86400 + h * 3600 + m * 60 + sec;
        if (t > fromS && t <= toS) return true;
      }
    }
    return false;
  }

  private sync() {
    const t = this.time;
    this.regs[0] = toBcd(t.getUTCSeconds());
    this.regs[1] = toBcd(t.getUTCMinutes());
    this.regs[2] = toBcd(t.getUTCHours()); // 24-hour mode (bit 6 = 0)
    this.regs[3] = this.dow; // 1..7, user-defined numbering
    this.regs[4] = toBcd(t.getUTCDate());
    this.regs[5] = toBcd(t.getUTCMonth() + 1) | (t.getUTCFullYear() >= 2100 ? 0x80 : 0);
    this.regs[6] = toBcd(t.getUTCFullYear() % 100);
    const temp = Math.round(this.temperatureC() * 4) / 4;
    const whole = Math.trunc(temp);
    this.regs[0x11] = whole & 0xff;
    this.regs[0x12] = ((Math.round((temp - whole) * 4) & 3) << 6) & 0xc0;
  }

  write(bytes: number[]) {
    if (!bytes.length) return;
    this.ptr = bytes[0] & 0x1f;
    let timeWritten = false;
    for (const b of bytes.slice(1)) {
      const r = this.ptr % 0x13;
      if (r === 0x0f) {
        // OSF / A1F / A2F can only be cleared; EN32kHz is writable; BSY is read-only.
        this.regs[r] = (this.regs[r] & b & 0x83) | (b & 0x08) | (this.regs[r] & 0x04);
      } else if (r <= 0x0e || r === 0x10) {
        this.regs[r] = b;
      }
      if (r === 3 && b >= 1 && b <= 7) this.dow = b; // illogical values (0, 8-255) are ignored: the sheet calls that undefined
      if (r <= 6) timeWritten = true;
      this.ptr = (this.ptr + 1) % 0x13;
    }
    if (timeWritten) {
      const r = this.regs;
      const year = (r[5] & 0x80 ? 2100 : 2000) + fromBcd(r[6]);
      this.time = new Date(Date.UTC(year, fromBcd(r[5] & 0x1f) - 1, fromBcd(r[4] & 0x3f), fromBcd(r[2] & 0x3f), fromBcd(r[1] & 0x7f), fromBcd(r[0] & 0x7f)));
      this.subMs = 0;
      this.regs[0x0f] &= ~0x80; // writing the time clears OSF
    }
  }

  read(count: number): number[] {
    this.sync();
    const out: number[] = [];
    for (let i = 0; i < count; i++) {
      out.push(this.regs[this.ptr % 0x13]);
      this.ptr = (this.ptr + 1) % 0x13;
    }
    return out;
  }
}

// ───────────────────────────── AT24C32 EEPROM (ZS-042 module) ─────────────────────────────
/**
 * AT24C32 32 Kbit (4096x8) I2C EEPROM, per Atmel/Microchip datasheet:
 * 2-byte word address (12 bits used), 32-byte pages with in-page wrap on write,
 * ~5 ms write cycle after a data write (device NACKs while it runs),
 * current-address / random / sequential reads with auto-increment.
 */
export class At24c32 implements I2cDevice {
  readonly label = 'AT24C32';
  private mem = new Uint8Array(4096);
  private addr = 0;
  private writeCycleLeftMs = 0;

  constructor(public address = 0x57, private supply: () => boolean = () => true) {}

  /** NACK while unpowered or mid write-cycle (tWR). */
  powered() { return this.supply() && this.writeCycleLeftMs <= 0; }

  tick(dtMs: number) {
    this.writeCycleLeftMs = Math.max(0, this.writeCycleLeftMs - dtMs);
  }

  write(bytes: number[]) {
    if (bytes.length < 2) return; // need at least the 2-byte word address
    this.addr = ((bytes[0] & 0x0f) << 8) | bytes[1];
    const data = bytes.slice(2);
    if (data.length === 0) return; // dummy write: sets the address for a random read
    for (const b of data) {
      // lower 5 bits wrap inside the 32-byte page; upper bits hold
      this.mem[(this.addr & 0xfe0) | (this.addr & 0x1f)] = b;
      this.addr = (this.addr & 0xfe0) | ((this.addr + 1) & 0x1f);
    }
    this.writeCycleLeftMs = 5; // tWR typ (datasheet: 5 ms, 10 ms max)
  }

  read(count: number): number[] {
    const out: number[] = [];
    for (let i = 0; i < count; i++) {
      out.push(this.mem[this.addr]);
      this.addr = (this.addr + 1) & 0xfff; // sequential read rolls over the whole array
    }
    return out;
  }
}

// ───────────────────────────── AT24C256 (Atmel doc 0670T-SEEPR-3/07, AT24C128/256) ─────────────────────────────
export const AT24C256_BYTES = 32768;
export const AT24C256_PAGE = 64;
/** tWR (Table 4): 20 or 5 ms in the 1.8 V column, 10 or 5 ms in the 2.5 V and 5.0 V columns; the 5 ms value applies only to parts with the process letter B and is not modelled. The sheet has no column between 1.8 and 2.5 V, so a supply below 2.5 V takes the 1.8 V column (the longer time). */
export const at24c256WriteMs = (volts: number) => (volts >= 2.5 ? 10 : 20);
const AT24C256_MAX_READ = 2 * AT24C256_BYTES; // one read longer than two full passes of the array is cut here: no firmware asks for it and the loop stays bounded
/**
 * AT24C256 serial EEPROM: 32768 bytes in 512 pages of 64, 15 bit word address (two address bytes, high byte first, bit 7 of it a don't care),
 * byte and page write with the address rolling inside the page, a write cycle during which the part does not answer, current address,
 * random and sequential reads that roll over the whole array. Details and UNVERIFIED items in docs/validation/at24c256.md.
 */
export class At24c256 implements I2cDevice {
  readonly label = 'AT24C256';
  private mem = new Uint8Array(AT24C256_BYTES).fill(0xff);
  private ptr = 0;
  private busyMs = 0;
  private wasPowered: boolean | null = null;
  /** address: fixed, or read live (0x50 | A1 << 1 | A0 from the pins); wp(): WP at VCC, which inhibits every write to the memory (sheet, Data Security). */
  constructor(private addr: number | (() => number), private supply: () => boolean, private volts: () => number = () => 5, private wp: () => boolean = () => false) {}
  get address() { return typeof this.addr === 'function' ? this.addr() : this.addr; }
  powered() {
    const up = this.supply();
    if (!up && this.wasPowered) { this.ptr = 0; this.busyMs = 0; } // the memory is non volatile; the address counter is kept only while power is maintained, and a write cycle cut by the loss is taken as finished (UNVERIFIED)
    this.wasPowered = up;
    return up && this.busyMs <= 0; // no answer during the write cycle: acknowledge polling sees a NACK until it ends
  }
  tick(dtMs: number) {
    this.powered(); // the supply is sampled on every tick
    if (this.busyMs > 0 && dtMs > 0) this.busyMs -= dtMs; // NaN, negative and zero steps change nothing; an infinite step ends the cycle
  }
  write(bytes: number[]) {
    if (this.busyMs > 0 || bytes.length < 2) return; // inputs are disabled in the write cycle; one address byte alone changes nothing (UNVERIFIED)
    this.ptr = ((bytes[0] & 0x7f) << 8) | (bytes[1] & 0xff);
    if (bytes.length === 2) return; // address only: the dummy write of a random read, no write cycle
    if (this.wp()) return; // WP high: the memory is write protected, so no byte is stored and no write cycle runs (whether the data bytes are ACKed is UNVERIFIED: the sheet is silent, the model ACKs them)
    for (let i = 2; i < bytes.length; i++) {
      this.mem[this.ptr] = bytes[i]; // the byte array stores it modulo 256
      this.ptr = (this.ptr & ~(AT24C256_PAGE - 1)) | ((this.ptr + 1) & (AT24C256_PAGE - 1)); // the low 6 bits increment and wrap inside the page
    }
    const v = this.volts();
    this.busyMs = at24c256WriteMs(Number.isFinite(v) ? v : 5); // sampled when the write starts
  }
  read(count: number) {
    const out: number[] = [];
    for (let i = 0; i < Math.min(count, AT24C256_MAX_READ); i++) { out.push(this.mem[this.ptr]); this.ptr = (this.ptr + 1) & 0x7fff; }
    return out;
  }
}

// ───────────────────────────── OV2640 SCCB slave (camera breakout) ─────────────────────────────
/**
 * OV2640 SCCB (I2C) register interface at 0x30. Bank select at 0xFF; sensor bank (1) reports
 * PID=0x26 (0x0A), VER=0x42 (0x0B), MIDH=0x7F (0x1C), MIDL=0xA2 (0x1D) per the OV2640 datasheet.
 * Register reads do not auto-increment on this chip. The caller gates `active` on power, PWDN low
 * and RESET high: in power-down or reset the SCCB interface does not answer (real behavior).
 */
export class Ov2640Sccb implements I2cDevice {
  readonly label = 'OV2640';
  private bank = 0;
  private regAddr = 0;
  private banks = [new Uint8Array(256), new Uint8Array(256)];

  constructor(public address = 0x30, private active: () => boolean = () => true) {
    this.banks[1][0x0a] = 0x26; // PID
    this.banks[1][0x0b] = 0x42; // VER
    this.banks[1][0x1c] = 0x7f; // MIDH
    this.banks[1][0x1d] = 0xa2; // MIDL
  }

  powered() { return this.active(); }

  write(bytes: number[]) {
    if (bytes.length === 0) return;
    this.regAddr = bytes[0];
    const data = bytes.slice(1);
    if (data.length === 0) return; // address phase of a register read
    if (this.regAddr === 0xff) {
      this.bank = data[0] & 1; // bank select: 0 = DSP, 1 = sensor
      return;
    }
    // SCCB writes are one register per transaction; take the first data byte
    this.banks[this.bank][this.regAddr] = data[0];
  }

  read(count: number): number[] {
    // No auto-increment: every phase-3 read returns the addressed register
    return Array.from({ length: count }, () => this.banks[this.bank][this.regAddr]);
  }
}


// ───────────────────────────── SH1106 / SSD1306 OLED controllers ─────────────────────────────
export const SH1106_RAM_COLS = 132;
export const SH1106_VISIBLE_COLS = 128;
export const SH1106_COLUMN_OFFSET = 2;

/** Commands that are followed by argument bytes (SSD1306 / SH1106 command tables). */
const ARG_COUNT: Record<number, number> = { 0x81: 1, 0xa8: 1, 0xd3: 1, 0xd5: 1, 0xd9: 1, 0xda: 1, 0xdb: 1, 0xad: 1, 0x8d: 1, 0x20: 1, 0x21: 2, 0x22: 2 };

/**
 * OLED display controller on I2C. SH1106: 132-column GDDRAM, visible window starts at column 2, page addressing only.
 * SSD1306 (subclass): 128 columns, adds horizontal/vertical addressing and column/page range commands (0x20/0x21/0x22).
 * RAM layout: 8 pages × cols bytes, one byte = 8 vertical pixels, LSB on top.
 */
export class Sh1106 implements I2cDevice {
  readonly label: string = 'SH1106';
  protected cols = SH1106_RAM_COLS;
  protected colOffset = SH1106_COLUMN_OFFSET;
  protected rangeCommands = false;
  ram: Uint8Array;
  displayOn = false;
  inverse = false;
  entireOn = false;
  contrast = 0x80;
  segmentRemap = false;
  comReverse = false;
  /** Bumps on every command / data write so viewers know when to redraw. */
  version = 0;
  private addressingMode = 2; // 0 horizontal, 1 vertical, 2 page
  private page = 0;
  private col = 0;
  private colStart = 0;
  private colEnd = 127;
  private pageStart = 0;
  private pageEnd = 7;
  private pending: { cmd: number; args: number[] } | null = null;

  constructor(public address = 0x3c, private supply: () => boolean = () => true) {
    this.ram = new Uint8Array(8 * this.cols);
  }
  powered() { return this.supply(); }

  protected resize() {
    this.ram = new Uint8Array(8 * this.cols);
    this.colEnd = this.cols - 1;
  }

  write(bytes: number[]) {
    if (!bytes.length) return;
    let i = 0;
    while (i < bytes.length) {
      const control = bytes[i++];
      const isData = (control & 0x40) !== 0;
      const single = (control & 0x80) !== 0; // Co bit: exactly one more byte follows
      if (single) {
        if (i < bytes.length) this.accept(bytes[i++], isData);
      } else {
        while (i < bytes.length) this.accept(bytes[i++], isData);
      }
    }
    this.version++;
  }

  private advance() {
    if (this.addressingMode === 2) { // page addressing: column wraps, the page never advances
      this.col = (this.col + 1) % this.cols;
      return;
    }
    if (this.addressingMode === 0) {
      if (++this.col > this.colEnd) {
        this.col = this.colStart;
        this.page = this.page >= this.pageEnd ? this.pageStart : this.page + 1;
      }
    } else {
      if (++this.page > this.pageEnd) {
        this.page = this.pageStart;
        this.col = this.col >= this.colEnd ? this.colStart : this.col + 1;
      }
    }
  }

  private accept(b: number, isData: boolean) {
    if (isData) {
      if (this.col < this.cols) this.ram[this.page * this.cols + this.col] = b;
      this.advance();
      return;
    }
    if (this.pending) {
      this.pending.args.push(b);
      if (this.pending.args.length >= ARG_COUNT[this.pending.cmd]) {
        const { cmd, args } = this.pending;
        this.pending = null;
        if (cmd === 0x81) this.contrast = args[0];
        else if (cmd === 0x20 && this.rangeCommands) this.addressingMode = args[0] & 3;
        else if (cmd === 0x21 && this.rangeCommands) { this.colStart = args[0] & 0x7f; this.colEnd = args[1] & 0x7f; this.col = this.colStart; }
        else if (cmd === 0x22 && this.rangeCommands) { this.pageStart = args[0] & 7; this.pageEnd = args[1] & 7; this.page = this.pageStart; }
      }
      return;
    }
    if (b in ARG_COUNT && !((b === 0x20 || b === 0x21 || b === 0x22) && !this.rangeCommands)) { this.pending = { cmd: b, args: [] }; return; }
    if ((b & 0xf8) === 0xb0) this.page = b & 0x07;
    else if ((b & 0xf0) === 0x00) this.col = (this.col & 0xf0) | (b & 0x0f);
    else if ((b & 0xf0) === 0x10) this.col = ((b & 0x0f) << 4) | (this.col & 0x0f);
    else if (b === 0xae) this.displayOn = false;
    else if (b === 0xaf) this.displayOn = true;
    else if (b === 0xa6) this.inverse = false;
    else if (b === 0xa7) this.inverse = true;
    else if (b === 0xa4) this.entireOn = false;
    else if (b === 0xa5) this.entireOn = true;
    else if (b === 0xa0) this.segmentRemap = false;
    else if (b === 0xa1) this.segmentRemap = true;
    else if (b === 0xc0) this.comReverse = false;
    else if (b === 0xc8) this.comReverse = true;
  }

  read(count: number): number[] {
    // Status byte: bit 6 ON/OFF (1 = display off), bit 7 BUSY = 0
    return Array.from({ length: count }, () => (this.displayOn ? 0x00 : 0x40));
  }

  /** 128×64 monochrome frame as the user sees it, row-major, 1 = lit. Applies column offset, remap / scan direction, inverse. */
  frame(): Uint8Array {
    const out = new Uint8Array(SH1106_VISIBLE_COLS * 64);
    if (!this.displayOn) return out;
    for (let page = 0; page < 8; page++) {
      for (let x = 0; x < SH1106_VISIBLE_COLS; x++) {
        // Modules are wired so the vendor init (A1 segment remap + C8 COM reverse) shows RAM upright; without them the image is rotated 180°.
        const ramCol = (this.segmentRemap ? x : SH1106_VISIBLE_COLS - 1 - x) + this.colOffset;
        const byte = this.ram[page * this.cols + ramCol];
        for (let bit = 0; bit < 8; bit++) {
          let on = this.entireOn ? 1 : (byte >> bit) & 1;
          if (this.inverse) on ^= 1;
          const y = this.comReverse ? page * 8 + bit : 63 - (page * 8 + bit);
          out[y * SH1106_VISIBLE_COLS + x] = on;
        }
      }
    }
    return out;
  }
}

export class Ssd1306 extends Sh1106 {
  readonly label: string = 'SSD1306';
  constructor(address = 0x3c, supply: () => boolean = () => true) {
    super(address, supply);
    this.cols = 128;
    this.colOffset = 0;
    this.rangeCommands = true;
    this.resize();
  }
}

// ───────────────────────────── PN532 + NTAG215 (NXP UM0701-02 / NTAG213/215/216) ─────────────────────────────
export function ntag215Memory(uid: number[], ndefText: string): Uint8Array {
  const mem = new Uint8Array(135 * 4);
  const bcc0 = 0x88 ^ uid[0] ^ uid[1] ^ uid[2];
  const bcc1 = uid[3] ^ uid[4] ^ uid[5] ^ uid[6];
  mem.set([uid[0], uid[1], uid[2], bcc0], 0);
  mem.set([uid[3], uid[4], uid[5], uid[6]], 4);
  mem.set([bcc1, 0x48, 0x00, 0x00], 8); // internal, lock bytes
  mem.set([0xe1, 0x10, 0x3e, 0x00], 12); // capability container: NDEF, 504 bytes
  const text = new TextEncoder().encode(ndefText);
  const payload = [0x02, 0x65, 0x6e, ...text]; // text record: UTF-8, lang "en"
  const record = [0xd1, 0x01, payload.length, 0x54, ...payload];
  const tlv = [0x03, record.length, ...record, 0xfe];
  mem.set(tlv, 16);
  mem.set([0x00, 0x00, 0x00, 0xbd], 130 * 4); // dynamic lock bytes
  mem.set([0x00, 0x00, 0x00, 0xff], 131 * 4); // CFG0: AUTH0 = 0xFF (no password protection)
  mem.set([0x00, 0x00, 0x00, 0x00], 132 * 4); // CFG1
  mem.set([0xff, 0xff, 0xff, 0xff], 133 * 4); // PWD
  mem.set([0x00, 0x00, 0x00, 0x00], 134 * 4); // PACK
  return mem;
}

export const parseUid = (s: string) => s.split(':').map((h) => parseInt(h, 16) & 0xff);

export class Pn532 implements I2cDevice {
  readonly address = 0x24;
  readonly label = 'PN532';
  private out: number[] = [];
  private tagMem: Uint8Array | null = null;
  /** Application-level syntax error frame, manual 6.2.1.5: 00 00 FF 01 FF 7F 81 00. */
  /** RFConfiguration payload bytes after CfgItem (manual 7.3.1): RF field 1, timings 3, MaxRtyCOM 1, MaxRetries 3, analog 106A 11, 212/424 8, type B 3, 14443-4 9. */
  private static readonly RF_CFG_LEN: Record<number, number> = { 0x01: 1, 0x02: 3, 0x04: 1, 0x05: 3, 0x0a: 11, 0x0b: 8, 0x0c: 3, 0x0d: 9 };
  private static readonly ERROR_FRAME = [0x00, 0x00, 0xff, 0x01, 0xff, 0x7f, 0x81, 0x00];

  constructor(private tag: () => { uid: string; ndefText: string } | null, private supply: () => boolean = () => true) {}
  powered() { return this.supply(); }

  private frame(data: number[]): number[] {
    const len = data.length;
    const sum = data.reduce((a, b) => (a + b) & 0xff, 0);
    return [0x00, 0x00, 0xff, len, (0x100 - len) & 0xff, ...data, (0x100 - sum) & 0xff, 0x00];
  }

  write(bytes: number[]) {
    // Host frame: 00 00 FF LEN LCS TFI(D4) CMD ... DCS 00
    const i = bytes.findIndex((b, k) => b === 0xff && bytes[k - 1] === 0x00 && bytes[k - 2] === 0x00);
    if (i < 0) return;
    const len = bytes[i + 1];
    const body = bytes.slice(i + 3, i + 3 + len);
    if (body[0] !== 0xd4) return;
    const cmd = body[1];
    const args = body.slice(2);
    const ack = [0x00, 0x00, 0xff, 0x00, 0xff, 0x00];
    this.out = [...ack, ...this.respond(cmd, args)];
  }

  private respond(cmd: number, args: number[]): number[] {
    switch (cmd) {
      case 0x02: return this.frame([0xd5, 0x03, 0x32, 0x01, 0x06, 0x07]); // IC=PN532, Ver 1.6, support 0x07
      case 0x14: { // SAMConfiguration (manual 7.2.10): Mode 1..4, Timeout mandatory in Virtual Card (mode 2)
        const mode = args[0];
        if (mode === undefined || mode < 1 || mode > 4 || (mode === 2 && args[1] === undefined)) return Pn532.ERROR_FRAME;
        return this.frame([0xd5, 0x15]);
      }
      case 0x32: { // RFConfiguration (manual 7.3.1): payload length per CfgItem; items 0x00, 0x03, 0x06..0x09 and >0x0D do not exist
        const item = args[0];
        const want = Pn532.RF_CFG_LEN[item as number];
        if (want === undefined || args.length - 1 !== want) return Pn532.ERROR_FRAME;
        if (item === 0x02 && (args[2] > 0x10 || args[3] > 0x10)) return Pn532.ERROR_FRAME; // timing codes n: 0 none, 1..16 = 100 us x 2^(n-1); byte 1 is RFU
        return this.frame([0xd5, 0x33]);
      }
      case 0x4a: {
        const t = this.tag();
        if (!t || args[1] !== 0x00) return this.frame([0xd5, 0x4b, 0x00]);
        const uid = parseUid(t.uid);
        this.tagMem = ntag215Memory(uid, t.ndefText);
        return this.frame([0xd5, 0x4b, 0x01, 0x01, 0x00, 0x44, 0x00, uid.length, ...uid]); // SENS_RES 0x0044, SEL_RES 0x00 (NTAG)
      }
      case 0x40: {
        const mem = this.tagMem;
        // 0x27: unknown target number or no target listed (manual 7.3.8); the only logical number handed out is 1
        if (!mem || (args[0] & 0x3f) !== 0x01) return this.frame([0xd5, 0x41, 0x27]);
        if (!this.tag()) return this.frame([0xd5, 0x41, 0x01]); // 0x01: the target has not answered (Table 13)
        const op = args[1];
        const page = args[2];
        if (op === 0x30) {
          if (page > 134) return this.frame([0xd5, 0x41, 0x01]);
          const data: number[] = [];
          for (let k = 0; k < 16; k++) data.push(mem[((page * 4 + k) % mem.length)]);
          return this.frame([0xd5, 0x41, 0x00, ...data]);
        }
        if (op === 0xa2) {
          if (page < 4 || page > 129) return this.frame([0xd5, 0x41, 0x01]);
          mem.set(args.slice(3, 7), page * 4);
          return this.frame([0xd5, 0x41, 0x00]);
        }
        return this.frame([0xd5, 0x41, 0x01]);
      }
      default: return Pn532.ERROR_FRAME; // unsupported command: syntax error frame (manual 6.2.1.5)
    }
  }

  /** Every I2C read starts with a status byte (bit 0 = ready). */
  read(count: number): number[] {
    const ready = this.out.length > 0 ? 0x01 : 0x00;
    const data = this.out.splice(0, Math.max(0, count - 1));
    const res = [ready, ...data];
    while (res.length < count) res.push(0x00);
    return res;
  }
}

/**
 * PCF8574 (TI SCPS068K, Sept 2024): no registers. After the address byte a write sends the port byte (only the first data byte is used, later bytes are
 * ignored) and a read returns the levels on P7..P0. A written 0 drives the pin low; a written 1 releases it to a weak pull-up, so it can be read as an input.
 */
export class Pcf8574 implements I2cDevice {
  readonly label = 'PCF8574';
  private latch = 0xff;
  private wasPowered = false;
  /** pinV(i): voltage on Pi; vcc(): supply voltage. */
  constructor(public address: number, private supply: () => boolean, private pinV: (i: number) => number, private vcc: () => number) {}
  powered() {
    const on = this.supply();
    if (!on && this.wasPowered) this.latch = 0xff; // a power cycle resets the port latch (power-on reset)
    this.wasPowered = on;
    return on;
  }
  write(bytes: number[]) {
    if (bytes.length > 0) this.latch = bytes[0] & 0xff;
  }
  /** Bit i of the port: a latched 0 reads 0; a latched 1 reads the pin, high at 0.7 x VCC or more (VIH), anything lower reads 0. */
  private port(): number {
    const v = this.vcc();
    let out = 0;
    for (let i = 0; i < 8; i++) if ((this.latch >> i) & 1 && this.pinV(i) >= 0.7 * v) out |= 1 << i;
    return out;
  }
  read(count: number) { return new Array<number>(count).fill(0).map(() => this.port()); }
  /** What P0..P7 do: a latched 0 sinks the pin, a latched 1 is the weak pull-up. */
  portLatch() { return this.latch; }
  /** Sample the supply every tick: a loss between bus transactions still resets the latch. */
  tick() { this.powered(); }
}

/**
 * MCP23017 (Microchip DS20001952D). Registers in canonical (BANK = 0) order: IODIR, IPOL, GPINTEN, DEFVAL, INTCON, IOCON, GPPU, INTF, INTCAP, GPIO, OLAT, each A then B
 * (IOCON is one register shared by both addresses). BANK = 1 maps port A at 00h-0Ah and port B at 10h-1Ah (Tables 3-2 and 3-3). Interrupt behaviour is not modelled:
 * GPINTEN, DEFVAL and INTCON store what is written; INTF and INTCAP stay 0; INTA and INTB are never driven.
 */
const MCP_NAMES = ['IODIR', 'IPOL', 'GPINTEN', 'DEFVAL', 'INTCON', 'IOCON', 'GPPU', 'INTF', 'INTCAP', 'GPIO', 'OLAT'] as const;
type McpName = (typeof MCP_NAMES)[number];
export class Mcp23017 implements I2cDevice {
  readonly label = 'MCP23017';
  private regs: Record<string, number> = {};
  private ptr = 0;
  private wasPowered = false;
  private inLevel = [0, 0]; // last resolved input level per port (a Schmitt input holds between VIL and VIH)
  /** addrBits(): A2 A1 A0 as 0..7; pinV(port, bit): voltage on GPAn / GPBn; vdd(): supply; inReset(): RESET wired and low. */
  constructor(private supply: () => boolean, private addrBits: () => number, private pinV: (port: number, bit: number) => number, private vdd: () => number, private inReset: () => boolean = () => false) {
    this.reset();
  }
  get address() { return 0x20 | (this.addrBits() & 7); }
  private reset() {
    for (const n of MCP_NAMES) for (const port of [0, 1]) this.regs[`${n}${port}`] = n === 'IODIR' ? 0xff : 0;
    this.ptr = 0;
    this.inLevel = [0, 0];
  }
  powered() {
    const on = this.supply();
    if (!on && this.wasPowered) this.reset();
    this.wasPowered = on;
    return on;
  }
  /** Sample the supply every tick: a loss between bus transactions still resets the registers. */
  tick() { this.powered(); }
  private get bank() { return (this.regs.IOCON0 & 0x80) !== 0; }
  /** Address -> {name, port}, or null for an address with no register under the current BANK. */
  private decode(a: number): { n: McpName; port: number } | null {
    if (this.bank) {
      const port = a >> 4;
      const i = a & 0x0f;
      if (port > 1 || i > 10) return null;
      return { n: MCP_NAMES[i], port };
    }
    if (a > 0x15) return null;
    const i = a >> 1;
    return { n: MCP_NAMES[a < 0x0a ? i : a < 0x0c ? 5 : i - 0], port: a & 1 };
  }
  private advance() {
    const seqOff = (this.regs.IOCON0 & 0x20) !== 0;
    if (!seqOff) this.ptr = this.bank ? (this.ptr === 0x1a ? 0 : this.ptr === 0x0a ? 0x10 : this.ptr + 1) : this.ptr === 0x15 ? 0 : this.ptr + 1;
    else if (!this.bank) this.ptr ^= 1; // Byte mode with BANK = 0 toggles between the A/B pair
  }
  private isOutput(port: number, bit: number) {
    return bit === 7 || ((this.regs[`IODIR${port}`] >> bit) & 1) === 0; // GPA7 and GPB7 are output only on the MCP23017
  }
  private readPort(port: number): number {
    const v = this.vdd();
    let out = 0;
    for (let b = 0; b < 8; b++) {
      let level: number;
      if (this.isOutput(port, b)) level = (this.regs[`OLAT${port}`] >> b) & 1;
      else {
        const x = this.pinV(port, b);
        if (x >= 0.8 * v) this.inLevel[port] |= 1 << b;
        else if (x <= 0.2 * v) this.inLevel[port] &= ~(1 << b);
        level = (this.inLevel[port] >> b) & 1;
      }
      out |= level << b;
    }
    return (out ^ this.regs[`IPOL${port}`]) & 0xff;
  }
  write(bytes: number[]) {
    if (this.inReset()) { this.reset(); return; }
    if (bytes.length === 0) return;
    this.ptr = bytes[0];
    for (let i = 1; i < bytes.length; i++) {
      const r = this.decode(this.ptr);
      if (r) {
        const v = bytes[i] & 0xff;
        if (r.n === 'IOCON') this.regs.IOCON0 = this.regs.IOCON1 = v & 0xfe;
        else if (r.n === 'GPIO') this.regs[`OLAT${r.port}`] = v;
        else if (r.n !== 'INTF' && r.n !== 'INTCAP') this.regs[`${r.n}${r.port}`] = v;
      }
      this.advance();
    }
  }
  read(count: number): number[] {
    const out: number[] = [];
    for (let i = 0; i < count; i++) {
      if (this.inReset()) this.reset();
      const r = this.inReset() ? null : this.decode(this.ptr);
      out.push(!r ? 0 : r.n === 'GPIO' ? this.readPort(r.port) : this.regs[`${r.n}${r.port}`] & 0xff);
      this.advance();
    }
    return out;
  }
  /** Per-pin drive for the solver, keyed `GPAn` / `GPBn`: an output drives its OLAT level, an input with GPPU set has the weak pull-up, anything else is released. */
  drives(): Record<string, 'high' | 'low' | 'pullup'> {
    const out: Record<string, 'high' | 'low' | 'pullup'> = {};
    if (this.inReset()) { this.reset(); return out; }
    for (const port of [0, 1]) for (let b = 0; b < 8; b++) {
      const id = `GP${port ? 'B' : 'A'}${b}`;
      if (this.isOutput(port, b)) out[id] = (this.regs[`OLAT${port}`] >> b) & 1 ? 'high' : 'low';
      else if ((this.regs[`GPPU${port}`] >> b) & 1) out[id] = 'pullup';
    }
    return out;
  }
}

/**
 * BH1750FVI ambient light sensor (ROHM, https://www.mouser.com/datasheet/2/348/bh1750fvi-e-186247.pdf, instruction set, I2C bus access and
 * "adjust measurement result" pages). A write is one opcode byte (power down 00h, power on 01h, reset 07h, continuous H / H2 / L mode 10h / 11h / 13h,
 * one time H / H2 / L mode 20h / 21h / 23h, MTreg high bits 01000_MT[7:5], MTreg low bits 011_MT[4:0]); a read returns the 16-bit data register,
 * high byte first. A measurement of `lux` lx counts lux x 1.2 x (MTreg / 69), doubled in H2 mode (the sheet's lx-per-count formulas); the measurement
 * takes 120 ms (H, H2) or 16 ms (L) typical, scaled by MTreg / 69. Nothing is from the sheet for: L-mode quantisation (not modelled), what a read
 * returns during a measurement (the previous data register value), or a read of more than two bytes (the rest read 0).
 */
export class Bh1750 implements I2cDevice {
  readonly label = 'BH1750';
  private on = false; // Power Down after power-up (sheet: initial state is Power Down)
  private data = 0;
  private mtreg = 69;
  private continuous = false;
  private h2 = false;
  private lowRes = false;
  private remaining = -1; // ms to the end of the running measurement; < 0: none running
  private wasPowered = false;
  /** address: fixed, or read live from the ADDR pin (sheet: ADDR <= 0.3 VCC gives 0100011, ADDR >= 0.7 VCC gives 1011100). */
  constructor(private addr: number | (() => number), private lux: () => number, private supply: () => boolean) {}
  get address() { return typeof this.addr === 'function' ? this.addr() : this.addr; }
  private resetAll() {
    this.on = false; this.data = 0; this.mtreg = 69; this.continuous = false; this.remaining = -1;
  }
  powered() {
    const up = this.supply();
    if (!up && this.wasPowered) this.resetAll(); // asynchronous reset: every register back to its initial value
    this.wasPowered = up;
    return up;
  }
  private periodMs() { return (this.lowRes ? 16 : 120) * (this.mtreg / 69); }
  private count(): number {
    const c = Math.round(this.lux() * 1.2 * (this.mtreg / 69) * (this.h2 ? 2 : 1));
    return Math.max(0, Math.min(0xffff, c));
  }
  private setMt(v: number) { this.mtreg = Math.max(31, Math.min(254, v)); } // the sheet's changeable range is 31 to 254
  write(bytes: number[]) {
    if (bytes.length === 0) return;
    const op = bytes[0] & 0xff; // one opcode per transaction: the sheet says plural commands without a stop are not accepted
    if (op === 0x00) { this.on = false; this.remaining = -1; return; }
    if (op === 0x01) { this.on = true; return; }
    if (op === 0x07) { if (this.on) this.data = 0; return; } // Reset is not acceptable in Power Down
    if ((op & 0xf8) === 0x40) { this.setMt((this.mtreg & 0x1f) | ((op & 0x07) << 5)); return; }
    if ((op & 0xe0) === 0x60) { this.setMt((this.mtreg & 0xe0) | (op & 0x1f)); return; }
    if (op === 0x10 || op === 0x11 || op === 0x13 || op === 0x20 || op === 0x21 || op === 0x23) {
      this.continuous = op < 0x20;
      this.h2 = (op & 0x0f) === 0x01;
      this.lowRes = (op & 0x0f) === 0x03;
      this.on = true;
      this.remaining = this.periodMs();
    }
    // any other opcode: the sheet says not to input it; ignored
  }
  read(count: number) {
    return new Array<number>(count).fill(0).map((_, i) => (i === 0 ? this.data >> 8 : i === 1 ? this.data & 0xff : 0));
  }
  tick(dtMs: number) {
    if (!this.powered()) return; // sample the supply on every tick: a loss between bus transactions still resets the part and stops the conversion
    if (this.remaining < 0) return;
    this.remaining -= dtMs;
    while (this.remaining <= 0) {
      this.data = this.count();
      if (!this.continuous) { this.on = false; this.remaining = -1; return; } // one time mode: Power Down after the measurement
      this.remaining += this.periodMs();
    }
  }
}

/**
 * ADS1115 16-bit ADC (TI, https://www.ti.com/lit/ds/symlink/ads1115.pdf and the Rev. B copy https://cdn-shop.adafruit.com/datasheets/ads1115.pdf).
 * Pointer register P[1:0]: 00 Conversion (reset 0000h, read only), 01 Config (reset 8583h), 10 Lo_thresh (reset 8000h), 11 Hi_thresh (reset 7FFFh). A write is
 * the pointer byte, optionally followed by two data bytes (MSB first); a read returns the pointed register, MSB first. Config bits: OS 15, MUX 14:12,
 * PGA 11:9, MODE 8, DR 7:5, comparator 4:0. The conversion result is the input voltage divided by the LSB of the PGA range (FSR / 2^16), in two's
 * complement, clamped to 8000h..7FFFh. A conversion takes 1 / DR. Not modelled: the comparator and ALERT/RDY pin (the thresholds and comparator bits
 * only store what is written), the general-call reset, offset, gain error and noise, and the 25 us power-up of a single-shot conversion.
 */
const ADS_LSB_V = [187.5e-6, 125e-6, 62.5e-6, 31.25e-6, 15.625e-6, 7.8125e-6, 7.8125e-6, 7.8125e-6]; // PGA[2:0] 000..111 (Table 7-1; 110 and 111 are the 0.256 V range)
const ADS_DR_SPS = [8, 16, 32, 64, 128, 250, 475, 860];
export class Ads1115 implements I2cDevice {
  readonly label = 'ADS1115';
  private ptr = 0;
  private config = 0x8583;
  private lo = 0x8000;
  private hi = 0x7fff;
  private conv = 0;
  private converting = false;
  private remaining = 0; // ms to the end of the running conversion
  private snap = 0; // Config at the start of the running conversion: the conversion finishes with the settings it started with
  private wasPowered = false;
  /** pinV(i): voltage on AINi (0..3) with respect to the model's 0 V; the GND pin is taken as 0 V. */
  constructor(public address: number, private supply: () => boolean, private pinV: (i: number) => number) {}
  private resetAll() {
    this.ptr = 0; this.config = 0x8583; this.lo = 0x8000; this.hi = 0x7fff; this.conv = 0; this.converting = false;
  }
  powered() {
    const up = this.supply();
    if (!up && this.wasPowered) this.resetAll(); // reset on power-up: every register back to its default
    this.wasPowered = up;
    return up;
  }
  private startConversion() {
    this.converting = true;
    this.snap = this.config;
    this.remaining = 1000 / ADS_DR_SPS[(this.config >> 5) & 7];
  }
  private sample(cfg: number): number {
    const mux = (cfg >> 12) & 7;
    const p = mux < 4 ? this.pinV(mux === 2 ? 1 : mux === 3 ? 2 : 0) : this.pinV(mux - 4);
    const n = mux === 0 ? this.pinV(1) : mux < 4 ? this.pinV(3) : 0;
    const code = Math.round((p - n) / ADS_LSB_V[(cfg >> 9) & 7]);
    return Math.max(-32768, Math.min(32767, code)) & 0xffff;
  }
  write(bytes: number[]) {
    if (bytes.length === 0) return;
    this.ptr = bytes[0] & 3;
    if (bytes.length < 3) return; // a pointer byte alone only selects the register
    const v = ((bytes[1] & 0xff) << 8) | (bytes[2] & 0xff);
    if (this.ptr === 1) {
      const os = (v & 0x8000) !== 0;
      this.config = v & 0x7fff;
      const continuous = (v & 0x0100) === 0;
      if (!this.converting && (continuous || os)) this.startConversion(); // MODE = 0 runs continuously; OS = 1 in single-shot starts one
    } else if (this.ptr === 2) this.lo = v;
    else if (this.ptr === 3) this.hi = v;
    // pointer 0: the Conversion register is read only
  }
  private reg(): number {
    if (this.ptr === 0) return this.conv;
    if (this.ptr === 1) return (this.config & 0x7fff) | (this.converting ? 0 : 0x8000);
    return this.ptr === 2 ? this.lo : this.hi;
  }
  read(count: number) {
    const v = this.reg();
    return new Array<number>(count).fill(0).map((_, i) => (i % 2 === 0 ? v >> 8 : v & 0xff));
  }
  tick(dtMs: number) {
    if (!this.powered() || !this.converting) return; // the supply is sampled on every tick: a loss between bus transactions resets the part
    this.remaining -= dtMs;
    while (this.converting && this.remaining <= 0) {
      this.conv = this.sample(this.snap);
      if ((this.config & 0x0100) === 0) { const carry = this.remaining; this.startConversion(); this.remaining += carry; } // continuous: the next conversion starts at once, with the live Config
      else this.converting = false; // single shot: power-down until the next OS write
    }
  }
}

// ───────────────────────────── INA219 ─────────────────────────────

/** Conversion times in ms (sheet table 5): ADC4 = 0 gives 9 to 12 bit (ADC2..1), ADC4 = 1 gives 1 to 128 samples at 12 bit (ADC3..1). */
const INA_BITS_MS = [0.084, 0.148, 0.276, 0.532];
const INA_AVG_MS = [0.532, 1.06, 2.13, 4.26, 8.51, 17.02, 34.05, 68.1];
const inaMs = (adc: number) => (adc & 8 ? INA_AVG_MS[adc & 7] : INA_BITS_MS[adc & 3]);
/** Shunt register full scale in counts of 10 uV per PGA setting /1, /2, /4, /8 (sheet table 4). */
const INA_FS = [4000, 8000, 16000, 32000];

/**
 * INA219 (TI SBOS448G): registers 00h to 05h, conversion timing, PGA and bus range, Calibration, Current and Power.
 * Measures what `src` returns (the catalog has no IN+ and IN- pins): the shunt voltage and VIN-. Details in docs/validation/ina219.md.
 */
export class Ina219 implements I2cDevice {
  readonly label = 'INA219';
  private ptr = 0;
  private config = 0x399f;
  private cal = 0;
  private shunt = 0;
  private bus = 0; // bus voltage in 4 mV counts (not shifted)
  private cnvr = false;
  private converting = false;
  private remaining = 0; // ms to the end of the running sub-sample (one ADC conversion; averaging runs 2 to 128 of them per stage)
  private stage: 'shunt' | 'bus' = 'shunt'; // the cycle converts the shunt first, then the bus (sheet 8.3.1: sequential, not simultaneous)
  private subMs = 0; // length of one sub-sample of the running stage
  private subsLeft = 0;
  private subsN = 1; // samples averaged in the running stage
  private acc = 0; // sum of the sub-samples taken so far in this stage, in register counts
  private pd = false; // last mode written was Power-down: the next start needs 40 us
  private wasPowered: boolean | null = null;
  constructor(public address: number, private supply: () => boolean, private src: () => { shuntV: number; busV: number }) { this.startConversion(); }
  private resetAll() {
    this.ptr = 0; this.config = 0x399f; this.cal = 0; this.shunt = 0; this.bus = 0; this.cnvr = false; this.pd = false;
    this.startConversion();
  }
  powered() {
    const up = this.supply();
    if (!up && this.wasPowered) this.resetAll(); // supply loss: every register back to its default (nothing can read the part while it is off)
    this.wasPowered = up;
    return up;
  }
  private cycleMs(cfg: number): number {
    const mode = cfg & 7;
    return (mode & 1 ? inaMs((cfg >> 3) & 15) : 0) + (mode & 2 ? inaMs((cfg >> 7) & 15) : 0);
  }
  private beginStage(stage: 'shunt' | 'bus', extraMs = 0) {
    const adc = stage === 'shunt' ? (this.config >> 3) & 15 : (this.config >> 7) & 15;
    const n = adc & 8 ? 1 << (adc & 7) : 1; // 2 to 128 samples averaged; 12 bit alone is one
    this.stage = stage; this.subsLeft = n; this.subsN = n; this.acc = 0; this.subMs = inaMs(adc) / n;
    this.remaining = this.subMs + extraMs;
  }
  private startConversion() {
    const mode = this.config & 7;
    if (mode === 0 || mode === 4) { this.converting = false; return; }
    this.converting = true;
    this.beginStage(mode & 1 ? 'shunt' : 'bus', this.pd ? 0.04 : 0);
    this.pd = false;
  }
  private current(): { value: number; ovf: boolean } {
    const raw = Math.trunc(((this.shunt << 16) >> 16) * this.cal / 4096);
    return { value: Math.max(-32768, Math.min(32767, raw)), ovf: raw > 32767 || raw < -32768 };
  }
  write(bytes: number[]) {
    if (bytes.length === 0) return;
    this.ptr = bytes[0] & 0xff;
    if (bytes.length < 3) return; // a pointer byte alone only selects the register
    const v = ((bytes[1] & 0xff) << 8) | (bytes[2] & 0xff);
    if (this.ptr === 0) {
      if (v & 0x8000) { this.resetAll(); this.ptr = 0; return; } // RST: same as power-on reset
      this.config = v & 0x3fff;
      const mode = v & 7;
      if (mode !== 0 && mode !== 4) this.cnvr = false;
      this.pd = mode === 0 ? true : mode === 4 ? false : this.pd;
      this.startConversion();
    } else if (this.ptr === 5) this.cal = v & 0xfffe;
    // 01h to 04h are read only; other pointers are not registers
  }
  private reg(): number {
    switch (this.ptr) {
      case 0: return this.config;
      case 1: return this.shunt;
      case 2: { const v = (this.bus << 3) | (this.cnvr ? 2 : 0) | (this.current().ovf ? 1 : 0); this.cnvr = false; return v; } // reading the Bus Voltage register clears CNVR (TI applications engineer on E2E; the sheet says a Power read, UNVERIFIED on silicon)
      case 3: return Math.min(65535, Math.trunc((Math.abs(this.current().value) * this.bus) / 5000));
      case 4: return this.current().value & 0xffff;
      case 5: return this.cal;
      default: return 0;
    }
  }
  read(count: number) {
    const v = this.reg();
    return new Array<number>(count).fill(0).map((_, i) => (i === 0 ? v >> 8 : i === 1 ? v & 0xff : 0));
  }
  /** One ADC conversion of the running stage: reads the live input, then closes the stage after its last sample. */
  private sample() {
    const cfg = this.config, { shuntV, busV } = this.src();
    this.acc += this.stage === 'shunt'
      ? (() => { const fs = INA_FS[(cfg >> 11) & 3]; return Math.max(-fs, Math.min(fs, Math.round(shuntV / 1e-5))); })()
      : Math.max(0, Math.min(cfg & 0x2000 ? 8000 : 4000, Math.round(busV / 0.004)));
    if (--this.subsLeft > 0) { this.remaining += this.subMs; return; }
    const mean = Math.round(this.acc / this.subsN);
    if (this.stage === 'shunt') {
      this.shunt = mean & 0xffff;
      if (cfg & 2) { const carry = this.remaining; this.beginStage('bus'); this.remaining += carry; return; }
    } else this.bus = mean;
    this.cnvr = true; // after every conversion of the cycle
    if (cfg & 4) { const carry = this.remaining; this.startConversion(); this.remaining += carry; } // continuous modes (5 to 7) repeat with the live Configuration
    else this.converting = false; // triggered modes (1 to 3) stop
  }
  tick(dtMs: number) {
    if (!this.powered() || !this.converting) return; // the supply is sampled on every tick
    if (!Number.isFinite(dtMs) || dtMs <= 0) return; // NaN, Infinity and negative steps are ignored
    // A long step is the running conversion, whole cycles and a remainder. With the input held for the step every whole cycle ends the same
    // way, so the step is cut to the running conversion, one cycle and the remainder (exact fmod): the work per tick is bounded.
    const cycle = this.cycleMs(this.config);
    if (dtMs > this.remaining + 2 * cycle) dtMs = this.remaining + cycle + ((dtMs - this.remaining) % cycle);
    this.remaining -= dtMs;
    while (this.converting && this.remaining <= 1e-9) this.sample();
  }
}

// ───────────────────────────── MCP4725 ─────────────────────────────

/** Power-down load to ground in ohms per PD1 PD0 (Table 5-2); index 0 is normal mode. */
export const MCP4725_PD_OHMS = [0, 1e3, 1e5, 5e5];
const MCP4725_EEPROM_MS = 25; // TWRITE typical (25 to 50 ms)

/**
 * MCP4725 12-bit DAC (Microchip DS22039D): write commands, read frame, EEPROM with its write time, general call reset and wake-up.
 * The analog output (VDD x code / 4096, or the power-down load) is driven by the factory through the solver's analog drive hook.
 */
export class Mcp4725 implements I2cDevice {
  readonly label = 'MCP4725';
  private code = 0x800;
  private pd = 0;
  private eeCode = 0x800; // factory EEPROM: PD = 00, D11 = 1 (mid scale), Table 5-3
  private eePd = 0;
  private busyMs = 0;
  private wasPowered: boolean | null = null;
  /** address: fixed, or read live from the A0 pin (sheet 7.2: device code 1100, A2 and A1 factory set, A0 the pin level). */
  constructor(private addr: number | (() => number), private supply: () => boolean) {}
  get address() { return typeof this.addr === 'function' ? this.addr() : this.addr; }
  powered() {
    const up = this.supply();
    if (!up && this.wasPowered) this.reload(); // below the supply minimum the part is off; on return it takes the EEPROM contents
    this.wasPowered = up;
    return up;
  }
  private reload() { this.code = this.eeCode; this.pd = this.eePd; this.busyMs = 0; } // an interrupted EEPROM write is taken as finished (UNVERIFIED)
  output() { return { code: this.code, pd: this.pd }; }
  generalCall(byte: number) {
    if (byte === 0x06) { this.code = this.eeCode; this.pd = this.eePd; } // reset: reload from the EEPROM
    else if (byte === 0x09) this.pd = 0; // wake-up: PD bits of the DAC register only
  }
  write(bytes: number[]) {
    if (this.busyMs > 0) return; // every write is ignored while the EEPROM is being written
    let i = 0;
    while (i < bytes.length) {
      const b = bytes[i] & 0xff;
      if ((b & 0xc0) === 0) { // fast mode: 0 0 PD1 PD0 D11-D8, then D7-D0
        if (i + 1 >= bytes.length) break;
        this.pd = (b >> 4) & 3; this.code = ((b & 0x0f) << 8) | (bytes[i + 1] & 0xff);
        i += 2;
      } else if ((b & 0xc0) === 0x40) { // 010 DAC register, 011 DAC register and EEPROM: C2 C1 C0 x x PD1 PD0 x, D11-D4, D3-D0 xxxx
        if (i + 2 >= bytes.length) break;
        this.pd = (b >> 1) & 3; this.code = ((bytes[i + 1] & 0xff) << 4) | ((bytes[i + 2] & 0xf0) >> 4);
        i += 3;
        if (b & 0x20) { this.eePd = this.pd; this.eeCode = this.code; this.busyMs = MCP4725_EEPROM_MS; break; } // the rest of the write falls in the busy window
      } else break; // reserved commands (C2 = 1): ignored with whatever follows (UNVERIFIED)
    }
  }
  read(count: number) {
    const frame = [(this.busyMs > 0 ? 0 : 0x80) | (this.pd << 1), this.code >> 4, (this.code & 0xf) << 4, (this.eePd << 5) | (this.eeCode >> 8), this.eeCode & 0xff];
    return new Array<number>(count).fill(0).map((_, i) => frame[i % 5]);
  }
  tick(dtMs: number) {
    if (!this.powered()) return; // the supply is sampled on every tick
    if (this.busyMs > 0 && dtMs > 0) this.busyMs -= dtMs; // NaN, negative and zero steps change nothing; an infinite step ends the write (busyMs <= 0 reads as ready)
  }
}

/** ADXL345 output data rate in Hz for a BW_RATE rate code (sheet Table 6: code 1111 is 3200 Hz and each lower code halves it down to 0110 at 6.25 Hz). Codes below 0110 are not in the table: UNVERIFIED, 6.25 Hz is used. */
export const adxl345Hz = (code: number) => (code >= 6 ? 3200 / 2 ** (15 - code) : 6.25);
const ADXL_FIFO = 32;
const ADXL_MAX_SAMPLES_PER_TICK = 40; // the FIFO holds 32: a longer step ends in the same state as 40 samples (the input is held for the step)
/** Registers that store a written value, with the bits that exist (sheet Table 16 and the register definitions; reserved bits shown as 0 read 0, UNVERIFIED). */
const ADXL_RW_MASK: Record<number, number> = (() => {
  const m: Record<number, number> = {};
  for (let a = 0x1d; a <= 0x29; a++) m[a] = 0xff; // THRESH_TAP .. TIME_FF
  m[0x2a] = 0x0f; m[0x2c] = 0x1f; m[0x2d] = 0x3f; m[0x2e] = 0xff; m[0x2f] = 0xff; m[0x31] = 0xef; m[0x38] = 0xff;
  return m;
})();

/**
 * ADXL345 (Analog Devices, Rev. 0 data sheet): register map 0x00 to 0x39, Measure and Sleep, BW_RATE, DATA_FORMAT (range, FULL_RES, justify), offsets,
 * DATA_READY, watermark and overrun in INT_SOURCE, FIFO. Not modelled: tap, double tap, activity, inactivity, free-fall, self-test, the INT1 and INT2 pins,
 * trigger mode. Details in docs/validation/adxl345.md.
 */
export class Adxl345 implements I2cDevice {
  readonly label = 'ADXL345';
  private regs = new Uint8Array(0x3a);
  private ptr = 0;
  private fifo: Array<[number, number, number]> = [];
  private latest: [number, number, number] = [0, 0, 0]; // 16 bit words in DATAX0 to DATAZ1
  private dataReady = false;
  private overrun = false;
  private accMs = 0;
  private wasPowered: boolean | null = null;
  /** address: fixed, or read live from the SDO/ALT ADDRESS pin (Rev. G: high 0x1D, grounded 0x53). */
  constructor(private addr: number | (() => number), private supply: () => boolean, private src: () => [number, number, number]) { this.resetAll(); }
  get address() { return typeof this.addr === 'function' ? this.addr() : this.addr; }
  private resetAll() {
    this.regs.fill(0); this.regs[0x2c] = 0x0a; this.ptr = 0; this.fifo = []; this.latest = [0, 0, 0];
    this.dataReady = false; this.overrun = false; this.accMs = 0;
  }
  powered() {
    const up = this.supply();
    if (!up && this.wasPowered) this.resetAll(); // supply loss: every register back to its reset value
    this.wasPowered = up;
    return up;
  }
  private get mode() { return this.regs[0x38] >> 6; } // 0 bypass, 1 FIFO, 2 stream, 3 trigger (modelled as stream)
  private ready() { return (this.regs[0x2d] & 4) === 0 && (this.mode === 0 ? this.dataReady : this.fifo.length > 0); } // Sleep suppresses DATA_READY
  private source(): number {
    const watermark = this.fifo.length >= (this.regs[0x38] & 0x1f);
    return (this.ready() ? 0x80 : 0) | (watermark ? 0x02 : 0) | (this.overrun ? 0x01 : 0);
  }
  /** One axis in register counts: (g + offset) x LSB per g, clipped to the output width, then right or left justified. */
  private word(g: number, ofs: number): number {
    const fmt = this.regs[0x31], range = fmt & 3, full = (fmt & 8) !== 0;
    const bits = full ? 10 + range : 10;
    const perG = full ? 256 : 256 / 2 ** range; // 10 bit mode: 256, 128, 64, 32 LSB/g at +-2, 4, 8, 16 g
    const o = ((ofs << 24) >> 24) * 0.0156; // 15.6 mg/LSB, two's complement
    const lim = 2 ** (bits - 1);
    const c = Math.max(-lim, Math.min(lim - 1, Math.round((g + o) * perG)));
    return fmt & 4 ? (c << (16 - bits)) & 0xffff : c & 0xffff;
  }
  private take() {
    const [x, y, z] = this.src();
    const w: [number, number, number] = [this.word(x, this.regs[0x1e]), this.word(y, this.regs[0x1f]), this.word(z, this.regs[0x20])];
    if (this.mode === 0) { if (this.dataReady) this.overrun = true; this.latest = w; this.dataReady = true; return; }
    if (this.mode === 1) { if (this.fifo.length < ADXL_FIFO) this.fifo.push(w); }
    else { if (this.fifo.length >= ADXL_FIFO) this.fifo.shift(); this.fifo.push(w); }
    if (this.fifo.length >= ADXL_FIFO) this.overrun = true; // set when the FIFO is filled
  }
  write(bytes: number[]) {
    if (bytes.length === 0) return;
    this.ptr = bytes[0] & 0xff;
    for (let i = 1; i < bytes.length; i++, this.ptr++) {
      const mask = ADXL_RW_MASK[this.ptr];
      if (mask === undefined) continue; // read only or reserved
      this.regs[this.ptr] = bytes[i] & mask;
      if (this.ptr === 0x38 && this.mode === 0) { this.fifo = []; this.overrun = false; } // bypass clears the FIFO (sheet, trigger mode text) and it stays empty
      if (this.ptr === 0x2d && this.regs[0x2d] & 4) this.dataReady = false; // sleep suppresses DATA_READY
    }
  }
  read(count: number) {
    const out: number[] = [];
    let data = false;
    for (let i = 0; i < count; i++, this.ptr++) {
      const a = this.ptr;
      if (a === 0) out.push(0xe5);
      else if (a === 0x30) out.push(this.source());
      else if (a >= 0x32 && a <= 0x37) {
        data = true;
        const w = (this.mode !== 0 && this.fifo.length > 0 ? this.fifo[0] : this.latest)[(a - 0x32) >> 1];
        out.push((a & 1 ? w >> 8 : w) & 0xff);
      } else if (a === 0x39) out.push(this.fifo.length & 0x3f);
      else if (a < this.regs.length && (ADXL_RW_MASK[a] !== undefined)) out.push(this.regs[a]);
      else out.push(0);
    }
    if (data) { // any read of the data registers clears DATA_READY and overrun, and in the FIFO modes takes one entry
      if (this.mode === 0) { this.dataReady = false; this.overrun = false; } else { this.fifo.shift(); this.overrun = false; }
    }
    return out;
  }
  tick(dtMs: number) {
    if (!this.powered()) return;
    if (!Number.isFinite(dtMs) || dtMs <= 0) return;
    const p = this.regs[0x2d];
    if (!(p & 8) || p & 4) { this.accMs = 0; return; } // standby (Measure = 0) and sleep take no samples
    const period = 1000 / adxl345Hz(this.regs[0x2c] & 15);
    this.accMs += Math.min(dtMs, period * ADXL_MAX_SAMPLES_PER_TICK); // bounded before it is added: the timer stays finite for any step
    const n = Math.floor(this.accMs / period);
    this.accMs -= n * period;
    for (let i = 0; i < Math.min(n, ADXL_MAX_SAMPLES_PER_TICK); i++) this.take();
  }
}


const VL_BUDGET_MS = 33; // ST datasheet DocID029104 Rev 2: "typical timing budget for a range is 33ms"; the budget registers are not decoded
/**
 * VL53L0X as the Pololu vl53l0x-arduino driver (MIT, https://github.com/pololu/vl53l0x-arduino) drives it. Datasheet DocID029104 Rev 2 Table 4 gives the reference
 * registers at fresh reset: 0xC0 = EE, 0xC1 = AA, 0xC2 = 10, 0x51 = 0x0099, 0x61 = 0x0000. The rest is what the driver's init, single shot and continuous
 * paths need, taken from its register names and call order and NOT from the sheet or from silicon (UNVERIFIED on a real chip). Register 0xFF selects a page; the
 * measurement registers live on page 0. Ranging time is the sheet's 33 ms typical budget. Details in docs/validation/vl53l0x.md.
 */
export class Vl53l0x implements I2cDevice {
  readonly label = 'VL53L0X';
  private addr: number;
  private pages = new Map<number, Uint8Array>();
  private page = 0;
  private ptr = 0;
  private mode: 'idle' | 'single' | 'back' | 'timed' = 'idle';
  private left = 0;
  private wasPowered: boolean | null = null;
  constructor(private defaultAddress: number, private supply: () => boolean, private src: () => number) { this.addr = defaultAddress; this.reset(); }
  get address() { return this.addr; }
  private reg(page = this.page) {
    let p = this.pages.get(page);
    if (!p) { p = new Uint8Array(256); this.pages.set(page, p); }
    return p;
  }
  private reset() {
    this.pages.clear(); this.page = 0; this.ptr = 0; this.mode = 'idle'; this.left = 0; this.addr = this.defaultAddress;
    const r = this.reg(0);
    r[0xc0] = 0xee; r[0xc1] = 0xaa; r[0xc2] = 0x10; r[0x51] = 0x00; r[0x52] = 0x99; r[0x61] = 0x00; r[0x62] = 0x00;
  }
  powered() {
    const up = this.supply();
    if (!up && this.wasPowered) this.reset(); // supply loss: back to the fresh reset state and the default address
    this.wasPowered = up;
    return up;
  }
  private complete() {
    const r = this.reg(0), d = this.src();
    const mm = Number.isFinite(d) ? Math.max(0, Math.min(65535, Math.round(d))) : 65535;
    r[0x1e] = mm >> 8; r[0x1f] = mm & 0xff; // RESULT_RANGE_STATUS + 10, high byte first
    r[0x13] = 0x04; // RESULT_INTERRUPT_STATUS: new sample ready (the value the driver configures in 0x0A); read only
  }
  private periodMs() {
    const r = this.reg(0), v = ((r[4] << 24) | (r[5] << 16) | (r[6] << 8) | r[7]) >>> 0;
    return Math.max(v, VL_BUDGET_MS);
  }
  private store(a: number, v: number) {
    if (a === 0xff) { this.page = v; return; }
    if (this.page === 0 && a === 0x13) return; // RESULT_INTERRUPT_STATUS is read only (UNVERIFIED)
    this.reg()[a] = v;
    if (this.page !== 0) return;
    const r = this.reg(0);
    if (a === 0x00) { // SYSRANGE_START: the start bit clears at once and the register reads 0
      r[0] = 0;
      const calibrating = r[0x01] === 0x01 || r[0x01] === 0x02; // the driver's VHV and phase calibration runs
      if (v & 1 && calibrating) { r[0x13] = 0x04; return; }
      if (v & 2) { this.mode = 'back'; this.left = VL_BUDGET_MS; }
      else if (v & 4) { this.mode = 'timed'; this.left = this.periodMs(); }
      else if (v & 1) { if (this.mode === 'idle') { this.mode = 'single'; this.left = VL_BUDGET_MS; } else this.mode = 'idle'; } // single shot mode written during continuous ranging stops it (the driver's stop)
      else this.mode = 'idle';
    } else if (a === 0x0b && v & 1) r[0x13] = 0; // SYSTEM_INTERRUPT_CLEAR
    else if (a === 0x8a) this.addr = v & 0x7f; // I2C_SLAVE_DEVICE_ADDRESS
    else if (a === 0xc0 || a === 0xc1 || a === 0xc2) this.reg()[a] = [0xee, 0xaa, 0x10][a - 0xc0]; // identification registers are read only
  }
  write(bytes: number[]) {
    if (bytes.length === 0) return;
    this.ptr = bytes[0];
    for (let i = 1; i < bytes.length; i++, this.ptr = (this.ptr + 1) & 0xff) this.store(this.ptr, bytes[i] & 0xff);
  }
  read(count: number) {
    const out: number[] = [];
    for (let i = 0; i < count; i++, this.ptr = (this.ptr + 1) & 0xff) {
      const a = this.ptr;
      if (a === 0xff) { out.push(this.page); continue; }
      if (this.page === 7 && a === 0x83) { const r = this.reg(); if (r[0x83] === 0) r[0x83] = 0x01; out.push(r[0x83]); continue; } // getSpadInfo selects page 7, writes 0 and polls for non zero: ready at once (the other pages are plain storage)
      out.push(this.reg()[a]);
    }
    return out;
  }
  tick(dtMs: number) {
    if (!this.powered()) return;
    if (!Number.isFinite(dtMs) || dtMs <= 0 || this.mode === 'idle') return;
    if (dtMs < this.left) { this.left -= dtMs; return; }
    this.complete();
    if (this.mode === 'single') { this.mode = 'idle'; this.left = 0; return; }
    const p = this.mode === 'back' ? VL_BUDGET_MS : this.periodMs();
    this.left = p - ((dtMs - this.left) % p);
  }
}

// ───────────────────────────── PCA9685 (NXP Rev. 4, 16 April 2015) ─────────────────────────────
const PCA_LED = 0x06; // LED0_ON_L; four bytes per channel: ON_L, ON_H, OFF_L, OFF_H, up to 0x45
const pcaLedMask = (reg: number) => ((reg - PCA_LED) & 1 ? 0x1f : 0xff); // ON_H and OFF_H: bit 4 full ON / full OFF and the count MSBs, bits 7:5 read 0
/**
 * Register level PCA9685: the I2C side only (MODE1, MODE2, the three sub call addresses, LED All Call, the 64 LED registers, ALL_LED, PRE_SCALE,
 * auto increment, the LED All Call and sub call addresses, software reset). The catalog part has no LED0 to LED15, A0 to A5 or OE pins, so no PWM output exists.
 * Details and UNVERIFIED items in docs/validation/pca9685.md.
 */
export class Pca9685 implements I2cDevice {
  readonly label = 'PCA9685';
  private mode1 = 0x11;
  private mode2 = 0x04;
  private sub = [0xe2, 0xe4, 0xe8];
  private allCall = 0xe0;
  private led = new Uint8Array(64);
  private pre = 0x1e;
  private ptr = 0;
  private wasPowered: boolean | null = null;
  constructor(public address: number, private supply: () => boolean) { this.reset(); }
  private reset() {
    this.mode1 = 0x11; this.mode2 = 0x04; this.sub = [0xe2, 0xe4, 0xe8]; this.allCall = 0xe0; this.pre = 0x1e; this.ptr = 0;
    this.led.fill(0); for (let c = 0; c < 16; c++) this.led[c * 4 + 3] = 0x10; // reset: every LEDn_OFF_H has the full OFF bit set
  }
  powered() {
    const up = this.supply();
    if (!up && this.wasPowered) this.reset(); // below the supply minimum the part is off: power-up values on return, EXTCLK cleared
    this.wasPowered = up;
    return up;
  }
  tick(_dtMs?: number) { this.powered(); } // the supply is sampled on every tick; the I2C registers have no time dependence
  generalCall(byte: number) { if (byte === 0x06) this.reset(); } // SWRST: the byte 0x06 only
  extraAddresses() {
    const out: number[] = [];
    if (this.mode1 & 1) out.push(this.allCall >> 1);
    for (let i = 0; i < 3; i++) if (this.mode1 & (8 >> i)) out.push(this.sub[i] >> 1); // SUB1 is bit 3, SUB2 bit 2, SUB3 bit 1
    return out;
  }
  private get(reg: number) {
    if (reg === 0) return this.mode1;
    if (reg === 1) return this.mode2;
    if (reg >= 2 && reg <= 4) return this.sub[reg - 2];
    if (reg === 5) return this.allCall;
    if (reg >= PCA_LED && reg <= 0x45) return this.led[reg - PCA_LED];
    if (reg === 0xfe) return this.pre;
    return 0; // ALL_LED registers (write only), TestMode and the reserved addresses read 0 (UNVERIFIED)
  }
  private put(reg: number, v: number) {
    v &= 0xff;
    if (reg === 0) {
      const ext = this.mode1 & 0x40 || ((this.mode1 & 0x10) && (v & 0x50) === 0x50) ? 0x40 : 0; // EXTCLK: set only while SLEEP is 1 and SLEEP and EXTCLK are written together; never cleared by a write
      this.mode1 = ext | (v & 0x3f); // RESTART (bit 7) is not modelled and reads 0
    } else if (reg === 1) this.mode2 = v & 0x1f;
    else if (reg >= 2 && reg <= 4) this.sub[reg - 2] = v & 0xfe;
    else if (reg === 5) this.allCall = v & 0xfe;
    else if (reg >= PCA_LED && reg <= 0x45) this.led[reg - PCA_LED] = v & pcaLedMask(reg);
    else if (reg >= 0xfa && reg <= 0xfd) for (let c = 0; c < 16; c++) this.led[c * 4 + reg - 0xfa] = v & pcaLedMask(PCA_LED + reg - 0xfa);
    else if (reg === 0xfe && this.mode1 & 0x10) this.pre = Math.max(3, v); // blocked unless SLEEP = 1; the hardware minimum is 3
  }
  private advance() {
    if (!(this.mode1 & 0x20)) return; // AI = 0: the pointer stays
    this.ptr = this.ptr === 0x45 || this.ptr >= 0xfe ? 0 : this.ptr + 1; // past 69 to MODE1, 250 to 254 then 0; 70 to 249 and 255 are not in the sheet (UNVERIFIED)
  }
  write(bytes: number[]) {
    if (bytes.length === 0) return;
    this.ptr = bytes[0] & 0xff;
    for (let i = 1; i < bytes.length; i++) { this.put(this.ptr, bytes[i]); this.advance(); }
  }
  read(count: number) {
    const out: number[] = [];
    for (let i = 0; i < count; i++) { out.push(this.get(this.ptr)); this.advance(); }
    return out;
  }
}

// ───────────────────────────── MAX30102 (Maxim 19-7740 Rev 1, 10/18) ─────────────────────────────
/** SPO2_SR codes (Table 6) in samples per second. */
const MAX_SR_HZ = [50, 100, 200, 400, 800, 1000, 1600, 3200];
/** Highest SPO2_SR code the pulse width allows, by LED_PW: Table 11 (SpO2 and multi-LED) and Table 12 (heart rate). The sheet: a rate too high for the pulse width is replaced by the highest possible one in the register. */
const MAX_SR_TOP_SPO2 = [6, 5, 4, 3];
const MAX_SR_TOP_HR = [7, 6, 6, 5];
const MAX_AVE = [1, 2, 4, 8, 16, 32, 32, 32]; // Table 3
const MAX_FIFO = 32;
const MAX_TEMP_MS = 29; // TT, typical
const MAX_SAMPLES_PER_TICK = 64;
/** Register masks of the plain R/W registers; reserved R/W registers keep every bit. */
const MAX_MASK: Record<number, number> = { 0x02: 0xe0, 0x03: 0x02, 0x08: 0xff, 0x0c: 0xff, 0x0d: 0xff, 0x11: 0x77, 0x12: 0x77 };
const MAX_RESERVED_RW = (a: number) => a === 0x0b || a === 0x0e || a === 0x0f || (a >= 0x13 && a <= 0x17) || (a >= 0x22 && a <= 0x2f);
/** The model's own signal (not from the sheet): LED level = amplitude/255 x half scale, modulated by a sine at the heart rate; IR modulation 2 percent, red modulation R x that, R = (110 - SpO2)/25 (a common empirical line). */
const MAX_DC_FULL = 0.5, MAX_AC_IR = 0.02;
export interface Max30102Source { bpm: number; spo2: number }
export class Max30102 implements I2cDevice {
  readonly label = 'MAX30102';
  private regs = new Uint8Array(0x30);
  private status1 = 0; private status2 = 0;
  private wr = 0; private rdp = 0; private ovf = 0; private count = 0;
  private fifo: number[][] = [];
  private ptr = 0;
  private accMs = 0; private clockMs = 0; private tempMs = -1;
  private tint = 0; private tfrac = 0;
  private wasPowered: boolean | null = null;
  constructor(public address: number, private supply: () => boolean, private src: () => Max30102Source) { this.resetAll(); }
  private resetAll() {
    this.regs.fill(0); for (let a = 0x13; a <= 0x17; a++) this.regs[a] = 0xff;
    this.status1 = 0; this.status2 = 0; this.wr = 0; this.rdp = 0; this.ovf = 0; this.count = 0; this.fifo = [];
    this.accMs = 0; this.tempMs = -1; this.tint = 0; this.tfrac = 0; this.ptr = 0;
  }
  powered() {
    const up = this.supply();
    if (!up && this.wasPowered !== false) this.resetAll(); // supply loss: pointers and every register back to power on
    if (up && this.wasPowered !== true) this.status1 |= 1; // PWR_RDY on the way up through UVLO
    this.wasPowered = up;
    return up;
  }
  private get mode() { return this.regs[0x09] & 7; }
  private get shdn() { return (this.regs[0x09] & 0x80) !== 0; }
  /** LED channels (amplitude registers) one sample holds: mode 2 red, mode 3 red and IR, mode 7 the slots in order up to the first one that is off. */
  private channels(): number[] {
    if (this.mode === 2) return [0x0c];
    if (this.mode === 3) return [0x0c, 0x0d];
    if (this.mode !== 7) return [];
    const out: number[] = [];
    for (let i = 0; i < 4; i++) {
      const code = (this.regs[0x11 + (i >> 1)] >> ((i & 1) * 4)) & 7;
      if (code !== 1 && code !== 2) break;
      out.push(code === 1 ? 0x0c : 0x0d);
    }
    return out;
  }
  private level(led: number, red: boolean, bpm: number, spo2: number): number {
    const f = Number.isFinite(bpm) && bpm > 0 ? Math.min(bpm, 300) / 60 : 0;
    const s = Number.isFinite(spo2) ? Math.max(0, Math.min(100, spo2)) : 98;
    const ac = red ? MAX_AC_IR * (110 - s) / 25 : MAX_AC_IR;
    const bits = 15 + (this.regs[0x0a] & 3);
    const v = (this.regs[led] / 255) * MAX_DC_FULL * (1 + ac * Math.sin(2 * Math.PI * f * this.clockMs / 1000));
    return Math.round(v * (2 ** bits - 1)) * 2 ** (18 - bits); // 0.5 x (1 + AC) stays inside 0 to 1: no clipping is reachable // left justified: the MSB is always bit 17
  }
  private take() {
    const ch = this.channels();
    const { bpm, spo2 } = this.src();
    const sample = ch.map((led) => this.level(led, led === 0x0c, bpm, spo2));
    if (this.count >= MAX_FIFO) {
      if (!(this.regs[0x08] & 0x10)) { this.ovf = Math.min(0x1f, this.ovf + 1); return; } // full: the sample is lost
      this.rdp = (this.rdp + 1) & 31; this.count--; // rollover: the oldest sample is overwritten
    }
    this.fifo[this.wr] = sample; this.wr = (this.wr + 1) & 31; this.count++;
    this.status1 |= 0x40;
    if (MAX_FIFO - this.count === (this.regs[0x08] & 15)) this.status1 |= 0x80;
  }
  write(bytes: number[]) {
    if (bytes.length === 0) return;
    this.ptr = bytes[0] & 0xff;
    for (let i = 1; i < bytes.length; i++) {
      const a = this.ptr, v = bytes[i] & 0xff;
      this.put(a, v);
      this.ptr++; // past 0xFF nothing is writable, so the pointer need not stop
    }
  }
  private put(a: number, v: number) {
    if (a === 0x04) { if (this.mode === 2 || this.mode === 3 || this.mode === 7) { this.wr = v & 31; this.recount(); } }
    else if (a === 0x05) this.ovf = v & 31;
    else if (a === 0x06) { this.rdp = v & 31; this.recount(); }
    else if (a === 0x09) {
      if (v & 0x40) { this.resetAll(); return; } // RESET clears itself and raises no PWR_RDY
      this.regs[0x09] = v & 0x87;
      if (v & 0x80) { this.status1 = 0; this.status2 = 0; } // shutdown clears the interrupts
    } else if (a === 0x0a) {
      const pw = v & 3, top = (this.mode === 2 ? MAX_SR_TOP_HR : MAX_SR_TOP_SPO2)[pw];
      this.regs[0x0a] = (v & 0x63) | (Math.min((v >> 2) & 7, top) << 2);
    } else if (a === 0x21) {
      if ((v & 1) && this.tempMs < 0) this.tempMs = 0;
    } else if (MAX_MASK[a] !== undefined) this.regs[a] = v & MAX_MASK[a];
    else if (MAX_RESERVED_RW(a)) this.regs[a] = v;
  }
  /** After a pointer write the unread count follows the pointers (a full FIFO and an empty one look the same: 0). */
  private recount() { this.count = (this.wr - this.rdp) & 31; }
  read(count: number) {
    const out: number[] = [];
    let cur: number[] | null = null, idx = 0; // the sample being read out by this transaction
    for (let i = 0; i < count; i++) {
      const a = this.ptr;
      if (a === 0x07) {
        if (cur === null || idx >= cur.length) {
          if (this.count === 0) { out.push(0); continue; } // empty FIFO: UNVERIFIED, the sheet does not say
          const s = this.fifo[this.rdp] ?? [0, 0]; // a pointer written by the host can point at a word never filled: reads 0 (UNVERIFIED)
          cur = s.flatMap((v) => [v >> 16, (v >> 8) & 0xff, v & 0xff]); idx = 0;
          this.rdp = (this.rdp + 1) & 31; this.count--; this.ovf = 0; this.status1 &= ~0x40; // popped after the first byte
        }
        out.push(cur[idx++]);
        continue;
      }
      out.push(this.reg(a));
      if (this.ptr < 0xff) this.ptr++;
    }
    return out;
  }
  private reg(a: number): number {
    if (a === 0x00) { const v = this.status1; this.status1 = 0; return v; }
    if (a === 0x01) { const v = this.status2; this.status2 = 0; return v; }
    if (a === 0x04) return this.wr;
    if (a === 0x05) return this.ovf;
    if (a === 0x06) return this.rdp;
    if (a === 0x1f) return this.tint;
    if (a === 0x20) { this.status2 &= ~2; return this.tfrac; }
    if (a === 0xff) return 0x15;
    if (a >= 0x30) return 0; // REV_ID (0xFE) is 0xXX on the sheet: 0 here; 0x30 to 0xFD are not documented
    if (a === 0x21) return this.tempMs >= 0 ? 1 : 0;
    return this.regs[a];
  }
  tick(dtMs: number) {
    if (!this.powered()) return;
    if (!Number.isFinite(dtMs) || dtMs <= 0 || this.shdn) { if (this.shdn) this.accMs = 0; return; }
    const sr = MAX_SR_HZ[(this.regs[0x0a] >> 2) & 7];
    const period = (1000 * MAX_AVE[this.regs[0x08] >> 5]) / sr;
    const dt = Math.min(dtMs, period * MAX_SAMPLES_PER_TICK); // optical work only: bounded before it is added, so accMs stays finite for any step
    if (this.tempMs >= 0) {
      this.tempMs += dtMs; // real elapsed time, independent of the optical cap (the conversion ends or the timer resets, so it stays finite)
      if (this.tempMs >= MAX_TEMP_MS) { this.tempMs = -1; this.tint = 30; this.tfrac = 4; this.status2 |= 2; } // 30.25 C: UNVERIFIED, the sheet gives no value
    }
    if (this.channels().length === 0) { this.accMs = 0; return; }
    this.accMs += dt;
    const n = Math.min(Math.floor(this.accMs / period), MAX_SAMPLES_PER_TICK);
    this.accMs -= n * period;
    for (let i = 0; i < n; i++) { this.clockMs += period; this.take(); } // each sample has its own phase: one big tick equals the same time in small ticks. Time dropped by the cap is skipped, so the phase counts emitted samples
  }
}

// ───────────────────────────── generic ACK-only device + bus ─────────────────────────────

/** Any I2C part without a register model: it ACKs its address (so scanners find it) and reads back 0x00. */
export class AckDevice implements I2cDevice {
  constructor(public address: number, readonly label: string, private supply: () => boolean = () => true) {}
  powered() { return this.supply(); }
  write() {}
  read(count: number) { return new Array<number>(count).fill(0); }
}

/** One physical I2C bus: the devices whose SDA/SCL are wired to the MCU's pins. */
export class I2cBus {
  constructor(public devices: I2cDevice[]) {}

  private find(address: number) {
    return this.devices.find((d) => d.address === address && d.powered());
  }

  /** Who answers an address: the first device with that address, then every powered device that lists it as an extra address. */
  private targets(address: number) {
    const first = this.find(address);
    const extra = this.devices.filter((d) => d !== first && d.extraAddresses && d.powered() && d.extraAddresses().includes(address));
    return first ? [first, ...extra] : extra;
  }

  /** @returns true when a device ACKed the address (Arduino `endTransmission()==0`). */
  write(address: number, bytes: number[]): boolean {
    if (address === 0) { // general call: every powered device that answers it takes the second byte
      const hit = this.devices.filter((x) => x.generalCall && x.powered());
      for (const x of hit) x.generalCall!(bytes[0] ?? 0);
      return hit.length > 0;
    }
    const hit = this.targets(address);
    for (const d of hit) d.write(bytes);
    return hit.length > 0;
  }

  /** @returns the bytes read, or null on address NACK. */
  read(address: number, count: number): number[] | null {
    return this.targets(address)[0]?.read(count) ?? null;
  }

  probe(address: number): boolean {
    return this.targets(address).length > 0;
  }

  scan(): number[] {
    const all = this.devices.filter((d) => d.powered()).flatMap((d) => [d.address, ...(d.extraAddresses?.() ?? [])]);
    return [...new Set(all)].sort((a, b) => a - b);
  }

  tick(dtMs: number) {
    for (const d of this.devices) d.tick?.(dtMs);
  }
}
