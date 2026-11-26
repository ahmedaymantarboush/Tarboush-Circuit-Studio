/**
 * ARMv7-M (Cortex-M3) instruction core, written for this project (no third-party emulator code).
 *
 * ACCURACY LABEL: generic-model. Instructions run exactly (register and flag results follow the ARMv7-M
 * Architecture Reference Manual) but timing is 1 cycle per instruction, there are NO exceptions or interrupts,
 * and only a subset of Thumb-16 and Thumb-2 is implemented. Anything else stops the core with a clear message
 * (`halted`) instead of being skipped silently.
 */
export interface Bus {
  read8(a: number): number; read16(a: number): number; read32(a: number): number;
  write8(a: number, v: number): void; write16(a: number, v: number): void; write32(a: number, v: number): void;
}

const hex = (v: number, d = 8) => '0x' + (v >>> 0).toString(16).padStart(d, '0');

function shl(v: number, n: number, c: boolean): [number, boolean] {
  if (n === 0) return [v, c];
  if (n < 32) return [(v << n) | 0, ((v >>> (32 - n)) & 1) === 1];
  if (n === 32) return [0, (v & 1) === 1];
  return [0, false];
}
function shr(v: number, n: number, c: boolean): [number, boolean] {
  if (n === 0) return [v, c];
  if (n < 32) return [(v >>> n) | 0, ((v >>> (n - 1)) & 1) === 1];
  if (n === 32) return [0, (v >>> 31) === 1];
  return [0, false];
}
function sar(v: number, n: number, c: boolean): [number, boolean] {
  if (n === 0) return [v, c];
  if (n < 32) return [v >> n, ((v >> (n - 1)) & 1) === 1];
  return [v < 0 ? -1 : 0, v < 0];
}
function ror(v: number, n: number, c: boolean): [number, boolean] {
  if (n === 0) return [v, c];
  const k = n & 31;
  if (k === 0) return [v, (v >>> 31) === 1];
  const r = ((v >>> k) | (v << (32 - k))) | 0;
  return [r, (r >>> 31) === 1];
}

export class ArmV7M {
  readonly r = new Int32Array(16); // r[15] is unused: see pc
  pc = 0;
  n = false; z = false; c = false; v = false;
  cycles = 0;
  /** null while running; otherwise why the core stopped. */
  halted: string | null = null;
  private cur = 0;

  constructor(public bus: Bus) {}

  reset(): void {
    this.r.fill(0);
    this.r[13] = this.bus.read32(0) | 0;
    this.r[14] = -1;
    this.pc = this.bus.read32(4) & ~1;
    this.n = this.z = this.c = this.v = false;
    this.cycles = 0;
    this.halted = null;
  }

  private rd(i: number): number { return i === 15 ? (this.cur + 4) | 0 : this.r[i]; }
  private setNZ(x: number) { this.n = x < 0; this.z = x === 0; }
  private addc(a: number, b: number, cin: number, setFlags = true): number {
    const u = (a >>> 0) + (b >>> 0) + cin;
    const res = u | 0;
    if (setFlags) {
      this.n = res < 0; this.z = res === 0; this.c = u > 0xffffffff;
      this.v = (((a ^ res) & (b ^ res)) >>> 31) === 1;
    }
    return res;
  }
  private halt(msg: string) { this.halted = msg; this.pc = this.cur; }
  private unsupported(hw: number, hw2?: number) {
    this.halt(`unsupported instruction ${hex(hw, 4)}${hw2 === undefined ? '' : ' ' + hex(hw2, 4)} at pc ${hex(this.cur)}`);
  }
  /** Interworking branch. Only Thumb-state addresses are valid on Cortex-M. */
  private branch(target: number, label: string) {
    const t = target >>> 0;
    if (t >= 0xfffffff0) { this.halt(`unsupported ${label} to ${hex(t)} (exception return: exceptions are not modelled) at pc ${hex(this.cur)}`); return; }
    if ((t & 1) === 0) { this.halt(`${label} to ARM-state address ${hex(t)} at pc ${hex(this.cur)}`); return; }
    this.pc = t & ~1;
  }

  step(): void {
    if (this.halted) return;
    this.cur = this.pc;
    const hw = this.bus.read16(this.cur);
    this.pc = (this.cur + 2) | 0;
    this.cycles++;
    const top = hw >> 11;
    if (top === 0x1d || top === 0x1e || top === 0x1f) {
      const hw2 = this.bus.read16(this.pc);
      this.pc = (this.pc + 2) | 0;
      this.exec32(hw, hw2);
    } else {
      this.exec16(hw);
    }
  }

