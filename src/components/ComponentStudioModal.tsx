import React, { useState } from 'react';
import {
  Check,
  Download,
  Globe,
  Plus,
  RotateCcw,
  Trash2,
  Upload,
  Wrench,
  X,
} from 'lucide-react';
import type {
  BehaviorModelType,
  ComponentCategory,
  ComponentDefinition,
  PackageStyle,
  PinDef,
  PinSide,
  PinType,
} from '../types/circuit';
import { COMPONENT_CATEGORIES, COMPONENT_CATALOG } from '../catalog/componentCatalog';
import { searchDatasheetOnline } from '../services/datasheetService';

interface Props {
  initialDraft: ComponentDefinition | null;
  isEditingBuiltin: boolean;
  onSave: (def: ComponentDefinition) => void;
  onResetBuiltin?: (kind: string) => void;
  onClose: () => void;
}

const PACKAGE_OPTIONS: PackageStyle[] = [
  'dip-ic',
  'qfp-ic',
  'pcb-module',
  'sensor-module',
  'axial-passive',
  'three-pin',
  'led',
  'display',
  'switch',
  'motor',
  'power-source',
];

const BEHAVIOR_OPTIONS: Array<{ value: BehaviorModelType; label: string }> = [
  { value: 'resistor', label: 'SPICE Resistor / Load' },
  { value: 'capacitor', label: 'SPICE Capacitor' },
  { value: 'diode', label: 'SPICE Diode' },
  { value: 'led', label: 'LED / Optical Indicator' },
  { value: 'pushbutton', label: 'Momentary Pushbutton' },
  { value: 'toggle-switch', label: 'Toggle Switch' },
  { value: 'analog-sensor', label: 'Interactive Analog / Digital Sensor' },
  { value: 'i2c-device', label: 'I2C Virtual Peripheral (Custom Hex Addr)' },
  { value: 'spi-device', label: 'SPI Virtual Peripheral' },
  { value: 'uart-device', label: 'UART Serial Peripheral' },
  { value: 'logic-gate', label: 'Digital Logic IC' },
  { value: 'servo', label: 'Servo / Actuator' },
  { value: 'regulator', label: 'Voltage Regulator' },
  { value: 'custom-logic', label: 'Custom Boolean Equation (OUT = ...)' },
];

const PIN_TYPES: PinType[] = [
  'vcc',
  'gnd',
  'gpio',
  'adc',
  'pwm',
  'i2c_sda',
  'i2c_scl',
  'spi_mosi',
  'spi_miso',
  'spi_sck',
  'spi_cs',
  'uart_tx',
  'uart_rx',
  'onewire',
  'passive',
];

