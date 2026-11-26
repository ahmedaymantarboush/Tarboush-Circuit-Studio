// @vitest-environment node
import { describe, expect, it } from 'vitest';
import { ArmV7M, type Bus } from '../simulation/stm32/armv7m';
import { Stm32F1Machine, MAX_GENERIC_REGS, FLASH_BASE } from '../simulation/stm32/stm32f1';
import { createBoardRunner } from '../simulation/mcuEmulators';
import { getBoardDefinition } from '../catalog/mcuCatalog';
import { SimulationEngine } from '../simulation/simulationEngine';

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

describe('STM32F103 GPIO details (QA: open-drain, analog, BSRR priority, clock gating)', () => {
  const GPIOC = 0x40011000, GPIOA = 0x40010800, RCC = 0x40021000;
  const io = (pin?: (id: string) => number, out: string[] = []) => ({ readPin: pin ?? (() => 0), onSerial: (t: string) => out.push(t) });
  /** Runs firmware that enables ports A and C, writes CRL/CRH of PC13 (CRH) = `crh`, then BSRR = `bsrr`. */
  const gpioC = (crh: number, bsrr: number, pin?: (id: string) => number) => {
    const m = new Stm32F1Machine(build([lit(0, RCC + 0x18), movs(1, 0x14), str(1, 0, 0), lit(0, GPIOC + 0x04), lit(1, crh), str(1, 0, 0),
      lit(0, GPIOC + 0x10), lit(1, bsrr), str(1, 0, 0), lit(0, GPIOC + 0x08), ldr(2, 0, 0), b(-2)]), io(pin));
    for (let i = 0; i < 16; i++) m.cpu.step();
    return m;
  };
  const OD = 0x44644444; // PC13: MODE=10 (2 MHz), CNF=01 open-drain
  const PP = 0x44244444; // PC13: MODE=10, CNF=00 push-pull
  it('open-drain PC13 with ODR=1 is released: reported as input (hi-Z), not as driven high', () => {
    expect(gpioC(OD, 1 << 13).pinDrive('PC13')).toMatchObject({ mode: 'input', digitalHigh: false, pwmDuty: 0 });
  });
  it('open-drain PC13 with ODR=0 is driven low', () => {
    expect(gpioC(OD, 1 << 29).pinDrive('PC13')).toMatchObject({ mode: 'output', digitalHigh: false, pwmDuty: 0 });
  });
  it('push-pull PC13 stays driven in both states (control)', () => {
    expect(gpioC(PP, 1 << 13).pinDrive('PC13')).toMatchObject({ mode: 'output', digitalHigh: true });
    expect(gpioC(PP, 1 << 29).pinDrive('PC13')).toMatchObject({ mode: 'output', digitalHigh: false });
  });
  it('open-drain IDR: ODR=0 reads 0 even if the circuit is high; ODR=1 follows the circuit', () => {
    expect(gpioC(OD, 1 << 29, () => 3.3).cpu.r[2] & (1 << 13)).toBe(0);
    expect(gpioC(OD, 1 << 13, () => 3.3).cpu.r[2] & (1 << 13)).toBe(1 << 13);
    expect(gpioC(OD, 1 << 13, () => 0).cpu.r[2] & (1 << 13)).toBe(0);
  });
  it('analog mode (MODE=00, CNF=00) reads 0 in IDR even with 3.3 V on the pin; floating input (CNF=01) follows the pin', () => {
    expect(gpioC(0x44044444, 0, () => 3.3).cpu.r[2] & (1 << 13)).toBe(0);
    expect(gpioC(0x44444444, 0, () => 3.3).cpu.r[2] & (1 << 13)).toBe(1 << 13); // reset state is floating input
    expect(gpioC(0x44044444, 0, () => 3.3).pinDrive('PC13')).toMatchObject({ mode: 'input' });
  });
  it('push-pull output IDR reports ODR even when an external driver forces the pin the other way (documented limit, pinned so a change is deliberate)', () => {
    expect(gpioC(PP, 1 << 13, () => 0).cpu.r[2] & (1 << 13)).toBe(1 << 13); // ODR=1, circuit pulls low: firmware still reads 1
    expect(gpioC(PP, 1 << 29, () => 3.3).cpu.r[2] & (1 << 13)).toBe(0); // ODR=0, circuit drives high: firmware still reads 0
    expect(gpioC(PP, 1 << 13, () => 3.3).cpu.r[2] & (1 << 13)).toBe(1 << 13);
  });
  it('BSRR: when a pin has both its set and reset bit written, set wins (RM0008 GPIOx_BSRR)', () => {
    const m = gpioC(PP, (1 << 13) | (1 << 29));
    expect(m.pinDrive('PC13')).toMatchObject({ mode: 'output', digitalHigh: true });
    // and a plain reset of a pin that is high still clears it, other pins untouched
    const m2 = new Stm32F1Machine(build([lit(0, RCC + 0x18), movs(1, 0x14), str(1, 0, 0), lit(0, GPIOC + 0x04), lit(1, PP), str(1, 0, 0),
      lit(0, GPIOC + 0x0c), lit(1, 0x2000 | 0x0001), str(1, 0, 0), lit(0, GPIOC + 0x10), lit(1, 1 << 29), str(1, 0, 0), lit(0, GPIOC + 0x0c), ldr(2, 0, 0), b(-2)]), io());
    for (let i = 0; i < 20; i++) m2.cpu.step();
    expect(m2.cpu.r[2]).toBe(0x0001);
  });
  it('GPIO writes with the port clock off are ignored, and are not remembered when the clock comes on', () => {
    const m = new Stm32F1Machine(build([lit(0, GPIOC + 0x0c), lit(1, 0x2000), str(1, 0, 0), lit(0, RCC + 0x18), movs(1, 0x10), str(1, 0, 0),
      lit(0, GPIOC + 0x0c), ldr(2, 0, 0), b(-2)]), io());
    for (let i = 0; i < 12; i++) m.cpu.step();
    expect(m.cpu.r[2]).toBe(0);
    // reads with the clock off return 0 too
    const off = new Stm32F1Machine(build([lit(0, GPIOA + 0x04), ldr(2, 0, 0), b(-2)]), io());
    for (let i = 0; i < 3; i++) off.cpu.step();
    expect(off.cpu.r[2]).toBe(0);
  });
});

