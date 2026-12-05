import type { ArchFamily, FirmwareBinaryBlock, FirmwareBinaryInfo } from '../types/circuit';

export interface ParsedHexResult {
  valid: boolean;
  errors: string[];
  info: FirmwareBinaryInfo;
}

/**
 * Parse an Intel HEX (.hex) text file with full Record Types 00..05 and checksum validation.
 */
export function parseIntelHex(content: string, fileName = 'firmware.hex'): ParsedHexResult {
  const lines = content
    .replace(/\r\n/g, '\n')
    .split('\n')
    .map((l) => l.trim())
    .filter((l) => l.length > 0);

  const errors: string[] = [];
  if (lines.length === 0) {
    return {
      valid: false,
      errors: ['Empty Intel HEX file'],
      info: emptyBinaryInfo('ihex', fileName, false, content),
    };
  }

  let upperBase = 0;
  let entryPoint = 0;
  let seenEof = false;
  const memMap = new Map<number, number>();
  let minAddr = Infinity;
  let maxAddr = -1;

  for (let idx = 0; idx < lines.length; idx++) {
    const line = lines[idx];
    if (!line.startsWith(':')) {
      errors.push(`Line ${idx + 1}: Missing ':' record prefix`);
      continue;
    }
    const hexBody = line.slice(1);
    if (hexBody.length < 10 || hexBody.length % 2 !== 0 || !/^[0-9a-fA-F]+$/.test(hexBody)) {
      errors.push(`Line ${idx + 1}: Invalid hex characters or length`);
      continue;
    }

    const bytes: number[] = [];
    for (let i = 0; i < hexBody.length; i += 2) {
      bytes.push(parseInt(hexBody.slice(i, i + 2), 16));
    }

    const byteCount = bytes[0];
    if (bytes.length !== byteCount + 5) {
      errors.push(`Line ${idx + 1}: Declared length ${byteCount} does not match ${bytes.length - 5} data bytes`);
      continue;
    }

    const sum = bytes.reduce((acc, b) => (acc + b) & 0xff, 0);
    if (sum !== 0) {
      errors.push(`Line ${idx + 1}: Checksum mismatch`);
      continue;
    }

    const addr16 = (bytes[1] << 8) | bytes[2];
    const recordType = bytes[3];
    const data = bytes.slice(4, 4 + byteCount);

    switch (recordType) {
      case 0x00: {
        const absBase = (upperBase + addr16) >>> 0;
        for (let i = 0; i < data.length; i++) {
          const addr = (absBase + i) >>> 0;
          memMap.set(addr, data[i]);
          if (addr < minAddr) minAddr = addr;
          if (addr > maxAddr) maxAddr = addr;
        }
        break;
      }
      case 0x01:
        seenEof = true;
        break;
      case 0x02:
        if (data.length >= 2) {
          upperBase = (((data[0] << 8) | data[1]) << 4) >>> 0;
        }
        break;
      case 0x03:
        if (data.length >= 4) {
          const cs = (data[0] << 8) | data[1];
          const ip = (data[2] << 8) | data[3];
          entryPoint = ((cs << 4) + ip) >>> 0;
        }
        break;
      case 0x04:
        if (data.length >= 2) {
          upperBase = (((data[0] << 8) | data[1]) << 16) >>> 0;
        }
        break;
      case 0x05:
        if (data.length >= 4) {
          entryPoint = ((data[0] << 24) | (data[1] << 16) | (data[2] << 8) | data[3]) >>> 0;
        }
        break;
      default:
        errors.push(`Line ${idx + 1}: Unsupported record type 0x${recordType.toString(16).padStart(2, '0')}`);
    }
  }

  if (!seenEof) {
    errors.push('Missing Intel HEX End-Of-File record (:00000001FF)');
  }

  const sortedAddrs = Array.from(memMap.keys()).sort((a, b) => a - b);
  const blocks: FirmwareBinaryBlock[] = [];
  if (sortedAddrs.length > 0) {
    let curStart = sortedAddrs[0];
    let curData: number[] = [memMap.get(curStart)!];
    for (let i = 1; i < sortedAddrs.length; i++) {
      const addr = sortedAddrs[i];
      if (addr === curStart + curData.length) {
        curData.push(memMap.get(addr)!);
      } else {
        blocks.push({ address: curStart, data: curData });
        curStart = addr;
        curData = [memMap.get(addr)!];
      }
    }
    blocks.push({ address: curStart, data: curData });
  }

  const baseAddress = Number.isFinite(minAddr) ? minAddr : 0;
  const flatSize = maxAddr >= baseAddress ? Math.min(262144, maxAddr - baseAddress + 1) : 0;
  const flatBytes = new Array<number>(flatSize).fill(0xff);
  for (const [addr, val] of memMap.entries()) {
    const rel = addr - baseAddress;
    if (rel >= 0 && rel < flatSize) flatBytes[rel] = val;
  }

  let archHint = 'AVR8 / Generic';
  if (baseAddress >= 0x08000000 && baseAddress < 0x08200000) archHint = 'STM32 ARM Cortex-M Flash';
  else if (baseAddress >= 0x10000000 && baseAddress < 0x12000000) archHint = 'RP2040 / RP2350 XIP Flash';
  else if (baseAddress >= 0x40000000 || baseAddress === 0x1000) archHint = 'ESP32 / RISC-V Firmware';

  const valid = errors.length === 0 && memMap.size > 0;
  return {
    valid,
    errors,
    info: {
      format: 'ihex',
      fileName,
      rawText: content,
      bytes: flatBytes,
      baseAddress,
      entryPoint: entryPoint || baseAddress,
      totalBytes: memMap.size,
      blocks,
      archHint,
      checksumValid: valid,
    },
  };
}

