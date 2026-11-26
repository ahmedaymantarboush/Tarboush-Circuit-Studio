// @vitest-environment node
import { describe, expect, it } from 'vitest';
import { ArmV7M, type Bus } from '../simulation/stm32/armv7m';
import { Stm32F1Machine, MAX_GENERIC_REGS } from '../simulation/stm32/stm32f1';
import { createBoardRunner } from '../simulation/mcuEmulators';
import { getBoardDefinition } from '../catalog/mcuCatalog';

// ---- tiny Thumb assembler for tests (encodings from the ARMv7-M Architecture Reference Manual) ----
type Item = number | [number, number] | { lit: number; rt: number };
const movs = (rd: number, i: number) => 0x2000 | (rd << 8) | i;
const cmpi = (rd: number, i: number) => 0x2800 | (rd << 8) | i;
const addsi = (rd: number, i: number) => 0x3000 | (rd << 8) | i;
const subsi = (rd: number, i: number) => 0x3800 | (rd << 8) | i;
const lsls = (rd: number, rm: number, i: number) => (i << 6) | (rm << 3) | rd;
const lsrs = (rd: number, rm: number, i: number) => 0x0800 | (i << 6) | (rm << 3) | rd;
const adds = (rd: number, rn: number, rm: number) => 0x1800 | (rm << 6) | (rn << 3) | rd;
const subs = (rd: number, rn: number, rm: number) => 0x1a00 | (rm << 6) | (rn << 3) | rd;
const muls = (rd: number, rm: number) => 0x4340 | (rm << 3) | rd;
const str = (rt: number, rn: number, w: number) => 0x6000 | (w << 6) | (rn << 3) | rt;
const ldr = (rt: number, rn: number, w: number) => 0x6800 | (w << 6) | (rn << 3) | rt;
const strb = (rt: number, rn: number, i: number) => 0x7000 | (i << 6) | (rn << 3) | rt;
const ldrb = (rt: number, rn: number, i: number) => 0x7800 | (i << 6) | (rn << 3) | rt;
const strh = (rt: number, rn: number, h: number) => 0x8000 | (h << 6) | (rn << 3) | rt;
const ldrh = (rt: number, rn: number, h: number) => 0x8800 | (h << 6) | (rn << 3) | rt;
const bne = (off: number) => 0xd100 | (off & 0xff);
const beq = (off: number) => 0xd000 | (off & 0xff);
const b = (off: number) => 0xe000 | (off & 0x7ff);
const push = (list: number, lr = false) => 0xb400 | (lr ? 0x100 : 0) | list;
const pop = (list: number, pc = false) => 0xbc00 | (pc ? 0x100 : 0) | list;
const bxlr = 0x4770;
const movw = (rd: number, v: number): [number, number] => [0xf240 | ((v >> 11) & 1) << 10 | ((v >> 12) & 0xf), (((v >> 8) & 7) << 12) | (rd << 8) | (v & 0xff)];
const movt = (rd: number, v: number): [number, number] => [0xf2c0 | ((v >> 11) & 1) << 10 | ((v >> 12) & 0xf), (((v >> 8) & 7) << 12) | (rd << 8) | (v & 0xff)];
function bl(halfwordsFromNext: number): [number, number] { // offset in halfwords from (pc_cur+4)
  const off = halfwordsFromNext * 2; const s = off < 0 ? 1 : 0; const u = off >>> 0;
  const i1 = (u >> 23) & 1, i2 = (u >> 22) & 1; const j1 = (~(i1 ^ s)) & 1, j2 = (~(i2 ^ s)) & 1;
  return [0xf000 | (s << 10) | ((u >> 12) & 0x3ff), 0xd000 | (j1 << 13) | (j2 << 11) | ((u >> 1) & 0x7ff)];
}
const lit = (rt: number, value: number): Item => ({ lit: value >>> 0, rt });
const BASE = 0x08000000;

