// LED colours against the Kingbright sheets opened for each part (typ and max VF at the sheet test current, DC forward current, peak wavelength).
import { describe, expect, it } from 'vitest';
import { circuit, run, wire } from './golden/harness';
import { COMPONENT_CATALOG } from '../catalog/componentCatalog';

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