/**
 * Parse a UF2 file (e.g., Raspberry Pi Pico RP2040 / RP2350 / ESP32-S2/S3 UF2).
 */
export function parseUF2(bytes: Uint8Array, fileName = 'firmware.uf2'): ParsedHexResult {
  const errors: string[] = [];
  if (bytes.length < 512 || bytes.length % 512 !== 0) {
    errors.push('UF2 file must consist of 512-byte blocks');
  }
  const blocks: FirmwareBinaryBlock[] = [];
  const allBytes: number[] = [];
  let baseAddress = Infinity;
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);

  for (let off = 0; off + 512 <= bytes.length; off += 512) {
    const magic0 = view.getUint32(off, true);
    const magic1 = view.getUint32(off + 4, true);
    const magicEnd = view.getUint32(off + 508, true);
    if (magic0 !== 0x0a324655 || magic1 !== 0x9e5d5157 || magicEnd !== 0x0ab16f30) {
      errors.push(`Block ${off / 512}: Invalid UF2 magic bytes`);
      continue;
    }
    const targetAddr = view.getUint32(off + 12, true);
    const payloadSize = view.getUint32(off + 16, true);
    const data = Array.from(bytes.slice(off + 32, off + 32 + Math.min(payloadSize, 476)));
    if (targetAddr < baseAddress) baseAddress = targetAddr;
    blocks.push({ address: targetAddr, data });
    allBytes.push(...data);
  }

  const valid = errors.length === 0 && blocks.length > 0;
  return {
    valid,
    errors,
    info: {
      format: 'uf2',
      fileName,
      bytes: allBytes,
      baseAddress: Number.isFinite(baseAddress) ? baseAddress : 0x10000000,
      entryPoint: Number.isFinite(baseAddress) ? baseAddress : 0x10000000,
      totalBytes: allBytes.length,
      blocks,
      archHint: baseAddress >= 0x10000000 ? 'RP2040 / RP2350 UF2' : 'ESP / UF2 Image',
      checksumValid: valid,
    },
  };
}

/**
 * Parse a 32-bit ELF executable (basic PT_LOAD extraction for AVR / ARM / RISC-V / ESP).
 */
export function parseELF32(bytes: Uint8Array, fileName = 'firmware.elf'): ParsedHexResult {
  const errors: string[] = [];
  if (
    bytes.length < 52 ||
    bytes[0] !== 0x7f ||
    bytes[1] !== 0x45 ||
    bytes[2] !== 0x4c ||
    bytes[3] !== 0x46
  ) {
    return {
      valid: false,
      errors: ['Not a valid ELF binary'],
      info: emptyBinaryInfo('elf', fileName, false),
    };
  }
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const machine = view.getUint16(18, true);
  const entryPoint = view.getUint32(24, true);
  const phoff = view.getUint32(28, true);
  const phentsize = view.getUint16(42, true);
  const phnum = view.getUint16(44, true);

  let archHint = `ELF32 (machine=0x${machine.toString(16)})`;
  if (machine === 0x53) archHint = 'AVR ELF32';
  else if (machine === 0x28) archHint = 'ARM Cortex-M ELF32';
  else if (machine === 0xf3) archHint = 'RISC-V (ESP32-C3/C6) ELF32';
  else if (machine === 0x5e) archHint = 'Xtensa (ESP32/S2/S3) ELF32';

  const blocks: FirmwareBinaryBlock[] = [];
  const allBytes: number[] = [];
  let minAddr = Infinity;

  for (let i = 0; i < phnum; i++) {
    const off = phoff + i * phentsize;
    if (off + 32 > bytes.length) break;
    const pType = view.getUint32(off, true);
    if (pType !== 1) continue; // PT_LOAD
    const pOffset = view.getUint32(off + 4, true);
    const pPaddr = view.getUint32(off + 12, true);
    const pFilesz = view.getUint32(off + 16, true);
    if (pFilesz === 0 || pOffset + pFilesz > bytes.length) continue;
    const data = Array.from(bytes.slice(pOffset, pOffset + pFilesz));
    if (pPaddr < minAddr) minAddr = pPaddr;
    blocks.push({ address: pPaddr, data });
    allBytes.push(...data);
  }

  return {
    valid: blocks.length > 0,
    errors,
    info: {
      format: 'elf',
      fileName,
      bytes: allBytes,
      baseAddress: Number.isFinite(minAddr) ? minAddr : entryPoint,
      entryPoint,
      totalBytes: allBytes.length,
      blocks,
      archHint,
      checksumValid: blocks.length > 0,
    },
  };
}

/**
 * Parse raw .bin binary (detecting ESP-IDF 0xE9 magic header when present).
 *
 * An ESP-IDF app image is a header, a segment table, and then the segments' bytes. Those bytes are not one flash block at
 * baseAddr: saying they were made the built-in executor copy the header and the segment table into flash as if they were
 * code. When the magic and a known chip id are present, the blocks are the segments at the load addresses the table names,
 * and the entry point falls inside one of them. When such an image's segment table runs past the end of the file there is
 * no honest block to give, so the blocks are empty and the fallback refuses the image instead of starting it empty.
 * A file that only starts with 0xE9 but names no known chip is not treated as an ESP-IDF image and keeps the old shape.
 */
