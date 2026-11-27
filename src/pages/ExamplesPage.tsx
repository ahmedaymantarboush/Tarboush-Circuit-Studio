import React, { useMemo, useState } from 'react';
import { pageTitle } from '../services/pageTitles';
import { ArrowRight, Code2, Cpu, Eye, FolderOpen, Search, X } from 'lucide-react';
import { DEMO_PROJECTS, type DemoProjectEntry } from '../services/demoProjects';
import { makeXT, type XKey } from '../services/examplesStrings';
import { DEMO_DESC_AR, DEMO_DESC_MSA } from '../services/demoDescriptions';
import { isAr } from '../services/uiLang';

interface Props {
  lang?: string;
  onOpenExample: (exampleId: string) => void;
  onOpenUserProject: () => void;
}

export const ExamplesPage: React.FC<Props> = ({ lang, onOpenExample, onOpenUserProject }) => {
  const t = makeXT(lang);
  const ar = isAr(lang);
  const descOf = (d: DemoProjectEntry) => (lang === 'MSA' ? DEMO_DESC_MSA[d.id] : ar ? DEMO_DESC_AR[d.id] : undefined) ?? d.description;
  const [search, setSearch] = useState('');
  const [cat, setCat] = useState<string>('ALL');
  const [diff, setDiff] = useState<string>('ALL');
  const [inspecting, setInspecting] = useState<DemoProjectEntry | null>(null);

  const categories: Array<[string, XKey]> = [['ALL', 'catAll'], ['ESP32 & IoT', 'catEsp'], ['Arduino AVR', 'catAvr'], ['ARM & STM32', 'catArm'], ['Raspberry Pi', 'catRpi'], ['Multi-Board', 'catMulti'], ['Pure Analog SPICE', 'catAnalog']];

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return DEMO_PROJECTS.filter((d) => {
      if (cat !== 'ALL' && d.category !== cat) return false;
      if (diff !== 'ALL' && d.difficulty !== diff) return false;
      if (!q) return true;
      return (
        d.title.toLowerCase().includes(q) ||
        d.description.toLowerCase().includes(q) ||
        descOf(d).toLowerCase().includes(q) ||
        d.boardFamily.toLowerCase().includes(q)
      );
    });
  }, [search, cat, diff, lang]);

  const inspectSampleCode = useMemo(() => {
    if (!inspecting) return '';
    const firstBoard = inspecting.project.boards[0];
    if (!firstBoard) return '// Pure Analog SPICE circuit — zero MCU firmware needed.';
    const files = inspecting.project.fileGroups[firstBoard.activeFileGroupId] ?? [];
    return files[0]?.content ?? (firstBoard.firmwareBinary ? `[HEX Binary: ${firstBoard.firmwareBinary.fileName}, ${firstBoard.firmwareBinary.totalBytes} bytes]` : '// Ready');
  }, [inspecting]);

  return (
    <div className="site-scroll-page" dir={ar ? 'rtl' : undefined}>
      <div className="site-container" style={{ padding: '28px 20px 60px' }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-end', flexWrap: 'wrap', gap: 12 }}>
          <div>
            <span className="chip">{t('exChip')}</span>
            <h1 style={{ margin: '8px 0 4px', fontSize: 28 }}>{pageTitle('examples', lang)}</h1>
            <p style={{ margin: 0, color: 'var(--text-muted)' }}>
              {t('exSub')}
            </p>
          </div>
          <button className="btn btn-success" style={{ whiteSpace: 'normal', height: 'auto', maxWidth: '100%', textAlign: 'start' }} onClick={onOpenUserProject}>
            <FolderOpen size={14} style={{ flexShrink: 0 }} /> {t('exOpenSample')}
          </button>
        </div>

        <div style={{ display: 'flex', gap: 10, marginTop: 20, flexWrap: 'wrap', alignItems: 'center' }}>
          <div style={{ position: 'relative', flex: 1, minWidth: 'min(200px, 100%)' }}>
            <Search size={14} style={{ position: 'absolute', insetInlineStart: 10, top: 9, color: 'var(--text-muted)' }} />
            <input
              className="input"
              style={{ paddingInlineStart: 30 }}
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder={t('exFilterPh')}
            />
          </div>
          <select className="select" value={diff} onChange={(e) => setDiff(e.target.value)}>
            <option value="ALL">{t('lvlAll')}</option>
            <option value="Beginner">{t('lvlBeginner')}</option>
            <option value="Intermediate">{t('lvlIntermediate')}</option>
            <option value="Pro">{t('lvlPro')}</option>
          </select>
        </div>

        <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', marginTop: 12 }}>
          {categories.map(([c, k]) => (
            <button key={c} className={`btn btn-sm ${cat === c ? 'btn-primary' : ''}`} onClick={() => setCat(c)}>
              {t(k)}
            </button>
          ))}
        </div>

        <div className="cards-grid-3" style={{ marginTop: 20 }}>
          {filtered.length === 0 && <div style={{ color: 'var(--text-muted)' }}>{t('exNone')}</div>}
          {filtered.map((d) => (
            <div key={d.id} className="showcase-card" style={{ display: 'flex', flexDirection: 'column', justifyContent: 'space-between' }}>
              <div>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 6 }}>
                  <span className="chip">{d.badge}</span>
                  <span className="chip chip-amber">{t(d.difficulty === 'Beginner' ? 'lvlBeginner' : d.difficulty === 'Intermediate' ? 'lvlIntermediate' : 'lvlPro')}</span>
                </div>
                <h3 dir="ltr" style={{ margin: '10px 0 6px', fontSize: 15, textAlign: 'start' }}>{d.title}</h3>
                <p style={{ margin: 0, fontSize: 12.5, color: 'var(--text-muted)', lineHeight: 1.5 }}>{descOf(d)}</p>
              </div>
              <div style={{ marginTop: 14, display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 6 }}>
                <span style={{ fontSize: 11, color: 'var(--text-muted)' }}>
                  {t('exCounts', d.project.boards.length, d.project.components.length)}
                </span>
                <div style={{ display: 'flex', gap: 6 }}>
                  <button className="btn btn-sm" onClick={() => setInspecting(d)}>
                    <Eye size={12} /> {t('exInspect')}
                  </button>
                  <button className="btn btn-sm btn-primary" onClick={() => onOpenExample(d.id)}>
                    {t('exSimulate')} <ArrowRight size={12} style={ar ? { transform: 'scaleX(-1)' } : undefined} />
                  </button>
                </div>
              </div>
            </div>
          ))}
        </div>
      </div>

      {/* EXAMPLE DETAIL INSPECT MODAL */}
      {inspecting && (
        <div className="modal-backdrop" onClick={() => setInspecting(null)}>
          <div className="modal-card" dir={ar ? 'rtl' : undefined} style={{ maxWidth: 720 }} onClick={(e) => e.stopPropagation()}>
            <div className="modal-header">
              <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                <Cpu size={16} color="#FF9852" />
                <b dir="ltr">{inspecting.title}</b>
                <span className="chip">{inspecting.badge}</span>
              </div>
              <button className="btn btn-sm" onClick={() => setInspecting(null)}><X size={14} /></button>
            </div>
            <div className="modal-body" style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
              <p style={{ margin: 0, fontSize: 13, color: 'var(--text-muted)' }}>{(lang === 'MSA' ? DEMO_DESC_MSA[inspecting.id] : ar ? DEMO_DESC_AR[inspecting.id] : undefined) ?? inspecting.description}</p>
              <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                <span className="chip">{t('exBoards', inspecting.project.boards.map((b) => b.boardKind).join(', ') || t('exPureAnalog'))}</span>
                <span className="chip chip-green">{t('exParts', inspecting.project.components.length, inspecting.project.components.map((c) => c.label || c.kind).join(', '))}</span>
                <span className="chip chip-amber">{t('exWires', inspecting.project.wires.length)}</span>
              </div>
              <div>
                <div style={{ fontSize: 11.5, fontWeight: 700, marginBottom: 4, display: 'flex', alignItems: 'center', gap: 6 }}>
                  <Code2 size={13} /> {t('exFirmware')}
                </div>
                <pre className="mono" dir="ltr" style={{ margin: 0, background: 'var(--code-bg)', border: '1px solid var(--border)', borderRadius: 8, padding: 10, maxHeight: 220, overflow: 'auto', fontSize: 11.5, color: '#93c5fd' }}>
                  {inspectSampleCode}
                </pre>
              </div>
              <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8 }}>
                <button className="btn btn-sm" onClick={() => setInspecting(null)}>{t('exClose')}</button>
                <button
                  className="btn btn-sm btn-primary"
                  onClick={() => {
                    const id = inspecting.id;
                    setInspecting(null);
                    onOpenExample(id);
                  }}
                >
                  {t('exOpenStudio')} <ArrowRight size={13} style={ar ? { transform: 'scaleX(-1)' } : undefined} />
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
