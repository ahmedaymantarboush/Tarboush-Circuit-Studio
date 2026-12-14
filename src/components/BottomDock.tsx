import { isAr } from '../services/uiLang';
import React, { useMemo, useState } from 'react';
import {
  Activity,
  BatteryCharging,
  Bot,
  CheckCircle2,
  Cpu,
  Download,
  Grid,
  Hammer,
  LineChart,
  Pause,
  Play,
  Send,
  ShieldAlert,
  Sparkles,
  Terminal,
  Trash2,
} from 'lucide-react';
import type {
  BoardDefinition,
  CircuitTelemetry,
  CpuDebugSnapshot,
  ProtocolEvent,
  TcsBoard,
} from '../types/circuit';
import type { LogicSample, ScopeSample } from '../simulation/simulationEngine';
import { snapshotText } from '../simulation/esp32sim/snapshotText';
import { makeEB } from '../services/editorBarStrings';

export type DockTab =
  | 'monitor'
  | 'build'
  | 'serial'
  | 'plotter'
  | 'scope'
  | 'logic'
  | 'faults'
  | 'cpu'
  | 'pinout'
  | 'aitutor';

interface Props {
  activeTab: DockTab;
  onChangeTab: (tab: DockTab) => void;
  activeBoard: TcsBoard | undefined;
  activeBoardDef: BoardDefinition | undefined;
  buildLogs: string[];
  onRunCompile: () => void;
  serialLog: string;
  onClearSerial: () => void;
  onSendSerial: (text: string) => void;
  onUpdateBaud?: (baud: number) => void;
  scopeSamples: ScopeSample[];
  logicSamples: LogicSample[];
  protocolEvents: ProtocolEvent[];
  telemetry: CircuitTelemetry;
  cpuSnapshots: CpuDebugSnapshot[];
  onOpenFullAi?: () => void;
  /** The real AI agent (Gemini) — same chat as the AI modal. */
  aiPanel?: React.ReactNode;
  /** Full device monitor (registers, memories, variables, components). */
  monitorPanel?: React.ReactNode;
  /** UI language code (EN or AR); only the tab names are translated so far. */
  lang?: string;
}

