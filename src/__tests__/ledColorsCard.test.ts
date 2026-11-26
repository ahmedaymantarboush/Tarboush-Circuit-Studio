// LED colours against the Kingbright sheets opened for each part (typ and max VF at the sheet test current, DC forward current, peak wavelength).
import { describe, expect, it } from 'vitest';
import { circuit, run, wire } from './golden/harness';
import { COMPONENT_CATALOG } from '../catalog/componentCatalog';
import { DEMO_PROJECTS } from '../services/demoProjects';
import { getBoardDefinition } from '../catalog/mcuCatalog';

const K = 'https://www.kingbrightusa.com/images/catalog/SPEC/';
type Row = { kind: string; part: string; url: string; vfTyp: number; vfMax: number; testMa: number; dcMa: number; peak: string };
const ROWS: Row[] = [
  { kind: 'led-green', part: 'WP7113GD', url: K + 'WP7113GD.pdf', vfTyp: 2.0, vfMax: 2.4, testMa: 10, dcMa: 25, peak: '565 nm' },
  { kind: 'led-yellow', part: 'WP7113YD', url: K + 'WP7113YD.pdf', vfTyp: 1.95, vfMax: 2.4, testMa: 10, dcMa: 30, peak: '590 nm' },
  { kind: 'led-blue', part: 'WP7113QBC-D', url: K + 'WP7113QBC-D.pdf', vfTyp: 3.3, vfMax: 4.0, testMa: 20, dcMa: 30, peak: '460 nm' },
  { kind: 'led-orange', part: 'WP7113SEC', url: K + 'WP7113SEC.pdf', vfTyp: 2.0, vfMax: 2.5, testMa: 20, dcMa: 30, peak: '610 nm' },
  { kind: 'led-white', part: 'WP7113QWC-D', url: K + 'WP7113QWC-D.pdf', vfTyp: 3.3, vfMax: 4.0, testMa: 20, dcMa: 30, peak: 'x 0.31, y 0.31' },
  { kind: 'led-ir', part: 'WP7113F3C', url: K + 'WP7113F3C.pdf', vfTyp: 1.2, vfMax: 1.6, testMa: 20, dcMa: 50, peak: '940 nm' },
  { kind: 'led-purple', part: 'L-7113UVC', url: 'https://www.rcscomponents.kiev.ua/datasheets/l7113uvc.pdf', vfTyp: 3.8, vfMax: 4.2, testMa: 20, dcMa: 30, peak: '400 nm' },
];
const rig = (kind: string, ohms: number) => {
  const t = run(circuit([{ id: 'v', kind: 'power-5v', props: { voltage: 5 } }, { id: 'g', kind: 'power-gnd' }, { id: 'r', kind: 'resistor', props: { resistance: ohms } }, { id: 'l', kind }], [
    wire('1', ['v', 'OUT'], ['r', 'A']), wire('2', ['r', 'B'], ['l', 'A']), wire('3', ['l', 'K'], ['g', 'GND'])]), 5).tel as any;
  return { vf: t.nodeVoltages['l:A'] as number, ids: (t.faults ?? []).map((f: { id: string }) => f.id) as string[] };
};
const part = (kind: string) => COMPONENT_CATALOG.find((c) => c.kind === kind)!;

describe.each(ROWS)('$kind against $part', (r) => {
  it('forward voltage at the sheet test current sits inside the typical band (typ +/- 0.1 V) and under the sheet maximum', () => {
    const { vf } = rig(r.kind, (5 - r.vfTyp) / (r.testMa / 1000));
    expect(vf).toBeGreaterThanOrEqual(r.vfTyp - 0.1);
    expect(vf).toBeLessThanOrEqual(r.vfTyp + 0.1);
    expect(vf).toBeLessThan(r.vfMax);
  });
  it('catalog shows the sheet part number, link, DC limit and peak wavelength', () => {
    const p = part(r.kind);
    const s = p.specs as Record<string, string>;
    expect(p.partNumber).toBe(r.part);
    expect(p.datasheetUrl).toBe(r.url);
    expect(s.MaxCurrent).toBe(`${r.dcMa} mA DC`);
    expect(s.Peak).toBe(r.peak);
    expect((p.defaultProps as Record<string, number>).maxCurrentMa).toBe(r.dcMa);
  });
  it('overcurrent warning follows the sheet DC limit: 15 percent above warns, 15 percent below does not', () => {
    expect(rig(r.kind, (5 - r.vfTyp) / (1.15 * r.dcMa / 1000)).ids).toContain('led-overcurrent-l');
    expect(rig(r.kind, (5 - r.vfTyp) / (0.85 * r.dcMa / 1000)).ids).not.toContain('led-overcurrent-l');
  });
});

