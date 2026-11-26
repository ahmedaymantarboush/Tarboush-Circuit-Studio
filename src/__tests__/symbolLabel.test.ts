import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { symbolDrawsOwnLabel, symbolLabelText } from '../components/SchematicSymbol';
import { getComponentDefinition } from '../catalog/componentCatalog';

// In schematic mode a two-pin symbol draws its own name under it. The canvas must not add a second name on top (it showed "R1" twice, overprinted).
describe('schematic symbol label is drawn once', () => {
  it('resistor, LED and other two-pin symbols draw their own label', () => {
    for (const kind of ['resistor', 'led']) expect(symbolDrawsOwnLabel({ kind } as never, getComponentDefinition(kind as never)), kind).toBe(true);
  });
  it('multi-pin modules do not, so the canvas still names them', () => {
    expect(symbolDrawsOwnLabel({ kind: 'oled-ssd1306-i2c' } as never, getComponentDefinition('oled-ssd1306-i2c' as never))).toBe(false);
  });
  it('the canvas skips its own name only for schematic symbols that draw one', () => {
    const src = readFileSync('src/components/CircuitCanvas.tsx', 'utf8');
    expect(src).toMatch(/symbolStyle === 'schematic' && symbolDrawsOwnLabel\(/);
  });
  it('parts with more than two pins return false even with diode or switch behaviour (the pin-count rule is what protects them)', () => {
    for (const kind of ['bridge-rectifier', 'slide-switch-spdt']) {
      const def = getComponentDefinition(kind as never);
      expect(def.pins.length, kind).toBeGreaterThan(2);
      expect(symbolDrawsOwnLabel({ kind } as never, def), kind).toBe(false);
    }
  });
  it('the symbol name falls back to the part name, never a raw id like comp-12', () => {
    const def = getComponentDefinition('resistor' as never);
    expect(symbolLabelText({ id: 'comp-12', kind: 'resistor' } as never, def)).toBe(def.partNumber || def.name);
    expect(symbolLabelText({ id: 'comp-12', kind: 'resistor', label: '' } as never, def)).not.toMatch(/comp-12/);
    expect(symbolLabelText({ id: 'comp-12', kind: 'resistor', label: 'R1' } as never, def)).toBe('R1');
  });
});