  private exec16(hw: number): void {
    const b = this.bus;
    const rdLo = hw & 7, rm3 = (hw >> 3) & 7, rn3 = (hw >> 3) & 7;
    switch (hw >> 13) {
      case 0: { // shift imm / add-sub
        const op = (hw >> 11) & 3;
        if (op === 3) {
          const imm = (hw >> 10) & 1, sub = (hw >> 9) & 1, x = (hw >> 6) & 7;
          const a = this.r[rn3], bb = imm ? x : this.r[x];
          this.r[rdLo] = sub ? this.addc(a, ~bb, 1) : this.addc(a, bb, 0);
          return;
        }
        let amt = (hw >> 6) & 0x1f; const val = this.r[rm3];
        let res: [number, boolean];
        if (op === 0) res = shl(val, amt, this.c);
        else { if (amt === 0) amt = 32; res = op === 1 ? shr(val, amt, this.c) : sar(val, amt, this.c); }
        this.r[rdLo] = res[0]; this.c = res[1]; this.setNZ(res[0]);
        return;
      }
      case 1: { // MOV/CMP/ADD/SUB imm8
        const rd = (hw >> 8) & 7, imm = hw & 0xff;
        switch ((hw >> 11) & 3) {
          case 0: this.r[rd] = imm; this.setNZ(imm); return;
          case 1: this.addc(this.r[rd], ~imm, 1); return;
          case 2: this.r[rd] = this.addc(this.r[rd], imm, 0); return;
          default: this.r[rd] = this.addc(this.r[rd], ~imm, 1); return;
        }
      }
      case 2: {
        if ((hw & 0xfc00) === 0x4000) return this.alu(hw);
        if ((hw & 0xfc00) === 0x4400) return this.hiReg(hw);
        if ((hw & 0xf800) === 0x4800) { // LDR literal
          const rt = (hw >> 8) & 7;
          this.r[rt] = b.read32((((this.cur + 4) & ~3) + (hw & 0xff) * 4) | 0) | 0; return;
        }
        // register offset load/store (0101 op Rm Rn Rt)
        const rm = (hw >> 6) & 7; const addr = (this.r[rn3] + this.r[rm]) | 0;
        switch ((hw >> 9) & 7) {
          case 0: b.write32(addr, this.r[rdLo]); return;
          case 1: b.write16(addr, this.r[rdLo]); return;
          case 2: b.write8(addr, this.r[rdLo]); return;
          case 3: this.r[rdLo] = (b.read8(addr) << 24) >> 24; return;
          case 4: this.r[rdLo] = b.read32(addr) | 0; return;
          case 5: this.r[rdLo] = b.read16(addr); return;
          case 6: this.r[rdLo] = b.read8(addr); return;
          default: this.r[rdLo] = (b.read16(addr) << 16) >> 16; return;
        }
      }
      case 3: { // load/store word/byte imm5
        const imm = (hw >> 6) & 0x1f; const byte = (hw >> 12) & 1; const load = (hw >> 11) & 1;
        const addr = (this.r[rn3] + (byte ? imm : imm * 4)) | 0;
        if (load) this.r[rdLo] = byte ? b.read8(addr) : b.read32(addr) | 0;
        else if (byte) b.write8(addr, this.r[rdLo]); else b.write32(addr, this.r[rdLo]);
        return;
      }
      case 4: {
        if ((hw & 0xf000) === 0x8000) { // halfword imm5
          const addr = (this.r[rn3] + ((hw >> 6) & 0x1f) * 2) | 0;
          if ((hw >> 11) & 1) this.r[rdLo] = b.read16(addr); else b.write16(addr, this.r[rdLo]);
          return;
        }
        // SP-relative load/store
        const rt = (hw >> 8) & 7; const addr = (this.r[13] + (hw & 0xff) * 4) | 0;
        if ((hw >> 11) & 1) this.r[rt] = b.read32(addr) | 0; else b.write32(addr, this.r[rt]);
        return;
      }
      case 5: return this.misc(hw);
      case 6: {
        if ((hw & 0xf000) === 0xc000) { // LDMIA/STMIA
          const rn = (hw >> 8) & 7; let addr = this.r[rn]; const list = hw & 0xff; const load = (hw >> 11) & 1;
          if (list === 0) return this.unsupported(hw);
          for (let i = 0; i < 8; i++) if (list & (1 << i)) { if (load) this.r[i] = b.read32(addr) | 0; else b.write32(addr, this.r[i]); addr = (addr + 4) | 0; }
          if (!(load && (list & (1 << rn)))) this.r[rn] = addr;
          return;
        }
        const cond = (hw >> 8) & 0xf;
        if (cond >= 0xe) return this.unsupported(hw); // UDF / SVC
        if (this.cond(cond)) { const off = ((hw & 0xff) << 24) >> 24; this.pc = (this.cur + 4 + off * 2) | 0; }
        return;
      }
      default: { // 111: B or 32-bit prefix (handled in step)
        if ((hw & 0xf800) === 0xe000) { const off = ((hw & 0x7ff) << 21) >> 21; this.pc = (this.cur + 4 + off * 2) | 0; return; }
        return this.unsupported(hw);
      }
    }
  }

