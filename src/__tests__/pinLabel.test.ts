import { describe, expect, it } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import { pinLabelStyle } from '../canvas/pinLabel';

// Bug: board pin dots sat about 6px lower than their text labels (label was pinned 2px above the box top; the dot is centred).
describe('pin label alignment', () => {
  it('centres the label on the dot, whatever the font size', () => {
    const s = pinLabelStyle('left');
    expect(s.top).toBe('50%');
    expect(s.transform).toBe('translateY(-50%)');
    expect(s.lineHeight).toBe(1);
  });
  it('puts the label on the outside of the pin: left pins to the right of the dot, right pins to the left', () => {
    expect(pinLabelStyle('left').left).toBeDefined();
    expect(pinLabelStyle('left').right).toBeUndefined();
    expect(pinLabelStyle('right').right).toBeDefined();
    expect(pinLabelStyle('right').left).toBeUndefined();
  });
  it('the canvas uses this helper for board pins', () => {
    const src = fs.readFileSync(path.resolve(__dirname, '..', 'components', 'CircuitCanvas.tsx'), 'utf8');
    expect(src).toMatch(/pinLabelStyle\(/);
    expect(src).not.toMatch(/top: -2,\s*\[pin\.side/);
  });
});
