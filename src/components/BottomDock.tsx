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
  VlxBoard,
} from '../types/circuit';
import type { LogicSample, ScopeSample } from '../simulation/simulationEngine';

export type DockTab =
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
  activeBoard: VlxBoard | undefined;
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
}

export const BottomDock: React.FC<Props> = ({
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
}) => {
  const [txInput, setTxInput] = useState('');
  const [lineEnding, setLineEnding] = useState<'\\n' | '\\r\\n'>('\\n');
  const [showTimestamps, setShowTimestamps] = useState(false);
  const [scopeScaleV, setScopeScaleV] = useState(5.5);
  const [scopeTrigger, setScopeTrigger] = useState<'Auto' | 'Normal' | 'Single'>('Auto');
  const [scopeEdge, setScopeEdge] = useState<'Rising' | 'Falling'>('Rising');
  const [scopeHold, setScopeHold] = useState(false);
  const [tutorQ, setTutorQ] = useState('');
  const [tutorMsgs, setTutorMsgs] = useState<string[]>([
    'Ask me about your active circuit wiring, pinout, resistor math, or ESP-IDF code.',
  ]);

  const criticalCount = telemetry.faults.filter((f) => f.severity === 'critical').length;
  const warnCount = telemetry.faults.filter((f) => f.severity === 'warning').length;
  const chColors = ['#facc15', '#38bdf8', '#4ade80', '#f472b6'];

  const currentMa = Math.max(1, telemetry.totalCurrentMa);
  const formatHours = (mah: number) => {
    const hrs = mah / currentMa;
    if (hrs >= 48) return `${(hrs / 24).toFixed(1)} days`;
    return `${hrs.toFixed(1)} hrs`;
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

  const askTutor = (prompt: string) => {
    const q = prompt.trim();
    if (!q) return;
    let reply = `For ${activeBoardDef?.shortName ?? 'this circuit'}: currently drawing ${telemetry.totalCurrentMa} mA at ${telemetry.totalPowerMw} mW with ${telemetry.faults.length} electrical warning(s).`;
    if (q.toLowerCase().includes('wiring') || q.toLowerCase().includes('check')) {
      reply =
        telemetry.faults.length === 0
          ? `Wiring looks healthy on ${activeBoard?.id ?? 'canvas'} — zero short circuits or LED overcurrent faults.`
          : `Found ${telemetry.faults.length} wiring issue(s): ${telemetry.faults[0].title} (${telemetry.faults[0].detail}).`;
    } else if (q.toLowerCase().includes('resistor') || q.toLowerCase().includes('led')) {
      reply = `On a 3.3V GPIO with a 2.1V green LED and 220Ω resistor, forward current is (3.3 - 2.1) / 220 ≈ 5.45 mA — bright and completely safe for the GPIO driver.`;
    }
    setTutorMsgs((prev) => [...prev, `You: ${q}`, `AI Tutor: ${reply}`]);
  };

  return (
    <div className="bottom-dock">
      <div className="panel-header" style={{ padding: '4px 10px' }}>
        <div className="tab-strip">
          <button className={`tab-btn ${activeTab === 'build' ? 'active' : ''}`} onClick={() => onChangeTab('build')}>
            <Hammer size={12} /> Compiler Output
          </button>
          <button className={`tab-btn ${activeTab === 'serial' ? 'active' : ''}`} onClick={() => onChangeTab('serial')}>
            <Terminal size={12} /> Serial Monitor
          </button>
          <button className={`tab-btn ${activeTab === 'plotter' ? 'active' : ''}`} onClick={() => onChangeTab('plotter')}>
            <LineChart size={12} /> Plotter
          </button>
          <button className={`tab-btn ${activeTab === 'scope' ? 'active' : ''}`} onClick={() => onChangeTab('scope')}>
            <Activity size={12} /> 4-Ch Scope
          </button>
          <button className={`tab-btn ${activeTab === 'logic' ? 'active' : ''}`} onClick={() => onChangeTab('logic')}>
            <Activity size={12} /> Logic ({protocolEvents.length})
          </button>
          <button className={`tab-btn ${activeTab === 'faults' ? 'active' : ''}`} onClick={() => onChangeTab('faults')}>
            <ShieldAlert size={12} color={criticalCount > 0 ? '#ef4444' : warnCount > 0 ? '#f59e0b' : '#22c55e'} />
            Faults ({telemetry.faults.length})
          </button>
          <button className={`tab-btn ${activeTab === 'cpu' ? 'active' : ''}`} onClick={() => onChangeTab('cpu')}>
            <Cpu size={12} /> CPU
          </button>
          <button className={`tab-btn ${activeTab === 'pinout' ? 'active' : ''}`} onClick={() => onChangeTab('pinout')}>
            <Grid size={12} /> Pinout
          </button>
          <button className={`tab-btn ${activeTab === 'aitutor' ? 'active' : ''}`} onClick={() => onChangeTab('aitutor')}>
            <Bot size={12} color="#fbbf24" /> AI Tutor
          </button>
        </div>

        <div style={{ display: 'flex', alignItems: 'center', gap: 10, fontSize: 11, color: 'var(--text-muted)', flexShrink: 0 }}>
          <span>I: <b style={{ color: '#38bdf8' }}>{telemetry.totalCurrentMa} mA</b></span>
          <span>P: <b style={{ color: '#4ade80' }}>{telemetry.totalPowerMw} mW</b></span>
        </div>
      </div>

      <div style={{ flex: 1, minHeight: 0, overflow: 'hidden', display: 'flex', flexDirection: 'column', padding: 8 }}>
        {activeTab === 'build' && (
          <div style={{ display: 'flex', flexDirection: 'column', height: '100%', gap: 6 }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', fontSize: 11 }}>
              <span style={{ color: 'var(--text-muted)' }}>
                Toolchain Output — <b>{activeBoardDef?.shortName ?? 'Workspace'}</b> ({activeBoard?.languageMode.toUpperCase() ?? 'SPICE'})
              </span>
              <button className="btn btn-sm btn-primary" onClick={onRunCompile}>
                <CheckCircle2 size={11} /> Re-Compile Now
              </button>
            </div>
            <pre
              className="mono"
              style={{
                flex: 1,
                margin: 0,
                background: '#05080f',
                border: '1px solid var(--border)',
                borderRadius: 6,
                padding: 8,
                overflowY: 'auto',
                fontSize: 11.5,
                color: '#86efac',
                whiteSpace: 'pre-wrap',
              }}
            >
              {buildLogs.length > 0
                ? buildLogs.join('\n')
                : `Ready. Click "Compile" or "Compile & Run" to build firmware for ${activeBoardDef?.name ?? 'selected board'}.`}
            </pre>
          </div>
        )}

        {activeTab === 'serial' && (
          <div style={{ display: 'flex', flexDirection: 'column', height: '100%', gap: 6 }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', fontSize: 11, flexWrap: 'wrap', gap: 6 }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                <span style={{ color: 'var(--text-muted)' }}>
                  UART — <b>{activeBoard?.id ?? 'No board'}</b>
                </span>
                <select
                  className="select"
                  style={{ padding: '2px 6px', fontSize: 11 }}
                  value={activeBoard?.serialBaudRate || 115200}
                  onChange={(e) => onUpdateBaud?.(Number(e.target.value))}
                >
                  {[9600, 38400, 57600, 115200, 921600].map((b) => (
                    <option key={b} value={b}>{b} baud</option>
                  ))}
                </select>
                <label style={{ display: 'inline-flex', alignItems: 'center', gap: 4, cursor: 'pointer', color: 'var(--text-muted)' }}>
                  <input type="checkbox" checked={showTimestamps} onChange={(e) => setShowTimestamps(e.target.checked)} />
                  Timestamps
                </label>
              </div>
              <div style={{ display: 'flex', gap: 6 }}>
                <select
                  className="select"
                  style={{ padding: '2px 6px', fontSize: 11 }}
                  value={lineEnding}
                  onChange={(e) => setLineEnding(e.target.value as '\\n' | '\\r\\n')}
                >
                  <option value="\\n">Newline (LF)</option>
                  <option value="\\r\\n">Both NL & CR</option>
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
                  <Download size={11} /> Log
                </button>
                <button className="btn btn-sm" onClick={onClearSerial}>
                  <Trash2 size={11} /> Clear
                </button>
              </div>
            </div>
            <pre
              className="mono"
              style={{
                flex: 1,
                margin: 0,
                background: '#05080f',
                border: '1px solid var(--border)',
                borderRadius: 6,
                padding: 8,
                overflowY: 'auto',
                fontSize: 11.5,
                color: '#cbd5e1',
                whiteSpace: 'pre-wrap',
              }}
            >
              {formattedSerial || 'Press Compile & Run to capture Serial / ESP_LOG output...'}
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
              <input
                className="input mono"
                value={txInput}
                onChange={(e) => setTxInput(e.target.value)}
                placeholder="Send UART command to active MCU..."
              />
              <button type="submit" className="btn btn-sm btn-primary">
                <Send size={12} /> Send
              </button>
            </form>
          </div>
        )}

        {activeTab === 'plotter' && (
          <div style={{ display: 'flex', flexDirection: 'column', height: '100%', gap: 6 }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 11, color: 'var(--text-muted)' }}>
              <span>Auto-Plotting Numeric Streams from Serial Output ({plotterSeries.length} points)</span>
              <span>Latest: <b style={{ color: '#38bdf8' }}>{plotterSeries.length > 0 ? plotterSeries[plotterSeries.length - 1] : '—'}</b></span>
            </div>
            <div style={{ flex: 1, background: '#05080f', border: '1px solid var(--border)', borderRadius: 7, overflow: 'hidden' }}>
              {plotterSeries.length < 2 ? (
                <div style={{ padding: 16, fontSize: 12, color: '#64748b' }}>
                  Print numbers to Serial (e.g. analogRead or sensor readings) to see live curves plotted here.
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
            <div style={{ flex: 1, background: '#05080f', border: '1px solid var(--border)', borderRadius: 7, position: 'relative', overflow: 'hidden' }}>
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
                <b>4-Ch Readout</b>
                <button className={`btn btn-sm ${scopeHold ? 'btn-warning' : ''}`} onClick={() => setScopeHold((h) => !h)}>
                  {scopeHold ? <Play size={10} /> : <Pause size={10} />} {scopeHold ? 'Resume' : 'Hold'}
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
                <select className="select" style={{ fontSize: 10.5 }} value={scopeTrigger} onChange={(e) => setScopeTrigger(e.target.value as any)}>
                  <option value="Auto">Trig: Auto</option>
                  <option value="Normal">Trig: Norm</option>
                  <option value="Single">Trig: Single</option>
                </select>
                <select className="select" style={{ fontSize: 10.5 }} value={scopeEdge} onChange={(e) => setScopeEdge(e.target.value as any)}>
                  <option value="Rising">Rising ↑</option>
                  <option value="Falling">Falling ↓</option>
                </select>
              </div>
              <select className="select" style={{ width: '100%', fontSize: 10.5 }} value={scopeScaleV} onChange={(e) => setScopeScaleV(Number(e.target.value))}>
                <option value={3.6}>Scale: 3.6V (3.3V IO)</option>
                <option value={5.5}>Scale: 5.5V (5V IO)</option>
                <option value={12}>Scale: 12.0V (Power)</option>
              </select>
            </div>
          </div>
        )}

        {activeTab === 'logic' && (
          <div className="resp-modal-split" style={{ height: '100%' }}>
            <div style={{ background: '#05080f', border: '1px solid var(--border)', borderRadius: 7, padding: 6, overflow: 'hidden' }}>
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
            <div style={{ background: '#05080f', border: '1px solid var(--border)', borderRadius: 7, padding: 6, overflowY: 'auto' }}>
              <div style={{ fontSize: 11, fontWeight: 700, marginBottom: 4, color: 'var(--text-muted)' }}>
                Decoded Bus Transactions (UART / I2C / SPI / NFC / Wi-Fi)
              </div>
              {protocolEvents.length === 0 && (
                <div style={{ fontSize: 11, color: '#64748b' }}>No protocol bus frames captured yet.</div>
              )}
              {protocolEvents.map((ev) => (
                <div key={ev.id} style={{ fontSize: 11, padding: '3px 0', borderBottom: '1px solid rgba(255,255,255,0.05)' }}>
                  <span className="chip" style={{ marginRight: 6 }}>{ev.bus}</span>
                  <b>{ev.summary}</b> <span style={{ color: '#64748b' }}>({ev.timeMs}ms)</span>
                </div>
              ))}
            </div>
          </div>
        )}

        {activeTab === 'faults' && (
          <div className="resp-modal-split" style={{ height: '100%' }}>
            <div style={{ overflowY: 'auto', display: 'flex', flexDirection: 'column', gap: 6 }}>
              {telemetry.faults.length === 0 ? (
                <div style={{ padding: 14, background: 'rgba(34,197,94,0.1)', border: '1px solid rgba(34,197,94,0.35)', borderRadius: 8, color: '#4ade80' }}>
                  <b>Smoke Test Passed:</b> Zero short circuits, LED overcurrents, or 5V/3.3V logic mismatches detected.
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
                    <div style={{ fontSize: 11.5, color: '#e2e8f0', marginTop: 2 }}>{f.detail}</div>
                  </div>
                ))
              )}
            </div>
            <div style={{ background: '#090e18', border: '1px solid var(--border)', borderRadius: 8, padding: 10, overflowY: 'auto' }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: 6, fontWeight: 700, marginBottom: 8 }}>
                <BatteryCharging size={15} color="#4ade80" /> Live Battery Life Estimator
              </div>
              <div style={{ fontSize: 11.5, display: 'grid', gridTemplateColumns: '1fr auto', gap: 5 }}>
                <span>CR2032 Coin Cell (225 mAh)</span><b>{formatHours(225)}</b>
                <span>9V Alkaline (550 mAh)</span><b>{formatHours(550)}</b>
                <span>2x AA NiMH (2200 mAh)</span><b>{formatHours(2200)}</b>
                <span>18650 Li-Ion (2600 mAh)</span><b>{formatHours(2600)}</b>
              </div>
            </div>
          </div>
        )}

        {activeTab === 'cpu' && (
          <div style={{ display: 'flex', gap: 10, height: '100%', overflowY: 'auto' }}>
            {cpuSnapshots.map((snap) => (
              <div
                key={snap.boardId}
                style={{
                  flex: 1,
                  minWidth: 'min(240px, 100%)',
                  background: '#05080f',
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
                  <div>PC/Line: <b>0x{snap.pc.toString(16)}</b></div>
                  <div>SP: <b>0x{snap.sp.toString(16)}</b></div>
                  <div>Cycles: <b>{snap.cycles.toLocaleString()}</b></div>
                  <div>Task: <b>{snap.currentTask ?? 'running'}</b></div>
                  {Object.entries(snap.registers).map(([k, v]) => (
                    <div key={k}>
                      <span style={{ color: '#64748b' }}>{k}:</span> <b>{String(v)}</b>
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
                  <th style={{ padding: '4px 6px' }}>Pin ID</th>
                  <th>Label</th>
                  <th>Function</th>
                  <th>Voltage</th>
                  <th>5V Tolerant</th>
                  <th>Hardware & Strapping Notes</th>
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
                      <td className="mono" style={{ color: v >= 1.65 ? '#4ade80' : '#94a3b8' }}>{v.toFixed(2)} V</td>
                      <td>{p.fiveVoltTolerant || activeBoardDef.fiveVoltTolerantDefault ? 'Yes' : '3.3V Only'}</td>
                      <td style={{ color: p.strappingNote || p.inputOnly ? '#fbbf24' : '#64748b' }}>
                        {p.strappingNote ?? (p.inputOnly ? 'Input-Only Pin (No output driver)' : '—')}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}

        {activeTab === 'aitutor' && (
          <div style={{ display: 'flex', flexDirection: 'column', height: '100%', gap: 6 }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 6 }}>
              <div style={{ display: 'flex', gap: 6 }}>
                <button className="btn btn-sm" onClick={() => askTutor('Check my wiring')}>
                  Check My Wiring
                </button>
                <button className="btn btn-sm" onClick={() => askTutor('Explain resistor LED math')}>
                  Explain LED & Resistor
                </button>
              </div>
              {onOpenFullAi && (
                <button className="btn btn-sm btn-warning" onClick={onOpenFullAi}>
                  <Sparkles size={11} /> Open Full AI Agent Studio
                </button>
              )}
            </div>
            <div
              style={{
                flex: 1,
                background: '#05080f',
                border: '1px solid var(--border)',
                borderRadius: 6,
                padding: 8,
                overflowY: 'auto',
                fontSize: 11.5,
                display: 'flex',
                flexDirection: 'column',
                gap: 4,
              }}
            >
              {tutorMsgs.map((m, i) => (
                <div key={i} style={{ color: m.startsWith('You:') ? '#38bdf8' : '#e2e8f0' }}>{m}</div>
              ))}
            </div>
            <form
              onSubmit={(e) => {
                e.preventDefault();
                askTutor(tutorQ);
                setTutorQ('');
              }}
              style={{ display: 'flex', gap: 6 }}
            >
              <input
                className="input"
                value={tutorQ}
                onChange={(e) => setTutorQ(e.target.value)}
                placeholder="Ask AI Tutor about pins, ohms, FreeRTOS tasks, or SPICE..."
              />
              <button type="submit" className="btn btn-sm btn-primary">Ask</button>
            </form>
          </div>
        )}
      </div>
    </div>
  );
};
