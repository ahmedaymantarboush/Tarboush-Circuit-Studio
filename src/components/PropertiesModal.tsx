import React from 'react';
import { BookOpen, Edit3, RotateCw, X } from 'lucide-react';
import type {
  CircuitTelemetry,
  ComponentDefinition,
  InteractiveControlDef,
  TcsComponent,
} from '../types/circuit';
import { getPropertyFields } from '../catalog/propertySchemas';
import { AccuracyBadge } from './AccuracyBadge';
import { makePK } from '../services/modalStrings';

export const PropertyControl: React.FC<{
  ctrl: InteractiveControlDef;
  value: any;
  onChange: (v: any) => void;
}> = ({ ctrl, value, onChange }) => {
  const label = { fontSize: 11, color: 'var(--text-muted)' } as const;
  switch (ctrl.kind) {
    case 'slider':
      return (
        <div>
          <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 11.5 }}>
            <span>{ctrl.label}</span>
            <b className="mono">{value} {ctrl.unit ?? ''}</b>
          </div>
          <input
            type="range"
            min={ctrl.min ?? 0}
            max={ctrl.max ?? 100}
            step={ctrl.step ?? 1}
            value={Number(value ?? 0)}
            onChange={(e) => onChange(Number(e.target.value))}
            style={{ width: '100%' }}
          />
        </div>
      );
    case 'number':
      return (
        <div>
          <label style={label}>{ctrl.label}{ctrl.unit ? ` (${ctrl.unit})` : ''}</label>
          <input
            type="number"
            className="input"
            min={ctrl.min}
            max={ctrl.max}
            step={ctrl.step}
            value={Number(value ?? 0)}
            onChange={(e) => {
              const n = Number(e.target.value);
              if (Number.isFinite(n)) onChange(n);
            }}
          />
        </div>
      );
    case 'toggle':
    case 'button':
      return (
        <label style={{ display: 'flex', alignItems: 'center', gap: 8, cursor: 'pointer' }}>
          <input type="checkbox" checked={Boolean(value)} onChange={(e) => onChange(e.target.checked)} />
          <span>{ctrl.label}</span>
        </label>
      );
    case 'select':
      return (
        <div>
          <label style={label}>{ctrl.label}</label>
          <select className="select" style={{ width: '100%' }} value={String(value ?? '')} onChange={(e) => onChange(e.target.value)}>
            {(ctrl.options ?? []).map((o) => <option key={o} value={o}>{o}</option>)}
          </select>
        </div>
      );
    default:
      return (
        <div>
          <label style={label}>{ctrl.label}</label>
          <input
            type={ctrl.kind === 'color' ? 'color' : 'text'}
            className={ctrl.kind === 'color' ? '' : 'input'}
            value={String(value ?? '')}
            onChange={(e) => onChange(e.target.value)}
          />
        </div>
      );
  }
};

