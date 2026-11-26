import React from 'react';
import { legacyPinLocal } from '../parts/partSchema';
import type { ComponentDefinition, PinDef, TcsComponent } from '../types/circuit';

interface Props {
  comp: TcsComponent;
  def: ComponentDefinition;
  props: Record<string, any>;
  state: Record<string, any>;
  selected: boolean;
  onUpdateProp: (compId: string, key: string, value: any) => void;
}

type Pt = { x: number; y: number };
const pinPos = (def: ComponentDefinition, p: PinDef): Pt => legacyPinLocal(def.width, def.height, p);

const INK = 'var(--sym-ink)';
const stroke = { stroke: INK, strokeWidth: 1.6, fill: 'none', strokeLinecap: 'round', strokeLinejoin: 'round' } as const;

/** Symbol bodies drawn along +x, from -L/2 to +L/2, centred at the origin. */
const BODIES: Record<string, (L: number, ctx: { lit?: boolean; color?: string; pressed?: boolean; closed?: boolean; sounding?: boolean }) => React.ReactNode> = {
  resistor: (L) => <polyline {...stroke} points={`${-L / 2},0 ${-L / 2 + 4},0 ${-L / 2 + 8},-6 ${-L / 2 + 14},6 ${-L / 2 + 20},-6 ${-L / 2 + 26},6 ${-L / 2 + 32},-6 ${L / 2 - 4},0 ${L / 2},0`} />,
  inductor: (L) => <path {...stroke} d={`M ${-L / 2} 0 h 4 a 5 5 0 0 1 10 0 a 5 5 0 0 1 10 0 a 5 5 0 0 1 10 0 h 4`} transform={`translate(${-2},0)`} />,
  capacitor: () => (<g><path {...stroke} d="M -12 0 H -3 M 3 0 H 12" /><path {...stroke} d="M -3 -9 V 9 M 3 -9 V 9" /></g>),
  battery: () => (<g><path {...stroke} d="M -14 0 H -4 M 4 0 H 14" /><path {...stroke} d="M -4 -9 V 9" /><path {...stroke} strokeWidth={3} d="M 4 -5 V 5" /><text x={-12} y={-8} fontSize={8} fill={INK}>+</text></g>),
  diode: () => (<g><path {...stroke} d="M -14 0 H -6 M 6 0 H 14" /><path {...stroke} d="M -6 -8 L 6 0 L -6 8 Z" /><path {...stroke} d="M 6 -8 V 8" /></g>),
  led: (_L, c) => (
    <g>
      <path {...stroke} d="M -14 0 H -6 M 6 0 H 14" />
      <path {...stroke} fill={c.lit ? c.color : 'none'} d="M -6 -8 L 6 0 L -6 8 Z" />
      <path {...stroke} d="M 6 -8 V 8" />
      <path {...stroke} d="M -1 -11 l 5 -5 m -2 0 h 2 v 2 M 4 -8 l 5 -5 m -2 0 h 2 v 2" strokeWidth={1.1} />
    </g>
  ),
  zener: () => (<g><path {...stroke} d="M -14 0 H -6 M 6 0 H 14" /><path {...stroke} d="M -6 -8 L 6 0 L -6 8 Z" /><path {...stroke} d="M 3 -10 L 6 -8 V 8 L 9 10" /></g>),
  pushbutton: (_L, c) => (<g><path {...stroke} d="M -14 0 H -7 M 7 0 H 14" /><circle cx={-7} cy={0} r={1.6} fill={INK} /><circle cx={7} cy={0} r={1.6} fill={INK} /><path {...stroke} d={c.pressed ? 'M -7 0 H 7' : 'M -8 -6 H 8'} /><path {...stroke} d="M 0 -6 V -13 M -4 -13 H 4" /></g>),
  'toggle-switch': (_L, c) => (<g><path {...stroke} d="M -14 0 H -7 M 7 0 H 14" /><circle cx={-7} cy={0} r={1.6} fill={INK} /><circle cx={7} cy={0} r={1.6} fill={INK} /><path {...stroke} d={c.closed ? 'M -7 0 L 7 0' : 'M -7 0 L 6 -9'} /></g>),
  motor: () => (<g><path {...stroke} d="M -16 0 H -10 M 10 0 H 16" /><circle cx={0} cy={0} r={10} {...stroke} /><text x={0} y={4} fontSize={11} fill={INK} textAnchor="middle" fontWeight={700}>M</text></g>),
  buzzer: (_L, c) => (<g><path {...stroke} d="M -16 0 H -8 M 8 0 H 16" /><path {...stroke} d="M -8 -8 H 2 L 10 -14 V 14 L 2 8 H -8 Z" /><text x={-14} y={-6} fontSize={8} fill={INK}>+</text>{c.sounding && [14, 19].map((x, i) => <path key={x} data-sound-wave={i + 1} {...stroke} stroke="var(--sym-accent)" strokeWidth={1.3} d={`M ${x} -${5 + i * 3} q 4 ${5 + i * 3} 0 ${10 + i * 6}`} />)}</g>),
  source: (_L) => (<g><circle cx={0} cy={0} r={10} {...stroke} /><text x={0} y={4} fontSize={10} fill={INK} textAnchor="middle">V</text><path {...stroke} d="M -16 0 H -10 M 10 0 H 16" /></g>),
  crystal: () => (<g><path {...stroke} d="M -14 0 H -7 M 7 0 H 14" /><path {...stroke} d="M -7 -8 V 8 M 7 -8 V 8" /><rect x={-4} y={-7} width={8} height={14} {...stroke} /></g>),
};