function build(items: Item[], vectorSp = 0x20005000): Uint8Array {
  // layout: vector table (8 bytes) + code + align4 + literal pool
  const hws: number[] = []; const fix: { at: number; rt: number; value: number }[] = [];
  for (const it of items) {
    if (typeof it === 'number') hws.push(it);
    else if (Array.isArray(it)) hws.push(it[0], it[1]);
    else { fix.push({ at: hws.length, rt: it.rt, value: it.lit }); hws.push(0); }
  }
  let codeBytes = hws.length * 2; const poolStart = 8 + ((codeBytes + 3) & ~3);
  const pool: number[] = []; const out = new Uint8Array(poolStart + fix.length * 4);
  for (const f of fix) {
    let idx = pool.indexOf(f.value); if (idx < 0) { idx = pool.length; pool.push(f.value); }
    const pcCur = 8 + f.at * 2; const target = poolStart + idx * 4;
    const imm = (target - (((pcCur + 4) & ~3) )) / 4;
    if (imm < 0 || imm > 255) throw new Error('literal out of range');
    hws[f.at] = 0x4800 | (f.rt << 8) | imm;
  }
  const dv = new DataView(out.buffer);
  dv.setUint32(0, vectorSp, true); dv.setUint32(4, (BASE + 8) | 1, true);
  hws.forEach((h, i) => dv.setUint16(8 + i * 2, h, true));
  pool.forEach((v, i) => dv.setUint32(poolStart + i * 4, v, true));
  return out;
}
class FlatBus implements Bus {
  mem = new Uint8Array(0x30000);
  read8(a: number) { return this.mem[a >>> 0] ?? 0; }
  read16(a: number) { return this.read8(a) | (this.read8(a + 1) << 8); }
  read32(a: number) { return (this.read16(a) | (this.read16(a + 2) << 16)) >>> 0; }
  write8(a: number, v: number) { this.mem[a >>> 0] = v & 0xff; }
  write16(a: number, v: number) { this.write8(a, v); this.write8(a + 1, v >> 8); }
  write32(a: number, v: number) { this.write16(a, v); this.write16(a + 2, v >>> 16); }
}
function core(items: Item[], sp = 0x20005000) {
  const bus = new FlatBus(); const img = build(items, sp); bus.mem.set(img, 0);
  // flat bus: code at 0 (vector table first), so the reset PC is (BASE+8)|1 -> remap
  new DataView(bus.mem.buffer).setUint32(4, 9, true);
  const c = new ArmV7M(bus); c.reset(); return { c, bus };
}
const run = (c: ArmV7M, n: number) => { for (let i = 0; i < n && !c.halted; i++) c.step(); };


const R = (c: ArmV7M, n: number) => c.r[n] >>> 0;