/** Double-click properties dialog for a placed component. Edits apply live to the running simulation. */
export const PropertiesModal: React.FC<{
  comp: TcsComponent;
  def: ComponentDefinition;
  telemetry: CircuitTelemetry;
  onUpdateProp: (key: string, value: any) => void;
  onUpdateComp: (patch: Partial<TcsComponent>) => void;
  onEditDefinition: () => void;
  onOpenDatasheet: () => void;
  onClose: () => void;
  lang?: string;
}> = ({ comp, def, telemetry, onUpdateProp, onUpdateComp, onEditDefinition, onOpenDatasheet, onClose, lang }) => {
  const pk = makePK(lang);
  const fields = getPropertyFields(def);
  const state = telemetry.componentStates[comp.id] ?? {};
  const live = Object.entries(state).filter(([, v]) => typeof v === 'number' || typeof v === 'boolean');

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div className="modal-card" style={{ maxWidth: 520 }} onClick={(e) => e.stopPropagation()}>
        <div className="modal-header">
          <div style={{ display: 'flex', flexDirection: 'column' }}>
            <b>{def.name}</b>
            {/* A guard, not a fix. As this span renders, the part number and the instance id are one left-to-right run, so
                the shell's rtl leaves "R-1/4W · R1" in that order - measured in headless Chrome with the app's own dir and
                CSS, with this attribute and without it, and the two renders are the same. The attribute earns its place the
                day either half is wrapped in its own isolated run: then rtl puts R1 first, and this is what stops it. */}
            <span dir="ltr" style={{ fontSize: 11, color: 'var(--text-muted)' }}>{def.partNumber} · {comp.id}</span>
            <span style={{ marginTop: 3 }}><AccuracyBadge kind={def.kind} lang={lang} /></span>
          </div>
          <button className="btn btn-sm" onClick={onClose} title={pk('pkClose')}><X size={14} /></button>
        </div>
        <div className="modal-body" style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
          <div className="resp-grid-2">
            <div>
              <label style={{ fontSize: 11, color: 'var(--text-muted)' }}>{pk('prpLabel')}</label>
              <input className="input" value={comp.label ?? ''} placeholder={def.name} onChange={(e) => onUpdateComp({ label: e.target.value || undefined })} />
            </div>
            <div>
              <label style={{ fontSize: 11, color: 'var(--text-muted)' }}>{pk('prpRotation')}</label>
              <div style={{ display: 'flex', gap: 6 }}>
                <select className="select" style={{ flex: 1 }} value={comp.rotation ?? 0} onChange={(e) => onUpdateComp({ rotation: Number(e.target.value) })}>
                  {[0, 90, 180, 270].map((r) => <option key={r} value={r}>{r}°</option>)}
                </select>
                <button className="btn btn-sm" onClick={() => onUpdateComp({ rotation: ((comp.rotation ?? 0) + 90) % 360 })} title={pk('prpRotate90')}><RotateCw size={12} /></button>
              </div>
            </div>
          </div>

          {fields.length > 0 ? (
            <div className="resp-grid-2" style={{ gap: 10 }}>
              {fields.map((ctrl) => (
                <PropertyControl
                  key={ctrl.key}
                  ctrl={ctrl}
                  value={comp.props?.[ctrl.key] ?? def.defaultProps[ctrl.key]}
                  onChange={(v) => onUpdateProp(ctrl.key, v)}
                />
              ))}
            </div>
          ) : (
            <div style={{ fontSize: 12, color: 'var(--text-muted)' }}>{pk('prpNoProps')}</div>
          )}

          {(live.length > 0 || def.pins.length > 0) && (
            <div style={{ background: 'var(--bg-deep)', border: '1px solid var(--border)', borderRadius: 8, padding: 8 }}>
              <div style={{ fontSize: 11, fontWeight: 700, marginBottom: 4 }}>{pk('prpLiveSim')}</div>
              {live.map(([k, v]) => (
                <div key={k} style={{ display: 'flex', justifyContent: 'space-between', fontSize: 11 }}>
                  <span>{k}</span><b className="mono">{typeof v === 'number' ? Number(v.toFixed(3)) : String(v)}</b>
                </div>
              ))}
              {def.pins.map((p) => (
                <div key={p.id} style={{ display: 'flex', justifyContent: 'space-between', fontSize: 11 }}>
                  <span>{p.label}</span>
                  <b className="mono">{(telemetry.nodeVoltages[`${comp.id}:${p.id}`] ?? 0).toFixed(2)} V</b>
                </div>
              ))}
            </div>
          )}

          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
            <button className="btn btn-sm" onClick={onOpenDatasheet}><BookOpen size={12} /> {pk('pkDatasheet')}</button>
            <button className="btn btn-sm" onClick={onEditDefinition}><Edit3 size={12} /> {pk('prpEditDefinition')}</button>
          </div>
        </div>
      </div>
    </div>
  );
};