export function parseRawBinary(
  bytes: Uint8Array,
  fileName = 'firmware.bin',
  baseAddr = 0x10000
): ParsedHexResult {
  let entryPoint = baseAddr;
  let archHint = 'Raw Binary Flash Image';
  let blocks: Array<{ address: number; data: number[] }> = [{ address: baseAddr, data: Array.from(bytes) }];
  if (bytes.length >= 24 && bytes[0] === 0xe9) {
    const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    entryPoint = view.getUint32(4, true);
    const chipId = view.getUint16(12, true);
    const chipNames: Record<number, string> = {
      0x0000: 'ESP32 (Xtensa LX6)',
      0x0002: 'ESP32-S2 (Xtensa LX7)',
      0x0005: 'ESP32-C3 (RISC-V)',
      0x0009: 'ESP32-S3 (Xtensa LX7)',
      0x000c: 'ESP32-C2',
      0x000d: 'ESP32-C6 (RISC-V)',
      0x0010: 'ESP32-H2 (RISC-V)',
      0x0012: 'ESP32-P4',
    };
    archHint = `ESP-IDF Binary (${chipNames[chipId] ?? `ChipID 0x${chipId.toString(16)}`})`;
    if (chipNames[chipId] !== undefined) {
      const segs = bytes[1];
      const parsed: Array<{ address: number; data: number[] }> = [];
      let off = 24;
      let whole = segs >= 1;
      for (let i = 0; i < segs && whole; i++) {
        if (off + 8 > bytes.length) { whole = false; break; }
        const dest = view.getUint32(off, true);
        const len = view.getUint32(off + 4, true);
        if (off + 8 + len > bytes.length) { whole = false; break; }
        parsed.push({ address: dest, data: Array.from(bytes.subarray(off + 8, off + 8 + len)) });
        off += 8 + len;
      }
      blocks = whole ? parsed : [];
    }
  }
  const arr = Array.from(bytes);
  return {
    valid: arr.length > 0,
    errors: arr.length === 0 ? ['Empty binary file'] : [],
    info: {
      format: 'bin',
      fileName,
      bytes: arr,
      baseAddress: baseAddr,
      entryPoint,
      totalBytes: arr.length,
      blocks,
      archHint,
      checksumValid: arr.length > 0,
    },
  };
}

export function autoParseFirmwareBytes(bytes: Uint8Array, fileName: string): ParsedHexResult {
  const lower = fileName.toLowerCase();
  if (lower.endsWith('.hex') || lower.endsWith('.ihex')) {
    return parseIntelHex(new TextDecoder().decode(bytes), fileName);
  }
  if (lower.endsWith('.uf2')) {
    return parseUF2(bytes, fileName);
  }
  if (lower.endsWith('.elf')) {
    return parseELF32(bytes, fileName);
  }
  // Sniff magic bytes if extension is unknown
  if (bytes[0] === 0x3a) {
    return parseIntelHex(new TextDecoder().decode(bytes), fileName);
  }
  if (bytes[0] === 0x7f && bytes[1] === 0x45 && bytes[2] === 0x4c && bytes[3] === 0x46) {
    return parseELF32(bytes, fileName);
  }
  if (bytes.length >= 512 && bytes[0] === 0x55 && bytes[1] === 0x46 && bytes[2] === 0x32 && bytes[3] === 0x0a) {
    return parseUF2(bytes, fileName);
  }
  return parseRawBinary(bytes, fileName);
}

function emptyBinaryInfo(
  format: FirmwareBinaryInfo['format'],
  fileName: string,
  checksumValid: boolean,
  rawText?: string
): FirmwareBinaryInfo {
  return {
    format,
    fileName,
    rawText,
    bytes: [],
    baseAddress: 0,
    entryPoint: 0,
    totalBytes: 0,
    blocks: [],
    checksumValid,
  };
}

/**
 * Encode byte blocks into a valid Intel HEX string with record type 04 (Extended Linear Address) when needed.
 */
export function encodeIntelHex(blocks: FirmwareBinaryBlock[]): string {
  const lines: string[] = [];
  let currentUpper = -1;

  for (const block of blocks) {
    let offset = 0;
    while (offset < block.data.length) {
      const addr = (block.address + offset) >>> 0;
      const upper = (addr >>> 16) & 0xffff;
      if (upper !== currentUpper && (upper !== 0 || currentUpper !== -1)) {
        const rec = [0x02, 0x00, 0x00, 0x04, (upper >> 8) & 0xff, upper & 0xff];
        lines.push(formatHexRecord(rec));
        currentUpper = upper;
      }
      const chunkLen = Math.min(16, block.data.length - offset, 0x10000 - (addr & 0xffff));
      const lowAddr = addr & 0xffff;
      const rec = [chunkLen, (lowAddr >> 8) & 0xff, lowAddr & 0xff, 0x00];
      for (let i = 0; i < chunkLen; i++) {
        rec.push(block.data[offset + i] & 0xff);
      }
      lines.push(formatHexRecord(rec));
      offset += chunkLen;
    }
  }
  lines.push(':00000001FF');
  return lines.join('\n') + '\n';
}

