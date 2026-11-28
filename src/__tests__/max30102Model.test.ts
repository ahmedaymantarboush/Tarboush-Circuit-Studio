// MAX30102 (Maxim 19-7740 Rev 1, 10/18, https://download.mikroe.com/documents/datasheets/MAX30102_datasheet.pdf): register map, FIFO text, Tables 3, 4, 7, 9, 11, 12.
// Notes in docs/validation/max30102.md. The sheet gives no sample values: the waveform tests check the model's own definition (UNVERIFIED, illustrative).
import { describe, expect, it } from 'vitest';
import { SimulationEngine } from '../simulation/simulationEngine';
import { Max30102 } from '../simulation/devices/i2c';
import type { TcsProject, TcsWire } from '../types/circuit';

type Src = { bpm: number; spo2: number };
const mk = (o: { src?: () => Src; on?: () => boolean } = {}) => { const d = new Max30102(0x57, o.on ?? (() => true), o.src ?? (() => ({ bpm: 60, spo2: 98 }))); d.powered(); return d; };
const rd = (d: Max30102, reg: number, n = 1) => { d.write([reg]); return d.read(n); };
const wr = (d: Max30102, reg: number, ...v: number[]) => d.write([reg, ...v]);
const cfg = (sr: number, pw: number, rge = 0) => (rge << 5) | (sr << 2) | pw;
/** One sample: 3 bytes per channel, 18 bit value in the low 18 bits (bits 23 to 18 unused). */
const chan = (b: number[], i = 0) => ((b[i] & 3) << 16) | (b[i + 1] << 8) | b[i + 2];
const pop2 = (d: Max30102) => { const b = rd(d, 0x07, 6); return [chan(b, 0), chan(b, 3)]; };
/** Clear the pointers, set the rate, pulse width, amplitude, averaging, then the mode (SpO2 mode 3 by default, 100 Hz, 411 us). */
const start = (d: Max30102, o: { mode?: number; sr?: number; pw?: number; amp?: number; avg?: number; fifo?: number } = {}) => {
  wr(d, 0x04, 0, 0, 0); wr(d, 0x08, ((o.avg ?? 0) << 5) | (o.fifo ?? 0)); wr(d, 0x0a, cfg(o.sr ?? 1, o.pw ?? 3)); wr(d, 0x0c, o.amp ?? 0x40, o.amp ?? 0x40); wr(d, 0x09, o.mode ?? 3);
};
const unread = (d: Max30102) => (rd(d, 0x04)[0] - rd(d, 0x06)[0]) & 31;
const run = (d: Max30102, n: number, ms: number) => { for (let i = 0; i < n; i++) d.tick(ms); };

describe('Max30102 registers', () => {
  it('PART_ID is 15h and read only; the reset values are 0 (reserved 13h to 17h read FFh, Interrupt Status 1 has PWR_RDY after power up)', () => {
    const d = mk(); expect(rd(d, 0xff)).toEqual([0x15]); wr(d, 0xff, 0x33); expect(rd(d, 0xff)).toEqual([0x15]);
    expect(rd(d, 0x00)).toEqual([0x01]); expect(rd(d, 0x00)).toEqual([0]);
    for (const r of [0x01, 0x02, 0x03, 0x04, 0x05, 0x06, 0x07, 0x08, 0x09, 0x0a, 0x0b, 0x0c, 0x0d, 0x0e, 0x0f, 0x11, 0x12, 0x18, 0x1e, 0x1f, 0x20, 0x21, 0x22, 0x2f]) expect(rd(d, r), r.toString(16)).toEqual([0]);
    expect(rd(d, 0x13, 5)).toEqual([0xff, 0xff, 0xff, 0xff, 0xff]);
  });
  it('R/W registers keep the bits the sheet shows: 02h E0h, 03h 02h, 08h FFh, 0Ah 7Fh, 0Ch and 0Dh FFh, 11h and 12h 77h; reserved 0Bh, 0Eh, 0Fh, 13h to 17h, 22h to 2Fh store the byte', () => {
    const d = mk();
    for (const [r, m] of [[0x02, 0xe0], [0x03, 0x02], [0x08, 0xff], [0x0c, 0xff], [0x0d, 0xff], [0x11, 0x77], [0x12, 0x77]]) { wr(d, r, 0xff); expect(rd(d, r), r.toString(16)).toEqual([m]); }
    for (const r of [0x0b, 0x0e, 0x0f, 0x13, 0x17, 0x22, 0x2f]) { wr(d, r, 0xa5); expect(rd(d, r), r.toString(16)).toEqual([0xa5]); }
    wr(d, 0x04, 0xff); expect(rd(d, 0x04)).toEqual([0]); // WR_PTR is writable only in modes 2, 3 and 7
  });
  it('0Ah keeps bit 7 as 0 and SR bits as written when the pulse width allows them', () => {
    const d = mk(); wr(d, 0x0a, 0xff); expect(rd(d, 0x0a)).toEqual([cfg(3, 3, 3)]); // SR 7 at 411 us is cut back to 3 (400 Hz)
    wr(d, 0x0a, 0x80 | cfg(2, 0)); expect(rd(d, 0x0a)).toEqual([cfg(2, 0)]);
  });
  it('registers 18h to 1Eh and the revision register ignore writes; addresses with no register read 0 and take no write', () => {
    const d = mk(); for (const r of [0x18, 0x1e, 0x1f, 0x20, 0xfe, 0x30, 0x7f]) { wr(d, r, 0x55); expect(rd(d, r), r.toString(16)).toEqual([0]); }
  });
  it('a burst read walks the pointer up; FIFO_DATA (07h) does not move it; reading past FFh stays on FFh', () => {
    const d = mk(); wr(d, 0x0c, 0x11, 0x22); expect(rd(d, 0x0c, 2)).toEqual([0x11, 0x22]);
    wr(d, 0x08, 0x5a); expect(rd(d, 0x06, 3)).toEqual([0, 0, 0]); // 06h, 07h (empty), then 07h again: not 08h (5Ah)
    expect(rd(d, 0xfe, 4)).toEqual([0, 0x15, 0x15, 0x15]);
  });
  it('a multi byte write walks the pointer (0Ch then 0Dh); FIFO_DATA writes are ignored', () => {
    const d = mk(); wr(d, 0x0c, 1, 2); expect(rd(d, 0x0c, 2)).toEqual([1, 2]); wr(d, 0x07, 9); expect(rd(d, 0x07)).toEqual([0]);
  });
});

