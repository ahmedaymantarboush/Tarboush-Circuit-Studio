import React, { useMemo, useState } from 'react';
import { BookOpen, Cpu, Edit3, Plus, Search, X } from 'lucide-react';
import type { BoardDefinition, ComponentDefinition } from '../types/circuit';
import { COMPONENT_CATEGORIES } from '../catalog/componentCatalog';
import { AccuracyBadge } from './AccuracyBadge';
import { makePK } from '../services/modalStrings';
import { MCU_CATALOG, isEspBoard } from '../catalog/mcuCatalog';

interface Props {
  components: ComponentDefinition[];
  onAddComponent: (def: ComponentDefinition) => void;
  onAddBoard: (def: BoardDefinition) => void;
  onEditComponent: (def: ComponentDefinition) => void;
  onCreateNewComponent: () => void;
  onOpenDatasheet: (query: string, url?: string) => void;
  onClose: () => void;
  lang?: string;
}

const SYNONYMS: Record<string, string[]> = {
  screen: ['lcd', 'oled', 'tft', 'epaper', 'display'],
  display: ['lcd', 'oled', 'tft', '7-segment', 'matrix'],
  distance: ['hcsr04', 'ultrasonic', 'vl53l0x', 'tof'],
  temp: ['dht22', 'dht11', 'ds18b20', 'bme280', 'lm35', 'tmp36', 'thermistor'],
  nfc: ['pn532', 'mfrc522', 'rfid'],
  wifi: ['esp32', 'esp8266', 'pico-w'],
  motor: ['servo', 'stepper', 'dc-motor', 'l298n', 'l293d', 'a4988'],
};

