import type { CSSProperties } from 'react';
import { PIN_LABEL_MAX_PX, PIN_LABEL_PX } from './boardWidth';

/** Style for a pin's text label inside its 18px hit box. The dot is centred in the box, so the label is centred on the same line. */
export function pinLabelStyle(side: string): CSSProperties {
  return {
    position: 'absolute',
    top: '50%',
    transform: 'translateY(-50%)',
    lineHeight: 1,
    ...(side === 'left' ? { left: 16 } : { right: 16 }),
    fontSize: PIN_LABEL_PX,
    maxWidth: PIN_LABEL_MAX_PX,
    overflow: 'hidden',
    textOverflow: 'ellipsis',
    color: 'var(--board-ink)',
    whiteSpace: 'nowrap',
    pointerEvents: 'none',
    fontFamily: 'monospace',
  };
}
