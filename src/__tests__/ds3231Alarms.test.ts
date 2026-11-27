// DS3231 alarms, Analog Devices / Maxim DS3231 datasheet (https://cdn-shop.adafruit.com/product-files/3013/DS3231.pdf): Alarm 1 registers 07h-0Ah (seconds, minutes, hours,
// day/date), Alarm 2 registers 0Bh-0Dh (minutes, hours, day/date, matches when the seconds are 00). Bit 7 of each is the mask bit (AxMy), bit 6 of the day/date register
// is DY/DT (1 = day of week, 0 = date). Status 0Fh: bit 0 = A1F, bit 1 = A2F, set on a match and cleared only by writing 0 to them.
import { describe, expect, it } from 'vitest';
import { Ds3231 } from '../simulation/devices/i2c';

const bcd = (n: number) => ((Math.floor(n / 10) << 4) | (n % 10));
// 2026-11-27 is a Friday: day-of-week register 6 when Sunday = 1 (the clock's own rule: getUTCDay() + 1)
const mk = (iso = '2026-11-27T10:29:55Z') => new Ds3231(new Date(iso), () => 25);
const status = (d: Ds3231) => { d.write([0x0f]); return d.read(1)[0]; };
const setA1 = (d: Ds3231, s: number, m: number, h: number, dd: number) => d.write([0x07, s, m, h, dd]);
const setA2 = (d: Ds3231, m: number, h: number, dd: number) => d.write([0x0b, m, h, dd]);
const run = (d: Ds3231, sec: number) => { for (let i = 0; i < sec; i++) d.tick(1000); };
const M = 0x80;

describe('Alarm 1', () => {
  it('every second (A1M1-A1M4 all set): the flag is set one second after start', () => {
    const d = mk(); setA1(d, M, M, M, M); expect(status(d) & 1).toBe(0); run(d, 1); expect(status(d) & 1).toBe(1);
  });
  it('seconds match (A1M2-4 set): fires at hh:mm:30 and only then', () => {
    const d = mk('2026-11-27T10:29:25Z'); setA1(d, bcd(30), M, M, M); run(d, 4); expect(status(d) & 1).toBe(0); run(d, 1); expect(status(d) & 1).toBe(1);
  });
  it('minutes and seconds match: 10:30:00 fires, 10:29:00 and 11:30:00 do not matter', () => {
    const d = mk('2026-11-27T10:29:58Z'); setA1(d, bcd(0), bcd(30), M, M); run(d, 1); expect(status(d) & 1).toBe(0); run(d, 1); expect(status(d) & 1).toBe(1);
  });
  it('hours, minutes and seconds match', () => {
    const d = mk('2026-11-27T10:29:58Z'); setA1(d, bcd(0), bcd(30), bcd(11), M); run(d, 2); expect(status(d) & 1).toBe(0); // 10:30:00 is not 11:30:00
    run(d, 3600); expect(status(d) & 1).toBe(1);
  });
  it('12-hour alarm register: 11 PM (bit 6 = 12 h mode, bit 5 = PM) fires at 23:00:00', () => {
    const d = mk('2026-11-27T22:59:58Z'); setA1(d, bcd(0), bcd(0), 0x40 | 0x20 | 0x11, M); run(d, 1); expect(status(d) & 1).toBe(0); run(d, 1); expect(status(d) & 1).toBe(1);
  });
  it('12-hour alarm register: 12 AM is hour 0 and 12 PM is hour 12', () => {
    const am = mk('2026-11-27T23:59:58Z'); setA1(am, bcd(0), bcd(0), 0x40 | 0x12, M); run(am, 2); expect(status(am) & 1).toBe(1);
    const pm = mk('2026-11-27T11:59:58Z'); setA1(pm, bcd(0), bcd(0), 0x40 | 0x20 | 0x12, M); run(pm, 2); expect(status(pm) & 1).toBe(1);
  });
  it('date match (DY/DT = 0): midnight into the 28th fires a date-28 alarm and not a date-29 alarm', () => {
    const d = mk('2026-11-27T23:59:58Z'); setA1(d, bcd(0), bcd(0), bcd(0), bcd(29)); run(d, 2); expect(status(d) & 1).toBe(0);
    const e = mk('2026-11-27T23:59:58Z'); setA1(e, bcd(0), bcd(0), bcd(0), bcd(28)); run(e, 2); expect(status(e) & 1).toBe(1);
  });
  it('day-of-week match (DY/DT = 1): Saturday (7) fires at midnight after Friday, 6 does not', () => {
    const sat = mk('2026-11-27T23:59:58Z'); setA1(sat, bcd(0), bcd(0), bcd(0), 0x40 | 7); run(sat, 2); expect(status(sat) & 1).toBe(1);
    const fri = mk('2026-11-27T23:59:58Z'); setA1(fri, bcd(0), bcd(0), bcd(0), 0x40 | 6); run(fri, 2); expect(status(fri) & 1).toBe(0);
  });
  it('the flag does not set on a non-match, and A2F stays clear', () => {
    const d = mk(); setA1(d, bcd(59), bcd(59), bcd(23), bcd(1)); run(d, 10); expect(status(d) & 3).toBe(0);
  });
});

