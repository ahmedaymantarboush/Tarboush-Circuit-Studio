import { describe, expect, it } from 'vitest';
import { Avr8HexRunner } from '../simulation/mcuEmulators';
import { getBoardDefinition } from '../catalog/mcuCatalog';
import type { FirmwareBinaryInfo } from '../types/circuit';

/** Little-endian bytes of 16-bit AVR instruction words. */
function firmware(words: number[]): FirmwareBinaryInfo {
  const bytes = words.flatMap((w) => [w & 0xff, w >> 8]);
  return {
    format: 'ihex', fileName: 't.hex', bytes, baseAddress: 0, entryPoint: 0, totalBytes: bytes.length,
    blocks: [{ address: 0, data: bytes }] as FirmwareBinaryInfo['blocks'], checksumValid: true,
  };
}

function runner(words: number[], volts: Record<string, number>) {
  const def = getBoardDefinition('arduino-uno');
  const r = new Avr8HexRunner({ id: 'b' } as never, def, firmware(words), {
    onSerialOut: () => {}, onProtocolEvent: () => {}, readPinVoltage: (p: string | number) => volts[String(p)] ?? 0,
  } as never);
  return r;
}

// sbi PORTD,2 (pull-up on D2); sbi DDRB,5 (D13 output); loop: D2 low -> D13 high, D2 high -> D13 low.
const BUTTON_LED = [0x9a5a, 0x9a25, 0x9b4a, 0xc002, 0x982d, 0xcffc, 0x9a2d, 0xcffa];

describe('AVR hex runner', () => {
  it('INPUT_PULLUP: an open button reads HIGH and a pressed button (pin pulled to 0 V) reads LOW', () => {
    const volts: Record<string, number> = { D2: 5 }; // solver: pull-up with nothing connected = 5 V
    const r = runner(BUTTON_LED, volts);
    for (let i = 0; i < 5; i++) r.step(16);
    expect(r.getPinDrives()['b:D13'].digitalHigh).toBe(false); // released -> LED off
    volts.D2 = 0; // button pressed
    for (let i = 0; i < 5; i++) r.step(16);
    expect(r.getPinDrives()['b:D13'].digitalHigh).toBe(true); // pressed -> LED on
    volts.D2 = 5;
    for (let i = 0; i < 5; i++) r.step(16);
    expect(r.getPinDrives()['b:D13'].digitalHigh).toBe(false);
  });

  it('runs at real time: 16 ms of simulation = 16 ms x 16 MHz cycles (was 10x too slow)', () => {
    const r = runner([0xcfff], {});
    r.step(16);
    const cycles = r.getDebugSnapshot().cycles as number;
    expect(cycles).toBeGreaterThanOrEqual(256_000);
    expect(cycles).toBeLessThan(262_000);
  });

  it('a very long frame (tab in background) is capped instead of freezing the UI', () => {
    const r = runner([0xcfff], {});
    r.step(60_000);
    expect(r.getDebugSnapshot().cycles as number).toBeLessThanOrEqual(1_600_000 + 100);
  });

  it('analogRead path: ADC channel 0 sees the voltage on A0 (ADCH = 128 at 2.5 V of 5 V, left-adjusted)', () => {
    // ADMUX=0x60 (AVcc ref, ADLAR, ch0); ADCSRA=0xC7 (enable+start, /128); wait for ADSC clear; r18 = ADCH
    const prog = [0xe600, 0x9300, 0x007c, 0xec07, 0x9300, 0x007a, 0x9110, 0x007a, 0xfd16, 0xcffc, 0x9120, 0x0079, 0xcfff];
    const r = runner(prog, { A0: 2.5 });
    for (let i = 0; i < 4; i++) r.step(16);
    const adch = (r as unknown as { cpu: { data: Uint8Array } }).cpu.data[18];
    expect(adch).toBeGreaterThanOrEqual(127);
    expect(adch).toBeLessThanOrEqual(128);
  });

  // ADMUX value is the first word (ldi r16,imm): AVcc=0x60, INTERNAL 1.1 V=0xE0, EXTERNAL AREF=0x20 (all left-adjusted, ch0).
  const adcProg = (ldiAdmux: number) => [ldiAdmux, 0x9300, 0x007c, 0xec07, 0x9300, 0x007a, 0x9110, 0x007a, 0xfd16, 0xcffc, 0x9120, 0x0079, 0xcfff];
  const adch = (r: Avr8HexRunner) => (r as unknown as { cpu: { data: Uint8Array } }).cpu.data[18];

  it('analogReference(INTERNAL): REFS=11 uses the 1.1 V reference (0.55 V -> half scale)', () => {
    const r = runner(adcProg(0xee00), { A0: 0.55 });
    for (let i = 0; i < 4; i++) r.step(16);
    expect(adch(r)).toBeGreaterThanOrEqual(127);
    expect(adch(r)).toBeLessThanOrEqual(128);
  });

  it('analogReference(EXTERNAL): REFS=00 uses the voltage on the AREF pin (1.25 V of 2.5 V -> half scale)', () => {
    const r = runner(adcProg(0xe200), { A0: 1.25, AREF: 2.5 });
    for (let i = 0; i < 4; i++) r.step(16);
    expect(adch(r)).toBeGreaterThanOrEqual(127);
    expect(adch(r)).toBeLessThanOrEqual(128);
  });

  it('analogReference(EXTERNAL) with nothing on AREF falls back to the board voltage instead of saturating', () => {
    const r = runner(adcProg(0xe200), { A0: 2.5 });
    for (let i = 0; i < 4; i++) r.step(16);
    expect(adch(r)).toBeLessThanOrEqual(128);
    expect(adch(r)).toBeGreaterThanOrEqual(127);
  });
});
