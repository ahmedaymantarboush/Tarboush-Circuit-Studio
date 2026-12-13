// The three sites the pattern list named, held to the unit each sentence claims.
//
// 1. HAL_UART_Transmit said `${text.length} bytes`: characters labelled as bytes, and the offered length rather than what
//    the console took. An Arabic or accented line reported a byte count wrong by the UTF-8 ratio - the same defect that
//    cost a review round in the UART path.
// 2. sendSerialRx on the Arduino-mode runtime returned void and discarded the queue's count.
// 3. sendSerialRx on the AVR path discarded avr8js's per-byte answer, so the engine's console line could only say the
//    count was unknown when it was merely unread.
import { describe, expect, it } from 'vitest';
import { SimulationEngine } from '../simulation/simulationEngine';
import { Avr8HexRunner, createBoardRunner } from '../simulation/mcuEmulators';
import { getBoardDefinition } from '../catalog/mcuCatalog';
import type { FirmwareBinaryInfo } from '../types/circuit';

const wire = (id: string, a: [string, string], b: [string, string]) => ({ id, from: { nodeId: a[0], pinId: a[1] }, to: { nodeId: b[0], pinId: b[1] } });

function stm32Run(line: string) {
  const e = new SimulationEngine({ format: 'tarboush-project', version: 1, exportedAt: '', name: 'hal', activeBoardId: 'stm',
    boards: [{ id: 'stm', boardKind: 'stm32f103-bluepill', x: 0, y: 0, activeFileGroupId: 'g', languageMode: 'stm32hal', serialBaudRate: 115200, libraries: [] }],
    fileGroups: { g: [{ name: 'main.c', content: `#include "stm32f1xx_hal.h"\nvoid main(void) {\n  HAL_UART_Transmit(&huart1, "${line}", ${line.length}, 100);\n}\n` }] },
    components: [], wires: [] } as any);
  for (let i = 0; i < 6; i++) e.step(20);
  return (e.getProtocolEvents() as any[]).filter((x) => x.bus === 'UART').map((x) => `${x.summary} | ${x.detail}`);
}

function unoRun(target: { kind: string; pin: string }) {
  const boards = [
    { id: 'uno', boardKind: 'arduino-uno', x: 0, y: 0, activeFileGroupId: 'g1', languageMode: 'arduino', serialBaudRate: 115200, libraries: [] },
    { id: 'rx', boardKind: target.kind, x: 400, y: 0, activeFileGroupId: 'g2', languageMode: 'arduino', serialBaudRate: 115200, libraries: [] },
  ];
  const files = {
    g1: [{ name: 'main.ino', content: 'void setup(){ Serial.begin(115200); }\nvoid loop(){ Serial.println("café"); delay(200); }' }],
    g2: [{ name: 'main.ino', content: 'void setup(){ Serial.begin(115200); }\nvoid loop(){ delay(200); }' }],
  };
  const wires = [wire('w1', ['uno', 'D1'], ['rx', target.pin]), wire('w2', ['uno', 'GND'], ['rx', 'GND'])];
  const e = new SimulationEngine({ format: 'tarboush-project', version: 1, exportedAt: '', name: 'uno', activeBoardId: 'uno',
    boards, fileGroups: files, components: [], wires } as any);
  for (let i = 0; i < 30; i++) e.step(20);
  return (e.getProtocolEvents() as any[]).filter((x) => x.bus === 'UART').map((x) => `${x.summary} | ${x.detail}`);
}

describe('HAL_UART_Transmit counts in bytes, and says so', () => {
  it('an ASCII line reports the same number twice', () => {
    const lines = stm32Run('Hello');
    const line = lines.find((l) => l.includes('HAL_UART_Transmit')) ?? '';
    expect(line).toContain('5 bytes (5 characters)');
  });

  it('an Arabic line reports its UTF-8 bytes and its characters separately, and never calls characters bytes', () => {
    const text = 'سلام';
    const lines = stm32Run(text);
    const line = lines.find((l) => l.includes('HAL_UART_Transmit')) ?? '';
    const bytes = new TextEncoder().encode(text).length;
    expect(bytes).toBeGreaterThan(text.length); // the premise: more bytes than characters
    expect(line).toContain(`${bytes} bytes (${text.length} characters)`);
    // The old sentence would have read "4 bytes" for a 4-character, 8-byte line.
    expect(line).not.toContain(`${text.length} bytes `);
  });
});