function formatHexRecord(bytesWithoutChecksum: number[]): string {
  const sum = bytesWithoutChecksum.reduce((a, b) => (a + b) & 0xff, 0);
  const checksum = (-sum) & 0xff;
  return (
    ':' +
    [...bytesWithoutChecksum, checksum]
      .map((b) => b.toString(16).toUpperCase().padStart(2, '0'))
      .join('')
  );
}

/**
 * Assemble a real AVR8 machine-code Intel HEX blink program that runs directly inside avr8js CPU!
 * Sets DDRx bit & toggles PORTx bit in a loop with SBI/CBI/OUT and busy-wait delay.
 * DDR offset = portOffset - 1 (AVR I/O space: PINx, DDRx, PORTx).
 */
export function assembleAvrBlinkHex(
  portRegOffset = 0x05, // PORTB = I/O 0x05, DDRB = I/O 0x04
  bitMask = 0x20,       // PB5 = Arduino Uno D13
  outerLoops = 24
): string {
  const ddrOffset = portRegOffset - 1;
  // Build AVR words (16-bit LE instructions):
  // 0: LDI r16, bitMask         -> 0xE000 | ((bitMask >> 4) << 8) | 0x00 | (bitMask & 0x0F)
  // 1: OUT ddrOffset, r16       -> 0xB800 | ((ddrOffset & 0x30) << 5) | (16 << 4) | (ddrOffset & 0x0F)
  // 2: LDI r17, 0               -> 0xE010
  // loop (word 3):
  // 3: EOR r17, r16             -> 0x2710  (toggle r17 ^= bitMask)
  // 4: OUT portRegOffset, r17   -> 0xB800 | ((portRegOffset & 0x30) << 5) | (17 << 4) | (portRegOffset & 0x0F)
  // 5: LDI r18, outerLoops
  // 6: LDI r19, 0xFF
  // 7: LDI r20, 0xFF
  // delay_inner (word 8):
  // 8: DEC r20                  -> 0x954A
  // 9: BRNE -2 (to word 8)      -> 0xF7F1  (offset = -2 -> 0x7E << 3 = 0xF400? Wait: k = -2 -> 0x7E & 0x7F = 0x7E -> 0xF401 | (0x7E<<3) = 0xF7F1)
  // 10: DEC r19                 -> 0x953A
  // 11: BRNE -4 (to word 7)     -> k = -5? word 11 + 1 + k = 7 -> k = -5 -> 0x7B -> 0xF401 | (0x7B<<3) = 0xF7D9
  // 12: DEC r18                 -> 0x952A
  // 13: BRNE -8 (to word 6)     -> word 13 + 1 + k = 6 -> k = -8 -> 0x78 -> 0xF401 | (0x78<<3) = 0xF7C1
  // 14: RJMP -12 (to word 3)    -> word 14 + 1 + k = 3 -> k = -12 (0xFF4) -> 0xCFF4

  const ldi = (reg: number, imm: number) => {
    const r = reg - 16;
    return 0xe000 | ((imm & 0xf0) << 4) | (r << 4) | (imm & 0x0f);
  };
  const out = (ioAddr: number, reg: number) =>
    0xb800 | ((ioAddr & 0x30) << 5) | (reg << 4) | (ioAddr & 0x0f);
  const eor = (rd: number, rr: number) =>
    0x2400 | ((rr & 0x10) << 5) | ((rd & 0x10) << 4) | ((rd & 0x0f) << 4) | (rr & 0x0f);
  const dec = (reg: number) => 0x940a | ((reg & 0x1f) << 4);
  const brne = (k: number) => 0xf401 | ((k & 0x7f) << 3);
  const rjmp = (k: number) => 0xc000 | (k & 0x0fff);

  const words = [
    ldi(16, bitMask),
    out(ddrOffset, 16),
    ldi(17, 0x00),
    eor(17, 16),
    out(portRegOffset, 17),
    ldi(18, Math.max(1, Math.min(255, outerLoops))),
    ldi(19, 0x90),
    ldi(20, 0xc0),
    dec(20),
    brne(-2),
    dec(19),
    brne(-5),
    dec(18),
    brne(-8),
    rjmp(-12),
  ];

  const bytes: number[] = [];
  for (const w of words) {
    bytes.push(w & 0xff, (w >> 8) & 0xff);
  }
  return encodeIntelHex([{ address: 0, data: bytes }]);
}

/**
 * Assemble an AVR8 UART "Hello from HEX!" + D13 blink program in genuine AVR machine code.
 */
