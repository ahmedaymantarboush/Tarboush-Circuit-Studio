import { describe, expect, it } from 'vitest';
import { Pn532 } from '../simulation/devices/i2c';

// PN532 User Manual UM0701-02 (https://www.nxp.com/docs/en/user-guide/141520.pdf):
// 6.2.1.5 error frame, 7.2.2 GetFirmwareVersion, 7.2.10 SAMConfiguration, 7.3.1 RFConfiguration,
// 7.3.5 InListPassiveTarget, 7.3.8 InDataExchange, 7.1 Table 13 error codes.
const ERROR_FRAME = [0x00, 0x00, 0xff, 0x01, 0xff, 0x7f, 0x81, 0x00];
const ACK = [0x00, 0x00, 0xff, 0x00, 0xff, 0x00];

function rig(tag: { uid: string; ndefText: string } | null = { uid: '04:5B:2C:6A:91:4E:80', ndefText: 'Hi' }) {
  let t = tag;
  const d = new Pn532(() => t);
  const cmd = (...body: number[]) => {
    const data = [0xd4, ...body];
    const len = data.length, sum = data.reduce((a, b) => (a + b) & 0xff, 0);
    d.write([0x00, 0x00, 0xff, len, (0x100 - len) & 0xff, ...data, (0x100 - sum) & 0xff, 0x00]);
    return d.read(40).slice(1, 1 + ACK.length + 40);
  };
  return { d, cmd, setTag: (x: typeof tag) => { t = x; } };
}
const reply = (r: number[]) => r.slice(ACK.length);

describe('PN532 command layouts (UM0701-02)', () => {
  it('unknown command returns the application-level error frame after the ACK (6.2.1.5)', () => {
    const { cmd } = rig();
    const r = cmd(0x7e);
    expect(r.slice(0, 6)).toEqual(ACK);
    expect(reply(r).slice(0, 8)).toEqual(ERROR_FRAME);
  });

  it('SAMConfiguration: mode 1..4 answers D5 15; missing or invalid mode is a syntax error (7.2.10)', () => {
    const { cmd } = rig();
    expect(reply(cmd(0x14, 0x01, 0x14, 0x01)).slice(3, 7)).toEqual([0x02, 0xfe, 0xd5, 0x15]);
    expect(reply(cmd(0x14, 0x04)).slice(5, 7)).toEqual([0xd5, 0x15]);
    expect(reply(cmd(0x14)).slice(0, 8)).toEqual(ERROR_FRAME);
    expect(reply(cmd(0x14, 0x00)).slice(0, 8)).toEqual(ERROR_FRAME);
    expect(reply(cmd(0x14, 0x05)).slice(0, 8)).toEqual(ERROR_FRAME);
    // Virtual Card (0x02) needs the Timeout parameter
    expect(reply(cmd(0x14, 0x02)).slice(0, 8)).toEqual(ERROR_FRAME);
    expect(reply(cmd(0x14, 0x02, 0x10)).slice(5, 7)).toEqual([0xd5, 0x15]);
  });

  it('RFConfiguration: each supported CfgItem needs its exact payload length (7.3.1)', () => {
    const { cmd } = rig();
    const ok = (...a: number[]) => reply(cmd(0x32, ...a)).slice(5, 7);
    const bad = (...a: number[]) => reply(cmd(0x32, ...a)).slice(0, 8);
    const z = (n: number) => new Array(n).fill(0x01);
    const LEN: Record<number, number> = { 0x01: 1, 0x02: 3, 0x04: 1, 0x05: 3, 0x0a: 11, 0x0b: 8, 0x0c: 3, 0x0d: 9 };
    for (const [item, len] of Object.entries(LEN)) {
      const it = Number(item);
      expect(ok(it, ...z(len))).toEqual([0xd5, 0x33]);
      expect(bad(it, ...z(len - 1))).toEqual(ERROR_FRAME); // short payload (item 0x01..: len-1 may be 0 = missing payload)
      expect(bad(it, ...z(len + 1))).toEqual(ERROR_FRAME); // long payload
    }
    expect(bad(0x01)).toEqual(ERROR_FRAME); // D4 32 01 with no config byte
    expect(bad(0x0d, 0x00)).toEqual(ERROR_FRAME); // item 0x0D with 1 byte
  });

  it('RFConfiguration item 2 (timings): bytes 2 and 3 above 0x10 are syntax errors, 0x10 is accepted (7.3.1, Table 17)', () => {
    const { cmd } = rig();
    expect(reply(cmd(0x32, 0x02, 0x00, 0x10, 0x10)).slice(5, 7)).toEqual([0xd5, 0x33]);
    expect(reply(cmd(0x32, 0x02, 0x00, 0x11, 0x01)).slice(0, 8)).toEqual(ERROR_FRAME);
    expect(reply(cmd(0x32, 0x02, 0x00, 0x01, 0x11)).slice(0, 8)).toEqual(ERROR_FRAME);
    expect(reply(cmd(0x32, 0x02, 0xff, 0x01, 0x01)).slice(5, 7)).toEqual([0xd5, 0x33]); // byte 1 is RFU
  });

  it('RFConfiguration: invalid or missing CfgItem is a syntax error (7.3.1)', () => {
    const { cmd } = rig();
    for (const badItem of [0x00, 0x03, 0x06, 0x07, 0x08, 0x09, 0x0e, 0xff]) expect(reply(cmd(0x32, badItem, 0x01)).slice(0, 8)).toEqual(ERROR_FRAME);
    expect(reply(cmd(0x32)).slice(0, 8)).toEqual(ERROR_FRAME);
  });

  it('InDataExchange before any target was listed returns status 0x27 (7.3.8, Table 13)', () => {
    const { cmd } = rig();
    expect(reply(cmd(0x40, 0x01, 0x30, 0x03)).slice(5, 8)).toEqual([0xd5, 0x41, 0x27]);
  });

  it('InDataExchange with an unknown target number returns 0x27, with Tg 1 reads the card', () => {
    const { cmd } = rig();
    cmd(0x4a, 0x01, 0x00);
    expect(reply(cmd(0x40, 0x02, 0x30, 0x03)).slice(5, 8)).toEqual([0xd5, 0x41, 0x27]);
    expect(reply(cmd(0x40, 0x01, 0x30, 0x03)).slice(5, 8)).toEqual([0xd5, 0x41, 0x00]);
  });

  it('card removed after listing: the target does not answer, status 0x01 (Table 13)', () => {
    const { cmd, setTag } = rig();
    cmd(0x4a, 0x01, 0x00);
    setTag(null);
    expect(reply(cmd(0x40, 0x01, 0x30, 0x03)).slice(5, 8)).toEqual([0xd5, 0x41, 0x01]);
  });

  it('InListPassiveTarget 106 kbps A: NbTg, Tg, SENS_RES, SEL_RES, NFCIDLength, NFCID1 (7.3.5)', () => {
    const { cmd } = rig();
    const r = reply(cmd(0x4a, 0x01, 0x00));
    // 00 00 FF LEN LCS D5 4B NbTg Tg SENS(2) SEL NFCIDLen NFCID...
    expect(r.slice(5, 17)).toEqual([0xd5, 0x4b, 0x01, 0x01, 0x00, 0x44, 0x00, 0x07, 0x04, 0x5b, 0x2c, 0x6a]);
  });

  it('GetFirmwareVersion: IC 0x32, Ver 1, Rev 6, Support 0x07 (7.2.2)', () => {
    const { cmd } = rig();
    expect(reply(cmd(0x02)).slice(5, 11)).toEqual([0xd5, 0x03, 0x32, 0x01, 0x06, 0x07]);
  });
});