describe('Max30102 power, reset and shutdown', () => {
  it('RESET returns the registers to power on, clears itself and raises no PWR_RDY', () => {
    const d = mk(); rd(d, 0x00); wr(d, 0x0c, 0x77); wr(d, 0x02, 0xe0); wr(d, 0x09, 0x03); expect(rd(d, 0x09)).toEqual([0x03]); wr(d, 0x09, 0x40); // RESET reads back 0 at once
    expect(rd(d, 0x0c)).toEqual([0]); expect(rd(d, 0x02)).toEqual([0]); expect(rd(d, 0x09)).toEqual([0]); expect(rd(d, 0x00)).toEqual([0]);
  });
  it('RESET clears the FIFO, the pointers and a running temperature conversion', () => {
    const d = mk(); start(d); run(d, 3, 10); wr(d, 0x21, 1); wr(d, 0x09, 0x40);
    expect(rd(d, 0x04, 3)).toEqual([0, 0, 0]); expect(rd(d, 0x21)).toEqual([0]); d.tick(100); expect(rd(d, 0x01)).toEqual([0]);
  });
  it('RESET written together with other mode bits still resets (mode back to 0); SHDN also clears Interrupt Status 2', () => {
    const d = mk(); wr(d, 0x09, 3); wr(d, 0x09, 0x43); expect(rd(d, 0x09)).toEqual([0]);
    const e = mk(); wr(e, 0x21, 1); e.tick(29); wr(e, 0x09, 0x80); expect(rd(e, 0x01)).toEqual([0]);
  });
  it('SHDN keeps every register, clears the interrupts and stops sampling until it is cleared', () => {
    const d = mk(); start(d); run(d, 3, 10); expect(unread(d)).toBe(3); wr(d, 0x09, 0x83);
    expect(rd(d, 0x00)).toEqual([0]); expect(rd(d, 0x0c)).toEqual([0x40]); expect(rd(d, 0x0a)).toEqual([cfg(1, 3)]); expect(rd(d, 0x09)).toEqual([0x83]);
    run(d, 5, 10); expect(unread(d)).toBe(3); wr(d, 0x09, 0x03); run(d, 2, 10); expect(unread(d)).toBe(5);
  });
  it('supply loss resets everything and the return of the supply raises PWR_RDY again', () => {
    let on = true; const d = mk({ on: () => on });
    d.powered(); rd(d, 0x00); start(d); run(d, 3, 10); wr(d, 0x0c, 0x55);
    on = false; expect(d.powered()).toBe(false); on = true; expect(d.powered()).toBe(true);
    expect(rd(d, 0x04, 3)).toEqual([0, 0, 0]); expect(rd(d, 0x0c)).toEqual([0]); expect(rd(d, 0x09)).toEqual([0]); expect(rd(d, 0x00)).toEqual([0x01]);
  });
  it('the supply can be absent from the start: no samples are taken and the first power up raises PWR_RDY', () => {
    let on = false; const d = mk({ on: () => on }); d.tick(100); expect(d.powered()).toBe(false); on = true; d.powered(); expect(rd(d, 0x00)).toEqual([0x01]);
  });
  it('an unpowered tick takes no sample', () => {
    let on = true; const d = mk({ on: () => on }); d.powered(); start(d); on = false; d.tick(100); on = true; d.powered(); expect(unread(d)).toBe(0);
  });
});

