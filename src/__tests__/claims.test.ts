import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { GenericArmRiscvHexRunner } from '../simulation/mcuEmulators';
import { MCU_CATALOG } from '../catalog/mcuCatalog';

const read = (p: string) => readFileSync(resolve(process.cwd(), 'src', p), 'utf8');

/** User-facing pages must not claim fidelity the code does not have (see docs/COMPONENT_COVERAGE.md). */
const USER_FACING = ['pages/LandingPage.tsx', 'pages/ClassroomPage.tsx', 'pages/DocsPage.tsx', 'pages/BlogPage.tsx', 'pages/AppsDownloadPage.tsx', 'components/AiAssistantModal.tsx', 'components/ExtrasShowcaseModal.tsx'];
const OVERSTATED: Array<[RegExp, string]> = [
  [/True SPICE/i, '"True SPICE"'],
  [/true node voltages/i, '"true node voltages"'],
  [/solve Modified Nodal Analysis physics/i, '"solve ... physics"'],
  [/True Modified Nodal Analysis/i, '"True Modified Nodal Analysis"'],
  [/SPICE physics/i, '"SPICE physics"'],
  [/real AVR8, ARM STM32\/RP2040, ESP-IDF/i, 'every student runs real STM32/ESP-IDF'],
  [/STM32 Thumb runner/i, 'STM32 Thumb runner listed next to real emulation'],
  [/Self-contained FreeRTOS app_main/i, 'FreeRTOS engine claim'],
  [/ESP-IDF runtime/i, 'ESP-IDF runtime claim'],
  [/Newton diode/i, 'Newton diode (no Newton iteration exists)'],
  [/validate firmware, populate Compiler Output/i, 'compiler output claim'],
];

describe('no overstated simulation claims in user-facing text', () => {
  for (const file of USER_FACING) {
    it(file, () => {
      const text = read(file);
      const hits = OVERSTATED.filter(([re]) => re.test(text)).map(([, label]) => label);
      expect(hits).toEqual([]);
    });
  }
  it('Mega2560 / ATtiny are never described as emulated or cycle-accurate without saying "experimental" (only the ATmega328P is tested)', () => {
    for (const file of USER_FACING) {
      const bad = read(file).split('\n').filter((l) => /Mega ?2560|ATtiny/i.test(l) && /cycle-accurate|instruction-for-instruction|emulat|execute/i.test(l) && !/experimental/i.test(l));
      expect(bad, file).toEqual([]);
    }
  });
  it('the landing page states the fidelity limits', () => {
    expect(read('pages/LandingPage.tsx')).toMatch(/behavioural|behavioral/i);
  });
});

describe('experimental binary runners are labelled experimental', () => {
  it('STM32 / RISC-V subset runner reports level "experimental", not "emulated"', () => {
    const def = MCU_CATALOG.find((b) => b.family !== 'avr8' && !b.kind.startsWith('rp') && b.supportedLanguages.includes('hex'))!;
    expect(def).toBeTruthy();
    const bytes = [0, 0, 0, 0x20, 1, 0, 0, 0];
    const r = new GenericArmRiscvHexRunner({ id: 'b' } as never, def, {
      format: 'bin', fileName: 'x.bin', bytes, baseAddress: 0x08000000, entryPoint: 0x08000000, totalBytes: 8, blocks: [{ address: 0x08000000, data: bytes }] as never, checksumValid: true,
    }, { onSerialOut: () => {}, onProtocolEvent: () => {}, readPinVoltage: () => 0 } as never);
    const m = r.getMonitor!();
    expect(m.level).toBe('experimental');
    expect(m.engine).toMatch(/subset/i);
  });
});
