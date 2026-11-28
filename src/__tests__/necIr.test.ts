// NEC infrared frames: the waveform a remote sends (SB-Projects NEC page) and the decoder the Arduino-IRremote library runs over the recorded marks and spaces (ir_NEC.hpp, IRReceive.hpp).
import { describe, expect, it } from 'vitest';
import { necFrame, necRepeatFrame, necDecode, necLevelAt, parseNecCode, NEC_REPEAT_PERIOD_US, NEC_GAP_US, necRecord } from '../simulation/necIr';

const sum = (a: number[]) => a.reduce((s, v) => s + v, 0);

describe('NEC frame waveform (SB-Projects: address $59 command $16)', () => {
  const f = necFrame(0x59, 0x16);
  it('is a 9 ms burst, a 4.5 ms space, 32 bits and a final 560 us burst: 67 entries', () => {
    expect(f).toHaveLength(67);
    expect(f[0]).toBe(9000);
    expect(f[1]).toBe(4500);
    expect(f[f.length - 1]).toBe(560);
  });
  it('every bit is a 560 us burst then a 565 us space for 0 (1.125 ms bit) or 1690 us for 1 (2.25 ms bit)', () => {
    for (let i = 0; i < 32; i++) { expect(f[2 + 2 * i]).toBe(560); expect([565, 1690]).toContain(f[3 + 2 * i]); }
  });
  it('sends the address LSB first, then the inverted address, the command, the inverted command', () => {
    const bits: number[] = Array.from({ length: 32 }, (_, i) => (f[3 + 2 * i] === 1690 ? 1 : 0));
    const byte = (k: number) => bits.slice(k * 8, k * 8 + 8).reduce((v, b, i) => v | (b << i), 0);
    expect([byte(0), byte(1), byte(2), byte(3)]).toEqual([0x59, 0xa6, 0x16, 0xe9]);
  });
  it('the total time is constant for a given count of bits because each bit is repeated with its inverse (sheet)', () => {
    expect(sum(necFrame(0x00, 0x00))).toBe(sum(necFrame(0x12, 0x34)));
    expect(sum(necFrame(0xff, 0x01))).toBe(sum(necFrame(0x59, 0x16)));
  });
  it('the repeat frame is a 9 ms burst, a 2.25 ms space and a 560 us burst, sent every 110 ms', () => {
    expect(necRepeatFrame()).toEqual([9000, 2250, 560]);
    expect(NEC_REPEAT_PERIOD_US).toBe(110000);
  });
});

describe('parseNecCode: the old-library 32-bit value the part card lists (first bit sent is the top bit)', () => {
  it('0xFF30CF is address 0x00, command 0x0C', () => expect(parseNecCode('0xFF30CF (1)')).toEqual({ address: 0x00, command: 0x0c, value: 0xff30cf }));
  it('0xFFA25D is address 0x00, command 0x45', () => expect(parseNecCode('0xFFA25D (POWER)')).toMatchObject({ address: 0, command: 0x45 }));
  it('rejects text with no code', () => expect(parseNecCode('hello')).toBeNull());
  it('rejects a value whose inverse bytes do not match (not an 8-bit NEC code)', () => expect(parseNecCode('0xFF30CE')).toBeNull());
});

