import { ArmV7M, type Bus } from './armv7m';
import type { McuPinDriveState } from '../spiceSolver';

/**
 * STM32F103 (Blue Pill, 64 KB flash / 20 KB SRAM) machine around the ARMv7-M core.
 * ACCURACY LABEL: generic-model. Modelled: flash (+ boot alias at 0), SRAM, RCC enable/ready bits, GPIO A-E
 * (CRL/CRH/IDR/ODR/BSRR/BRR; push-pull and open-drain outputs, analog input reads 0), USART1 transmit, SysTick polling (no interrupt delivery). Everything else under
 * 0x4000_0000 and the core peripheral block is a plain read/write register store with no behaviour.
 * Known limit: IDR of a push-pull OUTPUT reports ODR (what the pin drives), not the pin voltage, so contention with an external
 * driver is not visible to firmware. Reading the voltage would be more faithful but the board voltage lags the solver by a step,
 * which would make read-after-write unreliable. Open-drain and input pins do read the circuit.
 * NOT modelled: interrupts/NVIC, DMA, timers, ADC, I2C, SPI, USB, alternate-function pin output, bit-band alias.
 * Access to unmapped memory stops the core with a bus-fault message.
 */
export const FLASH_BASE = 0x08000000;
const SRAM_BASE = 0x20000000;
const PORT_BASE = [0x40010800, 0x40010c00, 0x40011000, 0x40011400, 0x40011800];
const PORTS = ['A', 'B', 'C', 'D', 'E'];

export interface MachineIo { readPin(id: string): number; onSerial(text: string): void }

/** Max distinct unmodelled peripheral registers kept (bounds memory); beyond it the core stops with a bus fault. */
export const MAX_GENERIC_REGS = 1024;

export class Stm32F1Machine {
  readonly cpu: ArmV7M;
  readonly flash: Uint8Array;
  readonly sram: Uint8Array;
  private regs = new Map<number, number>();
  private crl = [0x44444444, 0x44444444, 0x44444444, 0x44444444, 0x44444444];
  private crh = [0x44444444, 0x44444444, 0x44444444, 0x44444444, 0x44444444];
  private odr = [0, 0, 0, 0, 0];
  private rccCr = 0x83; private rccCfgr = 0; private apb2enr = 0; private apb1enr = 0; private ahbenr = 0x14;
  private usartCr1 = 0;
  private stCtrl = 0; private stLoad = 0; private stVal = 0; private stFlag = false; private stLast = 0; private stAcc = 0;

  constructor(image: Uint8Array, private io: MachineIo, flashKb = 64, ramKb = 20) {
    this.flash = new Uint8Array(flashKb * 1024).fill(0xff);
    this.flash.set(image.subarray(0, this.flash.length));
    this.sram = new Uint8Array(ramKb * 1024);
    const m = this;
    const bus: Bus = {
      read8: (a) => (m.read(a >>> 0, 1)) & 0xff,
      read16: (a) => (m.read(a >>> 0, 2)) & 0xffff,
      read32: (a) => m.read(a >>> 0, 4) >>> 0,
      write8: (a, v) => m.write(a >>> 0, v & 0xff, 1),
      write16: (a, v) => m.write(a >>> 0, v & 0xffff, 2),
      write32: (a, v) => m.write(a >>> 0, v >>> 0, 4),
    };
    this.cpu = new ArmV7M(bus);
    this.cpu.reset();
  }

  /** Current SYSCLK in Hz from the RCC registers (HSI 8 MHz, HSE 8 MHz, or PLL). AHB prescaler is not modelled. */
  sysclkHz(): number {
    const sw = this.rccCfgr & 3; // SWS (read back) follows SW at once in this model
    if (sw === 2) {
      const src = (this.rccCfgr >> 16) & 1 ? ((this.rccCfgr >> 17) & 1 ? 4e6 : 8e6) : 4e6;
      const mul = Math.min(16, ((this.rccCfgr >> 18) & 0xf) + 2);
      return src * mul;
    }
    return 8e6;
  }

  private fault(msg: string) { if (!this.cpu.halted) this.cpu.halted = `bus fault: ${msg} at pc 0x${(this.cpu.pc >>> 0).toString(16).padStart(8, '0')}`; }
  private clockOn(port: number) { return ((this.apb2enr >> (2 + port)) & 1) === 1; }

  private mem(arr: Uint8Array, off: number, size: number): number {
    let v = 0; for (let i = size - 1; i >= 0; i--) v = (v * 256) + (arr[off + i] ?? 0); return v;
  }
  private store(arr: Uint8Array, off: number, v: number, size: number) { for (let i = 0; i < size; i++) arr[off + i] = (v >>> (8 * i)) & 0xff; }

