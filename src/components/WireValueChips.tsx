import React from 'react';

export interface WireChip { id: string; x: number; y: number; v: number }

/** The little voltage tags on wires. Drawn in one layer after all wires so a crossing wire can never cover a tag. */
export const WireValueChips: React.FC<{ chips: WireChip[] }> = ({ chips }) => (
  <g>
    {chips.map((c) => {
      const live = c.v >= 1.65;
      return (
        <g key={c.id} data-wire-chip={c.id} data-live={String(live)} transform={`translate(${c.x}, ${c.y})`} style={{ pointerEvents: 'none' }}>
          <rect x={-18} y={-8} width={36} height={14} rx={4} fill="var(--bg-elevated)" stroke={live ? 'var(--syn-ok)' : 'var(--border-bright)'} strokeWidth={0.8} />
          <text x={0} y={2} textAnchor="middle" fill={live ? 'var(--syn-ok)' : 'var(--text-muted)'} fontSize="8.5" fontFamily="monospace">{c.v.toFixed(1)}V</text>
        </g>
      );
    })}
  </g>
);