describe('necDecode: the decoder over recorded entries', () => {
  const rec = (frame: number[]) => necRecord(frame);
  it('decodes address, command, raw data and protocol NEC', () => {
    const d = necDecode(rec(necFrame(0x59, 0x16)), null);
    expect(d).toMatchObject({ ok: true, protocol: 'NEC', address: 0x59, command: 0x16, repeat: false });
    expect(d.raw).toBe(((0xe9 << 24) | (0x16 << 16) | (0xa6 << 8) | 0x59) >>> 0);
  });
  it('0x00 / 0x0C round trips', () => expect(necDecode(rec(necFrame(0, 0x0c)), null)).toMatchObject({ address: 0, command: 0x0c, protocol: 'NEC' }));
  it('a repeat frame repeats the last address and command with the repeat flag', () => {
    const first = necDecode(rec(necFrame(0x59, 0x16)), null);
    expect(necDecode(rec(necRepeatFrame()), first)).toMatchObject({ ok: true, repeat: true, address: 0x59, command: 0x16, protocol: 'NEC' });
  });
  it('a repeat frame with nothing before it repeats address 0 command 0 (library last values start at 0)', () => {
    expect(necDecode(rec(necRepeatFrame()), null)).toMatchObject({ ok: true, repeat: true, address: 0, command: 0 });
  });
  it('an extended NEC address (the inverse byte does not match) is a 16-bit address', () => {
    const f = necFrame(0x1234, 0x16, true);
    expect(necDecode(rec(f), null)).toMatchObject({ protocol: 'NEC', address: 0x1234, command: 0x16 });
  });
  it('a command whose inverse byte does not match is not decoded (the NEC page defines the inverse as a check)', () => {
    const f = necFrame(0x59, 0x16);
    const i = 3 + 2 * 31;
    f[i] = f[i] === 565 ? 1690 : 565;
    expect(necDecode(rec(f), null).ok).toBe(false);
  });
  it('a repeat-length record with a wrong space or a wrong final burst is not decoded, and a 5-entry record is not a frame', () => {
    expect(necDecode(rec([9000, 4500, 560]), null).ok).toBe(false);
    expect(necDecode(rec([9000, 2250, 2000]), null).ok).toBe(false);
    expect(necDecode(rec([9000, 2250, 560, 560]), null).ok).toBe(false);
  });
  it('a record longer than one frame is not decoded', () => {
    expect(necDecode(rec([...necFrame(0x59, 0x16), 560, 560, 560]), null).ok).toBe(false);
  });
  it('a data bit whose burst is the wrong length is not decoded', () => {
    const f = necFrame(0x59, 0x16);
    f[2 + 2 * 5] = 2000;
    expect(necDecode(rec(f), null).ok).toBe(false);
  });
  it('a wrong length is not decoded', () => expect(necDecode(rec(necFrame(0x59, 0x16).slice(0, 40)), null).ok).toBe(false));
  it('a wrong header mark or space is not decoded', () => {
    const a = necFrame(1, 2); a[0] = 4000;
    expect(necDecode(rec(a), null).ok).toBe(false);
    const b = necFrame(1, 2); b[1] = 2000;
    expect(necDecode(rec(b), null).ok).toBe(false);
  });
  it('timings within 25 % of nominal decode, beyond it they do not (marks, spaces, header)', () => {
    const wide = (k: number) => necFrame(0x59, 0x16).map((v) => Math.round(v * k));
    expect(necDecode(rec(wide(1.2)), null)).toMatchObject({ ok: true, address: 0x59, command: 0x16 });
    expect(necDecode(rec(wide(0.8)), null)).toMatchObject({ ok: true, address: 0x59, command: 0x16 });
    expect(necDecode(rec(wide(1.4)), null).ok).toBe(false);
    expect(necDecode(rec(wide(0.6)), null).ok).toBe(false);
  });
  it('a space that is neither a 0 (565 us) nor a 1 (1690 us) is not decoded', () => {
    const f = necFrame(0x59, 0x16);
    f[3 + 2 * 4] = 1100;
    expect(necDecode(rec(f), null).ok).toBe(false);
  });
  it('a bad final burst is not decoded', () => {
    const f = necFrame(0x59, 0x16);
    f[f.length - 1] = 2000;
    expect(necDecode(rec(f), null).ok).toBe(false);
  });
  it('there is no Apple or Onkyo decoding: such frames are not decoded', () => {
    const f = necFrame(0x59, 0x16, true);
    f[3 + 2 * 31] = 565; // bit 31 of an inverse command 0xE9 is 1: this breaks the check
    expect(necDecode(rec(f), null).protocol).toBe('UNKNOWN');
  });
});

describe('necLevelAt: the demodulated output level over time', () => {
  const f = necFrame(0x59, 0x16);
  it('is low during the first burst, high in the header space, idle high before and after', () => {
    expect(necLevelAt(f, -1)).toBe(true);
    expect(necLevelAt(f, 0)).toBe(false);
    expect(necLevelAt(f, 8999)).toBe(false);
    expect(necLevelAt(f, 9000)).toBe(true);
    expect(necLevelAt(f, 13499)).toBe(true);
    expect(necLevelAt(f, 13500)).toBe(false);
    expect(necLevelAt(f, sum(f))).toBe(true);
  });
  it('gap after the frame the library waits for before decode() is true is 8000 us', () => expect(NEC_GAP_US).toBe(8000));
});