  // Every access is validated over its WHOLE span [a, a+size) before any byte is read or written. An access whose first byte is
  // in a region but whose span leaves it, and a peripheral access that straddles a 32-bit register word, is a bus fault: never a
  // partial transaction, never zero-fill or dropped bytes. Unaligned access inside one memory region is allowed (Cortex-M3
  // supports it for LDR/STR); unaligned access across a peripheral word is refused explicitly.
  private region(a: number, size: number): { kind: 'flash' | 'sram' | 'periph' | 'none'; lo: number; hi: number } {
    const fl = this.flash.length;
    if (a < fl) return { kind: 'flash', lo: 0, hi: fl }; // boot alias
    if (a >= FLASH_BASE && a < FLASH_BASE + fl) return { kind: 'flash', lo: FLASH_BASE, hi: FLASH_BASE + fl };
    if (a >= SRAM_BASE && a < SRAM_BASE + this.sram.length) return { kind: 'sram', lo: SRAM_BASE, hi: SRAM_BASE + this.sram.length };
    if (a >= 0x40000000 && a < 0x50000000) return { kind: 'periph', lo: 0x40000000, hi: 0x50000000 };
    if (a >= 0xe0000000 && a < 0xe0100000) return { kind: 'periph', lo: 0xe0000000, hi: 0xe0100000 };
    void size;
    return { kind: 'none', lo: 0, hi: 0 };
  }
  /** True when the whole span is valid; otherwise raises the bus fault and returns false. */
  private spanOk(a: number, size: number, what: 'read' | 'write'): boolean {
    const r = this.region(a, size);
    const hex = `0x${a.toString(16).padStart(8, '0')}`;
    if (r.kind === 'none') { this.fault(`${what} ${what === 'read' ? 'of' : 'to'} unmapped address ${hex}`); return false; }
    if (a + size > r.hi) { this.fault(`${what} of ${size} bytes at ${hex} crosses the end of the region`); return false; }
    if (r.kind === 'periph' && (a & 3) + size > 4) { this.fault(`${what} of ${size} bytes at ${hex} straddles a 32-bit peripheral register: unaligned peripheral access is not supported`); return false; }
    return true;
  }

  private read(a: number, size: number): number {
    if (!this.spanOk(a, size, 'read')) return 0;
    const r = this.region(a, size);
    if (r.kind === 'flash') return this.mem(this.flash, a - r.lo, size);
    if (r.kind === 'sram') return this.mem(this.sram, a - r.lo, size);
    const word = this.regRead((a & ~3) >>> 0);
    return size === 4 ? word : ((word >>> (8 * (a & 3))) & (size === 2 ? 0xffff : 0xff));
  }
  private write(a: number, v: number, size: number): void {
    if (!this.spanOk(a, size, 'write')) return;
    const r = this.region(a, size);
    if (r.kind === 'flash') return; // flash writes need the FPEC: ignored
    if (r.kind === 'sram') { this.store(this.sram, a - r.lo, v, size); return; }
    let word = v >>> 0;
    if (size !== 4) { const sh = 8 * (a & 3); const mask = (size === 2 ? 0xffff : 0xff) << sh; word = (((this.regRead((a & ~3) >>> 0) & ~mask) | ((v << sh) & mask)) >>> 0); }
    this.regWrite((a & ~3) >>> 0, word);
  }

  private gpioIdr(port: number): number {
    let idr = 0;
    for (let n = 0; n < 16; n++) {
      const cr = n < 8 ? this.crl[port] : this.crh[port]; const f = (cr >>> (4 * (n % 8))) & 0xf; const mode = f & 3, cnf = f >> 2;
      const odrHigh = ((this.odr[port] >> n) & 1) === 1; const ext = () => this.io.readPin(`P${PORTS[port]}${n}`) >= 1.65;
      if (mode === 0) { if (cnf !== 0 && ext()) idr |= 1 << n; } // analog input (CNF 0) reads 0: the Schmitt trigger is disconnected
      else if (cnf === 0) { if (odrHigh) idr |= 1 << n; } // push-pull output reads back what it drives
      else if (cnf === 1) { if (odrHigh && ext()) idr |= 1 << n; } // open-drain: low pulls to 0, high releases the line to the circuit
    }
    return idr;
  }
  private updateSysTick() {
    const cyc = this.cpu.cycles; const delta = cyc - this.stLast; this.stLast = cyc;
    if (!(this.stCtrl & 1) || this.stLoad === 0 || delta <= 0) return;
    this.stAcc += delta; const div = (this.stCtrl & 4) ? 1 : 8;
    let t = Math.floor(this.stAcc / div); this.stAcc -= t * div;
    if (t <= 0) return;
    if (this.stVal > 0) { if (t >= this.stVal) { t -= this.stVal; this.stVal = 0; this.stFlag = true; } else { this.stVal -= t; return; } }
    const period = this.stLoad + 1; const full = Math.floor(t / period);
    if (full > 0) this.stFlag = true;
    t -= full * period;
    if (t > 0) { this.stVal = this.stLoad - (t - 1); }
  }

