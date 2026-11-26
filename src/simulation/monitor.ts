import type { CircuitTelemetry, ComponentDefinition, TcsProject } from '../types/circuit';
import { getComponentDefinition } from '../catalog/componentCatalog';

/** Read-only view of what a running board holds: registers, memories, interpreter state. */
export interface RegisterEntry {
  name: string;
  value: number;
  /** register width in bits (8, 16, 32) */
  bits: number;
  /** address in the CPU data space, when it has one */
  address?: number;
  /** human decode, e.g. SREG flags */
  note?: string;
}

export interface RegisterGroup {
  id: string;
  title: string;
  entries: RegisterEntry[];
}

export interface MemoryRegion {
  id: string;
  label: string;
  /** address of byte 0 in the MCU's own address space (for display) */
  base: number;
  size: number;
  /** bytes actually programmed / in use, when known */
  used?: number;
  /** false for layout-only regions that have no emulated contents */
  readable: boolean;
  note?: string;
}

export interface BoardMonitor {
  engine: string;
  /** "emulated" = real machine state; "experimental" = tiny instruction subset, most firmware will not run;
   *  "interpreted" = source-level runtime (no machine memory);
   *  "modeled" = a machine-code emulator of a generic model (not the real chip, not cycle-exact) */
  level: 'emulated' | 'experimental' | 'interpreted' | 'modeled';
  summary: Array<[string, string]>;
  groups: RegisterGroup[];
  regions: MemoryRegion[];
  variables: Array<{ scope: string; name: string; value: string }>;
  tasks: Array<{ name: string; state: string }>;
}

export interface Monitorable {
  getMonitor(): BoardMonitor;
  readMemory(regionId: string, offset: number, length: number): Uint8Array;
}

export const hex = (v: number, bits = 8) => `0x${(v >>> 0).toString(16).toUpperCase().padStart(bits / 4, '0')}`;
export const bin8 = (v: number) => (v & 0xff).toString(2).padStart(8, '0');

// ───────────────────────────── AVR ─────────────────────────────

/** ATmega48A/88A/168A/328P I/O map (datasheet "Register Summary"). Address is in data space. */
export const ATMEGA328P_IO: ReadonlyArray<readonly [number, string]> = [
  [0x23, 'PINB'], [0x24, 'DDRB'], [0x25, 'PORTB'], [0x26, 'PINC'], [0x27, 'DDRC'], [0x28, 'PORTC'], [0x29, 'PIND'], [0x2a, 'DDRD'], [0x2b, 'PORTD'],
  [0x35, 'TIFR0'], [0x36, 'TIFR1'], [0x37, 'TIFR2'], [0x3b, 'PCIFR'], [0x3c, 'EIFR'], [0x3d, 'EIMSK'], [0x3e, 'GPIOR0'],
  [0x3f, 'EECR'], [0x40, 'EEDR'], [0x41, 'EEARL'], [0x42, 'EEARH'], [0x43, 'GTCCR'],
  [0x44, 'TCCR0A'], [0x45, 'TCCR0B'], [0x46, 'TCNT0'], [0x47, 'OCR0A'], [0x48, 'OCR0B'],
  [0x4c, 'SPCR'], [0x4d, 'SPSR'], [0x4e, 'SPDR'], [0x53, 'SMCR'], [0x54, 'MCUSR'], [0x55, 'MCUCR'], [0x57, 'SPMCSR'],
  [0x5d, 'SPL'], [0x5e, 'SPH'], [0x5f, 'SREG'],
  [0x60, 'WDTCSR'], [0x61, 'CLKPR'], [0x64, 'PRR'], [0x66, 'OSCCAL'], [0x68, 'PCICR'], [0x69, 'EICRA'],
  [0x6b, 'PCMSK0'], [0x6c, 'PCMSK1'], [0x6d, 'PCMSK2'], [0x6e, 'TIMSK0'], [0x6f, 'TIMSK1'], [0x70, 'TIMSK2'],
  [0x78, 'ADCL'], [0x79, 'ADCH'], [0x7a, 'ADCSRA'], [0x7b, 'ADCSRB'], [0x7c, 'ADMUX'], [0x7e, 'DIDR0'], [0x7f, 'DIDR1'],
  [0x80, 'TCCR1A'], [0x81, 'TCCR1B'], [0x82, 'TCCR1C'], [0x84, 'TCNT1L'], [0x85, 'TCNT1H'], [0x86, 'ICR1L'], [0x87, 'ICR1H'],
  [0x88, 'OCR1AL'], [0x89, 'OCR1AH'], [0x8a, 'OCR1BL'], [0x8b, 'OCR1BH'],
  [0xb0, 'TCCR2A'], [0xb1, 'TCCR2B'], [0xb2, 'TCNT2'], [0xb3, 'OCR2A'], [0xb4, 'OCR2B'], [0xb6, 'ASSR'],
  [0xb8, 'TWBR'], [0xb9, 'TWSR'], [0xba, 'TWAR'], [0xbb, 'TWDR'], [0xbc, 'TWCR'], [0xbd, 'TWAMR'],
  [0xc0, 'UCSR0A'], [0xc1, 'UCSR0B'], [0xc2, 'UCSR0C'], [0xc4, 'UBRR0L'], [0xc5, 'UBRR0H'], [0xc6, 'UDR0'],
];

