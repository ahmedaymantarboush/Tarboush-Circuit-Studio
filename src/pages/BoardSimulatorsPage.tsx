import React, { useMemo, useState } from 'react';
import { BookOpen, Cpu, Play, Search } from 'lucide-react';
import type { BoardDefinition } from '../types/circuit';
import { MCU_CATALOG, isEspBoard } from '../catalog/mcuCatalog';
import { makeXT } from '../services/examplesStrings';
import { isAr } from '../services/uiLang';

interface Props {
  lang?: string;
  onLaunchBoard: (board: BoardDefinition) => void;
  onOpenDatasheet: (query: string, url?: string) => void;
}

export const BoardSimulatorsPage: React.FC<Props> = ({ lang, onLaunchBoard, onOpenDatasheet }) => {
  const t = makeXT(lang);
  const ar = isAr(lang);
  const [search, setSearch] = useState('');
  const [family, setFamily] = useState('ALL');

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return MCU_CATALOG.filter((b) => {
      if (family === 'ESP' && !isEspBoard(b)) return false;
      if (family === 'AVR' && b.family !== 'avr8') return false;
      if (family === 'ARM' && b.family !== 'arm-cortex-m') return false;
      if (family === 'LINUX' && b.family !== 'arm-cortex-a') return false;
      if (!q) return true;
      return (
        b.name.toLowerCase().includes(q) ||
        b.cpu.toLowerCase().includes(q) ||
        b.familyLabel.toLowerCase().includes(q)
      );
    });
  }, [search, family]);

  return (
    <div className="site-scroll-page" dir={ar ? 'rtl' : undefined}>
      <div className="site-container" style={{ padding: '28px 20px 60px' }}>
        <span className="chip chip-amber">{t('bdChip')}</span>
        <h1 style={{ margin: '8px 0 4px', fontSize: 28 }}>{t('bdTitle', MCU_CATALOG.length)}</h1>
        <p style={{ margin: '0 0 18px', color: 'var(--text-muted)' }}>
          {t('bdSub')}
        </p>

        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', marginBottom: 18 }}>
          <div style={{ position: 'relative', flex: 1, minWidth: 'min(200px, 100%)' }}>
            <Search size={14} style={{ position: 'absolute', insetInlineStart: 10, top: 9, color: 'var(--text-muted)' }} />
            <input
              className="input"
              style={{ paddingInlineStart: 30 }}
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder={t('bdSearchPh')}
            />
          </div>
          {(['ALL', 'ESP', 'AVR', 'ARM', 'LINUX'] as const).map((f) => (
            <button key={f} className={`btn btn-sm ${family === f ? 'btn-primary' : ''}`} onClick={() => setFamily(f)}>
              {f === 'ALL' ? t('fAll') : f}
            </button>
          ))}
        </div>

        <div className="cards-grid-3">
          {filtered.map((b) => (
            <div key={b.kind} className="showcase-card" style={{ display: 'flex', flexDirection: 'column', justifyContent: 'space-between' }}>
              <div>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                  <span style={{ display: 'flex', alignItems: 'center', gap: 6, fontWeight: 700 }}>
                    <Cpu size={14} color={b.accentColor} /> <span dir="ltr">{b.name}</span>
                  </span>
                </div>
                <div style={{ fontSize: 11.5, color: 'var(--text-muted)', marginTop: 4 }}>
                  <span dir="ltr">{t('bdSpecs', b.cpu, b.clockMhz, b.flashKb, b.operatingVoltage).replace(/ · /g, ' · ')}</span>
                </div>
                <div style={{ display: 'flex', gap: 5, flexWrap: 'wrap', marginTop: 8 }}>
                  {b.supportedLanguages.map((l) => (
                    <span key={l} className={`chip ${l === 'espidf' ? 'chip-amber' : ''}`}>{l.toUpperCase()}</span>
                  ))}
                  {b.isBareMcu && <span className="chip chip-purple">{t('bdBare')}</span>}
                </div>
                {b.simNote && (
                  <div dir="ltr" lang="en" style={{ fontSize: 11.5, color: 'var(--syn-warn)', marginTop: 6 }}>{b.simNote}</div>
                )}
              </div>
              <div style={{ display: 'flex', gap: 6, marginTop: 12 }}>
                <button className="btn btn-sm btn-primary" style={{ flex: 1, justifyContent: 'center' }} onClick={() => onLaunchBoard(b)}>
                  <Play size={12} /> {t('bdLaunch')}
                </button>
                <button className="btn btn-sm" onClick={() => onOpenDatasheet(b.name, b.datasheetUrl)}>
                  <BookOpen size={12} /> {t('bdDatasheet')}
                </button>
              </div>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
};