describe('Max30102 sample rate, averaging and the Table 11 and 12 limits', () => {
  it('Table 3 and the SR codes: one FIFO sample every SMP_AVE / rate (mode 3, 69 us allows up to 1600 Hz)', () => {
    const rate = [50, 100, 200, 400, 800, 1000, 1600]; const avg = [1, 2, 4, 8, 16, 32, 32, 32];
    for (let sr = 0; sr < 7; sr++) for (let a = 0; a < 8; a++) {
      const d = mk(); start(d, { sr, pw: 0, avg: a }); const p = (1000 * avg[a]) / rate[sr];
      d.tick(p - 0.01); expect(unread(d), `${sr} ${a} early`).toBe(0); d.tick(0.02); expect(unread(d), `${sr} ${a} due`).toBe(1);
    }
  });
  it('mode 2 (heart rate) allows 3200 Hz at 69 us; mode 3 does not and writes 1600 Hz (code 6) instead', () => {
    const h = mk(); wr(h, 0x09, 2); wr(h, 0x0a, cfg(7, 0)); expect(rd(h, 0x0a)).toEqual([cfg(7, 0)]);
    const s = mk(); wr(s, 0x09, 3); wr(s, 0x0a, cfg(7, 0)); expect(rd(s, 0x0a)).toEqual([cfg(6, 0)]);
  });
  it('Table 11 (SpO2) highest code per pulse width: 69 us 6, 118 us 5, 215 us 4, 411 us 3; Table 12 (HR): 7, 6, 6, 5', () => {
    for (const mode of [3, 7]) for (let pw = 0; pw < 4; pw++) { const d = mk(); wr(d, 0x09, mode); wr(d, 0x0a, cfg(7, pw)); expect(rd(d, 0x0a)[0] >> 2 & 7, `m${mode} pw${pw}`).toBe([6, 5, 4, 3][pw]); }
    for (let pw = 0; pw < 4; pw++) { const d = mk(); wr(d, 0x09, 2); wr(d, 0x0a, cfg(7, pw)); expect(rd(d, 0x0a)[0] >> 2 & 7, `hr pw${pw}`).toBe([7, 6, 6, 5][pw]); }
  });
  it('a code at or below the limit is kept', () => {
    const d = mk(); wr(d, 0x09, 3); wr(d, 0x0a, cfg(3, 3)); expect(rd(d, 0x0a)).toEqual([cfg(3, 3)]); wr(d, 0x0a, cfg(4, 2)); expect(rd(d, 0x0a)).toEqual([cfg(4, 2)]);
  });
  it('modes 0, 1 and 4 to 6 ("do not use") take no sample', () => {
    for (const m of [0, 1, 4, 5, 6]) { const d = mk(); wr(d, 0x11, 0x21); start(d, { mode: m }); run(d, 5, 10); expect(unread(d), `mode ${m}`).toBe(0); }
  });
  it('3200 Hz (code 7, mode 2, 69 us) is a sample every 0.3125 ms', () => {
    const d = mk(); wr(d, 0x09, 2); wr(d, 0x0a, cfg(7, 0)); d.tick(0.3124); expect(unread(d)).toBe(0); d.tick(0.0002); expect(unread(d)).toBe(1);
  });
  it('a step that would give more than 64 samples is cut at 64 (the FIFO is then full and 32 were lost, OVF_COUNTER saturates)', () => {
    const d = mk(); start(d); d.tick(1000); expect(rd(d, 0x05)).toEqual([0x1f]);
  });
  it('time spent with no active channel or in shutdown does not count toward the next sample', () => {
    const a = mk(); start(a); a.tick(5); wr(a, 0x09, 0); a.tick(5); wr(a, 0x09, 3); a.tick(5); expect(unread(a)).toBe(0); a.tick(5); expect(unread(a)).toBe(1);
    const b = mk(); start(b); b.tick(5); wr(b, 0x09, 0x83); b.tick(5); wr(b, 0x09, 3); b.tick(5); expect(unread(b)).toBe(0);
  });
});