describe('the console receive count is the receiver\'s answer on both runtimes', () => {
  it('the AVR hex runner reports what the USART receiver kept, per character', () => {
    // The runner has to BE the AVR machine runner: createBoardRunner only returns Avr8HexRunner when the board carries a
    // firmware image with bytes, and a board without one falls through to the interpreter - which is the site that was
    // already covered, under a title that claimed this one (reviewer B, 13 Dec).
    // ldi r16, 0x10 (RXEN0) ; sts 0xC1 (UCSR0B), r16 ; rjmp .-2 - a receiver that is enabled and then spins.
    const bytes = [0x00, 0xe1, 0x00, 0x93, 0xc1, 0x00, 0xff, 0xcf];
    const fw: FirmwareBinaryInfo = { format: 'ihex', fileName: 'spin.hex', bytes, baseAddress: 0, entryPoint: 0, totalBytes: bytes.length, blocks: [{ address: 0, data: bytes }] as FirmwareBinaryInfo['blocks'], checksumValid: true };
    const board: any = { id: 'avr1', boardKind: 'arduino-uno', x: 0, y: 0, activeFileGroupId: 'g', languageMode: 'hex', serialBaudRate: 115200, libraries: [], firmwareBinary: fw };
    const runner: any = createBoardRunner(board, getBoardDefinition('arduino-uno'), '', { onRadioEvent: () => undefined, onSerialOut: () => undefined, onProtocolEvent: () => undefined, readPinVoltage: () => 0 } as any);
    expect(runner).toBeInstanceOf(Avr8HexRunner);
    // Before the program runs, RXEN0 is clear and the receiver refuses every character: the answer is 0, not the 4 that
    // were offered. This is the half that a count taken from the offer cannot produce.
    expect(runner.sendSerialRx('café')).toBe(0);
    // Then the program enables the receiver and the same call is kept in full.
    for (let i = 0; i < 6; i++) runner.step(16);
    // One count per character: 'café' is 4 characters and 5 UTF-8 bytes, and the receiver answers per character.
    expect(runner.sendSerialRx('café')).toBe(4);
    expect(runner.sendSerialRx('')).toBe(0);
  });

  it('the Arduino-mode path reports the port queue\'s count in characters', () => {
    const lines = unoRun({ kind: 'esp32-c3', pin: 'GPIO20' });
    const line = lines.find((l) => l.includes('UART0')) ?? '';
    expect(line).toContain('Queued 6 of 6 characters');
  });

  it('the engine\'s console line for an AVR receiver reads the receiver\'s answer', () => {
    // A real hex board as the receiver, so the engine takes the AVR branch and not the interpreter's port queue.
    const bytes = [0x00, 0xe1, 0x00, 0x93, 0xc1, 0x00, 0xff, 0xcf]; // ldi r16,0x10 ; sts 0xC1,r16 ; rjmp .-2
    const fw: FirmwareBinaryInfo = { format: 'ihex', fileName: 'spin.hex', bytes, baseAddress: 0, entryPoint: 0, totalBytes: bytes.length, blocks: [{ address: 0, data: bytes }] as FirmwareBinaryInfo['blocks'], checksumValid: true };
    const boards = [
      { id: 'uno', boardKind: 'arduino-uno', x: 0, y: 0, activeFileGroupId: 'g1', languageMode: 'arduino', serialBaudRate: 115200, libraries: [] },
      { id: 'mega', boardKind: 'arduino-mega', x: 400, y: 0, activeFileGroupId: 'g2', languageMode: 'hex', serialBaudRate: 115200, libraries: [], firmwareBinary: fw },
    ];
    const files = { g1: [{ name: 'main.ino', content: 'void setup(){ Serial.begin(115200); }\nvoid loop(){ Serial.print("café"); delay(400); }' }], g2: [{ name: 'main.ino', content: '' }] };
    const wires = [wire('w1', ['uno', 'D1'], ['mega', 'D0']), wire('w2', ['uno', 'GND'], ['mega', 'GND'])];
    const e = new SimulationEngine({ format: 'tarboush-project', version: 1, exportedAt: '', name: 'avr-console', activeBoardId: 'uno',
      boards, fileGroups: files, components: [], wires } as any);
    for (let i = 0; i < 30; i++) e.step(20);
    const lines = (e.getProtocolEvents() as any[]).filter((x) => x.bus === 'UART').map((x) => `${x.summary} | ${x.detail}`);
    const line = lines.find((l) => l.includes('console UART receiver')) ?? '';
    expect(line, lines.join(' || ')).toContain('Queued 4 of 4 characters');
    expect(line).toContain("the receiver's own answer is the count");
  });
});