export const ComponentStudioModal: React.FC<Props> = ({
  initialDraft,
  isEditingBuiltin,
  onSave,
  onResetBuiltin,
  onClose,
}) => {
  const [draft, setDraft] = useState<ComponentDefinition>(() => {
    if (initialDraft) return JSON.parse(JSON.stringify(initialDraft));
    return {
      kind: `custom-ic-${Date.now().toString(36)}`,
      name: 'My Custom Component',
      partNumber: 'CUSTOM-IC-01',
      category: 'Custom',
      description: 'Custom hardware component created in Tarboush Component Studio.',
      packageStyle: 'dip-ic',
      width: 128,
      height: 96,
      bodyColor: '#1e293b',
      pins: [
        { id: 'VCC', label: 'VCC', side: 'left', offset: 22, type: 'vcc' },
        { id: 'IN1', label: 'IN1', side: 'left', offset: 42, type: 'gpio' },
        { id: 'GND', label: 'GND', side: 'left', offset: 62, type: 'gnd' },
        { id: 'OUT', label: 'OUT', side: 'right', offset: 42, type: 'gpio' },
      ],
      datasheetUrl: '',
      specs: { Supply: '3.3V–5V' },
      behavior: 'custom-logic',
      defaultProps: { value: 1 },
      logicExpression: 'OUT = IN1',
      isCustom: true,
    };
  });

  const [fetchingDs, setFetchingDs] = useState(false);
  const [statusMsg, setStatusMsg] = useState('');

  const applyPinPreset = (count: number) => {
    const half = Math.ceil(count / 2);
    const pitch = count > 16 ? 14 : 18;
    const pins: PinDef[] = [];
    for (let i = 0; i < half; i++) {
      pins.push({
        id: i === 0 ? 'VCC' : `P${i + 1}`,
        label: i === 0 ? `${i + 1} VCC` : `${i + 1} P${i + 1}`,
        side: 'left',
        offset: 22 + i * pitch,
        type: i === 0 ? 'vcc' : 'gpio',
      });
    }
    for (let i = 0; i < count - half; i++) {
      const pinNum = count - i;
      pins.push({
        id: i === 0 ? 'GND' : `P${pinNum}`,
        label: i === 0 ? `${pinNum} GND` : `${pinNum} P${pinNum}`,
        side: 'right',
        offset: 22 + i * pitch,
        type: i === 0 ? 'gnd' : 'gpio',
      });
    }
    setDraft((d) => ({
      ...d,
      pins,
      height: Math.max(64, 22 + (half - 1) * pitch + 24),
    }));
  };

  const handleAutoFillFromInternet = async () => {
    const query = draft.partNumber || draft.name;
    if (!query.trim()) return;
    setFetchingDs(true);
    setStatusMsg('Querying online datasheet index...');
    const res = await searchDatasheetOnline(query, draft.datasheetUrl);
    setDraft((d) => ({
      ...d,
      description: res.summary.slice(0, 220),
      datasheetUrl: res.officialUrl || res.hits[0]?.url || d.datasheetUrl,
      specs: { ...d.specs, ...res.specs },
    }));
    setFetchingDs(false);
    setStatusMsg(res.fetchedOnline ? 'Auto-filled datasheet & specs from the internet!' : 'Loaded verified datasheet link & specs.');
  };

  const handleImportJson = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      try {
        const parsed = JSON.parse(String(reader.result));
        if (parsed?.kind && Array.isArray(parsed?.pins)) {
          setDraft({ ...parsed, isCustom: true });
          setStatusMsg('Loaded component JSON.');
        }
      } catch {
        setStatusMsg('Invalid component JSON file.');
      }
    };
    reader.readAsText(file);
  };

  const handleExportJson = () => {
    const blob = new Blob([JSON.stringify(draft, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${draft.kind}.json`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const isBuiltinCatalogItem = COMPONENT_CATALOG.some((c) => c.kind === draft.kind);

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div className="modal-card" style={{ maxWidth: 960 }} onClick={(e) => e.stopPropagation()}>
        <div className="modal-header">
          <div style={{ display: 'flex', alignItems: 'center', gap: 8, fontWeight: 700, fontSize: 14 }}>
            <Wrench size={16} color="#FF9852" />
            {isEditingBuiltin ? `Edit Component: ${draft.name}` : 'Component Studio — Easy Create & Edit'}
          </div>
          <div style={{ display: 'flex', gap: 6 }}>
            <label className="btn btn-sm" style={{ cursor: 'pointer' }}>
              <Upload size={12} /> Import JSON
              <input type="file" accept=".json" hidden onChange={handleImportJson} />
            </label>
            <button className="btn btn-sm" onClick={handleExportJson}>
              <Download size={12} /> Export JSON
            </button>
            <button className="btn btn-sm" onClick={onClose}>
              <X size={14} /> Close
            </button>
          </div>
        </div>

        <div className="modal-body resp-modal-split" style={{ gap: 16 }}>
          {/* Left Column: Visual & Electrical Properties */}
          <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
            <div className="resp-grid-2" style={{ gap: 8 }}>
              <div>
                <label style={{ fontSize: 11, color: 'var(--text-muted)' }}>Component Name</label>
                <input
                  className="input"
                  value={draft.name}
                  onChange={(e) => setDraft({ ...draft, name: e.target.value })}
                />
              </div>
              <div>
                <label style={{ fontSize: 11, color: 'var(--text-muted)' }}>Part Number</label>
                <input
                  className="input"
                  value={draft.partNumber}
                  onChange={(e) => setDraft({ ...draft, partNumber: e.target.value })}
                />
              </div>
            </div>

            <div className="resp-grid-3" style={{ gap: 8 }}>
              <div>
                <label style={{ fontSize: 11, color: 'var(--text-muted)' }}>Category</label>
                <select
                  className="select"
                  style={{ width: '100%' }}
                  value={draft.category}
                  onChange={(e) => setDraft({ ...draft, category: e.target.value as ComponentCategory })}
                >
                  {COMPONENT_CATEGORIES.map((c) => (
                    <option key={c} value={c}>{c}</option>
                  ))}
                </select>
              </div>
              <div>
                <label style={{ fontSize: 11, color: 'var(--text-muted)' }}>Package Style</label>
                <select
                  className="select"
                  style={{ width: '100%' }}
                  value={draft.packageStyle}
                  onChange={(e) => setDraft({ ...draft, packageStyle: e.target.value as PackageStyle })}
                >
                  {PACKAGE_OPTIONS.map((p) => (
                    <option key={p} value={p}>{p}</option>
                  ))}
                </select>
              </div>
              <div>
                <label style={{ fontSize: 11, color: 'var(--text-muted)' }}>Body Color</label>
                <input
                  type="color"
                  value={draft.bodyColor}
                  onChange={(e) => setDraft({ ...draft, bodyColor: e.target.value })}
                  style={{ width: '100%', height: 29, background: 'transparent', border: '1px solid var(--border)', borderRadius: 6 }}
                />
              </div>
            </div>

            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8 }}>
              <div>
                <label style={{ fontSize: 11, color: 'var(--text-muted)' }}>Width (px)</label>
                <input
                  type="number"
                  className="input"
                  value={draft.width}
                  onChange={(e) => setDraft({ ...draft, width: Math.max(56, Number(e.target.value) || 120) })}
                />
              </div>
              <div>
                <label style={{ fontSize: 11, color: 'var(--text-muted)' }}>Height (px)</label>
                <input
                  type="number"
                  className="input"
                  value={draft.height}
                  onChange={(e) => setDraft({ ...draft, height: Math.max(40, Number(e.target.value) || 80) })}
                />
              </div>
            </div>

            <div>
              <label style={{ fontSize: 11, color: 'var(--text-muted)' }}>Datasheet URL (or Auto-Fetch from Internet)</label>
              <div style={{ display: 'flex', gap: 6 }}>
                <input
                  className="input"
                  value={draft.datasheetUrl}
                  onChange={(e) => setDraft({ ...draft, datasheetUrl: e.target.value })}
                  placeholder="https://..."
                />
                <button className="btn btn-sm btn-primary" onClick={handleAutoFillFromInternet} disabled={fetchingDs}>
                  <Globe size={12} /> {fetchingDs ? 'Fetching...' : 'Internet Auto-Fill'}
                </button>
              </div>
              {statusMsg && <div style={{ fontSize: 11, color: 'var(--syn-ok)', marginTop: 4 }}>{statusMsg}</div>}
            </div>

            <div>
              <label style={{ fontSize: 11, color: 'var(--text-muted)' }}>Description</label>
              <textarea
                className="input"
                rows={2}
                value={draft.description}
                onChange={(e) => setDraft({ ...draft, description: e.target.value })}
              />
            </div>

            <div>
              <label style={{ fontSize: 11, color: 'var(--text-muted)' }}>Simulation Behavior Model</label>
              <select
                className="select"
                style={{ width: '100%' }}
                value={draft.behavior}
                onChange={(e) => setDraft({ ...draft, behavior: e.target.value as BehaviorModelType })}
              >
                {BEHAVIOR_OPTIONS.map((b) => (
                  <option key={b.value} value={b.value}>{b.label}</option>
                ))}
              </select>
            </div>

            {draft.behavior === 'custom-logic' && (
              <div>
                <label style={{ fontSize: 11, color: 'var(--text-muted)' }}>Boolean Logic Equation</label>
                <input
                  className="input mono"
                  value={draft.logicExpression ?? 'OUT = IN1 & !IN2'}
                  onChange={(e) => setDraft({ ...draft, logicExpression: e.target.value })}
                />
              </div>
            )}

            {draft.behavior === 'i2c-device' && (
              <div>
                <label style={{ fontSize: 11, color: 'var(--text-muted)' }}>I2C Address (Hex, e.g. 0x48)</label>
                <input
                  className="input mono"
                  value={`0x${(draft.i2cAddress ?? 0x40).toString(16)}`}
                  onChange={(e) => {
                    const parsed = parseInt(e.target.value, 16);
                    if (!Number.isNaN(parsed)) setDraft({ ...draft, i2cAddress: parsed });
                  }}
                />
              </div>
            )}
          </div>

          {/* Right Column: Live Preview + Visual Pin Designer */}
          <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
            <div style={{ fontSize: 12, fontWeight: 600 }}>Live Package Preview</div>
            <div
              style={{
                background: 'var(--code-bg)',
                border: '1px solid var(--border)',
                borderRadius: 9,
                minHeight: 150,
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                padding: 18,
                overflow: 'auto',
              }}
            >
              <div
                style={{
                  position: 'relative',
                  width: draft.width,
                  height: draft.height,
                  background: draft.bodyColor,
                  border: '2px solid #FF9852',
                  borderRadius: draft.packageStyle === 'dip-ic' ? 5 : 8,
                  display: 'flex',
                  flexDirection: 'column',
                  alignItems: 'center',
                  justifyContent: 'center',
                  textAlign: 'center',
                  padding: 8,
                }}
              >
                <div style={{ fontWeight: 700, fontSize: 11 }}>{draft.partNumber}</div>
                <div style={{ fontSize: 9, color: 'rgba(255,255,255,0.75)' }}>{draft.name.slice(0, 20)}</div>
                {draft.pins.map((p) => {
                  const style: React.CSSProperties = {
                    position: 'absolute',
                    width: 8,
                    height: 8,
                    borderRadius: '50%',
                    background: '#FF9852',
                    border: '1px solid #020617',
                  };
                  if (p.side === 'left') { style.left = -5; style.top = p.offset - 4; }
                  if (p.side === 'right') { style.right = -5; style.top = p.offset - 4; }
                  if (p.side === 'top') { style.top = -5; style.left = p.offset - 4; }
                  if (p.side === 'bottom') { style.bottom = -5; style.left = p.offset - 4; }
                  return <div key={p.id} style={style} title={p.label} />;
                })}
              </div>
            </div>

            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              <span style={{ fontSize: 12, fontWeight: 600 }}>Pins ({draft.pins.length})</span>
              <div style={{ display: 'flex', gap: 4, flexWrap: 'wrap' }}>
                {[2, 4, 8, 14, 16, 28].map((n) => (
                  <button key={n} className="btn btn-sm" onClick={() => applyPinPreset(n)}>
                    {n}-Pin
                  </button>
                ))}
                <button
                  className="btn btn-sm btn-primary"
                  onClick={() =>
                    setDraft((d) => {
                      const nextIdx = d.pins.length + 1;
                      const nextPins = [
                        ...d.pins,
                        { id: `P${nextIdx}`, label: `P${nextIdx}`, side: 'right' as PinSide, offset: 22 + (d.pins.length % 10) * 16, type: 'gpio' as PinType },
                      ];
                      return { ...d, pins: nextPins };
                    })
                  }
                >
                  <Plus size={12} /> Add Pin
                </button>
              </div>
            </div>

            <div style={{ maxHeight: 220, overflowY: 'auto', overflowX: 'auto', border: '1px solid var(--border)', borderRadius: 8, padding: 6 }}>
              {draft.pins.map((p, idx) => (
                <div
                  key={idx}
                  style={{
                    display: 'flex',
                    flexWrap: 'wrap', // wraps on a phone instead of scrolling sideways
                    gap: 4,
                    alignItems: 'center',
                    marginBottom: 8,
                    paddingBottom: 6,
                    borderBottom: '1px solid var(--border)',
                  }}
                >
                  <input
                    className="input"
                    style={{ flex: "1 1 70px", minWidth: 0 }}
                    value={p.id}
                    onChange={(e) => {
                      const pins = [...draft.pins];
                      pins[idx] = { ...p, id: e.target.value };
                      setDraft({ ...draft, pins });
                    }}
                    placeholder="ID"
                  />
                  <input
                    className="input"
                    style={{ flex: "1 1 70px", minWidth: 0 }}
                    value={p.label}
                    onChange={(e) => {
                      const pins = [...draft.pins];
                      pins[idx] = { ...p, label: e.target.value };
                      setDraft({ ...draft, pins });
                    }}
                    placeholder="Label"
                  />
                  <select
                    className="select"
                    style={{ flex: "1 1 70px", minWidth: 0 }}
                    value={p.side}
                    onChange={(e) => {
                      const pins = [...draft.pins];
                      pins[idx] = { ...p, side: e.target.value as PinSide };
                      setDraft({ ...draft, pins });
                    }}
                  >
                    <option value="left">left</option>
                    <option value="right">right</option>
                    <option value="top">top</option>
                    <option value="bottom">bottom</option>
                  </select>
                  <select
                    className="select"
                    style={{ flex: "1 1 80px", minWidth: 0 }}
                    value={p.type}
                    onChange={(e) => {
                      const pins = [...draft.pins];
                      pins[idx] = { ...p, type: e.target.value as PinType };
                      setDraft({ ...draft, pins });
                    }}
                  >
                    {PIN_TYPES.map((t) => (
                      <option key={t} value={t}>{t}</option>
                    ))}
                  </select>
                  <input
                    type="number"
                    className="input"
                    style={{ flex: "1 1 54px", minWidth: 0 }}
                    value={p.offset}
                    onChange={(e) => {
                      const pins = [...draft.pins];
                      pins[idx] = { ...p, offset: Number(e.target.value) || 0 };
                      setDraft({ ...draft, pins });
                    }}
                  />
                  <button
                    className="btn btn-sm btn-danger"
                    onClick={() => {
                      const pins = draft.pins.filter((_, i) => i !== idx);
                      setDraft({ ...draft, pins });
                    }}
                  >
                    <Trash2 size={11} />
                  </button>
                </div>
              ))}
            </div>

            <div style={{ display: 'flex', justifyContent: 'space-between', marginTop: 6 }}>
              <div>
                {isBuiltinCatalogItem && onResetBuiltin && (
                  <button
                    className="btn btn-warning"
                    onClick={() => {
                      onResetBuiltin(draft.kind);
                      onClose();
                    }}
                  >
                    <RotateCcw size={13} /> Reset to Built-in Default
                  </button>
                )}
              </div>
              <button
                className="btn btn-success"
                onClick={() => {
                  onSave({
                    ...draft,
                    isEdited: isBuiltinCatalogItem,
                    isCustom: !isBuiltinCatalogItem,
                  });
                  onClose();
                }}
              >
                <Check size={14} /> Save Component to Studio
              </button>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
