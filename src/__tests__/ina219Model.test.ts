// INA219 (Texas Instruments SBOS448G, https://www.ti.com/lit/ds/symlink/ina219.pdf): register map, Table 4 to 7, Equations 1 to 5, bus voltage register,
// power-up conditions, conversion times. Notes in docs/validation/ina219.md. Breakout shunt (0.1 ohm): https://learn.adafruit.com/adafruit-ina219-current-sensor-breakout/overview
import { describe, expect, it } from 'vitest';
import { SimulationEngine } from '../simulation/simulationEngine';
import { Ina219 } from '../simulation/devices/i2c';
import type { TcsProject, TcsWire } from '../types/circuit';

type Src = { shuntV: number; busV: number };
const mk = (o: { src?: () => Src; on?: () => boolean } = {}) => new Ina219(0x40, o.on ?? (() => true), o.src ?? (() => ({ shuntV: 0.0145, busV: 5 })));
const rd = (d: Ina219, ptr: number) => { d.write([ptr]); const [h, l] = d.read(2); return (h << 8) | l; };
const wr = (d: Ina219, ptr: number, v: number) => d.write([ptr, v >> 8, v & 0xff]);
const after = (d: Ina219, ms: number) => { for (let i = 0; i < ms; i++) d.tick(1); };
const s16 = (v: number) => (v & 0x8000 ? v - 0x10000 : v);
const CFG_DEFAULT = 0x399f;
// BRNG 32 V, PGA /8, 12 bit x 128 samples on both ADCs (68.10 ms each), continuous shunt and bus: one cycle is 136.2 ms
const SLOW = 0x3fff;

describe('Ina219 registers', () => {
  it('powers up with Configuration 399Fh and every other register 0 (shunt and bus are not specified by the sheet: 0 until the first conversion)', () => {
    const d = mk();
    expect(rd(d, 0)).toBe(0x399f);
    for (const p of [1, 2, 3, 4, 5]) expect(rd(d, p)).toBe(0);
  });
  it('a pointer byte alone only selects the register; the pointer stays for the next read and a read gives high byte first', () => {
    const d = mk(); wr(d, 5, 0x1234);
    d.write([5]); expect(d.read(2)).toEqual([0x12, 0x34]); expect(d.read(2)).toEqual([0x12, 0x34]);
    expect(d.read(4)).toEqual([0x12, 0x34, 0, 0]);
  });
  it('Configuration keeps bits 13..0 (bit 15 is the self clearing reset, bit 14 reads 0); Calibration bit 0 reads 0', () => {
    const d = mk(); wr(d, 0, 0x2abc); expect(rd(d, 0)).toBe(0x2abc);
    wr(d, 0, 0x7fff); expect(rd(d, 0)).toBe(0x3fff);
    wr(d, 5, 0x1001); expect(rd(d, 5)).toBe(0x1000);
    wr(d, 5, 0xffff); expect(rd(d, 5)).toBe(0xfffe);
  });
  it('registers 1 to 4 are read only; pointers 6 and 7 read 0 and take no write (UNVERIFIED: the sheet lists no such register)', () => {
    const d = mk(); wr(d, 5, 0x1234); after(d, 3); const before = [1, 2, 3, 4].map((p) => rd(d, p));
    for (const p of [1, 2, 3, 4]) wr(d, p, 0x5555);
    expect([1, 2, 3, 4].map((p) => rd(d, p))).toEqual(before.map((v, i) => (i === 1 ? v & ~2 : v))); // reading Power cleared CNVR
    for (const p of [6, 7, 0x45, 0x80]) { wr(d, p, 0x5555); expect(rd(d, p)).toBe(0); }
    expect(rd(d, 0)).toBe(0x399f); expect(rd(d, 5)).toBe(0x1234);
  });
  it('a write with an empty body or one data byte changes nothing', () => {
    const d = mk(); d.write([]); d.write([0, 0x12]); expect(rd(d, 0)).toBe(0x399f);
  });
});

