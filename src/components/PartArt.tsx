import React from 'react';
import { legacyPinLocal } from '../parts/partSchema';
import type { ComponentDefinition, PinDef, TcsComponent } from '../types/circuit';

export type SymbolStyle = 'realistic' | 'schematic';

interface ArtProps {
  comp: TcsComponent;
  def: ComponentDefinition;
  props: Record<string, any>;
  state: Record<string, any>;
  selected: boolean;
  onUpdateProp: (compId: string, key: string, value: any) => void;
}

const pinPos = (def: ComponentDefinition, p: PinDef) => legacyPinLocal(def.width, def.height, p);

const shade = (hex: string, amt: number) => {
  const m = /^#([0-9a-f]{6})$/i.exec(hex);
  if (!m) return hex;
  const n = parseInt(m[1], 16);
  const c = (v: number) => Math.max(0, Math.min(255, v + amt));
  return `#${[(n >> 16) & 255, (n >> 8) & 255, n & 255].map((v) => c(v).toString(16).padStart(2, '0')).join('')}`;
};

const Svg: React.FC<{ def: ComponentDefinition; selected: boolean; children: React.ReactNode }> = ({ def, selected, children }) => (
  <svg width={def.width} height={def.height} style={{ overflow: 'visible', display: 'block' }}>
    {selected && <rect x={-3} y={-3} width={def.width + 6} height={def.height + 6} rx={8} fill="none" stroke="#38bdf8" strokeWidth={1.5} strokeDasharray="4 3" />}
    {children}
  </svg>
);

/** Pin name for the silkscreen: drop the leading number and any bracketed alias, e.g. "SCK (BCLK)" becomes "SCK". */
const shortPinLabel = (label: string) => label.replace(/^\d+ /, '').replace(/\s*\(.*\)\s*$/, '');

/** Gold header pads + silkscreen labels for every pin that sits on a module edge. */
const HeaderPins: React.FC<{ def: ComponentDefinition; labels?: boolean }> = ({ def, labels = true }) => (
  <g>
    {def.pins.map((p) => {
      const { x, y } = pinPos(def, p);
      const inset = p.side === 'left' ? 9 : p.side === 'right' ? -9 : 0;
      return (
        <g key={p.id}>
          <rect x={x - 5 + (p.side === 'left' ? 4 : p.side === 'right' ? -4 : 0)} y={y - 5} width={10} height={10} fill="#d4af37" stroke="#7a5c0f" strokeWidth={0.8} />
          <circle cx={x + (p.side === 'left' ? 4 : p.side === 'right' ? -4 : 0) + 0} cy={y} r={2.2} fill="#0b1220" />
          {labels && (
            <text x={x + (p.side === 'right' ? -14 : 14)} y={y + 3} fontSize={7.5} fill="#e2e8f0" fontFamily="monospace" textAnchor={p.side === 'right' ? 'end' : 'start'}>
              {shortPinLabel(p.label)}
            </text>
          )}
        </g>
      );
    })}
  </g>
);

const Pcb: React.FC<{ def: ComponentDefinition; color?: string; children?: React.ReactNode }> = ({ def, color, children }) => {
  const c = color ?? def.bodyColor;
  return (
    <g>
      <rect x={1} y={1} width={def.width - 2} height={def.height - 2} rx={5} fill={c} stroke={shade(c, -50)} strokeWidth={1.5} />
      <rect x={4} y={4} width={def.width - 8} height={def.height - 8} rx={3} fill="none" stroke={shade(c, 35)} strokeWidth={0.6} opacity={0.6} />
      <circle cx={def.width - 9} cy={9} r={3.2} fill="#0b1220" stroke="#d4af37" strokeWidth={1} />
      <circle cx={def.width - 9} cy={def.height - 9} r={3.2} fill="#0b1220" stroke="#d4af37" strokeWidth={1} />
      {children}
    </g>
  );
};

const Chip: React.FC<{ x: number; y: number; w: number; h: number; label: string }> = ({ x, y, w, h, label }) => (
  <g>
    <rect x={x} y={y} width={w} height={h} rx={2} fill="#111827" stroke="#374151" />
    <circle cx={x + 5} cy={y + 5} r={1.8} fill="#6b7280" />
    <text x={x + w / 2} y={y + h / 2 + 3} fontSize={7.5} fill="#cbd5e1" fontFamily="monospace" textAnchor="middle">{label}</text>
  </g>
);

// ------------------------------------------------------------------ dedicated art