export function assembleAvrUartBlinkHex(): string {
  // Simple AVR program that configures UBRR0L=103 (9600 baud @ 16MHz), UCSR0B=0x08 (TXEN0),
  // sets DDRB=0x20, toggles PORTB^=0x20 and transmits 'O','K','\n' via UDR0 (0xC6).
  const bytes = [
    // LDI r16, 103 (0x67) -> 0xE607
    0x07, 0xe6,
    // STS 0x00C4 (UBRR0L), r16 -> 0x9300, 0x00C4
    0x00, 0x93, 0xc4, 0x00,
    // LDI r16, 0x08 (TXEN0) -> 0xE008
    0x08, 0xe0,
    // STS 0x00C1 (UCSR0B), r16 -> 0x9300, 0x00C1
    0x00, 0x93, 0xc1, 0x00,
    // LDI r16, 0x20 -> 0xE200
    0x00, 0xe2,
    // OUT 0x04 (DDRB), r16 -> 0xB904
    0x04, 0xb9,
    // LDI r17, 0x00 -> 0xE010
    0x10, 0xe0,
    // loop (byte 18, word 9):
    // EOR r17, r16 -> 0x2710
    0x10, 0x27,
    // OUT 0x05 (PORTB), r17 -> 0xB915
    0x15, 0xb9,
    // LDI r18, 0x48 ('H') -> 0xE428
    0x28, 0xe4,
    // STS 0x00C6 (UDR0), r18 -> 0x9320, 0x00C6
    0x20, 0x93, 0xc6, 0x00,
    // LDI r18, 0x49 ('I') -> 0xE429
    0x29, 0xe4,
    // STS 0x00C6 (UDR0), r18
    0x20, 0x93, 0xc6, 0x00,
    // LDI r18, 0x0A ('\n') -> 0xE02A
    0x2a, 0xe0,
    // STS 0x00C6 (UDR0), r18
    0x20, 0x93, 0xc6, 0x00,
    // Delay nested loop r18=16, r19=120, r20=160
    0x00, 0xe1, // LDI r18, 16 -> Wait: r18 = 0xE120
  ];
  // Re-assemble cleanly with exact opcodes for delay
  const ldi = (reg: number, imm: number) => {
    const r = reg - 16;
    return 0xe000 | ((imm & 0xf0) << 4) | (r << 4) | (imm & 0x0f);
  };
  const sts = (addr: number, reg: number) => [0x9200 | ((reg & 0x1f) << 4), addr];
  const out = (ioAddr: number, reg: number) =>
    0xb800 | ((ioAddr & 0x30) << 5) | (reg << 4) | (ioAddr & 0x0f);
  const eor = (rd: number, rr: number) =>
    0x2400 | ((rr & 0x10) << 5) | ((rd & 0x10) << 4) | ((rd & 0x0f) << 4) | (rr & 0x0f);
  const dec = (reg: number) => 0x940a | ((reg & 0x1f) << 4);
  const brne = (k: number) => 0xf401 | ((k & 0x7f) << 3);
  const rjmp = (k: number) => 0xc000 | (k & 0x0fff);

  const words: number[] = [
    ldi(16, 103),
    ...sts(0x00c4, 16), // UBRR0L
    ldi(16, 0x08),
    ...sts(0x00c1, 16), // UCSR0B
    ldi(16, 0x20),
    out(0x04, 16), // DDRB
    ldi(17, 0x00),
    // loop starts at word 9:
    eor(17, 16),
    out(0x05, 17), // PORTB
    ldi(18, 0x48), // 'H'
    ...sts(0x00c6, 18),
    ldi(18, 0x45), // 'E'
    ...sts(0x00c6, 18),
    ldi(18, 0x58), // 'X'
    ...sts(0x00c6, 18),
    ldi(18, 0x0a), // '\n'
    ...sts(0x00c6, 18),
    ldi(18, 18),
    ldi(19, 140),
    ldi(20, 180),
    dec(20),
    brne(-2),
    dec(19),
    brne(-5),
    dec(18),
    brne(-8),
    rjmp(-20),
  ];

  void bytes;
  const outBytes: number[] = [];
  for (const w of words) {
    outBytes.push(w & 0xff, (w >> 8) & 0xff);
  }
  return encodeIntelHex([{ address: 0, data: outBytes }]);
}

/**
 * The RV32I blink for the ESP32-C3, as machine code. GPIO2 is made an output first (GPIO_ENABLE_W1TS, 0x60004024) and then
toggled through GPIO_OUT_W1TS/W1TC (0x60004008/0x6000400C). Without the enable write the pad is never driven, so the enable
is part of the blink and not a detail of it.

The loop is closed by its own last instruction, a jump back to the high write, so the CPU never reaches the end of the code:
there is nothing after the last word to fall into. Each half period materialises its delay counter from scratch, so the
counter cannot run out and leave the loop running on a stale register.
 */
function espRiscvCodeBytes(): number[] {
  const words = [
    0x60004137, // lui   x2, 0x60004       base of the GPIO block
    0x00400293, // addi  x5, x0, 4         bit 2 = GPIO2
    0x02512223, // sw    x5, 0x24(x2)      GPIO_ENABLE_W1TS: GPIO2 is an output
    0x00512423, // sw    x5, 8(x2)         GPIO_OUT_W1TS: GPIO2 high - the loop starts here
    0x02000313, // addi  x6, x0, 32        delay counter, materialised on every pass
    0xfff30313, // addi  x6, x6, -1
    0xfe031ee3, // bne   x6, x0, -4
    0x00512623, // sw    x5, 12(x2)        GPIO_OUT_W1TC: GPIO2 low - W1TC clears on a written 1, so the operand is x5 and not x0
    0x02000313, // addi  x6, x0, 32        materialised again, so the count never runs out
    0xfff30313, // addi  x6, x6, -1
    0xfe031ee3, // bne   x6, x0, -4
    0xfe1ff06f, // j     -32               back to the high write, closing the loop
  ];
  const out: number[] = [];
  for (const w of words) out.push(w & 0xff, (w >> 8) & 0xff, (w >> 16) & 0xff, (w >> 24) & 0xff);
  return out;
}