describe('STM32F103 USART, PLL and SysTick details (QA)', () => {
  const RCC = 0x40021000, USART = 0x40013800;
  const mk = (items: Item[], out: string[] = []) => new Stm32F1Machine(build(items), { readPin: () => 0, onSerial: (t: string) => out.push(t) });
  const sendWith = (cr1: number, clock = true) => {
    const out: string[] = [];
    const m = mk([lit(0, RCC + 0x18), lit(1, clock ? 1 << 14 : 0), str(1, 0, 0), lit(0, USART), lit(1, cr1), str(1, 0, 3), movs(1, 0x41), str(1, 0, 1), b(-2)], out);
    for (let i = 0; i < 12; i++) m.cpu.step();
    return out.join('');
  };
  it('USART1 transmits only when UE and TE are both set and the USART clock is on', () => {
    expect(sendWith((1 << 13) | (1 << 3))).toBe('A');
    expect(sendWith(1 << 13)).toBe(''); // TE clear
    expect(sendWith(1 << 3)).toBe(''); // UE clear
    expect(sendWith((1 << 13) | (1 << 3), false)).toBe(''); // no clock: CR1 write ignored
  });
  const sysclk = (cfgr: number) => { const m = mk([lit(0, RCC + 0x04), lit(1, cfgr), str(1, 0, 0), b(-2)]); for (let i = 0; i < 4; i++) m.cpu.step(); return m.sysclkHz(); };
  it('SYSCLK follows RCC_CFGR: HSI 8 MHz, HSE x9 PLL = 72 MHz, HSI/2 x16 PLL = 64 MHz, multiplier field decoded as value+2', () => {
    expect(sysclk(0)).toBe(8e6);
    expect(sysclk((7 << 18) | (1 << 16) | 2)).toBe(72e6); // PLLSRC=HSE, PLLMUL=x9, SW=PLL
    expect(sysclk((14 << 18) | 2)).toBe(64e6); // PLLSRC=HSI/2 (4 MHz), PLLMUL=x16
    expect(sysclk((0 << 18) | (1 << 16) | 2)).toBe(16e6); // x2
    expect(sysclk((7 << 18) | (1 << 16))).toBe(8e6); // PLL configured but SW still HSI
  });
  it('SysTick with CLKSOURCE=0 counts at HCLK/8, with CLKSOURCE=1 at HCLK', () => {
    const flagAfter = (ctrl: number, cycles: number) => {
      const m = mk([lit(0, 0xe000e010), movs(1, 9), str(1, 0, 1), movs(1, ctrl), str(1, 0, 0), b(-2)]);
      for (let i = 0; i < 5; i++) m.cpu.step();
      const start = m.cpu.cycles; while (m.cpu.cycles - start < cycles) m.cpu.step();
      return (m.readCtrl() & 0x10000) !== 0;
    };
    expect(flagAfter(5, 30)).toBe(true); // /1: LOAD+1 = 10 ticks
    expect(flagAfter(1, 30)).toBe(false); // /8: needs 80 cycles
    expect(flagAfter(1, 100)).toBe(true);
  });
});