describe('Max30102 FIFO', () => {
  it('mode 3 samples are 6 bytes (red then IR); mode 2 samples are 3 bytes (red only)', () => {
    const d = mk(); start(d); run(d, 3, 10); const all = rd(d, 0x07, 18); expect(unread(d)).toBe(0); const e = mk(); start(e); run(e, 3, 10);
    expect([rd(e, 0x07, 6), rd(e, 0x07, 6), rd(e, 0x07, 6)].flat()).toEqual(all);
    const h = mk(); start(h, { mode: 2 }); run(h, 3, 10); const hall = rd(h, 0x07, 9); const g = mk(); start(g, { mode: 2 }); run(g, 3, 10);
    expect([rd(g, 0x07, 3), rd(g, 0x07, 3), rd(g, 0x07, 3)].flat()).toEqual(hall); expect(unread(g)).toBe(0);
    const k = mk(); start(k, { mode: 2 }); run(k, 3, 10); rd(k, 0x07, 3); expect(unread(k)).toBe(2);
  });
  it('the read pointer moves after the first byte of a sample, and one transaction still gets the whole sample', () => {
    const d = mk(); start(d); run(d, 2, 10); d.write([0x07]); const a = d.read(1); expect(rd(d, 0x06)).toEqual([1]);
    const e = mk(); start(e); run(e, 2, 10); const whole = rd(e, 0x07, 6); expect(a[0]).toBe(whole[0]); expect(rd(e, 0x06)).toEqual([1]);
  });
  it('FIFO_DATA bytes are the low 18 bits of the channel, left justified by resolution: at 15 bits the lowest 3 bits are 0', () => {
    const d = mk(); start(d, { pw: 0, amp: 0xff }); run(d, 4, 10); for (let i = 0; i < 4; i++) { const b = rd(d, 0x07, 6); expect(b[0] & 0xfc).toBe(0); expect(b[5] & 7).toBe(0); expect(b[2] & 7).toBe(0); }
  });
  it('17 bit resolution (215 us) leaves the lowest bit clear; 18 bit (411 us) uses it', () => {
    const odd = (pw: number) => { const d = mk(); start(d, { pw, amp: 0x41, sr: 1 }); let o = 0; for (let i = 0; i < 20; i++) { d.tick(10); o |= pop2(d)[0] & 1; } return o; };
    expect(odd(2)).toBe(0); expect(odd(3)).toBe(1);
  });
  it('mode 2 uses LED1 (red), not LED2: with LED1 at 40h and LED2 at C0h the value is the 40h level', () => {
    const d = mk(); start(d, { mode: 2 }); wr(d, 0x0c, 0x40, 0xc0); const v: number[] = []; for (let i = 0; i < 100; i++) { d.tick(10); v.push(chan(rd(d, 0x07, 3))); }
    expect(Math.abs(v.reduce((a, b) => a + b, 0) / 100 - 32897)).toBeLessThan(2);
  });
  it('after a rollover all 32 samples can be read and then the FIFO is empty', () => {
    const d = mk(); start(d, { fifo: 0x10 }); run(d, 33, 10); for (let i = 0; i < 32; i++) rd(d, 0x07, 6); expect(rd(d, 0x06)).toEqual([1]);
    expect(rd(d, 0x07, 6)).toEqual([0, 0, 0, 0, 0, 0]); expect(rd(d, 0x06)).toEqual([1]);
  });
  it('a write to FIFO_WR_PTR or FIFO_RD_PTR moves the unread count with it: a pointer written ahead reads zero words and advances', () => {
    const d = mk(); wr(d, 0x09, 3); wr(d, 0x04, 3); expect(rd(d, 0x07, 18)).toEqual(new Array(18).fill(0)); expect(rd(d, 0x06)).toEqual([3]); expect(rd(d, 0x07, 6)).toEqual(new Array(6).fill(0)); expect(rd(d, 0x06)).toEqual([3]);
    const e = mk(); start(e); run(e, 3, 10); wr(e, 0x06, 2); rd(e, 0x07, 6); expect(rd(e, 0x06)).toEqual([3]); rd(e, 0x07, 6); expect(rd(e, 0x06)).toEqual([3]);
  });
  it('FIFO_WR_PTR is not writable in modes 0, 1 and 4 to 6', () => {
    for (const m of [0, 1, 4, 5, 6]) { const d = mk(); wr(d, 0x09, m); wr(d, 0x04, 5); expect(rd(d, 0x04), `mode ${m}`).toEqual([0]); }
  });
  it('mode 7 uses SLOT1 to SLOT4: 001 red, 010 IR; 000, 011, 100 and the reserved codes end the list; each slot is 3 bytes', () => {
    const size = (r11: number, r12: number) => {
      for (let k = 1; k <= 30; k++) { const d = mk(); start(d, { mode: 7 }); wr(d, 0x11, r11, r12); run(d, 2, 10); rd(d, 0x07, k); if (unread(d) === 0) return k - 1; }
      return -1;
    };
    expect(size(0x21, 0x00)).toBe(6); expect(size(0x01, 0x00)).toBe(3); expect(size(0x21, 0x21)).toBe(12);
    expect(size(0x31, 0x21)).toBe(3); expect(size(0x41, 0x21)).toBe(3); expect(size(0x51, 0x21)).toBe(3); expect(size(0x61, 0x21)).toBe(3); expect(size(0x71, 0x21)).toBe(3);
    expect(size(0x21, 0x01)).toBe(9); expect(size(0x21, 0x11)).toBe(12);
    for (const [a, b] of [[0x05, 0x00], [0x10, 0x00], [0x00, 0x21], [0x06, 0x00], [0x07, 0x00]]) { const d = mk(); start(d, { mode: 7 }); wr(d, 0x11, a, b); run(d, 3, 10); expect(unread(d), `${a} ${b}`).toBe(0); }
  });
  it('slot order is kept: SLOT1 IR then SLOT2 red puts the IR value first', () => {
    const d = mk(); start(d, { mode: 7 }); wr(d, 0x0c, 0x20, 0xc0); wr(d, 0x11, 0x12); d.tick(10); const b = rd(d, 0x07, 6);
    expect(chan(b, 0)).toBeGreaterThan(chan(b, 3) * 3); // LED2 (0xC0) is much brighter than LED1 (0x20)
  });
  it('PPG_RDY (bit 6) is set by a new sample and cleared by reading FIFO_DATA or the status register', () => {
    const d = mk(); rd(d, 0x00); start(d); d.tick(10); expect(rd(d, 0x00)).toEqual([0x40]); expect(rd(d, 0x00)).toEqual([0]);
    d.tick(10); rd(d, 0x07, 1); expect(rd(d, 0x00)).toEqual([0]);
  });
  it('A_FULL sets when the free space equals FIFO_A_FULL (3 free = 29 unread), once, and the status read clears it', () => {
    const d = mk(); rd(d, 0x00); start(d, { fifo: 3 }); run(d, 28, 10); expect(rd(d, 0x00)[0] & 0x80).toBe(0); d.tick(10);
    expect(rd(d, 0x00)[0] & 0x80).toBe(0x80); d.tick(10); expect(rd(d, 0x00)[0] & 0x80).toBe(0);
  });
  it('A_FULL = 0 sets when all 32 words are unread; F sets at 17 unread', () => {
    const d = mk(); rd(d, 0x00); start(d); run(d, 31, 10); expect(rd(d, 0x00)[0] & 0x80).toBe(0); d.tick(10); expect(rd(d, 0x00)[0] & 0x80).toBe(0x80);
    const e = mk(); rd(e, 0x00); start(e, { fifo: 15 }); run(e, 16, 10); expect(rd(e, 0x00)[0] & 0x80).toBe(0); e.tick(10); expect(rd(e, 0x00)[0] & 0x80).toBe(0x80);
  });
  it('a full FIFO without rollover loses new samples and OVF_COUNTER counts them, saturating at 1Fh; a pop resets it', () => {
    const d = mk(); start(d); run(d, 32, 10); expect(rd(d, 0x04)).toEqual([0]); expect(rd(d, 0x06)).toEqual([0]); expect(rd(d, 0x05)).toEqual([0]);
    run(d, 3, 10); expect(rd(d, 0x05)).toEqual([3]); expect(rd(d, 0x04)).toEqual([0]); run(d, 40, 10); expect(rd(d, 0x05)).toEqual([0x1f]);
    rd(d, 0x07, 6); expect(rd(d, 0x05)).toEqual([0]); expect(rd(d, 0x06)).toEqual([1]);
    d.tick(10); expect(rd(d, 0x04)).toEqual([1]); // there is room again
  });
  it('the lost samples are really lost: the oldest 32 stay and the first sample after a pop is the next live one', () => {
    const a = mk(); const b = mk(); start(a); start(b); const live: number[][] = [];
    for (let i = 0; i < 34; i++) { a.tick(10); b.tick(10); if (i < 33) live.push(pop2(a)); }
    expect(pop2(b)).toEqual(live[0]); // b never drained: its first sample is the first one produced
    expect(rd(b, 0x05)).toEqual([0]); // popped
  });
  it('FIFO_ROLLOVER_EN: the 33rd sample overwrites the oldest, both pointers advance, the FIFO stays at 32 unread (OVF_COUNTER is not changed: UNVERIFIED)', () => {
    const live = mk(); const d = mk(); start(live); start(d, { fifo: 0x10 }); const seen: number[][] = [];
    for (let i = 0; i < 33; i++) { live.tick(10); d.tick(10); seen.push(pop2(live)); }
    expect(rd(d, 0x04)).toEqual([1]); expect(rd(d, 0x06)).toEqual([1]); expect(rd(d, 0x05)).toEqual([0]);
    expect(pop2(d)).toEqual(seen[1]);
  });
  it('an empty FIFO reads 0 and the read pointer does not move (UNVERIFIED: the sheet does not say)', () => {
    const d = mk(); start(d); expect(rd(d, 0x07, 6)).toEqual([0, 0, 0, 0, 0, 0]); expect(rd(d, 0x06)).toEqual([0]);
  });
  it('the read pointer can be written back to read a sample again; WR_PTR is writable in modes 2, 3, 7', () => {
    const d = mk(); start(d); run(d, 2, 10); const first = pop2(d); wr(d, 0x06, 0); expect(pop2(d)).toEqual(first);
    wr(d, 0x04, 9); expect(rd(d, 0x04)).toEqual([9]); expect(unread(d)).toBe(9 - 1);
    wr(d, 0x04, 0x3f); expect(rd(d, 0x04)).toEqual([0x1f]);
    const e = mk(); wr(e, 0x09, 7); wr(e, 0x04, 5); expect(rd(e, 0x04)).toEqual([5]);
    const f = mk(); wr(f, 0x09, 2); wr(f, 0x04, 5); expect(rd(f, 0x04)).toEqual([5]);
    const g = mk(); wr(g, 0x09, 0); wr(g, 0x04, 5); expect(rd(g, 0x04)).toEqual([0]);
  });
  it('OVF_COUNTER and FIFO_RD_PTR are 5 bit R/W', () => {
    const d = mk(); wr(d, 0x05, 0xff); expect(rd(d, 0x05)).toEqual([0x1f]); wr(d, 0x06, 0xff); expect(rd(d, 0x06)).toEqual([0x1f]);
  });
  it('a mode change keeps the stored samples', () => {
    const d = mk(); start(d); run(d, 3, 10); wr(d, 0x09, 0); expect(unread(d)).toBe(3); rd(d, 0x07, 6); expect(unread(d)).toBe(2);
  });
});