export const ComponentPickerModal: React.FC<Props> = ({
  lang,
  components,
  onAddComponent,
  onAddBoard,
  onEditComponent,
  onCreateNewComponent,
  onOpenDatasheet,
  onClose,
}) => {
  const [tab, setTab] = useState<'parts' | 'boards'>('parts');
  const [query, setQuery] = useState('');
  const [category, setCategory] = useState<string>('ALL');

  const matchesQuery = (text: string) => {
    const q = query.trim().toLowerCase();
    if (!q) return true;
    const t = text.toLowerCase();
    if (t.includes(q)) return true;
    for (const [key, syns] of Object.entries(SYNONYMS)) {
      if (q.includes(key) && syns.some((s) => t.includes(s))) return true;
    }
    return false;
  };

  const filteredParts = useMemo(
    () =>
      components.filter(
        (c) =>
          (category === 'ALL' || c.category === category) &&
          matchesQuery(`${c.name} ${c.partNumber} ${c.description} ${c.kind}`)
      ),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [components, category, query]
  );

  const filteredBoards = useMemo(
    () =>
      MCU_CATALOG.filter((b) =>
        matchesQuery(`${b.name} ${b.shortName} ${b.cpu} ${b.familyLabel} ${b.kind}`)
      ),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [query]
  );

  const pk = makePK(lang);
  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div className="modal-card" style={{ maxWidth: 980 }} onClick={(e) => e.stopPropagation()}>
        <div className="modal-header">
          <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
            <Cpu size={17} color="#FF9852" />
            <span style={{ fontWeight: 700, fontSize: 14 }}>
              {pk('pkTitle', components.length, MCU_CATALOG.length)}
            </span>
          </div>
          <div style={{ display: 'flex', gap: 6 }}>
            <button className="btn btn-sm btn-primary" onClick={() => { onClose(); onCreateNewComponent(); }}>
              <Plus size={12} /> {pk('pkCreateCustom')}
            </button>
            <button className="btn btn-sm" onClick={onClose}>
              <X size={14} /> {pk('pkClose')}
            </button>
          </div>
        </div>

        <div className="modal-body" style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
          <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
            <button className={`btn ${tab === 'parts' ? 'btn-primary' : ''}`} onClick={() => setTab('parts')}>
              {pk('pkTabParts', filteredParts.length)}
            </button>
            <button className={`btn ${tab === 'boards' ? 'btn-primary' : ''}`} onClick={() => setTab('boards')}>
              {pk('pkTabBoards', filteredBoards.length)}
            </button>
            <div style={{ position: 'relative', flex: 1, minWidth: 'min(200px, 100%)' }}>
              <Search size={13} style={{ position: 'absolute', left: 9, top: 8, color: 'var(--text-muted)' }} />
              <input
                className="input"
                style={{ paddingLeft: 28 }}
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder={pk('pkSearch')}
                autoFocus
              />
            </div>
            {tab === 'parts' && (
              <select className="select" value={category} onChange={(e) => setCategory(e.target.value)}>
                <option value="ALL">{pk('pkAllCategories')}</option>
                {COMPONENT_CATEGORIES.map((c) => (
                  <option key={c} value={c}>{pk.category(c)}</option>
                ))}
              </select>
            )}
          </div>

          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(220px, 1fr))', gap: 10 }}>
            {tab === 'parts'
              ? filteredParts.map((comp) => (
                  <div
                    key={comp.kind}
                    style={{
                      background: 'var(--bg-elevated)',
                      border: '1px solid var(--border)',
                      borderRadius: 9,
                      padding: 10,
                      display: 'flex',
                      flexDirection: 'column',
                      justifyContent: 'space-between',
                      gap: 8,
                    }}
                  >
                    <div>
                      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 6 }}>
                        <span
                          style={{
                            width: 14,
                            height: 14,
                            borderRadius: 4,
                            background: comp.bodyColor,
                            border: '1px solid rgba(255,255,255,0.25)',
                            flexShrink: 0,
                          }}
                        />
                        <span style={{ fontWeight: 700, fontSize: 12.2, flex: 1 }}>{comp.name}</span>
                      </div>
                      <div style={{ fontSize: 11, color: 'var(--text-muted)', marginTop: 3 }}>
                        {pk('pkPartLine', comp.partNumber, comp.pins.length)}
                      </div>
                      <div style={{ fontSize: 11, color: 'var(--syn-text)', marginTop: 4, lineHeight: 1.35 }}>
                        {comp.description.slice(0, 88)}
                      </div>
                      <div style={{ marginTop: 4 }}><AccuracyBadge kind={comp.kind} lang={lang} /></div>
                    </div>
                    <div style={{ display: 'flex', gap: 4 }}>
                      <button
                        className="btn btn-sm btn-primary"
                        style={{ flex: 1, justifyContent: 'center' }}
                        onClick={() => {
                          onAddComponent(comp);
                          onClose();
                        }}
                      >
                        <Plus size={12} /> {pk('pkAdd')}
                      </button>
                      <button className="btn btn-sm" onClick={() => { onClose(); onEditComponent(comp); }} title={pk('pkEditPart')}>
                        <Edit3 size={11} />
                      </button>
                      <button
                        className="btn btn-sm"
                        onClick={() => onOpenDatasheet(comp.partNumber || comp.name, comp.datasheetUrl)}
                        title={pk('pkDatasheet')}
                      >
                        <BookOpen size={11} />
                      </button>
                    </div>
                  </div>
                ))
              : filteredBoards.map((b) => (
                  <div
                    key={b.kind}
                    style={{
                      background: 'var(--bg-elevated)',
                      border: '1px solid var(--border)',
                      borderRadius: 9,
                      padding: 10,
                      display: 'flex',
                      flexDirection: 'column',
                      justifyContent: 'space-between',
                      gap: 8,
                    }}
                  >
                    <div>
                      <div style={{ fontWeight: 700, fontSize: 12.5 }}>{b.name}</div>
                      <div style={{ fontSize: 11, color: 'var(--text-muted)', marginTop: 2 }}>
                        {b.familyLabel} · {b.clockMhz}MHz · {b.operatingVoltage}V
                      </div>
                      <div style={{ display: 'flex', gap: 4, flexWrap: 'wrap', marginTop: 6 }}>
                        {b.supportedLanguages.map((l) => (
                          <span key={l} className={`chip ${l === 'espidf' && isEspBoard(b) ? 'chip-amber' : ''}`}>
                            {l.toUpperCase()}
                          </span>
                        ))}
                      </div>
                      {b.simNote && (
                        <div dir="ltr" lang="en" style={{ fontSize: 11, color: 'var(--syn-warn)', marginTop: 6 }}>{b.simNote}</div>
                      )}
                    </div>
                    <div style={{ display: 'flex', gap: 4 }}>
                      <button
                        className="btn btn-sm btn-primary"
                        style={{ flex: 1, justifyContent: 'center' }}
                        onClick={() => {
                          onAddBoard(b);
                          onClose();
                        }}
                      >
                        <Plus size={12} /> {pk('pkAddBoard')}
                      </button>
                      <button
                        className="btn btn-sm"
                        onClick={() => onOpenDatasheet(b.name, b.datasheetUrl)}
                        title={pk('pkDatasheet')}
                      >
                        <BookOpen size={11} />
                      </button>
                    </div>
                  </div>
                ))}
          </div>
        </div>
      </div>
    </div>
  );
};