/**
 * The same blink as an ESP-IDF application image: esp_image_header_t, one segment, then the checksum byte. The layout and
the checksum rule are the ones scripts/xtensa-blink.mjs packs with and the ones the ROM and the bootloader check (checksum
= XOR of the segment data seeded 0xEF, at the first 16-byte boundary strictly past the body), so both images are packed by
one rule and not by two opinions. Chip id 0x0005 is the ESP32-C3, whose engine row takes an app image; Xtensa boards take a
merged flash image and cannot use this one.

The load address is 0x42000020 and not 0x42000000: the image header is 24 bytes and the segment header 8, so the segment's
bytes start 0x20 into the image, and a mapped segment is read through the cache MMU, which maps flash in 64 KiB pages. A
segment can only come from the page it starts in, so its load address has to agree with its offset in the file modulo 64 KiB,
and the app partition's offset is 64 KiB aligned. The entry point is the first byte of the code, which now sits at 0x42000020.
 */
export function assembleEspC3AppImage(): number[] {
  const code = espRiscvCodeBytes();
  const loadAddr = 0x42000020; // C3 IROM plus the segment's 0x20 offset into the image, where the MMU can map it
  const header = new Array(24).fill(0);
  header[0] = 0xe9;
  header[1] = 1;                        // one segment
  header[2] = 0;                        // SPI mode: none, this image needs no flash mapping
  header[3] = 0x20;                     // 40 MHz, 2 MB
  for (let i = 0; i < 4; i++) header[4 + i] = (loadAddr >>> (8 * i)) & 0xff;
  header[8] = 0xee;                     // wp_pin: the "no pin" value
  header[12] = 0x05; header[13] = 0x00; // chip id 0x0005, ESP32-C3
  header[17] = 0xff; header[18] = 0xff; // max_chip_rev_full
  header[23] = 0;                       // hash_appended: the checksum is what this image carries
  const seg = new Array(8).fill(0);
  for (let i = 0; i < 4; i++) seg[i] = (loadAddr >>> (8 * i)) & 0xff;
  for (let i = 0; i < 4; i++) seg[4 + i] = (code.length >>> (8 * i)) & 0xff;
  const body = [...header, ...seg, ...code];
  while (body.length % 4) body.push(0);
  const checksumAt = body.length + 15 - (body.length % 16);
  const image = new Array(checksumAt + 1).fill(0);
  body.forEach((b, i) => { image[i] = b; });
  let checksum = 0xef;
  for (const b of code) checksum ^= b;
  image[checksumAt] = checksum;
  return image;
}

/**
 * Built-in ready-to-upload .HEX / .BIN samples for AVR, ARM, and ESP boards.
 */
export interface SampleHexEntry {
  id: string;
  name: string;
  fileName: string;
  targetArch: ArchFamily | 'all';
  boardHint: string;
  description: string;
  /** Intel HEX text, for the samples that are a .hex. Empty for a sample that is a .bin. */
  hexText: string;
  /** The image bytes, for a sample that is a .bin. A .hex sample carries its bytes in hexText instead. */
  binBytes?: number[];
}

