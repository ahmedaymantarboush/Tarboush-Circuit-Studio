import type { BoardDefinition, CpuDebugSnapshot, FirmwareBinaryInfo, TcsBoard } from '../../types/circuit';
import type { McuPinDriveState } from '../spiceSolver';
import type { BoardMonitor, RegisterEntry } from '../monitor';
import type { BoardRunner } from '../mcuEmulators';
import type { PeripheralBusCallbacks } from '../cPythonRuntime';
import { FLASH_BASE, Stm32F1Machine } from './stm32f1';

/** Most cycles run per step() call. Above this the runner falls behind real time and says so in the monitor. */
const MAX_CYCLES_PER_STEP = 400_000;
const hx = (v: number) => '0x' + (v >>> 0).toString(16).toUpperCase().padStart(8, '0');

/**
 * Runs a firmware image (bin/hex/elf blocks) for STM32F103 on the ARMv7-M core.
 * ACCURACY LABEL: generic-model (instruction subset, no interrupts, 1 cycle per instruction). See armv7m.ts and stm32f1.ts.
 */
export class Stm32F1Runner implements BoardRunner {
  private machine: Stm32F1Machine;
  private carry = 0;
  private reported = false;
  private behind = false;
  private flashKb: number;

  constructor(private board: TcsBoard, boardDef: BoardDefinition, private firmware: FirmwareBinaryInfo, private callbacks: PeripheralBusCallbacks) {
    this.flashKb = boardDef.flashKb || 64;
    const image = new Uint8Array(this.flashKb * 1024).fill(0xff);
    for (const blk of firmware.blocks) {
      for (let i = 0; i < blk.data.length; i++) {
        const off = ((blk.address + i) >>> 0) - FLASH_BASE;
        if (off >= 0 && off < image.length) image[off] = blk.data[i];
        else if ((blk.address >>> 0) + i < image.length) image[(blk.address >>> 0) + i] = blk.data[i];
      }
    }
    this.machine = new Stm32F1Machine(image, {
      readPin: (id) => this.callbacks.readPinVoltage(id),
      onSerial: (t) => this.callbacks.onSerialOut(t),
    }, this.flashKb, boardDef.ramKb || 20);
  }

  step(dtMs: number): void {
    const cpu = this.machine.cpu;
    const want = Math.max(0, dtMs) * (this.machine.sysclkHz() / 1000) + this.carry;
    const n = Math.min(MAX_CYCLES_PER_STEP, Math.floor(want));
    this.behind = want > MAX_CYCLES_PER_STEP;
    this.carry = this.behind ? 0 : want - n;
    for (let i = 0; i < n && !cpu.halted; i++) cpu.step();
    if (cpu.halted && !this.reported) {
      this.reported = true;
      this.callbacks.onProtocolEvent({ bus: 'Sim', boardId: this.board.id, summary: 'STM32 core stopped', detail: `[SIMULATED] ${cpu.halted}` });
    }
  }

  getPinDrives(): Record<string, McuPinDriveState> { return this.machine.pinDrives(this.board.id); }

  getDebugSnapshot(): CpuDebugSnapshot {
    const c = this.machine.cpu;
    const registers: Record<string, string | number> = {};
    for (let i = 0; i < 13; i++) registers[`R${i}`] = hx(c.r[i]);
    registers.LR = hx(c.r[14]);
    registers.flags = `${c.n ? 'N' : '-'}${c.z ? 'Z' : '-'}${c.c ? 'C' : '-'}${c.v ? 'V' : '-'}`;
    if (c.halted) registers.stopped = c.halted;
    return { boardId: this.board.id, engine: 'ARMv7-M core (STM32F103, subset)', pc: c.pc >>> 0, sp: c.r[13] >>> 0, cycles: c.cycles, halted: c.halted !== null, registers };
  }

  getMonitor(): BoardMonitor {
    const c = this.machine.cpu;
    const names = ['R0', 'R1', 'R2', 'R3', 'R4', 'R5', 'R6', 'R7', 'R8', 'R9', 'R10', 'R11', 'R12', 'SP', 'LR'];
    const entries: RegisterEntry[] = names.map((n, i) => ({ name: n, value: c.r[i] >>> 0, bits: 32 }));
    entries.push({ name: 'PC', value: c.pc >>> 0, bits: 32 });
    entries.push({ name: 'flags', value: (c.n ? 8 : 0) | (c.z ? 4 : 0) | (c.c ? 2 : 0) | (c.v ? 1 : 0), bits: 8, note: `${c.n ? 'N' : '-'}${c.z ? 'Z' : '-'}${c.c ? 'C' : '-'}${c.v ? 'V' : '-'}` });
    return {
      engine: 'ARMv7-M core (STM32F103, subset)',
      level: 'experimental',
      summary: [
        ['Cycles', String(c.cycles)],
        ['SYSCLK', `${(this.machine.sysclkHz() / 1e6).toFixed(0)} MHz`],
        ['State', c.halted ?? (this.behind ? 'running, slower than real time' : 'running')],
        ['Image', `${this.firmware.fileName} · ${this.firmware.totalBytes} B`],
        ['Not modelled', 'interrupts, DMA, timers, ADC, I2C, SPI, USB, alt-function pins; 1 cycle per instruction'],
      ],
      groups: [{ id: 'core', title: 'Core registers', entries }],
      regions: [
        { id: 'flash', label: 'Flash', base: FLASH_BASE, size: this.flashKb * 1024, used: this.firmware.totalBytes, readable: true },
        { id: 'ram', label: 'SRAM', base: 0x20000000, size: this.machine.sram.length, readable: true },
      ],
      variables: [],
      tasks: [],
    };
  }

  readMemory(regionId: string, offset: number, length: number): Uint8Array {
    const src = regionId === 'flash' ? this.machine.flash : regionId === 'ram' ? this.machine.sram : null;
    const out = new Uint8Array(length).fill(regionId === 'flash' ? 0xff : 0);
    if (src) for (let i = 0; i < length; i++) out[i] = src[offset + i] ?? out[i];
    return out;
  }
}