describe('ARMv7-M core', () => {
  it('reset loads SP and PC from the vector table; bit 0 of the reset vector is the Thumb bit', () => {
    const { c } = core([movs(0, 1)]);
    expect(R(c, 13)).toBe(0x20005000); expect(c.pc).toBe(8);
  });
  it('counting loop: SUBS sets Z, BNE loops 5 times', () => {
    // 8: movs r0,#0  10: movs r1,#5  12: adds r0,#1  14: subs r1,#1  16: bne 12 (off = (12-20)/2 = -4)  18: b .
    const { c } = core([movs(0, 0), movs(1, 5), addsi(0, 1), subsi(1, 1), bne(-4), b(-2)]);
    run(c, 50);
    expect(R(c, 0)).toBe(5); expect(R(c, 1)).toBe(0); expect(c.z).toBe(true);
  });
  it('flags: signed overflow on 0x7fffffff + 1 sets N and V, clears Z and C', () => {
    const { c } = core([lit(0, 0x7fffffff), addsi(0, 1), b(-2)]);
    run(c, 2);
    expect(R(c, 0)).toBe(0x80000000); expect(c.n).toBe(true); expect(c.v).toBe(true); expect(c.z).toBe(false); expect(c.c).toBe(false);
  });
  it('flags: 0xffffffff + 1 gives 0 with carry and Z, no overflow', () => {
    const { c } = core([lit(0, 0xffffffff), addsi(0, 1), b(-2)]);
    run(c, 2);
    expect(R(c, 0)).toBe(0); expect(c.z).toBe(true); expect(c.c).toBe(true); expect(c.v).toBe(false);
  });
  it('CMP and BEQ: equal values take the branch, skipping the next instruction', () => {
    // 8 movs r0,#7  10 cmp r0,#7  12 beq +1 (target 12+4+2=18)  14 movs r1,#1 (skipped)  16 b .  18 movs r2,#9  20 b .
    const { c } = core([movs(0, 7), cmpi(0, 7), beq(1), movs(1, 1), b(-2), movs(2, 9), b(-2)]);
    run(c, 4);
    expect(R(c, 1)).toBe(0); expect(R(c, 2)).toBe(9);
  });
  it('shifts: LSLS by 4, LSRS imm 0 means shift by 32 (result 0, carry = bit 31)', () => {
    const { c } = core([movs(0, 0x0f), lsls(1, 0, 4), lit(2, 0x80000000), lsrs(3, 2, 0), b(-2)]);
    run(c, 4);
    expect(R(c, 1)).toBe(0xf0); expect(R(c, 3)).toBe(0); expect(c.c).toBe(true); expect(c.z).toBe(true);
  });
  it('three-register ADDS/SUBS and MULS', () => {
    const { c } = core([movs(0, 6), movs(1, 7), adds(2, 0, 1), subs(3, 1, 0), muls(0, 1), b(-2)]);
    run(c, 5);
    expect(R(c, 2)).toBe(13); expect(R(c, 3)).toBe(1); expect(R(c, 0)).toBe(42);
  });
  it('loads and stores: word, half, byte, little endian', () => {
    const { c, bus } = core([lit(0, 0x00010100), lit(1, 0xa1b2c3d4), str(1, 0, 0), ldrb(2, 0, 0), ldrb(3, 0, 3), ldrh(4, 0, 1), strb(2, 0, 4), strh(4, 0, 3), ldr(5, 0, 1), b(-2)]);
    run(c, 9);
    expect(bus.read32(0x00010100)).toBe(0xa1b2c3d4);
    expect(R(c, 2)).toBe(0xd4); expect(R(c, 3)).toBe(0xa1); expect(R(c, 4)).toBe(0xa1b2);
    expect(bus.read8(0x00010104)).toBe(0xd4); expect(bus.read16(0x00010106)).toBe(0xa1b2);
    expect(R(c, 5)).toBe(0xa1b2 * 0x10000 + 0xd4); // word at +4: byte0=0xd4, bytes 2-3 = 0xa1b2
  });
  it('MOVW + MOVT build a 32-bit constant', () => {
    const { c } = core([movw(0, 0x5678), movt(0, 0x1234), b(-2)]);
    run(c, 2);
    expect(R(c, 0)).toBe(0x12345678);
  });
  it('BL calls a function, PUSH/POP save registers, BX LR returns', () => {
    // 8: movs r4,#1  10: bl func  14: movs r5,#2  16: b .   func at 18: push {r4,lr}  20: movs r4,#9  22: adds r0,r4,#0 -> use adds r0,r4,r4 ; pop {r4,pc}
    const call = bl((18 - (10 + 4)) / 2);
    const { c } = core([movs(4, 1), call, movs(5, 2), b(-2), push(0x10, true), movs(4, 9), adds(0, 4, 4), pop(0x10, true)], 0x28000);
    run(c, 9);
    expect(R(c, 0)).toBe(18); expect(R(c, 4)).toBe(1); expect(R(c, 5)).toBe(2);
    expect(R(c, 13)).toBe(0x28000);
  });
  it('BX LR with an unknown return halts loudly instead of running away', () => {
    const { c } = core([bxlr]);
    run(c, 2);
    expect(c.halted).toMatch(/BX/i);
  });
  it('unsupported instruction (IT block) halts with pc and opcode; cycles stop', () => {
    const { c } = core([0xbf08, movs(0, 1), b(-2)]);
    run(c, 5);
    expect(c.halted).toMatch(/unsupported/i); expect(c.halted).toMatch(/0xbf08/i); expect(c.halted).toMatch(/0x0*8/);
    const cy = c.cycles; c.step(); expect(c.cycles).toBe(cy);
  });
});