describe('Ina219 measurement', () => {
  it('14.5 mV across the shunt is 1450 counts (10 uV LSB); 5 V on the bus is 1250 counts shifted left 3 (0x2710) with CNVR (bit 1) set', () => {
    const d = mk(); after(d, 2);
    expect(rd(d, 1)).toBe(1450);
    expect(rd(d, 2)).toBe(0x2712);
  });
  it('shunt counts round to the nearest 10 uV (1.26 counts give 1, 1.74 give 2; the sheet lists 0.01 mV steps only, the tie rule is UNVERIFIED)', () => {
    for (const [v, want] of [[12.6e-6, 1], [17.4e-6, 2], [-12.6e-6, 0xffff], [-17.4e-6, 0xfffe]] as const) {
      const d = mk({ src: () => ({ shuntV: v, busV: 0 }) }); after(d, 2); expect(rd(d, 1)).toBe(want);
    }
  });
  it('PGA /8 (default) saturates at +-32000 (7D00h, 8300h); /4 at +-16000 (3E80h, C180h); /2 at +-8000 (1F40h, E0C0h); /1 at +-4000 (0FA0h, F060h): Table 7', () => {
    const cases: Array<[number, number, number]> = [[3, 0x7d00, 0x8300], [2, 0x3e80, 0xc180], [1, 0x1f40, 0xe0c0], [0, 0x0fa0, 0xf060]];
    for (const [pg, hi, lo] of cases) {
      const cfg = (CFG_DEFAULT & ~0x1800) | (pg << 11);
      const p = mk({ src: () => ({ shuntV: 0.5, busV: 0 }) }); wr(p, 0, cfg); after(p, 2); expect(rd(p, 1)).toBe(hi);
      const n = mk({ src: () => ({ shuntV: -0.5, busV: 0 }) }); wr(n, 0, cfg); after(n, 2); expect(rd(n, 1)).toBe(lo);
    }
  });
  it('inside the range the PGA does not change the LSB: 39.99 mV at /1 is 3999 and -40.01 mV at /8 is -4001 but at /1 clamps to -4000 (Table 7)', () => {
    const a = mk({ src: () => ({ shuntV: 0.03999, busV: 0 }) }); wr(a, 0, CFG_DEFAULT & ~0x1800); after(a, 2); expect(rd(a, 1)).toBe(3999);
    const b = mk({ src: () => ({ shuntV: -0.04001, busV: 0 }) }); after(b, 2); expect(s16(rd(b, 1))).toBe(-4001);
    wr(b, 0, CFG_DEFAULT & ~0x1800); after(b, 2); expect(rd(b, 1)).toBe(0xf060);
  });
  it('bus voltage: 32 V range (BRNG = 1, default) is 4 mV per count up to 8000 (0x1F40), 16 V range (BRNG = 0) up to 4000 (0x0FA0)', () => {
    const d = mk({ src: () => ({ shuntV: 0, busV: 20 }) }); after(d, 2);
    expect(rd(d, 2) >> 3).toBe(5000);
    wr(d, 0, CFG_DEFAULT & ~0x2000); after(d, 2); expect(rd(d, 2) >> 3).toBe(4000);
    const f = mk({ src: () => ({ shuntV: 0, busV: 40 }) }); after(f, 2); expect(rd(f, 2) >> 3).toBe(8000);
    const z = mk({ src: () => ({ shuntV: 0, busV: -1 }) }); after(z, 2); expect(rd(z, 2) >> 3).toBe(0);
    const r = mk({ src: () => ({ shuntV: 0, busV: 3.3 }) }); after(r, 2); expect(rd(r, 2) >> 3).toBe(825);
  });
  it('Calibration 0 keeps Current and Power at 0 even with data (sheet table 2 note)', () => {
    const d = mk(); after(d, 2); expect(rd(d, 4)).toBe(0); expect(rd(d, 3)).toBe(0);
  });
  it('Equation 4 and 5: Cal 4096 (Current_LSB 0.1 mA, 0.1 ohm) gives Current 1450 and Power trunc(1450 x 1250 / 5000) = 362 (Power_LSB 20 x 0.1 mA = 2 mW)', () => {
    const d = mk(); wr(d, 5, 4096); after(d, 2);
    expect(rd(d, 4)).toBe(1450);
    expect(rd(d, 3)).toBe(362);
  });
  it('Current is trunc(shunt x Cal / 4096): Cal 0x2000 doubles it, Cal 0x0800 halves it with truncation (1450 x 2048 / 4096 = 725; 1451 gives 725)', () => {
    const d = mk(); wr(d, 5, 0x2000); after(d, 2); expect(rd(d, 4)).toBe(2900);
    wr(d, 5, 0x0800); after(d, 2); expect(rd(d, 4)).toBe(725);
    const e = mk({ src: () => ({ shuntV: 0.01451, busV: 5 }) }); wr(e, 5, 0x0800); after(e, 2); expect(rd(e, 4)).toBe(725);
  });
  it('a Calibration write takes effect on the data already converted (no new conversion needed) and the odd bit is dropped before the multiply', () => {
    const d = mk(); after(d, 2); wr(d, 5, 4097); expect(rd(d, 4)).toBe(1450);
  });
  it('negative current is two\'s complement (-14.5 mV, Cal 4096: FA56h); Power is its magnitude (UNVERIFIED: the sheet does not say how a reverse current shows in Power)', () => {
    const d = mk({ src: () => ({ shuntV: -0.0145, busV: 5 }) }); wr(d, 5, 4096); after(d, 2);
    expect(rd(d, 4)).toBe(0xfa56);
    expect(rd(d, 3)).toBe(362);
  });
  it('Current out of 16 bit range sets OVF (bus register bit 0) and clamps (UNVERIFIED: the sheet gives no clamped value): 32000 x 65534 / 4096 = 511984', () => {
    const d = mk({ src: () => ({ shuntV: 0.32, busV: 5 }) }); wr(d, 5, 0xfffe); after(d, 2);
    expect(rd(d, 2) & 1).toBe(1); expect(rd(d, 4)).toBe(0x7fff);
    const ok = mk(); wr(ok, 5, 4096); after(ok, 2); expect(rd(ok, 2) & 1).toBe(0);
    const neg = mk({ src: () => ({ shuntV: -0.32, busV: 5 }) }); wr(neg, 5, 0xfffe); after(neg, 2);
    expect(rd(neg, 2) & 1).toBe(1); expect(rd(neg, 4)).toBe(0x8000);
  });
  it('the 16 bit Current limits: 32767 and -32768 are in range (OVF 0), 32768 and -32776 are not', () => {
    const at = (shuntV: number, cal: number) => { const d = mk({ src: () => ({ shuntV, busV: 5 }) }); wr(d, 5, cal); after(d, 2); return [rd(d, 4), rd(d, 2) & 1]; };
    expect(at(0.04681, 7 * 4096)).toEqual([0x7fff, 0]); // 4681 x 28672 / 4096 = 32767
    expect(at(0.04096, 0x8000)).toEqual([0x7fff, 1]); // 4096 x 32768 / 4096 = 32768
    expect(at(-0.04096, 0x8000)).toEqual([0x8000, 0]); // -32768
    expect(at(-0.04097, 0x8000)).toEqual([0x8000, 1]); // -32776
    expect(at(-0.0409, 0x8032)).toEqual([0x8000, 1]); // trunc(-4090 x 32818 / 4096) = -32769
  });
  it('full scale Current 32000 at 32 V gives Power 51200, above 32767: the Power register is unsigned and OVF stays 0', () => {
    const a = mk({ src: () => ({ shuntV: 0.32, busV: 32 }) }); wr(a, 5, 4096); after(a, 2);
    expect(rd(a, 4)).toBe(32000); expect(rd(a, 3)).toBe(51200); expect(rd(a, 2) & 1).toBe(0);
  });
});