  private cond(c: number): boolean {
    switch (c) {
      case 0: return this.z; case 1: return !this.z; case 2: return this.c; case 3: return !this.c;
      case 4: return this.n; case 5: return !this.n; case 6: return this.v; case 7: return !this.v;
      case 8: return this.c && !this.z; case 9: return !this.c || this.z;
      case 10: return this.n === this.v; case 11: return this.n !== this.v;
      case 12: return !this.z && this.n === this.v; case 13: return this.z || this.n !== this.v;
      default: return true;
    }
  }

  private alu(hw: number): void {
    const rd = hw & 7, rm = (hw >> 3) & 7; const a = this.r[rd], bb = this.r[rm];
    let res: number;
    switch ((hw >> 6) & 0xf) {
      case 0: res = a & bb; this.setNZ(res); this.r[rd] = res; return;
      case 1: res = a ^ bb; this.setNZ(res); this.r[rd] = res; return;
      case 2: { const s = shl(a, bb & 0xff, this.c); this.r[rd] = s[0]; this.c = s[1]; this.setNZ(s[0]); return; }
      case 3: { const s = shr(a, bb & 0xff, this.c); this.r[rd] = s[0]; this.c = s[1]; this.setNZ(s[0]); return; }
      case 4: { const s = sar(a, bb & 0xff, this.c); this.r[rd] = s[0]; this.c = s[1]; this.setNZ(s[0]); return; }
      case 5: this.r[rd] = this.addc(a, bb, this.c ? 1 : 0); return;
      case 6: this.r[rd] = this.addc(a, ~bb, this.c ? 1 : 0); return;
      case 7: { const s = ror(a, bb & 0xff, this.c); this.r[rd] = s[0]; this.c = s[1]; this.setNZ(s[0]); return; }
      case 8: this.setNZ(a & bb); return;
      case 9: this.r[rd] = this.addc(0, ~bb, 1); return;
      case 10: this.addc(a, ~bb, 1); return;
      case 11: this.addc(a, bb, 0); return;
      case 12: res = a | bb; this.setNZ(res); this.r[rd] = res; return;
      case 13: res = Math.imul(a, bb); this.setNZ(res); this.r[rd] = res; return;
      case 14: res = a & ~bb; this.setNZ(res); this.r[rd] = res; return;
      default: res = ~bb; this.setNZ(res); this.r[rd] = res; return;
    }
  }

  private hiReg(hw: number): void {
    const rd = ((hw >> 4) & 8) | (hw & 7), rm = (hw >> 3) & 0xf;
    switch ((hw >> 8) & 3) {
      case 0: { const v = (this.rd(rd) + this.rd(rm)) | 0; if (rd === 15) this.pc = v & ~1; else this.r[rd] = v; return; }
      case 1: this.addc(this.rd(rd), ~this.rd(rm), 1); return;
      case 2: { const v = this.rd(rm); if (rd === 15) this.pc = v & ~1; else this.r[rd] = v; return; }
      default: {
        const target = this.rd(rm);
        if ((hw >> 7) & 1) { this.r[14] = (this.cur + 2) | 1; this.branch(target, 'BLX'); } else this.branch(target, 'BX');
      }
    }
  }

