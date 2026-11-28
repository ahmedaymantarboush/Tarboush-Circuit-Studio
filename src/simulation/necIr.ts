// NEC infrared: the waveform a remote sends and the decoder the Arduino-IRremote library runs over what a receiver records.
// Sources (opened 2026-11-28):
//  - Remote side: SB-Projects NEC page, https://www.sbprojects.net/knowledge/ir/nec.php. 560 us bursts, bit time 1.125 ms (0) or 2.25 ms (1), LSB first,
//    address then inverted address then command then inverted command, 9 ms burst + 4.5 ms space header, a final 560 us burst, a repeat frame
//    (9 ms burst, 2.25 ms space, 560 us burst) every 110 ms while the key is held.
//  - Decoder side: Arduino-IRremote src/ir_NEC.hpp and src/IRReceive.hpp: 50 us ticks, entries matched within 75 % to 125 % after MARK_EXCESS_MICROS (20),
//    68 recorded entries (gap + 67) for a frame, 4 for a repeat, the frame is complete after an 8000 us gap (RECORD_GAP_MICROS).

export const NEC_REPEAT_PERIOD_US = 110000;
/** decode() is true only after this much silence follows the last burst (IRReceive.hpp, RECORD_GAP_MICROS). */
export const NEC_GAP_US = 8000;
const TICK_US = 50;
const MARK_EXCESS_US = 20;
const MARK = 560;
const ZERO_SPACE = 565; // 1.125 ms bit time minus the 560 us burst
const ONE_SPACE = 1690; // 2.25 ms bit time minus the 560 us burst
// Library constants (ir_NEC.hpp) the decoder compares against.
const L_HEADER_MARK = 9000 - 40; // 16 * 560
const L_HEADER_SPACE = 4480; // 8 * 560
const L_BIT_MARK = 560;
const L_ONE_SPACE = 1680; // 3 * 560
const L_ZERO_SPACE = 560;
const L_REPEAT_SPACE = 2240; // 4 * 560
const APPLE_ADDRESS = 0x87ee;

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

/** What the library's receive interrupt stores: the gap entry first, then each mark and space in 50 us ticks. */
export function necRecord(frame: number[]): number[] {
  return [0, ...frame.map((us) => Math.min(255, Math.round(us / TICK_US)))];
}

const matches = (ticks: number, wantUs: number, comp: number) => {
  const m = ticks * TICK_US + comp;
  const q = Math.trunc(wantUs / 4);
  return m > q * 3 && m <= q * 5;
};
const matchMark = (t: number, us: number) => matches(t, us, -MARK_EXCESS_US);
const matchSpace = (t: number, us: number) => matches(t, us, MARK_EXCESS_US);

export interface NecDecoded {
  ok: boolean;
  protocol: 'UNKNOWN' | 'NEC' | 'ONKYO' | 'APPLE';
  address: number;
  command: number;
  /** The 32 decoded bits, first bit sent is bit 0. */
  raw: number;
  repeat: boolean;
}

/** ir_NEC.hpp decodeNEC() over the recorded ticks. `last` is the previous decoded frame (a repeat takes its address and command). */
export function necDecode(ticks: number[], last: NecDecoded | null): NecDecoded {
  const fail: NecDecoded = { ok: false, protocol: 'UNKNOWN', address: 0, command: 0, raw: 0, repeat: false };
  if (!(ticks.length === 68 || ticks.length === 4)) return fail;
  if (!matchMark(ticks[1], L_HEADER_MARK)) return fail;
  if (ticks.length === 4) {
    if (matchSpace(ticks[2], L_REPEAT_SPACE) && matchMark(ticks[3], L_BIT_MARK)) {
      return { ok: true, protocol: last?.protocol ?? 'UNKNOWN', address: last?.address ?? 0, command: last?.command ?? 0, raw: last?.raw ?? 0, repeat: true };
    }
    return fail;
  }
  if (!matchSpace(ticks[2], L_HEADER_SPACE)) return fail;
  let raw = 0;
  const threshold = (L_ONE_SPACE + L_ZERO_SPACE) / 2;
  for (let i = 0; i < 32; i++) {
    const mark = ticks[3 + 2 * i];
    const space = ticks[4 + 2 * i];
    if (!matchMark(mark, L_BIT_MARK)) return fail;
    if (((space * TICK_US) + MARK_EXCESS_US) > threshold) raw |= 1 << i;
  }
  raw >>>= 0;
  const lo = raw & 0xff, midLo = (raw >>> 8) & 0xff, midHi = (raw >>> 16) & 0xff, hi = raw >>> 24;
  let protocol: NecDecoded['protocol'] = 'NEC';
  let address: number;
  let command = midHi;
  if ((raw & 0xffff) === APPLE_ADDRESS) { protocol = 'APPLE'; address = hi; }
  else {
    address = lo === ((~midLo) & 0xff) ? lo : raw & 0xffff;
    if (midHi !== ((~hi) & 0xff)) { protocol = 'ONKYO'; command = raw >>> 16; }
  }
  return { ok: true, protocol, address, command, raw, repeat: false };
}