// Found by QA/Security: with the saturation floor lowered to 1e-60 the old exponent clamp (80) capped the curve of the high-Vf LEDs below the supply, so a hard drive did not converge.
describe('hard drive (24 V and 100 V through 1 ohm, 1000 V through 0.1 ohm): no non-convergence, finite voltages, anode held near the LED knee', () => {
  const KINDS = ['led-red', ...ROWS.map((r) => r.kind)];
  for (const kind of KINDS) {
    for (const [volts, ohms] of [[24, 1], [100, 1], [1000, 0.1]]) {
      it(`${kind} at ${volts} V through ${ohms} ohm converges with a finite anode voltage under 8 V`, () => {
        const t = run(circuit([{ id: 'v', kind: 'power-5v', props: { voltage: volts } }, { id: 'g', kind: 'power-gnd' }, { id: 'r', kind: 'resistor', props: { resistance: ohms } }, { id: 'l', kind }], [
          wire('1', ['v', 'OUT'], ['r', 'A']), wire('2', ['r', 'B'], ['l', 'A']), wire('3', ['l', 'K'], ['g', 'GND'])]), 5).tel as any;
        const va = t.nodeVoltages['l:A'] as number;
        expect(Number.isFinite(va)).toBe(true);
        expect(va).toBeGreaterThan(0.5);
        expect(va).toBeLessThan(8);
        expect((t.faults ?? []).filter((f: { id: string }) => /converge/.test(f.id))).toHaveLength(0);
        expect(Number.isFinite(t.componentStates.l.currentMa)).toBe(true);
      });
    }
  }
});

describe('displayed LED current follows the same exponent clamp as the solve', () => {
  it('UV LED at 24 V through 1 ohm reports about 20 A, not the 10 A an exponent clamp of 80 would cap it at', () => {
    const tel = run(circuit([{ id: 'v', kind: 'power-5v', props: { voltage: 24 } }, { id: 'g', kind: 'power-gnd' }, { id: 'r', kind: 'resistor', props: { resistance: 1 } }, { id: 'l', kind: 'led-purple' }], [
      wire('1', ['v', 'OUT'], ['r', 'A']), wire('2', ['r', 'B'], ['l', 'A']), wire('3', ['l', 'K'], ['g', 'GND'])]), 5).tel as any;
    expect(tel.componentStates.l.currentMa).toBeGreaterThan(15000);
    expect(tel.componentStates.l.currentMa).toBeLessThan(21000);
  });
});

describe('demos: no LED that its board cannot light', () => {
  // Blue, white and UV LEDs need 3.3 to 3.8 V typical (sheets), so a 3.3 V board through a series resistor leaves them dark.
  it('no demo puts led-blue, led-white or led-purple on a project that has a board running below 4.5 V', () => {
    const offenders: string[] = [];
    for (const d of DEMO_PROJECTS) {
      const lowBoard = d.project.boards.some((b) => getBoardDefinition(b.boardKind, []).operatingVoltage < 4.5);
      if (!lowBoard) continue;
      for (const c of d.project.components) if (['led-blue', 'led-white', 'led-purple'].includes(c.kind)) offenders.push(`${d.id}:${c.id}:${c.kind}`);
    }
    expect(offenders).toEqual([]);
  });
});