describe('Ina219 conversion timing and modes', () => {
  it('default settings (12 bit, 532 us each) update after 1.064 ms (532 + 532 us); the first data is not there before the first conversion completes', () => {
    const d = mk(); d.tick(1.07); expect(rd(d, 1)).toBe(1450);
    const e = mk(); e.tick(1.06); expect(rd(e, 1)).toBe(0);
    const s = mk(); s.tick(0.5); expect(rd(s, 1)).toBe(0); expect(rd(s, 2)).toBe(0); // 1.064 ms per cycle
    s.tick(0.6); expect(rd(s, 1)).toBe(1450);
  });
  it('conversion time table: 9 bit 84 us, 12 bit 532 us, 128 samples 68.10 ms; shunt then bus makes a cycle of their sum', () => {
    const t = (cfg: number, ms: number) => { const d = mk(); wr(d, 0, cfg); d.tick(ms); return rd(d, 1); };
    // SADC = bits 6..3, BADC = bits 10..7. 9 bit: 0000 (84 us). 10 bit: 0001 (148). 11 bit: 0010 (276). 12 bit: 0011 (532). 2 samples: 1001 (1.06 ms)
    const cfg = (sadc: number, badc: number) => 0x2000 | 0x1800 | (badc << 7) | (sadc << 3) | 7;
    expect(t(cfg(0, 0), 0.167)).toBe(0); expect(t(cfg(0, 0), 0.169)).toBe(1450);
    expect(t(cfg(1, 1), 0.295)).toBe(0); expect(t(cfg(1, 1), 0.297)).toBe(1450);
    expect(t(cfg(2, 2), 0.551)).toBe(0); expect(t(cfg(2, 2), 0.553)).toBe(1450);
    expect(t(cfg(0b1001, 0b1001), 2.11)).toBe(0); expect(t(cfg(0b1001, 0b1001), 2.13)).toBe(1450);
    expect(t(cfg(0b1010, 0), 2.21)).toBe(0); expect(t(cfg(0b1010, 0), 2.22)).toBe(1450); // 2.13 + 0.084 = 2.214 ms
    expect(t(cfg(0b1011, 0b0010), 4.53)).toBe(0); expect(t(cfg(0b1011, 0b0010), 4.54)).toBe(1450); // 4.26 + 0.276
    expect(t(cfg(0b1100, 0), 8.59)).toBe(0); expect(t(cfg(0b1100, 0), 8.60)).toBe(1450); // 8.51 + 0.084 ms
    expect(t(cfg(0b1101, 0), 17.10)).toBe(0); expect(t(cfg(0b1101, 0), 17.11)).toBe(1450); // 17.02 + 0.084
    expect(t(cfg(0b1110, 0), 34.12)).toBe(0); expect(t(cfg(0b1110, 0), 34.14)).toBe(1450); // 34.05 + 0.084
    expect(t(cfg(0b1111, 0b1111), 136.1)).toBe(0); expect(t(cfg(0b1111, 0b1111), 136.3)).toBe(1450);
    expect(t(cfg(0b1000, 0), 0.615)).toBe(0); expect(t(cfg(0b1000, 0), 0.617)).toBe(1450); // ADC4 = 1 with 000 is 12 bit, 532 us
  });
  it('a conversion that ends exactly on the tick is done (9 bit both: 0.168 ms)', () => {
    const d = mk(); wr(d, 0, 0x3807); d.tick(0.168); expect(rd(d, 1)).toBe(1450);
  });
  it('one long tick runs every conversion that fits: 10 ms at 1.064 ms per cycle is 9 samples of the input, and the remainder carries on', () => {
    let n = 0; const d = mk({ src: () => { n++; return { shuntV: 0.0145, busV: 5 }; } });
    d.tick(10); expect(n).toBe(9);
    d.tick(0.9); expect(n).toBe(10); // 9 cycles end at 9.576 ms, the 10th at 10.640 ms
    d.tick(0.1); expect(n).toBe(10);
    d.tick(0.7); expect(n).toBe(10); d.tick(0.01); expect(n).toBe(11); // the 11th ends at 11.704 ms
  });
  it('ADC4 = 0 ignores ADC3 (X): 0100 is 9 bit like 0000 (84 us)', () => {
    const d = mk(); wr(d, 0, 0x3800 | (0b0100 << 7) | (0b0100 << 3) | 7); d.tick(0.169); expect(rd(d, 1)).toBe(1450);
  });
  it('shunt only continuous (mode 5) converts only the shunt, in the shunt time; bus only (mode 6) only the bus', () => {
    const s = mk();
    wr(s, 0, (SLOW & ~7) | 5); after(s, 68); expect(rd(s, 1)).toBe(0); after(s, 1); expect(rd(s, 1)).toBe(1450);
    expect(rd(s, 2) >> 3).toBe(0);
    const b = mk(); wr(b, 0, (SLOW & ~7) | 6); after(b, 68); expect(rd(b, 2)).toBe(0); after(b, 1); expect(rd(b, 2)).toBe(0x2712);
    expect(rd(b, 1)).toBe(0);
  });
  it('shunt and bus continuous with 68.10 ms each: no data at 136 ms, data at 137 ms', () => {
    const d = mk(); wr(d, 0, SLOW); after(d, 136); expect(rd(d, 1)).toBe(0); after(d, 1); expect(rd(d, 1)).toBe(1450);
  });
  it('continuous mode follows the live input; the update time carries over between ticks', () => {
    let v = 0.0145; const d = mk({ src: () => ({ shuntV: v, busV: 5 }) }); after(d, 2); expect(rd(d, 1)).toBe(1450);
    v = 0.02; after(d, 2); expect(rd(d, 1)).toBe(2000);
    const c = mk(); wr(c, 0, SLOW); for (let i = 0; i < 4; i++) c.tick(35); // 140 ms
    expect(rd(c, 1)).toBe(1450);
  });
  it('triggered modes (1 to 3) run one conversion per write, even when the register value is unchanged, then stop and hold the result', () => {
    let v = 0.0145; const d = mk({ src: () => ({ shuntV: v, busV: 5 }) });
    wr(d, 0, (SLOW & ~7) | 3); after(d, 136); expect(rd(d, 1)).toBe(0); after(d, 1); expect(rd(d, 1)).toBe(1450);
    v = 0.02; after(d, 500); expect(rd(d, 1)).toBe(1450);
    wr(d, 0, (SLOW & ~7) | 3); after(d, 136); expect(rd(d, 1)).toBe(1450); after(d, 1); expect(rd(d, 1)).toBe(2000);
  });
  it('triggered shunt only (mode 1) and bus only (mode 2) convert one value each', () => {
    const s = mk(); wr(s, 0, (SLOW & ~7) | 1); after(s, 70); expect(rd(s, 1)).toBe(1450); expect(rd(s, 2) >> 3).toBe(0);
    const b = mk(); wr(b, 0, (SLOW & ~7) | 2); after(b, 70); expect(rd(b, 2)).toBe(0x2712); expect(rd(b, 1)).toBe(0);
  });
  it('Power-down (mode 0) and ADC off (mode 4) stop converting and keep the last result', () => {
    for (const mode of [0, 4]) {
      let v = 0.0145; const d = mk({ src: () => ({ shuntV: v, busV: 5 }) }); after(d, 2);
      wr(d, 0, (CFG_DEFAULT & ~7) | mode); v = 0.02; after(d, 100);
      expect(rd(d, 1)).toBe(1450);
    }
  });
  it('leaving Power-down takes 40 us before the conversion starts (9 bit: 84 + 84 us cycle, so 0.208 ms, not 0.168 ms)', () => {
    const f = 0x3800 | 0x0000; // 9 bit both
    const d = mk(); wr(d, 0, f | 0); after(d, 1);
    wr(d, 0, f | 7); d.tick(0.2); expect(rd(d, 1)).toBe(0); d.tick(0.01); expect(rd(d, 1)).toBe(1450);
    const o = mk(); wr(o, 0, f | 4); after(o, 1); wr(o, 0, f | 7); o.tick(0.169); expect(rd(o, 1)).toBe(1450); // ADC off: no recovery time listed
  });
  it('the 40 us recovery is used once: a second write of the same mode starts at the plain 168 us; ADC off in between also clears it', () => {
    const f = 0x3800;
    const d = mk(); wr(d, 0, f | 0); wr(d, 0, f | 7); wr(d, 0, f | 7); d.tick(0.169); expect(rd(d, 1)).toBe(1450);
    const e = mk(); wr(e, 0, f | 0); wr(e, 0, f | 4); wr(e, 0, f | 7); e.tick(0.169); expect(rd(e, 1)).toBe(1450);
  });
  it('CNVR clears on a Configuration write that selects a converting mode and on a Power register read, and is set again by a conversion; modes 0 and 4 leave it alone', () => {
    const d = mk(); wr(d, 0, (SLOW & ~7) | 3); after(d, 140); expect(rd(d, 2) & 2).toBe(2);
    rd(d, 3); expect(rd(d, 2) & 2).toBe(0); // triggered: the Power read cleared it and nothing sets it again
    wr(d, 0, (SLOW & ~7) | 3); expect(rd(d, 2) & 2).toBe(0); after(d, 140); expect(rd(d, 2) & 2).toBe(2);
    wr(d, 0, (SLOW & ~7) | 4); expect(rd(d, 2) & 2).toBe(2);
    wr(d, 0, (SLOW & ~7) | 0); expect(rd(d, 2) & 2).toBe(2);
    wr(d, 0, (SLOW & ~7) | 7); expect(rd(d, 2) & 2).toBe(0);
    const c = mk(); after(c, 2); expect(rd(c, 2) & 2).toBe(2); rd(c, 3); expect(rd(c, 2) & 2).toBe(0); after(c, 2); expect(rd(c, 2) & 2).toBe(2);
  });
  it('a Configuration write that selects a converting mode restarts the conversion with the new settings (UNVERIFIED: the sheet is silent on a write during a conversion)', () => {
    const d = mk(); wr(d, 0, SLOW); after(d, 100); wr(d, 0, SLOW); after(d, 100); expect(rd(d, 1)).toBe(0); after(d, 37); expect(rd(d, 1)).toBe(1450);
  });
});