describe('ARMv7-M core: QA survivors (sign extension, interworking, rotate carry)', () => {
  it('LDRSB sign-extends a byte; LDRSH sign-extends a half; LDRB/LDRH do not', () => {
    const { c, bus } = core([lit(0, 0x00010300), movs(1, 0), 0x5640 | (1 << 6) | (0 << 3) | 2, 0x5e40 | (1 << 6) | (0 << 3) | 3, ldrb(4, 0, 0), ldrh(5, 0, 0), b(-2)]);
    bus.write32(0x00010300, 0x0000f080);
    run(c, 6);
    expect(R(c, 2)).toBe(0xffffff80); // 0x80 -> -128
    expect(R(c, 3)).toBe(0xfffff080); // 0xf080 -> negative half
    expect(R(c, 4)).toBe(0x80); expect(R(c, 5)).toBe(0xf080);
    const p = core([lit(0, 0x00010300), movs(1, 0), 0x5640 | (1 << 6) | 2, b(-2)]);
    p.bus.write32(0x00010300, 0x7f); run(p.c, 3); expect(R(p.c, 2)).toBe(0x7f); // positive byte unchanged
  });
  it('POP {pc} needs the Thumb bit: an odd value returns, an even value halts loudly (ARM state)', () => {
    const ok = core([lit(0, 0x0000000d), push(1), movs(1, 0), pop(0, true), b(-2)], 0x28000);
    run(ok.c, 5); expect(ok.c.halted).toBeFalsy();
    const bad = core([lit(0, 0x0000000c), push(1), pop(0, true), b(-2)], 0x28000);
    run(bad.c, 4); expect(bad.c.halted).toMatch(/POP \{pc\}.*ARM-state/);
    const exc = core([lit(0, 0xfffffff9), push(1), pop(0, true), b(-2)], 0x28000);
    run(exc.c, 4); expect(exc.c.halted).toMatch(/exception return/);
  });
  it('RORS by a multiple of 32 leaves the value and sets carry to bit 31; by 0 leaves the carry alone', () => {
    const a = core([lit(0, 0x80000001), movs(1, 32), 0x41c8 /* rors r0,r1 */, b(-2)]);
    run(a.c, 3); expect(R(a.c, 0)).toBe(0x80000001); expect(a.c.c).toBe(true);
    const b64 = core([lit(0, 0x00000001), movs(1, 64), 0x41c8, b(-2)]);
    run(b64.c, 3); expect(R(b64.c, 0)).toBe(1); expect(b64.c.c).toBe(false);
    const z = core([lit(0, 0x00000001), movs(1, 1), movs(1, 0), 0x41c8, b(-2)]); // movs sets flags only N,Z
    run(z.c, 4); expect(R(z.c, 0)).toBe(1);
    const rot = core([lit(0, 0x00000003), movs(1, 1), 0x41c8, b(-2)]);
    run(rot.c, 3); expect(R(rot.c, 0)).toBe(0x80000001); expect(rot.c.c).toBe(true);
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

describe('STM32F103 bus: the whole access span is validated (no partial transactions)', () => {
  const mk = () => new Stm32F1Machine(build([movs(0, 1), b(-2)]), { readPin: () => 0, onSerial: () => {} });
  const FL = 64 * 1024, SR = 20 * 1024, SB = 0x20000000;
  const fault = (m: Stm32F1Machine, re: RegExp) => { expect(m.cpu.halted).toMatch(re); };

  it('SRAM: the last byte, halfword and aligned word work; the last unaligned word does not exist', () => {
    const m = mk(); const bus = m.cpu.bus;
    bus.write8(SB + SR - 1, 0x55); bus.write16(SB + SR - 2, 0xbeef); bus.write32(SB + SR - 4, 0xdeadbeef);
    expect(m.cpu.halted).toBeFalsy();
    expect(bus.read32(SB + SR - 4)).toBe(0xdeadbeef); expect(bus.read16(SB + SR - 2)).toBe(0xdead); expect(bus.read8(SB + SR - 1)).toBe(0xde);
    expect(m.cpu.halted).toBeFalsy();
  });
  it('SRAM read32 and read16 that cross the end fault; no zero-filled partial value is accepted (Security repro)', () => {
    for (const [fn, a] of [['read32', SB + SR - 1], ['read32', SB + SR - 2], ['read32', SB + SR - 3], ['read16', SB + SR - 1]] as Array<['read32' | 'read16', number]>) {
      const m = mk(); m.cpu.bus.write8(SB + SR - 1, 0x55);
      expect(m.cpu.halted).toBeFalsy();
      m.cpu.bus[fn](a);
      fault(m, /bus fault: read of \d bytes at 0x[0-9a-f]+ crosses the end of the region/);
    }
  });
  it('SRAM write32 and write16 that cross the end fault and change NO byte', () => {
    for (const [fn, a] of [['write32', SB + SR - 1], ['write32', SB + SR - 2], ['write32', SB + SR - 3], ['write16', SB + SR - 1]] as Array<['write32' | 'write16', number]>) {
      const m = mk(); m.sram.fill(0xaa);
      m.cpu.bus[fn](a, 0x11223344);
      fault(m, /bus fault: write of \d bytes at 0x[0-9a-f]+ crosses the end of the region/);
      expect(Array.from(m.sram.subarray(SR - 4))).toEqual([0xaa, 0xaa, 0xaa, 0xaa]);
    }
  });
  it('unaligned access INSIDE one SRAM region is supported (little endian), never partial', () => {
    const m = mk(); const bus = m.cpu.bus;
    bus.write32(SB + 1, 0x11223344); bus.write32(SB + 5, 0x55667788);
    expect(bus.read32(SB + 1)).toBe(0x11223344); expect(bus.read16(SB + 3)).toBe(0x1122);
    expect(Array.from(m.sram.subarray(0, 9))).toEqual([0, 0x44, 0x33, 0x22, 0x11, 0x88, 0x77, 0x66, 0x55]);
    expect(m.cpu.halted).toBeFalsy();
  });
  it('flash (0x08000000 and the boot alias at 0): last aligned word reads; crossing reads fault; crossing writes fault; inside writes are ignored silently as documented', () => {
    for (const base of [FLASH_BASE, 0]) {
      const m = mk(); const bus = m.cpu.bus;
      m.flash.set([1, 2, 3, 4], FL - 4);
      expect(bus.read32(base + FL - 4)).toBe(0x04030201); expect(bus.read8(base + FL - 1)).toBe(4); expect(m.cpu.halted).toBeFalsy();
      for (const a of [base + FL - 1, base + FL - 2, base + FL - 3]) { const x = mk(); x.cpu.bus.read32(a); fault(x, /crosses the end of the region/); }
      const h = mk(); h.cpu.bus.read16(base + FL - 1); fault(h, /crosses the end of the region/);
      const w = mk(); w.cpu.bus.write32(base + FL - 2, 1); fault(w, /write of 4 bytes .* crosses the end/);
      const ok = mk(); ok.cpu.bus.write32(base + 0x100, 1); expect(ok.cpu.halted).toBeFalsy();
    }
  });
  it('the first byte unmapped faults as unmapped, including just below SRAM and at the top of the address space', () => {
    for (const a of [SB - 2, SB - 1, 0x1ffffffc, 0xfffffffe, 0x60000000, FLASH_BASE + FL, FLASH_BASE + FL + 2]) {
      const m = mk(); m.cpu.bus.read32(a); fault(m, /bus fault: read of unmapped address/);
      const w = mk(); w.cpu.bus.write16(a, 1); fault(w, /bus fault: write to unmapped address/);
    }
  });
  it('peripheral words: an access that straddles a 32-bit register is refused explicitly, no register changes', () => {
    for (const [fn, a] of [['read32', 0x40010801], ['read32', 0x40010803], ['read16', 0x40010803], ['read32', 0xe000e011]] as Array<['read32' | 'read16', number]>) {
      const m = mk(); m.cpu.bus[fn](a); fault(m, /straddles a 32-bit peripheral register/);
    }
    for (const [fn, a] of [['write32', 0x40010c01], ['write16', 0x40010c03]] as Array<['write32' | 'write16', number]>) {
      const m = mk(); const before = m.regCount(); m.cpu.bus[fn](a, 0xffffffff);
      fault(m, /straddles a 32-bit peripheral register/); expect(m.regCount()).toBe(before);
    }
  });
  it('a peripheral access that runs past the end of the block faults as crossing the region end', () => {
    for (const a of [0x4ffffffe, 0x4fffffff]) { const m = mk(); m.cpu.bus.read32(a); fault(m, /crosses the end of the region/); }
    const m = mk(); m.cpu.bus.read32(0xe00ffffe); fault(m, /crosses the end of the region/);
    const m2 = mk(); m2.cpu.bus.read16(0xe00fffff); fault(m2, /crosses the end of the region/);
  });
  it('peripheral accesses that fit one word still work: byte and aligned halfword at the top of both peripheral blocks', () => {
    const m = mk(); const bus = m.cpu.bus;
    bus.read8(0x4fffffff); bus.read16(0x4ffffffe); bus.read32(0x4ffffffc); bus.read8(0xe00fffff); bus.read16(0xe00ffffe); bus.read32(0xe00ffffc);
    bus.write8(0x40000003, 1); bus.write16(0x40000002, 2);
    expect(m.cpu.halted).toBeFalsy();
  });
  it('an LDR instruction at the last SRAM byte halts the core with a bus fault instead of loading a partial value', () => {
    const m = new Stm32F1Machine(build([lit(1, SB + SR - 1), ldr(0, 1, 0), b(-2)]), { readPin: () => 0, onSerial: () => {} });
    m.cpu.bus.write8(SB + SR - 1, 0x55);
    for (let i = 0; i < 6 && !m.cpu.halted; i++) m.cpu.step();
    expect(m.cpu.halted).toMatch(/bus fault: read of 4 bytes at 0x20004fff crosses the end of the region/);
    expect(m.cpu.r[0]).not.toBe(0x55);
  });
});

describe('Blue Pill on-board LED (active-low PC13) through the real engine', () => {
  const engineWith = (bsrr: number | null) => {
    const items: Item[] = bsrr === null ? [b(-2)]
      : [lit(0, 0x40021018), movs(1, 0x10), str(1, 0, 0), lit(0, 0x40011004), lit(1, 0x44244444), str(1, 0, 0), lit(0, 0x40011010), lit(1, bsrr), str(1, 0, 0), b(-2)];
    const img = build(items);
    const board: any = { id: 'bp', boardKind: 'stm32f103-bluepill', x: 0, y: 0, activeFileGroupId: 'g', languageMode: 'hex', serialBaudRate: 115200, libraries: [],
      firmwareBinary: { format: 'bin', fileName: 'led.bin', bytes: [...img], baseAddress: BASE, entryPoint: BASE + 8, totalBytes: img.length, blocks: [{ address: BASE, data: [...img] }], checksumValid: true } };
    const e = new SimulationEngine({ format: 'tarboush-project', version: 1, exportedAt: '', name: 'led', activeBoardId: 'bp', boards: [board], fileGroups: { g: [] }, components: [], wires: [] } as any);
    for (let i = 0; i < 3; i++) e.step(20);
    return e.getTelemetry().boardLeds?.bp;
  };
  it('firmware that never touches PC13 leaves the LED off (undriven)', () => { expect(engineWith(null)).toBe(false); });
  it('PC13 output driven low lights it', () => { expect(engineWith(1 << 29)).toBe(true); });
  it('PC13 output driven high leaves it off', () => { expect(engineWith(1 << 13)).toBe(false); });
  it('a Blue Pill and a Pico W in one project both keep their LED in the one boardLeds map', () => {
    const img = build([lit(0, 0x40021018), movs(1, 0x10), str(1, 0, 0), lit(0, 0x40011004), lit(1, 0x44244444), str(1, 0, 0), lit(0, 0x40011010), lit(1, 1 << 29), str(1, 0, 0), b(-2)]);
    const bp: any = { id: 'bp', boardKind: 'stm32f103-bluepill', x: 0, y: 0, activeFileGroupId: 'g', languageMode: 'hex', serialBaudRate: 115200, libraries: [],
      firmwareBinary: { format: 'bin', fileName: 'led.bin', bytes: [...img], baseAddress: BASE, entryPoint: BASE + 8, totalBytes: img.length, blocks: [{ address: BASE, data: [...img] }], checksumValid: true } };
    const pw: any = { id: 'pw', boardKind: 'rp2040-pico-w', x: 400, y: 0, activeFileGroupId: 'h', languageMode: 'micropython', serialBaudRate: 115200, libraries: [] };
    const e = new SimulationEngine({ format: 'tarboush-project', version: 1, exportedAt: '', name: 'two', activeBoardId: 'bp', boards: [bp, pw],
      fileGroups: { g: [], h: [{ name: 'main.py', content: "from machine import Pin\nled = Pin('LED', Pin.OUT)\nled.value(1)\n" }] }, components: [], wires: [] } as any);
    for (let i = 0; i < 4; i++) e.step(30);
    expect(e.getTelemetry().boardLeds).toMatchObject({ bp: true, pw: true });
  });
});