describe('Max30102 die temperature', () => {
  it('TEMP_EN starts a conversion that ends after 29 ms: TFRAC and TINT hold the result, TEMP_EN clears, DIE_TEMP_RDY sets', () => {
    const d = mk(); wr(d, 0x21, 1); expect(rd(d, 0x21)).toEqual([1]); d.tick(28); expect(rd(d, 0x21)).toEqual([1]); expect(rd(d, 0x01)).toEqual([0]); expect(rd(d, 0x1f)).toEqual([0]);
    d.tick(1); expect(rd(d, 0x21)).toEqual([0]); expect(rd(d, 0x01)).toEqual([2]);
    expect(rd(d, 0x1f)).toEqual([30]); expect(rd(d, 0x20)).toEqual([4]); // 30 + 4 x 0.0625 = 30.25 C (UNVERIFIED: the sheet gives no value)
  });
  it('writing 0 to TEMP_EN starts nothing', () => {
    const d = mk(); wr(d, 0x21, 0); d.tick(100); expect(rd(d, 0x01)).toEqual([0]); expect(rd(d, 0x1f)).toEqual([0]);
  });
  it('reading TFRAC clears DIE_TEMP_RDY too; reading status 2 clears it once', () => {
    const d = mk(); wr(d, 0x21, 1); d.tick(29); rd(d, 0x20); expect(rd(d, 0x01)).toEqual([0]);
    wr(d, 0x21, 1); d.tick(29); expect(rd(d, 0x01)).toEqual([2]); expect(rd(d, 0x01)).toEqual([0]);
  });
  it('TEMP_EN written again during a conversion does not restart it; it works while sampling and in mode 0', () => {
    const d = mk(); wr(d, 0x21, 1); d.tick(20); wr(d, 0x21, 1); d.tick(9); expect(rd(d, 0x21)).toEqual([0]);
    const e = mk(); start(e); wr(e, 0x21, 1); e.tick(29); expect(rd(e, 0x01)).toEqual([2]);
  });
  it('a conversion does not run in shutdown', () => {
    const d = mk(); wr(d, 0x09, 0x80); wr(d, 0x21, 1); d.tick(100); expect(rd(d, 0x01)).toEqual([0]); wr(d, 0x09, 0); d.tick(29); expect(rd(d, 0x01)).toEqual([2]);
  });
});