describe('ARMv7-M core: more instructions (encodings from the ARMv7-M ARM)', () => {
  it('Thumb-2 modified immediates: ORR.W, MOV.W, SUB.W, ADD.W', () => {
    const { c } = core([movs(1, 0xa5), [0xf441, 0x407f], [0xf04f, 0x10ff].slice(0, 2) as [number, number], b(-2)]);
    // r0 = r1 | 0xFF00, then MOV.W r0,#0x00FF00FF overwrites it
    run(c, 1 + 1); expect(R(c, 0)).toBe(0xffa5);
    run(c, 1); expect(R(c, 0)).toBe(0x00ff00ff);
    const d = core([movs(1, 5), [0xf1a1, 0x0001], [0xf501, 0x7080 | 0x0100 /* rd = r1 */], b(-2)]);
    run(d.c, 2); expect(R(d.c, 0)).toBe(4);
    run(d.c, 1); expect(R(d.c, 1)).toBe(5 + 0x100);
  });
  it('LDR.W / STR.W with 12-bit offsets', () => {
    const { c, bus } = core([lit(1, 0x00010200), lit(2, 0xcafef00d), [0xf8c1, 0x2008], [0xf8d1, 0x0008], b(-2)]);
    run(c, 4); expect(bus.read32(0x00010208)).toBe(0xcafef00d); expect(R(c, 0)).toBe(0xcafef00d);
  });
  it('B.W and B<cond>.W branch forward over two halfwords', () => {
    const a = core([[0xf000, 0xb802], movs(0, 1), movs(3, 3), movs(1, 2), b(-2)]);
    run(a.c, 2); expect(R(a.c, 1)).toBe(2); expect(R(a.c, 0)).toBe(0); expect(R(a.c, 3)).toBe(0);
    const t = core([movs(0, 0), [0xf000, 0x8002], movs(0, 1), movs(3, 3), movs(1, 2), b(-2)]); // beq.w with Z set by movs? movs sets Z
    run(t.c, 3); expect(R(t.c, 1)).toBe(2); expect(R(t.c, 0)).toBe(0);
    const n = core([movs(0, 1), [0xf000, 0x8002], movs(2, 7), movs(3, 3), movs(1, 2), b(-2)]); // Z clear: not taken
    run(n.c, 3); expect(R(n.c, 2)).toBe(7);
  });
  it('ASRS, RORS, ADC, SBC, REV, SXTB, UXTH', () => {
    const { c } = core([lit(1, 0xfffffff8), 0x1088, movs(2, 1), 0x41d0 | 0 /* rors r0,r2 */, b(-2)]);
    run(c, 2); expect(R(c, 0)).toBe(0xfffffffe);
    run(c, 2); expect(R(c, 0)).toBe(0x7fffffff); expect(c.c).toBe(false); // ROR carry-out is bit 31 of the result
    const e = core([lit(1, 0x11223344), 0xba08, lit(2, 0x80), 0xb250 /* sxtb r0,r2 */, 0xb289 /* uxth r1,r1 */, b(-2)]);
    run(e.c, 2); expect(R(e.c, 0)).toBe(0x44332211);
    run(e.c, 3); expect(R(e.c, 0)).toBe(0xffffff80); expect(R(e.c, 1)).toBe(0x3344);
    const f = core([lit(0, 0xffffffff), movs(1, 1), addsi(0, 1), movs(2, 0), movs(3, 0), 0x4153 /* adcs r3,r2 */, 0x4193 /* sbcs r3,r2 */, b(-2)]);
    run(f.c, 6); expect(R(f.c, 3)).toBe(1); // 0 + 0 + C(1)
    run(f.c, 1); expect(R(f.c, 3)).toBe(0); // 1 - 0 - NOT(C) with C set by ADC? ADC cleared C
  });
  it('hi-register MOV/ADD, ADD Rd,SP,#imm, SUB SP, STMIA/LDMIA', () => {
    const { c, bus } = core([movs(1, 3), 0x4688, movs(0, 4), 0x4440, 0xaa02, 0xb084, lit(3, 0x00010300), 0xcb30, b(-2)], 0x28000);
    run(c, 5); expect(R(c, 0)).toBe(7); expect(R(c, 2)).toBe(0x28000 + 8);
    run(c, 1); expect(R(c, 13)).toBe(0x28000 - 16);
    bus.write32(0x00010300, 0x11); bus.write32(0x00010304, 0x22);
    run(c, 2); expect(R(c, 4)).toBe(0x11); expect(R(c, 5)).toBe(0x22); expect(R(c, 3)).toBe(0x00010308);
    const s = core([lit(0, 0x00010400), movs(1, 5), movs(2, 6), 0xc006, b(-2)]);
    run(s.c, 4); expect(s.bus.read32(0x00010400)).toBe(5); expect(s.bus.read32(0x00010404)).toBe(6); expect(R(s.c, 0)).toBe(0x00010408);
  });
});

