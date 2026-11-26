import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { symbolDrawsOwnLabel } from '../components/SchematicSymbol';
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
});