describe('Max30102 synthetic signal (the model own definition, UNVERIFIED)', () => {
  /** n consecutive FIFO samples at 100 Hz in mode 3. */
  const grab = (src: () => Src, n: number, o: { amp?: number; pw?: number } = {}) => {
    const d = mk({ src }); start(d, { amp: o.amp, pw: o.pw ?? 3 }); const red: number[] = []; const ir: number[] = [];
    for (let i = 0; i < n; i++) { d.tick(10); const [r, x] = pop2(d); red.push(r); ir.push(x); }
    return { red, ir };
  };
  const mean = (a: number[]) => a.reduce((s, v) => s + v, 0) / a.length;
  it('the mean over whole cycles is the LED level: amplitude 40h is 0.5 x 64/255 of full scale (32897 of 18 bit)', () => {
    const { red, ir } = grab(() => ({ bpm: 60, spo2: 98 }), 100);
    expect(Math.abs(mean(red) - 32897)).toBeLessThan(2); expect(Math.abs(mean(ir) - 32897)).toBeLessThan(2);
  });
  it('amplitude 0 reads 0 and amplitude FFh reads half scale', () => {
    expect(grab(() => ({ bpm: 60, spo2: 98 }), 5, { amp: 0 }).red).toEqual([0, 0, 0, 0, 0]);
    const f = grab(() => ({ bpm: 60, spo2: 98 }), 100, { amp: 0xff }); expect(Math.abs(mean(f.ir) - 131072)).toBeLessThan(4);
  });
  it('the 15 bit resolution gives the same level as 18 bit (full scale follows the width)', () => {
    const { red } = grab(() => ({ bpm: 60, spo2: 98 }), 100, { pw: 0 }); expect(Math.abs(mean(red) - 32897)).toBeLessThan(10);
  });
  it('IR modulation is 2 percent of the level (peak to peak 4 percent)', () => {
    const { ir } = grab(() => ({ bpm: 60, spo2: 98 }), 100); const pp = (Math.max(...ir) - Math.min(...ir)) / mean(ir); expect(Math.abs(pp - 0.04)).toBeLessThan(0.002);
  });
  it('bpm is held at 300 and a nonfinite spo2 reads as 98', () => {
    expect(grab(() => ({ bpm: 5000, spo2: 98 }), 60)).toEqual(grab(() => ({ bpm: 300, spo2: 98 }), 60));
    expect(grab(() => ({ bpm: 60, spo2: NaN }), 60)).toEqual(grab(() => ({ bpm: 60, spo2: 98 }), 60));
  });
  it('the pulse rate is the bpm prop: 90 bpm gives 3 beats in 2.1 s', () => {
    const { ir } = grab(() => ({ bpm: 90, spo2: 98 }), 210); const m = mean(ir); let up = 0;
    for (let i = 1; i < ir.length; i++) if (ir[i - 1] < m && ir[i] >= m) up++;
    expect(up).toBe(3);
  });
  it('the red to IR modulation ratio R gives the spo2 prop through 110 - 25 R (a common empirical line, not from the sheet): 90 and 98 read back within 1 point', () => {
    for (const s of [90, 98, 100]) {
      const { red, ir } = grab(() => ({ bpm: 60, spo2: s }), 100); const ac = (a: number[]) => Math.max(...a) - Math.min(...a);
      const R = (ac(red) / mean(red)) / (ac(ir) / mean(ir)); expect(Math.abs(110 - 25 * R - s), `spo2 ${s}`).toBeLessThan(1);
    }
  });
  it('a nonfinite or negative bpm gives a flat signal; spo2 above 100 is held at 100', () => {
    for (const bpm of [NaN, -5, Infinity]) { const { ir } = grab(() => ({ bpm, spo2: 98 }), 20); expect(Math.max(...ir) - Math.min(...ir), `${bpm}`).toBeLessThan(2); }
    const a = grab(() => ({ bpm: 60, spo2: 500 }), 100); const b = grab(() => ({ bpm: 60, spo2: 100 }), 100); expect(a.red).toEqual(b.red);
  });
  it('the signal never leaves the 18 bit range', () => {
    const { red, ir } = grab(() => ({ bpm: 60, spo2: 0 }), 100, { amp: 0xff }); for (const v of [...red, ...ir]) { expect(v).toBeGreaterThanOrEqual(0); expect(v).toBeLessThan(262144); }
  });
});