const BEHAVIOR_BODY: Partial<Record<ComponentDefinition['behavior'], string>> = {
  resistor: 'resistor', inductor: 'inductor', capacitor: 'capacitor', led: 'led', diode: 'diode', zener: 'zener',
  pushbutton: 'pushbutton', 'toggle-switch': 'toggle-switch', 'dc-motor': 'motor', 'vibration-motor': 'motor',
  buzzer: 'buzzer', 'power-vcc': 'battery',
};

const TWO_TERMINAL_KINDS: Record<string, string> = { 'crystal-16mhz': 'crystal', 'fuse-500ma': 'resistor' };

function twoTerminal(def: ComponentDefinition, bodyName: string, ctx: { lit?: boolean; color?: string; pressed?: boolean; closed?: boolean; sounding?: boolean }) {
  const [a, b] = def.pins.map((p) => pinPos(def, p));
  const horizontal = Math.abs(b.x - a.x) >= Math.abs(b.y - a.y);
  const L = 36;
  let cx: number, cy: number, rot: number;
  if (horizontal) {
    cx = (a.x + b.x) / 2; cy = (a.y + b.y) / 2; rot = 0;
  } else {
    cx = def.width / 2; cy = (a.y + b.y) / 2; rot = 90;
  }
  const half = L / 2;
  const [e1, e2] = rot === 0
    ? [{ x: cx - half, y: cy }, { x: cx + half, y: cy }]
    : [{ x: cx, y: cy - half }, { x: cx, y: cy + half }];
  // Leads: orthogonal elbow from each terminal to the nearest symbol end.
  const lead = (t: Pt, e: Pt) => `M ${t.x} ${t.y} L ${rot === 0 ? e.x : e.x} ${t.y} L ${e.x} ${e.y}`;
  const [n1, n2] = (rot === 0 ? a.x <= b.x : a.y <= b.y) ? [a, b] : [b, a];
  return (
    <g>
      <path {...stroke} d={lead(n1, e1)} />
      <path {...stroke} d={lead(n2, e2)} />
      <g transform={`translate(${cx} ${cy}) rotate(${rot})`}>{BODIES[bodyName](L, ctx)}</g>
    </g>
  );
}

