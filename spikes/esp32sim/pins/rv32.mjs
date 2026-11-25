// Tiny RV32I assembler for the pin-bridge fixtures (only what they use). Registers are numbers.
const r = (n) => n & 31;
export const lui = (rd, imm20) => ((imm20 << 12) | (r(rd) << 7) | 0x37) >>> 0;
const i = (op, f3, rd, rs1, imm) => (((imm & 0xfff) << 20) | (r(rs1) << 15) | (f3 << 12) | (r(rd) << 7) | op) >>> 0;
export const addi = (rd, rs1, imm) => i(0x13, 0, rd, rs1, imm);
export const andi = (rd, rs1, imm) => i(0x13, 7, rd, rs1, imm);
export const slli = (rd, rs1, sh) => i(0x13, 1, rd, rs1, sh);
export const srli = (rd, rs1, sh) => i(0x13, 5, rd, rs1, sh);
export const lw = (rd, rs1, imm) => i(0x03, 2, rd, rs1, imm);
export const sw = (rs2, rs1, imm) => ((((imm >> 5) & 0x7f) << 25) | (r(rs2) << 20) | (r(rs1) << 15) | (2 << 12) | ((imm & 0x1f) << 7) | 0x23) >>> 0;
export const bne = (rs1, rs2, off) => ((((off >> 12) & 1) << 31) | (((off >> 5) & 0x3f) << 25) | (r(rs2) << 20) | (r(rs1) << 15) | (1 << 12) | (((off >> 1) & 0xf) << 8) | (((off >> 11) & 1) << 7) | 0x63) >>> 0;
export const j = (off) => ((((off >> 20) & 1) << 31) | (((off >> 1) & 0x3ff) << 21) | (((off >> 11) & 1) << 20) | (((off >> 12) & 0xff) << 12) | 0x6f) >>> 0;

/** ESP image with one segment at `entry` (the app_direct form wasm-test.mjs uses for its S3 fixture). */
export function espImage(words, entry) {
  const body = new Uint8Array(words.length * 4), bv = new DataView(body.buffer);
  words.forEach((w, k) => bv.setUint32(k * 4, w, true));
  const app = new Uint8Array(24 + 8 + body.length), v = new DataView(app.buffer);
  app[0] = 0xe9; app[1] = 1; v.setUint32(4, entry, true);
  v.setUint32(24, entry, true); v.setUint32(28, body.length, true);
  app.set(body, 32);
  return app;
}

/** Load a 32-bit constant: [addi] when it fits 12 bits, else [lui, addi] (hi rounded for the sign-extended low part). */
export function li(rd, val) {
  if (val >= -2048 && val < 2048) return [addi(rd, 0, val)];
  const lo = ((val & 0xfff) << 20) >> 20, hi = ((val - lo) >>> 12) & 0xfffff;
  return lo ? [lui(rd, hi), addi(rd, rd, lo)] : [lui(rd, hi)];
}

const GPIO = 0x60004;                 // lui immediate: GPIO base 0x60004000 (esp32sim esp32c3 bus.rs, IDF gpio_reg.h)
/** Blink GPIO `pin`: OUT_W1TS / OUT_W1TC at 0x08 / 0x0C, ENABLE_W1TS at 0x24, `delay` loop iterations between edges. */
export function blinkApp(pin, delay, entry = 0x40380000) {
  const T0 = 5, T1 = 6, T2 = 7;
  const prog = [lui(T0, GPIO), addi(T1, 0, 1 << pin), sw(T1, T0, 0x24)];   // enable output
  const loopTop = prog.length;
  for (const reg of [0x08, 0x0c]) {                                            // high, delay, low, delay
    prog.push(sw(T1, T0, reg), ...li(T2, delay), addi(T2, T2, -1), bne(T2, 0, -4));
  }
  prog.push(j(-(prog.length - loopTop) * 4));                                  // back to the first sw
  return espImage(prog, entry);
}
/** Mirror input `inPin` (GPIO_IN at 0x3C) onto output `outPin` (GPIO_OUT at 0x04, ENABLE_W1TS at 0x24), forever. */
export function mirrorApp(inPin, outPin, entry = 0x40380000) {
  const T0 = 5, T1 = 6, T3 = 28;
  const prog = [
    lui(T0, GPIO), addi(T1, 0, 1 << outPin), sw(T1, T0, 0x24),
    lw(T3, T0, 0x3c), srli(T3, T3, inPin), andi(T3, T3, 1), slli(T3, T3, outPin), sw(T3, T0, 0x04),
  ];
  prog.push(j(-5 * 4));
  return espImage(prog, entry);
}