const Inmp441: React.FC<ArtProps> = ({ def, selected }) => (
  <Svg def={def} selected={selected}>
    <Pcb def={def} color="#1d4ed8">
      <rect x={52} y={26} width={54} height={54} rx={3} fill="#cbd5e1" stroke="#64748b" strokeWidth={1.5} />
      <circle cx={79} cy={53} r={13} fill="#0f172a" stroke="#94a3b8" strokeWidth={2} />
      <circle cx={79} cy={53} r={6} fill="#1e293b" />
      <text x={79} y={96} fontSize={8} fill="#e2e8f0" fontFamily="monospace" textAnchor="middle" fontWeight={700}>INMP441</text>
      <text x={79} y={106} fontSize={6.5} fill="#bfdbfe" fontFamily="monospace" textAnchor="middle">I2S MEMS MIC</text>
    </Pcb>
    <HeaderPins def={def} />
  </Svg>
);

const Max98357a: React.FC<ArtProps> = ({ def, selected }) => (
  <Svg def={def} selected={selected}>
    <Pcb def={def} color="#6d28d9">
      <Chip x={54} y={44} w={34} h={34} label="98357" />
      <rect x={96} y={42} width={36} height={58} rx={2} fill="#2563eb" stroke="#1e3a8a" strokeWidth={1.2} />
      {[56, 86].map((y) => (
        <g key={y}>
          <circle cx={116} cy={y} r={8} fill="#cbd5e1" stroke="#475569" />
          <line x1={110} y1={y} x2={122} y2={y} stroke="#475569" strokeWidth={2} />
        </g>
      ))}
      <rect x={54} y={100} width={28} height={10} fill="#1f2937" />
      <text x={70} y={152} fontSize={8} fill="#ede9fe" fontFamily="monospace" textAnchor="middle" fontWeight={700}>MAX98357A</text>
      <text x={70} y={162} fontSize={6.5} fill="#ddd6fe" fontFamily="monospace" textAnchor="middle">I2S 3W CLASS-D</text>
    </Pcb>
    <HeaderPins def={def} />
  </Svg>
);

const Ds3231: React.FC<ArtProps> = ({ def, selected }) => (
  <Svg def={def} selected={selected}>
    <Pcb def={def} color="#1e40af">
      <circle cx={84} cy={76} r={26} fill="#cbd5e1" stroke="#64748b" strokeWidth={2} />
      <circle cx={84} cy={76} r={20} fill="#e2e8f0" />
      <text x={84} y={74} fontSize={7} fill="#334155" fontFamily="monospace" textAnchor="middle">CR2032</text>
      <text x={84} y={83} fontSize={7} fill="#334155" fontFamily="monospace" textAnchor="middle">3V +</text>
      <Chip x={50} y={16} w={44} h={20} label="DS3231SN" />
      <Chip x={90} y={44} w={34} h={14} label="24C32" />
      <text x={64} y={122} fontSize={8} fill="#e2e8f0" fontFamily="monospace" textAnchor="middle" fontWeight={700}>RTC DS3231</text>
    </Pcb>
    <HeaderPins def={def} />
  </Svg>
);

const Ntag215: React.FC<ArtProps> = ({ def, selected, props }) => (
  <Svg def={def} selected={selected}>
    <rect x={1} y={1} width={def.width - 2} height={def.height - 2} rx={9} fill="#f8fafc" stroke="#94a3b8" strokeWidth={1.5} />
    {[0, 1, 2, 3, 4].map((i) => (
      <rect key={i} x={10 + i * 3} y={8 + i * 3} width={def.width - 20 - i * 6} height={def.height - 16 - i * 6} rx={5} fill="none" stroke="#a8a29e" strokeWidth={0.9} />
    ))}
    <rect x={def.width / 2 - 6} y={def.height / 2 - 6} width={12} height={12} rx={1.5} fill="#334155" />
    <text x={def.width / 2} y={def.height - 6} fontSize={6.5} fill="#475569" fontFamily="monospace" textAnchor="middle">NTAG215 · {String(props.uid ?? '').slice(0, 8)}…</text>
  </Svg>
);