export function getBuiltInSampleHexFiles(): SampleHexEntry[] {
  // STM32F103 BluePill Thumb machine code at 0x08000000:
  // Vectors: SP=0x20005000, Reset=0x08000009
  // Thumb routine toggles GPIOC ODR (0x4001100C) bit 13 (PC13) via literal pool & loop
  const stm32Words = [
    0x5000, 0x2000, // Initial SP
    0x0009, 0x0800, // Reset vector (Thumb bit set)
    // 0x08000008:
    0x4805, // LDR r0, [pc, #20] -> 0x4001100C (GPIOC_ODR)
    0x4906, // LDR r1, [pc, #24] -> 0x00002000 (PC13 mask)
    0x6802, // LDR r2, [r0, #0]
    0x404a, // EORS r2, r1
    0x6002, // STR r2, [r0, #0]
    0x4b04, // LDR r3, [pc, #16] -> delay count
    0x3b01, // SUBS r3, #1
    0xd1fd, // BNE -2
    0xe7f8, // B loop
    0x0000, // padding
    0x100c, 0x4001, // 0x4001100C
    0x2000, 0x0000, // 0x00002000
    0x8000, 0x0001, // delay count
  ];
  const stm32Bytes: number[] = [];
  for (const w of stm32Words) stm32Bytes.push(w & 0xff, (w >> 8) & 0xff);

  // RP2040 ARM Thumb blink GPIO25 via SIO GPIO_OUT_XOR (0xd000001c)
  const rp2040Words = [
    0x2000, 0x2004, // SP = 0x20042000
    0x0009, 0x1000, // Reset = 0x10000009
    0x4805, // LDR r0, [pc, #20] -> 0xD000001C (SIO_GPIO_OUT_XOR)
    0x4906, // LDR r1, [pc, #24] -> 0x02000000 (GPIO25)
    0x4a06, // LDR r2, [pc, #24] -> 0xD0000024 (SIO_GPIO_OE_SET)
    0x6011, // STR r1, [r2, #0]
    0x6001, // STR r1, [r0, #0] (XOR GPIO25)
    0x4b05, // LDR r3, [pc, #20] -> delay
    0x3b01, // SUBS r3, #1
    0xd1fd, // BNE -2
    0xe7fa, // B loop
    0x0000,
    0x001c, 0xd000, // 0xD000001C
    0x0000, 0x0200, // 0x02000000
    0x0024, 0xd000, // 0xD0000024
    0x8000, 0x0001,
  ];
  const rp2040Bytes: number[] = [];
  for (const w of rp2040Words) rp2040Bytes.push(w & 0xff, (w >> 8) & 0xff);

  const espBytes = espRiscvCodeBytes();

  return [
    {
      id: 'avr-uno-blink',
      name: 'Arduino Uno / ATmega328P D13 Blink (.hex)',
      fileName: 'uno_blink_d13.hex',
      targetArch: 'avr8',
      boardHint: 'arduino-uno / arduino-nano / atmega328p-dip28',
      description: 'Native AVR8 machine code toggling PORTB bit 5 (D13) via DDRB & OUT.',
      hexText: assembleAvrBlinkHex(0x05, 0x20, 18),
    },
    {
      id: 'avr-uno-uart',
      name: 'Arduino Uno UART "HEX" + D13 Blink (.hex)',
      fileName: 'uno_uart_blink.hex',
      targetArch: 'avr8',
      boardHint: 'arduino-uno / arduino-nano / atmega328p-dip28',
      description: 'Transmits "HEX\\n" over ATmega328P USART0 while blinking D13.',
      hexText: assembleAvrUartBlinkHex(),
    },
    {
      id: 'avr-attiny85-blink',
      name: 'ATtiny85 PB0 Blink (.hex)',
      fileName: 'attiny85_pb0_blink.hex',
      targetArch: 'avr8',
      boardHint: 'attiny85-dip8',
      description: 'Toggles PB0 (Pin 5) on ATtiny85 DIP-8 using avr8js.',
      hexText: assembleAvrBlinkHex(0x18, 0x01, 14), // PORTB on ATtiny85 is 0x18, DDRB is 0x17
    },
    {
      id: 'arm-stm32-pc13',
      name: 'STM32F103 BluePill PC13 Blink (.hex)',
      fileName: 'stm32f103_pc13_blink.hex',
      targetArch: 'arm-cortex-m',
      boardHint: 'stm32f103-bluepill',
      description: 'ARM Thumb-2 machine code at 0x08000000 toggling GPIOC_ODR PC13.',
      hexText: encodeIntelHex([{ address: 0x08000000, data: stm32Bytes }]),
    },
    {
      id: 'arm-rp2040-blink',
      name: 'Raspberry Pi Pico RP2040 GPIO25 Blink (.hex)',
      fileName: 'pico_rp2040_blink.hex',
      targetArch: 'arm-cortex-m',
      boardHint: 'rp2040-pico',
      description: 'ARM Cortex-M0+ Thumb code at 0x10000000 toggling SIO GPIO25.',
      hexText: encodeIntelHex([{ address: 0x10000000, data: rp2040Bytes }]),
    },
    {
      // The C3's engine row takes an app image, so this one is a .bin with the app-image header around the same blink.
      id: 'esp-c3-gpio2-blink',
      name: 'ESP32-C3 GPIO2 Blink (.bin)',
      fileName: 'esp32c3_gpio2_blink.bin',
      targetArch: 'esp-riscv',
      boardHint: 'esp32-c3',
      description: 'RISC-V RV32I app image (chip id 0x0005) that makes GPIO2 an output and toggles it.',
      hexText: '',
      binBytes: assembleEspC3AppImage(),
    },
    {
      // The classic ESP32 needs its own merged image (chip id 0x0000) and there is none yet, so this board is told why in
      // the panel instead of being offered a .hex it would refuse.
      id: 'esp-gpio2-blink',
      name: 'ESP32 GPIO2 Blink (.hex)',
      fileName: 'esp_gpio2_blink.hex',
      targetArch: 'esp-xtensa',
      boardHint: 'esp32-devkit-v1',
      description: 'RISC-V RV32I code for GPIO2. A classic ESP32 cannot run this: it needs a merged flash image.',
      hexText: encodeIntelHex([{ address: 0x42000000, data: espBytes }]),
    },
  ];
}

export interface DisassemblyLine {
  address: string;
  bytesHex: string;
  mnemonic: string;
}

/**
 * Disassemble loaded flash words for the CPU & HEX Inspector.
 */