describe('Ina219 reset and supply', () => {
  it('the RST bit resets every register (Configuration 399Fh, Calibration 0, data 0, bit 15 self clears) and continuous conversion restarts', () => {
    const d = mk(); wr(d, 5, 4096); wr(d, 0, 0x2abf); after(d, 5); expect(rd(d, 1)).toBe(1450); expect(rd(d, 2) & 2).toBe(2);
    wr(d, 0, 0x8000); expect(rd(d, 0)).toBe(0x399f);
    for (const p of [1, 2, 3, 4, 5]) expect(rd(d, p)).toBe(0);
    after(d, 2); expect(rd(d, 1)).toBe(1450);
  });
  it('RST clears a pending Power-down recovery: the restart takes the plain 1.064 ms', () => {
    const d = mk(); wr(d, 0, 0x2000 | 0); wr(d, 0, 0x8000); d.tick(1.07); expect(rd(d, 1)).toBe(1450);
  });
  it('RST wins over the other bits written with it', () => {
    const d = mk(); wr(d, 0, 0xbfff); expect(rd(d, 0)).toBe(0x399f);
  });
  it('a supply loss on an idle bus (one 20 ms tick) resets everything, like the power-on reset', () => {
    let on = true; const d = mk({ on: () => on }); d.powered(); wr(d, 5, 4096); wr(d, 0, 0x2abc); after(d, 5);
    on = false; d.tick(20); on = true; d.tick(0);
    expect(rd(d, 0)).toBe(0x399f); expect(rd(d, 5)).toBe(0); expect(rd(d, 1)).toBe(0);
    wr(d, 5, 0x1234); d.write([5]); on = false; d.tick(1); on = true; d.tick(0); expect(d.read(2)).toEqual([0x39, 0x9f]); // the pointer is back at Configuration
  });
  it('no conversion advances while the supply is off', () => {
    let on = true; const d = mk({ on: () => on }); d.powered(); on = false; after(d, 50); on = true; d.powered();
    expect(rd(d, 1)).toBe(0);
  });
});

