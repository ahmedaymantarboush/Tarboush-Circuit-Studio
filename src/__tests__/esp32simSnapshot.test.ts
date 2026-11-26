// @vitest-environment node
// S4: the esp32sim debug snapshot must not present an unread PC/SP/register as a real zero. It names what it cannot read
// ("unavailable") and carries the real cycle and instruction counts. Real PC/SP/registers need an engine export (separate item).
import { describe, expect, it } from 'vitest';
import { Esp32Runner, type PinEmulator } from '../simulation/esp32sim/pinBridge';
import { snapshotText } from '../simulation/esp32sim/snapshotText';

const emu = (insns?: () => number): PinEmulator => ({ hz: 1000, cycles: () => 42, run() {}, observe() {}, takeEvents: () => [], setInput() {}, gpioState: () => undefined, pwm: () => null, ...(insns ? { insns } : {}) });

describe('Esp32Runner debug snapshot is honest', () => {
  it('lists pc, sp and registers as unavailable, and reports real cycles and insns', () => {
    const s = new Esp32Runner({ emu: emu(() => 7), boardId: 'b', outputPins: [] }).getDebugSnapshot();
    expect(s.unavailable).toEqual(['pc', 'sp', 'registers']);
    expect(s.cycles).toBe(42); expect(s.insns).toBe(7); expect(s.registers).toEqual({});
  });
  it('leaves insns out (not 0) when the engine cannot count them', () => {
    const s = new Esp32Runner({ emu: emu(), boardId: 'b', outputPins: [] }).getDebugSnapshot();
    expect('insns' in s).toBe(false); expect(s.unavailable).toContain('pc');
  });
});

describe('snapshotText never shows an unavailable value as a number', () => {
  const base = { boardId: 'b', engine: 'e', pc: 0, sp: 0, cycles: 5, halted: false, registers: {} };
  it('shows unavailable for pc and sp when listed', () => {
    const t = snapshotText({ ...base, unavailable: ['pc', 'sp', 'registers'] });
    expect(t.pc).toBe('unavailable'); expect(t.sp).toBe('unavailable');
  });
  it('shows hex when not listed (other engines keep working)', () => {
    const t = snapshotText({ ...base, pc: 255, sp: 16 });
    expect(t.pc).toBe('0xff'); expect(t.sp).toBe('0x10');
  });
  it('only the listed field is hidden', () => {
    const t = snapshotText({ ...base, pc: 255, sp: 16, unavailable: ['pc'] });
    expect(t.pc).toBe('unavailable'); expect(t.sp).toBe('0x10');
  });
});