describe('Alarm 2 (no seconds register: matches when the seconds are 00)', () => {
  it('once per minute (A2M2-4 set): fires at the next :00 second, sets A2F (bit 1) and not A1F', () => {
    const d = mk('2026-11-27T10:29:55Z'); setA2(d, M, M, M); run(d, 4); expect(status(d) & 2).toBe(0); run(d, 1); expect(status(d) & 3).toBe(2);
  });
  it('minutes match: 10:30:00 fires, and not at 10:30:30', () => {
    const d = mk('2026-11-27T10:29:55Z'); setA2(d, bcd(30), M, M); run(d, 4); expect(status(d) & 2).toBe(0); run(d, 1); expect(status(d) & 2).toBe(2);
    const e = mk('2026-11-27T10:30:01Z'); setA2(e, bcd(30), M, M); run(e, 40); expect(status(e) & 2).toBe(0);
  });
  it('day-of-week match in Alarm 2 uses its own DY/DT bit', () => {
    const d = mk('2026-11-27T23:59:58Z'); setA2(d, bcd(0), bcd(0), 0x40 | 7); run(d, 2); expect(status(d) & 2).toBe(2);
  });
});

describe('Status flags', () => {
  it('A1F and A2F clear only by writing 0 to them; writing 1 does not clear them and cannot set them', () => {
    const d = mk(); setA1(d, M, M, M, M); run(d, 1);
    expect(status(d) & 1).toBe(1);
    d.write([0x0f, 0xff]); expect(status(d) & 1).toBe(1); // writing 1s keeps A1F
    d.write([0x0f, 0x00]); expect(status(d) & 1).toBe(0); // writing 0 clears it (and the next second sets it again, so read straight away)
    const e = mk(); e.write([0x0f, 0xff]); expect(status(e) & 3).toBe(0);
  });
  it('a cleared flag is set again by the next match', () => {
    const d = mk(); setA1(d, M, M, M, M); run(d, 1); d.write([0x0f, 0x00]); expect(status(d) & 1).toBe(0); run(d, 1); expect(status(d) & 1).toBe(1);
  });
  it('a 5 second step is checked second by second (a match in the middle is not skipped)', () => {
    const d = mk('2026-11-27T10:29:55Z'); setA1(d, bcd(58), M, M, M); d.tick(5000); expect(status(d) & 1).toBe(1);
  });
  it('setting the time over I2C does not set a flag by itself, and OSF handling is unchanged', () => {
    const d = mk(); d.write([0x00, bcd(0), bcd(0), bcd(0), 1, bcd(1), bcd(1), bcd(26)]); expect(status(d) & 0x83).toBe(0);
  });
});

describe('Long and invalid steps stay bounded and keep intermediate matches', () => {
  const timed = (fn: () => void) => { const t = Date.now(); fn(); return Date.now() - t; };
  it('tick(1e15) returns at once, the clock stays a valid date, and an every-second alarm set before it is flagged', () => {
    const d = mk(); setA1(d, M, M, M, M);
    expect(timed(() => d.tick(1e15))).toBeLessThan(500);
    expect(status(d) & 1).toBe(1);
    d.write([0x00]); const t = d.read(7); expect(t.every((x) => Number.isFinite(x))).toBe(true);
  });
  it('Infinity, -Infinity, NaN, negative and 1e300 steps return at once and change nothing (1e300 is capped, not ignored)', () => {
    for (const dt of [Infinity, -Infinity, NaN, -5000]) {
      const d = mk(); setA1(d, M, M, M, M); d.write([0x00]); const before = d.read(7);
      expect(timed(() => d.tick(dt))).toBeLessThan(200);
      d.write([0x00]); expect(d.read(7)).toEqual(before); expect(status(d) & 1).toBe(0);
    }
    const big = mk(); setA1(big, M, M, M, M); expect(timed(() => big.tick(1e300))).toBeLessThan(500);
    big.write([0x00]); const t = big.read(7); expect(t[5] & 0x1f).toBeGreaterThanOrEqual(1); expect(t[4] & 0x3f).toBeGreaterThanOrEqual(1); // still a real date (month and day are not 0)
  });
  it('a huge step keeps a match in the middle: a date alarm and a day-of-week alarm both flag (a match that is not at the end of the span)', () => {
    const d = mk('2026-11-27T10:29:55Z'); setA1(d, bcd(0), bcd(0), bcd(0), bcd(15)); d.tick(40 * 86400 * 1000); // the 15th of December and of January pass in the step
    expect(status(d) & 1).toBe(1);
    const w = mk('2026-11-27T10:29:55Z'); setA2(w, bcd(30), bcd(12), 0x40 | 2); w.tick(4 * 86400 * 1000); // Monday 12:30 is inside the 4 days (Fri 27 10:29 -> Tue 1 10:29), not at the end
    expect(status(w) & 2).toBe(2);
  });
  it('a step that ends after the match does not flag an alarm whose time was not inside it', () => {
    const d = mk('2026-11-27T10:29:55Z'); setA1(d, bcd(0), bcd(0), bcd(3), bcd(27)); d.tick(3600 * 1000); // 03:00:00 on the 27th is before the start
    expect(status(d) & 1).toBe(0);
  });
  it('a match at the second the step starts from is not counted again (the step covers the seconds after it)', () => {
    const d = mk('2026-11-27T10:29:55Z'); setA1(d, bcd(55), M, M, M); d.tick(1000); expect(status(d) & 1).toBe(0);
    const e = mk('2026-11-27T10:29:55Z'); setA1(e, bcd(56), M, M, M); e.tick(1000); expect(status(e) & 1).toBe(1);
  });
  it('a single long step equals second-by-second stepping for a mid-span match', () => {
    const a = mk('2026-11-27T10:29:55Z'); const b = mk('2026-11-27T10:29:55Z');
    setA1(a, bcd(0), bcd(15), bcd(14), M); setA1(b, bcd(0), bcd(15), bcd(14), M);
    a.tick(5 * 3600 * 1000); run(b, 5 * 3600);
    expect(status(a) & 1).toBe(status(b) & 1); expect(status(a) & 1).toBe(1);
  });
});

