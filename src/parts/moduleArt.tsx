import React from 'react';
import type { PinDef } from '../types/circuit';
import { legacyPinLocal } from './partSchema';
import type { PartArtFn } from './artRegistry';

export const cleanLabel = (l: string) => l.replace(/^\d+ /, '');
export const pinTypeOf = (n: string): 'vcc' | 'gnd' | 'i2c_scl' | 'i2c_sda' | 'gpio' =>
  /^VCC/.test(n) ? 'vcc' : /^GND/.test(n) ? 'gnd' : n === 'SCL' ? 'i2c_scl' : n === 'SDA' ? 'i2c_sda' : 'gpio';

export const PcbBase: React.FC<{ w: number; h: number; color: string; edge: string; glow: string; selected: boolean }> = ({ w, h, color, edge, glow, selected }) => (
  <g>
    {selected && <rect x={-3} y={-3} width={w + 6} height={h + 6} rx={8} fill="none" stroke="#38bdf8" strokeWidth={1.5} strokeDasharray="4 3" />}
    <rect x={1} y={1} width={w - 2} height={h - 2} rx={5} fill={color} stroke={edge} strokeWidth={1.5} />
    <rect x={4} y={4} width={w - 8} height={h - 8} rx={3} fill="none" stroke={glow} strokeWidth={0.6} opacity={0.6} />
    <circle cx={w - 9} cy={9} r={3.2} fill="#0b1220" stroke="#d4af37" strokeWidth={1} />
    <circle cx={w - 9} cy={h - 9} r={3.2} fill="#0b1220" stroke="#d4af37" strokeWidth={1} />
  </g>
);

export const Chip: React.FC<{ x: number; y: number; w: number; h: number; label: string }> = ({ x, y, w, h, label }) => (
  <g>
    <rect x={x} y={y} width={w} height={h} rx={2} fill="#111827" stroke="#374151" />
    <circle cx={x + 4} cy={y + 4} r={1.5} fill="#6b7280" />
    <text x={x + w / 2} y={y + h / 2 + 3} fontSize={7} fill="#cbd5e1" fontFamily="monospace" textAnchor="middle">{label}</text>
  </g>
);

/** Gold header pads with silkscreen names on the inside of the board edge. */
export const Pads: React.FC<{ pins: PinDef[]; w: number; h: number; ink?: string }> = ({ pins, w, h, ink = '#f8fafc' }) => (
  <g>
    {pins.map((p) => {
      const { x, y } = legacyPinLocal(w, h, p);
      const left = p.side === 'left';
      return (
        <g key={p.id}>
          <rect x={x - 5 + (left ? 4 : -4)} y={y - 5} width={10} height={10} fill="#d4af37" stroke="#7a5c0f" strokeWidth={0.8} />
          <circle cx={x + (left ? 4 : -4)} cy={y} r={2.2} fill="#0b1220" />
          <text x={x + (left ? 14 : -14)} y={y + 3} fontSize={7.5} fill={ink} fontFamily="monospace" textAnchor={left ? 'start' : 'end'}>{cleanLabel(p.label)}</text>
        </g>
      );
    })}
  </g>
);

/** Diagram symbol shared by the module parts: labelled box, leads, pin names inside, theme colours only. */
export const boxSymbol = (title: string): PartArtFn => ({ def, selected }) => {
  const left = def.pins.filter((p) => p.side === 'left');
  const right = def.pins.filter((p) => p.side === 'right');
  const x0 = left.length ? 22 : 4;
  const x1 = right.length ? def.width - 22 : def.width - 4;
  const first = Math.min(...def.pins.map((p) => legacyPinLocal(def.width, def.height, p).y));
  return (
    <svg width={def.width} height={def.height} style={{ overflow: 'visible', display: 'block' }}>
      {selected && <rect x={-3} y={-3} width={def.width + 6} height={def.height + 6} rx={6} fill="none" stroke="var(--sym-accent)" strokeWidth={1.2} strokeDasharray="4 3" />}
      <rect x={x0} y={3} width={x1 - x0} height={def.height - 6} fill="var(--sym-body)" stroke="var(--sym-ink)" strokeWidth={1.6} />
      <text x={def.width / 2} y={first - 13 < 9 ? -3 : 13} fontSize={8} fill="var(--sym-accent)" fontFamily="monospace" textAnchor="middle" fontWeight={700}>{title}</text>
      {[...left, ...right].map((p) => {
        const isL = p.side === 'left';
        const { x, y } = legacyPinLocal(def.width, def.height, p);
        const edge = isL ? x0 : x1;
        return (
          <g key={p.id}>
            <path d={`M ${x} ${y} H ${edge}`} stroke="var(--sym-ink)" strokeWidth={1.2} fill="none" />
            <text x={isL ? edge + 3 : edge - 3} y={y + 3} fontSize={7} fill="var(--sym-ink)" fontFamily="monospace" textAnchor={isL ? 'start' : 'end'}>{cleanLabel(p.label)}</text>
          </g>
        );
      })}
    </svg>
  );
};
