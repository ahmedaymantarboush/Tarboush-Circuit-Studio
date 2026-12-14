import { isAr } from '../services/uiLang';
import React, { useCallback, useEffect, useRef, useState } from 'react';
import type { SimulationEngine } from '../simulation/simulationEngine';
import type { BoardMonitor, ComponentMonitorEntry, MemoryRegion, RegisterEntry } from '../simulation/monitor';
import { hex } from '../simulation/monitor';
import { makeEB } from '../services/editorBarStrings';

type MonitorEngine = Pick<SimulationEngine, 'getBoardMonitor' | 'readBoardMemory' | 'getComponentMonitor'>;

interface Props {
  boards: Array<{ id: string; label: string }>;
  /** read the CURRENT engine each tick (the engine instance is replaced on reset) */
  getEngine: () => MonitorEngine | null;
  activeBoardId?: string;
  /** UI language code (EN or AR) */
  lang?: string;
}

type Tab = 'registers' | 'memory' | 'variables' | 'components';
type Fmt = 'hex' | 'dec' | 'bin';

interface Snapshot {
  monitor: BoardMonitor | null;
  components: ComponentMonitorEntry[];
  page: Uint8Array | null;
  /** identifies which board/region/offset `page` belongs to */
  pageKey: string;
}

const POLL_MS = 250;
const PAGE = 1024;
const ROW = 16;
const FLASH_LIKE = /flash|prog|rom/i;
const EMPTY: Snapshot = { monitor: null, components: [], page: null, pageKey: '' };

const box: React.CSSProperties = { border: '1px solid var(--border)', borderRadius: 6, background: 'var(--bg-elevated)' };
const th: React.CSSProperties = { textAlign: 'left', padding: '3px 8px', color: 'var(--text-muted)', fontWeight: 500, fontSize: 11 };
const td: React.CSSProperties = { padding: '3px 8px', fontSize: 12 };
const muted: React.CSSProperties = { color: 'var(--text-muted)' };
const changedStyle: React.CSSProperties = { color: 'var(--accent)', background: 'rgba(56,189,248,0.14)', transition: 'background 0.6s' };

const show = (v: unknown): string => (typeof v === 'object' && v !== null ? JSON.stringify(v) : String(v));

function formatValue(e: RegisterEntry, fmt: Fmt): string {
  if (fmt === 'dec') return String(e.value >>> 0);
  if (fmt === 'bin') return `0b${(e.value >>> 0).toString(2).padStart(e.bits, '0')}`;
  return hex(e.value, e.bits);
}

const KeyValues: React.FC<{ title: string; data: Record<string, unknown> }> = ({ title, data }) => {
  const keys = Object.keys(data);
  if (keys.length === 0) return null;
  return (
    <div style={{ marginTop: 6 }}>
      <div style={{ ...muted, fontSize: 11 }}>{title}</div>
      <div className="mono" style={{ display: 'grid', gridTemplateColumns: 'max-content 1fr', columnGap: 10, fontSize: 12 }}>
        {keys.map((k) => (
          <React.Fragment key={k}>
            <span style={muted}>{k}</span>
            <span>{show(data[k])}</span>
          </React.Fragment>
        ))}
      </div>
    </div>
  );
};