describe('Max30102 time steps', () => {
  it('nonfinite and negative steps are ignored', () => {
    const d = mk(); start(d); for (const dt of [NaN, -10, Infinity, 0]) d.tick(dt); expect(unread(d)).toBe(0); d.tick(10); expect(unread(d)).toBe(1);
  });
  it('Number.MAX_VALUE steps stay bounded (at most 64 samples per step) and sampling resumes normally', () => {
    const d = mk(); start(d, { fifo: 0x10 }); d.tick(Number.MAX_VALUE); d.tick(Number.MAX_VALUE); expect(rd(d, 0x05)).toEqual([0]);
    for (const v of pop2(d)) { expect(Number.isInteger(v)).toBe(true); expect(v).toBeLessThan(262144); }
    wr(d, 0x04, 0, 0, 0); d.tick(10); expect(unread(d)).toBe(1);
  });
});

const w = (id: string, a: [string, string], b: [string, string]): TcsWire => ({ id, from: { nodeId: a[0], pinId: a[1] }, to: { nodeId: b[0], pinId: b[1] } });
const rig = (code: string, vin: number, props: object = {}, wired = true): TcsProject => ({
  format: 'tarboush-project', version: 1, exportedAt: '', name: 't', activeBoardId: 'uno',
  boards: [{ id: 'uno', boardKind: 'arduino-uno', x: 0, y: 0, activeFileGroupId: 'g', languageMode: 'arduino', serialBaudRate: 9600, libraries: [] }],
  fileGroups: { g: [{ name: 'main.ino', content: code }] },
  components: [{ id: 'x', kind: 'max30102', x: 300, y: 0, props }, { id: 'v', kind: 'power-5v', x: 0, y: 300, props: { voltage: vin } }, { id: 'gnd', kind: 'power-gnd', x: 0, y: 340 }],
  wires: [w('1', ['uno', 'A4'], ['x', 'SDA']), w('2', ['uno', 'A5'], ['x', 'SCL']), w('3', ['v', 'OUT'], ['x', 'VIN']), w('4', ['gnd', 'GND'], ['x', 'GND'])].slice(0, wired ? 4 : 2),
}) as unknown as TcsProject;
const runEngine = (p: TcsProject, ms = 600) => { const e = new SimulationEngine(p); for (let i = 0; i < ms / 20; i++) e.step(20); return e.getSerialLogs().uno ?? ''; };
const last = (log: string) => log.trim().split('\n').pop() ?? '';