function transistor(def: ComponentDefinition, kind: 'npn' | 'pnp' | 'nmos' | 'pmos') {
  const get = (...ids: string[]) => def.pins.find((p) => ids.includes(p.id));
  const ctl = get('B', 'G'), top = get('C', 'D'), bot = get('E', 'S');
  if (!ctl || !top || !bot) return null;
  const c = pinPos(def, ctl), t = pinPos(def, top), b = pinPos(def, bot);
  const cx = def.width / 2, cy = def.height / 2;
  const mos = kind === 'nmos' || kind === 'pmos';
  return (
    <g>
      <circle cx={cx} cy={cy} r={Math.min(22, def.height / 2 - 3)} {...stroke} strokeWidth={1} opacity={0.5} />
      <path {...stroke} d={`M ${c.x} ${c.y} H ${cx - 6}`} />
      <path {...stroke} d={`M ${cx - 6} ${cy - 11} V ${cy + 11}`} strokeWidth={2.4} />
      {mos && <path {...stroke} d={`M ${cx - 2} ${cy - 11} V ${cy + 11}`} strokeWidth={1.2} />}
      <path {...stroke} d={`M ${cx - (mos ? 2 : 6)} ${cy - 7} L ${cx + 8} ${cy - 13} V ${t.y} H ${t.x}`} />
      <path {...stroke} d={`M ${cx - (mos ? 2 : 6)} ${cy + 7} L ${cx + 8} ${cy + 13} V ${b.y} H ${b.x}`} />
      <path {...stroke} fill={INK} d={kind === 'pnp' || kind === 'pmos' ? `M ${cx - 4} ${cy - 5} l 2 -5 l 4 3 z` : `M ${cx + 5} ${cy + 10} l -5 -1 l 2 -4 z`} />
    </g>
  );
}

/** Standard schematic drawing: IEEE/ANSI-style symbols for discretes, labelled boxes for ICs and modules. */
/** True when the schematic symbol prints the part's own name and value, so the canvas must not print the name a second time. */
export function symbolDrawsOwnLabel(comp: { kind: string }, def: ComponentDefinition): boolean {
  return !!(TWO_TERMINAL_KINDS[comp.kind] ?? BEHAVIOR_BODY[def.behavior]) && def.pins.length === 2;
}

/** The name printed under a symbol: the user's label, else the part's number or name. Never the raw id. */
export const symbolLabelText = (comp: { label?: string }, def: ComponentDefinition): string => comp.label || def.partNumber || def.name;