describe('STM32F103 machine', () => {
  const GPIOC = 0x40011000, RCC = 0x40021000;
  it('blink setup: enable IOPC, PC13 push-pull output, BSRR high then low drives the pin', () => {
    const items: Item[] = [
      lit(0, RCC + 0x18), movs(1, 0x10), str(1, 0, 0),
      lit(0, GPIOC + 0x04), lit(1, 0x44244444), str(1, 0, 0),
      lit(0, GPIOC + 0x10), lit(1, 1 << 13), str(1, 0, 0), b(-2),
    ];
    const m = new Stm32F1Machine(build(items), { readPin: () => 0, onSerial: () => {} });
    for (let i = 0; i < 12; i++) m.cpu.step();
    expect(m.pinDrive('PC13')).toMatchObject({ mode: 'output', digitalHigh: true });
    const lowItems: Item[] = [...items.slice(0, 9), lit(1, 1 << 29), str(1, 0, 0), b(-2)];
    const m2 = new Stm32F1Machine(build(lowItems), { readPin: () => 0, onSerial: () => {} });
    for (let i = 0; i < 14; i++) m2.cpu.step();
    expect(m2.pinDrive('PC13')).toMatchObject({ mode: 'output', digitalHigh: false });
  });
  it('a pin whose clock is not enabled does not drive (writes before RCC enable are ignored by the model)', () => {
    const items: Item[] = [lit(0, GPIOC + 0x04), lit(1, 0x44244444), str(1, 0, 0), lit(0, GPIOC + 0x10), lit(1, 1 << 13), str(1, 0, 0), b(-2)];
    const m = new Stm32F1Machine(build(items), { readPin: () => 0, onSerial: () => {} });
    for (let i = 0; i < 8; i++) m.cpu.step();
    expect(m.pinDrive('PC13')).toMatchObject({ mode: 'input' });
  });
  it('input pins read IDR from the board voltage (>= 1.65 V is high)', () => {
    const items: Item[] = [lit(0, RCC + 0x18), movs(1, 0x04), str(1, 0, 0), lit(0, 0x40010800), ldr(2, 0, 2), b(-2)];
    let v = 3.3;
    const m = new Stm32F1Machine(build(items), { readPin: (id: string) => (id === 'PA0' ? v : 0), onSerial: () => {} });
    for (let i = 0; i < 6; i++) m.cpu.step();
    expect(m.cpu.r[2] & 1).toBe(1);
    v = 0.2;
    const m2 = new Stm32F1Machine(build(items), { readPin: (id: string) => (id === 'PA0' ? v : 0), onSerial: () => {} });
    for (let i = 0; i < 6; i++) m2.cpu.step();
    expect(m2.cpu.r[2] & 1).toBe(0);
  });
  it('USART1 DR writes go to serial out; SR reports TXE and TC', () => {
    const out: string[] = [];
    const items: Item[] = [lit(0, RCC + 0x18), lit(1, 1 << 14), str(1, 0, 0), lit(0, 0x40013800), lit(1, (1 << 13) | (1 << 3)), str(1, 0, 3), movs(1, 0x48), str(1, 0, 1), movs(1, 0x69), str(1, 0, 1), ldr(2, 0, 0), b(-2)];
    const m = new Stm32F1Machine(build(items), { readPin: () => 0, onSerial: (t: string) => out.push(t) });
    for (let i = 0; i < 12; i++) m.cpu.step();
    expect(out.join('')).toBe('Hi'); expect(m.cpu.r[2] & 0xc0).toBe(0xc0);
  });
  it('SysTick COUNTFLAG sets after LOAD+1 cycles and clears on read (polling delay works)', () => {
    const items: Item[] = [lit(0, 0xe000e010), movs(1, 9), str(1, 0, 1), movs(1, 5), str(1, 0, 0), b(-2)];
    const m = new Stm32F1Machine(build(items), { readPin: () => 0, onSerial: () => {} });
    for (let i = 0; i < 5; i++) m.cpu.step();
    expect(m.readCtrl() & 0x10000).toBe(0);
    for (let i = 0; i < 30; i++) m.cpu.step();
    expect(m.readCtrl() & 0x10000).toBe(0x10000);
    expect(m.readCtrl() & 0x10000).toBe(0); // cleared by the previous read
  });
  it('flash is also visible at address 0 (boot alias) and writes to flash are ignored', () => {
    const m = new Stm32F1Machine(build([movs(0, 1), b(-2)]), { readPin: () => 0, onSerial: () => {} });
    expect(m.cpu.bus.read32(0)).toBe(0x20005000); expect(m.cpu.bus.read32(BASE)).toBe(0x20005000);
    m.cpu.bus.write32(BASE, 0); expect(m.cpu.bus.read32(BASE)).toBe(0x20005000);
  });
});