  private regRead(a: number): number {
    for (let p = 0; p < 5; p++) if (a >= PORT_BASE[p] && a < PORT_BASE[p] + 0x400) {
      if (!this.clockOn(p)) return 0;
      switch (a - PORT_BASE[p]) { case 0: return this.crl[p]; case 4: return this.crh[p]; case 8: return this.gpioIdr(p); case 0xc: return this.odr[p]; default: return 0; }
    }
    switch (a) {
      case 0x40021000: { let v = this.rccCr; if (v & 1) v |= 2; if (v & (1 << 16)) v |= 1 << 17; if (v & (1 << 24)) v |= 1 << 25; return v >>> 0; }
      case 0x40021004: return ((this.rccCfgr & ~0xc) | (((this.rccCfgr & 3) << 2))) >>> 0;
      case 0x40021014: return this.ahbenr;
      case 0x40021018: return this.apb2enr;
      case 0x4002101c: return this.apb1enr;
      case 0x40013800: return this.apb2enr & (1 << 14) ? 0xc0 : 0; // USART1_SR: TXE | TC
      case 0x40013804: return 0;
      case 0x4001380c: return this.apb2enr & (1 << 14) ? this.usartCr1 : 0;
      case 0xe000e010: { this.updateSysTick(); const v = this.stCtrl | (this.stFlag ? 0x10000 : 0); this.stFlag = false; return v; }
      case 0xe000e014: return this.stLoad;
      case 0xe000e018: this.updateSysTick(); return this.stVal;
      default: return this.regs.get(a) ?? 0;
    }
  }
  private regWrite(a: number, v: number): void {
    for (let p = 0; p < 5; p++) if (a >= PORT_BASE[p] && a < PORT_BASE[p] + 0x400) {
      if (!this.clockOn(p)) return; // no clock: writes are ignored on real silicon
      switch (a - PORT_BASE[p]) {
        case 0: this.crl[p] = v; return; case 4: this.crh[p] = v; return;
        case 0xc: this.odr[p] = v & 0xffff; return;
        case 0x10: this.odr[p] = ((this.odr[p] & ~((v >>> 16) & 0xffff)) | (v & 0xffff)) & 0xffff; return; // BSy has priority over BRy
        case 0x14: this.odr[p] = this.odr[p] & ~(v & 0xffff); return;
        default: return;
      }
    }
    switch (a) {
      case 0x40021000: this.rccCr = v; return;
      case 0x40021004: this.rccCfgr = v; return;
      case 0x40021014: this.ahbenr = v; return;
      case 0x40021018: this.apb2enr = v; return;
      case 0x4002101c: this.apb1enr = v; return;
      case 0x4001380c: if (this.apb2enr & (1 << 14)) this.usartCr1 = v; return;
      case 0x40013804: if ((this.apb2enr & (1 << 14)) && (this.usartCr1 & (1 << 13)) && (this.usartCr1 & (1 << 3))) this.io.onSerial(String.fromCharCode(v & 0xff)); return;
      case 0xe000e010: this.updateSysTick(); this.stCtrl = v & 7; return;
      case 0xe000e014: this.updateSysTick(); this.stLoad = v & 0xffffff; return;
      case 0xe000e018: this.updateSysTick(); this.stVal = 0; this.stFlag = false; return;
      default:
        if (!this.regs.has(a) && this.regs.size >= MAX_GENERIC_REGS) { this.fault(`write to peripheral register 0x${a.toString(16).padStart(8, '0')} refused: more than ${MAX_GENERIC_REGS} distinct unmodelled registers touched`); return; }
        this.regs.set(a, v >>> 0);
    }
  }

  /** Number of distinct unmodelled registers stored (for tests). */
  regCount(): number { return this.regs.size; }

  /** SysTick CTRL read as firmware would (clears COUNTFLAG). */
  readCtrl(): number { return this.cpu.bus.read32(0xe000e010); }

  /** Drive state of one pin, e.g. "PC13". AF pins and pins on a gated port show as not driven (input). */
  pinDrive(name: string): McuPinDriveState {
    const port = PORTS.indexOf(name[1]); const n = Number(name.slice(2));
    const idle: McuPinDriveState = { mode: 'input', digitalHigh: false, pwmDuty: 0 };
    if (port < 0 || !(n >= 0 && n < 16) || !this.clockOn(port)) return idle;
    const cr = n < 8 ? this.crl[port] : this.crh[port]; const f = (cr >>> (4 * (n % 8))) & 0xf; const mode = f & 3, cnf = f >> 2;
    const high = ((this.odr[port] >> n) & 1) === 1;
    if (mode !== 0 && cnf === 0) return { mode: 'output', digitalHigh: high, pwmDuty: high ? 1 : 0 }; // general-purpose push-pull
    // General-purpose open-drain: ODR=1 releases the line (hi-Z, so it is an input to the circuit); ODR=0 pulls it low.
    if (mode !== 0 && cnf === 1) return high ? idle : { mode: 'output', digitalHigh: false, pwmDuty: 0 };
    if (mode === 0 && cnf === 2 && high) return { mode: 'input_pullup', digitalHigh: false, pwmDuty: 0 };
    return idle;
  }
  pinDrives(boardId: string): Record<string, McuPinDriveState> {
    const out: Record<string, McuPinDriveState> = {};
    for (let p = 0; p < 3; p++) for (let n = 0; n < 16; n++) out[`${boardId}:P${PORTS[p]}${n}`] = this.pinDrive(`P${PORTS[p]}${n}`);
    return out;
  }
}