export const SchematicSymbol: React.FC<Props> = ({ comp, def, props, state, selected, onUpdateProp }) => {
  const stateCtx = {
    lit: Number(state.brightness ?? 0) > 0.05,
    color: String(props.color ?? def.bodyColor),
    pressed: Boolean(props.pressed || props.latched),
    closed: Boolean(props.closed),
    sounding: Boolean(state.active),
  };

  let body: React.ReactNode = null;
  let clickable = false;
  const bodyName = TWO_TERMINAL_KINDS[comp.kind] ?? BEHAVIOR_BODY[def.behavior];

  if (bodyName && def.pins.length === 2) {
    body = twoTerminal(def, bodyName, stateCtx);
    clickable = def.behavior === 'pushbutton' || def.behavior === 'toggle-switch';
  } else if (def.behavior === 'transistor-npn' && def.pins.length === 3) {
    body = transistor(def, 'npn');
  } else if (def.behavior === 'transistor-pnp' && def.pins.length === 3) {
    body = transistor(def, 'pnp');
  } else if ((def.behavior === 'mosfet-n' || def.behavior === 'mosfet-p') && def.pins.length === 3) {
    body = transistor(def, def.behavior === 'mosfet-p' ? 'pmos' : 'nmos');
  } else if (def.behavior === 'power-gnd') {
    const p = pinPos(def, def.pins[0]);
    body = (<g><path {...stroke} d={`M ${p.x} ${p.y} V ${p.y + 6}`} /><path {...stroke} d={`M ${p.x - 9} ${p.y + 6} H ${p.x + 9} M ${p.x - 6} ${p.y + 10} H ${p.x + 6} M ${p.x - 3} ${p.y + 14} H ${p.x + 3}`} /></g>);
  }

  if (!body) {
    // IC / module: rectangle with pin names inside, pin numbers outside.
    const left = def.pins.filter((p) => p.side === 'left');
    const right = def.pins.filter((p) => p.side === 'right');
    const top = def.pins.filter((p) => p.side === 'top' && p.x === undefined);
    const interior = def.pins.some((p) => p.x !== undefined);
    const firstPinY = Math.min(...[...left, ...right].map((p) => pinPos(def, p).y), 999);
    const x0 = left.length ? 22 : 4;
    const x1 = def.width - (right.length ? 22 : 4);
    body = (
      <g>
        <rect x={x0} y={3} width={x1 - x0} height={def.height - 6} {...stroke} fill="var(--sym-body)" />
        {comp.kind === 'led-bar-graph' && Array.from({ length: 10 }, (_, i) => {
          const y = 18 + i * 16;
          const lit = Boolean(Array.isArray(state.segments) && state.segments[i]?.lit);
          return <rect key={`seg${i}`} data-seg={i + 1} data-lit={lit ? 'true' : 'false'} x={x0 + 22} y={y - 3} width={Math.max(8, x1 - x0 - 44)} height={6} rx={1.5} fill={lit ? 'var(--danger)' : 'none'} stroke={lit ? 'var(--danger)' : INK} strokeWidth={0.8} />;
        })}
        {!interior && def.pins.map((p) => {
          const { x, y } = pinPos(def, p);
          const isL = p.side === 'left';
          const isR = p.side === 'right';
          if (!isL && !isR) return null;
          return (
            <g key={p.id}>
              <path {...stroke} strokeWidth={1.2} d={`M ${x} ${y} H ${isL ? x0 : x1}`} />
              <text x={isL ? x0 + 3 : x1 - 3} y={y + 3} fontSize={7} fill={INK} fontFamily="monospace" textAnchor={isL ? 'start' : 'end'}>
                {p.label.replace(/^\d+ /, '')}
              </text>
            </g>
          );
        })}
        {interior && def.pins.map((p) => {
          const { x, y } = pinPos(def, p);
          return <circle key={p.id} cx={x} cy={y} r={2.2} fill="none" stroke={INK} strokeWidth={0.8} />;
        })}
        {top.map((p) => <circle key={p.id} cx={p.offset} cy={3} r={2} fill={INK} />)}
        {!interior && (
          <text x={(x0 + x1) / 2} y={firstPinY - 13 < 9 ? -3 : 13} fontSize={8} fill="var(--sym-accent)" fontFamily="monospace" textAnchor="middle" fontWeight={700}>
            {def.partNumber.slice(0, 16)}
          </text>
        )}
        {interior && (
          <text x={def.width / 2} y={def.height / 2 + 3} fontSize={9} fill="var(--sym-accent)" fontFamily="monospace" textAnchor="middle">{def.partNumber}</text>
        )}
        {!left.length && !right.length && !interior && (
          <text x={def.width / 2} y={def.height / 2 + 3} fontSize={8} fill={INK} textAnchor="middle" fontFamily="monospace">{def.name.slice(0, 18)}</text>
        )}
      </g>
    );
  }

  const rawLabel = symbolLabelText(comp, def);
  const maxLabel = Math.max(4, Math.floor(def.width / (8.5 * 0.62)));
  const label = rawLabel.length > maxLabel ? `${rawLabel.slice(0, maxLabel - 1)}…` : rawLabel;
  const value =
    def.behavior === 'resistor' ? `${props.resistance ?? 220} Ω`
    : def.behavior === 'capacitor' ? `${props.capacitanceUf ?? 10} µF`
    : def.behavior === 'led' ? `Vf ${props.forwardVoltage ?? 2} V`
    : def.behavior === 'power-vcc' ? `${props.voltage ?? ''}${props.voltage ? ' V' : ''}`
    : '';

  return (
    <svg
      width={def.width}
      height={def.height}
      style={{ overflow: 'visible', display: 'block', cursor: clickable ? 'pointer' : undefined }}
      onMouseDown={clickable ? (e) => {
        if (def.behavior === 'pushbutton') { e.stopPropagation(); onUpdateProp(comp.id, 'pressed', true); }
      } : undefined}
      onMouseUp={clickable && def.behavior === 'pushbutton' ? () => onUpdateProp(comp.id, 'pressed', false) : undefined}
      onClick={clickable && def.behavior === 'toggle-switch' ? (e) => { e.stopPropagation(); onUpdateProp(comp.id, 'closed', !props.closed); } : undefined}
    >
      {selected && <rect x={-3} y={-3} width={def.width + 6} height={def.height + 6} rx={6} fill="none" stroke="var(--sym-accent)" strokeWidth={1.2} strokeDasharray="4 3" />}
      {body}
      {bodyName && def.pins.length === 2 && (
        <g fontFamily="monospace" fontSize={8.5} fill="var(--sym-ink-muted)" textAnchor="middle">
          <text x={def.width / 2} y={def.height + 10}>{label}</text>
          {value && <text x={def.width / 2} y={-4}>{value}</text>}
        </g>
      )}
    </svg>
  );
};
