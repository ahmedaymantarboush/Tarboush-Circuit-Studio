// led-red against Kingbright WP7113ID (Spec DSAF0012, V.14A): VF typ 1.9 V and max 2.3 V at 10 mA (+/-0.1 V), DC forward current 30 mA, peak 627 nm.
import { describe, expect, it } from 'vitest';
import { circuit, run, wire } from './golden/harness';
import { COMPONENT_CATALOG } from '../catalog/componentCatalog';

const red = COMPONENT_CATALOG.find((c) => c.kind === 'led-red')!;
const rig = (ohms: number) => {
  const t = run(circuit([{ id: 'v', kind: 'power-5v', props: { voltage: 5 } }, { id: 'g', kind: 'power-gnd' }, { id: 'r', kind: 'resistor', props: { resistance: ohms } }, { id: 'l', kind: 'led-red' }], [
    wire('1', ['v', 'OUT'], ['r', 'A']), wire('2', ['r', 'B'], ['l', 'A']), wire('3', ['l', 'K'], ['g', 'GND'])]), 5).tel as any;
  return { vf: t.nodeVoltages['l:A'] as number, ids: (t.faults ?? []).map((f: { id: string }) => f.id) as string[] };
};

describe('led-red against Kingbright WP7113ID', () => {
  it('forward voltage at 10 mA sits inside the datasheet typical band 1.9 V +/- 0.1 V (and under the 2.3 V maximum)', () => {
    const { vf } = rig(315); // (5 - 1.83) / 315 = 10 mA
    expect(vf).toBeGreaterThanOrEqual(1.8); expect(vf).toBeLessThanOrEqual(2.0); expect(vf).toBeLessThan(2.3);
  });
  it('catalog spec shows the datasheet 30 mA DC limit and 627 nm peak, not 20/35 mA and 630 nm', () => {
    const s = red.specs as Record<string, string>;
    expect(s.MaxCurrent).toBe('30 mA DC'); expect(s.Peak).toBe('627 nm');
  });
  it('overcurrent warning follows the 30 mA datasheet limit: 22 ohm (about 143 mA) warns, 120 ohm (about 26 mA) does not', () => {
    expect(rig(22).ids).toContain('led-overcurrent-l');
    expect(rig(120).ids).not.toContain('led-overcurrent-l');
    expect(rig(100).ids).toContain('led-overcurrent-l'); // about 31.7 mA, above 30
  });
  it('other LED colours keep their own default limit (not changed by the red card)', () => {
    const g = COMPONENT_CATALOG.find((c) => c.kind === 'led-green')!;
    expect((g.defaultProps as Record<string, unknown>).maxCurrentMa).toBeUndefined();
  });
});