const CoinMotor: React.FC<ArtProps> = ({ def, selected, state }) => {
  const vib = Boolean(state.vibrating);
  const jitter = vib ? { animation: 'tcs-vibrate 0.06s linear infinite' } : undefined;
  return (
    <Svg def={def} selected={selected}>
      <style>{`@keyframes tcs-vibrate{0%{transform:translate(-1.2px,0.8px)}25%{transform:translate(1.2px,-0.8px)}50%{transform:translate(-0.8px,-1.2px)}75%{transform:translate(0.8px,1.2px)}100%{transform:translate(-1.2px,0.8px)}}`}</style>
      <path d={`M 0 16 H 22`} stroke="#dc2626" strokeWidth={2.5} fill="none" />
      <path d={`M 0 36 H 22`} stroke="#111827" strokeWidth={2.5} fill="none" />
      <g style={jitter}>
        <circle cx={46} cy={26} r={22} fill="#cbd5e1" stroke="#64748b" strokeWidth={2} />
        <circle cx={46} cy={26} r={16} fill="#e2e8f0" stroke="#94a3b8" />
        <rect x={34} y={20} width={24} height={12} rx={2} fill="#475569" opacity={0.25} />
        <text x={46} y={29} fontSize={6.5} fill="#334155" fontFamily="monospace" textAnchor="middle">1027</text>
      </g>
      {vib && [0, 1].map((i) => <path key={i} d={`M ${72 + i * 3} 12 q 4 14 0 28`} stroke="#38bdf8" strokeWidth={1.2} fill="none" opacity={0.7 - i * 0.3} />)}
    </Svg>
  );
};

const Perfboard: React.FC<ArtProps> = ({ def, selected }) => (
  <Svg def={def} selected={selected}>
    <rect x={0} y={0} width={def.width} height={def.height} rx={4} fill="#a8873f" stroke="#6b5420" strokeWidth={2} />
    <rect x={3} y={3} width={def.width - 6} height={def.height - 6} rx={3} fill="#bd9a4c" opacity={0.6} />
    {def.pins.map((p) => {
      const { x, y } = pinPos(def, p);
      return (
        <g key={p.id}>
          <circle cx={x} cy={y} r={6.5} fill="#e5e7eb" stroke="#9ca3af" strokeWidth={0.8} />
          <circle cx={x} cy={y} r={2.6} fill="#2a2110" />
        </g>
      );
    })}
  </Svg>
);

// ------------------------------------------------------------------ generic art by package

const GenericModule: React.FC<ArtProps> = ({ def, selected }) => {
  return (
    <Svg def={def} selected={selected}>
      <Pcb def={def}>
        <Chip x={def.width / 2 - 20} y={def.height / 2 - 16} w={40} h={26} label={def.partNumber.slice(0, 9)} />
      </Pcb>
      <HeaderPins def={def} />
    </Svg>
  );
};

const GenericIc: React.FC<ArtProps> = ({ def, selected }) => (
  <Svg def={def} selected={selected}>
    <rect x={9} y={2} width={def.width - 18} height={def.height - 4} rx={3} fill="#111827" stroke="#374151" strokeWidth={1.5} />
    <path d={`M ${def.width / 2 - 7} 2 a 7 7 0 0 0 14 0`} fill="#1f2937" stroke="#374151" />
    {def.pins.map((p) => {
      const { x, y } = pinPos(def, p);
      const leftSide = p.side === 'left';
      return (
        <g key={p.id}>
          <rect x={leftSide ? 0 : def.width - 11} y={y - 3} width={11} height={6} fill="#cbd5e1" stroke="#64748b" strokeWidth={0.6} />
          <text x={leftSide ? 13 : def.width - 13} y={y + 2.5} fontSize={6.5} fill="#94a3b8" fontFamily="monospace" textAnchor={leftSide ? 'start' : 'end'}>{p.label.replace(/^\d+ /, '')}</text>
        </g>
      );
    })}
    <text x={def.width / 2} y={def.height / 2 + 3} fontSize={8.5} fill="#e5e7eb" fontFamily="monospace" textAnchor="middle" fontWeight={700} transform={`rotate(-90 ${def.width / 2} ${def.height / 2})`}>
      {def.partNumber.slice(0, 14)}
    </text>
  </Svg>
);

