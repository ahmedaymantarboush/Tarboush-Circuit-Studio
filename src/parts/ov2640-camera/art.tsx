import React from 'react';
import { registerPartArt } from '../artRegistry';
import type { PinDef } from '../../types/circuit';
import { legacyPinLocal } from '../partSchema';

const clean = (label: string) => label.replace(/^\d+ /, '');
const inset = (p: PinDef) => (p.side === 'left' ? 14 : -14);

/** Real-look drawing: green breakout PCB, black lens barrel with glass, gold header pads, ribbon connector. */
registerPartArt('ov2640-breakout', 'realistic', ({ def, selected }) => (
  <svg width={def.width} height={def.height} style={{ overflow: 'visible', display: 'block' }}>
    {selected && <rect x={-3} y={-3} width={def.width + 6} height={def.height + 6} rx={8} fill="none" stroke="#38bdf8" strokeWidth={1.5} strokeDasharray="4 3" />}
    <rect x={1} y={1} width={def.width - 2} height={def.height - 2} rx={5} fill="#15803d" stroke="#14532d" strokeWidth={1.5} />
    <rect x={4} y={4} width={def.width - 8} height={def.height - 8} rx={3} fill="none" stroke="#4ade80" strokeWidth={0.6} opacity={0.6} />
    <rect x={44} y={22} width={62} height={62} rx={4} fill="#111827" stroke="#374151" strokeWidth={1.5} />
    <circle cx={75} cy={53} r={22} fill="#1f2937" stroke="#6b7280" strokeWidth={2} />
    <circle cx={75} cy={53} r={14} fill="#0b1220" stroke="#475569" strokeWidth={1.5} />
    <circle cx={75} cy={53} r={7} fill="#1e3a8a" />
    <circle cx={71} cy={49} r={2.2} fill="#93c5fd" opacity={0.8} />
    <rect x={52} y={100} width={46} height={22} rx={2} fill="#1f2937" stroke="#374151" />
    <text x={75} y={114} fontSize={7.5} fill="#cbd5e1" fontFamily="monospace" textAnchor="middle">OV2640</text>
    <rect x={60} y={134} width={30} height={9} rx={1} fill="#d6b37c" stroke="#7c5a2a" />
    <text x={75} y={160} fontSize={7} fill="#dcfce7" fontFamily="monospace" textAnchor="middle">2MP CAMERA</text>
    {def.pins.map((p) => {
      const { x, y } = legacyPinLocal(def.width, def.height, p);
      return (
        <g key={p.id}>
          <rect x={x - 5 + (p.side === 'left' ? 4 : -4)} y={y - 5} width={10} height={10} fill="#d4af37" stroke="#7a5c0f" strokeWidth={0.8} />
          <circle cx={x + (p.side === 'left' ? 4 : -4)} cy={y} r={2.2} fill="#0b1220" />
          <text x={x + inset(p)} y={y + 3} fontSize={7.5} fill="#f0fdf4" fontFamily="monospace" textAnchor={p.side === 'left' ? 'start' : 'end'}>{clean(p.label)}</text>
        </g>
      );
    })}
  </svg>
));

/** Diagram symbol: labelled box, leads, pin names inside. Colours come from the theme tokens, so it reads in light and dark. */
registerPartArt('ov2640-symbol', 'schematic', ({ def, selected }) => {
  const x0 = 22;
  const x1 = def.width - 22;
  return (
    <svg width={def.width} height={def.height} style={{ overflow: 'visible', display: 'block' }}>
      {selected && <rect x={-3} y={-3} width={def.width + 6} height={def.height + 6} rx={6} fill="none" stroke="var(--sym-accent)" strokeWidth={1.2} strokeDasharray="4 3" />}
      <rect x={x0} y={3} width={x1 - x0} height={def.height - 6} fill="var(--sym-body)" stroke="var(--sym-ink)" strokeWidth={1.6} />
      <text x={def.width / 2} y={13} fontSize={8} fill="var(--sym-accent)" fontFamily="monospace" textAnchor="middle" fontWeight={700}>OV2640</text>
      {def.pins.map((p) => {
        const left = p.side === 'left';
        const { x, y } = legacyPinLocal(def.width, def.height, p);
        return (
          <g key={p.id}>
            <path d={`M ${x} ${y} H ${left ? x0 : x1}`} stroke="var(--sym-ink)" strokeWidth={1.2} fill="none" />
            <text x={left ? x0 + 3 : x1 - 3} y={y + 3} fontSize={7} fill="var(--sym-ink)" fontFamily="monospace" textAnchor={left ? 'start' : 'end'}>{clean(p.label)}</text>
          </g>
        );
      })}
    </svg>
  );
});