export const MonitorPanel: React.FC<Props> = ({ boards, getEngine, activeBoardId, lang }) => {
  const t = makeEB(lang);
  const [boardId, setBoardId] = useState(activeBoardId ?? boards[0]?.id ?? '');
  const [tab, setTab] = useState<Tab>('registers');
  const [fmt, setFmt] = useState<Fmt>('hex');
  const [regionId, setRegionId] = useState('');
  const [offset, setOffset] = useState(0);
  const [gotoText, setGotoText] = useState('');
  const [open, setOpen] = useState<Record<string, boolean>>({});
  const [varFilter, setVarFilter] = useState('');
  const [compFilter, setCompFilter] = useState('');
  const [snap, setSnap] = useState<Snapshot>(EMPTY);
  const [changed, setChanged] = useState<ReadonlySet<string>>(new Set());

  const prevValues = useRef(new Map<string, number>());
  const expiry = useRef(new Map<string, number>());

  useEffect(() => {
    if (activeBoardId) setBoardId(activeBoardId);
  }, [activeBoardId]);

  const poll = useCallback(() => {
    const engine = getEngine();
    const monitor = engine ? engine.getBoardMonitor(boardId) : null;
    const components = engine && tab === 'components' ? engine.getComponentMonitor() : [];
    let page: Uint8Array | null = null;
    let pageKey = '';
    if (engine && monitor && tab === 'memory') {
      const region = monitor.regions.find((r) => r.id === regionId) ?? monitor.regions[0];
      if (region && region.readable) {
        const len = Math.max(0, Math.min(PAGE, region.size - offset));
        page = engine.readBoardMemory(boardId, region.id, offset, len);
        pageKey = `${boardId}/${region.id}/${offset}`;
      }
    }
    // change detection lives here (not in render): remember previous values, keep a flag for ~600 ms
    const now = Date.now();
    if (monitor) {
      for (const g of monitor.groups) {
        for (const e of g.entries) {
          const key = `${boardId}/${g.id}/${e.name}`;
          const prev = prevValues.current.get(key);
          if (prev !== undefined && prev !== e.value) expiry.current.set(key, now + 600);
          prevValues.current.set(key, e.value);
        }
      }
    }
    const active = new Set<string>();
    expiry.current.forEach((until, key) => {
      if (until > now) active.add(key);
      else expiry.current.delete(key);
    });
    setChanged((old) => (old.size === 0 && active.size === 0 ? old : active));
    setSnap({ monitor, components, page, pageKey });
  }, [getEngine, boardId, tab, regionId, offset]);

  useEffect(() => {
    poll();
    const timer = setInterval(poll, POLL_MS);
    return () => {
      clearInterval(timer);
    };
  }, [poll]);

  const selectBoard = (id: string) => {
    prevValues.current.clear();
    expiry.current.clear();
    setBoardId(id);
    setRegionId('');
    setOffset(0);
    setSnap(EMPTY);
  };

  const { monitor } = snap;

  const renderRegisters = (m: BoardMonitor) => (
    <div style={{ display: 'grid', gap: 8 }}>
      <label style={{ ...muted, fontSize: 11 }}>
        {t('mpValueDisplay')}{' '}
        <select className="select" value={fmt} onChange={(e) => setFmt(e.target.value as Fmt)}>
          <option value="hex">hex</option>
          <option value="dec">dec</option>
          <option value="bin">bin</option>
        </select>
      </label>
      {m.groups.length === 0 && <div style={muted}>{t('mpNoRegs')}</div>}
      {m.groups.map((g, i) => {
        const isOpen = open[g.id] ?? i === 0;
        return (
          <div key={g.id} style={box}>
            <button className="btn btn-sm" style={{ width: '100%', textAlign: 'left' }} onClick={() => setOpen({ ...open, [g.id]: !isOpen })}>
              {isOpen ? '▾' : '▸'} {g.title} <span style={muted}>({g.entries.length})</span>
            </button>
            {isOpen && (
              <table style={{ width: '100%', borderCollapse: 'collapse' }}>
                <thead><tr><th style={th}>{t('mpName')}</th><th style={th}>{t('mpAddr')}</th><th style={th}>{t('mpValue')}</th><th style={th}>{t('mpNote')}</th></tr></thead>
                <tbody>
                  {g.entries.map((e) => {
                    const hot = changed.has(`${boardId}/${g.id}/${e.name}`);
                    return (
                      <tr key={e.name} className="reg-row" style={{ borderTop: '1px solid var(--border)' }}>
                        <td className="mono" style={td}>{e.name}</td>
                        <td className="mono" style={{ ...td, ...muted }}>{e.address !== undefined ? hex(e.address, 16) : ''}</td>
                        <td className="mono" style={{ ...td, ...(hot ? changedStyle : null) }}>{formatValue(e, fmt)}</td>
                        <td className="mono" style={{ ...td, ...muted }}>{e.note ?? ''}</td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            )}
          </div>
        );
      })}
    </div>
  );

  const goTo = (region: MemoryRegion) => {
    const addr = parseInt(gotoText.replace(/^0x/i, ''), 16);
    if (Number.isNaN(addr)) return;
    const rel = Math.max(0, Math.min(region.size - 1, addr - region.base));
    setOffset(Math.floor(rel / ROW) * ROW);
  };

  const renderMemory = (m: BoardMonitor) => {
    const region = m.regions.find((r) => r.id === regionId) ?? m.regions[0];
    if (!region) return <div style={muted}>{t('mpNoMem')}</div>;
    const flashLike = FLASH_LIKE.test(region.id);
    const usage = region.used !== undefined ? Math.min(100, (region.used / Math.max(1, region.size)) * 100) : null;
    const bytes = snap.pageKey === `${boardId}/${region.id}/${offset}` ? snap.page : null;
    const rows: number[] = [];
    if (bytes) for (let i = 0; i < bytes.length; i += ROW) rows.push(i);
    const lastPage = Math.max(0, Math.floor((region.size - 1) / PAGE) * PAGE);
    return (
      <div style={{ display: 'grid', gap: 8 }}>
        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center' }}>
          <select className="select" value={region.id} onChange={(e) => { setRegionId(e.target.value); setOffset(0); }}>
            {m.regions.map((r) => (
              <option key={r.id} value={r.id}>{r.label} - {r.size} B{r.used !== undefined ? `, ${r.used} used` : ''}</option>
            ))}
          </select>
          {region.readable && (
            <>
              <button className="btn btn-sm" disabled={offset <= 0} onClick={() => setOffset(Math.max(0, offset - PAGE))}>{t('mpPrev')}</button>
              <button className="btn btn-sm" disabled={offset >= lastPage} onClick={() => setOffset(Math.min(lastPage, offset + PAGE))}>{t('mpNext')}</button>
              <input
                className={`input mono${isAr(lang) ? ' ph-ar' : ''}`}
                style={{ width: 130 }}
                placeholder={t('mpGoTo')}
                value={gotoText}
                onChange={(e) => setGotoText(e.target.value)}
                onKeyDown={(e) => { if (e.key === 'Enter') goTo(region); }}
              />
              <button className="btn btn-sm" onClick={() => goTo(region)}>{t('mpGo')}</button>
            </>
          )}
        </div>
        {usage !== null && (
          <div title={t('mpBytes', region.used ?? 0, region.size ?? 0)}>
            <div style={{ height: 6, borderRadius: 3, background: 'var(--border)', overflow: 'hidden' }}>
              <div style={{ width: `${usage}%`, height: '100%', background: 'var(--accent)' }} />
            </div>
            <div className="mono" style={{ ...muted, fontSize: 11 }}>{t('mpBytesUsed', region.used ?? 0, region.size ?? 0)}</div>
          </div>
        )}
        {region.note && <div style={{ ...muted, fontSize: 11 }}>{region.note}</div>}
        {!region.readable ? (
          <table style={{ ...box, borderCollapse: 'collapse' }}>
            <thead><tr><th style={th}>{t('mpBase')}</th><th style={th}>{t('mpSize')}</th><th style={th}>{t('mpContents')}</th></tr></thead>
            <tbody>
              <tr className="layout-row">
                <td className="mono" style={td}>{hex(region.base, 32)}</td>
                <td className="mono" style={td}>{region.size} B</td>
                <td style={{ ...td, ...muted }}>{t('mpLayoutOnly')}</td>
              </tr>
            </tbody>
          </table>
        ) : (
          <div className="mono" style={{ ...box, padding: 6, fontSize: 12, overflowX: 'auto' }}>
            {rows.length === 0 && <span style={muted}>{t('mpReading')}</span>}
            {rows.map((r) => {
              const slice = Array.from(bytes!.subarray(r, r + ROW));
              const addr = region.base + offset + r;
              return (
                <div key={r} className="hex-row" style={{ whiteSpace: 'pre', display: 'flex', gap: 12 }}>
                  <span className="hex-addr" style={{ color: 'var(--accent)' }}>{addr.toString(16).toUpperCase().padStart(8, '0')}</span>
                  <span className="hex-bytes" style={{ minWidth: ROW * 3 - 1 }}>
                    {slice.map((b, i) => {
                      const beyond = flashLike && region.used !== undefined && offset + r + i >= region.used;
                      return (
                        <React.Fragment key={i}>
                          {i > 0 ? ' ' : ''}
                          <span style={beyond ? { opacity: 0.35 } : undefined}>{b.toString(16).toUpperCase().padStart(2, '0')}</span>
                        </React.Fragment>
                      );
                    })}
                  </span>
                  <span className="hex-ascii" style={muted}>{slice.map((b) => (b >= 0x20 && b < 0x7f ? String.fromCharCode(b) : '.')).join('')}</span>
                </div>
              );
            })}
          </div>
        )}
      </div>
    );
  };

  const renderVariables = (m: BoardMonitor) => {
    const q = varFilter.trim().toLowerCase();
    const vars = m.variables.filter((v) => !q || `${v.scope} ${v.name} ${v.value}`.toLowerCase().includes(q));
    return (
      <div style={{ display: 'grid', gap: 8 }}>
        <input className="input" placeholder={t('mpFilterVars')} value={varFilter} onChange={(e) => setVarFilter(e.target.value)} />
        {vars.length === 0 ? (
          <div style={muted}>{t('mpNoVars')}</div>
        ) : (
          <table style={{ ...box, borderCollapse: 'collapse', width: '100%' }}>
            <thead><tr><th style={th}>{t('mpScope')}</th><th style={th}>{t('mpName')}</th><th style={th}>{t('mpValue')}</th></tr></thead>
            <tbody>
              {vars.map((v, i) => (
                <tr key={`${v.scope}/${v.name}/${i}`} className="var-row" style={{ borderTop: '1px solid var(--border)' }}>
                  <td className="mono" style={{ ...td, ...muted }}>{v.scope}</td>
                  <td className="mono" style={td}>{v.name}</td>
                  <td className="mono" style={td}>{v.value}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
        <div style={{ ...muted, fontSize: 11 }}>{t('mpTasks')}</div>
        {m.tasks.length === 0 ? (
          <div style={muted}>{t('mpNoTasks')}</div>
        ) : (
          <ul className="task-list" style={{ margin: 0, paddingLeft: 0, listStyle: 'none', display: 'grid', gap: 4 }}>
            {m.tasks.map((t, i) => (
              <li key={`${t.name}/${i}`} className="mono" style={{ fontSize: 12 }}>{t.name} <span className="chip">{t.state}</span></li>
            ))}
          </ul>
        )}
      </div>
    );
  };

  const renderComponents = () => {
    const q = compFilter.trim().toLowerCase();
    const list = snap.components.filter((c) => !q || `${c.label} ${c.kind}`.toLowerCase().includes(q));
    return (
      <div style={{ display: 'grid', gap: 8 }}>
        <input className="input" placeholder={t('mpFilterComps')} value={compFilter} onChange={(e) => setCompFilter(e.target.value)} />
        {list.length === 0 && <div style={muted}>{t('mpNoComps')}</div>}
        {list.map((c) => (
          <div key={c.id} className="component-card" style={{ ...box, padding: 8 }}>
            <div style={{ display: 'flex', gap: 8, alignItems: 'baseline', flexWrap: 'wrap' }}>
              <strong>{c.label}</strong>
              <span style={muted}>{c.name} ({c.partNumber})</span>
              {c.i2cAddress !== undefined && <span className="chip mono">I2C {hex(c.i2cAddress)}</span>}
            </div>
            <KeyValues title={t('mpState')} data={c.state} />
            <KeyValues title={t('mpProps')} data={c.props} />
            <table style={{ borderCollapse: 'collapse', marginTop: 6 }}>
              <thead><tr><th style={th}>{t('mpPin')}</th><th style={th}>{t('mpType')}</th><th style={th}>{t('mpVoltage')}</th><th style={th}>{t('mpWired')}</th></tr></thead>
              <tbody>
                {c.pins.map((p) => (
                  <tr key={p.id} style={{ borderTop: '1px solid var(--border)' }}>
                    <td className="mono" style={td}>{p.label}</td>
                    <td style={{ ...td, ...muted }}>{p.type}</td>
                    <td className="mono" style={td}>{p.voltage.toFixed(2)} V</td>
                    <td style={td}>
                      <span title={p.wired ? t('mpWiredTip') : t('mpNotConn')} style={{ display: 'inline-block', width: 8, height: 8, borderRadius: '50%', background: p.wired ? '#22c55e' : 'var(--border)' }} />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ))}
      </div>
    );
  };

  const tabs: Array<[Tab, string]> = [['registers', t('mpTabRegs')], ['memory', t('mpTabMem')], ['variables', t('mpTabVars')], ['components', t('mpTabComps')]];

  return (
    <div className="monitor-panel" style={{ display: 'grid', gap: 8, padding: 8, fontSize: 12 }}>
      {boards.length > 1 && (
        <select className="select" aria-label={t('mpBoard')} value={boardId} onChange={(e) => selectBoard(e.target.value)}>
          {boards.map((b) => <option key={b.id} value={b.id}>{b.label}</option>)}
        </select>
      )}
      {monitor ? (
        <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap', alignItems: 'center' }}>
          <strong>{monitor.engine}</strong>
          {monitor.level === 'emulated' ? (
            <span className="chip chip-green" title={t('mpEmulatedTip')}>{t('mpEmulated')}</span>
          ) : monitor.level === 'experimental' ? (
            <span className="chip chip-red" title={t('mpExpTip')}>{t('mpExp')}</span>
          ) : (
            <span className="chip chip-amber" title={t('mpInterpTip')}>{t('mpInterp')}</span>
          )}
          {monitor.summary.map(([k, v]) => (
            <span key={k} className="mono"><span style={muted}>{k}</span> {v}</span>
          ))}
        </div>
      ) : (
        <div style={muted}>{t('mpNoFw')}</div>
      )}
      <div className="tab-strip">
        {tabs.map(([id, label]) => (
          <button key={id} className={`tab-btn${tab === id ? ' active' : ''}`} onClick={() => setTab(id)}>{label}</button>
        ))}
      </div>
      {tab === 'components' && renderComponents()}
      {monitor && tab === 'registers' && renderRegisters(monitor)}
      {monitor && tab === 'memory' && renderMemory(monitor)}
      {monitor && tab === 'variables' && renderVariables(monitor)}
    </div>
  );
};
