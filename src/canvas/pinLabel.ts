import type { CSSProperties } from 'react';

/** Style for a pin's text label inside its 18px hit box. The dot is centred in the box, so the label is centred on the same line. */
export function pinLabelStyle(side: string): CSSProperties {
  return {
    position: 'absolute',
    top: '50%',
    transform: 'translateY(-50%)',
    lineHeight: 1,
    ...(side === 'left' ? { left: 16 } : { right: 16 }),
    fontSize: 8.8,
    color: 'var(--board-ink)',
    whiteSpace: 'nowrap',
    pointerEvents: 'none',
    fontFamily: 'monospace',
  };
}