describe('Day-of-week register is the one the program wrote (user-defined numbering)', () => {
  // RTClib numbers Monday = 1: Friday is 5. The chip only counts the register up at midnight and wraps 7 to 1.
  const setMon1 = (iso: string, dow: number) => { const d = mk(iso); const t = new Date(iso);
    d.write([0x00, bcd(t.getUTCSeconds()), bcd(t.getUTCMinutes()), bcd(t.getUTCHours()), dow, bcd(t.getUTCDate()), bcd(t.getUTCMonth() + 1), bcd(t.getUTCFullYear() % 100)]); return d; };
  it('with Monday = 1, an alarm on day 6 fires at midnight after Friday (5) and an alarm on day 7 does not', () => {
    const six = setMon1('2026-11-27T23:59:58Z', 5); setA1(six, bcd(0), bcd(0), bcd(0), 0x40 | 6); run(six, 2); expect(status(six) & 1).toBe(1);
    const seven = setMon1('2026-11-27T23:59:58Z', 5); setA1(seven, bcd(0), bcd(0), bcd(0), 0x40 | 7); run(seven, 2); expect(status(seven) & 1).toBe(0);
  });
  it('the register counts up at midnight, wraps 7 to 1, and a long step moves it by the days crossed', () => {
    const d = setMon1('2026-11-29T23:59:58Z', 7); run(d, 2); d.write([0x03]); expect(d.read(1)[0]).toBe(1);
    const e = setMon1('2026-11-27T12:00:00Z', 5); e.tick(10 * 86400 * 1000); e.write([0x03]); expect(e.read(1)[0]).toBe(1 + ((5 - 1 + 10) % 7)); // 5 + 10 days = 15 -> 1
  });
  it('a long step honours the written numbering for an alarm in the middle of it', () => {
    const d = setMon1('2026-11-27T10:00:00Z', 5); setA2(d, bcd(0), bcd(8), 0x40 | 1); d.tick(5 * 86400 * 1000); expect(status(d) & 2).toBe(2); // day 1 = Monday 8:00 on Nov 30
  });
  it('an illogical day value (0 or 8) is ignored', () => {
    const d = mk(); d.write([0x03, 0]); d.write([0x03]); expect(d.read(1)[0]).toBe(6); d.write([0x03, 8]); d.write([0x03]); expect(d.read(1)[0]).toBe(6);
  });
});

describe('The alarm scan is capped at one year of days', () => {
  it('the cap is 366 days (a year and a leap day), not more', () => { expect(Ds3231.ALARM_SCAN_DAYS).toBe(366); });
  it('a date-31 alarm from a start in February still flags inside a 400-day step (the cap does not cut a real match)', () => {
    const d = mk('2026-02-01T00:00:00Z'); setA1(d, bcd(0), bcd(0), bcd(0), bcd(31)); d.tick(400 * 86400 * 1000); expect(status(d) & 1).toBe(1);
  });
  it('a never-matching alarm (date 00) over the largest step finishes quickly and does not flag', () => {
    const d = mk(); setA1(d, bcd(0), bcd(0), bcd(0), 0x00); const t = Date.now(); d.tick(1e15); expect(Date.now() - t).toBeLessThan(500); expect(status(d) & 1).toBe(0);
  });
});
