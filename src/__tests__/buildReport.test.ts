import { describe, expect, it } from 'vitest';
import { buildReport, type BuildReportBoard } from '../services/buildReport';

const base = { projectName: 'demo', components: 3, wires: 4, faults: [] as Array<{ severity: 'critical' | 'warning' | 'info'; title: string }>, now: new Date('2026-01-01T10:00:00Z') };
const board = (o: Partial<BuildReportBoard>): BuildReportBoard => ({
  id: 'b1', name: 'Arduino Uno', family: 'avr8', languageMode: 'arduino', flashKb: 32, ramKb: 2,
  files: [{ name: 'main.ino', content: 'void setup(){}\nvoid loop(){}' }], ...o,
});

describe('buildReport (honest build output)', () => {
  it('never claims a compiler ran, never prints a fake flash size for source sketches', () => {
    const r = buildReport({ ...base, boards: [board({})] });
    const text = r.lines.join('\n');
    expect(r.ok).toBe(true);
    expect(text).not.toMatch(/avr-gcc|arm-none-eabi|xtensa|mpy-cross|Build succeeded|0 errors/i);
    expect(text).not.toMatch(/Flash usage/i);
    expect(text).toMatch(/not compiled|no compiler/i);
    expect(text).toMatch(/interpreter/i);
  });

  it('reports the real size of a loaded hex/binary', () => {
    const r = buildReport({ ...base, boards: [board({ languageMode: 'hex', files: [], firmwareBinary: { fileName: 'blink.hex', totalBytes: 924, format: 'ihex' } })] });
    const text = r.lines.join('\n');
    expect(r.ok).toBe(true);
    expect(text).toContain('blink.hex');
    expect(text).toContain('924 / 32768 bytes (2.8%)');
  });

  it('fails when a hex board has no firmware', () => {
    const r = buildReport({ ...base, boards: [board({ languageMode: 'hex', files: [] })] });
    expect(r.ok).toBe(false);
    expect(r.errors).toBe(1);
    expect(r.lines.join('\n')).toMatch(/no firmware/i);
  });

  it('fails when an Arduino sketch has no setup() or loop()', () => {
    const r = buildReport({ ...base, boards: [board({ files: [{ name: 'main.ino', content: 'int x = 1;' }] })] });
    expect(r.ok).toBe(false);
    expect(r.lines.join('\n')).toMatch(/setup\(\)/);
  });

  it('ESP-IDF needs app_main; empty MicroPython is an error', () => {
    expect(buildReport({ ...base, boards: [board({ languageMode: 'espidf', files: [{ name: 'main.c', content: 'void app_main(void){}' }] })] }).ok).toBe(true);
    expect(buildReport({ ...base, boards: [board({ languageMode: 'espidf', files: [{ name: 'main.c', content: 'int x;' }] })] }).ok).toBe(false);
    expect(buildReport({ ...base, boards: [board({ languageMode: 'micropython', files: [{ name: 'main.py', content: '  \n' }] })] }).ok).toBe(false);
  });

  it('lists electrical faults as warnings and counts them', () => {
    const r = buildReport({ ...base, boards: [], faults: [{ severity: 'critical', title: 'Short to GND' }, { severity: 'info', title: 'note' }] });
    expect(r.ok).toBe(true);
    expect(r.warnings).toBe(1);
    expect(r.lines.join('\n')).toContain('Short to GND');
    expect(r.lines.join('\n')).toMatch(/netlist/i);
  });

  it('the summary line states exactly what was checked', () => {
    const ok = buildReport({ ...base, boards: [board({})] });
    expect(ok.summary).toMatch(/check passed/i);
    expect(ok.summary).not.toMatch(/succeeded|build/i);
    expect(ok.summary).toMatch(/nothing was compiled/i);
    const bad = buildReport({ ...base, boards: [board({ files: [] })] });
    expect(bad.summary).toMatch(/failed/i);
  });
});
