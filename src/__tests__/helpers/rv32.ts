// Tiny RV32I assembler for engine fixtures (only what the tests use).
const r = (n: number) => n & 31;
const lui = (rd: number, imm20: number) => ((imm20 << 12) | (r(rd) << 7) | 0x37) >>> 0;
const iType = (op: number, f3: number, rd: number, rs1: number, imm: number) => (((imm & 0xfff) << 20) | (r(rs1) << 15) | (f3 << 12) | (r(rd) << 7) | op) >>> 0;
const addi = (rd: number, rs1: number, imm: number) => iType(0x13, 0, rd, rs1, imm);
const lw = (rd: number, rs1: number, imm: number) => iType(0x03, 2, rd, rs1, imm);
const andi = (rd: number, rs1: number, imm: number) => iType(0x13, 7, rd, rs1, imm);
const slli = (rd: number, rs1: number, sh: number) => iType(0x13, 1, rd, rs1, sh);
const srli = (rd: number, rs1: number, sh: number) => iType(0x13, 5, rd, rs1, sh);
const sw = (rs2: number, rs1: number, imm: number) => ((((imm >> 5) & 0x7f) << 25) | (r(rs2) << 20) | (r(rs1) << 15) | (2 << 12) | ((imm & 0x1f) << 7) | 0x23) >>> 0;
const bne = (rs1: number, rs2: number, off: number) => ((((off >> 12) & 1) << 31) | (((off >> 5) & 0x3f) << 25) | (r(rs2) << 20) | (r(rs1) << 15) | (1 << 12) | (((off >> 1) & 0xf) << 8) | (((off >> 11) & 1) << 7) | 0x63) >>> 0;
const j = (off: number) => ((((off >> 20) & 1) << 31) | (((off >> 1) & 0x3ff) << 21) | (((off >> 11) & 1) << 20) | (((off >> 12) & 0xff) << 12) | 0x6f) >>> 0;

export function espImage(words: number[], entry: number): Uint8Array {
  const body = new Uint8Array(words.length * 4);
  const bv = new DataView(body.buffer);
  words.forEach((w, k) => bv.setUint32(k * 4, w, true));
  const app = new Uint8Array(24 + 8 + body.length);
  const v = new DataView(app.buffer);
  app[0] = 0xe9; app[1] = 1;
  v.setUint32(4, entry, true); v.setUint32(24, entry, true); v.setUint32(28, body.length, true);
  app.set(body, 32);
  return app;
}
function li(rd: number, val: number): number[] {
  if (val >= -2048 && val < 2048) return [addi(rd, 0, val)];
  const lo = ((val & 0xfff) << 20) >> 20;
  const hi = ((val - lo) >>> 12) & 0xfffff;
  return lo ? [lui(rd, hi), addi(rd, rd, lo)] : [lui(rd, hi)];
}
const GPIO = 0x60004; // ESP32-C3 GPIO base 0x60004000
/** Blink GPIO `pin` with `delay` loop iterations between edges. ESP32-C3 (RISC-V) fixture. */
export function blinkApp(pin: number, delay: number, entry = 0x40380000): Uint8Array {
  const T0 = 5, T1 = 6, T2 = 7;
  const prog = [lui(T0, GPIO), addi(T1, 0, 1 << pin), sw(T1, T0, 0x24)];
  const top = prog.length;
  for (const reg of [0x08, 0x0c]) prog.push(sw(T1, T0, reg), ...li(T2, delay), addi(T2, T2, -1), bne(T2, 0, -4));
  prog.push(j(-(prog.length - top) * 4));
  return espImage(prog, entry);
}
/** Mirror input `inPin` onto output `outPin`, forever. */
export function mirrorApp(inPin: number, outPin: number, entry = 0x40380000): Uint8Array {
  const T0 = 5, T1 = 6, T3 = 28;
  const prog = [lui(T0, GPIO), addi(T1, 0, 1 << outPin), sw(T1, T0, 0x24), lw(T3, T0, 0x3c), srli(T3, T3, inPin), andi(T3, T3, 1), slli(T3, T3, outPin), sw(T3, T0, 0x04)];
  prog.push(j(-5 * 4));
  return espImage(prog, entry);
}