  private misc(hw: number): void {
    const b = this.bus;
    if ((hw & 0xf000) === 0xa000) { // ADR / ADD Rd, SP/PC, imm8*4
      const rd = (hw >> 8) & 7, imm = (hw & 0xff) * 4;
      this.r[rd] = (((hw >> 11) & 1) ? this.r[13] + imm : ((this.cur + 4) & ~3) + imm) | 0; return;
    }
    if ((hw & 0xff00) === 0xb000) { const imm = (hw & 0x7f) * 4; this.r[13] = (this.r[13] + ((hw & 0x80) ? -imm : imm)) | 0; return; }
    if ((hw & 0xfe00) === 0xb400) { // PUSH
      const list = hw & 0xff, lr = (hw >> 8) & 1; let n = lr; for (let i = 0; i < 8; i++) if (list & (1 << i)) n++;
      let addr = (this.r[13] - 4 * n) | 0; this.r[13] = addr;
      for (let i = 0; i < 8; i++) if (list & (1 << i)) { b.write32(addr, this.r[i]); addr = (addr + 4) | 0; }
      if (lr) b.write32(addr, this.r[14]);
      return;
    }
    if ((hw & 0xfe00) === 0xbc00) { // POP
      const list = hw & 0xff, pcBit = (hw >> 8) & 1; let addr = this.r[13];
      for (let i = 0; i < 8; i++) if (list & (1 << i)) { this.r[i] = b.read32(addr) | 0; addr = (addr + 4) | 0; }
      let target = 0; if (pcBit) { target = b.read32(addr) | 0; addr = (addr + 4) | 0; }
      this.r[13] = addr;
      if (pcBit) this.branch(target, 'POP {pc}');
      return;
    }
    if ((hw & 0xff00) === 0xb200) { // SXTH SXTB UXTH UXTB
      const v = this.r[(hw >> 3) & 7]; const rd = hw & 7;
      this.r[rd] = [(v << 16) >> 16, (v << 24) >> 24, v & 0xffff, v & 0xff][(hw >> 6) & 3]; return;
    }
    if ((hw & 0xff00) === 0xba00) { // REV REV16 REVSH
      const v = this.r[(hw >> 3) & 7] >>> 0; const rd = hw & 7; const k = (hw >> 6) & 3;
      if (k === 0) this.r[rd] = (((v & 0xff) << 24) | ((v & 0xff00) << 8) | ((v >>> 8) & 0xff00) | (v >>> 24)) | 0;
      else if (k === 1) this.r[rd] = ((((v & 0x00ff00ff) << 8) | ((v >>> 8) & 0x00ff00ff))) | 0;
      else if (k === 3) { const h = ((v & 0xff) << 8) | ((v >>> 8) & 0xff); this.r[rd] = (h << 16) >> 16; }
      else return this.unsupported(hw);
      return;
    }
    if ((hw & 0xff00) === 0xbf00) { // hints; IT blocks are not supported
      if ((hw & 0xf) !== 0) return this.unsupported(hw);
      return; // NOP, YIELD, WFE, WFI, SEV: no-ops (no interrupts are modelled)
    }
    if ((hw & 0xffe8) === 0xb660) return; // CPSIE/CPSID: no interrupts are modelled
    if ((hw & 0xff00) === 0xbe00) { this.halt(`BKPT ${hw & 0xff} at pc ${hex(this.cur)}`); return; }
    this.unsupported(hw);
  }

