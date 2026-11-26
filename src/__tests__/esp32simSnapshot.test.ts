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

describe('a wasm without esp32sim_insns reports no instruction count (not a fake 0)', () => {
  it('buildWasmEmulator.insns() is undefined when the export is missing, and the snapshot omits insns', async () => {
    const { buildWasmEmulator } = await import('../simulation/esp32sim/wasmEmu');
    const mem = new WebAssembly.Memory({ initial: 2 });
    const mk = (withInsns: boolean) => buildWasmEmulator({ memory: mem, esp32sim_alloc: () => 64, esp32sim_gpio_observe: () => 0, esp32sim_gpio_events_take: () => 0, esp32sim_gpio_events_ptr: () => 64, esp32sim_gpio_set_input: () => 0, esp32sim_gpio_state: () => 0, esp32sim_gpio_pwm_duty: () => -1, esp32sim_gpio_pwm_hz: () => 0, esp32sim_free() {}, esp32sim_delete() {}, esp32sim_new: () => 1, esp32sim_cpu_hz: () => 1000, esp32sim_cycles: () => 9, esp32sim_set_jit() {}, ...(withInsns ? { esp32sim_insns: () => 5 } : {}) } as never, { board: 'esp32c3' });
    expect(mk(false).insns()).toBeUndefined();
    expect(mk(true).insns()).toBe(5);
    const s = new Esp32Runner({ emu: mk(false) as never, boardId: 'b', outputPins: [] }).getDebugSnapshot();
    expect('insns' in s).toBe(false);
  });
  it('runner omits insns for NaN, Infinity and a non-number, and keeps a finite 0', () => {
    for (const v of [NaN, Infinity, -Infinity, '5' as unknown as number, null as unknown as number]) {
      const e = { ...emu(), insns: () => v } as unknown as PinEmulator;
      expect('insns' in new Esp32Runner({ emu: e, boardId: 'b', outputPins: [] }).getDebugSnapshot(), String(v)).toBe(false);
    }
    const z = { ...emu(), insns: () => 0 } as unknown as PinEmulator;
    expect(new Esp32Runner({ emu: z, boardId: 'b', outputPins: [] }).getDebugSnapshot().insns).toBe(0);
  });
  it('runner omits insns when the engine returns undefined', () => {
    const e = { ...emu(), insns: () => undefined } as unknown as PinEmulator;
    expect('insns' in new Esp32Runner({ emu: e, boardId: 'b', outputPins: [] }).getDebugSnapshot()).toBe(false);
  });
});