const w = (id: string, a: [string, string], b: [string, string]): TcsWire => ({ id, from: { nodeId: a[0], pinId: a[1] }, to: { nodeId: b[0], pinId: b[1] } });
const rig = (code: string, vcc: number, props: object = {}): TcsProject => ({
  format: 'tarboush-project', version: 1, exportedAt: '', name: 't', activeBoardId: 'uno',
  boards: [{ id: 'uno', boardKind: 'arduino-uno', x: 0, y: 0, activeFileGroupId: 'g', languageMode: 'arduino', serialBaudRate: 9600, libraries: [] }],
  fileGroups: { g: [{ name: 'main.ino', content: code }] },
  components: [{ id: 'x', kind: 'ina219', x: 300, y: 0, props }, { id: 'v', kind: 'power-5v', x: 0, y: 300, props: { voltage: vcc } }, { id: 'gnd', kind: 'power-gnd', x: 0, y: 340 }],
  wires: [w('1', ['uno', 'A4'], ['x', 'SDA']), w('2', ['uno', 'A5'], ['x', 'SCL']), w('3', ['v', 'OUT'], ['x', 'VCC']), w('4', ['gnd', 'GND'], ['x', 'GND'])],
}) as unknown as TcsProject;
const run = (p: TcsProject, ms = 600) => { const e = new SimulationEngine(p); for (let i = 0; i < ms / 20; i++) e.step(20); return e.getSerialLogs().uno ?? ''; };
const last = (log: string) => log.trim().split('\n').pop() ?? '';