export function disassembleImage(
  info: FirmwareBinaryInfo,
  arch: ArchFamily,
  maxLines = 48
): DisassemblyLine[] {
  const lines: DisassemblyLine[] = [];
  const data = info.bytes;
  if (!data || data.length === 0) return lines;

  if (arch === 'avr8') {
    for (let i = 0; i + 1 < data.length && lines.length < maxLines; i += 2) {
      const word = data[i] | (data[i + 1] << 8);
      const addr = `0x${(info.baseAddress + i).toString(16).padStart(4, '0')}`;
      const bytesHex = `${data[i].toString(16).padStart(2, '0')} ${data[i + 1].toString(16).padStart(2, '0')}`;
      let mnemonic = `DW 0x${word.toString(16).padStart(4, '0')}`;
      if ((word & 0xf000) === 0xe000) {
        const rd = 16 + ((word >> 4) & 0x0f);
        const k = ((word >> 4) & 0xf0) | (word & 0x0f);
        mnemonic = `LDI r${rd}, 0x${k.toString(16).toUpperCase().padStart(2, '0')}`;
      } else if ((word & 0xf800) === 0xb800) {
        const rr = (word >> 4) & 0x1f;
        const a = ((word >> 5) & 0x30) | (word & 0x0f);
        mnemonic = `OUT 0x${a.toString(16).padStart(2, '0')}, r${rr}`;
      } else if ((word & 0xfc00) === 0x2400) {
        const rd = ((word >> 4) & 0x0f) | ((word >> 5) & 0x10);
        const rr = (word & 0x0f) | ((word >> 5) & 0x10);
        mnemonic = rd === rr ? `CLR r${rd}` : `EOR r${rd}, r${rr}`;
      } else if ((word & 0xfe0f) === 0x940a) {
        const rd = (word >> 4) & 0x1f;
        mnemonic = `DEC r${rd}`;
      } else if ((word & 0xfc07) === 0xf401) {
        let k = (word >> 3) & 0x7f;
        if (k >= 64) k -= 128;
        mnemonic = `BRNE ${k >= 0 ? '+' : ''}${k * 2}`;
      } else if ((word & 0xf000) === 0xc000) {
        let k = word & 0x0fff;
        if (k >= 2048) k -= 4096;
        mnemonic = `RJMP ${k >= 0 ? '+' : ''}${k * 2}`;
      } else if ((word & 0xfe0f) === 0x9200 && i + 3 < data.length) {
        const rr = (word >> 4) & 0x1f;
        const addr16 = data[i + 2] | (data[i + 3] << 8);
        mnemonic = `STS 0x${addr16.toString(16).padStart(4, '0')}, r${rr}`;
        i += 2;
      }
      lines.push({ address: addr, bytesHex, mnemonic });
    }
    return lines;
  }

  if (arch === 'arm-cortex-m' || arch === 'arm-cortex-a') {
    for (let i = 0; i + 1 < data.length && lines.length < maxLines; i += 2) {
      const hw = data[i] | (data[i + 1] << 8);
      const addr = `0x${(info.baseAddress + i).toString(16).padStart(8, '0')}`;
      const bytesHex = `${data[i].toString(16).padStart(2, '0')} ${data[i + 1].toString(16).padStart(2, '0')}`;
      let mnemonic = `DC.W 0x${hw.toString(16).padStart(4, '0')}`;
      if (i === 0 && i + 3 < data.length) {
        const sp = (data[0] | (data[1] << 8) | (data[2] << 16) | (data[3] << 24)) >>> 0;
        mnemonic = `INITIAL_SP = 0x${sp.toString(16).padStart(8, '0')}`;
        lines.push({ address: addr, bytesHex, mnemonic });
        i += 2;
        continue;
      }
      if (i === 4 && i + 3 < data.length) {
        const rv = (data[4] | (data[5] << 8) | (data[6] << 16) | (data[7] << 24)) >>> 0;
        mnemonic = `RESET_VECTOR = 0x${rv.toString(16).padStart(8, '0')}`;
        lines.push({ address: addr, bytesHex, mnemonic });
        i += 2;
        continue;
      }
      if ((hw & 0xf800) === 0x4800) {
        mnemonic = `LDR r${(hw >> 8) & 7}, [pc, #${(hw & 0xff) * 4}]`;
      } else if ((hw & 0xf800) === 0x6800) {
        mnemonic = `LDR r${hw & 7}, [r${(hw >> 3) & 7}, #${((hw >> 6) & 0x1f) * 4}]`;
      } else if ((hw & 0xf800) === 0x6000) {
        mnemonic = `STR r${hw & 7}, [r${(hw >> 3) & 7}, #${((hw >> 6) & 0x1f) * 4}]`;
      } else if ((hw & 0xffc0) === 0x4040) {
        mnemonic = `EORS r${hw & 7}, r${(hw >> 3) & 7}`;
      } else if ((hw & 0xf800) === 0x3800) {
        mnemonic = `SUBS r${(hw >> 8) & 7}, #${hw & 0xff}`;
      } else if ((hw & 0xff00) === 0xd100) {
        mnemonic = `BNE ...`;
      } else if ((hw & 0xf800) === 0xe000) {
        mnemonic = `B ...`;
      }
      lines.push({ address: addr, bytesHex, mnemonic });
    }
    return lines;
  }

  // RISC-V / Xtensa 32-bit view
  for (let i = 0; i + 3 < data.length && lines.length < maxLines; i += 4) {
    const insn = (data[i] | (data[i + 1] << 8) | (data[i + 2] << 16) | (data[i + 3] << 24)) >>> 0;
    const addr = `0x${(info.baseAddress + i).toString(16).padStart(8, '0')}`;
    const bytesHex = data
      .slice(i, i + 4)
      .map((b) => b.toString(16).padStart(2, '0'))
      .join(' ');
    const opcode = insn & 0x7f;
    let mnemonic = `WORD 0x${insn.toString(16).padStart(8, '0')}`;
    if (opcode === 0x37) mnemonic = `LUI x${(insn >> 7) & 31}, 0x${((insn >>> 12) & 0xfffff).toString(16)}`;
    else if (opcode === 0x13) mnemonic = `ADDI x${(insn >> 7) & 31}, x${(insn >> 15) & 31}, ${(insn >> 20) | (insn & 0x80000000 ? -4096 : 0)}`;
    else if (opcode === 0x23) mnemonic = `SW x${(insn >> 20) & 31}, offset(x${(insn >> 15) & 31})`;
    else if (opcode === 0x63) mnemonic = `BNE x${(insn >> 15) & 31}, x${(insn >> 20) & 31}, branch`;
    else if (opcode === 0x6f) mnemonic = `JAL x${(insn >> 7) & 31}, jump`;
    lines.push({ address: addr, bytesHex, mnemonic });
  }
  return lines;
}