describe('createBoardRunner on stm32f103-bluepill', () => {
  it('runs a hex/bin image on the new core and drives PC13; monitor says experimental and names the subset', () => {
    const img = build([lit(0, 0x40021018), movs(1, 0x10), str(1, 0, 0), lit(0, 0x40011004), lit(1, 0x44244444), str(1, 0, 0), lit(0, 0x40011010), lit(1, 1 << 13), str(1, 0, 0), b(-2)]);
    const board: any = { id: 'bp', boardKind: 'stm32f103-bluepill', x: 0, y: 0, activeFileGroupId: 'g', languageMode: 'hex', serialBaudRate: 115200, libraries: [],
      firmwareBinary: { format: 'bin', fileName: 'blink.bin', bytes: [...img], baseAddress: BASE, entryPoint: BASE + 8, totalBytes: img.length, blocks: [{ address: BASE, data: [...img] }], checksumValid: true } };
    const r = createBoardRunner(board, getBoardDefinition('stm32f103-bluepill'), '', { onSerialOut: () => {}, onProtocolEvent: () => {}, readPinVoltage: () => 0 } as any);
    r.step(1);
    expect(r.getPinDrives()['bp:PC13']).toMatchObject({ digitalHigh: true });
    const mon = r.getMonitor!();
    expect(mon.level).toBe('experimental');
    expect(mon.engine).toMatch(/ARMv7-M/);
    const snap = r.getDebugSnapshot();
    expect(snap.halted).toBe(false); expect(snap.cycles).toBeGreaterThan(5);
  });
  it('an unsupported instruction makes the snapshot halted and says why', () => {
    const img = build([0xbf08]);
    const board: any = { id: 'bp', boardKind: 'stm32f103-bluepill', x: 0, y: 0, activeFileGroupId: 'g', languageMode: 'hex', serialBaudRate: 115200, libraries: [],
      firmwareBinary: { format: 'bin', fileName: 'x.bin', bytes: [...img], baseAddress: BASE, entryPoint: BASE + 8, totalBytes: img.length, blocks: [{ address: BASE, data: [...img] }], checksumValid: true } };
    const msgs: string[] = [];
    const r = createBoardRunner(board, getBoardDefinition('stm32f103-bluepill'), '', { onSerialOut: () => {}, onProtocolEvent: (e: any) => msgs.push(e.summary + ' ' + e.detail), readPinVoltage: () => 0 } as any);
    r.step(1);
    expect(r.getDebugSnapshot().halted).toBe(true);
    expect(msgs.join('\n')).toMatch(/unsupported instruction/i);
  });
});

