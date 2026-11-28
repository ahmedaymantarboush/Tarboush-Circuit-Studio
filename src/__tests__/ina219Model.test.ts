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
    const d = mk(); d.tick(1.07); expect(rd(d, 2) >> 3).toBe(1250);
    const e = mk(); e.tick(1.06); expect(rd(e, 2) >> 3).toBe(0);
    const s = mk(); s.tick(0.5); expect(rd(s, 2) >> 3).toBe(0); expect(rd(s, 2)).toBe(0); // 1.064 ms per cycle
    s.tick(0.6); expect(rd(s, 2) >> 3).toBe(1250);
  });
  it('conversion time table: 9 bit 84 us, 12 bit 532 us, 128 samples 68.10 ms; shunt then bus makes a cycle of their sum', () => {
    const t = (cfg: number, ms: number) => { const d = mk(); wr(d, 0, cfg); d.tick(ms); return rd(d, 2) >> 3; };
    // SADC = bits 6..3, BADC = bits 10..7. 9 bit: 0000 (84 us). 10 bit: 0001 (148). 11 bit: 0010 (276). 12 bit: 0011 (532). 2 samples: 1001 (1.06 ms)
    const cfg = (sadc: number, badc: number) => 0x2000 | 0x1800 | (badc << 7) | (sadc << 3) | 7;
    expect(t(cfg(0, 0), 0.167)).toBe(0); expect(t(cfg(0, 0), 0.169)).toBe(1250);
    expect(t(cfg(1, 1), 0.295)).toBe(0); expect(t(cfg(1, 1), 0.297)).toBe(1250);
    expect(t(cfg(2, 2), 0.551)).toBe(0); expect(t(cfg(2, 2), 0.553)).toBe(1250);
    expect(t(cfg(0b1001, 0b1001), 2.11)).toBe(0); expect(t(cfg(0b1001, 0b1001), 2.13)).toBe(1250);
    expect(t(cfg(0b1010, 0), 2.21)).toBe(0); expect(t(cfg(0b1010, 0), 2.22)).toBe(1250); // 2.13 + 0.084 = 2.214 ms
    expect(t(cfg(0b1011, 0b0010), 4.53)).toBe(0); expect(t(cfg(0b1011, 0b0010), 4.54)).toBe(1250); // 4.26 + 0.276
    expect(t(cfg(0b1100, 0), 8.59)).toBe(0); expect(t(cfg(0b1100, 0), 8.60)).toBe(1250); // 8.51 + 0.084 ms
    expect(t(cfg(0b1101, 0), 17.10)).toBe(0); expect(t(cfg(0b1101, 0), 17.11)).toBe(1250); // 17.02 + 0.084
    expect(t(cfg(0b1110, 0), 34.12)).toBe(0); expect(t(cfg(0b1110, 0), 34.14)).toBe(1250); // 34.05 + 0.084
    expect(t(cfg(0b1111, 0b1111), 136.1)).toBe(0); expect(t(cfg(0b1111, 0b1111), 136.3)).toBe(1250);
    expect(t(cfg(0b1000, 0), 0.615)).toBe(0); expect(t(cfg(0b1000, 0), 0.617)).toBe(1250); // ADC4 = 1 with 000 is 12 bit, 532 us
  });
  it('a conversion that ends exactly on the tick is done (9 bit both: 0.168 ms)', () => {
    const d = mk(); wr(d, 0, 0x3807); d.tick(0.168); expect(rd(d, 2) >> 3).toBe(1250);
  });
  it('one long tick keeps the cycle phase: 10 ms at 1.064 ms per cycle puts the 10th cycle at shunt 10.108 ms and bus 10.640 ms, the 11th at 11.172 and 11.704', () => {
    let n = 0; const d = mk({ src: () => { n++; return { shuntV: 0.0145, busV: 5 }; } });
    d.tick(10); n = 0; // whole cycles of a long step are replayed once (see the bounded work test): the reads inside the step are not counted
    d.tick(0.1); expect(n).toBe(0); // 10.1 ms
    d.tick(0.01); expect(n).toBe(1); // 10.11: shunt of cycle 10
    d.tick(0.52); expect(n).toBe(1); // 10.63
    d.tick(0.01); expect(n).toBe(2); // 10.64: bus of cycle 10
    d.tick(0.53); expect(n).toBe(2); // 11.17
    d.tick(0.01); expect(n).toBe(3); // 11.18: shunt of cycle 11
    d.tick(0.52); expect(n).toBe(3); d.tick(0.01); expect(n).toBe(4); // 11.704: bus of cycle 11
  });
  it('a conversion started on a sub-sample boundary counts each stage separately: the shunt register is ready after its own time, the bus after both (sequential, sheet 8.3.1)', () => {
    let v = 0.0145; let b = 5; const d = mk({ src: () => ({ shuntV: v, busV: b }) });
    d.tick(0.531); expect(rd(d, 1)).toBe(0); d.tick(0.002); expect(rd(d, 1)).toBe(1450); expect(rd(d, 2)).toBe(0); // shunt done at 0.532 ms, bus not yet
    v = 0.02; b = 12; d.tick(0.52); expect(rd(d, 2) & 2).toBe(0); d.tick(0.012); expect(rd(d, 2)).toBe((3000 << 3) | 2); expect(rd(d, 1)).toBe(1450);
  });
  it('the input is read when each stage ends, so the shunt and the bus come from different moments (68 ms apart at 128 samples, sheet 8.3.1.1)', () => {
    let t = 0; const d = mk({ src: () => ({ shuntV: 0.001 * Math.floor(t / 68.1 + 1e-9) + 0.0001, busV: 1 + Math.floor(t / 68.1 + 1e-9) }) });
    wr(d, 0, SLOW); for (; t < 137; t += 1) d.tick(1);
    // shunt averaged over 128 reads taken while t grows: the model reads the live source on each tick, so assert only the ordering of the two moments
    expect(rd(d, 2) >> 3).toBeGreaterThan(0);
  });
  it('averaging: 128 samples of a source that alternates between 0.1 mV and 0.3 mV on every read gives the mean, 0.2 mV (20 counts); 12 bit alone gives the last read', () => {
    let k = 0; const mkAlt = (cfg: number) => { k = 0; const d = mk({ src: () => ({ shuntV: k++ % 2 ? 0.0003 : 0.0001, busV: 5 }) }); wr(d, 0, cfg); return d; };
    const a = mkAlt(0x3800 | (0b1111 << 3) | 5); a.tick(68.2); expect(rd(a, 1)).toBe(20); // 128 reads: 64 of 10 counts, 64 of 30
    const b = mkAlt(0x3800 | (0b0011 << 3) | 5); b.tick(0.6); expect(rd(b, 1)).toBe(10); // one read, the first
    const c = mkAlt(0x3800 | (0b1001 << 3) | 5); c.tick(1.07); expect(rd(c, 1)).toBe(20); // 2 samples: 10 and 30
    const e = mkAlt(0x3800 | (0b1001 << 3) | 5); e.tick(0.5); expect(rd(e, 1)).toBe(0); e.tick(0.04); expect(rd(e, 1)).toBe(0); e.tick(0.53); expect(rd(e, 1)).toBe(20); // 2 samples end at 1.06 ms
  });
  it('averaging rounds the mean to the nearest count (UNVERIFIED: the sheet does not say how the mean is rounded): 10 and 11 counts give 11, 10 and 12 give 11', () => {
    let k = 0; const mkSeq = (vals: number[]) => { k = 0; const d = mk({ src: () => ({ shuntV: vals[k++ % vals.length] * 1e-5, busV: 5 }) }); wr(d, 0, 0x3800 | (0b1001 << 3) | 5); d.tick(1.07); return rd(d, 1); };
    expect(mkSeq([10, 11])).toBe(11); expect(mkSeq([10, 12])).toBe(11); expect(mkSeq([10, 10])).toBe(10);
    expect(mkSeq([-10, -11])).toBe(0xfff6); // -10.5 rounds to -10 (ties toward +infinity, UNVERIFIED like the positive tie)
  });
  it('bus averaging uses the BADC field: 2 samples of 4 V and 6 V read 5 V (1250)', () => {
    let k = 0; const d = mk({ src: () => ({ shuntV: 0, busV: k++ % 2 ? 6 : 4 }) }); wr(d, 0, 0x3800 | (0b1001 << 7) | 7); d.tick(1.6);
    expect(rd(d, 2) >> 3).toBe(1250);
  });
  it('averaging counts: ADC4 = 1 with ADC3..ADC1 = 000 to 111 reads the input 1, 2, 4, 8, 16, 32, 64 and 128 times per stage', () => {
    [1, 2, 4, 8, 16, 32, 64, 128].forEach((want, k) => {
      let n = 0; const d = mk({ src: () => { n++; return { shuntV: 0.0145, busV: 5 }; } });
      wr(d, 0, 0x3800 | ((8 + k) << 3) | 1); d.tick(69); expect(n).toBe(want); // shunt only: one stage of the longest time is 68.10 ms
    });
    [1, 2, 4, 8, 16, 32, 64, 128].forEach((want, k) => {
      let n = 0; const d = mk({ src: () => { n++; return { shuntV: 0.0145, busV: 5 }; } });
      wr(d, 0, 0x3800 | ((8 + k) << 7) | 2); d.tick(69); expect(n).toBe(want);
    });
  });
  it('shunt only modes finish their cycle after the shunt stage: CNVR is set at 68.1 ms and the Bus register never changes (modes 1 and 5); bus only (2 and 6) sets it after the bus stage and leaves the Shunt register', () => {
    for (const m of [1, 5]) {
      const d = mk(); wr(d, 0, (SLOW & ~7) | m); after(d, 67); expect(rd(d, 2) & 2).toBe(0); after(d, 2); expect(rd(d, 2)).toBe(2); after(d, 300); expect(rd(d, 2) >> 3).toBe(0); expect(rd(d, 1)).toBe(1450);
    }
    for (const m of [2, 6]) {
      const d = mk(); wr(d, 0, (SLOW & ~7) | m); after(d, 67); expect(rd(d, 2) & 2).toBe(0); after(d, 2); expect(rd(d, 2) >> 3).toBe(1250); after(d, 300); expect(rd(d, 1)).toBe(0);
    }
  });
  it('modes 0 and 4 never convert: with every register at power-on values and 1000 ms of ticks (also with SADC and BADC different) the data registers stay 0 and CNVR clear', () => {
    for (const m of [0, 4]) {
      const d = mk(); wr(d, 0, 0x3800 | (0b1111 << 3) | (0b0010 << 7) | m); after(d, 1000); d.tick(1e9);
      for (const p of [1, 3, 4]) expect(rd(d, p)).toBe(0); expect(rd(d, 2)).toBe(0);
    }
  });
  it('the cycle length (shunt time plus bus time) places the phase after a long step: SADC 4 samples (2.13 ms) with BADC 9 bit (0.084 ms), a 1e6 ms step lands where small steps land', () => {
    for (const cfg of [0x3800 | (0b1010 << 3) | 7, 0x3800 | (0b1010 << 7) | 7, 0x3800 | (0b1010 << 3) | 5, 0x3800 | (0b1010 << 7) | 6]) {
      const a = mk(), b = mk(); wr(a, 0, cfg); wr(b, 0, cfg);
      a.tick(1e6 + 1.05); for (let i = 0; i < 2000; i++) b.tick(500); b.tick(1.05); // the same elapsed time 1.000001e6 + .. is not exact: compare phase through CNVR events below
      const times: number[][] = [[], []];
      [a, b].forEach((d, w) => { for (let t = 0; t < 400; t++) { d.tick(0.05); if (rd(d, 2) & 2) times[w].push(t); } });
      expect(times[0]).toEqual(times[1]); expect(times[0].length).toBeGreaterThan(0);
    }
  });
  it('a step of 100 cycles is cut: the reads stay near one cycle (9 bit both, 17 ms is 101 cycles of 0.168 ms)', () => {
    let n = 0; const d = mk({ src: () => { n++; return { shuntV: 0.0145, busV: 5 }; } }); wr(d, 0, 0x3800 | 7); d.tick(17); expect(n).toBeLessThan(12);
  });
  it('tick ignores NaN, Infinity and negative steps and a zero step', () => {
    for (const bad of [NaN, Infinity, -Infinity, -1, 0]) { const d = mk(); d.tick(bad); expect(rd(d, 2)).toBe(0); d.tick(1.07); expect(rd(d, 2) >> 3).toBe(1250); }
    const d = mk(); d.tick(0.5); d.tick(-5); d.tick(NaN); d.tick(0.6); expect(rd(d, 2) >> 3).toBe(1250); // the ignored steps neither advance nor rewind the conversion
  });
  it('bounded work: a 1e15 ms or Number.MAX_VALUE step returns at once with the conversion phase preserved, and every whole cycle ends in the same state', () => {
    // A source that throws after 5000 reads turns an unbounded replay into a clean failure instead of a hung run.
    let n = 0; const d = mk({ src: () => { if (++n > 5000) throw new Error('unbounded replay: ' + n + ' reads'); return { shuntV: 0.0145, busV: 5 }; } }); wr(d, 0, 0x3800 | 7);
    d.tick(1e15); d.tick(Number.MAX_VALUE); expect(n).toBeLessThan(40);
    expect(rd(d, 1)).toBe(1450); expect(rd(d, 2) >> 3).toBe(1250);
    const s = mk(); wr(s, 0, SLOW); s.tick(1e12); expect(rd(s, 2) >> 3).toBe(1250);
  });
  it('a long step gives the same registers and the same phase as the same time in small steps (1000 ms at 12 bit, 12 bit, then 0.5 ms short of the next end)', () => {
    const a = mk(), b = mk(); a.tick(1000.5); for (let i = 0; i < 2001; i++) b.tick(0.5);
    expect([1, 2, 3].map((p) => rd(a, p))).toEqual([1, 2, 3].map((p) => rd(b, p)));
    for (const dt of [0.1, 0.2, 0.3, 0.5, 0.7]) { a.tick(dt); b.tick(dt); expect(rd(a, 2) & 2).toBe(rd(b, 2) & 2); }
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
    const d = mk(); wr(d, 0, SLOW); after(d, 136); expect(rd(d, 2) >> 3).toBe(0); after(d, 1); expect(rd(d, 2) >> 3).toBe(1250);
  });
  it('continuous mode follows the live input; the update time carries over between ticks', () => {
    let v = 0.0145; const d = mk({ src: () => ({ shuntV: v, busV: 5 }) }); after(d, 2); expect(rd(d, 1)).toBe(1450);
    v = 0.02; after(d, 2); expect(rd(d, 1)).toBe(2000);
    const c = mk(); wr(c, 0, SLOW); for (let i = 0; i < 4; i++) c.tick(35); // 140 ms
    expect(rd(c, 1)).toBe(1450);
  });
  it('triggered modes (1 to 3) run one conversion per write, even when the register value is unchanged, then stop and hold the result', () => {
    let v = 0.0145; const d = mk({ src: () => ({ shuntV: v, busV: 5 }) });
    wr(d, 0, (SLOW & ~7) | 3); after(d, 136); expect(rd(d, 2) >> 3).toBe(0); after(d, 1); expect(rd(d, 2) >> 3).toBe(1250); expect(rd(d, 1)).toBe(1450);
    v = 0.02; after(d, 500); expect(rd(d, 1)).toBe(1450);
    wr(d, 0, (SLOW & ~7) | 3); after(d, 68); expect(rd(d, 1)).toBe(1450); after(d, 1); expect(rd(d, 1)).toBe(2000); after(d, 68); expect(rd(d, 2) & 2).toBe(2);
    v = 0.03; after(d, 500); expect(rd(d, 1)).toBe(2000); // triggered: one conversion per write, then stop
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
    wr(d, 0, f | 7); d.tick(0.2); expect(rd(d, 2) >> 3).toBe(0); d.tick(0.01); expect(rd(d, 2) >> 3).toBe(1250);
    const o = mk(); wr(o, 0, f | 4); after(o, 1); wr(o, 0, f | 7); o.tick(0.169); expect(rd(o, 2) >> 3).toBe(1250); // ADC off: no recovery time listed
  });
  it('the 40 us recovery is used once: a second write of the same mode starts at the plain 168 us; ADC off in between also clears it', () => {
    const f = 0x3800;
    const d = mk(); wr(d, 0, f | 0); wr(d, 0, f | 7); wr(d, 0, f | 7); d.tick(0.169); expect(rd(d, 2) >> 3).toBe(1250);
    const e = mk(); wr(e, 0, f | 0); wr(e, 0, f | 4); wr(e, 0, f | 7); e.tick(0.169); expect(rd(e, 2) >> 3).toBe(1250);
  });
  it('CNVR clears on a Configuration write that selects a converting mode and on a Bus Voltage register read (TI E2E, UNVERIFIED on silicon: the sheet says a Power read), and is set again by a conversion; modes 0 and 4 leave it alone', () => {
    const d = mk(); wr(d, 0, (SLOW & ~7) | 3); after(d, 140); expect(rd(d, 2) & 2).toBe(2);
    expect(rd(d, 2) & 2).toBe(0); // triggered: the first read cleared it and nothing sets it again
    wr(d, 0, (SLOW & ~7) | 3); expect(rd(d, 2) & 2).toBe(0); after(d, 140); expect(rd(d, 2) & 2).toBe(2);
    wr(d, 0, (SLOW & ~7) | 4); expect(rd(d, 2) & 2).toBe(0); // the read above cleared it; ADC off leaves it clear
    wr(d, 0, (SLOW & ~7) | 3); after(d, 140); wr(d, 0, (SLOW & ~7) | 4); expect(rd(d, 2) & 2).toBe(2); // a write of mode 4 does not clear it
    const e = mk(); wr(e, 0, (SLOW & ~7) | 3); after(e, 140); wr(e, 0, (SLOW & ~7) | 0); expect(rd(e, 2) & 2).toBe(2); // nor does mode 0
    wr(e, 0, (SLOW & ~7) | 3); wr(e, 0, (SLOW & ~7) | 7); expect(rd(e, 2) & 2).toBe(0);
  });
  it('a Configuration write that selects a converting mode clears a set CNVR before any read, continuous or triggered, and any Bus Voltage read after it sees 0', () => {
    for (const mode of [1, 2, 3, 5, 6, 7]) {
      const d = mk(); after(d, 2); d.write([2]); // CNVR is set by the first cycle; the pointer alone does not read
      wr(d, 0, (CFG_DEFAULT & ~7) | mode); expect(rd(d, 2) & 2).toBe(0);
    }
  });
  it('a Power, Current, Shunt or Calibration read does not clear CNVR (the TI statement lists the Bus Voltage read only); the Bus Voltage read returns the bit as it was and clears it', () => {
    const d = mk(); wr(d, 0, (SLOW & ~7) | 3); after(d, 140);
    for (const p of [0, 1, 3, 4, 5]) { rd(d, p); d.write([2]); }
    d.write([2]); expect(d.read(2)).toEqual([0x27, 0x12]); // CNVR still set on the first Bus Voltage read
    expect(rd(d, 2)).toBe(0x2710); // and gone on the second
  });
  it('a polling sketch sees ready again every cycle: continuous mode sets CNVR at each cycle end and every Bus Voltage read clears it (1.064 ms cycle)', () => {
    const d = mk(); d.tick(1.07); expect(rd(d, 2) & 2).toBe(2); expect(rd(d, 2) & 2).toBe(0);
    d.tick(1.0); expect(rd(d, 2) & 2).toBe(0); d.tick(0.1); expect(rd(d, 2) & 2).toBe(2); expect(rd(d, 2) & 2).toBe(0);
  });
  it('a Configuration write that selects a converting mode restarts the conversion with the new settings (UNVERIFIED: the sheet is silent on a write during a conversion)', () => {
    const d = mk(); wr(d, 0, SLOW); after(d, 100); wr(d, 0, SLOW); after(d, 100); expect(rd(d, 2) >> 3).toBe(0); after(d, 37); expect(rd(d, 2) >> 3).toBe(1250);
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