export const BottomDock: React.FC<Props> = ({
  lang,
  activeTab,
  onChangeTab,
  activeBoard,
  activeBoardDef,
  buildLogs,
  onRunCompile,
  serialLog,
  onClearSerial,
  onSendSerial,
  onUpdateBaud,
  scopeSamples,
  logicSamples,
  protocolEvents,
  telemetry,
  cpuSnapshots,
  onOpenFullAi,
  aiPanel,
  monitorPanel,
}) => {
  const [txInput, setTxInput] = useState('');
  const [lineEnding, setLineEnding] = useState<'\\n' | '\\r\\n'>('\\n');
  const [showTimestamps, setShowTimestamps] = useState(false);
  const [scopeScaleV, setScopeScaleV] = useState(5.5);
  const [scopeTrigger, setScopeTrigger] = useState<'Auto' | 'Normal' | 'Single'>('Auto');
  const [scopeEdge, setScopeEdge] = useState<'Rising' | 'Falling'>('Rising');
  const [scopeHold, setScopeHold] = useState(false);

  const criticalCount = telemetry.faults.filter((f) => f.severity === 'critical').length;
  const warnCount = telemetry.faults.filter((f) => f.severity === 'warning').length;
  const chColors = ['var(--ch-1)', 'var(--ch-2)', 'var(--ch-3)', 'var(--ch-4)'];

  const currentMa = Math.max(1, telemetry.totalCurrentMa);
  const formatHours = (mah: number) => {
    const hrs = mah / currentMa;
    if (hrs >= 48) return t('bdDays', (hrs / 24).toFixed(1));
    return t('bdHrs', hrs.toFixed(1));
  };

  const plotterSeries = useMemo(() => {
    const vals: number[] = [];
    for (const line of serialLog.split(/\r?\n/)) {
      const m = /(-?\d+(?:\.\d+)?)\s*$/.exec(line.trim());
      if (m) vals.push(parseFloat(m[1]));
    }
    return vals.slice(-60);
  }, [serialLog]);

  const formattedSerial = useMemo(() => {
    if (!serialLog) return '';
    if (!showTimestamps) return serialLog;
    return serialLog
      .split('\n')
      .map((line, idx) => (line ? `[+${(idx * 100).toString().padStart(5, '0')}ms] ${line}` : ''))
      .join('\n');
  }, [serialLog, showTimestamps]);

  const t = makeEB(lang);
  return (
    <div className="bottom-dock">
      <div className="panel-header" style={{ padding: '4px 10px' }}>
        <div className="tab-strip">
          <button className={`tab-btn ${activeTab === 'build' ? 'active' : ''}`} onClick={() => onChangeTab('build')}>
            <Hammer size={12} /> {t('dkBuild')}
          </button>
          <button className={`tab-btn ${activeTab === 'serial' ? 'active' : ''}`} onClick={() => onChangeTab('serial')}>
            <Terminal size={12} /> {t('dkSerial')}
          </button>
          <button className={`tab-btn ${activeTab === 'plotter' ? 'active' : ''}`} onClick={() => onChangeTab('plotter')}>
            <LineChart size={12} /> {t('dkPlotter')}
          </button>
          <button className={`tab-btn ${activeTab === 'scope' ? 'active' : ''}`} onClick={() => onChangeTab('scope')}>
            <Activity size={12} /> {t('dkScope')}
          </button>
          <button className={`tab-btn ${activeTab === 'logic' ? 'active' : ''}`} onClick={() => onChangeTab('logic')}>
            <Activity size={12} /> {t('dkLogic', protocolEvents.length)}
          </button>
          <button className={`tab-btn ${activeTab === 'faults' ? 'active' : ''}`} onClick={() => onChangeTab('faults')}>
            <ShieldAlert size={12} color={criticalCount > 0 ? '#ef4444' : warnCount > 0 ? '#f59e0b' : '#22c55e'} />
            {t('dkFaults', telemetry.faults.length)}
          </button>
          <button className={`tab-btn ${activeTab === 'cpu' ? 'active' : ''}`} onClick={() => onChangeTab('cpu')}>
            <Cpu size={12} /> {t('dkCpu')}
          </button>
          <button className={`tab-btn ${activeTab === 'monitor' ? 'active' : ''}`} onClick={() => onChangeTab('monitor')}>
            <Cpu size={12} /> {t('dkMonitor')}
          </button>
          <button className={`tab-btn ${activeTab === 'pinout' ? 'active' : ''}`} onClick={() => onChangeTab('pinout')}>
            <Grid size={12} /> {t('dkPinout')}
          </button>
          <button className={`tab-btn ${activeTab === 'aitutor' ? 'active' : ''}`} onClick={() => onChangeTab('aitutor')}>
            <Bot size={12} color="#fbbf24" /> {t('dkAi')}
          </button>
        </div>

        <div style={{ display: 'flex', alignItems: 'center', gap: 10, fontSize: 11, color: 'var(--text-muted)', flexShrink: 0 }}>
          <span>I: <b style={{ color: 'var(--accent-text)' }}>{telemetry.totalCurrentMa} mA</b></span>
          <span>P: <b style={{ color: 'var(--chip-green-fg)' }}>{telemetry.totalPowerMw} mW</b></span>
        </div>
      </div>

      <div style={{ flex: 1, minHeight: 0, overflow: 'hidden', display: 'flex', flexDirection: 'column', padding: 8 }}>
        {activeTab === 'build' && (
          <div style={{ display: 'flex', flexDirection: 'column', height: '100%', gap: 6 }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', fontSize: 11 }}>
              <span style={{ color: 'var(--text-muted)' }}>
                {t('bdToolchain')} <b>{activeBoardDef?.shortName ?? t('bdWorkspace')}</b>
                {activeBoardDef?.unresolved ? '' : ` (${activeBoard?.languageMode.toUpperCase() ?? 'SPICE'})`}
              </span>
              <button className="btn btn-sm btn-primary" onClick={onRunCompile}>
                <CheckCircle2 size={11} /> {t('bdRecompile')}
              </button>
            </div>
            <pre
              className="mono"
              style={{
                flex: 1,
                margin: 0,
                background: 'var(--code-bg)',
                border: '1px solid var(--border)',
                borderRadius: 6,
                padding: 8,
                overflowY: 'auto',
                fontSize: 11.5,
                color: 'var(--syn-string)',
                whiteSpace: 'pre-wrap',
              }}
            >
              {buildLogs.length > 0
                ? buildLogs.join('\n')
                : t('bdReady', activeBoardDef?.name ?? t('bdSelectedBoard'))}
            </pre>
          </div>
        )}

        {activeTab === 'serial' && (
          <div style={{ display: 'flex', flexDirection: 'column', height: '100%', gap: 6 }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', fontSize: 11, flexWrap: 'wrap', gap: 6 }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                <span style={{ color: 'var(--text-muted)' }}>
                  UART — <b>{activeBoard?.id ?? t('sbNoBoard')}</b>
                </span>
                <select
                  className="select"
                  style={{ padding: '2px 6px', fontSize: 11 }}
                  value={activeBoard?.serialBaudRate || 115200}
                  onChange={(e) => onUpdateBaud?.(Number(e.target.value))}
                >
                  {[9600, 38400, 57600, 115200, 921600].map((b) => (
                    <option key={b} value={b}>{t('sbBaud', b)}</option>
                  ))}
                </select>
                <label style={{ display: 'inline-flex', alignItems: 'center', gap: 4, cursor: 'pointer', color: 'var(--text-muted)' }}>
                  <input type="checkbox" checked={showTimestamps} onChange={(e) => setShowTimestamps(e.target.checked)} />
                  {t('sbTime')}
                </label>
              </div>
              <div style={{ display: 'flex', gap: 6 }}>
                <select
                  className="select"
                  style={{ padding: '2px 6px', fontSize: 11 }}
                  value={lineEnding}
                  onChange={(e) => setLineEnding(e.target.value as '\\n' | '\\r\\n')}
                >
                  <option value="\\n">{t('sbLf')}</option>
                  <option value="\\r\\n">{t('sbBoth')}</option>
                </select>
                <button
                  className="btn btn-sm"
                  onClick={() => {
                    const blob = new Blob([formattedSerial || ''], { type: 'text/plain' });
                    const url = URL.createObjectURL(blob);
                    const a = document.createElement('a');
                    a.href = url;
                    a.download = `${activeBoard?.id ?? 'serial'}.log`;
                    a.click();
                    URL.revokeObjectURL(url);
                  }}
                >
                  <Download size={11} /> {t('sbLog')}
                </button>
                <button className="btn btn-sm" onClick={onClearSerial}>
                  <Trash2 size={11} /> {t('sbClear')}
                </button>
              </div>
            </div>
            <pre
              className="mono"
              style={{
                flex: 1,
                margin: 0,
                background: 'var(--code-bg)',
                border: '1px solid var(--border)',
                borderRadius: 6,
                padding: 8,
                overflowY: 'auto',
                fontSize: 11.5,
                color: 'var(--syn-text)',
                whiteSpace: 'pre-wrap',
              }}
            >
              {formattedSerial || t('sbEmpty')}
            </pre>
            <form
              onSubmit={(e) => {
                e.preventDefault();
                if (!txInput.trim()) return;
                onSendSerial(txInput + (lineEnding === '\\r\\n' ? '\r\n' : '\n'));
                setTxInput('');
              }}
              style={{ display: 'flex', gap: 6 }}
            >
              {/* .mono sets direction ltr, so an Arabic prompt would sit stranded at the left edge; .mono.ph-ar puts it on
                  the reading edge. Same rule the IoT gateway field uses. */}
              <input
                className={`input mono${isAr(lang) ? ' ph-ar' : ''}`}
                value={txInput}
                onChange={(e) => setTxInput(e.target.value)}
                placeholder={t('sbPh')}
              />
              <button type="submit" className="btn btn-sm btn-primary">
                <Send size={12} /> {t('sbSend')}
              </button>
            </form>
          </div>
        )}

        {activeTab === 'plotter' && (
          <div style={{ display: 'flex', flexDirection: 'column', height: '100%', gap: 6 }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 11, color: 'var(--text-muted)' }}>
              <span>{t('bdPlotHead', plotterSeries.length)}</span>
              <span>{t('bdLatest')} <b style={{ color: 'var(--accent-text)' }}>{plotterSeries.length > 0 ? plotterSeries[plotterSeries.length - 1] : '—'}</b></span>
            </div>
            <div style={{ flex: 1, background: 'var(--code-bg)', border: '1px solid var(--border)', borderRadius: 7, overflow: 'hidden' }}>
              {plotterSeries.length < 2 ? (
                <div style={{ padding: 16, fontSize: 12, color: 'var(--text-faint)' }}>
                  {t('bdPlotEmpty')}
                </div>
              ) : (
                <svg width="100%" height="100%" viewBox="0 0 800 130" preserveAspectRatio="none">
                  {(() => {
                    const min = Math.min(...plotterSeries);
                    const max = Math.max(...plotterSeries);
                    const span = Math.max(1e-6, max - min);
                    const pts = plotterSeries
                      .map((v, i) => {
                        const x = (i / Math.max(1, plotterSeries.length - 1)) * 780 + 10;
                        const y = 118 - ((v - min) / span) * 106;
                        return `${x.toFixed(1)},${y.toFixed(1)}`;
                      })
                      .join(' ');
                    return <polyline fill="none" stroke="#38bdf8" strokeWidth={2.5} points={pts} />;
                  })()}
                </svg>
              )}
            </div>
          </div>
        )}

        {activeTab === 'scope' && (
          <div className="resp-scope-layout">
            <div style={{ flex: 1, background: 'var(--code-bg)', border: '1px solid var(--border)', borderRadius: 7, position: 'relative', overflow: 'hidden' }}>
              <svg width="100%" height="100%" viewBox="0 0 800 150" preserveAspectRatio="none">
                {[30, 60, 90, 120].map((y) => (
                  <line key={y} x1={0} y1={y} x2={800} y2={y} stroke="rgba(148,163,184,0.12)" strokeDasharray="4 4" />
                ))}
                {[0, 1, 2, 3].map((chIdx) => {
                  if (scopeSamples.length < 2) return null;
                  const pts = scopeSamples
                    .map((s, i) => {
                      const x = (i / Math.max(1, scopeSamples.length - 1)) * 800;
                      const v = s.channels[chIdx] ?? 0;
                      const y = 142 - Math.min(1, Math.max(0, v / scopeScaleV)) * 130;
                      return `${x.toFixed(1)},${y.toFixed(1)}`;
                    })
                    .join(' ');
                  return <polyline key={chIdx} fill="none" stroke={chColors[chIdx]} strokeWidth={2} points={pts} />;
                })}
              </svg>
            </div>
            <div className="scope-readout-col">
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                <b>{t('bdReadout')}</b>
                <button className={`btn btn-sm ${scopeHold ? 'btn-warning' : ''}`} onClick={() => setScopeHold((h) => !h)}>
                  {scopeHold ? <Play size={10} /> : <Pause size={10} />} {scopeHold ? t('bdResume') : t('bdHold')}
                </button>
              </div>
              {[0, 1, 2, 3].map((ch) => {
                const latest = scopeSamples[scopeSamples.length - 1]?.channels[ch] ?? 0;
                return (
                  <div key={ch} style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                    <span style={{ color: chColors[ch], fontWeight: 600 }}>CH{ch + 1}</span>
                    <span className="mono">{latest.toFixed(2)} V</span>
                  </div>
                );
              })}
              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 4, marginTop: 2 }}>
                <select className="select" style={{ fontSize: 11 }} value={scopeTrigger} onChange={(e) => setScopeTrigger(e.target.value as any)}>
                  <option value="Auto">{t('bdTrigAuto')}</option>
                  <option value="Normal">{t('bdTrigNorm')}</option>
                  <option value="Single">{t('bdTrigSingle')}</option>
                </select>
                <select className="select" style={{ fontSize: 11 }} value={scopeEdge} onChange={(e) => setScopeEdge(e.target.value as any)}>
                  <option value="Rising">{t('bdRising')}</option>
                  <option value="Falling">{t('bdFalling')}</option>
                </select>
              </div>
              <select className="select" style={{ width: '100%', fontSize: 11 }} value={scopeScaleV} onChange={(e) => setScopeScaleV(Number(e.target.value))}>
                <option value={3.6}>{t('bdScale36')}</option>
                <option value={5.5}>{t('bdScale55')}</option>
                <option value={12}>{t('bdScale12')}</option>
              </select>
            </div>
          </div>
        )}

        {activeTab === 'logic' && (
          <div className="resp-modal-split" style={{ height: '100%' }}>
            <div style={{ background: 'var(--code-bg)', border: '1px solid var(--border)', borderRadius: 7, padding: 6, overflow: 'hidden' }}>
              <svg width="100%" height="100%" viewBox="0 0 600 144" preserveAspectRatio="none">
                {Array.from({ length: 8 }).map((_, bit) => {
                  const baseY = 16 + bit * 17;
                  let d = '';
                  logicSamples.forEach((s, idx) => {
                    const x = (idx / Math.max(1, logicSamples.length - 1)) * 560 + 36;
                    const hi = (s.bits & (1 << bit)) !== 0;
                    const y = hi ? baseY - 9 : baseY;
                    d += idx === 0 ? `M ${x} ${y}` : ` H ${x} V ${y}`;
                  });
                  return (
                    <g key={bit}>
                      <text x={4} y={baseY - 2} fill="#94a3b8" fontSize="9" fontFamily="monospace">
                        D{bit}
                      </text>
                      {d && <path d={d} fill="none" stroke={bit % 2 === 0 ? '#22c55e' : '#38bdf8'} strokeWidth={1.6} />}
                    </g>
                  );
                })}
              </svg>
            </div>
            <div style={{ background: 'var(--code-bg)', border: '1px solid var(--border)', borderRadius: 7, padding: 6, overflowY: 'auto' }}>
              <div style={{ fontSize: 11, fontWeight: 700, marginBottom: 4, color: 'var(--text-muted)' }}>
                {t('bdBusHead')}
              </div>
              {protocolEvents.length === 0 && (
                <div style={{ fontSize: 11, color: 'var(--text-faint)' }}>{t('bdBusEmpty')}</div>
              )}
              {protocolEvents.map((ev) => (
                <div key={ev.id} style={{ fontSize: 11, padding: '3px 0', borderBottom: '1px solid rgba(255,255,255,0.05)' }}>
                  <span className="chip" style={{ marginRight: 6 }}>{ev.bus}</span>
                  <b>{ev.summary}</b> <span style={{ color: 'var(--text-faint)' }}>({ev.timeMs}ms)</span>
                  {ev.detail ? <div data-testid="protocol-event-detail" style={{ color: 'var(--text-muted)', marginTop: 2, wordBreak: 'break-word' }}>{ev.detail}</div> : null}
                </div>
              ))}
            </div>
          </div>
        )}

        {activeTab === 'faults' && (
          <div className="resp-modal-split" style={{ height: '100%' }}>
            <div style={{ overflowY: 'auto', display: 'flex', flexDirection: 'column', gap: 6 }}>
              {telemetry.faults.length === 0 ? (
                <div style={{ padding: 14, background: 'rgba(34,197,94,0.1)', border: '1px solid rgba(34,197,94,0.35)', borderRadius: 8, color: 'var(--syn-ok)' }}>
                  <b>{t('bdSmokeOk')}</b> {t('bdSmokeBody')}
                </div>
              ) : (
                telemetry.faults.map((f) => (
                  <div
                    key={f.id}
                    style={{
                      padding: 9,
                      borderRadius: 8,
                      border: `1px solid ${f.severity === 'critical' ? '#ef4444' : '#f59e0b'}`,
                      background: f.severity === 'critical' ? 'rgba(239,68,68,0.12)' : 'rgba(245,158,11,0.12)',
                    }}
                  >
                    <div style={{ fontWeight: 700, color: f.severity === 'critical' ? '#fca5a5' : '#fde68a' }}>
                      {f.severity.toUpperCase()}: {f.title}
                    </div>
                    <div style={{ fontSize: 11.5, color: 'var(--syn-text)', marginTop: 2 }}>{f.detail}</div>
                  </div>
                ))
              )}
            </div>
            <div style={{ background: 'var(--code-bg)', border: '1px solid var(--border)', borderRadius: 8, padding: 10, overflowY: 'auto' }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: 6, fontWeight: 700, marginBottom: 8 }}>
                <BatteryCharging size={15} color="#4ade80" /> {t('bdBattery')}
              </div>
              <div style={{ fontSize: 11.5, display: 'grid', gridTemplateColumns: '1fr auto', gap: 5 }}>
                <span>{t('bdCoin')}</span><b>{formatHours(235)}</b>
                <span>{t('bd9v')}</span><b>{formatHours(550)}</b>
                <span>{t('bdAA')}</span><b>{formatHours(2200)}</b>
                <span>{t('bdLi')}</span><b>{formatHours(3350)}</b>
              </div>
            </div>
          </div>
        )}

        {activeTab === 'cpu' && (
          <div style={{ display: 'flex', gap: 10, height: '100%', overflowY: 'auto' }}>
            {cpuSnapshots.map((snap) => (
              <div key={snap.boardId}
                style={{
                  flex: 1,
                  minWidth: 'min(240px, 100%)',
                  background: 'var(--code-bg)',
                  border: '1px solid var(--border)',
                  borderRadius: 8,
                  padding: 10,
                }}
              >
                <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: 6 }}>
                  <b>{snap.boardId}</b>
                  <span className="chip">{snap.engine}</span>
                </div>
                <div className="mono" style={{ fontSize: 11.5, display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 4 }}>
                  <div>{t('bdPcLine')} <b>{snapshotText(snap).pc}</b></div>
                  <div>SP: <b>{snapshotText(snap).sp}</b></div>
                  <div>{t('bdCycles')} <b>{snap.cycles.toLocaleString()}</b></div>
                  <div>{t('bdTask')} <b>{snap.currentTask ?? t('bdRunning')}</b></div>
                  {Object.entries(snap.registers).map(([k, v]) => (
                    <div key={k}>
                      <span style={{ color: 'var(--text-faint)' }}>{k}:</span> <b>{String(v)}</b>
                    </div>
                  ))}
                </div>
              </div>
            ))}
          </div>
        )}

        {activeTab === 'pinout' && activeBoard && activeBoardDef && (
          <div className="table-scroll-x" style={{ overflowY: 'auto', height: '100%' }}>
            <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 11.5 }}>
              <thead>
                <tr style={{ textAlign: 'left', borderBottom: '1px solid var(--border)', color: 'var(--text-muted)' }}>
                  <th style={{ padding: '4px 6px' }}>{t('bdPinId')}</th>
                  <th>{t('bdLabel')}</th>
                  <th>{t('bdFunction')}</th>
                  <th>{t('bdVoltage')}</th>
                  <th>{t('bd5vTol')}</th>
                  <th>{t('bdNotes')}</th>
                </tr>
              </thead>
              <tbody>
                {activeBoardDef.pins.map((p) => {
                  const v = telemetry.nodeVoltages[`${activeBoard.id}:${p.id}`] ?? 0;
                  return (
                    <tr key={p.id} style={{ borderBottom: '1px solid rgba(255,255,255,0.04)' }}>
                      <td className="mono" style={{ padding: '3px 6px', fontWeight: 600 }}>{p.id}</td>
                      <td>{p.label}</td>
                      <td><span className="chip">{p.type}</span></td>
                      <td className="mono" style={{ color: v >= 1.65 ? 'var(--syn-ok)' : 'var(--text-muted)' }}>{v.toFixed(2)} V</td>
                      <td>{p.fiveVoltTolerant || activeBoardDef.fiveVoltTolerantDefault ? t('bdYes') : t('bd33Only')}</td>
                      <td style={{ color: p.strappingNote || p.inputOnly ? 'var(--syn-warn)' : 'var(--text-faint)' }}>
                        {p.strappingNote ?? (p.inputOnly ? t('bdInputOnly') : '—')}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}

        {activeTab === 'monitor' && <div style={{ height: '100%', overflow: 'hidden' }}>{monitorPanel}</div>}

        {activeTab === 'aitutor' && (
          <div style={{ height: '100%', overflowY: 'auto' }}>
            {aiPanel ?? (
              <div style={{ fontSize: 12, color: 'var(--text-muted)' }}>
                {onOpenFullAi && <button className="btn btn-sm btn-warning" onClick={onOpenFullAi}><Sparkles size={11} /> {t('bdOpenAi')}</button>}
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
};