describe('STM32F103 bounded peripheral store and cycle cap', () => {
  const mk = () => new Stm32F1Machine(build([movs(0, 1), b(-2)]), { readPin: () => 0, onSerial: () => {} });
  it('a sweep of 100k distinct peripheral addresses stays bounded and halts with a loud bus fault', () => {
    const m = mk();
    for (let i = 0; i < 100_000; i++) m.cpu.bus.write32((0x40000000 + i * 4) >>> 0, 1);
    expect(m.cpu.halted).toMatch(/bus fault: write to peripheral register .* refused/);
    expect(m.regCount()).toBeLessThanOrEqual(MAX_GENERIC_REGS);
  });
  it('registers within the cap still work, and rewriting an existing one is not refused', () => {
    const m = mk();
    for (let i = 0; i < MAX_GENERIC_REGS; i++) m.cpu.bus.write32((0x40000000 + i * 4) >>> 0, i + 1);
    m.cpu.bus.write32(0x40000000, 99);
    expect(m.cpu.halted).toBeFalsy();
    expect(m.cpu.bus.read32(0x40000000)).toBe(99);
  });
  it('reads of untouched peripheral space do not grow the store', () => {
    const m = mk();
    for (let i = 0; i < 100_000; i++) m.cpu.bus.read32((0x40000000 + i * 4) >>> 0);
    expect(m.regCount()).toBe(0); expect(m.cpu.halted).toBeFalsy();
  });
  it('access to unmapped memory (0x60000000) bus-faults loudly on read and write', () => {
    const m = mk(); m.cpu.bus.read32(0x60000000);
    expect(m.cpu.halted).toMatch(/bus fault: read of unmapped address 0x60000000/);
    const m2 = mk(); m2.cpu.bus.write32(0x60000000, 1);
    expect(m2.cpu.halted).toMatch(/bus fault: write to unmapped address 0x60000000/);
  });
  it('runner executes at most 400000 cycles per step however large dt is, and reports being behind', () => {
    const img = build([movs(0, 1), b(-2)]);
    const board: any = { id: 'bp', boardKind: 'stm32f103-bluepill', x: 0, y: 0, activeFileGroupId: 'g', languageMode: 'hex', serialBaudRate: 115200, libraries: [],
      firmwareBinary: { format: 'bin', fileName: 'x.bin', bytes: [...img], baseAddress: BASE, entryPoint: BASE + 8, totalBytes: img.length, blocks: [{ address: BASE, data: [...img] }], checksumValid: true } };
    const r = createBoardRunner(board, getBoardDefinition('stm32f103-bluepill'), '', { onSerialOut: () => {}, onProtocolEvent: () => {}, readPinVoltage: () => 0 } as any);
    r.step(1_000_000);
    expect(r.getDebugSnapshot().cycles).toBe(400_000);
    r.step(1_000_000);
    expect(r.getDebugSnapshot().cycles).toBe(800_000);
  });
});