  private exec32(hw1: number, hw2: number): void {
    const b = this.bus;
    // BL / B.W / B<cond>.W
    if ((hw1 & 0xf800) === 0xf000 && (hw2 & 0x8000)) {
      const s = (hw1 >> 10) & 1, j1 = (hw2 >> 13) & 1, j2 = (hw2 >> 11) & 1;
      const k = hw2 & 0x5000;
      if (k === 0x5000 || k === 0x1000) {
        const i1 = (~(j1 ^ s)) & 1, i2 = (~(j2 ^ s)) & 1;
        let imm = (s << 24) | (i1 << 23) | (i2 << 22) | ((hw1 & 0x3ff) << 12) | ((hw2 & 0x7ff) << 1);
        imm = (imm << 7) >> 7;
        if (k === 0x5000) this.r[14] = (this.cur + 4) | 1;
        this.pc = (this.cur + 4 + imm) | 0; return;
      }
      if (k === 0x0000) {
        const cond = (hw1 >> 6) & 0xf; if (cond >= 0xe) return this.unsupported(hw1, hw2);
        let imm = (s << 20) | (j2 << 19) | (j1 << 18) | ((hw1 & 0x3f) << 12) | ((hw2 & 0x7ff) << 1);
        imm = (imm << 11) >> 11;
        if (this.cond(cond)) this.pc = (this.cur + 4 + imm) | 0;
        return;
      }
      return this.unsupported(hw1, hw2); // BLX imm (ARM state)
    }
    const rdOf = (hw2 >> 8) & 0xf;
    // MOVW / MOVT
    if (((hw1 & 0xfbf0) === 0xf240 || (hw1 & 0xfbf0) === 0xf2c0) && !(hw2 & 0x8000)) {
      const imm16 = ((hw1 & 0xf) << 12) | (((hw1 >> 10) & 1) << 11) | (((hw2 >> 12) & 7) << 8) | (hw2 & 0xff);
      if (rdOf === 13 || rdOf === 15) return this.unsupported(hw1, hw2);
      this.r[rdOf] = (hw1 & 0xfbf0) === 0xf240 ? imm16 : ((this.r[rdOf] & 0xffff) | (imm16 << 16)) | 0;
      return;
    }
    // LDR/STR (B, H) with 12-bit immediate
    const memOp = hw1 & 0xfff0;
    if (memOp === 0xf8d0 || memOp === 0xf8c0 || memOp === 0xf890 || memOp === 0xf880 || memOp === 0xf8b0 || memOp === 0xf8a0) {
      const rn = hw1 & 0xf, rt = (hw2 >> 12) & 0xf;
      if (rn === 15 || rt === 15) return this.unsupported(hw1, hw2);
      const addr = (this.r[rn] + (hw2 & 0xfff)) | 0;
      switch (memOp) {
        case 0xf8d0: this.r[rt] = b.read32(addr) | 0; break;
        case 0xf8c0: b.write32(addr, this.r[rt]); break;
        case 0xf890: this.r[rt] = b.read8(addr); break;
        case 0xf880: b.write8(addr, this.r[rt]); break;
        case 0xf8b0: this.r[rt] = b.read16(addr); break;
        default: b.write16(addr, this.r[rt]);
      }
      return;
    }
    // data processing, modified 12-bit immediate
    if ((hw1 & 0xfa00) === 0xf000 && !(hw2 & 0x8000)) {
      const op = (hw1 >> 5) & 0xf, S = (hw1 >> 4) & 1, rn = hw1 & 0xf;
      const imm12 = (((hw1 >> 10) & 1) << 11) | (((hw2 >> 12) & 7) << 8) | (hw2 & 0xff);
      const imm8 = imm12 & 0xff; let val: number; let carry = this.c;
      if ((imm12 >> 10) === 0) {
        switch ((imm12 >> 8) & 3) {
          case 0: val = imm8; break;
          case 1: val = (imm8 << 16) | imm8; break;
          case 2: val = (imm8 << 24) | (imm8 << 8); break;
          default: val = (imm8 << 24) | (imm8 << 16) | (imm8 << 8) | imm8;
        }
      } else { const s = ror(0x80 | (imm12 & 0x7f), imm12 >> 7, this.c); val = s[0]; carry = s[1]; }
      val |= 0;
      if (rdOf === 13 || (rdOf === 15 && !(S && [0, 4, 8, 13].includes(op)))) return this.unsupported(hw1, hw2);
      const a = this.rd(rn);
      const logical = (res: number, test: boolean) => { if (S) { this.setNZ(res); this.c = carry; } if (!test) this.r[rdOf] = res; };
      switch (op) {
        case 0: return logical(a & val, rdOf === 15);
        case 1: return logical(a & ~val, false);
        case 2: return logical(rn === 15 ? val : a | val, false);
        case 3: return logical(rn === 15 ? ~val : a | ~val, false);
        case 4: return logical(a ^ val, rdOf === 15);
        case 8: { const res = this.addc(a, val, 0, !!S); if (rdOf !== 15) this.r[rdOf] = res; return; }
        case 10: { const res = this.addc(a, val, this.c ? 1 : 0, !!S); this.r[rdOf] = res; return; }
        case 11: { const res = this.addc(a, ~val, this.c ? 1 : 0, !!S); this.r[rdOf] = res; return; }
        case 13: { const res = this.addc(a, ~val, 1, !!S); if (rdOf !== 15) this.r[rdOf] = res; return; }
        case 14: { const res = this.addc(val, ~a, 1, !!S); this.r[rdOf] = res; return; }
        default: return this.unsupported(hw1, hw2);
      }
    }
    this.unsupported(hw1, hw2);
  }
}