const SK = `#include <Wire.h>
void wreg(int r, int v) { Wire.beginTransmission(0x57); Wire.write(r); Wire.write(v); Wire.endTransmission(); }
int rreg(int r) { Wire.beginTransmission(0x57); Wire.write(r); Wire.endTransmission(); Wire.requestFrom(0x57, 1); return Wire.read(); }
void setup() { Serial.begin(9600); Wire.begin(); wreg(0x09, 0x40); wreg(0x0A, 0x27); wreg(0x0C, 0x40); wreg(0x0D, 0x40); wreg(0x09, 0x03); }
void loop() { wreg(0x04, 0); wreg(0x06, 0); delay(100); Wire.beginTransmission(0x57); Serial.print("e="); Serial.print(Wire.endTransmission()); Serial.print(" id="); Serial.print(rreg(0xFF));
  Serial.print(" n="); Serial.println((rreg(0x04) - rreg(0x06)) & 31); }`;

describe('Max30102 through the real engine', () => {
  it('a sketch reads PART_ID 21 and sees samples accumulate at 100 Hz (VIN 5 V, SDA and SCL wired)', () => {
    const l = last(runEngine(rig(SK, 5)));
    expect(l.startsWith('e=0 id=21 n=')).toBe(true); expect(Number(l.split('n=')[1])).toBeGreaterThanOrEqual(5); expect(Number(l.split('n=')[1])).toBeLessThanOrEqual(12);
  });
  it('without a supply high enough (1 V is below the 1.7 V minimum) the part does not ACK', () => {
    expect(last(runEngine(rig(SK, 1.0))).startsWith('e=0')).toBe(false);
  });
  it('a project with the part and no wires to the bus does not ACK', () => {
    expect(last(runEngine(rig(SK, 5, {}, false))).startsWith('e=0')).toBe(false);
  });
});

describe('Max30102 timing', () => {
  const all = (d: Max30102) => { const n = unread(d); const out: number[][] = []; for (let i = 0; i < n; i++) out.push(pop2(d)); return out; };
  it('the temperature conversion uses the real elapsed time, also at the fastest rate where the optical work cap is 20 ms', () => {
    for (const ms of [29, 1000, 1e9, 1e300]) {
      const d = mk(); wr(d, 0x09, 2); wr(d, 0x0a, 0x1c); wr(d, 0x21, 1); d.tick(ms);
      expect(rd(d, 0x21), `${ms}`).toEqual([0]); expect(rd(d, 0x01)[0] & 2, `${ms} flag`).toBe(2);
    }
    const e = mk(); wr(e, 0x09, 2); wr(e, 0x0a, 0x1c); wr(e, 0x21, 1); e.tick(28.9); expect(rd(e, 0x21)).toEqual([1]); e.tick(0.1); expect(rd(e, 0x21)).toEqual([0]);
  });
  it('a huge step still takes at most 64 samples and the following ticks keep working', () => {
    const d = mk(); start(d, { mode: 2 }); wr(d, 0x0a, cfg(7, 0)); d.tick(1e300); expect(rd(d, 0x05)).toEqual([0x1f]); d.tick(1); expect(rd(d, 0x05)[0]).toBeGreaterThan(0);
  });
  it('samples of one tick have their own phase: one 20 ms tick equals two 10 ms ticks at 100 Hz', () => {
    const a = mk({ src: () => ({ bpm: 120, spo2: 90 }) }); start(a); a.tick(20);
    const b = mk({ src: () => ({ bpm: 120, spo2: 90 }) }); start(b); b.tick(10); b.tick(10);
    const x = all(a), y = all(b); expect(x).toHaveLength(2); expect(x).toEqual(y); expect(x[0]).not.toEqual(x[1]);
  });
  it('batch equals split inside the cap at 3200 Hz (20 samples in 6.25 ms; FIFO holds 32) and phases advance per sample', () => {
    const a = mk({ src: () => ({ bpm: 200, spo2: 90 }) }); start(a, { mode: 2 }); wr(a, 0x0a, cfg(7, 0)); a.tick(6.25);
    const b = mk({ src: () => ({ bpm: 200, spo2: 90 }) }); start(b, { mode: 2 }); wr(b, 0x0a, cfg(7, 0)); for (let i = 0; i < 5; i++) b.tick(1.25);
    const x = all(a); expect(x).toHaveLength(20); expect(x).toEqual(all(b)); expect(new Set(x.map((s) => s[0])).size).toBeGreaterThan(2);
  });
});