/** HDSP-4830 style bar: ten separate segments, each one lit from its own telemetry (state.segments[i]). */
const LedBar: React.FC<ArtProps> = ({ def, selected, state }) => {
  const segs: { brightness?: number; lit?: boolean }[] = Array.isArray(state.segments) ? state.segments : [];
  return (
    <Svg def={def} selected={selected}>
      <rect x={14} y={4} width={def.width - 28} height={def.height - 8} rx={4} fill="#0f172a" stroke="#475569" strokeWidth={1.5} />
      {Array.from({ length: 10 }, (_, i) => {
        const y = 18 + i * 16;
        const sg = segs[i];
        const lit = Boolean(sg?.lit);
        const b = lit ? Math.max(0, Math.min(1, Number(sg?.brightness ?? 0))) : 0;
        return (
          <g key={i}>
            <line x1={0} y1={y} x2={14} y2={y} stroke="#94a3b8" strokeWidth={2} />
            <line x1={def.width - 14} y1={y} x2={def.width} y2={y} stroke="#94a3b8" strokeWidth={2} />
            {lit && <rect x={20} y={y - 8} width={def.width - 40} height={16} rx={4} fill="#ef4444" fillOpacity={0.12 + 0.25 * b} />}
            <rect data-seg={i + 1} data-lit={lit ? 'true' : 'false'} x={24} y={y - 5} width={def.width - 48} height={10} rx={2} fill={lit ? '#ef4444' : '#7f1d1d'} fillOpacity={lit ? 0.4 + 0.6 * b : 0.5} stroke={lit ? '#fecaca' : '#450a0a'} strokeWidth={0.6} />
          </g>
        );
      })}
    </Svg>
  );
};

/** Piezo buzzers: sound waves are drawn only while the part is sounding (state.active). Active = sealed can, passive = bare disc. */
const Buzzer: React.FC<ArtProps> = ({ def, selected, state, props, comp }) => {
  const sounding = Boolean(state.active);
  const isActive = comp.kind === 'buzzer-active';
  const muted = props.soundEnabled === false;
  const cx = 38, cy = 33;
  const arc = (r: number) => {
    const a = (d: number) => [cx + r * Math.cos((d * Math.PI) / 180), cy + r * Math.sin((d * Math.PI) / 180)];
    const [x1, y1] = a(-70), [x2, y2] = a(-20);
    return `M ${x1.toFixed(1)} ${y1.toFixed(1)} A ${r} ${r} 0 0 1 ${x2.toFixed(1)} ${y2.toFixed(1)}`;
  };
  return (
    <Svg def={def} selected={selected}>
      <line x1={0} y1={22} x2={16} y2={22} stroke="#94a3b8" strokeWidth={2.5} />
      <line x1={60} y1={22} x2={def.width} y2={22} stroke="#94a3b8" strokeWidth={2.5} />
      {isActive ? (
        <g>
          <circle cx={cx} cy={cy} r={24} fill="#0f172a" stroke="#475569" strokeWidth={2} />
          <circle cx={cx} cy={cy} r={4} fill="#1e293b" stroke="#64748b" />
          <text x={cx - 14} y={cy - 8} fontSize={9} fill="#e2e8f0" fontFamily="monospace" fontWeight={700}>+</text>
        </g>
      ) : (
        <g>
          <circle cx={cx} cy={cy} r={24} fill="#b45309" stroke="#78350f" strokeWidth={2} />
          <circle cx={cx} cy={cy} r={15} fill="#d6b37c" stroke="#92400e" />
          <circle cx={cx} cy={cy} r={4} fill="#92400e" />
        </g>
      )}
      {sounding && [28, 34, 40].map((r, i) => <path key={r} data-sound-wave={i + 1} d={arc(r)} stroke="#38bdf8" strokeWidth={1.6} fill="none" strokeLinecap="round" opacity={muted ? 0.3 : 0.9 - i * 0.2} />)}
      {sounding && muted && <line data-muted="true" x1={58} y1={52} x2={70} y2={40} stroke="#ef4444" strokeWidth={2} strokeLinecap="round" />}
    </Svg>
  );
};

const DEDICATED: Record<string, React.FC<ArtProps>> = {
  'led-bar-graph': LedBar,
  'buzzer-active': Buzzer,
  'buzzer-passive': Buzzer,
  inmp441: Inmp441,
  max98357a: Max98357a,
  'ds3231-rtc': Ds3231,
  'ntag215-card': Ntag215,
  'vibration-motor-rcd1027': CoinMotor,
  'perfboard-12x7': Perfboard,
};

/** Photo-style artwork for a part, or null when the existing specialised renderers should handle it. */
export function getRealisticArt(props: ArtProps): React.ReactElement | null {
  const Dedicated = DEDICATED[props.comp.kind];
  if (Dedicated) return <Dedicated {...props} />;
  switch (props.def.packageStyle) {
    case 'dip-ic':
      return <GenericIc {...props} />;
    case 'pcb-module':
    case 'sensor-module':
      return <GenericModule {...props} />;
    default:
      return null;
  }
}
