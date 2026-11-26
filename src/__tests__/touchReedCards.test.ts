// TTP223 touch and KY-025 reed cards: `ideal` models (fixed 3.3 V / 0 V levels). Sources are in docs/ledgers/sources.json.
import { readFileSync } from 'fs';
import { describe, expect, it } from 'vitest';
import { COMPONENT_CATALOG } from '../catalog/componentCatalog';
import { circuit, run, wire } from './golden/harness';

const part = (k: string) => COMPONENT_CATALOG.find((c) => c.kind === k)!;
const read = (kind: string, props: Record<string, unknown>, pin: string) => {
  const comps = [{ id: 'g', kind: 'power-gnd' }, { id: 'v', kind: 'power-5v', props: { voltage: 5 } }, { id: 's', kind, props }];
  const ws = [wire('1', ['s', 'GND'], ['g', 'GND']), wire('2', ['v', 'OUT'], ['s', 'VCC'])];
  return (run(circuit(comps as never, ws), 5).tel as any).nodeVoltages[`s:${pin}`] as number;
};

describe('ttp223-touch', () => {
  it('ttp223-touch: SIG is 3.3 V touched and 0 V untouched', () => {
    expect(Math.abs(read('ttp223-touch', { touched: true }, 'SIG') - 3.3)).toBeLessThan(0.005);
    expect(Math.abs(read('ttp223-touch', { touched: false }, 'SIG'))).toBeLessThan(0.005);
  });
  it('ttp223-touch specs carry the sheet supply range 2.0 to 5.5 V and active-high output; the pin order is not on the sheets', () => {
    expect(part('ttp223-touch').specs).toMatchObject({ Supply: '2.0V–5.5V', Output: 'Active High' });
    expect(part('ttp223-touch').pins.map((p) => p.id)).toEqual(['VCC', 'SIG', 'GND']);
  });
});

describe('reed-switch', () => {
  it('reed-switch: DO is 0 V with the magnet near and 3.3 V without (polarity unverified)', () => {
    expect(Math.abs(read('reed-switch', { triggered: true }, 'DO'))).toBeLessThan(0.005);
    expect(Math.abs(read('reed-switch', { triggered: false }, 'DO') - 3.3)).toBeLessThan(0.005);
  });
  it('reed-switch has no AO pin (the real module has an analog output)', () => {
    expect(part('reed-switch').pins.map((p) => p.id).sort()).toEqual(['DO', 'GND', 'VCC']);
  });
});

describe('links', () => {
  it('ttp223-touch and reed-switch datasheet links point at opened sources listed in the ledger', () => {
    const urls = (JSON.parse(readFileSync('docs/ledgers/sources.json', 'utf8')).entries as { url: string }[]).map((e) => e.url);
    expect(urls).toContain(part('ttp223-touch').datasheetUrl);
    expect(urls).toContain(part('reed-switch').datasheetUrl);
  });
});
