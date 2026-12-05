import React from 'react';
import { BB_PITCH, BB_RAIL_X, BB_RAIL_Y, bbLayoutOf, bbStripX } from '../parts/breadboardStrips';

/** Rows of holes drawn around each strip's pin (rows c in the middle); 5 holes = 5 connected holes of a strip. */
const HOLE_DY = [-16, -8, 0, 8, 16];

/**
 * Drawing of a breadboard, read from its layout. The half board: two rails on top, two on the bottom, 30 positions, two 5-hole strips each,
 * centre channel with numbers. The mini board: the same without rails, 17 columns.
 */
export function BreadboardArt({ width, height, selected, kind = 'breadboard-half' }: { width: number; height: number; selected: boolean; kind?: string }) {
  const L = bbLayoutOf(kind) ?? bbLayoutOf('breadboard-half')!;
  const cols = Array.from({ length: L.positions }, (_, i) => i + 1);
  const railXs = Array.from({ length: 25 }, (_, i) => L.x0 + i * BB_PITCH);
  const chTop = L.y.AE + 18;
  const chBot = L.y.FJ - 18;
  const label = L.rails
    ? `Half breadboard, ${L.positions} positions, ${L.positions * 2} strips and 4 rails`
    : `Mini breadboard, ${L.positions} columns, ${L.positions * 2} strips, no rails`;
  return (
    <svg width={width} height={height} viewBox={`0 0 ${width} ${height}`} style={{ display: 'block', pointerEvents: 'none' }} aria-label={label} role="img">
      <rect x={1} y={1} width={width - 2} height={height - 2} rx={8} fill="#f8fafc" stroke={selected ? '#FF9852' : '#94a3b8'} strokeWidth={selected ? 2 : 1.5} />
      <rect x={L.x0 - 6} y={chTop} width={bbStripX(L.positions, L.x0) - L.x0 + 12} height={chBot - chTop} fill="#e2e8f0" />
      {/* rails: + red, - blue, two on top and two on the bottom (the half board only) */}
      {L.rails && (['TOP_PLUS', 'TOP_MINUS', 'BOT_PLUS', 'BOT_MINUS'] as const).map((id) => (
        <g key={id}>
          <line x1={BB_RAIL_X} x2={width - 22} y1={BB_RAIL_Y[id]} y2={BB_RAIL_Y[id]} stroke={id.endsWith('PLUS') ? '#dc2626' : '#2563eb'} strokeWidth={1.5} />
          {railXs.map((x) => (x > BB_RAIL_X + 8 ? <circle key={x} cx={x} cy={BB_RAIL_Y[id]} r={1.6} fill="#475569" /> : null))}
          <text x={width - 16} y={BB_RAIL_Y[id] + 4} fontSize={11} fontWeight={700} fill={id.endsWith('PLUS') ? '#b91c1c' : '#1d4ed8'} textAnchor="middle">{id.endsWith('PLUS') ? '+' : '-'}</text>
        </g>
      ))}
      {/* strips: 5 holes each, upper (a-e) and lower (f-j) */}
      {(['AE', 'FJ'] as const).map((half) =>
        cols.map((n) => HOLE_DY.map((dy) => <circle key={`${half}${n}${dy}`} cx={bbStripX(n, L.x0)} cy={L.y[half] + dy} r={1.6} fill="#475569" />))
      )}
      {L.numbered.map((n) => (
        <text key={n} x={bbStripX(n, L.x0)} y={(chTop + chBot) / 2 + 4} fontSize={11} fill="#334155" textAnchor="middle">{n}</text>
      ))}
    </svg>
  );
}