export const SREG_FLAGS = ['C', 'Z', 'N', 'V', 'S', 'H', 'T', 'I'] as const;
export const decodeSreg = (v: number) =>
  [...SREG_FLAGS].reverse().map((f, i) => (v & (0x80 >> i) ? f : f.toLowerCase())).join(' ');

/** ARM xPSR: N Z C V (bits 31..28), T (24), exception number (5:0). */
export const decodeXpsr = (v: number) => {
  const flag = (bit: number, c: string) => (v & (1 << bit) ? c : c.toLowerCase());
  return `${flag(31, 'N')}${flag(30, 'Z')}${flag(29, 'C')}${flag(28, 'V')} ${flag(24, 'T')} exc=${v & 0x3f}`;
};

export const AVR_EEPROM_BYTES = (kind: string): number => (kind.includes('mega2560') || kind.includes('mega-2560') || kind.includes('mega') ? 4096 : kind.includes('attiny85') ? 512 : 1024);

// ───────────────────────────── components ─────────────────────────────

export interface ComponentMonitorEntry {
  id: string;
  label: string;
  kind: string;
  name: string;
  partNumber: string;
  props: Record<string, unknown>;
  state: Record<string, unknown>;
  i2cAddress?: number;
  pins: Array<{ id: string; label: string; type: string; voltage: number; wired: boolean }>;
}

/** Everything the simulator knows about each placed part: props, solved electrical state, per-pin voltage, wiring. */
export function buildComponentMonitor(
  project: TcsProject,
  telemetry: CircuitTelemetry,
  customComponents: ComponentDefinition[],
): ComponentMonitorEntry[] {
  const wired = new Set<string>();
  for (const w of project.wires) {
    wired.add(`${w.from.nodeId}:${w.from.pinId}`);
    wired.add(`${w.to.nodeId}:${w.to.pinId}`);
  }
  return project.components.map((c) => {
    const def = getComponentDefinition(c.kind, customComponents);
    return {
      id: c.id,
      label: c.label ?? c.id,
      kind: c.kind,
      name: def.name,
      partNumber: def.partNumber,
      props: { ...def.defaultProps, ...(c.props ?? {}) },
      state: telemetry.componentStates[c.id] ?? {},
      i2cAddress: def.i2cAddress,
      pins: def.pins.map((p) => ({
        id: p.id,
        label: p.label,
        type: p.type,
        voltage: telemetry.nodeVoltages[`${c.id}:${p.id}`] ?? 0,
        wired: wired.has(`${c.id}:${p.id}`),
      })),
    };
  });
}