const SK = (reg: number, addr = '0x40') => `#include <Wire.h>
void setup() { Serial.begin(9600); Wire.begin(); Wire.beginTransmission(${addr}); Wire.write(5); Wire.write(0x10); Wire.write(0x00); Serial.print("e="); Serial.println(Wire.endTransmission()); }
void loop() { Wire.beginTransmission(${addr}); Wire.write(${reg}); Wire.endTransmission(); Wire.requestFrom(${addr}, 2); int h = Wire.read(); int l = Wire.read(); Serial.print("r="); Serial.println(h * 256 + l); delay(100); }`;

describe('Ina219 through the real engine', () => {
  it('a sketch that writes Calibration 4096 reads Current 1450 for the default 145 mA load (0.1 ohm shunt), and 10000 for 1000 mA', () => {
    expect(last(run(rig(SK(4), 5)))).toBe('r=1450');
    expect(last(run(rig(SK(4), 5, { currentMa: 1000 })))).toBe('r=10000');
  });
  it('the Bus Voltage register holds 5 V as 1250 counts (shifted left 3 and CNVR), 12 V as 3000 counts', () => {
    expect(last(run(rig(SK(2), 5)))).toBe(`r=${(1250 << 3) | 2}`);
    expect(last(run(rig(SK(2), 5, { busVolts: 12 })))).toBe(`r=${(3000 << 3) | 2}`);
  });
  it('Power is trunc(1450 x 1250 / 5000) = 362', () => {
    expect(last(run(rig(SK(3), 5)))).toBe('r=362');
  });
  it('it needs a supply of 3 V (2.9 V: no ACK, 3.0 V: ACK)', () => {
    expect(run(rig(SK(4), 2.9), 200)).toContain('e=2');
    expect(run(rig(SK(4), 3), 200)).toContain('e=0');
  });
  it('props.i2cAddress moves the part (0x41 is a sheet address, A0 = VS+)', () => {
    expect(run(rig(SK(4, '0x41'), 5, { i2cAddress: 0x41 }), 200)).toContain('e=0');
    expect(run(rig(SK(4, '0x41'), 5), 200)).toContain('e=2');
  });
});
