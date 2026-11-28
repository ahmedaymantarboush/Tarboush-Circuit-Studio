// NEC infrared: the waveform a remote sends and a decoder over what a receiver records.
// Written from the SB-Projects NEC page (opened 2026-11-28), https://www.sbprojects.net/knowledge/ir/nec.php: 560 us bursts, bit time 1.125 ms (0) or
// 2.25 ms (1), LSB first, address, inverted address, command, inverted command, 9 ms burst + 4.5 ms space header, a final 560 us burst, a repeat frame
// (9 ms burst, 2.25 ms space, 560 us burst) every 110 ms while the key is held, and the extended form with a 16-bit address and no inverse byte.
// Provenance: the decoder below is derived from that NEC page. Its 25 % tolerance is this project's choice. Facts taken from Arduino-IRremote
// (MIT, opened 2026-11-28; no library code is retained) so that sketches behave the same: the 50 us record resolution, a record that starts with a
// gap entry followed by the marks and spaces, and the 8000 us silence after which decode() is true (RECORD_GAP_MICROS in IRReceive.hpp). The first
// version of this decoder followed the control flow of that library's ir_NEC.hpp and was replaced; it is not claimed to be proven independent.
// The Apple and Onkyo variants are not decoded: the NEC page does not define them.

export const NEC_REPEAT_PERIOD_US = 110000;
/** decode() is true only after this much silence follows the last burst (a fact taken from IRReceive.hpp, RECORD_GAP_MICROS). */
export const NEC_GAP_US = 8000;
const TICK_US = 50;
const MARK = 560;
const ZERO_SPACE = 565; // 1.125 ms bit time minus the 560 us burst
const ONE_SPACE = 1690; // 2.25 ms bit time minus the 560 us burst
const rev8 = (v: number) => { let r = 0; for (let i = 0; i < 8; i++) r |= ((v >> i) & 1) << (7 - i); return r; };

/** Marks and spaces in microseconds, starting with a mark: header, 32 bits, stop mark (67 entries). `extended` sends a 16-bit address with no inverse byte. */
export function necFrame(address: number, command: number, extended = false): number[] {
  const bytes = extended ? [address & 0xff, (address >> 8) & 0xff, command & 0xff, ~command & 0xff] : [address & 0xff, ~address & 0xff, command & 0xff, ~command & 0xff];
  const out = [9000, 4500];
  for (const b of bytes) for (let i = 0; i < 8; i++) out.push(MARK, (b >> i) & 1 ? ONE_SPACE : ZERO_SPACE);
  out.push(MARK);
  return out;
}
export function necRepeatFrame(): number[] { return [9000, 2250, MARK]; }

/** The 32-bit value older IRremote versions print for a button (first bit sent is the top bit), as the catalog lists them ("0xFF30CF (1)"): 8-bit address and command, or null. */
export function parseNecCode(text: string): { address: number; command: number; value: number } | null {
  const m = /0x([0-9a-f]{1,8})\b/i.exec(text);
  if (!m) return null;
  const value = parseInt(m[1], 16) >>> 0;
  const b = [value >>> 24, (value >>> 16) & 0xff, (value >>> 8) & 0xff, value & 0xff];
  if (((b[0] ^ b[1]) & 0xff) !== 0xff || ((b[2] ^ b[3]) & 0xff) !== 0xff) return null;
  return { address: rev8(b[0]), command: rev8(b[2]), value };
}

/** The receiver's demodulated output at `tUs` after the frame start: low (false) during a burst, high otherwise. */
export function necLevelAt(frame: number[], tUs: number): boolean {
  if (tUs < 0) return true;
  let t = tUs;
  for (let i = 0; i < frame.length; i++) {
    if (t < frame[i]) return i % 2 === 1;
    t -= frame[i];
  }
  return true;
}

/** The record format sketches see (taken from the library source): the gap entry first, then each mark and space in 50 us ticks. */
export function necRecord(frame: number[]): number[] {
  return [0, ...frame.map((us) => Math.min(255, Math.round(us / TICK_US)))];
}

/** A measured entry (in 50 us ticks) is the nominal time when it is within 25 %. */
const near = (ticks: number, nominalUs: number) => Math.abs(ticks * TICK_US - nominalUs) <= nominalUs * 0.25;

export interface NecDecoded {
  ok: boolean;
  protocol: 'UNKNOWN' | 'NEC';
  address: number;
  command: number;
  /** The 32 decoded bits, first bit sent is bit 0. */
  raw: number;
  repeat: boolean;
}

/** Decodes a record (gap entry, then marks and spaces). `last` is the previous decoded frame: a repeat frame carries its fields. */
export function necDecode(ticks: number[], last: NecDecoded | null): NecDecoded {
  const fail: NecDecoded = { ok: false, protocol: 'UNKNOWN', address: 0, command: 0, raw: 0, repeat: false };
  const e = ticks.slice(1);
  if (e.length === 3) {
    if (!near(e[0], 9000) || !near(e[1], 2250) || !near(e[2], MARK)) return fail;
    return { ok: true, protocol: last ? last.protocol : 'UNKNOWN', address: last?.address ?? 0, command: last?.command ?? 0, raw: last?.raw ?? 0, repeat: true };
  }
  if (e.length !== 67) return fail;
  if (!near(e[0], 9000) || !near(e[1], 4500) || !near(e[66], MARK)) return fail;
  let raw = 0;
  for (let i = 0; i < 32; i++) {
    const mark = e[2 + 2 * i], space = e[3 + 2 * i];
    if (!near(mark, MARK)) return fail;
    if (near(space, ONE_SPACE)) raw |= 1 << i;
    else if (!near(space, ZERO_SPACE)) return fail;
  }
  raw >>>= 0;
  const b0 = raw & 0xff, b1 = (raw >>> 8) & 0xff, b2 = (raw >>> 16) & 0xff, b3 = raw >>> 24;
  if (b3 !== ((~b2) & 0xff)) return fail;
  const address = b1 === ((~b0) & 0xff) ? b0 : b0 | (b1 << 8);
  return { ok: true, protocol: 'NEC', address, command: b2, raw, repeat: false };
}
